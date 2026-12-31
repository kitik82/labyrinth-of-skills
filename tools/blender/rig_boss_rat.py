"""
Dedicated quadruped rigging & animation builder for ai_rat_boss.glb (Blender 4.5+ headless).

Key techniques:
  - Forces rotation_mode='XYZ' before rotating pi around Z (glTF imports nodes as QUATERNION,
    so assigning rotation_euler alone would silently fail!).
  - Fits leg joints and 5-segment tail chain to real mesh vertex centroids.
  - Uses align_roll(+Y) so local Z maps to world +Y (sagittal pitch) and local Y maps to world +X (roll).
  - Uses spatial KD-tree weighting & Gaussian smoothing so UV-seam split vertices in Tripo meshes
    receive 100% bit-identical bone weights (ZERO cracking/tearing!) while preserving 1K PBR UVs.
  - Exports 6 NLA clips: Boss_Idle, Boss_Walk, Boss_Run, Boss_Charge, Boss_Attack, Boss_Death.
  - Resulting GLB faces +X natively in BOTH Blender and glTF/Three.js (clone.rotation.y = 0!).

Usage:
  blender --background --python tools/blender/rig_boss_rat.py -- \
    --raw path/to/tripo_h25_giant_rat_boss.glb \
    --out public/assets/models/ai_rat_boss.glb \
    --qa-dir path/to/qa_renders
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
    p.add_argument("--raw", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--qa-dir", default="")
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


def centroid_of(verts, pred, fallback):
    sub = [v for v in verts if pred(v)]
    if not sub:
        return mathutils.Vector(fallback)
    return mathutils.Vector((
        sum(v.x for v in sub) / len(sub),
        sum(v.y for v in sub) / len(sub),
        sum(v.z for v in sub) / len(sub),
    ))


def resize_images(max_dim=1024):
    for img in bpy.data.images:
        if img.size[0] == 0 or img.size[1] == 0:
            continue
        if img.size[0] > max_dim or img.size[1] > max_dim:
            img.scale(min(img.size[0], max_dim), min(img.size[1], max_dim))
            img.pack()


def build_boss(raw_boss, out_glb, qa_dir):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=raw_boss)
    obj = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    obj.name = "BossRatMesh"

    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mod = obj.modifiers.new("Decimate", 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = 0.055
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)

    # glTF importer sets rotation_mode='QUATERNION' — force 'XYZ' so rotation_euler flips snout to +X!
    obj.rotation_mode = 'XYZ'
    obj.rotation_euler = (0.0, 0.0, math.pi)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mn, mx = bounds([obj])
    obj.location.x -= (mn.x + mx.x) * 0.5
    obj.location.y -= (mn.y + mx.y) * 0.5
    obj.location.z -= mn.z
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()
    resize_images(1024)

    verts = [v.co.copy() for v in obj.data.vertices]
    tail_xs = [-0.26, -0.31, -0.36, -0.41, -0.46, -0.50]
    tail_pts = [
        centroid_of(verts, lambda v, tx=tx: abs(v.x - tx) < 0.03 and 0.08 < v.z < 0.42, (tx, 0.0, 0.24))
        for tx in tail_xs
    ]
    tail_pts[0] = mathutils.Vector((-0.26, 0.0, 0.28))

    def leg_pts(is_front, is_left):
        sy = 1.0 if is_left else -1.0
        x_lo, x_hi = (0.04, 0.31) if is_front else (-0.31, -0.04)
        y_pred = (lambda y: y > 0.05) if is_left else (lambda y: y < -0.05)
        if is_front:
            top = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and 0.25 <= v.z <= 0.36, (0.17, 0.11 * sy, 0.31))
            mid = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and 0.14 <= v.z <= 0.21, (0.16, 0.13 * sy, 0.17))
            ank = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and 0.05 <= v.z <= 0.10, (0.19, 0.14 * sy, 0.07))
            paw = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and v.z < 0.05, (0.24, 0.14 * sy, 0.025))
            top.y = 0.095 * sy
            return top, mid, ank, mathutils.Vector((paw.x + 0.055, paw.y, 0.022))
        else:
            top = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and 0.23 <= v.z <= 0.34, (-0.15, 0.11 * sy, 0.29))
            mid = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and 0.15 <= v.z <= 0.22, (-0.13, 0.13 * sy, 0.18))
            ank = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and 0.06 <= v.z <= 0.12, (-0.23, 0.14 * sy, 0.09))
            paw = centroid_of(verts, lambda v: x_lo <= v.x <= x_hi and y_pred(v.y) and v.z < 0.05, (-0.19, 0.14 * sy, 0.025))
            top.y = 0.095 * sy
            return top, mid, ank, mathutils.Vector((paw.x + 0.05, paw.y, 0.022))

    fl, fr = leg_pts(True, True), leg_pts(True, False)
    bl, br = leg_pts(False, True), leg_pts(False, False)

    bpy.ops.object.armature_add(location=(0, 0, 0))
    arm = bpy.context.view_layer.objects.active
    arm.name = "BossRatArmature"
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for b in list(eb):
        eb.remove(b)

    def add_bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = mathutils.Vector(head)
        b.tail = mathutils.Vector(tail)
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        b.align_roll(mathutils.Vector((0.0, 1.0, 0.0)))
        return b

    add_bone("Root", (0.0, 0.0, 0.0), (0.14, 0.0, 0.0))
    add_bone("Hips", (-0.17, 0.0, 0.285), (-0.04, 0.0, 0.305), "Root", False)
    add_bone("Spine", (-0.04, 0.0, 0.305), (0.10, 0.0, 0.325), "Hips", True)
    add_bone("Chest", (0.10, 0.0, 0.325), (0.24, 0.0, 0.325), "Spine", True)
    add_bone("Neck", (0.24, 0.0, 0.325), (0.33, 0.0, 0.315), "Chest", True)
    add_bone("Head", (0.33, 0.0, 0.315), (0.50, 0.0, 0.275), "Neck", True)

    for side, pts in (("L", fl), ("R", fr)):
        top, mid, ank, tip = pts
        add_bone(f"FrontUpLeg.{side}", top, mid, "Chest", False)
        add_bone(f"FrontLowLeg.{side}", mid, ank, f"FrontUpLeg.{side}", True)
        add_bone(f"FrontFoot.{side}", ank, tip, f"FrontLowLeg.{side}", True)
    for side, pts in (("L", bl), ("R", br)):
        top, mid, ank, tip = pts
        add_bone(f"BackUpLeg.{side}", top, mid, "Hips", False)
        add_bone(f"BackLowLeg.{side}", mid, ank, f"BackUpLeg.{side}", True)
        add_bone(f"BackFoot.{side}", ank, tip, f"BackLowLeg.{side}", True)

    prev = "Hips"
    for i in range(5):
        add_bone(f"Tail{i + 1}", tail_pts[i], tail_pts[i + 1], prev, i > 0)
        prev = f"Tail{i + 1}"

    bpy.ops.object.mode_set(mode='OBJECT')

    pitch_sign, roll_sign = {}, {}
    wy, wx = mathutils.Vector((0, 1, 0)), mathutils.Vector((1, 0, 0))
    for b in arm.data.bones:
        m3 = b.matrix_local.to_3x3()
        axes = [("x", m3 @ mathutils.Vector((1, 0, 0))), ("y", m3 @ mathutils.Vector((0, 1, 0))), ("z", m3 @ mathutils.Vector((0, 0, 1)))]
        bp = max(((a, v.dot(wy)) for a, v in axes), key=lambda it: abs(it[1]))
        br_ = max(((a, v.dot(wx)) for a, v in axes), key=lambda it: abs(it[1]))
        pitch_sign[b.name] = (bp[0], 1.0 if bp[1] >= 0 else -1.0)
        roll_sign[b.name] = (br_[0], 1.0 if br_[1] >= 0 else -1.0)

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
        if b.name == "Root":
            continue
        bones_info.append((b.name, arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local))
        obj.vertex_groups.new(name=b.name)

    mw = obj.matrix_world
    n_verts = len(obj.data.vertices)
    world_cos = [mw @ v.co for v in obj.data.vertices]
    kd = mathutils.kdtree.KDTree(n_verts)
    for i, co in enumerate(world_cos):
        kd.insert(co, i)
    kd.balance()

    def raw_weight_dict(p):
        is_tail = p.x < -0.265 and p.z > 0.12
        is_head_region = p.x > 0.265 and p.z > 0.12
        scores = []
        for bname, ha, ta in bones_info:
            if is_tail:
                if not (bname.startswith("Tail") or (bname == "Hips" and p.x > -0.30)):
                    continue
            else:
                if bname.startswith("Tail"):
                    continue
                if is_head_region:
                    if bname not in ("Head", "Neck", "Chest"):
                        continue
                else:
                    if ".L" in bname and p.y < 0.004:
                        continue
                    if ".R" in bname and p.y > -0.004:
                        continue
                    if bname.startswith("Front") and (p.x < 0.02 or p.z > 0.35 or abs(p.y) < 0.04):
                        continue
                    if bname.startswith("Back") and (p.x > -0.02 or p.z > 0.33 or abs(p.y) < 0.04):
                        continue
                    if bname in ("Hips", "Spine", "Chest") and p.z < 0.18 and abs(p.y) > 0.055:
                        continue
                    if bname in ("Neck", "Head") and (p.x < 0.15 or p.z < 0.13):
                        continue
            d = pt_seg_dist(p, ha, ta)
            bias = 0.72 if bname in ("Hips", "Spine", "Chest") else (0.62 if bname.startswith("Tail") else 1.0)
            scores.append((1.0 / ((d * bias + 0.036) ** 2.4), bname))
        if not scores:
            if is_tail:
                scores.append((1.0, "Tail3"))
            elif is_head_region:
                scores.append((1.0, "Head"))
            elif p.z < 0.14:
                scores.append((1.0, ("FrontFoot." if p.x >= 0 else "BackFoot.") + ("L" if p.y >= 0 else "R")))
            else:
                scores.append((1.0, "Hips" if p.x < 0 else "Chest"))
        scores.sort(reverse=True)
        top = scores[:4]
        tot = sum(w for w, _ in top)
        return {bname: w / tot for w, bname in top}

    weight_dicts = [raw_weight_dict(p) for p in world_cos]
    for _pass in range(2):
        new_dicts = []
        for p in world_cos:
            acc = {}
            for _co, n_idx, dist in kd.find_range(p, 0.038):
                kw = math.exp(-(dist * dist) / (2.0 * 0.02 * 0.02))
                for bn, bw in weight_dicts[n_idx].items():
                    acc[bn] = acc.get(bn, 0.0) + bw * kw
            top = sorted(acc.items(), key=lambda kv: kv[1], reverse=True)[:4]
            tot = sum(v for _, v in top) or 1.0
            new_dicts.append({k: v / tot for k, v in top})
        weight_dicts = new_dicts

    for vg in obj.vertex_groups:
        vg.remove(list(range(n_verts)))
    for idx, wd in enumerate(weight_dicts):
        for k, v in wd.items():
            obj.vertex_groups[k].add([idx], v, 'REPLACE')

    def add_rot(pb, bname, pitch=0.0, yaw=0.0, roll=0.0):
        b = pb[bname]
        b.rotation_mode = 'XYZ'
        rot = [0.0, 0.0, 0.0]
        ax_map = {"x": 0, "y": 1, "z": 2}
        pax, psgn = pitch_sign[bname]
        rax, rsgn = roll_sign[bname]
        rot[ax_map[pax]] += pitch * psgn
        rot[ax_map[rax]] += roll * rsgn
        yax = next((a for a in ("x", "y", "z") if a not in {pax, rax}), "x")
        rot[ax_map[yax]] += yaw
        b.rotation_euler = tuple(rot)

    def pitch_nose(pb, bname, deg_up, yaw_deg=0.0, roll_deg=0.0):
        add_rot(pb, bname, pitch=math.radians(-deg_up), yaw=math.radians(yaw_deg), roll=math.radians(roll_deg))

    def leg_fwd(pb, bname, fwd_deg):
        add_rot(pb, bname, pitch=math.radians(-fwd_deg))

    def make_action(name, frame_end, pose_fn, step=2):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data_create()
        arm.animation_data.action = act
        bpy.ops.object.mode_set(mode='POSE')
        pb = arm.pose.bones
        frames = list(range(0, frame_end + 1, step))
        if frames[-1] != frame_end:
            frames.append(frame_end)
        for f in frames:
            for b in pb:
                b.rotation_mode = 'XYZ'
                b.rotation_euler = (0.0, 0.0, 0.0)
                b.location = (0.0, 0.0, 0.0)
            pose_fn(pb, f / frame_end)
            for b in pb:
                b.keyframe_insert(data_path="rotation_euler", frame=f)
                if b.name == "Hips":
                    b.keyframe_insert(data_path="location", frame=f)
        bpy.ops.object.mode_set(mode='OBJECT')
        if act.fcurves:
            for fc in act.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = 'BEZIER'
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        return act

    def tail_wave(pb, phase, amp_yaw=16.0, amp_pitch=7.0, lift=0.0):
        for i in range(1, 6):
            gain = 0.65 + i * 0.22
            pitch_nose(pb, f"Tail{i}", lift + math.cos(phase * 0.8 - i * 0.65) * amp_pitch * gain, yaw_deg=math.sin(phase - i * 0.85) * amp_yaw * gain)

    def pose_idle(pb, t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        pb["Hips"].location = (0.0, 0.0, 0.008 * s)
        pitch_nose(pb, "Spine", 1.5 * s); pitch_nose(pb, "Chest", 3.2 * s)
        pitch_nose(pb, "Neck", -2.5 * s + 3.0); pitch_nose(pb, "Head", 4.5 * s + 2.0, yaw_deg=5.5 * c)
        for side in ("L", "R"):
            leg_fwd(pb, f"FrontUpLeg.{side}", 2.0 * s); leg_fwd(pb, f"FrontLowLeg.{side}", -3.0 * s)
            leg_fwd(pb, f"BackUpLeg.{side}", -1.5 * s); leg_fwd(pb, f"BackLowLeg.{side}", 2.0 * s)
        tail_wave(pb, a, 14.0, 5.5, 2.0)

    def pose_walk(pb, t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        pb["Hips"].location = (0.0, 0.0, abs(s) * 0.018 - 0.006)
        pitch_nose(pb, "Hips", 3.5 * c); pitch_nose(pb, "Spine", -2.5 * c, yaw_deg=4.5 * s)
        pitch_nose(pb, "Chest", 4.0 * c, yaw_deg=-4.5 * s); pitch_nose(pb, "Neck", -2.0, yaw_deg=3.0 * s)
        pitch_nose(pb, "Head", -5.0 + 3.0 * c, yaw_deg=4.0 * s)

        def step_leg(prefix, side, phase):
            sw, lift = math.sin(phase), max(0.0, math.cos(phase))
            if prefix == "Front":
                leg_fwd(pb, f"FrontUpLeg.{side}", 24.0 * sw + 6.0 * lift)
                leg_fwd(pb, f"FrontLowLeg.{side}", -24.0 * lift - 6.0 * max(0.0, -sw))
                leg_fwd(pb, f"FrontFoot.{side}", 14.0 * lift - 8.0 * sw)
            else:
                leg_fwd(pb, f"BackUpLeg.{side}", 24.0 * sw + 5.0 * lift)
                leg_fwd(pb, f"BackLowLeg.{side}", 20.0 * lift - 6.0 * max(0.0, sw))
                leg_fwd(pb, f"BackFoot.{side}", -10.0 * lift + 6.0 * sw)

        step_leg("Front", "L", a); step_leg("Back", "R", a)
        step_leg("Front", "R", a + math.pi); step_leg("Back", "L", a + math.pi)
        tail_wave(pb, a, 16.0, 7.0, -4.0)

    def pose_run(pb, t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        pb["Hips"].location = (0.0, 0.0, max(0.0, s) * 0.045 - 0.014)
        pitch_nose(pb, "Hips", -12.0 * c); pitch_nose(pb, "Spine", 11.0 * c)
        pitch_nose(pb, "Chest", 10.0 * c); pitch_nose(pb, "Neck", -6.0 * c + 5.0)
        pitch_nose(pb, "Head", -7.0 * c - 4.0)
        for side, off in (("L", 0.14), ("R", -0.14)):
            fsw, flf = math.sin(a + 0.55 + off), max(0.0, math.cos(a + 0.55 + off))
            leg_fwd(pb, f"FrontUpLeg.{side}", 36.0 * fsw + 10.0 * flf)
            leg_fwd(pb, f"FrontLowLeg.{side}", -34.0 * flf - 10.0)
            leg_fwd(pb, f"FrontFoot.{side}", 24.0 * flf)
            bsw, blf = -math.sin(a + off), max(0.0, -math.cos(a + off))
            leg_fwd(pb, f"BackUpLeg.{side}", 38.0 * bsw + 8.0 * blf)
            leg_fwd(pb, f"BackLowLeg.{side}", 32.0 * blf)
            leg_fwd(pb, f"BackFoot.{side}", -20.0 * blf)
        tail_wave(pb, a, 14.0, 10.0, -8.0)

    def pose_charge(pb, t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        pb["Hips"].location = (0.0, 0.0, max(0.0, s) * 0.036 - 0.025)
        pitch_nose(pb, "Hips", -10.0 * c - 5.0); pitch_nose(pb, "Spine", 9.0 * c - 4.0)
        pitch_nose(pb, "Chest", 8.0 * c - 8.0); pitch_nose(pb, "Neck", -14.0)
        pitch_nose(pb, "Head", -18.0 + 4.0 * s)
        for side, off in (("L", 0.25), ("R", -0.25)):
            fsw, flf = math.sin(a + 0.4 + off), max(0.0, math.cos(a + 0.4 + off))
            leg_fwd(pb, f"FrontUpLeg.{side}", 34.0 * fsw); leg_fwd(pb, f"FrontLowLeg.{side}", -30.0 * flf - 12.0)
            bsw, blf = -math.sin(a + off), max(0.0, -math.cos(a + off))
            leg_fwd(pb, f"BackUpLeg.{side}", 40.0 * bsw); leg_fwd(pb, f"BackLowLeg.{side}", 28.0 * blf)
        tail_wave(pb, a, 10.0, 8.0, -10.0)

    def pose_attack(pb, t):
        if t < 0.34:
            e = (t / 0.34) ** 2
            pb["Hips"].location = (-0.02 * e, 0.0, 0.03 * e)
            pitch_nose(pb, "Hips", 10.0 * e); pitch_nose(pb, "Spine", 10.0 * e)
            pitch_nose(pb, "Chest", 13.0 * e); pitch_nose(pb, "Neck", 9.0 * e); pitch_nose(pb, "Head", 13.0 * e)
            leg_fwd(pb, "FrontUpLeg.L", 36.0 * e); leg_fwd(pb, "FrontLowLeg.L", -36.0 * e)
            leg_fwd(pb, "FrontUpLeg.R", 26.0 * e); leg_fwd(pb, "FrontLowLeg.R", -28.0 * e)
            leg_fwd(pb, "BackUpLeg.L", -12.0 * e); leg_fwd(pb, "BackUpLeg.R", -12.0 * e)
            tail_wave(pb, t * math.pi * 2.0, 12.0, 8.0, 5.0 * e)
        elif t < 0.58:
            u = (t - 0.34) / 0.24
            e = 1.0 - (1.0 - u) ** 2
            k = 1.0 - e
            pb["Hips"].location = (0.065 * e - 0.02 * k, 0.0, -0.022 * e + 0.03 * k)
            pitch_nose(pb, "Hips", -10.0 * e + 10.0 * k); pitch_nose(pb, "Spine", -14.0 * e + 10.0 * k)
            pitch_nose(pb, "Chest", -16.0 * e + 13.0 * k, yaw_deg=12.0 * e)
            pitch_nose(pb, "Neck", -12.0 * e + 9.0 * k)
            pitch_nose(pb, "Head", -22.0 * e + 13.0 * k, yaw_deg=-10.0 * e)
            leg_fwd(pb, "FrontUpLeg.L", 52.0 * e + 36.0 * k); leg_fwd(pb, "FrontLowLeg.L", -12.0 * e - 36.0 * k)
            leg_fwd(pb, "FrontUpLeg.R", -18.0 * e + 26.0 * k); leg_fwd(pb, "FrontLowLeg.R", -24.0 * e - 28.0 * k)
            leg_fwd(pb, "BackUpLeg.L", -28.0 * e - 12.0 * k); leg_fwd(pb, "BackUpLeg.R", -28.0 * e - 12.0 * k)
            tail_wave(pb, t * math.pi * 3.0, 20.0, 10.0, -10.0)
        else:
            k = 1.0 - (t - 0.58) / 0.42
            pb["Hips"].location = (0.065 * k, 0.0, -0.022 * k)
            pitch_nose(pb, "Hips", -10.0 * k); pitch_nose(pb, "Spine", -14.0 * k)
            pitch_nose(pb, "Chest", -16.0 * k, yaw_deg=12.0 * k); pitch_nose(pb, "Neck", -12.0 * k)
            pitch_nose(pb, "Head", -22.0 * k, yaw_deg=-10.0 * k)
            leg_fwd(pb, "FrontUpLeg.L", 52.0 * k); leg_fwd(pb, "FrontLowLeg.L", -12.0 * k)
            leg_fwd(pb, "FrontUpLeg.R", -18.0 * k); leg_fwd(pb, "FrontLowLeg.R", -24.0 * k)
            leg_fwd(pb, "BackUpLeg.L", -28.0 * k); leg_fwd(pb, "BackUpLeg.R", -28.0 * k)
            tail_wave(pb, t * math.pi * 2.0, 14.0 * k, 6.0 * k, -10.0 * k)

    def pose_death(pb, t):
        if t < 0.28:
            u = t / 0.28
            e = math.sin(u * math.pi * 0.5)
            pb["Hips"].location = (-0.02 * e, 0.0, 0.055 * e)
            pitch_nose(pb, "Hips", 14.0 * e, roll_deg=12.0 * e)
            pitch_nose(pb, "Chest", 20.0 * e); pitch_nose(pb, "Head", 24.0 * e, yaw_deg=-16.0 * e)
            leg_fwd(pb, "FrontUpLeg.L", 35.0 * e); leg_fwd(pb, "FrontUpLeg.R", 24.0 * e)
            leg_fwd(pb, "BackUpLeg.L", -18.0 * e); leg_fwd(pb, "BackUpLeg.R", -14.0 * e)
            tail_wave(pb, u * math.pi, 18.0, 8.0, 6.0 * e)
        else:
            u = min(1.0, (t - 0.28) / 0.60)
            e = 1.0 - (1.0 - u) ** 3
            k = 1.0 - e
            pb["Hips"].location = (-0.02, 0.0, 0.055 * k - 0.145 * e)
            add_rot(pb, "Hips", pitch=math.radians(-14.0 * k + 6.0 * e), roll=math.radians(-10.0 * k - 84.0 * e))
            pitch_nose(pb, "Spine", 4.0 * e); pitch_nose(pb, "Chest", 20.0 * k - 8.0 * e)
            pitch_nose(pb, "Neck", -10.0 * e); pitch_nose(pb, "Head", 24.0 * k - 22.0 * e, yaw_deg=-16.0 * k + 18.0 * e)
            leg_fwd(pb, "FrontUpLeg.L", 35.0 * k + 22.0 * e); leg_fwd(pb, "FrontLowLeg.L", -26.0 * e)
            leg_fwd(pb, "FrontUpLeg.R", 24.0 * k - 10.0 * e); leg_fwd(pb, "FrontLowLeg.R", -16.0 * e)
            leg_fwd(pb, "BackUpLeg.L", -18.0 * k + 14.0 * e); leg_fwd(pb, "BackLowLeg.L", 16.0 * e)
            leg_fwd(pb, "BackUpLeg.R", -14.0 * k - 8.0 * e)
            for i in range(1, 6):
                pitch_nose(pb, f"Tail{i}", -6.0 * e, yaw_deg=-12.0 * e)

    make_action("Boss_Idle", 48, pose_idle, step=4)
    make_action("Boss_Walk", 28, pose_walk, step=2)
    make_action("Boss_Run", 16, pose_run, step=2)
    make_action("Boss_Charge", 16, pose_charge, step=2)
    make_action("Boss_Attack", 20, pose_attack, step=2)
    make_action("Boss_Death", 32, pose_death, step=2)

    if qa_dir:
        os.makedirs(qa_dir, exist_ok=True)
        scene = bpy.context.scene
        scene.render.engine = 'BLENDER_EEVEE_NEXT'
        scene.render.resolution_x, scene.render.resolution_y = 560, 420
        scene.world = bpy.data.worlds.new('W')
        scene.world.use_nodes = True
        scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.14, 0.16, 0.22, 1)
        cam_d = bpy.data.cameras.new('C')
        cam = bpy.data.objects.new('C', cam_d)
        scene.collection.objects.link(cam)
        cam.location = (0.28, -1.45, 0.44)
        cam.rotation_euler = (mathutils.Vector((0.0, 0.0, 0.22)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.camera = cam
        for loc, en, col in [((1.8, -1.8, 1.8), 140, (1.0, 0.94, 0.85)), ((-1.6, 1.4, 1.4), 75, (0.65, 0.80, 1.0))]:
            ld = bpy.data.lights.new('L', 'POINT'); ld.energy = en; ld.color = col
            lo = bpy.data.objects.new('L', ld); lo.location = loc; scene.collection.objects.link(lo)
        for act_name, frame, out_name in [
            ("Boss_Idle", 12, "pose_idle.png"), ("Boss_Walk", 7, "pose_walk.png"),
            ("Boss_Run", 4, "pose_run.png"), ("Boss_Attack", 6, "pose_attack_windup.png"),
            ("Boss_Attack", 11, "pose_attack_lunge.png"), ("Boss_Death", 30, "pose_death.png"),
        ]:
            arm.animation_data.action = bpy.data.actions[act_name]
            scene.frame_set(frame)
            scene.render.filepath = os.path.join(qa_dir, out_name)
            bpy.ops.render.render(write_still=True)

    bpy.context.scene.frame_set(0)
    arm.animation_data.action = None
    os.makedirs(os.path.dirname(os.path.abspath(out_glb)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_glb, export_format='GLB', use_selection=False, export_apply=False,
        export_texcoords=True, export_normals=True, export_materials='EXPORT',
        export_image_format='WEBP', export_image_quality=82,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_yup=True,
        export_animations=True, export_nla_strips=True, export_force_sampling=True,
    )
    print(f"EXPORTED {out_glb} size_kb={os.path.getsize(out_glb)/1024:.1f} actions={list(bpy.data.actions.keys())}")


def main():
    args = parse_args()
    build_boss(args.raw, args.out, args.qa_dir)


if __name__ == "__main__":
    main()
