import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { RealtimeState, RtEnemy } from '../core/realtime/types.ts';
import type { LoadedGltfAsset, StylizedGltfBank } from './gltfLoader.ts';
import { applyCharacterStylized } from './stylizedShader.ts';
import type { PBRTextureBank } from './textures.ts';
import { aimAngleToYaw, hash2d } from './types.ts';

type RatArchetype =
  | 'big_rat'
  | 'mature_rat'
  | 'plague_rat'
  | 'armored_rat'
  | 'alpha_rat'
  | 'giant_rat_boss';

interface RatArchetypeSpec {
  scale: number;
  widthScale: number;
  furHex: number;
  bellyHex: number;
  skinHex: number;
  eyeHex: number;
  eyeIntensity: number;
  tailHex: number;
  rimHex: number;
  rimStrength: number;
  spineCount: number;
  spineSize: number;
  hasPustules: boolean;
  hasArmor: boolean;
  hasCrest: boolean;
  hasScar: boolean;
  isBoss: boolean;
  deathDuration: number;
}

const ARCHETYPE_SPECS: Record<RatArchetype, RatArchetypeSpec> = {
  big_rat: {
    scale: 0.74,
    widthScale: 1.0,
    furHex: 0x5c4c43,
    bellyHex: 0x7b6a5d,
    skinHex: 0xa87378,
    eyeHex: 0xff3b14,
    eyeIntensity: 3.6,
    tailHex: 0xa87478,
    rimHex: 0x9ec4f8,
    rimStrength: 0.44,
    spineCount: 5,
    spineSize: 0.064,
    hasPustules: false,
    hasArmor: false,
    hasCrest: false,
    hasScar: false,
    isBoss: false,
    deathDuration: 1.1,
  },
  mature_rat: {
    scale: 0.94,
    widthScale: 1.14,
    furHex: 0x452b21,
    bellyHex: 0x66483b,
    skinHex: 0x8b5d62,
    eyeHex: 0xff7814,
    eyeIntensity: 3.9,
    tailHex: 0x80565a,
    rimHex: 0x9ec4f8,
    rimStrength: 0.44,
    spineCount: 6,
    spineSize: 0.082,
    hasPustules: false,
    hasArmor: false,
    hasCrest: false,
    hasScar: true,
    isBoss: false,
    deathDuration: 1.15,
  },
  plague_rat: {
    scale: 0.9,
    widthScale: 1.06,
    furHex: 0x2a3525,
    bellyHex: 0x424d36,
    skinHex: 0x6a7052,
    eyeHex: 0x88ff22,
    eyeIntensity: 4.0,
    tailHex: 0x5a6348,
    rimHex: 0x7dff9c,
    rimStrength: 0.50,
    spineCount: 6,
    spineSize: 0.076,
    hasPustules: true,
    hasArmor: false,
    hasCrest: false,
    hasScar: false,
    isBoss: false,
    deathDuration: 1.15,
  },
  armored_rat: {
    scale: 0.98,
    widthScale: 1.16,
    furHex: 0x282c36,
    bellyHex: 0x444854,
    skinHex: 0x6b5a5f,
    eyeHex: 0xff5a18,
    eyeIntensity: 3.9,
    tailHex: 0x5a5056,
    rimHex: 0xc4e0ff,
    rimStrength: 0.46,
    spineCount: 4,
    spineSize: 0.068,
    hasPustules: false,
    hasArmor: true,
    hasCrest: false,
    hasScar: false,
    isBoss: false,
    deathDuration: 1.2,
  },
  alpha_rat: {
    scale: 1.18,
    widthScale: 1.2,
    furHex: 0x2b191a,
    bellyHex: 0x4c2d2b,
    skinHex: 0x7d484d,
    eyeHex: 0xff1e2a,
    eyeIntensity: 4.6,
    tailHex: 0x6a3c40,
    rimHex: 0xff765e,
    rimStrength: 0.52,
    spineCount: 7,
    spineSize: 0.1,
    hasPustules: false,
    hasArmor: false,
    hasCrest: true,
    hasScar: true,
    isBoss: false,
    deathDuration: 1.25,
  },
  giant_rat_boss: {
    scale: 2.18,
    widthScale: 1.24,
    furHex: 0x251817,
    bellyHex: 0x49302a,
    skinHex: 0x75474b,
    eyeHex: 0xff4510,
    eyeIntensity: 5.5,
    tailHex: 0x61393b,
    rimHex: 0xff765e,
    rimStrength: 0.52,
    spineCount: 9,
    spineSize: 0.145,
    hasPustules: false,
    hasArmor: false,
    hasCrest: true,
    hasScar: true,
    isBoss: true,
    deathDuration: 1.95,
  },
};

function resolveArchetype(defId: string): RatArchetype {
  switch (defId) {
    case 'mature_rat':
    case 'plague_rat':
    case 'armored_rat':
    case 'alpha_rat':
    case 'giant_rat_boss':
      return defId;
    default:
      return 'big_rat';
  }
}

interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
  isFront: boolean;
  isRight: boolean;
}

interface RatRig {
  id: string;
  archetype: RatArchetype;
  spec: RatArchetypeSpec;
  root: THREE.Group;
  shadow: THREE.Mesh;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  jawPivot: THREE.Group;
  earLeft: THREE.Mesh;
  earRight: THREE.Mesh;
  legs: LegRig[];
  tailSegments: THREE.Group[];
  armorGroup: THREE.Group | null;
  armorBrowMesh: THREE.Group | null;
  armorWasBroken: boolean;
  pustuleMeshes: THREE.Mesh[];
  venomBeads: THREE.Mesh[];
  breathPuffs: THREE.Mesh[];
  warcryAura: THREE.Mesh | null;
  phaseVeinsGroup: THREE.Group | null;
  berserkAura: THREE.Mesh | null;
  berserkRing: THREE.Mesh | null;
  stunGroup: THREE.Group;
  burnGroup: THREE.Group;
  bleedGroup: THREE.Group;
  burnDrops: THREE.Mesh[];
  bleedDrops: THREE.Mesh[];
  furMat: THREE.MeshStandardMaterial;
  bellyMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
  clawMat: THREE.MeshStandardMaterial;
  shadowMat: THREE.MeshBasicMaterial;
  pustuleMat: THREE.MeshStandardMaterial | null;
  veinMat: THREE.MeshStandardMaterial | null;
  crestMat: THREE.MeshStandardMaterial | null;
  armorMat: THREE.MeshStandardMaterial | null;
  brassMat: THREE.MeshStandardMaterial | null;
  auraMat: THREE.MeshBasicMaterial | null;
  berserkMat: THREE.MeshBasicMaterial | null;
  baseFurColor: THREE.Color;
  baseEyeColor: THREE.Color;
  seedOffset: number;
  lastX: number;
  lastZ: number;
  lastYaw: number;
  lastScale: number;
  dyingSide: number;
  ownedMats: THREE.Material[];
  // Optional Draco GLB rigged rat support (rat.glb: 31 bones, 6 skeletal clips)
  isGlb?: boolean;
  glbMixer?: THREE.AnimationMixer | null;
  glbActions?: Map<string, THREE.AnimationAction>;
  glbActiveAnim?: string | null;
  glbModelRoot?: THREE.Object3D | null;
  glbHeadBone?: THREE.Object3D | null;
  glbBackBone?: THREE.Object3D | null;
  isBossAiGlb?: boolean;
}

interface DyingRat {
  rig: RatRig;
  elapsed: number;
  duration: number;
  baseYaw: number;
  baseX: number;
  baseZ: number;
  side: number;
  knockDirX: number;
  knockDirZ: number;
  baseOpacityMap: Map<THREE.Material, number>;
}

interface DebrisShard {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
}

const MAX_SHARDS = 32;
const TAIL_SEGMENTS = 5;

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(6, 4, 10, 0.78)');
  grad.addColorStop(0.55, 'rgba(10, 8, 18, 0.38)');
  grad.addColorStop(0.85, 'rgba(10, 8, 18, 0.08)');
  grad.addColorStop(1.0, 'rgba(10, 8, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSoftRingTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.22, size / 2, size / 2, size * 0.49);
  grad.addColorStop(0.0, 'rgba(255, 70, 28, 0.0)');
  grad.addColorStop(0.52, 'rgba(255, 86, 36, 0.62)');
  grad.addColorStop(0.8, 'rgba(255, 35, 15, 0.28)');
  grad.addColorStop(1.0, 'rgba(255, 20, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Builds a continuous arched predatory rat torso along +X using LatheGeometry with spine arch deformation. */
function buildSculptedTorsoGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.008, -0.47), // tail root
    new THREE.Vector2(0.095, -0.43),
    new THREE.Vector2(0.195, -0.35), // taut rear haunch curve
    new THREE.Vector2(0.245, -0.24), // muscular thigh swell
    new THREE.Vector2(0.205, -0.10), // predatory tucked flank/waist
    new THREE.Vector2(0.242, 0.04),  // deep ferocious ribcage
    new THREE.Vector2(0.272, 0.17),  // hunched withers / shoulders
    new THREE.Vector2(0.215, 0.28),  // thick bull neck
    new THREE.Vector2(0.14, 0.34),   // head socket
    new THREE.Vector2(0.012, 0.37),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.rotateZ(-Math.PI / 2); // +Y -> +X
  geo.scale(1.0, 0.96, 0.84);

  // Arch dorsal spine & tuck ventral belly so silhouette screams prowling nightmare beast
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((x + 0.47) / 0.84, 0, 1);
    const arch = Math.sin(t * Math.PI) * 0.072;
    const hunch = Math.exp(-Math.pow((t - 0.72) / 0.22, 2)) * 0.042;
    if (y > 0) {
      y += arch + hunch;
    } else {
      // Taper lower belly higher at waist so hips & chest stand out cleanly
      const tuck = Math.exp(-Math.pow((t - 0.44) / 0.22, 2)) * 0.055;
      y = y * 0.82 + arch * 0.38 + tuck;
    }
    // Slight lateral rib flare near chest & haunches
    if (Math.abs(z) > 0.05) {
      z *= 1.0 + Math.sin(t * Math.PI * 1.15) * 0.06;
    }
    pos.setXYZ(i, x, y + 0.31, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a razor-tapered swept-back curved hackle spine/blade via ExtrudeGeometry. */
function buildRazorSpineGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.042, 0.0);
  shape.quadraticCurveTo(-0.05, 0.085, -0.105, 0.175);
  shape.quadraticCurveTo(-0.015, 0.105, 0.036, 0.0);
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
  geo.computeVertexNormals();
  return geo;
}

/** Builds a wicked scimitar-curved ivory fang or talon via ExtrudeGeometry. */
function buildCurvedBladeGeo(length: number, baseWidth: number, curve: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-baseWidth * 0.5, 0);
  shape.quadraticCurveTo(curve * 0.3, -length * 0.55, curve, -length);
  shape.quadraticCurveTo(curve * 0.6 + baseWidth * 0.25, -length * 0.52, baseWidth * 0.5, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: baseWidth * 0.65,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: baseWidth * 0.12,
    bevelThickness: baseWidth * 0.12,
  });
  geo.translate(0, 0, -baseWidth * 0.325);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a swept-back pointed wolf-rat ear with notched trailing edge. */
function buildNotchedEarGeo(tattered: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.0, 0.0);
  shape.quadraticCurveTo(-0.03, 0.08, -0.085, tattered ? 0.135 : 0.17);
  if (tattered) {
    shape.lineTo(-0.068, 0.115);
    shape.lineTo(-0.092, 0.098);
  }
  shape.quadraticCurveTo(-0.095, 0.055, -0.052, 0.025);
  shape.lineTo(0.0, 0.0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.005,
    bevelThickness: 0.005,
  });
  geo.translate(0.03, 0, -0.008);
  geo.rotateY(Math.PI / 2); // thin normal along Z/X angled later
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted tapering limb segment with muscular upper bulge & knee taper. */
function buildLimbGeo(len: number, rTop: number, rMid: number, rBot: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, -len),
    new THREE.Vector2(rBot, -len + 0.012),
    new THREE.Vector2(rBot * 1.05, -len * 0.62),
    new THREE.Vector2(rMid, -len * 0.32),
    new THREE.Vector2(rTop, -0.016),
    new THREE.Vector2(rTop * 0.55, 0.01),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.computeVertexNormals();
  return geo;
}

export class Enemies3D {
  public readonly group = new THREE.Group();

  private readonly textures: PBRTextureBank;
  private readonly gltfBank: StylizedGltfBank | null;
  private ratGlbAsset: LoadedGltfAsset | null = null;
  private ratGlbNormScale = 1.0;
  private ratGlbGroundY = 0;
  private ratGlbCenterX = 0;
  private ratGlbCenterZ = 0;
  private bossGlbAsset: LoadedGltfAsset | null = null;
  private bossGlbNormScale = 1.0;
  private bossGlbGroundY = 0;
  private bossGlbCenterX = 0;
  private bossGlbCenterZ = 0;
  private disposed = false;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly ringTex: THREE.CanvasTexture;

  private readonly liveRigs = new Map<string, RatRig>();
  private readonly dyingRats: DyingRat[] = [];
  private readonly shards: DebrisShard[] = [];
  private readonly seenIds = new Set<string>();
  private readonly toDieIds: string[] = [];

  // Shared sculpted geometries disposed cleanly in dispose()
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly torsoGeo: THREE.BufferGeometry;
  private readonly shoulderBulkGeo: THREE.BufferGeometry;
  private readonly haunchMuscleGeo: THREE.BufferGeometry;
  private readonly hackleRuffGeo: THREE.BufferGeometry;
  private readonly craniumGeo: THREE.BufferGeometry;
  private readonly snoutGeo: THREE.BufferGeometry;
  private readonly cheekGeo: THREE.BufferGeometry;
  private readonly noseGeo: THREE.BufferGeometry;
  private readonly jawGeo: THREE.BufferGeometry;
  private readonly tongueGeo: THREE.BufferGeometry;
  private readonly eyeGeo: THREE.BufferGeometry;
  private readonly browGeo: THREE.BufferGeometry;
  private readonly earGeo: THREE.BufferGeometry;
  private readonly earTatteredGeo: THREE.BufferGeometry;
  private readonly innerEarGeo: THREE.BufferGeometry;
  private readonly fangGeo: THREE.BufferGeometry;
  private readonly whiskerGeo: THREE.BufferGeometry;
  private readonly spineGeo: THREE.BufferGeometry;
  private readonly thighGeo: THREE.BufferGeometry;
  private readonly shinGeo: THREE.BufferGeometry;
  private readonly kneeKnobGeo: THREE.BufferGeometry;
  private readonly pawGeo: THREE.BufferGeometry;
  private readonly clawGeo: THREE.BufferGeometry;
  private readonly tailSegGeos: THREE.BufferGeometry[];
  private readonly tailRingGeo: THREE.BufferGeometry;
  private readonly shadowGeo: THREE.BufferGeometry;
  private readonly ringGeo: THREE.BufferGeometry;
  private readonly pustuleGeo: THREE.BufferGeometry;
  private readonly dropGeo: THREE.BufferGeometry;
  private readonly puffGeo: THREE.BufferGeometry;
  private readonly armorPlateGeo: THREE.BufferGeometry;
  private readonly armorKeelGeo: THREE.BufferGeometry;
  private readonly armorBrowGeo: THREE.BufferGeometry;
  private readonly rivetGeo: THREE.BufferGeometry;
  private readonly scarGeo: THREE.BufferGeometry;
  private readonly veinGeo: THREE.BufferGeometry;
  private readonly auraShellGeo: THREE.BufferGeometry;
  private readonly starGeo: THREE.BufferGeometry;
  private readonly shardGeo: THREE.BufferGeometry;
  private readonly hornGeo: THREE.BufferGeometry;
  private readonly crownSpikeGeo: THREE.BufferGeometry;

  private readonly breathMat: THREE.MeshBasicMaterial;
  private readonly venomMat: THREE.MeshStandardMaterial;
  private readonly emberMat: THREE.MeshStandardMaterial;
  private readonly bleedMat: THREE.MeshStandardMaterial;
  private readonly stunMat: THREE.MeshStandardMaterial;
  private readonly scarMat: THREE.MeshStandardMaterial;
  private readonly noseMat: THREE.MeshStandardMaterial;
  private readonly whiskerMat: THREE.MeshStandardMaterial;
  private readonly tongueMat: THREE.MeshStandardMaterial;

  // Scratch objects (zero per-frame allocations)
  private readonly tmpColor = new THREE.Color();
  private readonly tmpWhite = new THREE.Color(0xfff0e4);
  private readonly tmpWarn = new THREE.Color(0xff4218);
  private readonly tmpPoison = new THREE.Color(0x4aff28);
  private readonly tmpBurn = new THREE.Color(0xff7218);
  private readonly tmpBlack = new THREE.Color(0x000000);
  private readonly tmpVec = new THREE.Vector3();
  private elapsed = 0;

  constructor(textures: PBRTextureBank, gltfBank?: StylizedGltfBank) {
    this.textures = textures;
    this.gltfBank = gltfBank ?? null;
    this.group.name = 'enemies3d';

    if (this.gltfBank) {
      this.gltfBank
        .load('ai_rat_boss.glb')
        .then((asset) => {
          if (this.disposed) return;
          const probe = new THREE.Group();
          const sample = asset.scene.clone(true);
          sample.rotation.y = Math.PI;
          probe.add(sample);
          probe.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(probe);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          // Normalize raw ~1.0m boss length cleanly to ~1.35m (multiplied by ARCHETYPE_SPECS.giant_rat_boss.scale!)
          const normScale = size.x > 0.05 ? 1.38 / size.x : 1.38;
          this.bossGlbNormScale = normScale;
          this.bossGlbGroundY = -box.min.y * normScale;
          this.bossGlbCenterX = -center.x * normScale;
          this.bossGlbCenterZ = -center.z * normScale;
          this.bossGlbAsset = asset;
        })
        .catch(() => {
          // Keep procedural/rat.glb boss fallback cleanly
        });

      this.gltfBank
        .load('rat.glb')
        .then((asset) => {
          if (this.disposed) return;
          // Measure normalized bounds oriented toward +X so feet kiss y = 0.00 cleanly
          const probe = new THREE.Group();
          const sample = asset.scene.clone(true);
          sample.rotation.y = Math.PI * 0.5;
          probe.add(sample);
          probe.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(probe);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const targetLen = 1.12;
          const normScale = size.x > 0.05 ? targetLen / size.x : 0.32;
          this.ratGlbNormScale = normScale;
          this.ratGlbGroundY = -box.min.y * normScale;
          this.ratGlbCenterX = -center.x * normScale;
          this.ratGlbCenterZ = -center.z * normScale;
          this.ratGlbAsset = asset;
        })
        .catch(() => {
          // Keep procedural rats silently if GLB fails to load
        });
    }

    this.shadowTex = createContactShadowTexture();
    this.ringTex = createSoftRingTexture();

    const reg = <T extends THREE.BufferGeometry>(g: T): T => {
      this.sharedGeos.push(g);
      return g;
    };

    // High-segment organic sculpted rat anatomy (facing +X)
    this.torsoGeo = reg(buildSculptedTorsoGeo());

    this.shoulderBulkGeo = reg(new THREE.SphereGeometry(0.185, 14, 12));
    this.shoulderBulkGeo.scale(1.16, 0.96, 1.05);

    this.haunchMuscleGeo = reg(new THREE.SphereGeometry(0.175, 14, 12));
    this.haunchMuscleGeo.scale(1.24, 0.92, 0.82);

    this.hackleRuffGeo = reg(buildRazorSpineGeo());

    // Angular sculpted skull & wedge snout via LatheGeometry
    const skullPts = [
      new THREE.Vector2(0.01, -0.14),
      new THREE.Vector2(0.125, -0.09),
      new THREE.Vector2(0.148, 0.0),
      new THREE.Vector2(0.122, 0.09),
      new THREE.Vector2(0.068, 0.16),
      new THREE.Vector2(0.008, 0.19),
    ];
    this.craniumGeo = reg(new THREE.LatheGeometry(skullPts, 14));
    this.craniumGeo.rotateZ(-Math.PI / 2);
    this.craniumGeo.scale(1.06, 0.78, 0.94);

    const snoutPts = [
      new THREE.Vector2(0.015, 0.16),
      new THREE.Vector2(0.042, 0.12),
      new THREE.Vector2(0.072, 0.03),
      new THREE.Vector2(0.096, -0.08),
      new THREE.Vector2(0.09, -0.14),
    ];
    this.snoutGeo = reg(new THREE.LatheGeometry(snoutPts, 12));
    this.snoutGeo.rotateZ(-Math.PI / 2);
    this.snoutGeo.scale(1.0, 0.82, 0.86);

    this.cheekGeo = reg(new THREE.SphereGeometry(0.082, 10, 8));
    this.cheekGeo.scale(1.35, 0.68, 0.72);

    this.noseGeo = reg(new THREE.SphereGeometry(0.034, 10, 8));
    this.noseGeo.scale(1.1, 0.82, 1.15);

    const jawPts = [
      new THREE.Vector2(0.01, 0.21),
      new THREE.Vector2(0.034, 0.17),
      new THREE.Vector2(0.056, 0.09),
      new THREE.Vector2(0.068, 0.0),
    ];
    this.jawGeo = reg(new THREE.LatheGeometry(jawPts, 10));
    this.jawGeo.rotateZ(-Math.PI / 2);
    this.jawGeo.scale(1.0, 0.62, 0.86);

    this.tongueGeo = reg(new THREE.CapsuleGeometry(0.018, 0.095, 4, 8));
    this.tongueGeo.rotateZ(Math.PI / 2);
    this.tongueGeo.scale(1, 0.48, 1.1);
    this.tongueGeo.translate(0.09, 0.016, 0);

    this.eyeGeo = reg(new THREE.SphereGeometry(0.031, 10, 8));
    this.browGeo = reg(new THREE.CapsuleGeometry(0.018, 0.082, 4, 8));
    this.browGeo.rotateZ(Math.PI / 2);

    this.earGeo = reg(buildNotchedEarGeo(false));
    this.earTatteredGeo = reg(buildNotchedEarGeo(true));
    this.innerEarGeo = reg(buildNotchedEarGeo(false));
    this.innerEarGeo.scale(0.68, 0.72, 0.65);

    // Curved wicked ivory incisors & claws
    this.fangGeo = reg(buildCurvedBladeGeo(0.085, 0.028, -0.022));
    this.clawGeo = reg(buildCurvedBladeGeo(0.072, 0.02, 0.024));
    this.clawGeo.rotateZ(Math.PI * 0.42);

    this.whiskerGeo = reg(new THREE.CylinderGeometry(0.004, 0.0018, 0.22, 6));
    this.whiskerGeo.rotateX(Math.PI / 2);

    this.spineGeo = reg(buildRazorSpineGeo());

    this.thighGeo = reg(buildLimbGeo(0.20, 0.086, 0.078, 0.044));
    this.shinGeo = reg(buildLimbGeo(0.18, 0.046, 0.038, 0.025));
    this.kneeKnobGeo = reg(new THREE.SphereGeometry(0.044, 10, 8));

    this.pawGeo = reg(new THREE.SphereGeometry(0.049, 10, 8));
    this.pawGeo.scale(1.52, 0.5, 0.88);
    this.pawGeo.translate(0.028, 0, 0);

    this.tailSegGeos = [];
    for (let i = 0; i < TAIL_SEGMENTS; i++) {
      const r0 = THREE.MathUtils.lerp(0.058, 0.019, i / TAIL_SEGMENTS);
      const r1 = THREE.MathUtils.lerp(0.044, 0.007, i / TAIL_SEGMENTS);
      const len = i === TAIL_SEGMENTS - 1 ? 0.24 : 0.195;
      const g = reg(new THREE.CylinderGeometry(r1, r0, len, 10));
      g.rotateZ(Math.PI / 2);
      g.translate(-len * 0.5, 0, 0);
      this.tailSegGeos.push(g);
    }
    this.tailRingGeo = reg(new THREE.TorusGeometry(0.04, 0.007, 6, 10));
    this.tailRingGeo.rotateY(Math.PI / 2);

    this.shadowGeo = reg(new THREE.PlaneGeometry(1.22, 0.92));
    this.shadowGeo.rotateX(-Math.PI / 2);

    this.ringGeo = reg(new THREE.PlaneGeometry(2.3, 2.3));
    this.ringGeo.rotateX(-Math.PI / 2);

    this.pustuleGeo = reg(new THREE.SphereGeometry(0.058, 10, 8));
    this.pustuleGeo.scale(1.16, 0.84, 1.0);

    this.dropGeo = reg(new THREE.OctahedronGeometry(0.027, 1));
    this.puffGeo = reg(new THREE.SphereGeometry(0.056, 8, 6));

    // Curved gothic iron carapace plate (PRESERVES openEnded: true!)
    this.armorPlateGeo = reg(
      new THREE.CylinderGeometry(0.255, 0.268, 0.23, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84)
    );
    this.armorPlateGeo.rotateZ(Math.PI / 2);
    this.armorPlateGeo.rotateX(-Math.PI / 2);

    this.armorKeelGeo = reg(buildRazorSpineGeo());
    this.armorBrowGeo = reg(
      new THREE.CylinderGeometry(0.145, 0.162, 0.22, 12, 1, true, -Math.PI * 0.36, Math.PI * 0.72)
    );
    this.armorBrowGeo.rotateZ(Math.PI / 2);
    this.armorBrowGeo.rotateX(-Math.PI / 2);

    this.rivetGeo = reg(new THREE.SphereGeometry(0.017, 8, 6));
    this.scarGeo = reg(new THREE.CapsuleGeometry(0.014, 0.28, 3, 6));
    this.scarGeo.rotateZ(Math.PI / 2);
    this.veinGeo = reg(new THREE.CapsuleGeometry(0.015, 0.20, 3, 6));
    this.veinGeo.rotateZ(Math.PI / 2);

    this.auraShellGeo = reg(new THREE.SphereGeometry(0.58, 16, 12));
    this.auraShellGeo.scale(1.4, 0.84, 0.98);

    this.starGeo = reg(new THREE.OctahedronGeometry(0.05, 0));
    this.shardGeo = reg(new THREE.CylinderGeometry(0.09, 0.11, 0.032, 5));
    this.hornGeo = reg(buildCurvedBladeGeo(0.28, 0.078, -0.095));
    this.hornGeo.rotateX(Math.PI); // tip sweeps up (+Y) and back (-X)
    this.crownSpikeGeo = reg(buildRazorSpineGeo());

    // Shared stylized detail materials
    this.breathMat = new THREE.MeshBasicMaterial({
      color: 0xcfd6de,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    this.venomMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x6dff24,
        emissive: new THREE.Color(0x88ff1a),
        emissiveIntensity: 3.1,
        roughness: 0.2,
        metalness: 0.0,
        toneMapped: false,
      }),
      0x7dff9c,
      0.46
    );
    this.emberMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xff9426,
        emissive: new THREE.Color(0xff5a12),
        emissiveIntensity: 3.4,
        roughness: 0.3,
        toneMapped: false,
      }),
      0xff765e,
      0.48
    );
    this.bleedMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x990b12,
        emissive: new THREE.Color(0x450306),
        emissiveIntensity: 0.8,
        roughness: 0.18,
        metalness: 0.05,
      }),
      0xff765e,
      0.38
    );
    this.stunMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xffe46b,
        emissive: new THREE.Color(0xffbe2a),
        emissiveIntensity: 3.0,
        roughness: 0.25,
        toneMapped: false,
      }),
      0xffe094,
      0.42
    );
    this.scarMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xb0847e,
        roughness: 0.84,
        metalness: 0.02,
      }),
      0xff988a,
      0.35
    );
    this.noseMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x24171a,
        roughness: 0.16,
        metalness: 0.12,
      }),
      0xc4d8f8,
      0.42
    );
    this.whiskerMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0x2b2524,
        roughness: 0.88,
        metalness: 0.0,
      }),
      0x9ec4f8,
      0.32
    );
    this.tongueMat = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: 0xa42c3a,
        roughness: 0.34,
        metalness: 0.05,
      }),
      0xff765e,
      0.36
    );

    // Pool for tumbling armor break shards
    const ironSet = this.textures.get('iron', 1, 1);
    for (let i = 0; i < MAX_SHARDS; i++) {
      const mat = applyCharacterStylized(
        new THREE.MeshStandardMaterial({
          color: 0x8e98a8,
          map: ironSet.map,
          normalMap: ironSet.normalMap,
          roughnessMap: ironSet.roughnessMap,
          metalness: 0.86,
          roughness: 0.34,
          transparent: true,
          opacity: 1,
        }),
        0xc4e0ff,
        0.46
      );
      const mesh = new THREE.Mesh(this.shardGeo, mat);
      mesh.visible = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.shards.push({
        mesh,
        mat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0,
        maxLife: 0.85,
      });
    }
  }

  private playGlbAnim(rig: RatRig, clipName: string, fade = 0.14, loop = true, timeScale = 1): void {
    const actions = rig.glbActions;
    if (!actions) return;
    const next = actions.get(clipName);
    if (!next) return;
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = timeScale;
    if (rig.glbActiveAnim === clipName) return;
    const prev = rig.glbActiveAnim ? actions.get(rig.glbActiveAnim) : null;
    next.reset();
    next.play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fade, true);
    }
    rig.glbActiveAnim = clipName;
  }

  private buildGlbRatRig(enemy: RtEnemy, asset: LoadedGltfAsset, isBossAi = false): RatRig {
    const archetype = resolveArchetype(enemy.defId);
    const spec = ARCHETYPE_SPECS[archetype];
    const ownedMats: THREE.Material[] = [];
    const ownMat = <T extends THREE.Material>(m: T): T => {
      ownedMats.push(m);
      return m;
    };
    const stylize = <T extends THREE.MeshStandardMaterial>(m: T, rimHex = spec.rimHex, rimStr = spec.rimStrength): T =>
      ownMat(applyCharacterStylized(m, rimHex, rimStr));

    const baseFurColor = new THREE.Color(spec.furHex);
    const baseEyeColor = new THREE.Color(spec.eyeHex);
    const furTex = this.textures.get(spec.isBoss ? 'bark' : 'leather', 1.5, 1.5);

    const root = new THREE.Group();
    root.name = isBossAi ? `rat_boss_ai_${enemy.id}` : `rat_glb_${enemy.id}`;
    root.scale.setScalar(spec.scale);

    const shadowMat = ownMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    const shadow = new THREE.Mesh(this.shadowGeo, shadowMat);
    shadow.position.set(-0.02, 0.016, 0);
    shadow.scale.set(isBossAi ? 1.28 : 1.12, 1, spec.widthScale);
    root.add(shadow);

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const clone = (isBossAi ? asset.scene.clone(true) : cloneSkinned(asset.scene)) as THREE.Group;
    if (isBossAi) {
      clone.rotation.y = Math.PI;
      clone.scale.setScalar(this.bossGlbNormScale);
      clone.position.set(this.bossGlbCenterX, this.bossGlbGroundY, this.bossGlbCenterZ);
    } else {
      clone.rotation.y = Math.PI * 0.5;
      clone.scale.setScalar(this.ratGlbNormScale);
      clone.position.set(this.ratGlbCenterX, this.ratGlbGroundY, this.ratGlbCenterZ);
    }
    bodyPivot.add(clone);

    let furMat: THREE.MeshStandardMaterial | null = null;
    let skinMat: THREE.MeshStandardMaterial | null = null;
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = srcMats.map((sm) => {
        if (!(sm instanceof THREE.MeshStandardMaterial)) return sm;
        const m = sm.clone();
        if (isBossAi) {
          // Preserve custom hand-painted 1K PBR fur, scars, horns & fangs; boost glowing ember fissures!
          m.roughness = 0.88;
          m.metalness = 0.08;
          m.customProgramCacheKey = () => 'glb-ai-boss-embers-v1';
          m.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
              {
                float scarMask = smoothstep(0.32, 0.62, diffuseColor.r)
                  * smoothstep(1.65, 2.55, diffuseColor.r / max(0.05, diffuseColor.g))
                  * smoothstep(1.2, 2.1, diffuseColor.g / max(0.03, diffuseColor.b));
                totalEmissiveRadiance += vec3(2.4, 0.58, 0.12) * scarMask;
              }`
            );
          };
          applyCharacterStylized(m, 0xff9278, 0.58);
          ownMat(m);
          furMat = m;
          skinMat = m;
        } else {
          const ln = m.name.toLowerCase();
          if (ln.includes('grey') || ln.includes('fur') || !furMat) {
            m.color.setHex(spec.furHex);
            m.map = furTex.map;
            m.normalMap = furTex.normalMap;
            m.roughness = spec.isBoss ? 0.86 : 0.84;
            m.metalness = 0.05;
            stylize(m, spec.rimHex, spec.rimStrength);
            furMat = m;
          } else {
            m.color.setHex(spec.skinHex);
            m.roughness = 0.68;
            m.metalness = 0.04;
            stylize(m, spec.rimHex, spec.rimStrength * 0.8);
            skinMat = m;
          }
        }
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0]!;
    });

    if (!furMat) {
      furMat = stylize(new THREE.MeshStandardMaterial({ color: spec.furHex, roughness: 0.85 }));
    }
    if (!skinMat) {
      skinMat = stylize(new THREE.MeshStandardMaterial({ color: spec.skinHex, roughness: 0.7 }));
    }
    const bellyMat = furMat;
    const tailMat = skinMat;

    const eyeMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.eyeHex,
        emissive: baseEyeColor.clone(),
        emissiveIntensity: spec.eyeIntensity,
        roughness: 0.12,
        metalness: 0.0,
        toneMapped: false,
      }),
      spec.eyeHex,
      0.55
    );
    const clawMat = stylize(
      new THREE.MeshStandardMaterial({ color: 0xd8c6b4, roughness: 0.42, metalness: 0.08 }),
      spec.rimHex,
      0.42
    );

    const glbHeadBone = clone.getObjectByName('Head') ?? null;
    const glbBackBone = clone.getObjectByName('Back') ?? clone.getObjectByName('Torso') ?? null;

    // Head-tracked overlay group in root coordinates (avoids Blender bone roll surprises!)
    const headPivot = new THREE.Group();
    headPivot.position.set(0.32, 0.34, 0);
    root.add(headPivot);

    const jawPivot = new THREE.Group();
    headPivot.add(jawPivot);

    // HDR glowing eyes aligned to snout sides (+X)
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(this.eyeGeo, eyeMat);
      eye.scale.setScalar(spec.isBoss ? 1.25 : 0.92);
      eye.position.set(0.085, 0.055, side * 0.072);
      headPivot.add(eye);
    }

    // Back-tracked archetype silhouettes (plague pustules / iron armor / alpha crest / boss horns & veins)
    let armorGroup: THREE.Group | null = null;
    let armorBrowMesh: THREE.Group | null = null;
    let armorMat: THREE.MeshStandardMaterial | null = null;
    let brassMat: THREE.MeshStandardMaterial | null = null;
    let crestMat: THREE.MeshStandardMaterial | null = null;
    let pustuleMat: THREE.MeshStandardMaterial | null = null;
    const pustuleMeshes: THREE.Mesh[] = [];
    const venomBeads: THREE.Mesh[] = [];

    if (archetype === 'plague_rat') {
      pustuleMat = stylize(
        new THREE.MeshStandardMaterial({
          color: 0x9bff38,
          emissive: new THREE.Color(0x5ae814),
          emissiveIntensity: 2.6,
          roughness: 0.2,
          toneMapped: false,
        }),
        0x78ff3c,
        0.58
      );
      const pts: Array<[number, number, number, number]> = [
        [-0.08, 0.44, 0.08, 0.95],
        [-0.22, 0.42, -0.07, 1.08],
        [0.08, 0.42, -0.06, 0.78],
        [-0.14, 0.49, 0.01, 0.7],
      ];
      for (const [px, py, pz, ps] of pts) {
        const pm = new THREE.Mesh(this.pustuleGeo, pustuleMat);
        pm.position.set(px, py, pz);
        pm.scale.setScalar(ps);
        bodyPivot.add(pm);
        pustuleMeshes.push(pm);
      }
      for (let v = 0; v < 3; v++) {
        const bead = new THREE.Mesh(this.dropGeo, this.venomMat);
        bodyPivot.add(bead);
        venomBeads.push(bead);
      }
    }

    if (archetype === 'armored_rat') {
      armorMat = stylize(
        new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.36, metalness: 0.86 }),
        0xb4d2ff,
        0.52
      );
      brassMat = stylize(
        new THREE.MeshStandardMaterial({ color: 0xc29248, roughness: 0.34, metalness: 0.88 }),
        0xffe4a8,
        0.48
      );
      armorGroup = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const plate = new THREE.Mesh(this.armorPlateGeo, armorMat);
        plate.position.set(-0.2 + i * 0.16, 0.39 + (i === 1 ? 0.04 : 0), 0);
        plate.scale.set(0.82, 0.78, 0.88);
        armorGroup.add(plate);
      }
      const keel = new THREE.Mesh(this.armorKeelGeo, brassMat);
      keel.position.set(-0.04, 0.49, 0);
      keel.scale.set(0.85, 0.75, 0.75);
      armorGroup.add(keel);
      bodyPivot.add(armorGroup);

      armorBrowMesh = new THREE.Group();
      const brow = new THREE.Mesh(this.armorBrowGeo, armorMat);
      brow.position.set(0.06, 0.11, 0);
      brow.scale.setScalar(0.86);
      armorBrowMesh.add(brow);
      headPivot.add(armorBrowMesh);
    }

    if (archetype === 'alpha_rat' || spec.isBoss) {
      crestMat = stylize(
        new THREE.MeshStandardMaterial({
          color: spec.isBoss ? 0xb5241c : 0xc92c24,
          emissive: new THREE.Color(spec.isBoss ? 0x6e100a : 0x380806),
          emissiveIntensity: 0.65,
          roughness: 0.56,
        }),
        0xff6c58,
        0.46
      );
      for (let i = 0; i < 5; i++) {
        const sp = new THREE.Mesh(this.spineGeo, crestMat);
        sp.position.set(-0.28 + i * 0.11, 0.43 + Math.sin((i / 4) * Math.PI) * 0.07, 0);
        sp.rotation.z = 0.25 + i * 0.08;
        sp.scale.setScalar(spec.isBoss ? 1.15 : 0.88);
        bodyPivot.add(sp);
      }
    }

    if (spec.isBoss && !isBossAi) {
      for (const side of [-1, 1]) {
        const horn = new THREE.Mesh(this.hornGeo, clawMat);
        horn.position.set(-0.04, 0.13, side * 0.09);
        horn.rotation.set(side * 0.42, 0, -0.45);
        horn.scale.setScalar(0.9);
        headPivot.add(horn);
      }
    }

    let warcryAura: THREE.Mesh | null = null;
    let auraMat: THREE.MeshBasicMaterial | null = null;
    if (archetype === 'alpha_rat') {
      auraMat = ownMat(
        new THREE.MeshBasicMaterial({
          map: this.ringTex,
          color: 0xff2824,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      warcryAura = new THREE.Mesh(this.ringGeo, auraMat);
      warcryAura.position.y = 0.04;
      warcryAura.visible = false;
      root.add(warcryAura);
    }

    let phaseVeinsGroup: THREE.Group | null = null;
    let veinMat: THREE.MeshStandardMaterial | null = null;
    let berserkAura: THREE.Mesh | null = null;
    let berserkRing: THREE.Mesh | null = null;
    let berserkMat: THREE.MeshBasicMaterial | null = null;
    if (spec.isBoss) {
      veinMat = stylize(
        new THREE.MeshStandardMaterial({
          color: 0xff3414,
          emissive: new THREE.Color(0xff260c),
          emissiveIntensity: 0.0,
          roughness: 0.25,
          toneMapped: false,
        }),
        0xff765e,
        0.55
      );
      phaseVeinsGroup = new THREE.Group();
      for (const [vx, vy, vz, rx, rz] of [
        [0.06, 0.41, 0.19, 0.25, -0.3],
        [-0.14, 0.39, 0.19, -0.3, 0.2],
        [0.06, 0.41, -0.19, -0.25, -0.3],
        [-0.14, 0.39, -0.19, 0.3, 0.2],
      ] as Array<[number, number, number, number, number]>) {
        const v = new THREE.Mesh(this.veinGeo, veinMat);
        v.position.set(vx, vy, vz);
        v.rotation.set(rx, 0, rz);
        phaseVeinsGroup.add(v);
      }
      phaseVeinsGroup.visible = false;
      bodyPivot.add(phaseVeinsGroup);

      berserkMat = ownMat(
        new THREE.MeshBasicMaterial({
          color: 0xff3b10,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
        })
      );
      berserkAura = new THREE.Mesh(this.auraShellGeo, berserkMat);
      berserkAura.position.set(-0.02, 0.34, 0);
      berserkAura.visible = false;
      bodyPivot.add(berserkAura);

      auraMat = ownMat(
        new THREE.MeshBasicMaterial({
          map: this.ringTex,
          color: 0xff3814,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      berserkRing = new THREE.Mesh(this.ringGeo, auraMat);
      berserkRing.position.y = 0.035;
      berserkRing.scale.setScalar(1.18);
      berserkRing.visible = false;
      root.add(berserkRing);
    }

    const breathPuffs: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const puff = new THREE.Mesh(this.puffGeo, this.breathMat);
      puff.visible = false;
      headPivot.add(puff);
      breathPuffs.push(puff);
    }

    const stunGroup = new THREE.Group();
    stunGroup.position.set(0.24, 0.72, 0);
    stunGroup.visible = false;
    for (let s = 0; s < 3; s++) {
      const star = new THREE.Mesh(this.starGeo, this.stunMat);
      const a = (s * Math.PI * 2) / 3;
      star.position.set(Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22);
      stunGroup.add(star);
    }
    bodyPivot.add(stunGroup);

    const burnGroup = new THREE.Group();
    burnGroup.visible = false;
    const burnDrops: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const em = new THREE.Mesh(this.dropGeo, this.emberMat);
      burnGroup.add(em);
      burnDrops.push(em);
    }
    bodyPivot.add(burnGroup);

    const bleedGroup = new THREE.Group();
    bleedGroup.visible = false;
    const bleedDrops: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const bl = new THREE.Mesh(this.dropGeo, this.bleedMat);
      bleedGroup.add(bl);
      bleedDrops.push(bl);
    }
    root.add(bleedGroup);

    const glbMixer = !isBossAi && asset.animations.length > 0 ? new THREE.AnimationMixer(clone) : null;
    const glbActions = new Map<string, THREE.AnimationAction>();
    if (glbMixer) {
      for (const clip of asset.animations) {
        glbActions.set(clip.name, glbMixer.clipAction(clip));
      }
    }

    const dummyEar = new THREE.Mesh(this.earGeo, skinMat);
    dummyEar.visible = false;

    this.group.add(root);

    const rig: RatRig = {
      id: enemy.id,
      archetype,
      spec,
      root,
      shadow,
      bodyPivot,
      headPivot,
      jawPivot,
      earLeft: dummyEar,
      earRight: dummyEar,
      legs: [],
      tailSegments: [],
      armorGroup,
      armorBrowMesh,
      armorWasBroken: enemy.armorBrokenTimer > 0,
      pustuleMeshes,
      venomBeads,
      breathPuffs,
      warcryAura,
      phaseVeinsGroup,
      berserkAura,
      berserkRing,
      stunGroup,
      burnGroup,
      bleedGroup,
      burnDrops,
      bleedDrops,
      furMat,
      bellyMat,
      skinMat,
      tailMat,
      eyeMat,
      clawMat,
      shadowMat,
      pustuleMat,
      veinMat,
      crestMat,
      armorMat,
      brassMat,
      auraMat,
      berserkMat,
      baseFurColor,
      baseEyeColor,
      seedOffset: hash2d(enemy.id.length * 17, Math.round(enemy.homeX * 10), Math.round(enemy.homeY * 10)) * Math.PI * 2,
      lastX: enemy.x,
      lastZ: enemy.y,
      lastYaw: aimAngleToYaw(enemy.facingAngle),
      lastScale: spec.scale,
      dyingSide: hash2d(enemy.id.charCodeAt(0) || 3, Math.round(enemy.homeY), 91) > 0.5 ? 1 : -1,
      ownedMats,
      isGlb: true,
      glbMixer,
      glbActions,
      glbActiveAnim: null,
      glbModelRoot: clone,
      glbHeadBone,
      glbBackBone,
      isBossAiGlb: isBossAi,
    };
    if (!isBossAi) {
      this.playGlbAnim(rig, 'RatArmature|Rat_Idle', 0.01, true, 1);
    }
    return rig;
  }

  private buildRatRig(enemy: RtEnemy): RatRig {
    const archetype = resolveArchetype(enemy.defId);
    const spec = ARCHETYPE_SPECS[archetype];
    const ownedMats: THREE.Material[] = [];
    const ownMat = <T extends THREE.Material>(m: T): T => {
      ownedMats.push(m);
      return m;
    };
    const stylize = <T extends THREE.MeshStandardMaterial>(m: T, rimHex = spec.rimHex, rimStr = spec.rimStrength): T =>
      ownMat(applyCharacterStylized(m, rimHex, rimStr));

    const furTex = this.textures.get(spec.isBoss ? 'bark' : 'leather', 1.5, 1.5);
    const baseFurColor = new THREE.Color(spec.furHex);
    const baseEyeColor = new THREE.Color(spec.eyeHex);

    const furMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.furHex,
        map: furTex.map,
        normalMap: furTex.normalMap,
        roughnessMap: furTex.roughnessMap,
        roughness: spec.isBoss ? 0.92 : 0.88,
        metalness: 0.05,
      })
    );
    const bellyMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.bellyHex,
        map: furTex.map,
        normalMap: furTex.normalMap,
        roughnessMap: furTex.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    const skinMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.skinHex,
        roughness: 0.7,
        metalness: 0.02,
      })
    );
    const tailMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.tailHex,
        normalMap: furTex.normalMap,
        roughness: 0.7,
        metalness: 0.04,
      })
    );
    const eyeMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.eyeHex,
        emissive: baseEyeColor.clone(),
        emissiveIntensity: spec.eyeIntensity,
        roughness: 0.12,
        metalness: 0.0,
        toneMapped: false,
      }),
      spec.eyeHex,
      0.55
    );
    const clawMat = stylize(
      new THREE.MeshStandardMaterial({
        color: spec.isBoss ? 0xe0d1bd : 0xcab9a7,
        roughness: 0.42,
        metalness: 0.08,
      }),
      spec.rimHex,
      0.42
    );
    const shadowMat = ownMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );

    const root = new THREE.Group();
    root.name = `rat_${enemy.id}`;
    root.scale.setScalar(spec.scale);

    const shadow = new THREE.Mesh(this.shadowGeo, shadowMat);
    shadow.position.set(-0.04, 0.016, 0);
    shadow.scale.set(1.08, 1, spec.widthScale);
    root.add(shadow);

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Sculpted continuous hunched nightmare-beast torso (LatheGeometry)
    const torso = new THREE.Mesh(this.torsoGeo, furMat);
    torso.scale.set(1.0, 1.0, spec.widthScale);
    torso.castShadow = true;
    torso.receiveShadow = true;
    bodyPivot.add(torso);

    // Sculpted lateral shoulder & haunch muscle bulges for Ravenswatch silhouette mass
    for (const side of [-1, 1]) {
      const shBulk = new THREE.Mesh(this.shoulderBulkGeo, furMat);
      shBulk.position.set(0.18, 0.34, side * 0.125 * spec.widthScale);
      shBulk.scale.set(1.0, spec.isBoss ? 1.18 : 0.96, spec.isBoss ? 1.12 : 0.86);
      shBulk.castShadow = true;
      bodyPivot.add(shBulk);

      const hMuscle = new THREE.Mesh(this.haunchMuscleGeo, furMat);
      hMuscle.position.set(-0.23, 0.295, side * 0.125 * spec.widthScale);
      hMuscle.rotation.z = -0.22;
      hMuscle.castShadow = true;
      bodyPivot.add(hMuscle);
    }

    // Subtle ventral sternum rib contour
    const sternum = new THREE.Mesh(this.shoulderBulkGeo, bellyMat);
    sternum.position.set(0.06, 0.235, 0);
    sternum.scale.set(1.42, 0.48, 0.72 * spec.widthScale);
    bodyPivot.add(sternum);

    // Razor-fur dorsal hackle spines & shoulder mane tufts
    let crestMat: THREE.MeshStandardMaterial | null = null;
    if (spec.hasCrest) {
      const clothTex = this.textures.get('cloth_red', 1, 1);
      crestMat = stylize(
        new THREE.MeshStandardMaterial({
          color: spec.isBoss ? 0x731d20 : 0xad1e24,
          map: clothTex.map,
          emissive: new THREE.Color(spec.isBoss ? 0x78180c : 0x5c0a10),
          emissiveIntensity: spec.isBoss ? 0.85 : 0.55,
          roughness: 0.68,
          metalness: 0.08,
        }),
        0xff765e,
        0.55
      );
    }

    for (let i = 0; i < spec.spineCount; i++) {
      const t = spec.spineCount > 1 ? i / (spec.spineCount - 1) : 0.5;
      const sx = THREE.MathUtils.lerp(0.24, -0.35, t);
      const archT = THREE.MathUtils.clamp((sx + 0.47) / 0.84, 0, 1);
      const backTop = 0.31 + Math.sin(archT * Math.PI) * 0.25 + Math.exp(-Math.pow((archT - 0.72) / 0.22, 2)) * 0.085;
      const asymJitter = spec.isBoss ? (i % 2 === 0 ? 1.24 : 0.86) : 1.0;
      const spScale = (spec.spineSize / 0.068) * (0.76 + Math.sin(t * Math.PI) * 0.54) * asymJitter;
      const mat = spec.hasCrest && crestMat ? (spec.isBoss && i % 3 === 1 ? clawMat : crestMat) : furMat;
      const spine = new THREE.Mesh(this.spineGeo, mat);
      spine.position.set(sx, backTop - 0.02, spec.isBoss ? ((i % 2 === 0 ? 1 : -1) * 0.015) : 0);
      spine.scale.set(spScale * 1.15, spScale * (spec.hasCrest ? 1.38 : 1.02), spScale * 0.85);
      spine.rotation.set(spec.isBoss ? (i % 2 === 0 ? 0.08 : -0.1) : 0, 0, -0.06 + t * 0.24);
      spine.castShadow = true;
      bodyPivot.add(spine);
    }

    // Fanning neck/shoulder ruff hackles for menacing silhouette
    const ruffCount = spec.isBoss ? 6 : archetype === 'alpha_rat' ? 4 : 2;
    for (let r = 0; r < ruffCount; r++) {
      const side = r % 2 === 0 ? -1 : 1;
      const tier = Math.floor(r / 2);
      const ruff = new THREE.Mesh(this.hackleRuffGeo, spec.hasCrest && crestMat ? crestMat : furMat);
      ruff.position.set(0.24 - tier * 0.09, 0.50 - tier * 0.03, side * (0.145 + tier * 0.032) * spec.widthScale);
      ruff.rotation.set(side * (0.68 + tier * 0.14), side * 0.22, -0.18);
      ruff.scale.setScalar((spec.isBoss ? 1.35 : 0.82) * (1 - tier * 0.1));
      ruff.castShadow = true;
      bodyPivot.add(ruff);
    }

    // Scars for mature / alpha / boss
    if (spec.hasScar) {
      const scar = new THREE.Mesh(this.scarGeo, this.scarMat);
      scar.position.set(0.02, 0.58, 0.125 * spec.widthScale);
      scar.rotation.set(0.55, 0.36, -0.18);
      scar.scale.set(spec.isBoss ? 1.35 : 0.9, 1, spec.isBoss ? 1.3 : 1);
      bodyPivot.add(scar);
      if (spec.isBoss) {
        const scar2 = new THREE.Mesh(this.scarGeo, this.scarMat);
        scar2.position.set(-0.16, 0.52, -0.155 * spec.widthScale);
        scar2.rotation.set(-0.68, -0.25, 0.18);
        scar2.scale.set(1.25, 1, 1.3);
        bodyPivot.add(scar2);
      }
    }

    // Head pivot (sculpted angular skull, notched ears, curved fangs, HDR eyes, hinged snarling jaw)
    const headPivot = new THREE.Group();
    headPivot.position.set(0.32, 0.34, 0);
    bodyPivot.add(headPivot);

    const cranium = new THREE.Mesh(this.craniumGeo, furMat);
    cranium.scale.z = 1 + (spec.widthScale - 1) * 0.45;
    cranium.castShadow = true;
    headPivot.add(cranium);

    // Muscular snarling cheekbones
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(this.cheekGeo, furMat);
      cheek.position.set(0.06, -0.025, side * 0.088);
      cheek.rotation.y = side * 0.25;
      headPivot.add(cheek);
    }

    const snout = new THREE.Mesh(this.snoutGeo, furMat);
    snout.position.set(0.16, -0.014, 0);
    snout.rotation.z = -0.07;
    snout.castShadow = true;
    headPivot.add(snout);

    const nose = new THREE.Mesh(this.noseGeo, this.noseMat);
    nose.position.set(0.315, -0.022, 0);
    headPivot.add(nose);

    // Whiskers (3 fanning bristles per side)
    for (const side of [-1, 1]) {
      for (let w = 0; w < 3; w++) {
        const wh = new THREE.Mesh(this.whiskerGeo, this.whiskerMat);
        wh.position.set(0.24, -0.018 + (w - 1) * 0.015, side * 0.095);
        wh.rotation.y = side * (0.28 + w * 0.18);
        wh.rotation.z = (w - 1) * 0.12;
        headPivot.add(wh);
      }
    }

    // Swept-back notched ears
    const leftTattered = archetype === 'mature_rat' || archetype === 'alpha_rat' || spec.isBoss;
    const earLeft = new THREE.Mesh(leftTattered ? this.earTatteredGeo : this.earGeo, furMat);
    earLeft.position.set(-0.045, 0.08, -0.105);
    earLeft.rotation.set(-0.34, 0.56, 0.2);
    earLeft.castShadow = true;
    const innerL = new THREE.Mesh(this.innerEarGeo, skinMat);
    innerL.position.set(0.012, 0.012, 0.01);
    earLeft.add(innerL);
    headPivot.add(earLeft);

    const earRight = new THREE.Mesh(this.earGeo, furMat);
    earRight.position.set(-0.045, 0.08, 0.105);
    earRight.rotation.set(0.34, -0.56, 0.2);
    earRight.castShadow = true;
    const innerR = new THREE.Mesh(this.innerEarGeo, skinMat);
    innerR.position.set(0.012, 0.012, -0.01);
    earRight.add(innerR);
    headPivot.add(earRight);

    // Boss asymmetric scarred bone-crown & jagged brow horns (left broken horn stump!)
    if (spec.isBoss) {
      const hornR = new THREE.Mesh(this.hornGeo, clawMat);
      hornR.position.set(0.02, 0.11, 0.105);
      hornR.rotation.set(0.45, -0.22, -0.2);
      hornR.scale.set(1.18, 1.24, 1.18);
      hornR.castShadow = true;
      headPivot.add(hornR);

      // Broken battle-scarred left horn
      const hornL = new THREE.Mesh(this.hornGeo, clawMat);
      hornL.position.set(0.02, 0.11, -0.105);
      hornL.rotation.set(-0.48, 0.18, -0.15);
      hornL.scale.set(1.05, 0.62, 1.05);
      hornL.castShadow = true;
      headPivot.add(hornL);

      // Asymmetric jagged bone-crest crown spikes behind brow
      for (let c = 0; c < 3; c++) {
        const sp = new THREE.Mesh(this.crownSpikeGeo, clawMat);
        sp.position.set(-0.06 - c * 0.02, 0.11 + (c === 1 ? 0.025 : 0), (c - 1) * 0.068);
        sp.scale.set(0.95, c === 1 ? 1.4 : 0.92, 0.85);
        sp.rotation.set((c - 1) * 0.24, 0, -0.12);
        headPivot.add(sp);
      }
    }

    // Twin menacing HDR eyes + sculpted fierce brows + curved incisors
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(this.eyeGeo, eyeMat);
      eye.position.set(0.098, 0.048, side * 0.092);
      if (spec.isBoss) eye.scale.setScalar(1.28);
      headPivot.add(eye);

      const brow = new THREE.Mesh(this.browGeo, furMat);
      brow.position.set(0.102, 0.086, side * 0.092);
      brow.rotation.y = side * -0.25;
      brow.rotation.z = -0.32;
      headPivot.add(brow);

      // Wicked curved upper incisors
      const fang = new THREE.Mesh(this.fangGeo, clawMat);
      fang.position.set(0.258, -0.048, side * 0.024);
      fang.scale.setScalar(spec.isBoss ? 1.5 : 1.05);
      headPivot.add(fang);

      // Outer razor canine
      const canine = new THREE.Mesh(this.fangGeo, clawMat);
      canine.position.set(0.195, -0.042, side * 0.046);
      canine.scale.setScalar(spec.isBoss ? 1.15 : 0.72);
      headPivot.add(canine);
    }

    // Hinged lower jaw (snarls downward with negative Z rotation)
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0.055, -0.048, 0);
    headPivot.add(jawPivot);

    const jaw = new THREE.Mesh(this.jawGeo, furMat);
    jaw.position.set(0.0, -0.008, 0);
    jawPivot.add(jaw);

    const tongue = new THREE.Mesh(this.tongueGeo, this.tongueMat);
    jawPivot.add(tongue);

    for (const side of [-1, 1]) {
      const lFang = new THREE.Mesh(this.fangGeo, clawMat);
      lFang.rotation.x = Math.PI; // points upward from lower jaw curving backward
      lFang.position.set(0.17, 0.014, side * 0.022);
      lFang.scale.setScalar(spec.isBoss ? 1.28 : 0.8);
      jawPivot.add(lFang);
    }

    // 4 Articulated muscular legs w/ knee knobs & curved splayed talons
    const legs: LegRig[] = [];
    const legDefs: Array<{ x: number; y: number; z: number; isFront: boolean; isRight: boolean }> = [
      { x: 0.19, y: 0.25, z: -0.165 * spec.widthScale, isFront: true, isRight: false },
      { x: 0.19, y: 0.25, z: 0.165 * spec.widthScale, isFront: true, isRight: true },
      { x: -0.24, y: 0.265, z: -0.19 * spec.widthScale, isFront: false, isRight: false },
      { x: -0.24, y: 0.265, z: 0.19 * spec.widthScale, isFront: false, isRight: true },
    ];
    for (const ld of legDefs) {
      const hip = new THREE.Group();
      hip.position.set(ld.x, ld.y, ld.z);
      bodyPivot.add(hip);

      const thigh = new THREE.Mesh(this.thighGeo, furMat);
      thigh.scale.set(ld.isFront ? 0.9 : 1.22, ld.isFront ? 0.92 : 1.04, ld.isFront ? 0.88 : 1.18);
      thigh.rotation.z = ld.isFront ? 0.26 : -0.36;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(ld.isFront ? -0.042 : 0.058, -0.132, 0);
      hip.add(knee);

      const knob = new THREE.Mesh(this.kneeKnobGeo, furMat);
      knee.add(knob);

      const shin = new THREE.Mesh(this.shinGeo, skinMat);
      shin.scale.setScalar(ld.isFront ? 0.9 : 1.02);
      shin.rotation.z = ld.isFront ? -0.2 : 0.28;
      shin.castShadow = true;
      knee.add(shin);

      const paw = new THREE.Mesh(this.pawGeo, skinMat);
      paw.position.set(ld.isFront ? 0.028 : -0.022, -0.125, 0);
      knee.add(paw);

      // Curved splayed claws
      const clawCount = spec.isBoss ? 3 : 2;
      for (let c = 0; c < clawCount; c++) {
        const claw = new THREE.Mesh(this.clawGeo, clawMat);
        const cz = (c - (clawCount - 1) * 0.5) * 0.03;
        claw.position.set(0.088, -0.008, cz);
        claw.rotation.y = -cz * 5.0;
        claw.scale.setScalar(spec.isBoss ? 1.55 : 1.05);
        paw.add(claw);
      }

      legs.push({ hip, knee, isFront: ld.isFront, isRight: ld.isRight });
    }

    // Multi-segment smooth scaled whipping tail with subtle joint ridges
    const tailSegments: THREE.Group[] = [];
    let tailParent: THREE.Object3D = bodyPivot;
    for (let i = 0; i < TAIL_SEGMENTS; i++) {
      const seg = new THREE.Group();
      const segLen = i === 0 ? 0 : i === TAIL_SEGMENTS - 1 ? 0.188 : 0.182;
      seg.position.set(i === 0 ? -0.45 : -segLen, i === 0 ? 0.275 : 0, 0);
      const mesh = new THREE.Mesh(this.tailSegGeos[i]!, tailMat);
      mesh.castShadow = i < 3;
      seg.add(mesh);

      if (i > 0 && i < TAIL_SEGMENTS - 1) {
        const ring = new THREE.Mesh(this.tailRingGeo, skinMat);
        ring.scale.setScalar(THREE.MathUtils.lerp(1.1, 0.45, i / TAIL_SEGMENTS));
        seg.add(ring);
      }

      tailParent.add(seg);
      tailSegments.push(seg);
      tailParent = seg;
    }

    // Plague rat: glowing HDR acid-green pustules & dripping venom beads
    let pustuleMat: THREE.MeshStandardMaterial | null = null;
    const pustuleMeshes: THREE.Mesh[] = [];
    const venomBeads: THREE.Mesh[] = [];
    if (spec.hasPustules) {
      pustuleMat = stylize(
        new THREE.MeshStandardMaterial({
          color: 0xa2ff3a,
          emissive: new THREE.Color(0x7bff18),
          emissiveIntensity: 3.1,
          roughness: 0.2,
          metalness: 0.0,
          toneMapped: false,
        }),
        0x7dff9c,
        0.52
      );
      const pustuleCoords: Array<[number, number, number, number]> = [
        [0.09, 0.58, 0.115, 1.18],
        [-0.12, 0.56, -0.095, 1.32],
        [-0.26, 0.50, 0.125, 1.05],
        [0.21, 0.57, -0.105, 0.96],
        [-0.02, 0.59, 0.02, 1.12],
      ];
      for (const [px, py, pz, ps] of pustuleCoords) {
        const p = new THREE.Mesh(this.pustuleGeo, pustuleMat);
        p.position.set(px, py, pz);
        p.scale.setScalar(ps);
        bodyPivot.add(p);
        pustuleMeshes.push(p);
      }
      const snoutP = new THREE.Mesh(this.pustuleGeo, pustuleMat);
      snoutP.position.set(0.16, 0.04, 0.056);
      snoutP.scale.setScalar(0.68);
      headPivot.add(snoutP);
      pustuleMeshes.push(snoutP);

      for (let v = 0; v < 3; v++) {
        const bead = new THREE.Mesh(this.dropGeo, this.venomMat);
        bead.scale.setScalar(0.85 + v * 0.15);
        root.add(bead);
        venomBeads.push(bead);
      }
    }

    // Armored rat: overlapping curved gothic riveted iron carapace plates & spiked brow plate
    let armorGroup: THREE.Group | null = null;
    let armorBrowMesh: THREE.Group | null = null;
    let armorMat: THREE.MeshStandardMaterial | null = null;
    let brassMat: THREE.MeshStandardMaterial | null = null;
    if (spec.hasArmor) {
      const ironSet = this.textures.get('iron', 1, 1);
      const brassSet = this.textures.get('brass', 1, 1);
      armorMat = stylize(
        new THREE.MeshStandardMaterial({
          color: 0x8d97aa,
          map: ironSet.map,
          normalMap: ironSet.normalMap,
          roughnessMap: ironSet.roughnessMap,
          metalness: 0.88,
          roughness: 0.32,
        }),
        0xc4e0ff,
        0.52
      );
      brassMat = stylize(
        new THREE.MeshStandardMaterial({
          color: 0xd4a957,
          map: brassSet.map,
          normalMap: brassSet.normalMap,
          roughnessMap: brassSet.roughnessMap,
          metalness: 0.86,
          roughness: 0.34,
        }),
        0xffe4a0,
        0.48
      );

      armorGroup = new THREE.Group();
      bodyPivot.add(armorGroup);

      const plateXs = [-0.27, -0.14, 0.0, 0.13, 0.24];
      for (let i = 0; i < plateXs.length; i++) {
        const px = plateXs[i]!;
        const archT = THREE.MathUtils.clamp((px + 0.47) / 0.84, 0, 1);
        const archLift = Math.sin(archT * Math.PI) * 0.068 + Math.exp(-Math.pow((archT - 0.72) / 0.22, 2)) * 0.036;
        const plate = new THREE.Mesh(this.armorPlateGeo, armorMat);
        plate.position.set(px, 0.34 + archLift, 0);
        plate.scale.set(
          0.74,
          1.06 + (i === 3 ? 0.12 : 0),
          spec.widthScale * (1.06 - Math.abs(i - 2) * 0.06)
        );
        plate.rotation.z = -0.06 + (i - 2) * 0.05;
        plate.castShadow = true;
        armorGroup.add(plate);

        // Central gothic raised keel blade along dorsal ridge
        const keel = new THREE.Mesh(this.armorKeelGeo, armorMat);
        keel.position.set(px, 0.59 + archLift, 0);
        keel.scale.set(0.72, i === 3 ? 1.02 : 0.78, 0.95);
        keel.castShadow = true;
        armorGroup.add(keel);

        for (const side of [-1, 1]) {
          const rivet = new THREE.Mesh(this.rivetGeo, brassMat);
          rivet.position.set(px, 0.495 + archLift, side * 0.215 * spec.widthScale);
          armorGroup.add(rivet);
        }
      }

      // Spiked gothic curved brow-helm visor attached to headPivot
      armorBrowMesh = new THREE.Group();
      const visorShell = new THREE.Mesh(this.armorBrowGeo, armorMat);
      visorShell.position.set(0.06, -0.02, 0);
      visorShell.rotation.z = -0.18;
      visorShell.scale.set(1.05, 0.9, 1.05);
      visorShell.castShadow = true;
      armorBrowMesh.add(visorShell);

      const visorSpike = new THREE.Mesh(this.armorKeelGeo, brassMat);
      visorSpike.position.set(0.14, 0.095, 0);
      visorSpike.scale.set(0.58, 0.72, 0.8);
      visorSpike.rotation.z = -0.78;
      armorBrowMesh.add(visorSpike);
      headPivot.add(armorBrowMesh);
    }

    // Alpha warcry aura
    let warcryAura: THREE.Mesh | null = null;
    let auraMat: THREE.MeshBasicMaterial | null = null;
    if (archetype === 'alpha_rat') {
      auraMat = ownMat(
        new THREE.MeshBasicMaterial({
          map: this.ringTex,
          color: 0xff2824,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      warcryAura = new THREE.Mesh(this.ringGeo, auraMat);
      warcryAura.position.y = 0.04;
      warcryAura.visible = false;
      root.add(warcryAura);
    }

    // Boss Phase 2 glowing ember fissures & Phase 3 Berserk burning aura
    let phaseVeinsGroup: THREE.Group | null = null;
    let veinMat: THREE.MeshStandardMaterial | null = null;
    let berserkAura: THREE.Mesh | null = null;
    let berserkRing: THREE.Mesh | null = null;
    let berserkMat: THREE.MeshBasicMaterial | null = null;
    if (spec.isBoss) {
      veinMat = stylize(
        new THREE.MeshStandardMaterial({
          color: 0xff3414,
          emissive: new THREE.Color(0xff260c),
          emissiveIntensity: 0.0,
          roughness: 0.25,
          toneMapped: false,
        }),
        0xff765e,
        0.55
      );
      phaseVeinsGroup = new THREE.Group();
      const veinDefs: Array<[number, number, number, number, number]> = [
        [0.06, 0.49, 0.23, 0.25, -0.3],
        [-0.14, 0.45, 0.24, -0.3, 0.2],
        [0.06, 0.49, -0.23, -0.25, -0.3],
        [-0.14, 0.45, -0.24, 0.3, 0.2],
        [0.21, 0.46, 0.21, 0.35, -0.15],
        [0.21, 0.46, -0.21, -0.35, -0.15],
      ];
      for (const [vx, vy, vz, rx, rz] of veinDefs) {
        const v = new THREE.Mesh(this.veinGeo, veinMat);
        v.position.set(vx, vy, vz);
        v.rotation.set(rx, 0, rz);
        phaseVeinsGroup.add(v);
      }
      phaseVeinsGroup.visible = false;
      bodyPivot.add(phaseVeinsGroup);

      berserkMat = ownMat(
        new THREE.MeshBasicMaterial({
          color: 0xff3b10,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
        })
      );
      berserkAura = new THREE.Mesh(this.auraShellGeo, berserkMat);
      berserkAura.position.set(-0.02, 0.36, 0);
      berserkAura.visible = false;
      bodyPivot.add(berserkAura);

      auraMat = ownMat(
        new THREE.MeshBasicMaterial({
          map: this.ringTex,
          color: 0xff3814,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      berserkRing = new THREE.Mesh(this.ringGeo, auraMat);
      berserkRing.position.y = 0.035;
      berserkRing.scale.setScalar(1.18);
      berserkRing.visible = false;
      root.add(berserkRing);
    }

    // Subtle snout breath puffs (2 soft billowing sprites)
    const breathPuffs: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const puff = new THREE.Mesh(this.puffGeo, this.breathMat);
      puff.visible = false;
      headPivot.add(puff);
      breathPuffs.push(puff);
    }

    // Orbiting dizzy stun stars above head
    const stunGroup = new THREE.Group();
    stunGroup.position.set(0.24, 0.74, 0);
    stunGroup.visible = false;
    for (let s = 0; s < 3; s++) {
      const star = new THREE.Mesh(this.starGeo, this.stunMat);
      const a = (s * Math.PI * 2) / 3;
      star.position.set(Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22);
      stunGroup.add(star);
    }
    bodyPivot.add(stunGroup);

    // Status ember flicker (burn)
    const burnGroup = new THREE.Group();
    burnGroup.visible = false;
    const burnDrops: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const em = new THREE.Mesh(this.dropGeo, this.emberMat);
      burnGroup.add(em);
      burnDrops.push(em);
    }
    bodyPivot.add(burnGroup);

    // Status crimson drops (bleed)
    const bleedGroup = new THREE.Group();
    bleedGroup.visible = false;
    const bleedDrops: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const bl = new THREE.Mesh(this.dropGeo, this.bleedMat);
      bleedGroup.add(bl);
      bleedDrops.push(bl);
    }
    root.add(bleedGroup);

    this.group.add(root);

    return {
      id: enemy.id,
      archetype,
      spec,
      root,
      shadow,
      bodyPivot,
      headPivot,
      jawPivot,
      earLeft,
      earRight,
      legs,
      tailSegments,
      armorGroup,
      armorBrowMesh,
      armorWasBroken: enemy.armorBrokenTimer > 0,
      pustuleMeshes,
      venomBeads,
      breathPuffs,
      warcryAura,
      phaseVeinsGroup,
      berserkAura,
      berserkRing,
      stunGroup,
      burnGroup,
      bleedGroup,
      burnDrops,
      bleedDrops,
      furMat,
      bellyMat,
      skinMat,
      tailMat,
      eyeMat,
      clawMat,
      shadowMat,
      pustuleMat,
      veinMat,
      crestMat,
      armorMat,
      brassMat,
      auraMat,
      berserkMat,
      baseFurColor,
      baseEyeColor,
      seedOffset: hash2d(enemy.id.length * 17, Math.round(enemy.homeX * 10), Math.round(enemy.homeY * 10)) * Math.PI * 2,
      lastX: enemy.x,
      lastZ: enemy.y,
      lastYaw: aimAngleToYaw(enemy.facingAngle),
      lastScale: spec.scale,
      dyingSide: hash2d(enemy.id.charCodeAt(0) || 3, Math.round(enemy.homeY), 91) > 0.5 ? 1 : -1,
      ownedMats,
    };
  }

  private spawnArmorShards(x: number, y: number, z: number, facingAngle: number): void {
    let spawned = 0;
    const bx = -Math.cos(facingAngle);
    const bz = -Math.sin(facingAngle);
    for (let i = 0; i < this.shards.length && spawned < 6; i++) {
      const sh = this.shards[i]!;
      if (sh.active) continue;
      sh.active = true;
      const spreadAngle = (spawned / 6) * Math.PI * 2 + this.elapsed * 3.1;
      const speed = 1.8 + (spawned % 3) * 0.7;
      sh.vx = Math.cos(spreadAngle) * speed + bx * 0.8;
      sh.vy = 2.6 + (spawned % 2) * 1.1;
      sh.vz = Math.sin(spreadAngle) * speed + bz * 0.8;
      sh.rx = 6 + (spawned % 3) * 3;
      sh.ry = -5 + (spawned % 4) * 4;
      sh.rz = 4 + (spawned % 2) * 5;
      sh.life = 0;
      sh.maxLife = 0.85;
      sh.mat.opacity = 1;
      sh.mesh.position.set(x + Math.cos(spreadAngle) * 0.16, y + 0.36, z + Math.sin(spreadAngle) * 0.16);
      sh.mesh.rotation.set(spawned * 0.5, spawned * 0.8, 0);
      sh.mesh.scale.setScalar(0.85 + (spawned % 2) * 0.35);
      sh.mesh.visible = true;
      spawned++;
    }
  }

  private beginDeathSequence(rig: RatRig): void {
    const baseOpacityMap = new Map<THREE.Material, number>();
    for (const m of rig.ownedMats) {
      const std = m as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      baseOpacityMap.set(m, std.opacity ?? 1);
      std.transparent = true;
      if (std.blending === THREE.AdditiveBlending || m === rig.shadowMat) {
        std.depthWrite = false;
      } else {
        std.depthWrite = true;
      }
    }
    rig.stunGroup.visible = false;
    rig.burnGroup.visible = false;
    rig.bleedGroup.visible = false;
    if (rig.warcryAura) rig.warcryAura.visible = false;
    if (rig.berserkAura) rig.berserkAura.visible = false;
    if (rig.berserkRing) rig.berserkRing.visible = false;
    for (const p of rig.breathPuffs) p.visible = false;
    rig.eyeMat.emissiveIntensity = rig.spec.eyeIntensity * 0.6;
    rig.root.visible = true;

    if (rig.isGlb) {
      this.playGlbAnim(rig, 'RatArmature|Rat_Death', 0.08, false, 1.0);
    }

    const dx = -Math.cos(-rig.lastYaw);
    const dz = -Math.sin(-rig.lastYaw);

    this.dyingRats.push({
      rig,
      elapsed: 0,
      duration: rig.spec.deathDuration,
      baseYaw: rig.lastYaw,
      baseX: rig.lastX,
      baseZ: rig.lastZ,
      side: rig.dyingSide,
      knockDirX: dx,
      knockDirZ: dz,
      baseOpacityMap,
    });
  }

  private disposeRig(rig: RatRig): void {
    if (rig.glbMixer && rig.glbModelRoot) {
      rig.glbMixer.stopAllAction();
      rig.glbMixer.uncacheRoot(rig.glbModelRoot);
    }
    this.group.remove(rig.root);
    for (const m of rig.ownedMats) {
      m.dispose();
    }
  }

  private updateLiveRig(rig: RatRig, e: RtEnemy, rt: RealtimeState, dt: number): void {
    const tx = Math.floor(e.x);
    const ty = Math.floor(e.y);
    const tile = rt.core.tiles[ty]?.[tx];
    const isVisibleInFog =
      (tile
        ? tile.fog > 0 || (rt.core.currentSector === 'village' && tile.sector === 'village')
        : false) &&
      Math.hypot(e.x - rt.player.x, e.y - rt.player.y) <= 28;

    rig.root.visible = isVisibleInFog;
    rig.lastX = e.x;
    rig.lastZ = e.y;
    const yaw = aimAngleToYaw(e.facingAngle);
    rig.lastYaw = yaw;

    if (!isVisibleInFog) return;

    rig.root.position.set(e.x, 0, e.y);
    rig.root.rotation.y = yaw;

    const spec = rig.spec;
    const phase = e.phase;
    const isWindup = e.state === 'windup';
    const isAttack = e.state === 'attack' || e.state === 'charge';
    const isChase = e.state === 'chase';
    const isMoving = Math.hypot(e.vx, e.vy) > 0.15 || isAttack;
    const isStunned = e.stunTimer > 0;
    const isStagger = e.state === 'stagger' || e.offBalanceTimer > 0;
    const isWarcry = e.attackKind === 'warcry' && (isWindup || isAttack);
    const isBerserk = spec.isBoss && phase >= 3;
    const t = this.elapsed + rig.seedOffset;

    // Armor break visibility + flying shards
    if (rig.armorGroup) {
      const broken = e.armorBrokenTimer > 0;
      rig.armorGroup.visible = !broken;
      if (rig.armorBrowMesh) rig.armorBrowMesh.visible = !broken;
      if (broken && !rig.armorWasBroken) {
        this.spawnArmorShards(e.x, 0, e.y, e.facingAngle);
      }
      rig.armorWasBroken = broken;
    }

    // Body posture OR skeletal AnimationMixer for Draco rat.glb / dynamic motion for sculpted AI boss
    if (rig.isBossAiGlb) {
      const bounce = isChase ? Math.abs(Math.sin(e.walkPhase * Math.PI * 2)) * 0.07 : 0;
      const breath = Math.sin(t * (isBerserk ? 6.4 : 3.1)) * 0.018;
      const pitch = isWindup ? 0.18 : isAttack ? -0.18 : isStunned ? -0.22 : isChase ? -0.05 : 0;
      const roll = isStagger && !isStunned ? Math.sin(t * 20) * 0.14 : isStunned ? Math.sin(t * 4.2) * 0.12 : 0;
      const sx = isWindup ? 0.90 : isAttack ? 1.14 : 1.0 + breath * 0.5;
      const sy = isWindup ? 0.88 : isAttack ? 0.92 : 1.0 + breath;
      rig.bodyPivot.position.set(0, bounce + (isWindup ? -0.06 : isStunned ? -0.08 : 0), 0);
      rig.bodyPivot.rotation.set(roll, 0, pitch);
      rig.bodyPivot.scale.set(sx, sy, 1 + (1 - sy) * 0.35);
      rig.headPivot.position.set(0.46, 0.44, 0);
    } else if (rig.isGlb && rig.glbMixer) {
      if (isStunned) {
        this.playGlbAnim(rig, 'RatArmature|Rat_Idle', 0.16, true, 0.25);
      } else if (e.state === 'charge') {
        this.playGlbAnim(rig, 'RatArmature|Rat_Jump', 0.08, true, 1.35);
      } else if (isAttack) {
        this.playGlbAnim(rig, 'RatArmature|Rat_Attack', 0.06, true, 1.25);
      } else if (isWindup) {
        this.playGlbAnim(rig, 'RatArmature|Rat_Idle', 0.1, true, 1.55);
      } else if (isChase) {
        this.playGlbAnim(rig, 'RatArmature|Rat_Run', 0.12, true, 1.15);
      } else if (isMoving) {
        this.playGlbAnim(rig, 'RatArmature|Rat_Walk', 0.12, true, 1.0);
      } else {
        this.playGlbAnim(rig, 'RatArmature|Rat_Idle', 0.16, true, isBerserk ? 1.4 : 0.95);
      }
      rig.glbMixer.update(dt);
      // Sync head-tracked overlay group smoothly onto animated Head bone in root space
      if (rig.glbHeadBone) {
        rig.root.updateMatrixWorld(true);
        rig.glbHeadBone.getWorldPosition(this.tmpVec);
        rig.root.worldToLocal(this.tmpVec);
        rig.headPivot.position.copy(this.tmpVec);
      }
      rig.bodyPivot.position.set(0, isWindup ? -0.04 : 0, 0);
      rig.bodyPivot.rotation.set(isStagger && !isStunned ? Math.sin(t * 20) * 0.12 : 0, 0, isWindup ? 0.12 : 0);
      rig.bodyPivot.scale.set(isWindup ? 0.92 : 1.0, isWindup ? 0.94 : 1.0, 1.0);
    } else {
      // Body posture: breathing, windup crouch, lunge stretch, boss stun slump, stagger wobble
      let bodyY = Math.sin(t * (isBerserk ? 6.2 : 3.2)) * 0.015;
      let pitchZ = Math.sin(t * 2.5) * 0.025;
      let rollX = 0;
      let stretchX = 1.0;
      let stretchY = 1.0;
      let headX = 0.32;
      let headY = 0.34;
      let headPitch = 0;
      let jawOpen = 0.09 + Math.sin(t * 2.2) * 0.03;

      if (isChase) {
        bodyY += Math.abs(Math.sin(e.walkPhase * Math.PI * 2)) * 0.045;
        pitchZ -= 0.06;
        jawOpen = 0.24 + Math.sin(t * 10) * 0.04;
      }

      if (isWindup) {
        bodyY -= spec.isBoss ? 0.085 : 0.065;
        pitchZ = 0.16;
        stretchX = 0.9;
        stretchY = 0.92;
        headX = 0.26;
        headY = 0.35;
        headPitch = 0.22;
        jawOpen = 0.58 + Math.sin(t * 24) * 0.06;
      } else if (isAttack) {
        bodyY -= 0.03;
        pitchZ = -0.18;
        stretchX = 1.15;
        stretchY = 0.9;
        headX = 0.36;
        headPitch = -0.12;
        jawOpen = 0.66;
      }

      if (isWarcry) {
        bodyY += 0.04;
        pitchZ = 0.34;
        headPitch = 0.42;
        jawOpen = 0.72 + Math.sin(t * 18) * 0.05;
      }

      if (isStagger && !isStunned) {
        rollX += Math.sin(t * 22) * 0.16;
        pitchZ += Math.cos(t * 16) * 0.08;
      }

      if (isStunned) {
        bodyY -= 0.11;
        pitchZ = -0.26;
        rollX += Math.sin(t * 4.5) * 0.18;
        headY = 0.25;
        headPitch = -0.34 + Math.sin(t * 3.8) * 0.08;
        jawOpen = 0.25;
      } else if (spec.isBoss && phase >= 2) {
        bodyY -= 0.03;
        jawOpen = Math.max(jawOpen, isBerserk ? 0.44 + Math.sin(t * 11) * 0.08 : 0.28);
      }

      rig.bodyPivot.position.set(0, bodyY, 0);
      rig.bodyPivot.rotation.set(rollX, 0, pitchZ);
      rig.bodyPivot.scale.set(stretchX, stretchY, 1 + (1 - stretchY) * 0.4);

      rig.headPivot.position.set(headX, headY, 0);
      rig.headPivot.rotation.z = headPitch;
      rig.headPivot.rotation.y = isStunned ? Math.sin(t * 3.1) * 0.22 : Math.sin(t * 1.4) * 0.05;
      rig.jawPivot.rotation.z = -jawOpen;

      // Subtle ear twitch
      const twitch = Math.pow(Math.max(0, Math.sin(t * 1.9 + rig.seedOffset)), 16) * 0.24;
      rig.earLeft.rotation.x = -0.34 - twitch;
      rig.earRight.rotation.x = 0.34 + twitch * 0.6;

      // Articulated legs synced to walkPhase
      const strideFreq = isAttack ? e.walkPhase * Math.PI * 4 : e.walkPhase * Math.PI * 2;
      const strideAmp = isMoving ? (isAttack ? 0.78 : isChase ? 0.62 : 0.44) : 0.0;
      for (const leg of rig.legs) {
        if (isWindup) {
          leg.hip.rotation.z = leg.isFront ? 0.46 : -0.52;
          leg.knee.rotation.z = leg.isFront ? -0.45 : 0.48;
        } else if (isStunned) {
          leg.hip.rotation.z = leg.isFront ? -0.3 : 0.3;
          leg.knee.rotation.z = leg.isFront ? 0.1 : -0.1;
        } else {
          const phaseOffset = leg.isFront === leg.isRight ? 0 : Math.PI;
          const swing = Math.sin(strideFreq + phaseOffset) * strideAmp;
          const lift = Math.max(0, Math.cos(strideFreq + phaseOffset)) * strideAmp * 0.75;
          leg.hip.rotation.z = swing;
          leg.knee.rotation.z = (leg.isFront ? -0.18 : 0.24) + (leg.isFront ? -lift : lift);
        }
      }

      // Multi-segment whipping tail wave
      const whipSpeed = isAttack ? 18 : isWindup || isWarcry ? 14 : isChase ? 11 : 4.2;
      const whipAmp = isAttack ? 0.36 : isWindup || isWarcry ? 0.28 : isChase ? 0.24 : 0.14;
      for (let i = 0; i < rig.tailSegments.length; i++) {
        const seg = rig.tailSegments[i]!;
        const wave = Math.sin(t * whipSpeed - i * 0.76);
        seg.rotation.y = wave * whipAmp * (0.7 + i * 0.14);
        seg.rotation.z = (isAttack ? -0.12 : 0.06) + Math.cos(t * whipSpeed * 0.7 - i * 0.6) * (whipAmp * 0.28);
      }
    }

    // Emissive fur & eye feedback
    this.tmpColor.copy(rig.baseFurColor);
    const hitF = e.hitFlash > 0 ? Math.min(1, e.hitFlash * 7.5) : 0;
    let emissiveR = 0;
    let emissiveG = 0;
    let emissiveB = 0;
    let emissiveInt = 0;

    if (e.poisonTimer > 0) {
      this.tmpColor.lerp(this.tmpPoison, 0.24 + Math.sin(t * 7) * 0.08);
      emissiveR += 0.18;
      emissiveG += 0.55;
      emissiveB += 0.06;
      emissiveInt = Math.max(emissiveInt, 0.35);
    }
    if (e.burnTimer > 0) {
      this.tmpColor.lerp(this.tmpBurn, 0.25 + Math.sin(t * 14) * 0.1);
      emissiveR += 0.72;
      emissiveG += 0.22;
      emissiveB += 0.04;
      emissiveInt = Math.max(emissiveInt, 0.48 + Math.sin(t * 16) * 0.18);
    }
    if (isWindup) {
      const wPulse = 0.55 + Math.sin(t * 22) * 0.35;
      emissiveR += this.tmpWarn.r * wPulse;
      emissiveG += this.tmpWarn.g * wPulse;
      emissiveB += this.tmpWarn.b * wPulse;
      emissiveInt = Math.max(emissiveInt, 0.44 * wPulse);
    }
    if (hitF > 0) {
      this.tmpColor.lerp(this.tmpWhite, hitF * 0.85);
      emissiveR = 1.8;
      emissiveG = 0.96;
      emissiveB = 0.86;
      emissiveInt = Math.max(emissiveInt, 1.5 * hitF);
    }

    rig.furMat.color.copy(this.tmpColor);
    if (emissiveInt > 0.005) {
      rig.furMat.emissive.setRGB(emissiveR, emissiveG, emissiveB);
      rig.furMat.emissiveIntensity = emissiveInt;
    } else {
      rig.furMat.emissive.copy(this.tmpBlack);
      rig.furMat.emissiveIntensity = 0;
    }

    // Pulsing HDR eyes flare brightest during windup/rage, dim when stunned
    const eyePulse = 0.9 + Math.sin(t * (isWindup ? 20 : 4.6)) * 0.16;
    const eyeMult = isStunned ? 0.32 : isWindup ? 1.65 : isBerserk ? 1.45 : isAttack ? 1.3 : 1.0;
    rig.eyeMat.emissiveIntensity = spec.eyeIntensity * eyePulse * eyeMult;
    rig.eyeMat.emissive.copy(hitF > 0.4 ? this.tmpWhite : rig.baseEyeColor);

    // Plague rat pustule pulse & venom drips
    if (rig.pustuleMat) {
      rig.pustuleMat.emissiveIntensity = 2.6 + Math.sin(t * 5.2) * 0.65;
      for (let i = 0; i < rig.pustuleMeshes.length; i++) {
        const pm = rig.pustuleMeshes[i]!;
        const s = 0.94 + Math.sin(t * 4.5 + i * 1.4) * 0.12;
        pm.scale.setScalar((i === rig.pustuleMeshes.length - 1 ? 0.68 : 1.12) * s);
      }
      for (let v = 0; v < rig.venomBeads.length; v++) {
        const bead = rig.venomBeads[v]!;
        const prog = (t * 1.15 + v * 0.37) % 1.0;
        const bx = v === 2 ? 0.4 : -0.1 + v * 0.14;
        const bz = v === 2 ? 0.04 : (v === 0 ? 0.12 : -0.1);
        bead.position.set(bx, THREE.MathUtils.lerp(0.45, 0.02, prog * prog), bz);
        bead.scale.setScalar((1 - prog * 0.45) * 0.85);
      }
    }

    // Alpha warcry pulsing crimson howl ring
    if (rig.warcryAura && rig.auraMat) {
      if (isWarcry) {
        rig.warcryAura.visible = true;
        const pulse = (t * 2.4) % 1;
        rig.warcryAura.scale.setScalar(0.75 + pulse * 1.85);
        rig.auraMat.opacity = (1 - pulse) * 0.85;
      } else {
        rig.warcryAura.visible = false;
      }
    }

    // Boss Phase 2 glowing ember fissures & Phase 3 berserk aura
    if (spec.isBoss) {
      if (rig.phaseVeinsGroup && rig.veinMat) {
        const showVeins = phase >= 2;
        rig.phaseVeinsGroup.visible = showVeins;
        if (showVeins) {
          const vp = phase >= 3 ? 4.2 + Math.sin(t * 12) * 1.0 : 2.3 + Math.sin(t * 5) * 0.55;
          rig.veinMat.emissiveIntensity = vp;
        }
      }
      if (rig.berserkAura && rig.berserkMat) {
        rig.berserkAura.visible = isBerserk;
        if (isBerserk) {
          const bp = 0.24 + Math.sin(t * 13) * 0.09;
          rig.berserkMat.opacity = bp;
          rig.berserkAura.scale.set(
            1.44 + Math.sin(t * 15) * 0.06,
            0.9 + Math.cos(t * 12) * 0.05,
            1.04 + Math.sin(t * 14) * 0.05
          );
        }
      }
      if (rig.berserkRing && rig.auraMat) {
        rig.berserkRing.visible = isBerserk;
        if (isBerserk) {
          const rp = (t * 1.4) % 1;
          rig.berserkRing.scale.setScalar(0.85 + rp * 0.9);
          rig.auraMat.opacity = (1 - rp) * 0.55;
        }
      }
    }

    // Snout breath steam puffs
    const showBreath = isWindup || isWarcry || spec.isBoss;
    for (let i = 0; i < rig.breathPuffs.length; i++) {
      const puff = rig.breathPuffs[i]!;
      puff.visible = showBreath;
      if (showBreath) {
        const prog = (t * 1.5 + i * 0.5) % 1;
        puff.position.set(0.34 + prog * 0.26, -0.02 + prog * 0.14, (i === 0 ? -0.04 : 0.04) * (1 + prog));
        puff.scale.setScalar(0.5 + prog * 1.15);
      }
    }

    // Orbiting dizzy stun stars
    rig.stunGroup.visible = isStunned;
    if (isStunned) {
      rig.stunGroup.rotation.y += dt * 4.5;
      rig.stunGroup.position.y = (spec.isBoss ? 0.78 : 0.84) + Math.sin(t * 5) * 0.04;
    }

    // Status ember flicker (burn)
    const isBurning = e.burnTimer > 0;
    rig.burnGroup.visible = isBurning;
    if (isBurning) {
      for (let i = 0; i < rig.burnDrops.length; i++) {
        const d = rig.burnDrops[i]!;
        const p = (t * 2.2 + i * 0.33) % 1;
        d.position.set((i - 1) * 0.17 + Math.sin(t * 9 + i) * 0.04, 0.36 + p * 0.4, Math.cos(t * 7 + i * 2) * 0.12);
        d.scale.setScalar((1 - p) * 1.05);
      }
    }

    // Status crimson bleed drops
    const isBleeding = e.bleedTimer > 0;
    rig.bleedGroup.visible = isBleeding;
    if (isBleeding) {
      for (let i = 0; i < rig.bleedDrops.length; i++) {
        const d = rig.bleedDrops[i]!;
        const p = (t * 1.6 + i * 0.34) % 1;
        d.position.set((i - 1) * 0.16, THREE.MathUtils.lerp(0.34, 0.02, p * p), i === 1 ? -0.14 : 0.14);
        d.scale.setScalar(0.85 * (1 - p * 0.25));
      }
    }
  }

  public update(rt: RealtimeState, dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    this.seenIds.clear();

    // Sync live enemies (skip training dummy — handled by npcs3d.ts)
    for (let i = 0; i < rt.enemies.length; i++) {
      const e = rt.enemies[i]!;
      if (e.isDummy || !e.alive) continue;

      this.seenIds.add(e.id);
      let rig = this.liveRigs.get(e.id);
      const wantsBossAi = resolveArchetype(e.defId) === 'giant_rat_boss' && !!this.bossGlbAsset;
      if (rig && ((wantsBossAi && !rig.isBossAiGlb) || (!wantsBossAi && !rig.isGlb && this.ratGlbAsset))) {
        this.disposeRig(rig);
        rig = undefined;
      }
      if (!rig) {
        if (wantsBossAi && this.bossGlbAsset) {
          rig = this.buildGlbRatRig(e, this.bossGlbAsset, true);
        } else if (this.ratGlbAsset) {
          rig = this.buildGlbRatRig(e, this.ratGlbAsset, false);
        } else {
          rig = this.buildRatRig(e);
        }
        this.liveRigs.set(e.id, rig);
      }
      this.updateLiveRig(rig, e, rt, safeDt);
    }

    // Trigger 3D death collapse for disappeared or newly-dead enemies
    this.toDieIds.length = 0;
    for (const [id] of this.liveRigs) {
      if (!this.seenIds.has(id)) {
        this.toDieIds.push(id);
      }
    }
    for (let i = 0; i < this.toDieIds.length; i++) {
      const id = this.toDieIds[i]!;
      const rig = this.liveRigs.get(id);
      if (!rig) continue;
      this.liveRigs.delete(id);
      this.beginDeathSequence(rig);
    }

    // Step dying rat sequences (tumble sideways onto back, leg curl kick, sink & fade)
    for (let i = this.dyingRats.length - 1; i >= 0; i--) {
      const d = this.dyingRats[i]!;
      d.elapsed += safeDt;
      const u = Math.min(1, d.elapsed / d.duration);
      const rig = d.rig;

      const rollEnd = rig.spec.isBoss ? 0.5 : 0.34;
      const rollU = Math.min(1, u / rollEnd);
      const easeOut = 1 - Math.pow(1 - rollU, 3);
      const hop = Math.sin(rollU * Math.PI) * (rig.spec.isBoss ? 0.16 : 0.24);
      const slide = Math.min(1, u / 0.45) * (rig.spec.isBoss ? 0.22 : 0.32);

      const fadeStart = rig.spec.isBoss ? 0.62 : 0.55;
      const fadeU = u > fadeStart ? (u - fadeStart) / (1 - fadeStart) : 0;
      if (rig.isGlb && rig.glbMixer) {
        rig.glbMixer.update(safeDt);
        const sinkY = -fadeU * (rig.spec.isBoss ? 0.42 : 0.24);
        rig.root.position.set(d.baseX + d.knockDirX * slide, sinkY, d.baseZ + d.knockDirZ * slide);
        rig.root.rotation.y = d.baseYaw;
      } else {
        const sinkY = -fadeU * (rig.spec.isBoss ? 0.48 : 0.26);

        rig.root.position.set(d.baseX + d.knockDirX * slide, sinkY, d.baseZ + d.knockDirZ * slide);
        rig.root.rotation.y = d.baseYaw + d.side * easeOut * 0.24;

        const rollAngle = d.side * easeOut * (rig.spec.isBoss ? 2.15 : 2.55);
        rig.bodyPivot.position.set(0, hop + easeOut * 0.14, 0);
        rig.bodyPivot.rotation.set(rollAngle, 0, easeOut * -0.14);

        rig.headPivot.rotation.z = rig.spec.isBoss ? 0.28 * (1 - fadeU) : -0.25 * easeOut;
        rig.jawPivot.rotation.z = rig.spec.isBoss ? -0.68 * (1 - fadeU * 0.5) : -0.35 * (1 - fadeU);

        const kick = u < 0.22 ? Math.sin((u / 0.22) * Math.PI) * 0.72 : 0;
        for (const leg of rig.legs) {
          leg.hip.rotation.z = (leg.isFront ? 0.45 : -0.45) * easeOut + kick * (leg.isRight ? 1 : -1);
          leg.knee.rotation.z = (leg.isFront ? -0.62 : 0.68) * easeOut;
        }

        for (let s = 0; s < rig.tailSegments.length; s++) {
          rig.tailSegments[s]!.rotation.y = d.side * easeOut * 0.22;
          rig.tailSegments[s]!.rotation.z = -easeOut * 0.08;
        }
      }

      if (fadeU > 0) {
        const alpha = Math.max(0, 1 - fadeU);
        for (const [m, baseOp] of d.baseOpacityMap) {
          (m as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial).opacity = baseOp * alpha;
        }
        rig.shadowMat.opacity = 0.88 * alpha;
        rig.eyeMat.emissiveIntensity = rig.spec.eyeIntensity * 0.6 * alpha;
      }

      if (u >= 1) {
        this.disposeRig(rig);
        this.dyingRats.splice(i, 1);
      }
    }

    // Step armor break shard pool
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i]!;
      if (!sh.active) continue;
      sh.life += safeDt;
      const u = sh.life / sh.maxLife;
      if (u >= 1) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      sh.vy -= 9.8 * safeDt;
      sh.mesh.position.x += sh.vx * safeDt;
      sh.mesh.position.y += sh.vy * safeDt;
      sh.mesh.position.z += sh.vz * safeDt;
      if (sh.mesh.position.y < 0.04) {
        sh.mesh.position.y = 0.04;
        sh.vy = -sh.vy * 0.34;
        sh.vx *= 0.68;
        sh.vz *= 0.68;
      }
      sh.mesh.rotation.x += sh.rx * safeDt;
      sh.mesh.rotation.y += sh.ry * safeDt;
      sh.mesh.rotation.z += sh.rz * safeDt;
      sh.mat.opacity = u > 0.55 ? (1 - u) / 0.45 : 1;
    }
  }

  public reset(): void {
    for (const [, rig] of this.liveRigs) {
      this.disposeRig(rig);
    }
    this.liveRigs.clear();

    for (const d of this.dyingRats) {
      this.disposeRig(d.rig);
    }
    this.dyingRats.length = 0;

    for (const sh of this.shards) {
      sh.active = false;
      sh.mesh.visible = false;
    }
    this.elapsed = 0;
  }

  public dispose(): void {
    this.disposed = true;
    this.reset();

    for (const sh of this.shards) {
      this.group.remove(sh.mesh);
      sh.mat.dispose();
    }
    this.shards.length = 0;

    for (const g of this.sharedGeos) {
      g.dispose();
    }
    this.sharedGeos.length = 0;

    this.breathMat.dispose();
    this.venomMat.dispose();
    this.emberMat.dispose();
    this.bleedMat.dispose();
    this.stunMat.dispose();
    this.scarMat.dispose();
    this.noseMat.dispose();
    this.whiskerMat.dispose();
    this.tongueMat.dispose();

    this.shadowTex.dispose();
    this.ringTex.dispose();
  }
}
