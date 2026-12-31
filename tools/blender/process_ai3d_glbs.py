"""
Blender 4.5+ batch pipeline for custom AI-generated 3D GLBs (e.g. Tripo Studio H2.5 4K PBR exports).

Usage (headless):
  blender --background --python tools/blender/process_ai3d_glbs.py -- \
    --target all \
    --raw-dir path/to/raw_glbs \
    --out-dir public/assets/models \
    --preview-dir path/to/previews

Targets:
  tavern  -> ai_tavern.glb        (decimate 0.044, 1K WebP + Draco lvl 6)
  boss    -> ai_rat_boss.glb      (decimate 0.055, 1K WebP + Draco lvl 6; currently UNRIGGED — see docs/AI_HANDOFF.md!)
  hero    -> ai_hero_seeker.glb   (decimate 0.050, 1K WebP + Draco lvl 6, HeroArmature + Idle/Run/Attack NLA clips)
  all     -> runs all three

Notes for next AI:
  - Raw source files are expected as:
      tripo_h25_village_tavern.glb
      tripo_h25_giant_rat_boss.glb
      tripo_h25_hero_seeker.glb
  - In Blender coords: -Y maps to +Z in glTF/Three.js. Hero faces -Y in Blender (+Z in Three.js),
    so heroRig3d.ts applies rotation.y = +Math.PI * 0.5 to face +X (aimAngleToYaw).
  - TODO (Priority 1): add quadruped armature + deterministic vertex weights + NLA actions
    (Idle, Walk, Run, Jump/Charge, Attack, Death) to build_boss(), and visually verify the snout faces +X!
    Note that the old high_z_avg_x check printed -0.133 both times because the flip check mutated obj.data
    without calling obj.data.update() / re-verifying world vs local axes; render front/side views to confirm.
"""

import argparse
import math
import os
import sys
import bpy
import mathutils


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--target", choices=["all", "tavern", "boss", "hero"], default="all")
    p.add_argument("--raw-dir", required=True)
    p.add_argument("--out-dir", required=True)
    p.add_argument("--preview-dir", default="")
    return p.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def bounds(objs):
    mn = mathutils.Vector((1e9, 1e9, 1e9))
    mx = mathutils.Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ mathutils.Vector(c)
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    return mn, mx


def resize_images(max_dim=1024):
    for img in bpy.data.images:
        if img.size[0] == 0 or img.size[1] == 0:
            continue
        if img.size[0] > max_dim or img.size[1] > max_dim:
            img.scale(min(img.size[0], max_dim), min(img.size[1], max_dim))
            img.pack()


def decimate_and_ground(obj, target_ratio, rot_z_rad=0.0):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mod = obj.modifiers.new("Decimate", 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = target_ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)

    if abs(rot_z_rad) > 1e-6:
        obj.rotation_euler[2] = rot_z_rad
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    mn, mx = bounds([obj])
    obj.location.x -= (mn.x + mx.x) * 0.5
    obj.location.y -= (mn.y + mx.y) * 0.5
    obj.location.z -= mn.z
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return obj


def set_smooth(obj):
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def render_preview(objs, out_png, iso=True):
    if not out_png:
        return
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.world = bpy.data.worlds.new('W')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.14, 0.16, 0.22, 1)
    mn, mx = bounds(objs)
    center = (mn + mx) * 0.5
    size = mx - mn
    cam_data = bpy.data.cameras.new('C')
    cam = bpy.data.objects.new('C', cam_data)
    scene.collection.objects.link(cam)
    dist = max(size.x, size.y, size.z) * 2.0
    if iso:
        cam.location = (center.x + dist * 0.55, center.y - dist * 0.65, center.z + dist * 0.8)
    else:
        cam.location = (center.x + dist * 0.25, center.y - dist, center.z + dist * 0.15)
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    for loc, energy, col in [
        ((center.x + 3, center.y - 3, center.z + 4), 170, (1.0, 0.94, 0.84)),
        ((center.x - 3, center.y + 2, center.z + 3), 90, (0.65, 0.80, 1.0)),
    ]:
        ld = bpy.data.lights.new('L', 'POINT')
        ld.energy = energy
        ld.color = col
        lo = bpy.data.objects.new('L', ld)
        lo.location = loc
        scene.collection.objects.link(lo)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def export_glb(path):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='WEBP',
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_yup=True,
        export_animations=True,
    )


def build_tavern(raw_dir, out_dir, preview_dir):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(raw_dir, "tripo_h25_village_tavern.glb"))
    obj = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    decimate_and_ground(obj, 0.044, rot_z_rad=0.0)
    resize_images(1024)
    out = os.path.join(out_dir, "ai_tavern.glb")
    export_glb(out)
    mn, mx = bounds([obj])
    print(f"TAVERN faces={len(obj.data.polygons)} kb={os.path.getsize(out)/1024:.1f} min={tuple(round(x,3) for x in mn)} max={tuple(round(x,3) for x in mx)}")
    if preview_dir:
        render_preview([obj], os.path.join(preview_dir, "opt_tavern_iso.png"), iso=True)


def build_boss(raw_dir, out_dir, preview_dir):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(raw_dir, "tripo_h25_giant_rat_boss.glb"))
    obj = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    decimate_and_ground(obj, 0.055, rot_z_rad=math.pi)
    set_smooth(obj)
    resize_images(1024)
    out = os.path.join(out_dir, "ai_rat_boss.glb")
    export_glb(out)
    mn, mx = bounds([obj])
    print(f"BOSS faces={len(obj.data.polygons)} kb={os.path.getsize(out)/1024:.1f} min={tuple(round(x,3) for x in mn)} max={tuple(round(x,3) for x in mx)}")
    if preview_dir:
        render_preview([obj], os.path.join(preview_dir, "opt_boss_iso.png"), iso=True)


def build_hero_rigged(raw_dir, out_dir, preview_dir):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(raw_dir, "tripo_h25_hero_seeker.glb"))
    obj = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    decimate_and_ground(obj, 0.05, rot_z_rad=0.0)
    set_smooth(obj)
    resize_images(1024)

    mn, mx = bounds([obj])
    h = mx.z - mn.z

    bpy.ops.object.armature_add(location=(0, 0, 0))
    arm = bpy.context.view_layer.objects.active
    arm.name = "HeroArmature"
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for b in list(eb):
        eb.remove(b)

    def add_bone(name, head, tail, parent_name=None, connect=False):
        b = eb.new(name)
        b.head = head
        b.tail = tail
        if parent_name:
            b.parent = eb[parent_name]
            b.use_connect = connect
        return b

    add_bone("Hips", (0, 0, 0.49 * h), (0, 0, 0.57 * h))
    add_bone("Spine", (0, 0, 0.57 * h), (0, 0, 0.69 * h), "Hips", True)
    add_bone("Chest", (0, 0, 0.69 * h), (0, 0, 0.80 * h), "Spine", True)
    add_bone("Neck", (0, 0, 0.80 * h), (0, 0, 0.86 * h), "Chest", True)
    add_bone("Head", (0, 0, 0.86 * h), (0, 0, 1.00 * h), "Neck", True)

    # Hero faces -Y in Blender -> RIGHT is -X, LEFT is +X
    for side, sgn in (("R", -1.0), ("L", 1.0)):
        add_bone(f"Shoulder.{side}", (0.04 * sgn, 0.0, 0.77 * h), (0.11 * sgn, 0.0, 0.77 * h), "Chest", False)
        add_bone(f"UpperArm.{side}", (0.11 * sgn, 0.0, 0.77 * h), (0.19 * sgn, 0.0, 0.62 * h), f"Shoulder.{side}", True)
        add_bone(f"Forearm.{side}", (0.19 * sgn, 0.0, 0.62 * h), (0.255 * sgn, -0.02, 0.49 * h), f"UpperArm.{side}", True)
        add_bone(f"Hand.{side}", (0.255 * sgn, -0.02, 0.49 * h), (0.275 * sgn, -0.03, 0.41 * h), f"Forearm.{side}", True)
        add_bone(f"Thigh.{side}", (0.08 * sgn, 0.0, 0.49 * h), (0.095 * sgn, -0.01, 0.27 * h), "Hips", False)
        add_bone(f"Shin.{side}", (0.095 * sgn, -0.01, 0.27 * h), (0.105 * sgn, 0.01, 0.07 * h), f"Thigh.{side}", True)
        add_bone(f"Foot.{side}", (0.105 * sgn, 0.01, 0.07 * h), (0.115 * sgn, -0.09, 0.02 * h), f"Shin.{side}", True)

    bpy.ops.object.mode_set(mode='OBJECT')

    # Deterministic segment skinning (avoids Blender Bone Heat failures on AI meshes)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE')

    def pt_seg_dist(p, a, b):
        ab = b - a
        denom = ab.length_squared
        if denom < 1e-10:
            return (p - a).length
        t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
        return (p - (a + ab * t)).length

    bones_info = []
    for b in arm.data.bones:
        ha = arm.matrix_world @ b.head_local
        ta = arm.matrix_world @ b.tail_local
        bones_info.append((b.name, ha, ta))
        if b.name not in obj.vertex_groups:
            obj.vertex_groups.new(name=b.name)

    mw = obj.matrix_world
    for v in obj.data.vertices:
        p = mw @ v.co
        scores = []
        for bname, ha, ta in bones_info:
            if ".L" in bname and p.x < -0.015:
                continue
            if ".R" in bname and p.x > 0.015:
                continue
            if ("UpperArm" in bname or "Forearm" in bname or "Hand" in bname) and abs(p.x) < 0.105:
                continue
            if ("Thigh" in bname or "Shin" in bname or "Foot" in bname) and p.z > 0.54 * h:
                continue
            if bname in ("Hips", "Spine", "Chest", "Neck", "Head") and abs(p.x) > 0.175 and p.z < 0.72 * h:
                continue
            d = pt_seg_dist(p, ha, ta)
            scale_bias = 0.75 if bname in ("Spine", "Chest", "Hips") else 1.0
            w = 1.0 / ((d * scale_bias + 0.025) ** 3.2)
            scores.append((w, bname))
        if not scores:
            scores.append((1.0, "Hips"))
        scores.sort(reverse=True)
        top = scores[:4]
        tot = sum(w for w, _ in top)
        for w, bname in top:
            obj.vertex_groups[bname].add([v.index], w / tot, 'REPLACE')

    def make_action(name, fps_len, pose_fn):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data_create()
        arm.animation_data.action = act
        bpy.ops.object.mode_set(mode='POSE')
        pb = arm.pose.bones
        for f in range(0, fps_len + 1, 2):
            for b in pb:
                b.rotation_mode = 'XYZ'
                b.rotation_euler = (0, 0, 0)
                b.location = (0, 0, 0)
            pose_fn(pb, f / fps_len)
            for b in pb:
                b.keyframe_insert(data_path="rotation_euler", frame=f)
                if b.name == "Hips":
                    b.keyframe_insert(data_path="location", frame=f)
        bpy.ops.object.mode_set(mode='OBJECT')
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        return act

    def idle_pose(pb, t):
        s = math.sin(t * math.pi * 2)
        pb["Hips"].location = (0, 0, 0.01 * s)
        pb["Chest"].rotation_euler = (0.03 * s, 0, 0)
        pb["UpperArm.R"].rotation_euler = (0.12, 0.25, -0.35 + 0.04 * s)
        pb["UpperArm.L"].rotation_euler = (0.12, -0.25, 0.35 - 0.04 * s)
        pb["Forearm.R"].rotation_euler = (-0.28, 0, 0)
        pb["Forearm.L"].rotation_euler = (-0.28, 0, 0)

    def run_pose(pb, t):
        a = t * math.pi * 2
        s = math.sin(a)
        c = math.cos(a)
        pb["Hips"].location = (0, 0, abs(c) * 0.035 - 0.015)
        pb["Hips"].rotation_euler = (0.06, 0.1 * s, 0.08 * s)
        pb["Spine"].rotation_euler = (0.12, -0.1 * s, -0.06 * s)
        pb["Chest"].rotation_euler = (0.06, -0.1 * s, 0)
        pb["Thigh.L"].rotation_euler = (0.68 * s, 0, 0)
        pb["Shin.L"].rotation_euler = (max(0.0, -s) * 0.85, 0, 0)
        pb["Thigh.R"].rotation_euler = (-0.68 * s, 0, 0)
        pb["Shin.R"].rotation_euler = (max(0.0, s) * 0.85, 0, 0)
        pb["UpperArm.R"].rotation_euler = (0.55 * s, 0.25, -0.35)
        pb["Forearm.R"].rotation_euler = (-0.62, 0, 0)
        pb["UpperArm.L"].rotation_euler = (-0.55 * s, -0.25, 0.35)
        pb["Forearm.L"].rotation_euler = (-0.62, 0, 0)

    def attack_pose(pb, t):
        if t < 0.35:
            u = t / 0.35
            pb["Chest"].rotation_euler = (-0.1 * u, -0.35 * u, 0)
            pb["UpperArm.R"].rotation_euler = (-0.9 * u, 0.2, -0.5)
            pb["Forearm.R"].rotation_euler = (-0.8 * u, 0, 0)
            pb["UpperArm.L"].rotation_euler = (0.2, -0.3, 0.45)
        elif t < 0.65:
            u = (t - 0.35) / 0.30
            pb["Chest"].rotation_euler = (0.18 * u, 0.55 * u - 0.35 * (1 - u), 0)
            pb["UpperArm.R"].rotation_euler = (-0.9 + 1.9 * u, 0.2, -0.2 + 0.5 * u)
            pb["Forearm.R"].rotation_euler = (-0.35, 0, 0)
            pb["UpperArm.L"].rotation_euler = (0.25, -0.3, 0.45)
        else:
            k = 1.0 - (t - 0.65) / 0.35
            pb["Chest"].rotation_euler = (0.18 * k, 0.55 * k, 0)
            pb["UpperArm.R"].rotation_euler = (1.0 * k + 0.12 * (1 - k), 0.22, 0.3 * k - 0.35 * (1 - k))
            pb["Forearm.R"].rotation_euler = (-0.3, 0, 0)

    make_action("Idle", 40, idle_pose)
    make_action("Run", 20, run_pose)
    make_action("Attack", 16, attack_pose)

    if preview_dir:
        arm.animation_data.action = bpy.data.actions["Run"]
        bpy.context.scene.frame_set(5)
        render_preview([obj], os.path.join(preview_dir, "opt_hero_rig_run.png"), iso=True)
        bpy.context.scene.frame_set(0)
        arm.animation_data.action = None

    out = os.path.join(out_dir, "ai_hero_seeker.glb")
    export_glb(out)
    print(f"HERO rigged faces={len(obj.data.polygons)} kb={os.path.getsize(out)/1024:.1f} actions={list(bpy.data.actions.keys())}")


def main():
    args = parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    if args.target in ("all", "tavern"):
        build_tavern(args.raw_dir, args.out_dir, args.preview_dir)
    if args.target in ("all", "boss"):
        build_boss(args.raw_dir, args.out_dir, args.preview_dir)
    if args.target in ("all", "hero"):
        build_hero_rigged(args.raw_dir, args.out_dir, args.preview_dir)


if __name__ == "__main__":
    main()
