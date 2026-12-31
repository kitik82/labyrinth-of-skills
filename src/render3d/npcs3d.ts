import * as THREE from 'three';
import type { RealtimeState, RtEnemy } from '../core/realtime/types.ts';
import type { NpcEntity } from '../core/types/index.ts';
import { applyCharacterStylized } from './stylizedShader.ts';
import type { PBRTextureBank } from './textures.ts';
import { aimAngleToYaw, disposeObject3D } from './types.ts';

function wrapAngle(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function createHaloShadowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.5, midColor);
  grad.addColorStop(0.84, outerColor);
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createTargetRingTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = '#e5d4b2';
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#38251a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 53, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#aa2922';
  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e8d9bc';
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#be221c';
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(48, 30, 18, 0.38)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 28, cy - 18);
  ctx.lineTo(cx + 22, cy + 28);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSteleRuneTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#070b10';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#42f4e8';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 22, w - 36, h - 44);

  // Upper sunburst / diamond eye sigil
  ctx.strokeStyle = '#ffe082';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(w / 2, 42);
  ctx.lineTo(w / 2 + 26, 78);
  ctx.lineTo(w / 2, 114);
  ctx.lineTo(w / 2 - 26, 78);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w / 2, 78, 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#56f8ee';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 4; i++) {
    const y = 134 + i * 24;
    ctx.beginPath();
    ctx.moveTo(32, y);
    ctx.lineTo(54, y + (i % 2 === 0 ? -6 : 6));
    ctx.lineTo(74, y);
    ctx.lineTo(96, y + (i % 2 === 0 ? 5 : -5));
    ctx.stroke();
  }

  ctx.strokeStyle = '#a4fff0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2, 114);
  ctx.lineTo(w / 2, 224);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Builds a sculpted tapering cloth cloak panel with ragged gothic swallowtail or tattered hem. */
function buildTatteredPanelGeo(widthTop: number, widthBot: number, height: number, teeth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-widthTop * 0.5, 0);
  shape.lineTo(widthTop * 0.5, 0);
  shape.quadraticCurveTo(widthBot * 0.44, -height * 0.45, widthBot * 0.5, -height);
  for (let i = teeth; i >= 1; i--) {
    const tMid = (i - 0.5) / teeth;
    const tEnd = (i - 1) / teeth;
    const xMid = THREE.MathUtils.lerp(-widthBot * 0.5, widthBot * 0.5, tMid);
    const xEnd = THREE.MathUtils.lerp(-widthBot * 0.5, widthBot * 0.5, tEnd);
    const notch = (i % 2 === 0 ? 0.14 : 0.22) * height;
    shape.lineTo(xMid, -height + notch);
    shape.lineTo(xEnd, -height - (i % 3 === 0 ? 0.05 * height : 0));
  }
  shape.quadraticCurveTo(-widthBot * 0.44, -height * 0.45, -widthTop * 0.5, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.006,
    bevelThickness: 0.006,
  });
  geo.translate(0, 0, -0.011);
  // Subtle billowing curve along -X
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const u = Math.min(1, Math.abs(y) / Math.max(0.01, height));
    const bow = Math.sin(u * Math.PI * 0.85) * 0.08 + (x * x) * 0.35;
    pos.setZ(i, z - bow);
  }
  geo.rotateY(-Math.PI / 2); // faces back along -X
  geo.computeVertexNormals();
  return geo;
}

/** Builds a smooth beveled ornate rug via ExtrudeGeometry with curved octagonal corners. */
function buildOrnateRugGeo(rx: number, rz: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const c = 0.22;
  s.moveTo(-rx + c, -rz);
  s.lineTo(rx - c, -rz);
  s.quadraticCurveTo(rx, -rz, rx, -rz + c);
  s.lineTo(rx, rz - c);
  s.quadraticCurveTo(rx, rz, rx - c, rz);
  s.lineTo(-rx + c, rz);
  s.quadraticCurveTo(-rx, rz, -rx, rz - c);
  s.lineTo(-rx, -rz + c);
  s.quadraticCurveTo(-rx, -rz, -rx + c, -rz);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.022,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.012,
    bevelThickness: 0.008,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted tapered beveled octagonal monolith stone (ancient stele). */
function buildChiseledMonolithGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hx = 0.21;
  const hz = 0.42;
  const bevel = 0.085;
  shape.moveTo(-hx + bevel, -hz);
  shape.lineTo(hx - bevel, -hz);
  shape.lineTo(hx, -hz + bevel);
  shape.lineTo(hx, hz - bevel);
  shape.lineTo(hx - bevel, hz);
  shape.lineTo(-hx + bevel, hz);
  shape.lineTo(-hx, hz - bevel);
  shape.lineTo(-hx, -hz + bevel);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.98,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 6,
    bevelSize: 0.025,
    bevelThickness: 0.028,
  });
  geo.rotateX(-Math.PI / 2); // vertical along +Y

  // Taper monolith organically upward + carve subtle ancient battle chip near upper corner
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const t = THREE.MathUtils.clamp(y / 2.02, 0, 1);
    const taper = THREE.MathUtils.lerp(1.06, 0.72, Math.pow(t, 1.35));
    x *= taper;
    z *= taper;
    if (t > 0.78 && z > 0.14) {
      x *= 0.88;
      z -= (t - 0.78) * 0.28;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted diamond-section tapered greatsword blade. */
function buildGreatswordBladeGeo(length: number, width: number, thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-width * 0.5, 0);
  s.lineTo(width * 0.5, 0);
  s.lineTo(width * 0.36, length * 0.82);
  s.lineTo(0, length);
  s.lineTo(-width * 0.36, length * 0.82);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thick,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: thick * 0.45,
    bevelThickness: thick * 0.5,
  });
  geo.translate(0, 0, -thick * 0.5);
  geo.rotateY(Math.PI / 2); // broad face visible from ±X
  geo.computeVertexNormals();
  return geo;
}

interface StrawBit {
  mesh: THREE.Mesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
}

interface NpcRig {
  id: NpcEntity['id'];
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  defaultYaw: number;
  currentYaw: number;
  canTurnToPlayer: boolean;
  capePivot?: THREE.Group;
  lanternMat?: THREE.MeshStandardMaterial;
  auraRing?: THREE.Mesh;
  auraMat?: THREE.MeshBasicMaterial;
  runeMat?: THREE.MeshStandardMaterial;
  motes?: THREE.Mesh[];
}

export class Npcs3D {
  public readonly group = new THREE.Group();

  private readonly textures: PBRTextureBank;
  private readonly ownedTextures: THREE.CanvasTexture[] = [];
  private readonly shadowTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly npcRigs = new Map<string, NpcRig>();

  // Training dummy spring rig
  private readonly dummyRoot = new THREE.Group();
  private readonly dummyPivot = new THREE.Group();
  private readonly dummyBaseYaw = aimAngleToYaw(Math.atan2(0.8, 3.0));
  private dummyTiltX = 0;
  private dummyTiltZ = 0;
  private dummyVelX = 0;
  private dummyVelZ = 0;
  private dummyPrevHitFlash = 0;
  private dummyShakeTimer = 0;
  private readonly dummyStrawBits: StrawBit[] = [];

  private readonly strawGeo: THREE.BufferGeometry;
  private readonly strawMat: THREE.MeshStandardMaterial;
  private readonly moteGeo: THREE.BufferGeometry;
  private readonly goldMoteMat: THREE.MeshBasicMaterial;
  private readonly cyanMoteMat: THREE.MeshBasicMaterial;

  private elapsed = 0;

  constructor(textures: PBRTextureBank) {
    this.textures = textures;
    this.group.name = 'npcs3d';

    this.strawGeo = new THREE.ConeGeometry(0.016, 0.13, 5);
    this.strawGeo.rotateZ(Math.PI / 2);
    this.strawMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xdcb45c,
        roughness: 0.9,
        metalness: 0.0,
      }),
      0xffe0a8,
      0.38
    );

    this.moteGeo = new THREE.OctahedronGeometry(0.032, 0);
    this.goldMoteMat = new THREE.MeshBasicMaterial({
      color: 0xffe28a,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.cyanMoteMat = new THREE.MeshBasicMaterial({
      color: 0x5ff6ec,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.npcRigs.set('broken_man', this.buildBrokenMan());
    this.npcRigs.set('lost_king_dwarf', this.buildLostKingDwarf());
    this.npcRigs.set('ainshar', this.buildAinshar());
    this.npcRigs.set('ancient_stele', this.buildAncientStele());
    for (const [, rig] of this.npcRigs) {
      this.group.add(rig.root);
    }

    this.buildTrainingDummy();
    this.group.add(this.dummyRoot);
  }

  private trackTex(tex: THREE.CanvasTexture): THREE.CanvasTexture {
    this.ownedTextures.push(tex);
    return tex;
  }

  private createShadowDisc(
    radius: number,
    innerColor: string,
    midColor: string,
    outerColor: string
  ): THREE.Mesh {
    const key = `${innerColor}|${midColor}|${outerColor}`;
    let tex = this.shadowTexCache.get(key);
    if (!tex) {
      tex = this.trackTex(createHaloShadowTexture(innerColor, midColor, outerColor));
      this.shadowTexCache.set(key, tex);
    }
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.018;
    return mesh;
  }

  // -------------------------------------------------------------------------
  // 1. BROKEN MAN (16, 58) — weary veteran under deep tattered gothic hood
  // -------------------------------------------------------------------------
  private buildBrokenMan(): NpcRig {
    const root = new THREE.Group();
    root.name = 'npc_broken_man';
    const defaultYaw = aimAngleToYaw(Math.PI * 0.5);
    root.rotation.y = defaultYaw;

    root.add(
      this.createShadowDisc(0.78, 'rgba(8,6,12,0.76)', 'rgba(28,22,20,0.36)', 'rgba(65,52,36,0.06)')
    );

    const cloakTex = this.textures.get('cloth_blue', 1.2, 1.5);
    const leatherTex = this.textures.get('leather', 1, 1);
    const barkTex = this.textures.get('bark', 1, 2);
    const ironTex = this.textures.get('iron', 1, 1);

    const cloakMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x4b515e,
        map: cloakTex.map,
        normalMap: cloakTex.normalMap,
        roughnessMap: cloakTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.04,
        side: THREE.DoubleSide,
      }),
      0xb8d6ff,
      0.45
    );
    const brownMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x583f32,
        map: leatherTex.map,
        normalMap: leatherTex.normalMap,
        roughnessMap: leatherTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.05,
      }),
      0xb8d6ff,
      0.45
    );
    const skinMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xbb927b,
        roughness: 0.78,
        metalness: 0.02,
      }),
      0xb8d6ff,
      0.42
    );
    const scarMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xdfb9a8,
        roughness: 0.68,
      }),
      0xb8d6ff,
      0.40
    );
    const hairMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x7b7876,
        roughness: 0.9,
      }),
      0xb8d6ff,
      0.45
    );
    const woodMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x4b3626,
        map: barkTex.map,
        normalMap: barkTex.normalMap,
        roughness: 0.9,
      }),
      0xb8d6ff,
      0.45
    );
    const ironMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x7d8898,
        map: ironTex.map,
        normalMap: ironTex.normalMap,
        roughnessMap: ironTex.roughnessMap,
        metalness: 0.86,
        roughness: 0.38,
      }),
      0xb8d6ff,
      0.48
    );
    const emberEyeMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xffd58a,
        emissive: new THREE.Color(0xffb852),
        emissiveIntensity: 2.2,
        roughness: 0.2,
        toneMapped: false,
      }),
      0xffe0a0,
      0.45
    );

    const bodyPivot = new THREE.Group();
    bodyPivot.rotation.z = -0.14;
    root.add(bodyPivot);

    // Sculpted cuffed leather boots & stance legs (LatheGeometry 14 segs)
    const bootPts = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.095, 0.0),
      new THREE.Vector2(0.092, 0.09),
      new THREE.Vector2(0.075, 0.28),
      new THREE.Vector2(0.098, 0.34), // turned boot cuff
      new THREE.Vector2(0.088, 0.62),
      new THREE.Vector2(0.01, 0.64),
    ];
    const legGeo = new THREE.LatheGeometry(bootPts, 14);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, brownMat);
      leg.position.set(side * 0.04, 0.02, side * 0.14);
      leg.rotation.z = side === 1 ? 0.08 : -0.05;
      leg.castShadow = true;
      bodyPivot.add(leg);

      const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.12, 5, 10), brownMat);
      foot.rotation.z = Math.PI / 2;
      foot.position.set(side * 0.05 + 0.07, 0.055, side * 0.14);
      foot.castShadow = true;
      root.add(foot);
    }

    // Sculpted padded gambeson torso (LatheGeometry 16 segs)
    const torsoPts = [
      new THREE.Vector2(0.01, 0.56),
      new THREE.Vector2(0.28, 0.58),
      new THREE.Vector2(0.24, 0.78), // belted waist
      new THREE.Vector2(0.29, 1.06), // broad weary chest
      new THREE.Vector2(0.27, 1.24),
      new THREE.Vector2(0.16, 1.33),
      new THREE.Vector2(0.01, 1.35),
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), brownMat);
    torso.scale.set(0.86, 1, 1.22);
    torso.castShadow = true;
    bodyPivot.add(torso);

    // Swept shoulder cowl & belt
    const cowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.42, 0.32, 16, 1, true),
      cloakMat
    );
    cowl.scale.set(0.92, 1, 1.18);
    cowl.position.set(-0.02, 1.22, 0);
    cowl.castShadow = true;
    bodyPivot.add(cowl);

    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 8, 16), brownMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(0.88, 1.18, 1);
    belt.position.set(0.02, 0.78, 0);
    bodyPivot.add(belt);

    // Layered ragged gothic cloak panels (curved billowing ExtrudeGeometry)
    const mainCloak = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.48, 1.08, 18, 1, true, Math.PI * 0.28, Math.PI * 1.44),
      cloakMat
    );
    mainCloak.position.set(-0.05, 0.76, 0);
    mainCloak.rotation.y = Math.PI * 0.5;
    mainCloak.castShadow = true;
    bodyPivot.add(mainCloak);

    const backPanel = new THREE.Mesh(buildTatteredPanelGeo(0.56, 0.74, 1.12, 5), cloakMat);
    backPanel.position.set(-0.22, 1.24, 0);
    backPanel.rotation.z = -0.14;
    backPanel.castShadow = true;
    bodyPivot.add(backPanel);

    for (const side of [-1, 1]) {
      const sideDrape = new THREE.Mesh(buildTatteredPanelGeo(0.28, 0.36, 0.92, 3), cloakMat);
      sideDrape.position.set(-0.08, 1.22, side * 0.28);
      sideDrape.rotation.set(side * 0.14, side * 0.75, -0.06);
      sideDrape.castShadow = true;
      bodyPivot.add(sideDrape);
    }

    // Arms leaning on staff
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.42, 6, 12), cloakMat);
    rightArm.position.set(0.21, 1.04, 0.30);
    rightArm.rotation.set(0.14, 0, 0.58);
    rightArm.castShadow = true;
    bodyPivot.add(rightArm);

    const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), skinMat);
    rightHand.position.set(0.38, 0.94, 0.33);
    bodyPivot.add(rightHand);

    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.38, 6, 12), cloakMat);
    leftArm.position.set(0.04, 0.98, -0.32);
    leftArm.rotation.z = 0.24;
    leftArm.castShadow = true;
    bodyPivot.add(leftArm);

    // Sculpted scarred head under deep gothic drooping hood
    const headPivot = new THREE.Group();
    headPivot.position.set(0.08, 1.44, 0);
    headPivot.rotation.z = -0.1;
    bodyPivot.add(headPivot);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), skinMat);
    head.scale.set(1.02, 1.08, 0.95);
    head.castShadow = true;
    headPivot.add(head);

    // Draped sculpted grey beard
    const beardPts = [
      new THREE.Vector2(0.008, -0.24),
      new THREE.Vector2(0.055, -0.17),
      new THREE.Vector2(0.105, -0.06),
      new THREE.Vector2(0.11, 0.02),
    ];
    const beard = new THREE.Mesh(new THREE.LatheGeometry(beardPts, 12), hairMat);
    beard.position.set(0.085, -0.04, 0);
    beard.scale.set(0.84, 1.0, 1.12);
    headPivot.add(beard);

    // Jagged pale scar across cheek
    const scar = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.13, 3, 6), scarMat);
    scar.position.set(0.155, 0.01, -0.056);
    scar.rotation.x = 0.4;
    headPivot.add(scar);

    // Faint glowing weary eyes peering out of deep hood shadow
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 6), emberEyeMat);
      eye.position.set(0.15, 0.032, side * 0.055);
      headPivot.add(eye);
    }

    // Deep tattered gothic hood overhanging brow + drooping pointed tip behind
    const hoodPts = [
      new THREE.Vector2(0.015, 0.34),
      new THREE.Vector2(0.085, 0.22),
      new THREE.Vector2(0.195, 0.10),
      new THREE.Vector2(0.225, -0.02),
      new THREE.Vector2(0.20, -0.10),
    ];
    const hoodGeo = new THREE.LatheGeometry(hoodPts, 16, 0, Math.PI * 1.48);
    const hood = new THREE.Mesh(hoodGeo, cloakMat);
    hood.rotation.order = 'ZYX';
    hood.rotation.set(0.0, Math.PI * 0.76, 0.42);
    hood.position.set(0.01, 0.06, 0);
    hood.castShadow = true;
    headPivot.add(hood);

    // Gnarled twisted ironwood staff using TubeGeometry along CatmullRomCurve3
    const staffGroup = new THREE.Group();
    staffGroup.position.set(0.48, 0.0, 0.34);
    root.add(staffGroup);

    const staffCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, 0),
      new THREE.Vector3(-0.02, 0.48, 0.02),
      new THREE.Vector3(0.03, 0.96, -0.02),
      new THREE.Vector3(-0.01, 1.38, 0.01),
      new THREE.Vector3(0.04, 1.62, 0),
    ]);
    const shaft = new THREE.Mesh(new THREE.TubeGeometry(staffCurve, 18, 0.03, 10, false), woodMat);
    shaft.castShadow = true;
    staffGroup.add(shaft);

    const ferrule = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.15, 10), ironMat);
    ferrule.rotation.x = Math.PI;
    ferrule.position.y = 0.07;
    staffGroup.add(ferrule);

    const topCollar = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.014, 8, 14), ironMat);
    topCollar.rotation.x = Math.PI / 2;
    topCollar.position.set(0.03, 1.54, 0);
    staffGroup.add(topCollar);

    const crook = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 8, 16, Math.PI * 1.45), ironMat);
    crook.position.set(0.05, 1.65, 0);
    staffGroup.add(crook);

    return {
      id: 'broken_man',
      root,
      bodyPivot,
      headPivot,
      defaultYaw,
      currentYaw: defaultYaw,
      canTurnToPlayer: true,
    };
  }

  // -------------------------------------------------------------------------
  // 2. LOST KING DWARF (26, 57) — stout royal merchant w/ curved rug & braids
  // -------------------------------------------------------------------------
  private buildLostKingDwarf(): NpcRig {
    const root = new THREE.Group();
    root.name = 'npc_lost_king_dwarf';
    const defaultYaw = aimAngleToYaw(Math.atan2(1.0, -0.35));
    root.rotation.y = defaultYaw;

    root.add(
      this.createShadowDisc(0.92, 'rgba(20,12,6,0.74)', 'rgba(130,78,28,0.24)', 'rgba(180,105,32,0.05)')
    );

    const rugTex = this.textures.get('cloth_red', 1.5, 1.5);
    const leatherTex = this.textures.get('leather', 1, 1);
    const ironTex = this.textures.get('iron', 1, 1);
    const brassTex = this.textures.get('brass', 1, 1);
    const woodTex = this.textures.get('wood', 1, 1);

    const rugMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x7e2522,
        map: rugTex.map,
        normalMap: rugTex.normalMap,
        roughness: 0.92,
      }),
      0xffe0a8,
      0.26
    );
    const brassMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xdeb152,
        map: brassTex.map,
        normalMap: brassTex.normalMap,
        roughnessMap: brassTex.roughnessMap,
        metalness: 0.88,
        roughness: 0.32,
      }),
      0xffe094,
      0.48
    );
    const ironMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x747e8d,
        map: ironTex.map,
        normalMap: ironTex.normalMap,
        roughnessMap: ironTex.roughnessMap,
        metalness: 0.86,
        roughness: 0.36,
      }),
      0xb8d6ff,
      0.46
    );
    const leatherMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x5c3c27,
        map: leatherTex.map,
        normalMap: leatherTex.normalMap,
        roughness: 0.86,
      }),
      0xb8d6ff,
      0.45
    );
    const furMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x4c413a,
        map: leatherTex.map,
        roughness: 0.94,
      }),
      0xb8d6ff,
      0.45
    );
    const tunicMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x732024,
        map: rugTex.map,
        roughness: 0.88,
        side: THREE.DoubleSide,
      }),
      0xb8d6ff,
      0.45
    );
    const skinMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xd39d7e,
        roughness: 0.72,
      }),
      0xb8d6ff,
      0.42
    );
    const beardMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x7d5a42,
        roughness: 0.9,
      }),
      0xb8d6ff,
      0.45
    );
    const sackMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x917755,
        map: leatherTex.map,
        roughness: 0.92,
      }),
      0xb8d6ff,
      0.38
    );
    const woodMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x6b4b32,
        map: woodTex.map,
        roughness: 0.86,
      }),
      0xb8d6ff,
      0.38
    );
    const lanternMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xffd27a,
        emissive: new THREE.Color(0xff9c2e),
        emissiveIntensity: 3.0,
        roughness: 0.2,
        toneMapped: false,
      }),
      0xffe094,
      0.52
    );

    // Curved ornate woven merchant rug with rounded gilded trim
    const rugTrim = new THREE.Mesh(buildOrnateRugGeo(0.68, 0.56), brassMat);
    rugTrim.position.set(0.08, 0.008, 0.04);
    root.add(rugTrim);

    const rug = new THREE.Mesh(buildOrnateRugGeo(0.62, 0.5), rugMat);
    rug.position.set(0.08, 0.016, 0.04);
    rug.receiveShadow = true;
    root.add(rug);

    // Sculpted bulbous cinched trade sack (LatheGeometry 14 segs)
    const sackPts = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.18, 0.02),
      new THREE.Vector2(0.24, 0.16),
      new THREE.Vector2(0.20, 0.34),
      new THREE.Vector2(0.075, 0.44), // cinched neck
      new THREE.Vector2(0.135, 0.54), // flared top ruffle
      new THREE.Vector2(0.02, 0.54),
    ];
    const sack = new THREE.Mesh(new THREE.LatheGeometry(sackPts, 14), sackMat);
    sack.position.set(-0.34, 0.02, -0.32);
    sack.castShadow = true;
    root.add(sack);

    const sackRope = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.016, 6, 12), leatherMat);
    sackRope.rotation.x = Math.PI / 2;
    sackRope.position.set(-0.34, 0.46, -0.32);
    root.add(sackRope);

    // Rounded banded coin chest (barrel-lid chest)
    const chestBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.22, 12), woodMat);
    chestBase.scale.set(1.05, 1, 0.9);
    chestBase.position.set(0.38, 0.11, -0.32);
    chestBase.rotation.y = 0.32;
    chestBase.castShadow = true;
    root.add(chestBase);

    const chestBand = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.014, 6, 14), brassMat);
    chestBand.rotation.x = Math.PI / 2;
    chestBand.position.set(0.38, 0.18, -0.32);
    root.add(chestBand);

    // Rounded gothic brass lantern atop chest
    const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.045, 12), brassMat);
    lanternBase.position.set(0.38, 0.24, -0.32);
    root.add(lanternBase);

    const lanternGlass = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), lanternMat);
    lanternGlass.scale.set(0.92, 1.25, 0.92);
    lanternGlass.position.set(0.38, 0.33, -0.32);
    root.add(lanternGlass);

    for (let bar = 0; bar < 4; bar++) {
      const a = (bar * Math.PI) / 2;
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), brassMat);
      rib.position.set(0.38 + Math.cos(a) * 0.065, 0.33, -0.32 + Math.sin(a) * 0.065);
      root.add(rib);
    }

    const lanternTop = new THREE.Mesh(new THREE.ConeGeometry(0.092, 0.085, 12), brassMat);
    lanternTop.position.set(0.38, 0.44, -0.32);
    root.add(lanternTop);

    // Dwarf body (~1.26m tall, stout royal barrel chest!)
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    for (const side of [-1, 1]) {
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.1, 6, 12), leatherMat);
      boot.rotation.z = Math.PI / 2;
      boot.position.set(0.05, 0.08, side * 0.16);
      boot.castShadow = true;
      bodyPivot.add(boot);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.095, 0.28, 14), leatherMat);
      leg.position.set(0, 0.24, side * 0.16);
      leg.castShadow = true;
      bodyPivot.add(leg);
    }

    // Barrel-chested sculpted royal tunic (LatheGeometry 16 segs)
    const torsoPts = [
      new THREE.Vector2(0.01, 0.34),
      new THREE.Vector2(0.34, 0.36), // flared gold hem
      new THREE.Vector2(0.32, 0.56), // stout belly
      new THREE.Vector2(0.35, 0.78), // wide barrel chest
      new THREE.Vector2(0.28, 0.92),
      new THREE.Vector2(0.02, 0.94),
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), tunicMat);
    torso.scale.set(0.88, 1, 1.24);
    torso.castShadow = true;
    bodyPivot.add(torso);

    const hemTrim = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.02, 8, 18), brassMat);
    hemTrim.rotation.x = Math.PI / 2;
    hemTrim.scale.set(0.9, 1.24, 1);
    hemTrim.position.y = 0.36;
    bodyPivot.add(hemTrim);

    // Royal crimson draped merchant mantle behind shoulders
    const royalCape = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.44, 0.74, 16, 1, true, Math.PI * 0.3, Math.PI * 1.4),
      tunicMat
    );
    royalCape.position.set(-0.08, 0.56, 0);
    royalCape.rotation.y = Math.PI * 0.5;
    royalCape.castShadow = true;
    bodyPivot.add(royalCape);

    // Wide belt + ornate brass buckle
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.044, 8, 18), leatherMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(0.88, 1.24, 1);
    belt.position.set(0, 0.50, 0);
    bodyPivot.add(belt);

    const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.045, 8), brassMat);
    buckle.rotation.z = Math.PI / 2;
    buckle.position.set(0.285, 0.50, 0);
    bodyPivot.add(buckle);

    // Plush ruffled fur mantle collar (10 overlapping rounded tufts)
    for (let f = 0; f < 10; f++) {
      const a = (f * Math.PI * 2) / 10;
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), furMat);
      tuft.scale.set(1.05, 0.82, 1.15);
      tuft.position.set(Math.cos(a) * 0.25, 0.89, Math.sin(a) * 0.34);
      tuft.castShadow = true;
      bodyPivot.add(tuft);
    }

    // Fluted iron/brass pauldrons & stout arms
    for (const side of [-1, 1]) {
      const pauldron = new THREE.Mesh(
        new THREE.SphereGeometry(0.175, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
        ironMat
      );
      pauldron.position.set(0, 0.86, side * 0.38);
      pauldron.rotation.x = side * 0.38;
      pauldron.castShadow = true;
      bodyPivot.add(pauldron);

      const pTrim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.016, 6, 14), brassMat);
      pTrim.position.set(0, 0.83, side * 0.39);
      pTrim.rotation.x = side * 0.38;
      bodyPivot.add(pTrim);

      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.26, 6, 12), tunicMat);
      arm.position.set(0.08, 0.68, side * 0.39);
      arm.rotation.z = side === 1 ? 0.36 : 0.18;
      arm.castShadow = true;
      bodyPivot.add(arm);

      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), skinMat);
      fist.position.set(0.16, 0.52, side * 0.41);
      bodyPivot.add(fist);
    }

    // Head, rich sculpted braided beard w/ brass rings, ornate crown-circlet
    const headPivot = new THREE.Group();
    headPivot.position.set(0.02, 1.07, 0);
    bodyPivot.add(headPivot);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), skinMat);
    head.scale.set(1.02, 0.96, 1.0);
    head.castShadow = true;
    headPivot.add(head);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), skinMat);
    nose.position.set(0.192, -0.01, 0);
    headPivot.add(nose);

    // Sculpted intertwined beard braids (LatheGeometry curved ropes + brass clasps)
    for (let b = -1; b <= 1; b++) {
      const len = b === 0 ? 0.52 : 0.40;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.15, -0.06, b * 0.105),
        new THREE.Vector3(0.20, -len * 0.45, b * 0.12),
        new THREE.Vector3(0.16, -len * 0.85, b * 0.08),
        new THREE.Vector3(0.14, -len, b * 0.06),
      ]);
      const braid = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 12, b === 0 ? 0.068 : 0.046, 10, false),
        beardMat
      );
      braid.castShadow = true;
      headPivot.add(braid);

      const clasp = new THREE.Mesh(new THREE.TorusGeometry(b === 0 ? 0.072 : 0.05, 0.016, 6, 12), brassMat);
      clasp.rotation.x = Math.PI / 2;
      clasp.position.set(0.19, -len * 0.56, b * 0.11);
      headPivot.add(clasp);

      const tipCap = new THREE.Mesh(new THREE.SphereGeometry(b === 0 ? 0.045 : 0.032, 8, 6), brassMat);
      tipCap.position.set(0.14, -len, b * 0.06);
      headPivot.add(tipCap);
    }

    // Sweeping handlebar mustache
    for (const side of [-1, 1]) {
      const stacheCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.18, -0.055, side * 0.02),
        new THREE.Vector3(0.20, -0.07, side * 0.10),
        new THREE.Vector3(0.17, -0.095, side * 0.16),
      ]);
      const st = new THREE.Mesh(new THREE.TubeGeometry(stacheCurve, 8, 0.028, 8, false), beardMat);
      headPivot.add(st);
    }

    const eyeMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({ color: 0x241d15, roughness: 0.3 }),
      0xb8d6ff,
      0.38
    );
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 6), eyeMat);
      eye.position.set(0.172, 0.032, side * 0.066);
      headPivot.add(eye);
    }

    // Tarnished royal golden crown-circlet with sculpted gem cabochon
    const crownBand = new THREE.Mesh(new THREE.TorusGeometry(0.174, 0.026, 8, 18), brassMat);
    crownBand.rotation.x = Math.PI / 2;
    crownBand.position.y = 0.115;
    headPivot.add(crownBand);

    for (let c = 0; c < 5; c++) {
      const ang = (c * Math.PI * 2) / 5;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.034, c === 0 ? 0.12 : 0.08, 6), brassMat);
      spike.position.set(Math.cos(ang) * 0.172, 0.172, Math.sin(ang) * 0.172);
      headPivot.add(spike);
    }
    const gemMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xd9382c,
        emissive: new THREE.Color(0x6e0e08),
        emissiveIntensity: 0.8,
        roughness: 0.16,
      }),
      0xff9482,
      0.45
    );
    const crownGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), gemMat);
    crownGem.position.set(0.195, 0.118, 0);
    headPivot.add(crownGem);

    return {
      id: 'lost_king_dwarf',
      root,
      bodyPivot,
      headPivot,
      defaultYaw,
      currentYaw: defaultYaw,
      canTurnToPlayer: true,
      lanternMat,
    };
  }

  // -------------------------------------------------------------------------
  // 3. AINSHAR (47, 10) — gleaming fluted paladin in silver-gold plate
  // -------------------------------------------------------------------------
  private buildAinshar(): NpcRig {
    const root = new THREE.Group();
    root.name = 'npc_ainshar';
    const defaultYaw = aimAngleToYaw(Math.atan2(2, -5));
    root.rotation.y = defaultYaw;

    root.add(
      this.createShadowDisc(0.98, 'rgba(20,16,8,0.70)', 'rgba(235,190,82,0.32)', 'rgba(255,212,96,0.08)')
    );

    const ironTex = this.textures.get('iron', 1, 1);
    const brassTex = this.textures.get('brass', 1, 1);
    const plasterTex = this.textures.get('plaster', 1, 1.4);

    const plateMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xe9e6de,
        map: ironTex.map,
        normalMap: ironTex.normalMap,
        roughnessMap: ironTex.roughnessMap,
        metalness: 0.9,
        roughness: 0.22,
      }),
      0xffe094,
      0.50
    );
    const goldMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xf2cb66,
        map: brassTex.map,
        normalMap: brassTex.normalMap,
        roughnessMap: brassTex.roughnessMap,
        metalness: 0.88,
        roughness: 0.26,
      }),
      0xffe094,
      0.52
    );
    const capeMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xf5edda,
        map: plasterTex.map,
        normalMap: plasterTex.normalMap,
        roughness: 0.82,
        side: THREE.DoubleSide,
      }),
      0xffe094,
      0.48
    );
    const skinMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xe6c8b2,
        roughness: 0.62,
      }),
      0xffe094,
      0.45
    );
    const hairMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xebedf2,
        roughness: 0.52,
        metalness: 0.14,
      }),
      0xffe094,
      0.50
    );
    const bladeGlowMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xffecb0,
        emissive: new THREE.Color(0xffc84a),
        emissiveIntensity: 2.6,
        roughness: 0.15,
        toneMapped: false,
      }),
      0xffe094,
      0.52
    );

    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xffd966,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const auraRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.94, 32), auraMat);
    auraRing.rotation.x = -Math.PI / 2;
    auraRing.position.y = 0.04;
    root.add(auraRing);

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Sculpted articulated greaves & pointed knightly sabatons (LatheGeometry 14 segs)
    const greavePts = [
      new THREE.Vector2(0.01, 0.04),
      new THREE.Vector2(0.072, 0.06),
      new THREE.Vector2(0.088, 0.34), // calf flare
      new THREE.Vector2(0.078, 0.48),
      new THREE.Vector2(0.106, 0.78), // thigh cuisse
      new THREE.Vector2(0.01, 0.80),
    ];
    const greaveGeo = new THREE.LatheGeometry(greavePts, 14);
    for (const side of [-1, 1]) {
      const greave = new THREE.Mesh(greaveGeo, plateMat);
      greave.position.set(0, 0.04, side * 0.15);
      greave.castShadow = true;
      bodyPivot.add(greave);

      const poleyn = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), goldMat);
      poleyn.scale.set(1.18, 0.92, 0.88);
      poleyn.position.set(0.065, 0.49, side * 0.15);
      bodyPivot.add(poleyn);

      const sabaton = new THREE.Mesh(new THREE.ConeGeometry(0.074, 0.28, 10), plateMat);
      sabaton.rotation.z = -Math.PI / 2;
      sabaton.position.set(0.11, 0.055, side * 0.15);
      bodyPivot.add(sabaton);
    }

    // Anatomical fluted cuirass (LatheGeometry 16 segs) + raised sternum keel
    const cuirassPts = [
      new THREE.Vector2(0.01, 0.74),
      new THREE.Vector2(0.19, 0.76), // tapered knightly waist
      new THREE.Vector2(0.22, 0.96),
      new THREE.Vector2(0.275, 1.24), // heroic chest
      new THREE.Vector2(0.23, 1.44), // gorget collar
      new THREE.Vector2(0.02, 1.46),
    ];
    const cuirass = new THREE.Mesh(new THREE.LatheGeometry(cuirassPts, 16), plateMat);
    cuirass.scale.set(0.84, 1, 1.22);
    cuirass.castShadow = true;
    bodyPivot.add(cuirass);

    const chestKeel = new THREE.Mesh(buildGreatswordBladeGeo(0.56, 0.12, 0.036), goldMat);
    chestKeel.rotation.x = Math.PI;
    chestKeel.position.set(0.215, 1.38, 0);
    bodyPivot.add(chestKeel);

    const gorget = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.034, 8, 16), goldMat);
    gorget.rotation.x = Math.PI / 2;
    gorget.scale.set(0.92, 1.12, 1);
    gorget.position.y = 1.45;
    bodyPivot.add(gorget);

    // Flared gilded fauld & tasset skirt plates
    const fauld = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.30, 0.28, 14, 1, true), goldMat);
    fauld.scale.set(0.86, 1, 1.22);
    fauld.position.set(0, 0.74, 0);
    bodyPivot.add(fauld);

    // Triple-tiered fluted golden-brass pauldrons & wing crests
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 2; tier++) {
        const lame = new THREE.Mesh(
          new THREE.SphereGeometry(0.195 - tier * 0.028, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          tier === 0 ? plateMat : goldMat
        );
        lame.position.set(0, 1.42 - tier * 0.08, side * (0.34 + tier * 0.02));
        lame.rotation.x = side * (0.42 + tier * 0.12);
        lame.castShadow = true;
        bodyPivot.add(lame);
      }

      const pWing = new THREE.Mesh(buildGreatswordBladeGeo(0.22, 0.11, 0.02), goldMat);
      pWing.position.set(-0.04, 1.46, side * 0.38);
      pWing.rotation.set(side * -0.58, 0, 0.35);
      bodyPivot.add(pWing);

      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.44, 6, 12), plateMat);
      arm.position.set(0.24, 1.24, side * 0.22);
      arm.rotation.set(side * -0.45, 0, 0.85);
      arm.castShadow = true;
      bodyPivot.add(arm);

      const gauntlet = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 8), goldMat);
      gauntlet.position.set(0.44, 1.44 + (side === 1 ? 0.06 : -0.02), side * 0.06);
      bodyPivot.add(gauntlet);
    }

    // Flowing regal ivory-gold cape (sculpted ExtrudeGeometry billowing panel)
    const capePivot = new THREE.Group();
    capePivot.position.set(-0.20, 1.44, 0);
    bodyPivot.add(capePivot);

    const capeGeo = buildTatteredPanelGeo(0.56, 0.88, 1.32, 3);
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.castShadow = true;
    capePivot.add(cape);

    const capeBorder = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.022, 6, 14), goldMat);
    capeBorder.rotation.x = Math.PI / 2;
    capeBorder.position.set(-0.04, -0.02, 0);
    capePivot.add(capeBorder);

    // Sculpted noble head, flowing silver-white hair & winged fluted golden crest helm
    const headPivot = new THREE.Group();
    headPivot.position.set(0.0, 1.62, 0);
    bodyPivot.add(headPivot);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12), skinMat);
    head.scale.set(1.0, 1.12, 0.94);
    head.castShadow = true;
    headPivot.add(head);

    // Flowing sculpted white hair locks down shoulders
    for (let h = -1; h <= 1; h++) {
      const lockCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.08, 0.08, h * 0.08),
        new THREE.Vector3(-0.16, -0.1, h * 0.11),
        new THREE.Vector3(-0.19, -0.30, h * 0.14),
      ]);
      const lock = new THREE.Mesh(new THREE.TubeGeometry(lockCurve, 10, 0.042, 8, false), hairMat);
      lock.castShadow = true;
      headPivot.add(lock);
    }

    const helm = new THREE.Mesh(
      new THREE.SphereGeometry(0.175, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      plateMat
    );
    helm.position.set(-0.01, 0.02, 0);
    helm.castShadow = true;
    headPivot.add(helm);

    // Swept golden helmet wings + tall arched central crest
    for (const side of [-1, 1]) {
      const hWing = new THREE.Mesh(buildGreatswordBladeGeo(0.24, 0.095, 0.016), goldMat);
      hWing.position.set(-0.02, 0.08, side * 0.165);
      hWing.rotation.set(side * -0.35, 0, 0.55);
      headPivot.add(hWing);
    }
    const crest = new THREE.Mesh(buildGreatswordBladeGeo(0.28, 0.14, 0.026), goldMat);
    crest.position.set(0.02, 0.16, 0);
    crest.rotation.z = 0.62;
    headPivot.add(crest);

    // Tall radiant greatsword (diamond-section beveled blade + swept gothic guard)
    const swordGroup = new THREE.Group();
    swordGroup.position.set(0.46, 0.0, 0);
    root.add(swordGroup);

    const blade = new THREE.Mesh(buildGreatswordBladeGeo(1.42, 0.13, 0.024), plateMat);
    blade.rotation.x = Math.PI;
    blade.position.y = 1.40;
    blade.castShadow = true;
    swordGroup.add(blade);

    const fuller = new THREE.Mesh(buildGreatswordBladeGeo(1.18, 0.036, 0.032), bladeGlowMat);
    fuller.rotation.x = Math.PI;
    fuller.position.y = 1.32;
    swordGroup.add(fuller);

    for (const side of [-1, 1]) {
      const quillon = new THREE.Mesh(buildGreatswordBladeGeo(0.28, 0.068, 0.032), goldMat);
      quillon.position.set(0, 1.38, 0);
      quillon.rotation.x = side * (Math.PI * 0.44);
      swordGroup.add(quillon);
    }

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.36, 12), goldMat);
    grip.position.y = 1.58;
    swordGroup.add(grip);

    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 1), bladeGlowMat);
    pommel.position.y = 1.78;
    swordGroup.add(pommel);

    const motes: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const mote = new THREE.Mesh(this.moteGeo, this.goldMoteMat);
      root.add(mote);
      motes.push(mote);
    }

    return {
      id: 'ainshar',
      root,
      bodyPivot,
      headPivot,
      defaultYaw,
      currentYaw: defaultYaw,
      canTurnToPlayer: true,
      capePivot,
      auraRing,
      auraMat,
      motes,
    };
  }

  // -------------------------------------------------------------------------
  // 4. ANCIENT STELE (47, 10) — chiseled beveled octagonal monolith w/ runes
  // -------------------------------------------------------------------------
  private buildAncientStele(): NpcRig {
    const root = new THREE.Group();
    root.name = 'npc_ancient_stele';
    const defaultYaw = aimAngleToYaw(Math.atan2(2, -5));
    root.rotation.y = defaultYaw;

    root.add(
      this.createShadowDisc(0.98, 'rgba(10,16,20,0.8)', 'rgba(32,165,160,0.24)', 'rgba(220,185,95,0.06)')
    );

    const stoneTex = this.textures.get('stone', 1.2, 2.0);
    const runeTex = this.trackTex(createSteleRuneTexture());

    const obsidianMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x363e4a,
        map: stoneTex.map,
        normalMap: stoneTex.normalMap,
        roughnessMap: stoneTex.roughnessMap,
        roughness: 0.7,
        metalness: 0.24,
      }),
      0xb8d6ff,
      0.45
    );
    const runeMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x45f2e6,
        emissive: new THREE.Color(0x3adcd0),
        emissiveMap: runeTex,
        emissiveIntensity: 3.1,
        map: runeTex,
        transparent: true,
        opacity: 0.96,
        roughness: 0.2,
        toneMapped: false,
      }),
      0x7cfcf2,
      0.48
    );

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Two-tiered chiseled octagonal stepped plinth
    const plinthLow = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.16, 8), obsidianMat);
    plinthLow.position.y = 0.08;
    plinthLow.castShadow = true;
    plinthLow.receiveShadow = true;
    bodyPivot.add(plinthLow);

    const plinthTop = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, 0.18, 8), obsidianMat);
    plinthTop.position.y = 0.25;
    plinthTop.castShadow = true;
    plinthTop.receiveShadow = true;
    bodyPivot.add(plinthTop);

    // Chiseled tapered beveled octagonal monolith stone
    const monolith = new THREE.Mesh(buildChiseledMonolithGeo(), obsidianMat);
    monolith.position.y = 0.30;
    monolith.castShadow = true;
    monolith.receiveShadow = true;
    bodyPivot.add(monolith);

    // Tapered gothic obelisk pyramidion apex cap
    const apex = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.36, 8), obsidianMat);
    apex.scale.set(0.66, 1, 1.02);
    apex.position.y = 2.46;
    apex.castShadow = true;
    bodyPivot.add(apex);

    // Glowing rune tablets inlaid cleanly onto front & back tapered faces
    for (const side of [-1, 1]) {
      const tablet = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 1.42), runeMat);
      tablet.position.set(side * 0.195, 1.24, 0);
      tablet.rotation.order = 'YXZ';
      tablet.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
      tablet.rotation.x = -0.045;
      bodyPivot.add(tablet);
    }

    // Subtle vertical carved glowing edge inlays along side chamfers
    for (const sz of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 1.28, 3, 6), runeMat);
      strip.position.set(0, 1.24, sz * 0.39);
      bodyPivot.add(strip);
    }

    const headPivot = new THREE.Group();
    bodyPivot.add(headPivot);

    const motes: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const mote = new THREE.Mesh(this.moteGeo, this.cyanMoteMat);
      root.add(mote);
      motes.push(mote);
    }

    return {
      id: 'ancient_stele',
      root,
      bodyPivot,
      headPivot,
      defaultYaw,
      currentYaw: defaultYaw,
      canTurnToPlayer: false,
      runeMat,
      motes,
    };
  }

  // -------------------------------------------------------------------------
  // 5. TRAINING DUMMY (isDummy === true at 7, 62) — sculpted burlap & oak post
  // -------------------------------------------------------------------------
  private buildTrainingDummy(): void {
    this.dummyRoot.name = 'training_dummy';
    this.dummyRoot.rotation.y = this.dummyBaseYaw;

    this.dummyRoot.add(
      this.createShadowDisc(0.68, 'rgba(10,8,6,0.74)', 'rgba(18,14,10,0.34)', 'rgba(0,0,0,0.0)')
    );

    const woodTex = this.textures.get('wood', 1, 1.4);
    const woodDarkTex = this.textures.get('wood_dark', 1, 1);
    const hayTex = this.textures.get('hay', 1.2, 1.2);
    const ironTex = this.textures.get('iron', 1, 1);
    const targetTex = this.trackTex(createTargetRingTexture());

    const woodMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x8b6540,
        map: woodTex.map,
        normalMap: woodTex.normalMap,
        roughness: 0.86,
      }),
      0xb8d6ff,
      0.40
    );
    const woodDarkMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x563d26,
        map: woodDarkTex.map,
        normalMap: woodDarkTex.normalMap,
        roughness: 0.9,
      }),
      0xb8d6ff,
      0.40
    );
    const burlapMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xc2a168,
        map: hayTex.map,
        normalMap: hayTex.normalMap,
        roughness: 0.94,
      }),
      0xd8c8a8,
      0.44
    );
    const ropeMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x8f7348,
        roughness: 0.92,
      }),
      0xd8c8a8,
      0.38
    );
    const ironMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x737985,
        map: ironTex.map,
        normalMap: ironTex.normalMap,
        metalness: 0.84,
        roughness: 0.38,
      }),
      0xb8d6ff,
      0.46
    );
    const targetMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        map: targetTex,
        transparent: true,
        roughness: 0.84,
      }),
      0xd8c8a8,
      0.36
    );

    // Sculpted chamfered circular oak base (LatheGeometry 18 segs)
    const basePts = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.46, 0.0),
      new THREE.Vector2(0.45, 0.08),
      new THREE.Vector2(0.41, 0.14),
      new THREE.Vector2(0.14, 0.155),
      new THREE.Vector2(0.01, 0.155),
    ];
    const base = new THREE.Mesh(new THREE.LatheGeometry(basePts, 18), woodDarkMat);
    base.castShadow = true;
    base.receiveShadow = true;
    this.dummyRoot.add(base);

    const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.022, 8, 20), ironMat);
    baseRim.rotation.x = Math.PI / 2;
    baseRim.position.y = 0.095;
    this.dummyRoot.add(baseRim);

    this.dummyPivot.position.y = 0.14;
    this.dummyRoot.add(this.dummyPivot);

    // Rounded oak T-post beams
    const vPost = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.062, 1.56, 12), woodMat);
    vPost.position.y = 0.78;
    vPost.castShadow = true;
    this.dummyPivot.add(vPost);

    const hPost = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.96, 12), woodMat);
    hPost.rotation.x = Math.PI / 2;
    hPost.position.y = 1.12;
    hPost.castShadow = true;
    this.dummyPivot.add(hPost);

    // Bracing struts near socket
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const strut = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.28, 4, 8), ironMat);
      strut.position.set(Math.cos(ang) * 0.14, 0.14, Math.sin(ang) * 0.14);
      strut.rotation.z = Math.cos(ang) * 0.56;
      strut.rotation.x = -Math.sin(ang) * 0.56;
      this.dummyPivot.add(strut);
    }

    // Sculpted cinched straw-stuffed burlap torso (LatheGeometry 16 segs)
    const torsoPts = [
      new THREE.Vector2(0.01, 0.62),
      new THREE.Vector2(0.18, 0.64),
      new THREE.Vector2(0.24, 0.72), // bulging lower sack
      new THREE.Vector2(0.19, 0.80), // rope-cinched waist
      new THREE.Vector2(0.255, 1.04), // broad straw-stuffed chest
      new THREE.Vector2(0.22, 1.24),
      new THREE.Vector2(0.09, 1.32),
      new THREE.Vector2(0.01, 1.33),
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), burlapMat);
    torso.scale.set(0.88, 1, 1.12);
    torso.castShadow = true;
    this.dummyPivot.add(torso);

    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.026, 8, 16), ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.scale.set(0.9, 1.12, 1);
    rope.position.y = 0.80;
    this.dummyPivot.add(rope);

    // Painted target ring facing local +X
    const targetDisc = new THREE.Mesh(new THREE.CircleGeometry(0.215, 24), targetMat);
    targetDisc.position.set(0.23, 1.03, 0);
    targetDisc.rotation.y = Math.PI / 2;
    this.dummyPivot.add(targetDisc);

    // Sculpted cinched burlap sack head (LatheGeometry 14 segs)
    const headPts = [
      new THREE.Vector2(0.01, 1.31),
      new THREE.Vector2(0.11, 1.33),
      new THREE.Vector2(0.17, 1.46),
      new THREE.Vector2(0.145, 1.61),
      new THREE.Vector2(0.055, 1.66),
      new THREE.Vector2(0.01, 1.67),
    ];
    const head = new THREE.Mesh(new THREE.LatheGeometry(headPts, 14), burlapMat);
    head.castShadow = true;
    this.dummyPivot.add(head);

    const neckRope = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 14), ropeMat);
    neckRope.rotation.x = Math.PI / 2;
    neckRope.position.y = 1.33;
    this.dummyPivot.add(neckRope);

    for (let s = 0; s < 6; s++) {
      const a = (s * Math.PI * 2) / 6;
      const tuft = new THREE.Mesh(this.strawGeo, this.strawMat);
      tuft.position.set(Math.cos(a) * 0.055, 1.67, Math.sin(a) * 0.055);
      tuft.rotation.set(Math.sin(a) * 0.5, a, 0.92);
      this.dummyPivot.add(tuft);
    }
    for (const side of [-1, 1]) {
      for (let t = 0; t < 3; t++) {
        const cuffStraw = new THREE.Mesh(this.strawGeo, this.strawMat);
        cuffStraw.position.set((t - 1) * 0.04, 1.12 + (t % 2) * 0.03, side * 0.49);
        cuffStraw.rotation.set(0.2, t * 0.4, side * 0.25);
        this.dummyPivot.add(cuffStraw);
      }
    }

    // Convex iron-rimmed wooden practice buckler on right crossbar arm
    const buckPts = [
      new THREE.Vector2(0.0, 0.055),
      new THREE.Vector2(0.11, 0.042),
      new THREE.Vector2(0.20, 0.008),
      new THREE.Vector2(0.205, -0.022),
      new THREE.Vector2(0.0, -0.015),
    ];
    const buckler = new THREE.Mesh(new THREE.LatheGeometry(buckPts, 16), woodMat);
    buckler.rotation.z = -Math.PI / 2; // convex face points +X
    buckler.position.set(0.068, 1.12, 0.36);
    buckler.castShadow = true;
    this.dummyPivot.add(buckler);

    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), ironMat);
    boss.rotation.z = -Math.PI / 2;
    boss.position.set(0.11, 1.12, 0.36);
    this.dummyPivot.add(boss);

    const buckRim = new THREE.Mesh(new THREE.TorusGeometry(0.202, 0.017, 8, 20), ironMat);
    buckRim.rotation.y = Math.PI / 2;
    buckRim.position.set(0.075, 1.12, 0.36);
    this.dummyPivot.add(buckRim);

    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(this.strawGeo, this.strawMat);
      m.visible = false;
      this.group.add(m);
      this.dummyStrawBits.push({
        mesh: m,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        life: 0,
        maxLife: 0.55,
      });
    }
  }

  private emitStrawBurst(x: number, z: number, awayX: number, awayZ: number): void {
    let emitted = 0;
    for (let i = 0; i < this.dummyStrawBits.length && emitted < 6; i++) {
      const b = this.dummyStrawBits[i]!;
      if (b.active) continue;
      b.active = true;
      const spread = (emitted - 2.5) * 0.55;
      b.vx = awayX * 1.4 + Math.cos(spread + this.elapsed * 5) * 1.3;
      b.vy = 1.6 + (emitted % 3) * 0.65;
      b.vz = awayZ * 1.4 + Math.sin(spread + this.elapsed * 5) * 1.3;
      b.rx = 7 + (emitted % 3) * 3;
      b.ry = -6 + (emitted % 2) * 11;
      b.life = 0;
      b.maxLife = 0.52;
      b.mesh.position.set(x + awayX * 0.14, 1.15 + (emitted % 2) * 0.25, z + awayZ * 0.14);
      b.mesh.rotation.set(emitted, spread, 0);
      b.mesh.visible = true;
      emitted++;
    }
  }

  private updateDummy(rt: RealtimeState, dt: number): void {
    let dummy: RtEnemy | null = null;
    for (let i = 0; i < rt.enemies.length; i++) {
      const e = rt.enemies[i]!;
      if (e.isDummy && e.alive) {
        dummy = e;
        break;
      }
    }
    this.dummyRoot.visible = dummy !== null;
    if (!dummy) return;

    this.dummyRoot.position.set(dummy.x, 0, dummy.y);

    const hitF = dummy.hitFlash;
    if (hitF > 0 && hitF > this.dummyPrevHitFlash + 0.015) {
      let awayX = dummy.x - rt.player.x;
      let awayZ = dummy.y - rt.player.y;
      const len = Math.hypot(awayX, awayZ) || 1;
      awayX /= len;
      awayZ /= len;

      const cosY = Math.cos(this.dummyBaseYaw);
      const sinY = Math.sin(this.dummyBaseYaw);
      const lx = awayX * cosY - awayZ * sinY;
      const lz = awayX * sinY + awayZ * cosY;

      this.dummyVelX += lx * 6.8;
      this.dummyVelZ += lz * 6.8;
      this.dummyShakeTimer = 0.24;
      this.emitStrawBurst(dummy.x, dummy.y, awayX, awayZ);
    }
    this.dummyPrevHitFlash = hitF;

    const k = 148;
    const damp = 7.4;
    const ax = -k * this.dummyTiltX - damp * this.dummyVelX;
    const az = -k * this.dummyTiltZ - damp * this.dummyVelZ;
    this.dummyVelX += ax * dt;
    this.dummyVelZ += az * dt;
    this.dummyTiltX += this.dummyVelX * dt;
    this.dummyTiltZ += this.dummyVelZ * dt;

    let shake = 0;
    if (this.dummyShakeTimer > 0) {
      this.dummyShakeTimer = Math.max(0, this.dummyShakeTimer - dt);
      shake = Math.sin(this.elapsed * 58) * (this.dummyShakeTimer / 0.24) * 0.045;
    }

    this.dummyPivot.rotation.set(this.dummyTiltZ + shake * 0.5, shake, -this.dummyTiltX);

    for (let i = 0; i < this.dummyStrawBits.length; i++) {
      const b = this.dummyStrawBits[i]!;
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.maxLife) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      b.vy -= 8.4 * dt;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;
      if (b.mesh.position.y < 0.02) {
        b.mesh.position.y = 0.02;
        b.vy = 0;
        b.vx *= 0.5;
        b.vz *= 0.5;
      }
      b.mesh.rotation.x += b.rx * dt;
      b.mesh.rotation.y += b.ry * dt;
    }
  }

  public update(rt: RealtimeState, dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    const px = rt.player.x;
    const pz = rt.player.y;

    for (let i = 0; i < rt.core.npcs.length; i++) {
      const npc = rt.core.npcs[i]!;
      const rig = this.npcRigs.get(npc.id);
      if (!rig) continue;

      const wx = npc.x + 0.5;
      const wz = npc.y + 0.5;
      const tile = rt.core.tiles[npc.y]?.[npc.x];
      const inFog = tile
        ? tile.fog > 0 || (rt.core.currentSector === 'village' && tile.sector === 'village')
        : true;
      const show = npc.visible && inFog;
      rig.root.visible = show;
      if (!show) continue;

      rig.root.position.set(wx, 0, wz);

      if (rig.canTurnToPlayer) {
        const dist = Math.hypot(px - wx, pz - wz);
        const targetYaw = dist < 6.0 ? aimAngleToYaw(Math.atan2(pz - wz, px - wx)) : rig.defaultYaw;
        rig.currentYaw += wrapAngle(targetYaw - rig.currentYaw) * Math.min(1, safeDt * 4.5);
        rig.root.rotation.y = rig.currentYaw;
      }

      if (npc.id === 'broken_man') {
        rig.bodyPivot.position.y = Math.sin(this.elapsed * 1.45) * 0.012;
        rig.headPivot.rotation.y = Math.sin(this.elapsed * 0.8) * 0.06;
      } else if (npc.id === 'lost_king_dwarf') {
        rig.bodyPivot.position.y = Math.sin(this.elapsed * 1.9) * 0.014;
        if (rig.lanternMat) {
          rig.lanternMat.emissiveIntensity =
            2.8 + Math.sin(this.elapsed * 7.2) * 0.28 + Math.cos(this.elapsed * 12.1) * 0.14;
        }
      } else if (npc.id === 'ainshar') {
        rig.bodyPivot.position.y = Math.sin(this.elapsed * 1.35) * 0.012;
        if (rig.capePivot) {
          rig.capePivot.rotation.z = Math.sin(this.elapsed * 1.8) * 0.06;
          rig.capePivot.rotation.x = Math.cos(this.elapsed * 1.2) * 0.035;
        }
        if (rig.auraRing && rig.auraMat) {
          const s = 0.96 + Math.sin(this.elapsed * 2.1) * 0.08;
          rig.auraRing.scale.setScalar(s);
          rig.auraMat.opacity = 0.30 + Math.sin(this.elapsed * 2.4) * 0.1;
        }
        if (rig.motes) {
          for (let m = 0; m < rig.motes.length; m++) {
            const mote = rig.motes[m]!;
            const p = (this.elapsed * 0.32 + m / rig.motes.length) % 1;
            const a = this.elapsed * 0.75 + m * 1.1;
            mote.position.set(Math.cos(a) * 0.56, 0.25 + p * 1.75, Math.sin(a) * 0.56);
            mote.scale.setScalar((1 - Math.abs(p - 0.5) * 2) * 0.9 + 0.2);
          }
        }
      } else if (npc.id === 'ancient_stele') {
        if (rig.runeMat) {
          rig.runeMat.emissiveIntensity = 2.6 + Math.sin(this.elapsed * 2.2) * 0.65;
        }
        if (rig.motes) {
          for (let m = 0; m < rig.motes.length; m++) {
            const mote = rig.motes[m]!;
            const p = (this.elapsed * 0.26 + m / rig.motes.length) % 1;
            const a = this.elapsed * 0.55 + m * 1.57;
            mote.position.set(Math.cos(a) * 0.44, 0.5 + p * 1.95, Math.sin(a) * 0.44);
            mote.scale.setScalar((1 - Math.abs(p - 0.5) * 2) * 0.85 + 0.2);
          }
        }
      }
    }

    this.updateDummy(rt, safeDt);
  }

  public reset(): void {
    this.dummyTiltX = 0;
    this.dummyTiltZ = 0;
    this.dummyVelX = 0;
    this.dummyVelZ = 0;
    this.dummyPrevHitFlash = 0;
    this.dummyShakeTimer = 0;
    this.dummyPivot.rotation.set(0, 0, 0);
    for (const b of this.dummyStrawBits) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const [, rig] of this.npcRigs) {
      rig.currentYaw = rig.defaultYaw;
      rig.root.rotation.y = rig.defaultYaw;
    }
    this.elapsed = 0;
  }

  public dispose(): void {
    disposeObject3D(this.group);
    this.strawGeo.dispose();
    this.strawMat.dispose();
    this.moteGeo.dispose();
    this.goldMoteMat.dispose();
    this.cyanMoteMat.dispose();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
    this.shadowTexCache.clear();
    this.npcRigs.clear();
    this.dummyStrawBits.length = 0;
  }
}
