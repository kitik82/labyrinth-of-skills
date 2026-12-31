import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { StylizedGltfBank } from './gltfLoader.ts';
import type { CharacterAppearance, GameState } from '../core/types/index.ts';
import { applyCharacterStylized, applyEnvironmentStylized } from './stylizedShader.ts';
import type { PBRTextureBank, PBRTextureKey } from './textures.ts';
import { aimAngleToYaw, disposeObject3D } from './types.ts';

export interface TownLightDef {
  x: number;
  y: number;
  color: string;
  intensity: number;
  distance: number;
  flicker: number;
}

interface TownWaypoint {
  x: number;
  y: number;
  wait: number;
  action: 'idle' | 'sweep' | 'hammer' | 'mug' | 'wave' | 'chat' | 'sit' | 'guard';
  facing?: number; // core aimAngle in radians (0 = east, PI/2 = south, PI = west, -PI/2 = north)
}

interface HouseSpec {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  wallH: number;
  roofH: number;
  chimneySide: 'west' | 'east';
  chimneyZFrac: number;
  style: 'watch' | 'bakery' | 'apothecary' | 'tavern' | 'guild' | 'smithy';
  roofTint: number;
  plasterTint: number;
  shutterTint: number;
}

interface HouseRuntime {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  wallH: number;
  roofH: number;
  houseGroup: THREE.Group;
  cutawayGroup: THREE.Group;
  cutawayMaterials: THREE.MeshStandardMaterial[];
  windowMaterials: THREE.MeshStandardMaterial[];
  isTransparent: boolean;
  fade: number;
  chimneyTop: THREE.Vector3;
  phase: number;
}

interface StallRuntime {
  valence: THREE.Group;
  lanternMat: THREE.MeshStandardMaterial;
  phase: number;
}

interface VillagerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  cloak: THREE.Object3D | null;
  chatBubble: THREE.Group;
}

interface AmbientVillager {
  id: string;
  role:
    | 'guard'
    | 'baker'
    | 'merchant_red'
    | 'merchant_green'
    | 'courier'
    | 'blacksmith'
    | 'innkeeper'
    | 'elder'
    | 'herbalist'
    | 'patron';
  appearance: CharacterAppearance;
  scale: number;
  waypoints: TownWaypoint[];
  speed: number;
  x: number;
  z: number;
  yaw: number;
  targetYaw: number;
  wpIdx: number;
  waitTimer: number;
  walkPhase: number;
  moving: boolean;
  action: TownWaypoint['action'];
  emotePhase: number;
  rig: VillagerRig;
}

interface CritterRuntime {
  kind: 'chicken' | 'rooster' | 'cat' | 'pigeon';
  homeX: number;
  homeZ: number;
  roamX: number;
  roamZ: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  waitTimer: number;
  yaw: number;
  phase: number;
  hop: number;
  root: THREE.Group;
  head: THREE.Group;
  tail: THREE.Object3D | null;
}

interface PuffParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  age: number;
  maxAge: number;
  vx: number;
  vy: number;
  vz: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  phase: number;
}

interface InstancedParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  phase: number;
  scale: number;
  colorHex: number;
}

const VILLAGE_CENTER = new THREE.Vector3(15.5, 0, 69.5);
const MAX_ACTIVE_DIST = 45;
const CUTAWAY_BASE_H = 0.72;
const ANVIL_WORLD_X = 19.92;
const ANVIL_WORLD_Y = 0.68;
const ANVIL_WORLD_Z = 76.22;

const SPARK_CAP = 32;
const LEAF_CAP = 24;
const BUTTERFLY_CAP = 12;
const SMOKE_CAP = 36;
const STEAM_CAP = 6;
const NOTE_CAP = 4;

const HOUSE_SPECS: readonly HouseSpec[] = [
  {
    id: 'nw_watch',
    x1: 4,
    z1: 58,
    x2: 7,
    z2: 60,
    wallH: 2.15,
    roofH: 1.48,
    chimneySide: 'west',
    chimneyZFrac: 0.35,
    style: 'watch',
    roofTint: 0x8f6b58,
    plasterTint: 0xe6dac4,
    shutterTint: 0x3b4f62,
  },
  {
    id: 'sw_bakery',
    x1: 4,
    z1: 67,
    x2: 9,
    z2: 70,
    wallH: 2.38,
    roofH: 1.76,
    chimneySide: 'west',
    chimneyZFrac: 0.45,
    style: 'bakery',
    roofTint: 0xa45742,
    plasterTint: 0xebdcca,
    shutterTint: 0x5c362c,
  },
  {
    id: 'se_apothecary',
    x1: 15,
    z1: 67,
    x2: 19,
    z2: 70,
    wallH: 2.48,
    roofH: 1.84,
    chimneySide: 'east',
    chimneyZFrac: 0.38,
    style: 'apothecary',
    roofTint: 0x4f6d64,
    plasterTint: 0xe0d8c8,
    shutterTint: 0x2f5440,
  },
  {
    id: 'east_tavern',
    x1: 22,
    z1: 65,
    x2: 27,
    z2: 68,
    wallH: 2.94,
    roofH: 2.12,
    chimneySide: 'east',
    chimneyZFrac: 0.32,
    style: 'tavern',
    roofTint: 0x8d4536,
    plasterTint: 0xeddcc0,
    shutterTint: 0x6b2824,
  },
  {
    id: 'sw_guildhall',
    x1: 5,
    z1: 75,
    x2: 10,
    z2: 78,
    wallH: 2.8,
    roofH: 2.04,
    chimneySide: 'west',
    chimneyZFrac: 0.34,
    style: 'guild',
    roofTint: 0x4e566e,
    plasterTint: 0xe3d8c6,
    shutterTint: 0x2d3f64,
  },
  {
    id: 'se_smithy',
    x1: 21,
    z1: 75,
    x2: 26,
    z2: 78,
    wallH: 2.34,
    roofH: 1.66,
    chimneySide: 'east',
    chimneyZFrac: 0.48,
    style: 'smithy',
    roofTint: 0x5c504b,
    plasterTint: 0xd0c4b6,
    shutterTint: 0x3b3432,
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function segmentHitsAABB(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let tMin = 0;
  let tMax = 1;

  const checkAxis = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-6) {
      return p >= lo && p <= hi;
    }
    const inv = 1 / d;
    let t1 = (lo - p) * inv;
    let t2 = (hi - p) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };

  return (
    checkAxis(ax, dx, minX, maxX) &&
    checkAxis(ay, dy, minY, maxY) &&
    checkAxis(az, dz, minZ, maxZ)
  );
}

/** Concave ridge sag height offset along u in [-1, 1]: dips -0.14m in middle, lifts +0.06m at gable peaks. */
function ridgeSagY(u: number): number {
  return -0.14 * (1 - u * u) + 0.06 * u * u;
}

/** Flared curved eave profile for v in [0 (ridge), 1 (eave)]. */
function slopeProfileY(v: number, peakH: number): number {
  return peakH * Math.pow(1 - v, 1.38) - 0.1 * v * v;
}

/**
 * Builds a solid curved dark-fantasy roof slope with concave ridge sag and flared eaves.
 * sideSign = +1 for south slope (+Z), -1 for north slope (-Z).
 */
function createSwoopingRoofSlopeGeo(
  spanX: number,
  runZ: number,
  roofH: number,
  sideSign: 1 | -1,
  thickness = 0.13,
  segX = 12,
  segZ = 8
): THREE.BufferGeometry {
  const cols = segX + 1;
  const rows = segZ + 1;
  const vertCount = cols * rows;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Top shell (0..vertCount-1) and soffit underside (vertCount..2*vertCount-1)
  for (let layer = 0; layer < 2; layer++) {
    const yOff = layer === 0 ? 0 : -thickness;
    for (let j = 0; j < rows; j++) {
      const v = j / segZ;
      for (let i = 0; i < cols; i++) {
        const s = i / segX;
        const u = s * 2 - 1;
        const x = u * spanX * 0.5;
        const peak = roofH + ridgeSagY(u);
        const y = slopeProfileY(v, peak) + yOff;
        const z = sideSign * v * runZ;
        positions.push(x, y, z);
        uvs.push(s, v);
      }
    }
  }

  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (!flip) {
      indices.push(a, c, b, b, c, d);
    } else {
      indices.push(a, b, c, b, d, c);
    }
  };

  // Top & underside faces
  const flipTop = sideSign < 0;
  for (let j = 0; j < segZ; j++) {
    for (let i = 0; i < segX; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      pushQuad(a, b, c, d, flipTop);
      pushQuad(vertCount + a, vertCount + b, vertCount + c, vertCount + d, !flipTop);
    }
  }

  // Eave front fascia cap (j = segZ)
  for (let i = 0; i < segX; i++) {
    const tA = segZ * cols + i;
    const tB = tA + 1;
    const bA = vertCount + tA;
    const bB = vertCount + tB;
    pushQuad(tA, tB, bA, bB, flipTop);
  }

  // Left & right gable edge thickness caps
  for (let j = 0; j < segZ; j++) {
    const lT0 = j * cols;
    const lT1 = (j + 1) * cols;
    pushQuad(lT0, lT1, vertCount + lT0, vertCount + lT1, flipTop);

    const rT0 = j * cols + segX;
    const rT1 = (j + 1) * cols + segX;
    pushQuad(rT1, rT0, vertCount + rT1, vertCount + rT0, flipTop);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Concave-sided gable end wall extruded along +X so zero gap shows under swooping eaves. */
function createCurvedGableGeo(halfD: number, roofH: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const peak = roofH + ridgeSagY(1);
  shape.moveTo(-halfD, -0.02);
  shape.lineTo(halfD, -0.02);
  const steps = 10;
  for (let s = steps; s >= 0; s--) {
    const v = s / steps;
    shape.lineTo(v * halfD, slopeProfileY(v, peak));
  }
  for (let s = 1; s <= steps; s++) {
    const v = s / steps;
    shape.lineTo(-v * halfD, slopeProfileY(v, peak));
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateY(Math.PI * 0.5); // shape X -> world -Z, extrude along +X
  geo.computeVertexNormals();
  return geo;
}

/** Scalloped sagging cloth canopy stretched over arched bent-wood wagon ribs. */
function createSaggingWagonCanopyGeo(
  lenX: number,
  halfD: number,
  archH: number,
  ribCount = 4
): THREE.BufferGeometry {
  const segX = 20;
  const segA = 16;
  const cols = segX + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j <= segA; j++) {
    const va = j / segA;
    const theta = va * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const edgeMask = Math.pow(1 - Math.abs(va * 2 - 1), 0.7);
    for (let i = 0; i <= segX; i++) {
      const ux = i / segX;
      const x = (ux - 0.5) * lenX;
      const ribPhase = ux * (ribCount - 1);
      const sag = -0.048 * Math.abs(Math.sin(ribPhase * Math.PI)) * edgeMask;
      const hemDrop = edgeMask < 0.16 ? -0.055 * (0.5 + 0.5 * Math.sin(ux * Math.PI * 6)) : 0;
      const y = sinT * (archH + sag) + hemDrop;
      const z = cosT * (halfD + sag * 0.45);
      positions.push(x, y, z);
      uvs.push(ux, va);
    }
  }

  for (let j = 0; j < segA; j++) {
    for (let i = 0; i < segX; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class Town3D {
  public readonly group = new THREE.Group();
  public readonly townLights: TownLightDef[] = [
    { x: 22.4, y: 68.15, color: '#ffae55', intensity: 1.15, distance: 5.8, flicker: 0.15 },
    { x: 11.55, y: 61.35, color: '#ffb860', intensity: 0.7, distance: 4.4, flicker: 0.12 },
    { x: 17.35, y: 62.85, color: '#ffb860', intensity: 0.7, distance: 4.4, flicker: 0.12 },
    { x: 24.35, y: 72.05, color: '#ffb860', intensity: 0.7, distance: 4.4, flicker: 0.12 },
    { x: ANVIL_WORLD_X, y: ANVIL_WORLD_Z, color: '#ff7828', intensity: 1.15, distance: 5.0, flicker: 0.35 },
  ];

  private readonly textures: PBRTextureBank;
  private readonly gltfBank?: StylizedGltfBank;
  private readonly ownedTextures: THREE.CanvasTexture[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private readonly houses: HouseRuntime[] = [];
  private readonly stalls: StallRuntime[] = [];
  private readonly laundryCloths: Array<{ pivot: THREE.Group; phase: number }> = [];
  private readonly gardenPlants: Array<{ obj: THREE.Object3D; phase: number }> = [];
  private tavernSignPivot: THREE.Group | null = null;
  private wagonLanternPivot: THREE.Group | null = null;
  private anvilFlashMat: THREE.MeshBasicMaterial | null = null;
  private anvilFlashMesh: THREE.Mesh | null = null;
  private forgeCoalMat: THREE.MeshStandardMaterial | null = null;
  private anvilFlashTimer = 0;

  private readonly villagers: AmbientVillager[] = [];
  private readonly critters: CritterRuntime[] = [];

  // Particle pools (zero per-frame allocations)
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkPool: InstancedParticle[] = [];
  private readonly leafMesh: THREE.InstancedMesh;
  private readonly leafPool: InstancedParticle[] = [];
  private readonly butterflyMesh: THREE.InstancedMesh;
  private readonly butterflyPool: InstancedParticle[] = [];
  private readonly smokePool: PuffParticle[] = [];
  private readonly steamPool: PuffParticle[] = [];
  private readonly notePool: PuffParticle[] = [];

  // Shared stylized environment materials
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly quoinStoneMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly woodDarkMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly hayMat: THREE.MeshStandardMaterial;
  private readonly leatherMat: THREE.MeshStandardMaterial;
  private readonly terracottaMat: THREE.MeshStandardMaterial;
  private readonly windowTex: THREE.CanvasTexture;
  private readonly puffTex: THREE.CanvasTexture;
  private readonly noteTex: THREE.CanvasTexture;
  private readonly signTex: THREE.CanvasTexture;

  private tAnim = 0;
  private hammerTimer = 0.6;
  private smokeTimer = 0;
  private steamTimer = 0;
  private leafTimer = 0.3;
  private noteTimer = 1.6;
  private disposed = false;

  // Scratch math objects (never allocated in update())
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  constructor(textures: PBRTextureBank, gltfBank?: StylizedGltfBank) {
    this.textures = textures;
    this.gltfBank = gltfBank;
    this.group.name = 'town3d_root';

    this.stoneMat = this.envPbrMat('stone', 1.6, 1.0, { roughness: 0.92, metalness: 0.04 });
    this.quoinStoneMat = this.envPbrMat('stone', 0.9, 0.9, { color: 0xb0a496, roughness: 0.9, metalness: 0.03 });
    this.woodMat = this.envPbrMat('wood', 1.5, 1.0, { roughness: 0.86, metalness: 0.03 });
    this.woodDarkMat = this.envPbrMat('wood_dark', 1.5, 1.0, { roughness: 0.88, metalness: 0.05 });
    this.ironMat = this.envPbrMat('iron', 1.0, 1.0, { roughness: 0.44, metalness: 0.82 }, { rimStrength: 0.22 });
    this.brassMat = this.envPbrMat('brass', 1.0, 1.0, { roughness: 0.32, metalness: 0.88 }, { rimStrength: 0.25 });
    this.hayMat = this.envPbrMat('hay', 1.6, 1.2, { color: 0xd9be6e, roughness: 0.96, metalness: 0.0 });
    this.leatherMat = this.envPbrMat('leather', 1.0, 1.0, { roughness: 0.82, metalness: 0.04 });
    this.terracottaMat = this.envSimpleMat({ color: 0x9c553b, roughness: 0.88, metalness: 0.02 });

    this.windowTex = this.makeWindowTexture();
    this.puffTex = this.makeSoftPuffTexture();
    this.noteTex = this.makeNoteTexture();
    this.signTex = this.makeTavernSignTexture();

    this.buildHouses();
    this.buildOutdoorForge();
    this.buildKitchenGarden();
    this.buildMarketStalls();
    this.buildTavernSign();
    this.buildMerchantWagon();
    this.buildLaundryLine();
    this.buildWeaponRack();
    this.buildBenches();
    this.buildCookingPotTripod();
    this.buildClutter();
    this.buildAnvilFlash();
    this.buildVillagers();
    this.buildCritters();
    if (this.gltfBank) {
      void this.upgradeWithGlbModels(this.gltfBank);
    }

    // Instanced sparks (HDR bloom!)
    const sparkGeo = new THREE.OctahedronGeometry(0.04, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });
    this.ownedMaterials.push(sparkMat);
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_CAP);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.sparkMesh);
    for (let i = 0; i < SPARK_CAP; i++) {
      this.sparkPool.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.5,
        phase: 0,
        scale: 0,
        colorHex: 0xffaa44,
      });
      this.sparkMesh.setColorAt(i, this.tmpColor.setHex(0xffaa44));
    }

    // Instanced autumn leaves
    const leafGeo = new THREE.CircleGeometry(0.09, 5);
    leafGeo.scale(1.35, 0.72, 1);
    const leafMat = this.envSimpleMat({
      color: 0xffffff,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.0,
    });
    this.leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, LEAF_CAP);
    this.leafMesh.frustumCulled = false;
    this.leafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.leafMesh);
    for (let i = 0; i < LEAF_CAP; i++) {
      this.leafPool.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 4.5,
        phase: i * 0.7,
        scale: 0,
        colorHex: i % 2 === 0 ? 0xc28644 : 0x8da34e,
      });
      this.leafMesh.setColorAt(i, this.tmpColor.setHex(i % 2 === 0 ? 0xc28644 : 0x8da34e));
    }

    // Instanced butterflies (2 flapping wing planes per butterfly)
    const wingGeo = new THREE.CircleGeometry(0.06, 5);
    wingGeo.scale(1.2, 0.9, 1);
    wingGeo.translate(0.045, 0, 0);
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    this.ownedMaterials.push(wingMat);
    this.butterflyMesh = new THREE.InstancedMesh(wingGeo, wingMat, BUTTERFLY_CAP * 2);
    this.butterflyMesh.frustumCulled = false;
    this.butterflyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.butterflyMesh);
    for (let i = 0; i < BUTTERFLY_CAP; i++) {
      const hex = i % 2 === 0 ? 0xffe896 : 0xc6e8f8;
      this.butterflyPool.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 4.8,
        phase: i * 1.1,
        scale: 0,
        colorHex: hex,
      });
      this.butterflyMesh.setColorAt(i * 2, this.tmpColor.setHex(hex));
      this.butterflyMesh.setColorAt(i * 2 + 1, this.tmpColor.setHex(hex));
    }

    this.initSpritePool(this.smokePool, SMOKE_CAP, this.puffTex, 0xccc6bc, 0.34, false);
    this.initSpritePool(this.steamPool, STEAM_CAP, this.puffTex, 0xebe6dc, 0.42, false);
    this.initSpritePool(this.notePool, NOTE_CAP, this.noteTex, 0xffd97d, 0.92, true);

    this.hideAllInactiveInstances();
    this.reset();
  }

  private envPbrMat(
    key: PBRTextureKey,
    repeatX = 1,
    repeatY = 1,
    opts: THREE.MeshStandardMaterialParameters = {},
    styleOpts: Parameters<typeof applyEnvironmentStylized>[1] = {}
  ): THREE.MeshStandardMaterial {
    const tex = this.textures.get(key, repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      roughnessMap: tex.roughnessMap,
      roughness: 0.86,
      metalness: 0.04,
      ...opts,
    });
    applyEnvironmentStylized(mat, styleOpts);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private envSimpleMat(
    opts: THREE.MeshStandardMaterialParameters,
    styleOpts: Parameters<typeof applyEnvironmentStylized>[1] = {}
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.85,
      metalness: 0.03,
      ...opts,
    });
    applyEnvironmentStylized(mat, styleOpts);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private charMat(
    opts: THREE.MeshStandardMaterialParameters,
    rimColor: THREE.ColorRepresentation = 0xa8ccf8,
    rimStrength = 0.44
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.82,
      metalness: 0.04,
      ...opts,
    });
    applyCharacterStylized(mat, rimColor, rimStrength);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private rawSimpleMat(opts: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.85,
      metalness: 0.03,
      ...opts,
    });
    this.ownedMaterials.push(mat);
    return mat;
  }

  private initSpritePool(
    pool: PuffParticle[],
    count: number,
    tex: THREE.CanvasTexture,
    colorHex: number,
    baseOpacity: number,
    hdr: boolean
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: colorHex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: !hdr,
      });
      this.ownedMaterials.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      pool.push({
        sprite,
        mat,
        active: false,
        age: 0,
        maxAge: 2.0,
        vx: 0,
        vy: 0,
        vz: 0,
        startScale: 0.25,
        endScale: 0.85,
        baseOpacity,
        phase: i * 1.37,
      });
    }
  }

  private registerOwnedTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    this.ownedTextures.push(tex);
    return tex;
  }

  private makeWindowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 80;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 44, 6, 32, 40, 44);
    grad.addColorStop(0, '#fff2b8');
    grad.addColorStop(0.55, '#ffb84a');
    grad.addColorStop(1, '#b85c1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 80);

    ctx.strokeStyle = '#241b16';
    ctx.lineWidth = 3;
    for (let i = -64; i < 128; i += 20) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 80, 80);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 80, 0);
      ctx.lineTo(i, 80);
      ctx.stroke();
    }
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(32, 0);
    ctx.lineTo(32, 80);
    ctx.moveTo(0, 40);
    ctx.lineTo(64, 40);
    ctx.stroke();
    ctx.strokeRect(2, 2, 60, 76);

    return this.registerOwnedTexture(c, true);
  }

  private makeStripeAwningTexture(c1: string, c2: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const stripes = 6;
    const sw = c.width / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? c1 : c2;
      ctx.fillRect(i * sw, 0, sw + 0.5, c.height);
      ctx.fillStyle = 'rgba(20, 14, 10, 0.22)';
      ctx.fillRect(i * sw, 0, 2, c.height);
    }
    for (let y = 0; y < c.height; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(255,248,230,0.06)' : 'rgba(20,14,10,0.08)';
      ctx.fillRect(0, y, c.width, 2);
    }
    const edge = ctx.createLinearGradient(0, 0, 0, c.height);
    edge.addColorStop(0, 'rgba(0,0,0,0.18)');
    edge.addColorStop(0.5, 'rgba(0,0,0,0.0)');
    edge.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, c.width, c.height);
    return this.registerOwnedTexture(c, true);
  }

  private makeTavernSignTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#382417';
    ctx.fillRect(0, 0, 128, 96);
    for (let y = 0; y < 96; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? 'rgba(255,220,170,0.06)' : 'rgba(10,5,2,0.16)';
      ctx.fillRect(0, y, 128, 2);
    }
    ctx.strokeStyle = '#d4a259';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 118, 86);
    ctx.strokeStyle = '#6c4920';
    ctx.lineWidth = 2;
    ctx.strokeRect(11, 11, 106, 74);

    ctx.strokeStyle = '#b4c0cc';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(28, 72);
    ctx.lineTo(100, 22);
    ctx.stroke();
    ctx.fillStyle = '#d4a259';
    ctx.fillRect(28, 60, 18, 6);

    ctx.fillStyle = '#f5ca64';
    ctx.fillRect(46, 36, 32, 38);
    ctx.fillStyle = '#d19834';
    ctx.fillRect(51, 41, 5, 28);
    ctx.fillRect(62, 41, 5, 28);
    ctx.strokeStyle = '#f5ca64';
    ctx.lineWidth = 6;
    ctx.strokeRect(78, 44, 12, 22);
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath();
    ctx.arc(52, 34, 9, 0, Math.PI * 2);
    ctx.arc(63, 30, 11, 0, Math.PI * 2);
    ctx.arc(73, 34, 8, 0, Math.PI * 2);
    ctx.fill();
    return this.registerOwnedTexture(c, true);
  }

  private makeSoftPuffTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.45, 'rgba(235,230,222,0.52)');
    g.addColorStop(1, 'rgba(220,215,205,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return this.registerOwnedTexture(c, true);
  }

  private makeNoteTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 64, 64);
    ctx.shadowColor = '#ffbe44';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fff0b2';
    ctx.font = 'bold 46px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♪', 32, 34);
    return this.registerOwnedTexture(c, true);
  }

  /** Helper creating a curved wooden scroll corbel supporting jettied Tudor upper walls. */
  private createCorbelGeo(): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(0, 0.34);
    s.lineTo(0.22, 0.34);
    s.quadraticCurveTo(0.18, 0.14, 0.06, 0.02);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
    g.translate(0, 0, -0.06);
    g.rotateY(-Math.PI * 0.5); // projects outward along +Z
    return g;
  }

  private buildHouses(): void {
    const roofOverhangX = 0.34;
    const roofOverhangZ = 0.42;
    const corbelGeo = this.createCorbelGeo();
    const interiorFloorMat = this.envPbrMat('wood_dark', 2.0, 1.5, { color: 0x4b3424, roughness: 0.94 });

    HOUSE_SPECS.forEach((spec, idx) => {
      const w = spec.x2 - spec.x1;
      const d = spec.z2 - spec.z1;
      const cx = (spec.x1 + spec.x2) * 0.5;
      const cz = (spec.z1 + spec.z2) * 0.5;

      const houseGroup = new THREE.Group();
      houseGroup.name = `house_${spec.id}`;
      houseGroup.position.set(cx, 0, cz);
      this.group.add(houseGroup);

      // ================================================================
      // 1. OPAQUE BASE (y = 0 .. 0.72m): battered plinth, corner quoins,
      //    stone door step, and warm wood interior floor for cutaway view!
      // ================================================================
      const plinthBody = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.14, CUTAWAY_BASE_H, d + 0.14),
        this.stoneMat
      );
      plinthBody.position.y = CUTAWAY_BASE_H * 0.5;
      plinthBody.castShadow = true;
      plinthBody.receiveShadow = true;
      houseGroup.add(plinthBody);

      // Flared buttressed ground skirt (y = 0..0.28)
      const skirt = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.24, 0.28, d + 0.24),
        this.quoinStoneMat
      );
      skirt.position.y = 0.14;
      skirt.castShadow = true;
      skirt.receiveShadow = true;
      houseGroup.add(skirt);

      // Chamfered stone plinth cap at y = 0.72
      const plinthCap = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.22, 0.08, d + 0.22),
        this.quoinStoneMat
      );
      plinthCap.position.y = CUTAWAY_BASE_H;
      plinthCap.receiveShadow = true;
      houseGroup.add(plinthCap);

      // Warm dark-wood interior cutaway floor slab visible when upper house fades!
      const floorSlab = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.12, 0.05, d - 0.12),
        interiorFloorMat
      );
      floorSlab.position.y = CUTAWAY_BASE_H + 0.03;
      floorSlab.receiveShadow = true;
      houseGroup.add(floorSlab);

      // Door stone threshold step (opaque base)
      const doorX =
        spec.style === 'watch'
          ? 0
          : spec.style === 'apothecary'
          ? -0.35
          : spec.style === 'tavern'
          ? -0.6
          : -0.4;
      const doorW = spec.style === 'tavern' || spec.style === 'guild' ? 1.02 : 0.8;
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(doorW + 0.44, 0.14, 0.52),
        this.quoinStoneMat
      );
      step.position.set(doorX, 0.07, d * 0.5 + 0.26);
      step.receiveShadow = true;
      houseGroup.add(step);

      // Lower foundation corner buttress quoins (0..0.72)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (let q = 0; q < 3; q++) {
            const qw = q % 2 === 0 ? 0.34 : 0.24;
            const qd = q % 2 === 0 ? 0.24 : 0.34;
            const quoin = new THREE.Mesh(new THREE.BoxGeometry(qw, 0.2, qd), this.quoinStoneMat);
            quoin.position.set(sx * (w * 0.5 + 0.05), 0.12 + q * 0.22, sz * (d * 0.5 + 0.05));
            quoin.castShadow = true;
            houseGroup.add(quoin);
          }
        }
      }

      // ================================================================
      // 2. FULL CUTAWAY UPPER GROUP (y = 0.72 .. peak): walls, beams,
      //    doors, windows, shutters, dormers, swooping roof & chimney!
      //    Fades smoothly to opacity 0.14 whenever occluding the hero!
      // ================================================================
      const cutawayGroup = new THREE.Group();
      cutawayGroup.name = `cutaway_${spec.id}`;
      houseGroup.add(cutawayGroup);

      const cutawayMaterials: THREE.MeshStandardMaterial[] = [];
      const addCutPbr = (
        key: PBRTextureKey,
        rx: number,
        ry: number,
        colorHex?: number,
        rough = 0.88
      ): THREE.MeshStandardMaterial => {
        const tex = this.textures.get(key, rx, ry);
        const m = new THREE.MeshStandardMaterial({
          map: tex.map,
          normalMap: tex.normalMap,
          roughnessMap: tex.roughnessMap,
          color: colorHex ?? 0xffffff,
          roughness: rough,
          metalness: key === 'iron' ? 0.78 : key === 'brass' ? 0.85 : 0.04,
          transparent: true,
          depthWrite: true,
          opacity: 1,
        });
        applyEnvironmentStylized(m, { groundAoHeight: 0 });
        this.ownedMaterials.push(m);
        cutawayMaterials.push(m);
        return m;
      };

      const addCutSimple = (
        colorHex: number,
        rough = 0.85,
        side: THREE.Side = THREE.FrontSide
      ): THREE.MeshStandardMaterial => {
        const m = new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: rough,
          metalness: 0.03,
          side,
          transparent: true,
          depthWrite: true,
          opacity: 1,
        });
        applyEnvironmentStylized(m, { groundAoHeight: 0 });
        this.ownedMaterials.push(m);
        cutawayMaterials.push(m);
        return m;
      };

      const plasterMat = addCutPbr('plaster', w * 0.55, spec.wallH * 0.5, spec.plasterTint, 0.92);
      const cutStoneMat = addCutPbr('stone', 1.2, 1.0, spec.style === 'smithy' ? 0x625a56 : 0x9b8676, 0.92);
      const quoinCutMat = addCutPbr('stone', 0.8, 0.8, 0xb5a898, 0.9);
      const cutWoodMat = addCutPbr('wood', 1.4, 1.0, undefined, 0.86);
      const cutWoodDarkMat = addCutPbr('wood_dark', 1.6, 1.0, undefined, 0.88);
      const cutIronMat = addCutPbr('iron', 1.0, 1.0, undefined, 0.44);
      const cutBrassMat = addCutPbr('brass', 1.0, 1.0, undefined, 0.34);
      const tileMat = addCutPbr('roof_tile', w * 0.72, spec.roofH * 0.95, spec.roofTint, 0.8);
      const shutterMat = addCutSimple(spec.shutterTint, 0.84);

      const winMat = new THREE.MeshStandardMaterial({
        map: this.windowTex,
        emissive: new THREE.Color(spec.style === 'apothecary' ? 0xffbb55 : 0xffaa44),
        emissiveMap: this.windowTex,
        emissiveIntensity: 1.48,
        roughness: 0.28,
        metalness: 0.1,
        transparent: true,
        depthWrite: true,
        opacity: 1,
      });
      this.ownedMaterials.push(winMat);
      cutawayMaterials.push(winMat);
      const windowMaterials: THREE.MeshStandardMaterial[] = [winMat];

      const upperH = spec.wallH - CUTAWAY_BASE_H;
      const isGrand = spec.style === 'tavern' || spec.style === 'guild';
      const wallW = isGrand ? w + 0.22 : w + 0.04;
      const wallD = isGrand ? d + 0.22 : d + 0.04;

      if (spec.style === 'smithy') {
        const masonryH = Math.min(upperH, 0.72);
        const masonry = new THREE.Mesh(new THREE.BoxGeometry(w, masonryH, d), cutStoneMat);
        masonry.position.y = CUTAWAY_BASE_H + masonryH * 0.5;
        masonry.castShadow = true;
        masonry.receiveShadow = true;
        cutawayGroup.add(masonry);

        const plasterH = upperH - masonryH;
        const topBox = new THREE.Mesh(new THREE.BoxGeometry(wallW, plasterH, wallD), plasterMat);
        topBox.position.y = spec.wallH - plasterH * 0.5;
        topBox.castShadow = true;
        topBox.receiveShadow = true;
        cutawayGroup.add(topBox);
      } else if (isGrand) {
        // Classic jettied medieval inn / guildhall with curved S-scroll corbels!
        const lowerH = upperH * 0.44;
        const topStoryH = upperH * 0.56;
        const lower = new THREE.Mesh(new THREE.BoxGeometry(w, lowerH, d), plasterMat);
        lower.position.y = CUTAWAY_BASE_H + lowerH * 0.5;
        lower.castShadow = true;
        lower.receiveShadow = true;
        cutawayGroup.add(lower);

        const jet = new THREE.Mesh(new THREE.BoxGeometry(wallW, topStoryH, wallD), plasterMat);
        jet.position.y = CUTAWAY_BASE_H + lowerH + topStoryH * 0.5;
        jet.castShadow = true;
        jet.receiveShadow = true;
        cutawayGroup.add(jet);

        const jetBeam = new THREE.Mesh(
          new THREE.BoxGeometry(wallW + 0.12, 0.13, wallD + 0.12),
          cutWoodDarkMat
        );
        jetBeam.position.y = CUTAWAY_BASE_H + lowerH;
        cutawayGroup.add(jetBeam);

        const corbelCount = 4;
        for (let i = 0; i < corbelCount; i++) {
          const bx = -w * 0.39 + (i / (corbelCount - 1)) * w * 0.78;
          const corbel = new THREE.Mesh(corbelGeo, cutWoodDarkMat);
          corbel.position.set(bx, CUTAWAY_BASE_H + lowerH - 0.32, d * 0.5);
          cutawayGroup.add(corbel);

          const backCorbel = new THREE.Mesh(corbelGeo, cutWoodDarkMat);
          backCorbel.rotation.y = Math.PI;
          backCorbel.position.set(bx, CUTAWAY_BASE_H + lowerH - 0.32, -d * 0.5);
          cutawayGroup.add(backCorbel);
        }
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(wallW, upperH, wallD), plasterMat);
        body.position.y = CUTAWAY_BASE_H + upperH * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        cutawayGroup.add(body);
      }

      // Alternating sculpted stone corner quoins up the upper corners
      const quoinRows = Math.max(3, Math.floor(upperH / 0.34));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (let q = 0; q < quoinRows; q++) {
            const qw = q % 2 === 0 ? 0.3 : 0.2;
            const qd = q % 2 === 0 ? 0.2 : 0.3;
            const qm = new THREE.Mesh(new THREE.BoxGeometry(qw, 0.22, qd), quoinCutMat);
            qm.position.set(
              sx * (wallW * 0.5 + 0.02),
              CUTAWAY_BASE_H + 0.16 + q * 0.32,
              sz * (wallD * 0.5 + 0.02)
            );
            cutawayGroup.add(qm);
          }
        }
      }

      // Half-timbering (posts, beams, studs & diagonal arched braces!)
      this.addHalfTimbering(cutawayGroup, wallW, wallD, spec.wallH, CUTAWAY_BASE_H, cutWoodDarkMat);

      // Arched recessed oak door (upper part in cutawayGroup, bottom overlaps plinth smoothly)
      const doorH = 1.54;
      this.addArchedDoor(
        cutawayGroup,
        doorX,
        d * 0.5,
        doorW,
        doorH,
        isGrand,
        cutWoodMat,
        cutWoodDarkMat,
        quoinCutMat,
        cutIronMat,
        cutBrassMat
      );

      // Curved tiled door awning on bakery / tavern / guildhall
      if (spec.style === 'bakery' || isGrand) {
        const awSlab = new THREE.Mesh(
          createSwoopingRoofSlopeGeo(doorW + 0.58, 0.62, 0.38, 1, 0.07, 6, 4),
          tileMat
        );
        awSlab.position.set(doorX, doorH + 0.14, d * 0.5 + 0.02);
        awSlab.castShadow = true;
        cutawayGroup.add(awSlab);
        for (const sx of [-1, 1]) {
          const br = new THREE.Mesh(corbelGeo, cutWoodDarkMat);
          br.scale.set(0.75, 0.75, 0.75);
          br.position.set(doorX + sx * (doorW * 0.5 + 0.08), doorH - 0.12, d * 0.5);
          cutawayGroup.add(br);
        }
      }

      // Projecting leaded-glass windows with angled wooden shutters & flower/herb boxes
      const winZ = wallD * 0.5;
      const winYLow = CUTAWAY_BASE_H + 0.58;
      const addFlowerBox =
        spec.style === 'bakery' || spec.style === 'apothecary' || spec.style === 'tavern';

      if (spec.style === 'watch') {
        this.addWindow(cutawayGroup, 0.9, winYLow, winZ, 0.54, 0.62, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
        this.addWindow(cutawayGroup, -0.9, winYLow, winZ, 0.54, 0.62, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
        this.addWindow(cutawayGroup, wallW * 0.5, winYLow, 0, 0.54, 0.62, Math.PI * 0.5, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
      } else if (spec.style === 'smithy') {
        this.addWindow(cutawayGroup, 1.05, winYLow + 0.12, d * 0.5, 0.68, 0.56, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
        // Glowing ember forge vent window on west wall facing outdoor forge!
        const forgeWinMat = winMat.clone();
        forgeWinMat.emissive.setHex(0xff5e1a);
        forgeWinMat.emissiveIntensity = 1.75;
        this.ownedMaterials.push(forgeWinMat);
        cutawayMaterials.push(forgeWinMat);
        windowMaterials.push(forgeWinMat);
        this.addWindow(cutawayGroup, -w * 0.5, winYLow + 0.1, 0.18, 0.64, 0.5, -Math.PI * 0.5, forgeWinMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
      } else {
        this.addWindow(cutawayGroup, 1.05, winYLow, d * 0.5, 0.6, 0.7, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, addFlowerBox, addCutSimple);
        if (w >= 5) {
          this.addWindow(cutawayGroup, -1.55, winYLow, d * 0.5, 0.54, 0.66, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, addFlowerBox, addCutSimple);
        }
        this.addWindow(cutawayGroup, -wallW * 0.5, winYLow + (isGrand ? 0.52 : 0), -0.35, 0.52, 0.62, -Math.PI * 0.5, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
        this.addWindow(cutawayGroup, wallW * 0.5, winYLow + (isGrand ? 0.52 : 0), 0.35, 0.52, 0.62, Math.PI * 0.5, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
      }

      if (isGrand) {
        const upY = spec.wallH - 0.58;
        this.addWindow(cutawayGroup, -1.38, upY, winZ, 0.56, 0.64, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
        this.addWindow(cutawayGroup, 0.0, upY, winZ, 0.56, 0.64, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, addFlowerBox, addCutSimple);
        this.addWindow(cutawayGroup, 1.38, upY, winZ, 0.56, 0.64, 0, winMat, cutWoodDarkMat, cutWoodMat, shutterMat, false, addCutSimple);
      }

      // Guild banner hanging beside entrance
      if (spec.style === 'guild') {
        const bannerMat = addCutPbr('cloth_blue', 1, 1, undefined, 0.9);
        bannerMat.side = THREE.DoubleSide;
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.95), bannerMat);
        banner.position.set(doorX + 0.88, 1.88, d * 0.5 + 0.14);
        cutawayGroup.add(banner);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.58, 8), cutBrassMat);
        rod.rotation.z = Math.PI * 0.5;
        rod.position.set(doorX + 0.88, 2.36, d * 0.5 + 0.14);
        cutawayGroup.add(rod);
      }

      // Dark wood attic ceiling cap moves WITH cutawayGroup so player is never occluded
      const ceilingCap = new THREE.Mesh(
        new THREE.BoxGeometry(wallW - 0.04, 0.1, wallD - 0.04),
        cutWoodDarkMat
      );
      ceilingCap.position.y = spec.wallH - 0.04;
      cutawayGroup.add(ceilingCap);

      // ==== SWOOPING CURVED PITCHED ROOF ====
      const halfD = wallD * 0.5;
      const gableGeo = createCurvedGableGeo(halfD, spec.roofH, 0.22);
      const westGable = new THREE.Mesh(gableGeo, plasterMat);
      westGable.position.set(-wallW * 0.5, spec.wallH, 0);
      westGable.castShadow = true;
      westGable.receiveShadow = true;
      cutawayGroup.add(westGable);

      const eastGable = new THREE.Mesh(gableGeo, plasterMat);
      eastGable.position.set(wallW * 0.5 - 0.22, spec.wallH, 0);
      eastGable.castShadow = true;
      eastGable.receiveShadow = true;
      cutawayGroup.add(eastGable);

      const overhangX = spec.style === 'smithy' ? 0.14 : roofOverhangX;
      const roofSpanX = wallW + overhangX * 2;
      const runZ = halfD + roofOverhangZ;

      const northRoofGeo = createSwoopingRoofSlopeGeo(roofSpanX, runZ, spec.roofH, -1, 0.13);
      const southRoofGeo = createSwoopingRoofSlopeGeo(roofSpanX, runZ, spec.roofH, 1, 0.13);

      const northSlope = new THREE.Mesh(northRoofGeo, tileMat);
      northSlope.position.y = spec.wallH;
      northSlope.castShadow = true;
      northSlope.receiveShadow = true;
      cutawayGroup.add(northSlope);

      const southSlope = new THREE.Mesh(southRoofGeo, tileMat);
      southSlope.position.y = spec.wallH;
      southSlope.castShadow = true;
      southSlope.receiveShadow = true;
      cutawayGroup.add(southSlope);

      // Sculpted ridge spine & crest tiles following the concave sag curve!
      const ridgePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const u = (i / 10) * 2 - 1;
        ridgePts.push(new THREE.Vector3(u * (roofSpanX * 0.5 + 0.04), spec.wallH + spec.roofH + ridgeSagY(u) + 0.04, 0));
      }
      const ridgeCurve = new THREE.CatmullRomCurve3(ridgePts);
      const ridgeSpine = new THREE.Mesh(
        new THREE.TubeGeometry(ridgeCurve, 16, 0.11, 8, false),
        cutWoodDarkMat
      );
      ridgeSpine.castShadow = true;
      cutawayGroup.add(ridgeSpine);

      // Scalloped 3D ridge crest capstones
      const crestCount = Math.max(5, Math.round(roofSpanX * 1.4));
      for (let i = 1; i < crestCount; i++) {
        const t = i / crestCount;
        const p = ridgeCurve.getPoint(t);
        const crest = new THREE.Mesh(new THREE.SphereGeometry(0.08, 7, 5), tileMat);
        crest.scale.set(1.25, 0.72, 0.8);
        crest.position.set(p.x, p.y + 0.08, 0);
        cutawayGroup.add(crest);
      }

      // Curved gothic verge bargeboards & lathe-turned spire finials at both gables
      const finialProfile = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.085, 0.05),
        new THREE.Vector2(0.05, 0.18),
        new THREE.Vector2(0.075, 0.24),
        new THREE.Vector2(0.015, 0.56),
        new THREE.Vector2(0, 0.6),
      ];
      const finialGeo = new THREE.LatheGeometry(finialProfile, 8);
      for (const sx of [-1, 1]) {
        const gableX = sx * (roofSpanX * 0.5 - 0.05);
        const peakY = spec.wallH + spec.roofH + ridgeSagY(1);
        const finial = new THREE.Mesh(finialGeo, cutWoodDarkMat);
        finial.position.set(gableX, peakY + 0.02, 0);
        cutawayGroup.add(finial);

        for (const sz of [-1, 1] as const) {
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 8; k++) {
            const v = k / 8;
            pts.push(new THREE.Vector3(gableX, spec.wallH + slopeProfileY(v, spec.roofH + ridgeSagY(1)) - 0.02, sz * v * runZ));
          }
          const barge = new THREE.Mesh(
            new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.065, 6, false),
            cutWoodDarkMat
          );
          cutawayGroup.add(barge);
        }

        // Gable timber king post
        const king = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.06, spec.roofH * 0.88, 6),
          cutWoodDarkMat
        );
        king.position.set(sx * (wallW * 0.5 + 0.02), spec.wallH + spec.roofH * 0.44, 0);
        cutawayGroup.add(king);
      }

      // Tavern & Guildhall cute south-facing dormer gable with swooping mini-roof!
      if (isGrand) {
        const dormer = new THREE.Group();
        dormer.position.set(0, spec.wallH + spec.roofH * 0.34, halfD * 0.52);
        const dBox = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.86, 0.96), plasterMat);
        dBox.castShadow = true;
        dormer.add(dBox);
        const dRoofL = new THREE.Mesh(createSwoopingRoofSlopeGeo(1.18, 0.72, 0.58, -1, 0.06, 6, 4), tileMat);
        dRoofL.rotation.y = Math.PI * 0.5;
        dRoofL.position.set(0, 0.38, 0.04);
        dormer.add(dRoofL);
        const dRoofR = new THREE.Mesh(createSwoopingRoofSlopeGeo(1.18, 0.72, 0.58, 1, 0.06, 6, 4), tileMat);
        dRoofR.rotation.y = Math.PI * 0.5;
        dRoofR.position.set(0, 0.38, 0.04);
        dormer.add(dRoofR);
        const dWin = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.48), winMat);
        dWin.position.set(0, -0.02, 0.49);
        dormer.add(dWin);
        cutawayGroup.add(dormer);
      }

      // Tapered stone chimney stack with corbel collar & twin terracotta chimney pots!
      const chLocalX = spec.chimneySide === 'west' ? -wallW * 0.34 : wallW * 0.34;
      const chLocalZ = (spec.chimneyZFrac - 0.5) * wallD;
      const chBaseY = spec.wallH * 0.48;
      const chTopY = spec.wallH + spec.roofH + 0.86;
      const chStackH = chTopY - chBaseY;
      const chR = spec.style === 'smithy' ? 0.54 : 0.4;
      const chimney = new THREE.Mesh(
        new THREE.CylinderGeometry(chR * 0.72, chR * 1.05, chStackH, 4),
        cutStoneMat
      );
      chimney.rotation.y = Math.PI * 0.25;
      chimney.position.set(chLocalX, chBaseY + chStackH * 0.5, chLocalZ);
      chimney.castShadow = true;
      cutawayGroup.add(chimney);

      const chCap = new THREE.Mesh(
        new THREE.CylinderGeometry(chR * 0.94, chR * 0.72, 0.16, 4),
        quoinCutMat
      );
      chCap.rotation.y = Math.PI * 0.25;
      chCap.position.set(chLocalX, chTopY + 0.06, chLocalZ);
      cutawayGroup.add(chCap);

      const potMat = addCutSimple(0x9c553b, 0.88);
      for (const pxOff of spec.style === 'watch' ? [0] : [-0.13, 0.13]) {
        const pot = new THREE.Mesh(
          new THREE.CylinderGeometry(0.085, 0.1, 0.26, 10),
          potMat
        );
        pot.position.set(chLocalX + pxOff, chTopY + 0.25, chLocalZ);
        cutawayGroup.add(pot);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 10), potMat);
        rim.rotation.x = Math.PI * 0.5;
        rim.position.set(chLocalX + pxOff, chTopY + 0.37, chLocalZ);
        cutawayGroup.add(rim);
      }

      this.mergeStaticChildrenByMaterial(cutawayGroup);
      this.mergeStaticChildrenByMaterial(houseGroup, cutawayGroup);

      this.houses.push({
        id: spec.id,
        x1: spec.x1,
        z1: spec.z1,
        x2: spec.x2,
        z2: spec.z2,
        wallH: spec.wallH,
        roofH: spec.roofH,
        houseGroup,
        cutawayGroup,
        cutawayMaterials,
        windowMaterials,
        isTransparent: false,
        fade: 1,
        chimneyTop: new THREE.Vector3(cx + chLocalX, chTopY + 0.44, cz + chLocalZ),
        phase: idx * 1.31,
      });
    });
  }

  /**
   * Asynchronously upgrades procedural village houses to Draco-compressed sculpted CC0 GLB
   * models processed in Blender 4.5.10 LTS (with Ravenswatch stylized shader & full cutaway).
   * Falls back cleanly to procedural houses on frame 1 or if a model fails to load.
   */
  private async upgradeWithGlbModels(bank: StylizedGltfBank): Promise<void> {
    const houseModelMap: Record<
      string,
      { file: string; rotY: number; scalePadX: number; scalePadZ: number; targetH: number; roofTint?: number; isCustomPbr?: boolean }
    > = {
      nw_watch: { file: 'house_3.glb', rotY: 0, scalePadX: 1.05, scalePadZ: 1.05, targetH: 4.1 },
      sw_bakery: { file: 'house_2.glb', rotY: Math.PI * 0.5, scalePadX: 1.0, scalePadZ: 1.0, targetH: 4.7 },
      se_apothecary: { file: 'house_1.glb', rotY: Math.PI * 0.5, scalePadX: 1.0, scalePadZ: 1.0, targetH: 4.9 },
      east_tavern: { file: 'ai_tavern.glb', rotY: -Math.PI * 0.5, scalePadX: 1.06, scalePadZ: 1.06, targetH: 5.95, isCustomPbr: true },
      sw_guildhall: { file: 'house_1.glb', rotY: Math.PI * 0.5, scalePadX: 1.04, scalePadZ: 1.04, targetH: 5.4, roofTint: 0x3b4d78 },
      se_smithy: { file: 'house_blacksmith.glb', rotY: 0, scalePadX: 1.02, scalePadZ: 1.02, targetH: 4.55 },
    };

    await Promise.allSettled(
      this.houses.map(async (h) => {
        const cfg = houseModelMap[h.id];
        if (!cfg) return;
        const asset = await bank.load(cfg.file);
        if (this.disposed) return;

        const clone = asset.scene.clone(true);
        const wrapper = new THREE.Group();
        wrapper.name = `glb_house_${h.id}`;
        clone.rotation.y = cfg.rotY;
        wrapper.add(clone);
        wrapper.updateMatrixWorld(true);

        const rawBox = new THREE.Box3().setFromObject(wrapper);
        const rawSize = new THREE.Vector3();
        const rawCenter = new THREE.Vector3();
        rawBox.getSize(rawSize);
        rawBox.getCenter(rawCenter);

        const targetW = (h.x2 - h.x1 + 1) * cfg.scalePadX;
        const targetD = (h.z2 - h.z1 + 1) * cfg.scalePadZ;
        const sx = rawSize.x > 0.01 ? targetW / rawSize.x : 1;
        const sy = rawSize.y > 0.01 ? cfg.targetH / rawSize.y : 1;
        const sz = rawSize.z > 0.01 ? targetD / rawSize.z : 1;
        // Uniform-ish scaling capped so buildings look naturally proportioned (never squished)
        const sXZ = Math.min(sx, sz);
        clone.scale.set(sXZ * 1.03, Math.min(sy, sXZ * 1.22), sXZ * 1.03);
        wrapper.updateMatrixWorld(true);

        const fitBox = new THREE.Box3().setFromObject(wrapper);
        const fitCenter = new THREE.Vector3();
        fitBox.getCenter(fitCenter);
        clone.position.x -= fitCenter.x;
        clone.position.z -= fitCenter.z;
        clone.position.y -= fitBox.min.y;

        const newCutMats: THREE.MeshStandardMaterial[] = [];
        const newWinMats: THREE.MeshStandardMaterial[] = [];
        const matBySrc = new Map<THREE.Material, THREE.MeshStandardMaterial>();

        clone.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const replaced = mats.map((srcMat) => {
            const cached = matBySrc.get(srcMat);
            if (cached) return cached;
            if (!(srcMat instanceof THREE.MeshStandardMaterial)) return srcMat;
            const m = srcMat.clone();
            const lname = m.name.toLowerCase();
            m.transparent = true;
            m.depthWrite = true;
            m.opacity = 1;
            if (cfg.isCustomPbr) {
              // Preserve hand-painted 1K PBR textures on custom AI sculpted building & boost glowing amber windows!
              m.roughness = Math.max(m.roughness, 0.72);
              m.customProgramCacheKey = () => 'glb-ai-window-glow-v1';
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace(
                  '#include <emissivemap_fragment>',
                  `#include <emissivemap_fragment>
                  {
                    float warmWin = smoothstep(0.46, 0.72, diffuseColor.r)
                      * smoothstep(0.24, 0.52, diffuseColor.g)
                      * (1.0 - smoothstep(0.16, 0.34, diffuseColor.b))
                      * smoothstep(0.22, 0.42, diffuseColor.r - diffuseColor.b)
                      * (1.0 - smoothstep(0.45, 0.75, abs(vRwWorldNormal.y)));
                    totalEmissiveRadiance += vec3(1.85, 1.02, 0.30) * warmWin;
                  }`
                );
              };
              applyEnvironmentStylized(m, {
                rimColor: 0xa2c6f8,
                rimStrength: 0.20,
                rimPower: 2.6,
                painterlyBands: 0.14,
                shadowTint: 0x121c34,
                shadowTintStrength: 0.22,
                groundAoHeight: 0.45,
                groundAoStrength: 0.22,
                cacheKeyTag: 'glb-ai-tavern',
              });
              newWinMats.push(m);
            } else if (lname.includes('window')) {
              m.emissive.setHex(0xff9c38);
              m.emissiveIntensity = 1.55;
              m.roughness = 0.25;
              newWinMats.push(m);
            } else {
              if (cfg.roofTint && lname.includes('rooftiles')) {
                m.color.setHex(cfg.roofTint);
              }
              if (lname.includes('rooftiles')) {
                // Inject true roof-slope scalloped overlapping shingle rows (parallel to eaves regardless of pitch!)
                m.customProgramCacheKey = () => `glb-roof-shingles-v2:${cfg.roofTint ?? 0}`;
                m.onBeforeCompile = (shader) => {
                  shader.vertexShader =
                    'varying vec3 vShingleWPos;\n' +
                    shader.vertexShader.replace(
                      '#include <worldpos_vertex>',
                      '#include <worldpos_vertex>\nvShingleWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
                    );
                  shader.fragmentShader =
                    `varying vec3 vShingleWPos;
                    float shHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                    float shNoise(vec2 p) {
                      vec2 i = floor(p);
                      vec2 f = fract(p);
                      vec2 u = f * f * (3.0 - 2.0 * f);
                      return mix(
                        mix(shHash(i), shHash(i + vec2(1.0, 0.0)), u.x),
                        mix(shHash(i + vec2(0.0, 1.0)), shHash(i + vec2(1.0, 1.0)), u.x),
                        u.y
                      );
                    }
                    \n` +
                    shader.fragmentShader.replace(
                      '#include <map_fragment>',
                      `#include <map_fragment>
                      {
                        vec3 rn = normalize(vRwWorldNormal);
                        float slopeMask = (1.0 - smoothstep(0.76, 0.94, abs(rn.y))) * step(0.18, rn.y);
                        vec3 eaveDir = normalize(vec3(-rn.z, 0.0, rn.x) + vec3(1e-4, 0.0, 0.0));
                        vec3 upDir = normalize(cross(rn, eaveDir));
                        if (upDir.y < 0.0) upDir = -upDir;
                        float eaveDist = dot(vShingleWPos, eaveDir);
                        float slopeDist = dot(vShingleWPos, upDir);
                        // Tight staggered shingle courses following actual roof slope
                        float rowCoord = slopeDist * 4.45 + shNoise(vec2(eaveDist * 1.1, slopeDist * 0.7)) * 0.08;
                        float rowIdx = floor(rowCoord);
                        float rowF = fract(rowCoord);
                        float jitter = (shHash(vec2(rowIdx, 7.3)) - 0.5) * 0.14;
                        float colCoord = eaveDist * 4.15 + mod(rowIdx, 2.0) * 0.5 + jitter;
                        float colIdx = floor(colCoord);
                        float colF = fract(colCoord);
                        // Rounded curved bottom tab silhouette with organic lip height
                        float tabArc = sin(colF * 3.14159265);
                        float tabBottom = 0.21 * pow(max(0.0, tabArc), 0.72);
                        float underAO = 1.0 - smoothstep(0.0, 0.22, rowF - tabBottom);
                        float sideGap = (1.0 - smoothstep(0.0, 0.095, colF)) + smoothstep(0.905, 1.0, colF);
                        float lipLight = smoothstep(0.05, 0.19, rowF - tabBottom * 0.6) * (1.0 - smoothstep(0.19, 0.34, rowF - tabBottom * 0.6));
                        // Brushwork hue & brightness variation per tile
                        float hVal = shHash(vec2(colIdx, rowIdx));
                        float hWarm = shHash(vec2(colIdx * 1.7 + 3.1, rowIdx * 0.8 + 1.9));
                        float brush = shNoise(vec2(eaveDist * 14.0, slopeDist * 5.0)) * 0.16 - 0.08;
                        vec3 shTint = diffuseColor.rgb * (0.76 + hVal * 0.40 + brush);
                        shTint = mix(shTint, shTint * vec3(1.14, 0.96, 0.84), smoothstep(0.55, 0.95, hWarm) * 0.48);
                        shTint = mix(shTint, shTint * vec3(0.84, 0.95, 1.12), smoothstep(0.05, 0.45, hWarm) * 0.42);
                        // Deep slate-indigo contact shadow under overlapping shingle rows & seams + crisp lip edge
                        float crevice = clamp(underAO * 0.88 + sideGap * 0.68, 0.0, 1.0);
                        shTint = mix(shTint, shTint * vec3(0.24, 0.26, 0.40), crevice);
                        shTint += diffuseColor.rgb * lipLight * 0.32;
                        // Weathering moss patches near lower eaves
                        float mossN = shNoise(vec2(eaveDist * 2.2, slopeDist * 1.8));
                        float mossM = smoothstep(3.9, 2.05, vShingleWPos.y) * smoothstep(0.46, 0.78, mossN);
                        shTint = mix(shTint, vec3(0.08, 0.21, 0.12), mossM * 0.48);
                        // Subtle sun-bleached highlight near roof ridge
                        shTint *= mix(0.88, 1.14, smoothstep(2.4, 5.2, vShingleWPos.y));
                        diffuseColor.rgb = mix(diffuseColor.rgb, shTint, slopeMask);
                      }`
                    );
                };
                applyEnvironmentStylized(m, {
                  rimColor: 0x9ec4f5,
                  rimStrength: 0.20,
                  rimPower: 2.5,
                  painterlyBands: 0.22,
                  shadowTint: 0x121c34,
                  shadowTintStrength: 0.28,
                  groundAoHeight: 0,
                  cacheKeyTag: 'glb-roof-v2',
                });
              } else {
                // Inject hand-painted stucco mottling, wood/stone grain & overhang AO onto flat palette facades
                m.customProgramCacheKey = () => `glb-facade-painterly-v1:${m.name}`;
                m.onBeforeCompile = (shader) => {
                  shader.vertexShader =
                    'varying vec3 vFacWPos;\n' +
                    shader.vertexShader.replace(
                      '#include <worldpos_vertex>',
                      '#include <worldpos_vertex>\nvFacWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
                    );
                  shader.fragmentShader =
                    `varying vec3 vFacWPos;
                    float faHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                    float faNoise(vec2 p) {
                      vec2 i = floor(p);
                      vec2 f = fract(p);
                      vec2 u = f * f * (3.0 - 2.0 * f);
                      return mix(
                        mix(faHash(i), faHash(i + vec2(1.0, 0.0)), u.x),
                        mix(faHash(i + vec2(0.0, 1.0)), faHash(i + vec2(1.0, 1.0)), u.x),
                        u.y
                      );
                    }
                    \n` +
                    shader.fragmentShader.replace(
                      '#include <map_fragment>',
                      `#include <map_fragment>
                      {
                        float hAx = abs(vRwWorldNormal.x) > abs(vRwWorldNormal.z) ? vFacWPos.z : vFacWPos.x;
                        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                        float broad = faNoise(vec2(hAx * 2.1, vFacWPos.y * 2.1));
                        float med = faNoise(vec2(hAx * 5.8 + 4.3, vFacWPos.y * 5.2 - 1.7));
                        float stroke = faNoise(vec2(hAx * 16.0, vFacWPos.y * 4.5));
                        // Stucco mottling on light plaster, vertical weathered grain on timber/stone
                        float patina = mix(stroke * 0.24 - 0.12, (broad * 0.65 + med * 0.35 - 0.5) * 0.28, smoothstep(0.26, 0.58, luma));
                        vec3 fc = diffuseColor.rgb * (1.0 + patina);
                        // Stonework subtle ashlar block variation on cool mid-dark surfaces
                        float isStone = smoothstep(0.10, 0.22, luma) * (1.0 - smoothstep(0.38, 0.55, luma));
                        float bRow = floor(vFacWPos.y * 3.4);
                        float bCol = floor(hAx * 2.2 + mod(bRow, 2.0) * 0.5);
                        float mortarH = 1.0 - smoothstep(0.0, 0.08, fract(vFacWPos.y * 3.4));
                        float mortarV = 1.0 - smoothstep(0.0, 0.06, fract(hAx * 2.2 + mod(bRow, 2.0) * 0.5));
                        vec3 stoneTint = fc * (0.86 + faHash(vec2(bCol, bRow)) * 0.28) * mix(1.0, 0.62, max(mortarH, mortarV) * 0.72);
                        fc = mix(fc, stoneTint, isStone * 0.55);
                        // Overhang shadow under eaves & sills + damp ground moss/grime near plinth
                        float eaveAO = mix(1.0, 0.58, smoothstep(0.02, -0.45, vRwWorldNormal.y));
                        float damp = smoothstep(1.05, 0.05, vFacWPos.y);
                        fc *= eaveAO * mix(1.0, 0.68, damp * (0.55 + broad * 0.45));
                        fc = mix(fc, vec3(0.09, 0.17, 0.11), damp * smoothstep(0.52, 0.84, med) * 0.42);
                        diffuseColor.rgb = fc;
                      }`
                    );
                };
                applyEnvironmentStylized(m, {
                  rimColor: 0x8fb4e8,
                  rimStrength: 0.17,
                  rimPower: 2.75,
                  painterlyBands: 0.36,
                  shadowTint: 0x131d36,
                  shadowTintStrength: 0.34,
                  groundAoHeight: 0.55,
                  groundAoStrength: 0.28,
                  cacheKeyTag: 'glb-facade-v1',
                });
              }
            }
            this.ownedMaterials.push(m);
            newCutMats.push(m);
            matBySrc.set(srcMat, m);
            return m;
          });
          mesh.material = Array.isArray(mesh.material) ? replaced : replaced[0]!;
        });

        // Swap procedural cutaway upper meshes cleanly for the sculpted GLB house!
        h.cutawayGroup.clear();
        h.cutawayGroup.add(wrapper);
        // Hide the procedural plinth corners inside houseGroup so GLB stone buttresses shine cleanly
        for (let i = h.houseGroup.children.length - 1; i >= 0; i--) {
          const ch = h.houseGroup.children[i]!;
          if (ch !== h.cutawayGroup) {
            ch.visible = false;
          }
        }
        h.cutawayMaterials.length = 0;
        h.cutawayMaterials.push(...newCutMats);
        h.windowMaterials.length = 0;
        h.windowMaterials.push(...newWinMats);
        h.isTransparent = false;
        h.fade = 1;
      })
    );
  }

  /**
   * Batches static child meshes sharing the same material inside a house group into
   * single merged BufferGeometries, slashing ~260-320 draw calls down to ~45 while
   * keeping cutaway fading & shadows 100% identical.
   */
  private mergeStaticChildrenByMaterial(root: THREE.Group, skipSubtree?: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map<
      string,
      { mat: THREE.Material; castShadow: boolean; receiveShadow: boolean; geos: THREE.BufferGeometry[] }
    >();
    const toRemove: THREE.Mesh[] = [];
    const relMat = new THREE.Matrix4();

    const visit = (obj: THREE.Object3D): void => {
      if (obj === skipSubtree) return;
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (Array.isArray(mesh.material) || !mesh.geometry) return;
        const pos = mesh.geometry.getAttribute('position');
        const norm = mesh.geometry.getAttribute('normal');
        const uv = mesh.geometry.getAttribute('uv');
        if (!pos || !norm) return;
        let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        if (!uv) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
        }
        // Drop extra attributes (e.g. color) so mergeGeometries never fails mismatch checks
        for (const attrName of Object.keys(g.attributes)) {
          if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
            g.deleteAttribute(attrName);
          }
        }
        relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
        g.applyMatrix4(relMat);
        const key = `${mesh.material.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
        let b = buckets.get(key);
        if (!b) {
          b = {
            mat: mesh.material,
            castShadow: mesh.castShadow,
            receiveShadow: mesh.receiveShadow,
            geos: [],
          };
          buckets.set(key, b);
        }
        b.geos.push(g);
        toRemove.push(mesh);
        return;
      }
      for (let i = 0; i < obj.children.length; i++) {
        visit(obj.children[i]!);
      }
    };
    for (let i = 0; i < root.children.length; i++) {
      visit(root.children[i]!);
    }

    const added: THREE.Mesh[] = [];
    for (const b of buckets.values()) {
      if (b.geos.length < 2) {
        for (const g of b.geos) g.dispose();
        continue;
      }
      const merged = mergeGeometries(b.geos, false);
      for (const g of b.geos) g.dispose();
      if (!merged) continue;
      const m = new THREE.Mesh(merged, b.mat);
      m.castShadow = b.castShadow;
      m.receiveShadow = b.receiveShadow;
      added.push(m);
    }
    if (added.length === 0) return;

    // Only remove meshes belonging to merged buckets (size >= 2)
    const mergedKeys = new Set<string>();
    for (const [k, b] of buckets.entries()) {
      if (b.geos.length >= 2) mergedKeys.add(k);
    }
    for (const mesh of toRemove) {
      const k = `${(mesh.material as THREE.Material).uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
      if (!mergedKeys.has(k)) continue;
      mesh.parent?.remove(mesh);
    }
    // Prune now-empty intermediate child groups (skip skipSubtree!)
    for (let i = root.children.length - 1; i >= 0; i--) {
      const c = root.children[i]!;
      if (c === skipSubtree) continue;
      if (!(c as THREE.Mesh).isMesh && c.children.length === 0) {
        root.remove(c);
      }
    }
    for (const m of added) root.add(m);
  }

  private addHalfTimbering(
    parent: THREE.Group,
    w: number,
    d: number,
    wallH: number,
    baseY: number,
    mat: THREE.MeshStandardMaterial
  ): void {
    const beamT = 0.105;
    const h = wallH - baseY;
    const yMid = baseY + h * 0.5;
    const postGeo = new THREE.BoxGeometry(beamT, h + 0.04, beamT);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, mat);
        post.position.set(sx * (w * 0.5 + 0.01), yMid, sz * (d * 0.5 + 0.01));
        post.castShadow = true;
        parent.add(post);
      }
    }

    const hBeamX = new THREE.BoxGeometry(w + 0.12, beamT, beamT);
    const hBeamZ = new THREE.BoxGeometry(beamT, beamT, d + 0.12);
    for (const yPos of [baseY + 0.05, wallH - 0.04]) {
      for (const sz of [-1, 1]) {
        const b = new THREE.Mesh(hBeamX, mat);
        b.position.set(0, yPos, sz * (d * 0.5 + 0.01));
        parent.add(b);
      }
      for (const sx of [-1, 1]) {
        const b = new THREE.Mesh(hBeamZ, mat);
        b.position.set(sx * (w * 0.5 + 0.01), yPos, 0);
        parent.add(b);
      }
    }

    const studCount = w >= 4.5 ? 2 : 1;
    for (let i = 1; i <= studCount; i++) {
      const lx = -w * 0.5 + (i / (studCount + 1)) * w;
      for (const sz of [-1, 1]) {
        const stud = new THREE.Mesh(new THREE.BoxGeometry(0.085, h, 0.08), mat);
        stud.position.set(lx, yMid, sz * (d * 0.5 + 0.015));
        parent.add(stud);
      }
    }
    const braceGeo = new THREE.BoxGeometry(0.075, h * 0.54, 0.07);
    for (const sx of [-1, 1]) {
      const brace = new THREE.Mesh(braceGeo, mat);
      brace.position.set(sx * (w * 0.5 - 0.28), wallH - h * 0.27, d * 0.5 + 0.02);
      brace.rotation.z = sx * 0.65;
      parent.add(brace);
    }
  }

  private addArchedDoor(
    parent: THREE.Group,
    lx: number,
    lzFront: number,
    dw: number,
    dh: number,
    isDouble: boolean,
    woodMat: THREE.MeshStandardMaterial,
    woodDarkMat: THREE.MeshStandardMaterial,
    stoneMat: THREE.MeshStandardMaterial,
    ironMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial
  ): void {
    const g = new THREE.Group();
    g.position.set(lx, 0, lzFront);

    // Arched door slab shape
    const r = dw * 0.5;
    const rectH = dh - r;
    const dShape = new THREE.Shape();
    dShape.moveTo(-r, 0.14);
    dShape.lineTo(r, 0.14);
    dShape.lineTo(r, rectH);
    dShape.absarc(0, rectH, r, 0, Math.PI, false);
    dShape.closePath();

    const slab = new THREE.Mesh(
      new THREE.ExtrudeGeometry(dShape, { depth: 0.07, bevelEnabled: false }),
      woodMat
    );
    slab.position.z = -0.02;
    g.add(slab);

    // Stone arch voussoir surround
    const archTrim = new THREE.Mesh(
      new THREE.TorusGeometry(r + 0.055, 0.085, 6, 12, Math.PI),
      stoneMat
    );
    archTrim.position.set(0, rectH, 0.045);
    g.add(archTrim);
    const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.15), stoneMat);
    keystone.position.set(0, rectH + r + 0.06, 0.06);
    g.add(keystone);

    for (const sx of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.12, rectH - 0.1, 0.14), woodDarkMat);
      jamb.position.set(sx * (r + 0.05), 0.14 + (rectH - 0.1) * 0.5, 0.045);
      g.add(jamb);
    }

    if (isDouble) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.032, dh - 0.16, 0.09), woodDarkMat);
      seam.position.set(0, dh * 0.5 + 0.04, 0.02);
      g.add(seam);
    }

    // Iron strap hinges + round brass ring knocker
    for (const hy of [0.42, 1.02]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(dw * 0.34, 0.05, 0.02), ironMat);
      strap.position.set(-dw * 0.3, hy, 0.06);
      g.add(strap);
    }
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.015, 6, 12), brassMat);
    handle.position.set(isDouble ? 0.12 : dw * 0.3, 0.78, 0.065);
    g.add(handle);

    parent.add(g);
  }

  private addWindow(
    parent: THREE.Group,
    lx: number,
    ly: number,
    lz: number,
    ww: number,
    wh: number,
    rotY: number,
    winMat: THREE.MeshStandardMaterial,
    frameMat: THREE.MeshStandardMaterial,
    boxWoodMat: THREE.MeshStandardMaterial,
    shutterMat: THREE.MeshStandardMaterial,
    flowerBox: boolean,
    addCutSimple: (hex: number, rough?: number) => THREE.MeshStandardMaterial
  ): void {
    const g = new THREE.Group();
    g.position.set(lx, ly, lz);
    g.rotation.y = rotY;

    const pane = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), winMat);
    pane.position.z = 0.03;
    g.add(pane);

    const frameT = 0.065;
    const sill = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.2, 0.085, 0.19), frameMat);
    sill.position.set(0, -wh * 0.5 - 0.03, 0.065);
    g.add(sill);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.22, 0.085, 0.17), frameMat);
    hood.position.set(0, wh * 0.5 + 0.035, 0.06);
    g.add(hood);
    for (const sx of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(frameT, wh + 0.06, 0.1), frameMat);
      jamb.position.set(sx * (ww * 0.5 + 0.025), 0, 0.04);
      g.add(jamb);

      // Angled open medieval wooden shutters flanking every window!
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(ww * 0.42, wh - 0.02, 0.035), shutterMat);
      shutter.position.set(sx * (ww * 0.5 + 0.18), 0, 0.075);
      shutter.rotation.y = sx * -0.45;
      g.add(shutter);
    }

    if (flowerBox) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.14, 0.13, 0.19), boxWoodMat);
      box.position.set(0, -wh * 0.5 - 0.11, 0.11);
      g.add(box);
      const leafMat = addCutSimple(0x3b6e34, 0.9);
      const bloomColors = [0xd65458, 0xf2c652, 0xe87fa4];
      for (let i = 0; i < 4; i++) {
        const fx = -ww * 0.36 + (i / 3) * ww * 0.72;
        const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.068, 0), leafMat);
        tuft.position.set(fx, -wh * 0.5 - 0.02, 0.13);
        g.add(tuft);
        const petal = new THREE.Mesh(
          new THREE.SphereGeometry(0.034, 7, 6),
          addCutSimple(bloomColors[i % bloomColors.length]!, 0.7)
        );
        petal.position.set(fx, -wh * 0.5 + 0.04, 0.14);
        g.add(petal);
      }
    }

    parent.add(g);
  }

  /**
   * Sculpted outdoor blacksmith forge hearth, glowing coal bed, hooded flue,
   * cast-iron horn anvil on oak stump & stave water quench barrel — 100% clear of smithy wall (x=21)!
   */
  private buildOutdoorForge(): void {
    const forgeRoot = new THREE.Group();
    forgeRoot.name = 'outdoor_forge_station';
    this.group.add(forgeRoot);

    // 1. Stone forge hearth at (19.18, 76.08)
    const hearth = new THREE.Group();
    hearth.position.set(19.18, 0, 76.08);
    forgeRoot.add(hearth);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.56, 0.62, 8),
      this.stoneMat
    );
    base.position.y = 0.31;
    base.castShadow = true;
    base.receiveShadow = true;
    hearth.add(base);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.08, 7, 10),
      this.quoinStoneMat
    );
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 0.62;
    hearth.add(rim);

    // Glowing molten coal bed (HDR bloom!)
    const coalMat = new THREE.MeshStandardMaterial({
      color: 0xe84c14,
      emissive: 0xff480a,
      emissiveIntensity: 1.48,
      roughness: 0.45,
      metalness: 0.1,
    });
    this.ownedMaterials.push(coalMat);
    this.forgeCoalMat = coalMat;

    const coalBed = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), coalMat);
    coalBed.scale.set(1, 0.38, 1);
    coalBed.position.y = 0.62;
    hearth.add(coalBed);

    // Curved arched iron smoke hood & tapered flue behind coals
    for (const sz of [-0.34, 0.34]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.72, 6), this.ironMat);
      post.position.set(-0.24, 0.96, sz);
      hearth.add(post);
    }
    const hood = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.52, 0.56, 8),
      this.ironMat
    );
    hood.position.set(-0.18, 1.48, 0);
    hood.castShadow = true;
    hearth.add(hood);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.58, 8), this.ironMat);
    pipe.position.set(-0.18, 1.98, 0);
    hearth.add(pipe);

    // 2. Iron horn anvil on iron-banded oak stump at (19.92, 76.22)
    const anvilGrp = new THREE.Group();
    anvilGrp.position.set(ANVIL_WORLD_X, 0, ANVIL_WORLD_Z);
    forgeRoot.add(anvilGrp);

    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.44, 10), this.woodDarkMat);
    stump.position.y = 0.22;
    stump.castShadow = true;
    stump.receiveShadow = true;
    anvilGrp.add(stump);
    const stumpBand = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.018, 6, 12), this.ironMat);
    stumpBand.rotation.x = Math.PI * 0.5;
    stumpBand.position.y = 0.36;
    anvilGrp.add(stumpBand);

    const aBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.1, 6), this.ironMat);
    aBase.position.y = 0.48;
    anvilGrp.add(aBase);
    const aWaist = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.12, 8), this.ironMat);
    aWaist.position.y = 0.56;
    anvilGrp.add(aWaist);
    const aFace = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.38, 8), this.ironMat);
    aFace.rotation.x = Math.PI * 0.5;
    aFace.scale.set(0.95, 1, 0.56);
    aFace.position.set(0, 0.64, 0);
    aFace.castShadow = true;
    anvilGrp.add(aFace);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.24, 8), this.ironMat);
    horn.rotation.x = -Math.PI * 0.5;
    horn.position.set(0, 0.64, -0.26);
    anvilGrp.add(horn);

    // Glowing hot iron billet resting on anvil face
    const billet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.038, 0.26, 6),
      coalMat
    );
    billet.rotation.z = Math.PI * 0.5;
    billet.scale.set(0.55, 1, 1);
    billet.position.set(0, ANVIL_WORLD_Y + 0.02, 0);
    anvilGrp.add(billet);

    // 3. Stave-built water quench barrel at (19.65, 75.56)
    const barrel = this.buildTurnedBarrel(0.24, 0.58);
    barrel.position.set(19.65, 0, 75.56);
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 12),
      this.envSimpleMat({ color: 0x355c7a, roughness: 0.12, metalness: 0.45 })
    );
    water.rotation.x = -Math.PI * 0.5;
    water.position.y = 0.54;
    barrel.add(water);
    forgeRoot.add(barrel);
  }

  /** Helper: curved lathe-turned medieval wooden barrel with iron hoops. */
  private buildTurnedBarrel(radius = 0.24, height = 0.6): THREE.Group {
    const g = new THREE.Group();
    const prof = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(radius * 0.84, 0),
      new THREE.Vector2(radius, height * 0.32),
      new THREE.Vector2(radius * 1.04, height * 0.5),
      new THREE.Vector2(radius, height * 0.68),
      new THREE.Vector2(radius * 0.86, height),
      new THREE.Vector2(0, height * 0.96),
    ];
    const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 12), this.woodMat);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    for (const fy of [0.18, 0.82]) {
      const hoop = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.94, 0.016, 6, 14),
        this.ironMat
      );
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.y = height * fy;
      g.add(hoop);
    }
    return g;
  }

  /** Helper: curved terracotta amphora jug. */
  private buildAmphora(scale = 1): THREE.Group {
    const prof = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.06, 0),
      new THREE.Vector2(0.14, 0.14),
      new THREE.Vector2(0.15, 0.24),
      new THREE.Vector2(0.06, 0.34),
      new THREE.Vector2(0.055, 0.42),
      new THREE.Vector2(0.085, 0.46),
    ];
    const g = new THREE.Group();
    g.scale.setScalar(scale);
    const jar = new THREE.Mesh(new THREE.LatheGeometry(prof, 12), this.terracottaMat);
    jar.castShadow = true;
    g.add(jar);
    for (const sx of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 5, 10, Math.PI), this.terracottaMat);
      handle.position.set(sx * 0.08, 0.33, 0);
      handle.rotation.z = sx * -Math.PI * 0.5;
      g.add(handle);
    }
    return g;
  }

  private buildKitchenGarden(): void {
    const x1 = 4.15;
    const z1 = 70.15;
    const gw = 2.15;
    const gd = 1.4;
    const cx = x1 + gw * 0.5;
    const cz = z1 + gd * 0.5;

    const garden = new THREE.Group();
    garden.name = 'town_kitchen_garden';
    garden.position.set(cx, 0, cz);
    this.group.add(garden);

    const soilMat = this.envPbrMat('dirt', 1.5, 1.0, { color: 0x4b3523, roughness: 0.98 });
    const ridgeMat = this.envPbrMat('dirt', 1.5, 0.6, { color: 0x5c422c, roughness: 0.98 });
    const outerLeafMat = this.envSimpleMat({ color: 0x325a2b, roughness: 0.9 });
    const innerLeafMat = this.envSimpleMat({ color: 0x5d9442, roughness: 0.88 });
    const carrotMat = this.envSimpleMat({ color: 0xcf7228, roughness: 0.82 });

    const bed = new THREE.Mesh(new THREE.BoxGeometry(gw, 0.09, gd), soilMat);
    bed.position.y = 0.045;
    bed.receiveShadow = true;
    garden.add(bed);

    // Split-log raised-bed edging
    const logX = new THREE.CylinderGeometry(0.075, 0.08, gw + 0.12, 8);
    logX.rotateZ(Math.PI * 0.5);
    for (const sz of [-1, 1]) {
      const log = new THREE.Mesh(logX, this.woodDarkMat);
      log.position.set(0, 0.08, sz * (gd * 0.5));
      log.castShadow = true;
      garden.add(log);
    }
    const logZ = new THREE.CylinderGeometry(0.075, 0.08, gd + 0.12, 8);
    logZ.rotateX(Math.PI * 0.5);
    for (const sx of [-1, 1]) {
      const log = new THREE.Mesh(logZ, this.woodDarkMat);
      log.position.set(sx * (gw * 0.5), 0.08, 0);
      log.castShadow = true;
      garden.add(log);
    }

    for (let r = 0; r < 3; r++) {
      const rz = -gd * 0.32 + r * (gd * 0.32);
      const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, gw - 0.2, 8), ridgeMat);
      ridge.rotation.z = Math.PI * 0.5;
      ridge.scale.set(1, 1, 0.45);
      ridge.position.set(0, 0.11, rz);
      ridge.receiveShadow = true;
      garden.add(ridge);

      for (let c = 0; c < 4; c++) {
        const px = -gw * 0.36 + (c / 3) * gw * 0.72;
        const plant = new THREE.Group();
        plant.position.set(px, 0.15, rz);

        if (r === 1) {
          const root = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.025, 0.08, 8), carrotMat);
          root.position.y = 0.025;
          plant.add(root);
          for (let f = 0; f < 4; f++) {
            const frond = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.24, 6), innerLeafMat);
            frond.position.set(Math.sin(f * 1.57) * 0.03, 0.14, Math.cos(f * 1.57) * 0.03);
            frond.rotation.z = Math.sin(f * 1.57) * 0.32;
            plant.add(frond);
          }
        } else {
          const base = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 1), outerLeafMat);
          base.scale.set(1.15, 0.66, 1.1);
          base.position.y = 0.06;
          base.castShadow = true;
          plant.add(base);
          const heart = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), innerLeafMat);
          heart.scale.set(1.0, 0.82, 1.0);
          heart.position.y = 0.09;
          plant.add(heart);
        }

        garden.add(plant);
        this.gardenPlants.push({ obj: plant, phase: r * 1.3 + c * 0.85 });
      }
    }
  }

  private buildMarketStalls(): void {
    const defs: Array<{
      wx: number;
      wz: number;
      c1: string;
      c2: string;
      clothKey: PBRTextureKey;
      goods: 'produce' | 'herbs' | 'cloth';
    }> = [
      { wx: 11.0, wz: 60.85, c1: '#8e2d34', c2: '#e8dcc2', clothKey: 'cloth_red', goods: 'produce' },
      { wx: 16.8, wz: 62.35, c1: '#2e6244', c2: '#e6dcc4', clothKey: 'cloth_green', goods: 'herbs' },
      { wx: 23.8, wz: 71.55, c1: '#2f4568', c2: '#e3c47a', clothKey: 'cloth_blue', goods: 'cloth' },
    ];

    const basketProf = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.14, 0),
      new THREE.Vector2(0.2, 0.13),
      new THREE.Vector2(0.22, 0.15),
    ];
    const basketGeo = new THREE.LatheGeometry(basketProf, 12);

    const flaskProf = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.068, 0.01),
      new THREE.Vector2(0.08, 0.065),
      new THREE.Vector2(0.032, 0.135),
      new THREE.Vector2(0.036, 0.18),
      new THREE.Vector2(0.044, 0.195),
    ];
    const flaskGeo = new THREE.LatheGeometry(flaskProf, 12);

    defs.forEach((d, idx) => {
      const g = new THREE.Group();
      g.name = `market_stall_${d.goods}`;
      g.position.set(d.wx, 0, d.wz);
      this.group.add(g);

      const stallW = 1.66;
      const stallD = 0.64;

      // Turned wooden corner posts with decorative ring collars
      for (const sx of [-1, 1]) {
        const backPost = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 2.08, 8), this.woodDarkMat);
        backPost.position.set(sx * (stallW * 0.46), 1.04, -stallD * 0.44);
        g.add(backPost);

        const frontPost = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.054, 1.72, 8), this.woodDarkMat);
        frontPost.position.set(sx * (stallW * 0.46), 0.86, stallD * 0.44);
        g.add(frontPost);

        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 6, 10), this.brassMat);
        collar.rotation.x = Math.PI * 0.5;
        collar.position.set(sx * (stallW * 0.46), 1.48, stallD * 0.44);
        g.add(collar);
      }

      // Draped cloth-skirted counter + thick plank table top
      const counterBase = new THREE.Mesh(new THREE.BoxGeometry(stallW - 0.12, 0.72, stallD - 0.08), this.woodDarkMat);
      counterBase.position.y = 0.36;
      counterBase.receiveShadow = true;
      g.add(counterBase);

      const runnerMat = this.envPbrMat(d.clothKey, 1.5, 1, { roughness: 0.92 });
      const runner = new THREE.Mesh(new THREE.BoxGeometry(stallW * 0.68, 0.36, stallD + 0.06), runnerMat);
      runner.position.y = 0.59;
      g.add(runner);

      const counterTop = new THREE.Mesh(new THREE.BoxGeometry(stallW + 0.08, 0.085, stallD + 0.1), this.woodMat);
      counterTop.position.y = 0.76;
      counterTop.castShadow = true;
      counterTop.receiveShadow = true;
      g.add(counterTop);

      // Sloped striped awning canopy
      const awningTex = this.makeStripeAwningTexture(d.c1, d.c2);
      const awningMat = this.envSimpleMat({ map: awningTex, roughness: 0.9, side: THREE.DoubleSide });
      const canopy = new THREE.Mesh(
        createSaggingWagonCanopyGeo(stallW + 0.28, 0.6, 0.2, 3),
        awningMat
      );
      canopy.position.set(0, 1.84, 0.02);
      canopy.rotation.x = 0.32;
      canopy.castShadow = true;
      g.add(canopy);

      // Rounded scalloped billowing fabric valence!
      const valence = new THREE.Group();
      valence.position.set(0, 1.72, 0.6);
      const stripes = 6;
      const sw = (stallW + 0.24) / stripes;
      for (let i = 0; i < stripes; i++) {
        const sColor = i % 2 === 0 ? d.c1 : d.c2;
        const sm = this.envSimpleMat({ color: sColor, roughness: 0.92, side: THREE.DoubleSide });
        const flap = new THREE.Mesh(new THREE.CircleGeometry(sw * 0.52, 8, Math.PI, Math.PI), sm);
        flap.scale.set(1, 1.35, 1);
        flap.position.set(-(stallW + 0.24) * 0.5 + (i + 0.5) * sw, -0.02, 0);
        valence.add(flap);
      }
      g.add(valence);

      // Side curved barrel & amphora accent!
      const sideBarrel = this.buildTurnedBarrel(0.2, 0.52);
      sideBarrel.position.set(-stallW * 0.58, 0, 0.14);
      g.add(sideBarrel);
      const jar = this.buildAmphora(0.88);
      jar.position.set(stallW * 0.56, 0, -0.1);
      g.add(jar);

      // Artisanal merchandise display
      if (d.goods === 'produce') {
        const basketMat = this.envPbrMat('hay', 1.2, 1.2, { color: 0xb69156, roughness: 0.95, side: THREE.DoubleSide });
        const fruitColors = [0xc94238, 0xd9a43c, 0x5e963c, 0xc87a38];
        for (let b = 0; b < 3; b++) {
          const bx = -0.48 + b * 0.48;
          const basket = new THREE.Mesh(basketGeo, basketMat);
          basket.position.set(bx, 0.8, 0.02);
          basket.castShadow = true;
          g.add(basket);
          for (let f = 0; f < 5; f++) {
            const ang = (f / 5) * Math.PI * 2 + b * 0.5;
            const col = fruitColors[(b + f) % fruitColors.length]!;
            const fruit = new THREE.Mesh(
              new THREE.SphereGeometry(0.068, 9, 8),
              this.envSimpleMat({ color: col, roughness: 0.55 })
            );
            fruit.position.set(
              bx + (f === 4 ? 0 : Math.cos(ang) * 0.085),
              0.92 + (f === 4 ? 0.06 : 0),
              0.02 + (f === 4 ? 0 : Math.sin(ang) * 0.085)
            );
            g.add(fruit);
          }
        }
      } else if (d.goods === 'herbs') {
        const potionColors = [0x4fd47a, 0x6eb8e8, 0xd9689a, 0x62d478, 0xe8b848];
        for (let p = 0; p < 5; p++) {
          const px = -0.5 + p * 0.25;
          const col = potionColors[p]!;
          const flaskMat = this.rawSimpleMat({
            color: col,
            emissive: col,
            emissiveIntensity: 1.25,
            roughness: 0.18,
            metalness: 0.12,
          });
          const flask = new THREE.Mesh(flaskGeo, flaskMat);
          flask.position.set(px, 0.8, 0.08);
          g.add(flask);
          const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.055, 7), this.woodMat);
          cork.position.set(px, 1.0, 0.08);
          g.add(cork);
        }
        // Tied curved herb bundles behind flasks
        const herbMat = this.envSimpleMat({ color: 0x3b6c3a, roughness: 0.9 });
        for (const hx of [-0.38, 0.38]) {
          const bundle = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 8), herbMat);
          bundle.rotation.z = Math.PI * 0.48;
          bundle.position.set(hx, 0.86, -0.15);
          g.add(bundle);
        }
      } else {
        const clothMats = [
          this.envPbrMat('cloth_red', 1, 1, { roughness: 0.9 }),
          this.envPbrMat('cloth_blue', 1, 1, { roughness: 0.9 }),
          this.envPbrMat(d.clothKey, 1, 1, { color: 0xdcb24d, roughness: 0.88 }),
        ];
        for (let i = 0; i < 3; i++) {
          const bx = -0.46 + i * 0.46;
          const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.4, 14), clothMats[i]!);
          bolt.rotation.x = Math.PI * 0.5;
          bolt.position.set(bx, 0.9, 0.0);
          bolt.castShadow = true;
          g.add(bolt);
          for (const sz of [-0.21, 0.21]) {
            const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), this.brassMat);
            cap.position.set(bx, 0.9, sz);
            g.add(cap);
          }
        }
      }

      // Rounded hanging lantern on curved iron hook
      const hookCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(stallW * 0.46, 1.56, stallD * 0.44),
        new THREE.Vector3(stallW * 0.46, 1.62, stallD * 0.44 + 0.14),
        new THREE.Vector3(stallW * 0.46, 1.55, stallD * 0.44 + 0.22),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 8, 0.016, 6, false), this.ironMat));

      const lanternMat = this.rawSimpleMat({
        color: 0xffd27a,
        emissive: 0xffa63a,
        emissiveIntensity: 1.85,
        roughness: 0.2,
      });
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), lanternMat);
      globe.scale.set(0.85, 1.15, 0.85);
      globe.position.set(stallW * 0.46, 1.44, stallD * 0.44 + 0.22);
      g.add(globe);
      const lampCap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.09, 8), this.ironMat);
      lampCap.position.set(stallW * 0.46, 1.55, stallD * 0.44 + 0.22);
      g.add(lampCap);

      this.stalls.push({ valence, lanternMat, phase: idx * 1.9 });
    });
  }

  private buildTavernSign(): void {
    const root = new THREE.Group();
    root.name = 'tavern_sign';
    root.position.set(22.0, 2.48, 67.5);
    this.group.add(root);

    const wallPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10), this.ironMat);
    wallPlate.rotation.z = Math.PI * 0.5;
    wallPlate.position.set(-0.02, 0.14, 0);
    root.add(wallPlate);

    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.14, 0),
      new THREE.Vector3(-0.56, 0.14, 0),
      new THREE.Vector3(-0.92, 0.18, 0),
      new THREE.Vector3(-0.98, 0.28, 0),
    ]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 12, 0.026, 7, false), this.ironMat));

    const scrollCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.02, -0.22, 0),
      new THREE.Vector3(-0.22, -0.1, 0),
      new THREE.Vector3(-0.34, 0.08, 0),
      new THREE.Vector3(-0.52, 0.13, 0),
    ]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(scrollCurve, 10, 0.018, 6, false), this.ironMat));

    const pivot = new THREE.Group();
    pivot.position.set(-0.56, 0.12, 0);
    root.add(pivot);

    for (const cx of [-0.22, 0.22]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.18, 6), this.ironMat);
      chain.position.set(cx, -0.09, 0);
      pivot.add(chain);
    }

    const signMat = this.envSimpleMat({ map: this.signTex, roughness: 0.7 });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.54, 0.05), [
      this.woodDarkMat,
      this.woodDarkMat,
      this.woodDarkMat,
      this.woodDarkMat,
      signMat,
      signMat,
    ]);
    board.position.set(0, -0.44, 0);
    board.castShadow = true;
    pivot.add(board);

    const topCrest = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 12, Math.PI), this.brassMat);
    topCrest.position.set(0, -0.17, 0);
    pivot.add(topCrest);

    this.tavernSignPivot = pivot;
  }

  private buildMerchantWagon(): void {
    const g = new THREE.Group();
    g.name = 'merchant_wagon';
    g.position.set(16.6, 0, 75.4);
    this.group.add(g);

    const bedW = 1.98;
    const bedD = 1.08;
    const wheelR = 0.37;

    // 4 sculpted 10-spoke iron-rimmed wooden wheels!
    for (const sx of [-0.64, 0.64]) {
      for (const sz of [-0.59, 0.59]) {
        const wheel = new THREE.Group();
        wheel.position.set(sx, wheelR, sz);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelR - 0.03, 0.036, 8, 20), this.woodDarkMat);
        rim.castShadow = true;
        wheel.add(rim);
        const tire = new THREE.Mesh(new THREE.TorusGeometry(wheelR, 0.017, 8, 20), this.ironMat);
        wheel.add(tire);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 0.16, 10), this.woodMat);
        hub.rotation.x = Math.PI * 0.5;
        wheel.add(hub);
        const hubCap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), this.ironMat);
        hubCap.position.z = sz > 0 ? 0.08 : -0.08;
        wheel.add(hubCap);
        for (let i = 0; i < 5; i++) {
          const spoke = new THREE.Mesh(
            new THREE.CylinderGeometry(0.016, 0.016, wheelR * 1.86, 6),
            this.woodMat
          );
          spoke.rotation.z = (i * Math.PI) / 5;
          wheel.add(spoke);
        }
        g.add(wheel);
      }
    }

    // Axles & curved bent-wood hitch shafts pointing west
    for (const ax of [-0.64, 0.64]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, bedD + 0.24, 8), this.woodDarkMat);
      axle.rotation.x = Math.PI * 0.5;
      axle.position.set(ax, wheelR, 0);
      g.add(axle);
    }
    for (const sz of [-0.34, 0.34]) {
      const shaftCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-bedW * 0.45, wheelR + 0.06, sz),
        new THREE.Vector3(-bedW * 0.5 - 0.38, wheelR + 0.12, sz * 0.88),
        new THREE.Vector3(-bedW * 0.5 - 0.85, wheelR - 0.04, sz * 0.72),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(shaftCurve, 10, 0.032, 6, false), this.woodDarkMat));
    }

    // Plank bed & rounded-rail slatted sideboards
    const bed = new THREE.Mesh(new THREE.BoxGeometry(bedW, 0.12, bedD), this.woodMat);
    bed.position.y = wheelR + 0.09;
    bed.castShadow = true;
    bed.receiveShadow = true;
    g.add(bed);

    for (const sz of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(bedW, 0.36, 0.065), this.woodDarkMat);
      side.position.set(0, wheelR + 0.32, sz * (bedD * 0.48));
      g.add(side);
      const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, bedW + 0.08, 8), this.woodMat);
      topRail.rotation.z = Math.PI * 0.5;
      topRail.position.set(0, wheelR + 0.52, sz * (bedD * 0.48));
      g.add(topRail);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.4, bedD), this.woodDarkMat);
    back.position.set(bedW * 0.48, wheelR + 0.34, 0);
    g.add(back);

    // Cargo barrel nestled inside front of wagon
    const cargo = this.buildTurnedBarrel(0.2, 0.46);
    cargo.position.set(-0.56, wheelR + 0.15, -0.14);
    g.add(cargo);

    // Scalloped sagging arched canvas canopy over bent-wood hoop ribs!
    const canvasMat = this.envSimpleMat({
      color: 0xd4c6a8,
      roughness: 0.94,
      side: THREE.DoubleSide,
    });
    const canopy = new THREE.Mesh(
      createSaggingWagonCanopyGeo(bedW - 0.04, bedD * 0.54, 0.76, 4),
      canvasMat
    );
    canopy.position.set(0.04, wheelR + 0.52, 0);
    canopy.castShadow = true;
    g.add(canopy);

    for (const rx of [-0.78, -0.24, 0.3, 0.84]) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(bedD * 0.5, 0.025, 7, 14, Math.PI),
        this.woodDarkMat
      );
      rib.rotation.y = Math.PI * 0.5;
      rib.scale.set(1, 1.34, 1);
      rib.position.set(rx, wheelR + 0.52, 0);
      g.add(rib);
    }

    // Swinging hanging brass lantern at front-south corner of wagon!
    const hook = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.88, wheelR + 0.62, bedD * 0.48),
      new THREE.Vector3(-1.02, wheelR + 0.76, bedD * 0.58),
      new THREE.Vector3(-1.12, wheelR + 0.68, bedD * 0.6),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(hook, 8, 0.015, 6, false), this.ironMat));

    const lPivot = new THREE.Group();
    lPivot.position.set(-1.12, wheelR + 0.68, bedD * 0.6);
    const lGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 10, 8),
      this.rawSimpleMat({ color: 0xffd27a, emissive: 0xffa63a, emissiveIntensity: 1.75, roughness: 0.2 })
    );
    lGlow.scale.set(0.85, 1.2, 0.85);
    lGlow.position.y = -0.11;
    lPivot.add(lGlow);
    const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.08, 8), this.brassMat);
    lCap.position.y = -0.02;
    lPivot.add(lCap);
    g.add(lPivot);
    this.wagonLanternPivot = lPivot;
  }

  private buildLaundryLine(): void {
    const x1 = 7.2;
    const x2 = 9.05;
    const z = 71.15;
    const postH = 1.72;

    for (const px of [x1, x2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.066, postH, 8), this.woodDarkMat);
      post.position.set(px, postH * 0.5, z);
      post.castShadow = true;
      this.group.add(post);
      const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 6), this.woodMat);
      crossbar.rotation.x = Math.PI * 0.5;
      crossbar.position.set(px, postH - 0.14, z);
      this.group.add(crossbar);
    }

    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x1, postH - 0.12, z),
      new THREE.Vector3((x1 + x2) * 0.5, postH - 0.34, z),
      new THREE.Vector3(x2, postH - 0.12, z)
    );
    const ropeGeo = new THREE.TubeGeometry(curve, 14, 0.015, 6, false);
    const ropeMat = this.envSimpleMat({ color: 0xc4b496, roughness: 0.96 });
    this.group.add(new THREE.Mesh(ropeGeo, ropeMat));

    const linens = [
      { t: 0.24, w: 0.36, h: 0.56, col: 0xd6ccb8 },
      { t: 0.52, w: 0.34, h: 0.62, col: 0x688296 },
      { t: 0.78, w: 0.32, h: 0.48, col: 0x9e544c },
    ];
    linens.forEach((l, i) => {
      const pt = curve.getPoint(l.t);
      const pivot = new THREE.Group();
      pivot.position.copy(pt);
      const clothGeo = new THREE.PlaneGeometry(l.w, l.h, 4, 6);
      const pos = clothGeo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const py = pos.getY(k);
        const px = pos.getX(k);
        const drop = (l.h * 0.5 - py) / l.h;
        pos.setZ(k, Math.sin(px * 9) * 0.03 * drop + drop * drop * 0.045);
      }
      clothGeo.computeVertexNormals();
      const cloth = new THREE.Mesh(
        clothGeo,
        this.envSimpleMat({ color: l.col, roughness: 0.95, side: THREE.DoubleSide })
      );
      cloth.position.y = -l.h * 0.5;
      cloth.castShadow = true;
      pivot.add(cloth);
      this.group.add(pivot);
      this.laundryCloths.push({ pivot, phase: i * 1.15 });
    });
  }

  private buildWeaponRack(): void {
    const g = new THREE.Group();
    g.name = 'weapon_rack';
    g.position.set(6.25, 0, 62.65);
    this.group.add(g);

    for (const sz of [-0.36, 0.36]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 0.96, 8), this.woodDarkMat);
      post.position.set(0, 0.48, sz);
      post.castShadow = true;
      g.add(post);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.048, 0.3, 6), this.woodDarkMat);
      foot.rotation.z = Math.PI * 0.5;
      foot.position.set(0, 0.035, sz);
      g.add(foot);
    }
    const lowRail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.86, 8), this.woodMat);
    lowRail.rotation.x = Math.PI * 0.5;
    lowRail.position.set(0, 0.14, 0);
    g.add(lowRail);
    const highRail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.86, 8), this.woodMat);
    highRail.rotation.x = Math.PI * 0.5;
    highRail.position.set(0, 0.72, 0);
    g.add(highRail);

    for (const sz of [-0.22, 0.04]) {
      const sword = new THREE.Group();
      sword.position.set(0.07, 0.16, sz);
      sword.rotation.z = 0.16;
      const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.034, 0.86, 4), this.woodMat);
      blade.scale.set(0.45, 1, 1);
      blade.position.y = 0.43;
      blade.castShadow = true;
      sword.add(blade);
      const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 6), this.woodDarkMat);
      guard.rotation.x = Math.PI * 0.5;
      guard.position.y = 0.76;
      sword.add(guard);
      const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 7), this.leatherMat);
      hilt.position.y = 0.88;
      sword.add(hilt);
      g.add(sword);
    }

    const spear = new THREE.Group();
    spear.position.set(0.06, 0.16, 0.24);
    spear.rotation.z = 0.14;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 1.32, 7), this.woodMat);
    shaft.position.y = 0.66;
    shaft.castShadow = true;
    spear.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.22, 6), this.ironMat);
    tip.position.y = 1.4;
    spear.add(tip);
    g.add(spear);
  }

  private buildBenches(): void {
    const defs: Array<{ x: number; z: number; rotY: number }> = [
      { x: 12.8, z: 64.55, rotY: -Math.PI * 0.5 },
      { x: 12.8, z: 73.5, rotY: Math.PI * 0.5 },
      { x: 15.8, z: 73.5, rotY: -Math.PI * 0.5 },
      { x: 25.1, z: 69.2, rotY: 0 },
    ];

    const barkMat = this.envPbrMat('bark', 1, 1, { roughness: 0.94 });
    // Arched carved trestle leg shape
    const legShape = new THREE.Shape();
    legShape.moveTo(-0.15, 0);
    legShape.lineTo(-0.06, 0);
    legShape.quadraticCurveTo(0, 0.16, 0.06, 0);
    legShape.lineTo(0.15, 0);
    legShape.lineTo(0.13, 0.36);
    legShape.lineTo(-0.13, 0.36);
    legShape.closePath();
    const legGeo = new THREE.ExtrudeGeometry(legShape, { depth: 0.1, bevelEnabled: false });
    legGeo.translate(0, 0, -0.05);
    legGeo.rotateY(Math.PI * 0.5);

    for (const b of defs) {
      const g = new THREE.Group();
      g.position.set(b.x, 0, b.z);
      g.rotation.y = b.rotY;
      this.group.add(g);

      // Half-round split-log bench seat!
      const seat = new THREE.Mesh(
        new THREE.CylinderGeometry(0.19, 0.19, 1.18, 10, 1, false, 0, Math.PI),
        this.woodMat
      );
      seat.rotation.z = Math.PI * 0.5;
      seat.rotation.x = Math.PI; // flat cut side facing UP!
      seat.scale.set(0.55, 1, 1);
      seat.position.y = 0.42;
      seat.castShadow = true;
      seat.receiveShadow = true;
      g.add(seat);

      const barkRim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.192, 0.192, 1.17, 10, 1, true, 0, Math.PI),
        barkMat
      );
      barkRim.rotation.z = Math.PI * 0.5;
      barkRim.rotation.x = Math.PI;
      barkRim.scale.set(0.55, 1, 1);
      barkRim.position.y = 0.415;
      g.add(barkRim);

      for (const sx of [-0.4, 0.4]) {
        const leg = new THREE.Mesh(legGeo, this.woodDarkMat);
        leg.position.set(sx, 0, 0);
        leg.castShadow = true;
        g.add(leg);
      }
      const stretcher = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.88, 7), this.woodDarkMat);
      stretcher.rotation.z = Math.PI * 0.5;
      stretcher.position.y = 0.16;
      g.add(stretcher);
    }
  }

  private buildCookingPotTripod(): void {
    const g = new THREE.Group();
    g.name = 'campfire_tripod';
    g.position.set(14.5, 0, 73.5);
    this.group.add(g);

    const apexY = 1.66;
    const baseR = 0.64;

    // Curved forged iron tripod legs bowing gracefully outward!
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + 0.35;
      const legPivot = new THREE.Group();
      legPivot.rotation.y = ang;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(baseR, 0, 0),
        new THREE.Vector3(baseR * 0.58, apexY * 0.48, 0),
        new THREE.Vector3(0.05, apexY - 0.04, 0),
        new THREE.Vector3(-0.08, apexY + 0.12, 0),
      ]);
      const leg = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.025, 7, false), this.ironMat);
      leg.castShadow = true;
      legPivot.add(leg);
      g.add(legPivot);
    }

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 7, 12), this.ironMat);
    ring.position.y = apexY - 0.04;
    g.add(ring);

    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.6, 6), this.ironMat);
    chain.position.y = apexY - 0.34;
    g.add(chain);

    // Sculpted bulbous lathe-turned cast-iron cauldron!
    const potProf = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.14, 0.02),
      new THREE.Vector2(0.27, 0.14),
      new THREE.Vector2(0.28, 0.28),
      new THREE.Vector2(0.21, 0.38),
      new THREE.Vector2(0.24, 0.42),
    ];
    const potMat = this.envSimpleMat({ color: 0x201d24, roughness: 0.5, metalness: 0.78 }, { rimStrength: 0.25 });
    const pot = new THREE.Mesh(new THREE.LatheGeometry(potProf, 16), potMat);
    pot.position.y = 0.62;
    pot.castShadow = true;
    g.add(pot);

    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 6, 10), potMat);
      ear.position.set(sx * 0.25, 0.96, 0);
      g.add(ear);
    }

    const stew = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 12),
      this.rawSimpleMat({ color: 0x5c7538, emissive: 0x3a5216, emissiveIntensity: 0.55, roughness: 0.25 })
    );
    stew.rotation.x = -Math.PI * 0.5;
    stew.position.y = 1.01;
    g.add(stew);
  }

  private buildClutter(): void {
    // Stacked firewood
    const woodSpots: Array<[number, number, number]> = [
      [3.6, 60.6, 0.1],
      [25.4, 78.32, -0.05],
    ];
    const logEndMat = this.envSimpleMat({ color: 0xa4794f, roughness: 0.9 });
    const barkMat = this.envPbrMat('bark', 1, 1, { roughness: 0.94 });
    const logGeo = new THREE.CylinderGeometry(0.085, 0.09, 0.54, 8);
    logGeo.rotateX(Math.PI * 0.5);
    const offsets: Array<[number, number]> = [
      [-0.18, 0.09],
      [0, 0.09],
      [0.18, 0.09],
      [-0.09, 0.24],
      [0.09, 0.24],
      [0, 0.38],
    ];
    for (const [wx, wz, rot] of woodSpots) {
      const pile = new THREE.Group();
      pile.position.set(wx, 0, wz);
      pile.rotation.y = rot;
      for (const [ox, oy] of offsets) {
        const log = new THREE.Mesh(logGeo, [barkMat, logEndMat, logEndMat]);
        log.position.set(ox, oy, 0);
        log.castShadow = true;
        pile.add(log);
      }
      this.group.add(pile);
    }

    // Sculpted rounded golden straw sheaves / tied conical haystacks (zero box bales!)
    const haySpots: Array<[number, number, number]> = [
      [21.35, 78.28, 0.08],
      [11.35, 78.22, -0.06],
      [26.35, 69.32, 0.14],
    ];
    const sheafProf = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.36, 0.02),
      new THREE.Vector2(0.38, 0.18),
      new THREE.Vector2(0.24, 0.38),
      new THREE.Vector2(0.28, 0.56),
      new THREE.Vector2(0.14, 0.72),
      new THREE.Vector2(0, 0.8),
    ];
    const sheafGeo = new THREE.LatheGeometry(sheafProf, 12);
    const twineMat = this.envSimpleMat({ color: 0x563f1e, roughness: 0.95 });

    for (const [hx, hz, rot] of haySpots) {
      const stack = new THREE.Group();
      stack.position.set(hx, 0, hz);
      stack.rotation.y = rot;

      const body = new THREE.Mesh(sheafGeo, this.hayMat);
      body.castShadow = true;
      body.receiveShadow = true;
      stack.add(body);

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.022, 6, 12), twineMat);
      band.rotation.x = Math.PI * 0.5;
      band.position.y = 0.38;
      stack.add(band);

      // Smaller leaning side sheaf + loose straw wisps
      const mini = new THREE.Mesh(sheafGeo, this.hayMat);
      mini.scale.set(0.62, 0.65, 0.62);
      mini.position.set(0.26, 0, 0.14);
      mini.rotation.z = -0.35;
      mini.castShadow = true;
      stack.add(mini);

      for (let w = 0; w < 5; w++) {
        const ang = (w / 5) * Math.PI * 2 + rot;
        const wisp = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.22, 5), this.hayMat);
        wisp.rotation.z = Math.PI * 0.45;
        wisp.rotation.y = ang;
        wisp.position.set(Math.cos(ang) * 0.34, 0.03, Math.sin(ang) * 0.34);
        stack.add(wisp);
      }

      this.group.add(stack);
    }
  }

  private buildAnvilFlash(): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    this.ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mat);
    mesh.position.set(ANVIL_WORLD_X, ANVIL_WORLD_Y, ANVIL_WORLD_Z);
    mesh.visible = false;
    this.group.add(mesh);
    this.anvilFlashMat = mat;
    this.anvilFlashMesh = mesh;
  }

  /**
   * Ravenswatch-inspired sculpted dark-fairytale villagers.
   * ZERO BoxGeometry heads, torsos, arms, legs, boots, or capes!
   * Local +X = forward, +Y = up, +Z = right so rotation.y = -aimAngle aligns accurately.
   */
  private createVillagerRig(
    role: AmbientVillager['role'],
    app: CharacterAppearance,
    scale: number
  ): VillagerRig {
    const root = new THREE.Group();
    root.scale.setScalar(scale);

    const body = new THREE.Group();
    root.add(body);

    const isStout = role === 'blacksmith' || role === 'innkeeper';
    const isFemale = role === 'baker' || role === 'merchant_green' || role === 'herbalist';
    const torsoW = isStout ? 1.18 : isFemale ? 0.88 : 1.0;

    const skinMat = this.charMat({ color: app.skinTone, roughness: 0.68 });
    const hairMat = this.charMat({ color: app.hairColor, roughness: 0.85 });
    const cloakMat = this.charMat({ color: app.cloakColor, roughness: 0.88, side: THREE.DoubleSide });
    const bootMat = this.charMat({ color: 0x2b1e16, roughness: 0.86 });
    const trouserMat = this.charMat({ color: 0x352e2b, roughness: 0.9 });
    const beltMat = this.charMat({ color: 0x422a1a, roughness: 0.78 });
    const tunicColor =
      role === 'guard'
        ? 0x454e5e
        : role === 'innkeeper'
        ? 0x704a30
        : role === 'blacksmith'
        ? 0x3d2a22
        : app.cloakColor;
    const tunicMat = this.charMat({ color: tunicColor, roughness: 0.86, side: THREE.DoubleSide });
    const metalMat = this.charMat({ color: 0x9aa4b0, roughness: 0.38, metalness: 0.82 }, 0xc8def8, 0.36);
    const darkMetalMat = this.charMat({ color: 0x484d56, roughness: 0.44, metalness: 0.82 }, 0xbcd4f5, 0.36);
    const goldMat = this.charMat({ color: 0xd9a84e, roughness: 0.34, metalness: 0.86 }, 0xffe4a8, 0.36);
    const woodRoleMat = this.charMat({ color: 0x7a5230, roughness: 0.84 });

    // Sculpted tapered legs + cuffed medieval boots with rounded toes
    const makeLeg = (zOff: number): THREE.Group => {
      const piv = new THREE.Group();
      piv.position.set(0, 0.44, zOff);

      const thigh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072 * torsoW, 0.056, 0.24, 10),
        trouserMat
      );
      thigh.position.y = -0.11;
      piv.add(thigh);

      const bootShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.064, 0.055, 0.2, 10),
        bootMat
      );
      bootShaft.position.y = -0.29;
      piv.add(bootShaft);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.017, 6, 10), bootMat);
      cuff.rotation.x = Math.PI * 0.5;
      cuff.position.y = -0.2;
      piv.add(cuff);

      const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.09, 5, 8), bootMat);
      foot.rotation.z = Math.PI * 0.5;
      foot.position.set(0.045, -0.39, 0);
      piv.add(foot);

      body.add(piv);
      return piv;
    };
    const leftLeg = makeLeg(-0.105 * torsoW);
    const rightLeg = makeLeg(0.105 * torsoW);

    // Sculpted LatheGeometry torso (narrow waist -> broad rounded chest -> soft neck collar!)
    const torsoProf = [
      new THREE.Vector2(0, 0.42),
      new THREE.Vector2(0.145 * torsoW, 0.44),
      new THREE.Vector2(0.125 * torsoW, 0.56),
      new THREE.Vector2(0.175 * torsoW, 0.74),
      new THREE.Vector2(0.185 * torsoW, 0.85),
      new THREE.Vector2(0.115 * torsoW, 0.94),
      new THREE.Vector2(0.068, 0.96),
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoProf, 14), tunicMat);
    torso.scale.set(0.84, 1, 1.06);
    torso.castShadow = true;
    body.add(torso);

    // Flared layered cloth tunic skirt / coat tails
    const skirtH = isFemale ? 0.34 : 0.22;
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135 * torsoW, (isFemale ? 0.28 : 0.21) * torsoW, skirtH, 14, 1, true),
      tunicMat
    );
    skirt.scale.set(0.86, 1, 1.05);
    skirt.position.y = 0.48 - skirtH * 0.46;
    skirt.castShadow = true;
    body.add(skirt);

    // Leather belt & round brass buckle
    const belt = new THREE.Mesh(
      new THREE.TorusGeometry(0.138 * torsoW, 0.028, 7, 16),
      beltMat
    );
    belt.rotation.x = Math.PI * 0.5;
    belt.scale.set(0.86, 1.08, 1);
    belt.position.y = 0.49;
    body.add(belt);
    const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.025, 10), goldMat);
    buckle.rotation.z = Math.PI * 0.5;
    buckle.position.set(0.125 * torsoW, 0.49, 0);
    body.add(buckle);

    // Curved cloth apron for baker, innkeeper, blacksmith
    if (role === 'baker' || role === 'innkeeper' || role === 'blacksmith') {
      const apronMat = this.charMat({
        color: role === 'blacksmith' ? 0x3b2618 : 0xe4dccb,
        roughness: 0.9,
        side: THREE.DoubleSide,
      });
      const apron = new THREE.Mesh(
        new THREE.CylinderGeometry(0.145 * torsoW, 0.2 * torsoW, 0.46, 10, 1, true, Math.PI * 0.18, Math.PI * 0.64),
        apronMat
      );
      apron.scale.set(0.88, 1, 1.02);
      apron.position.y = 0.42;
      body.add(apron);
    }

    // Merchant coin pouch / herbalist glowing emerald belt vial
    if (role === 'merchant_red' || role === 'courier') {
      const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 7), beltMat);
      pouch.scale.set(0.8, 1.15, 0.9);
      pouch.position.set(0.06, 0.44, 0.16 * torsoW);
      body.add(pouch);
    } else if (role === 'herbalist') {
      const vial = new THREE.Mesh(
        new THREE.SphereGeometry(0.044, 8, 7),
        this.rawSimpleMat({ color: 0x52e082, emissive: 0x34c468, emissiveIntensity: 1.4, roughness: 0.18 })
      );
      vial.position.set(0.05, 0.44, -0.15 * torsoW);
      body.add(vial);
    }

    // Curved billowing shoulder cape/shawl + shoulder mantle collar!
    let cloak: THREE.Object3D | null = null;
    if (role !== 'blacksmith') {
      const cPivot = new THREE.Group();
      cPivot.position.set(-0.08 * torsoW, 0.9, 0);

      const mantle = new THREE.Mesh(
        new THREE.TorusGeometry(0.165 * torsoW, 0.046, 7, 14),
        cloakMat
      );
      mantle.rotation.x = Math.PI * 0.5;
      mantle.scale.set(0.85, 1.08, 0.72);
      mantle.position.set(0.075 * torsoW, -0.02, 0);
      cPivot.add(mantle);

      const cape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.145 * torsoW, 0.27 * torsoW, 0.56, 12, 1, true, Math.PI * 1.12, Math.PI * 0.76),
        cloakMat
      );
      cape.position.set(0.03, -0.28, 0);
      cape.rotation.z = -0.16;
      cape.castShadow = true;
      cPivot.add(cape);

      body.add(cPivot);
      cloak = cPivot;
    }

    // Articulated rounded arms (spherical shoulder -> tapered sleeve -> cuff -> rounded hand)
    const makeArm = (zOff: number): THREE.Group => {
      const piv = new THREE.Group();
      piv.position.set(0, 0.86, zOff);

      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.078 * torsoW, 10, 8), tunicMat);
      piv.add(shoulder);

      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.056, 0.2, 10),
        role === 'blacksmith' ? skinMat : tunicMat
      );
      sleeve.position.y = -0.1;
      piv.add(sleeve);

      const forearm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.054, 0.046, 0.16, 10),
        role === 'blacksmith' ? skinMat : tunicMat
      );
      forearm.position.y = -0.24;
      piv.add(forearm);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.014, 6, 10), beltMat);
      cuff.rotation.x = Math.PI * 0.5;
      cuff.position.y = -0.3;
      piv.add(cuff);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 9, 8), skinMat);
      hand.position.y = -0.35;
      piv.add(hand);

      body.add(piv);
      return piv;
    };
    const leftArm = makeArm(-0.215 * torsoW);
    const rightArm = makeArm(0.215 * torsoW);

    // Sculpted oval head, nose, glossy eyes, ears & rich role headgear!
    const head = new THREE.Group();
    head.position.set(0.01, 1.09, 0);
    body.add(head);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), skinMat);
    skull.scale.set(0.96, 1.08, 0.92);
    skull.castShadow = true;
    head.add(skull);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 6), skinMat);
    nose.scale.set(1.2, 0.9, 0.8);
    nose.position.set(0.142, -0.01, 0);
    head.add(nose);

    for (const sz of [-0.128, 0.128]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), skinMat);
      ear.scale.set(0.6, 1.0, 0.6);
      ear.position.set(-0.01, -0.01, sz);
      head.add(ear);
    }

    const eyeMat = this.rawSimpleMat({ color: 0x1e1816, roughness: 0.25 });
    for (const sz of [-0.052, 0.052]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 7, 6), eyeMat);
      eye.position.set(0.128, 0.025, sz);
      head.add(eye);
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.028, 3, 5), hairMat);
      brow.rotation.x = Math.PI * 0.5;
      brow.position.set(0.132, 0.058, sz);
      head.add(brow);
    }

    // Distinct role headgear & hairstyles!
    if (role === 'guard') {
      // Sculpted medieval kettle-helm + nasal bar!
      const helmProf = [
        new THREE.Vector2(0, 0.18),
        new THREE.Vector2(0.08, 0.165),
        new THREE.Vector2(0.155, 0.09),
        new THREE.Vector2(0.175, 0.02),
        new THREE.Vector2(0.245, -0.02),
      ];
      const helm = new THREE.Mesh(new THREE.LatheGeometry(helmProf, 14), metalMat);
      helm.position.y = 0.02;
      head.add(helm);
      const nasal = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.1, 5), metalMat);
      nasal.position.set(0.155, 0.01, 0);
      head.add(nasal);
    } else if (role === 'baker') {
      // Soft pleated baker toque/kerchief + braided back hair bun
      const toque = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), this.charMat({ color: 0xf0e8d8, roughness: 0.9 }));
      toque.scale.set(1.02, 0.72, 1.0);
      toque.position.set(-0.01, 0.145, 0);
      head.add(toque);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.028, 6, 14), this.charMat({ color: 0xe6dcc8 }));
      band.rotation.x = Math.PI * 0.5;
      band.position.y = 0.08;
      head.add(band);
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.068, 9, 8), hairMat);
      bun.position.set(-0.145, -0.02, 0);
      head.add(bun);
    } else if (role === 'merchant_red') {
      // Plush tilted velvet merchant beret + feather + goatee
      const beret = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), cloakMat);
      beret.scale.set(1.1, 0.42, 1.06);
      beret.position.set(-0.01, 0.13, 0.02);
      beret.rotation.x = 0.18;
      head.add(beret);
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.19, 5), this.charMat({ color: 0xf0dfb0 }));
      feather.position.set(-0.08, 0.21, 0.13);
      feather.rotation.z = 0.65;
      head.add(feather);
      const goatee = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.11, 7), hairMat);
      goatee.rotation.x = Math.PI;
      goatee.position.set(0.1, -0.13, 0);
      head.add(goatee);
    } else if (role === 'merchant_green') {
      // Draped pointed traveler hood + side braided lock
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.185, 0.34, 12), cloakMat);
      hood.position.set(-0.05, 0.14, 0);
      hood.rotation.z = 0.55;
      head.add(hood);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.036, 7, 14), cloakMat);
      rim.rotation.y = Math.PI * 0.5;
      rim.position.set(0.04, 0.03, 0);
      head.add(rim);
      const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.18, 5, 7), hairMat);
      braid.position.set(0.02, -0.12, 0.115);
      head.add(braid);
    } else if (role === 'courier') {
      // Jaunty feathered courier cap
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), cloakMat);
      cap.scale.set(1.06, 0.65, 1.0);
      cap.position.y = 0.09;
      head.add(cap);
      const brim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 6, 12), beltMat);
      brim.rotation.x = Math.PI * 0.5;
      brim.position.y = 0.06;
      head.add(brim);
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.22, 5), this.charMat({ color: 0xc94238 }));
      plume.position.set(-0.06, 0.22, -0.09);
      plume.rotation.z = 0.68;
      head.add(plume);
    } else if (role === 'blacksmith') {
      // Leather headband + rugged full sculpted beard!
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.148, 12, 10), hairMat);
      hair.scale.set(0.98, 0.72, 0.96);
      hair.position.set(-0.01, 0.075, 0);
      head.add(hair);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.02, 6, 14), beltMat);
      band.rotation.x = Math.PI * 0.5;
      band.position.y = 0.065;
      head.add(band);
      const beard = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), hairMat);
      beard.scale.set(0.92, 1.08, 1.05);
      beard.position.set(0.085, -0.1, 0);
      head.add(beard);
    } else if (role === 'innkeeper') {
      // Rounded cloth cap + cheerful full beard
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), this.charMat({ color: 0x5c3c24 }));
      cap.scale.set(1.04, 0.62, 1.0);
      cap.position.y = 0.1;
      head.add(cap);
      const beard = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), hairMat);
      beard.scale.set(0.9, 0.92, 1.02);
      beard.position.set(0.08, -0.095, 0);
      head.add(beard);
    } else if (role === 'elder') {
      // Draped dark elder hood + long flowing silver beard!
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.36, 12), cloakMat);
      hood.position.set(-0.06, 0.14, 0);
      hood.rotation.z = 0.52;
      head.add(hood);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.04, 7, 14), cloakMat);
      rim.rotation.y = Math.PI * 0.5;
      rim.position.set(0.035, 0.03, 0);
      head.add(rim);
      const longBeard = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.32, 9), hairMat);
      longBeard.rotation.x = Math.PI;
      longBeard.position.set(0.095, -0.19, 0);
      head.add(longBeard);
    } else if (role === 'herbalist') {
      // Braided hair buns + soft green kerchief
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.148, 12, 10), hairMat);
      hair.scale.set(0.98, 0.78, 0.96);
      hair.position.set(-0.015, 0.07, 0);
      head.add(hair);
      for (const sz of [-0.115, 0.115]) {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 7), hairMat);
        bun.position.set(-0.06, 0.02, sz);
        head.add(bun);
      }
      const kerchief = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.024, 6, 14), cloakMat);
      kerchief.rotation.x = Math.PI * 0.5;
      kerchief.position.y = 0.085;
      head.add(kerchief);
    } else {
      // Patron tousled rounded hair + trimmed beard
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.152, 12, 10), hairMat);
      hair.scale.set(1.0, 0.74, 0.98);
      hair.position.set(-0.015, 0.078, 0);
      head.add(hair);
      const beard = new THREE.Mesh(new THREE.SphereGeometry(0.092, 9, 7), hairMat);
      beard.scale.set(0.9, 0.78, 1.0);
      beard.position.set(0.08, -0.09, 0);
      head.add(beard);
    }

    // Role prop attached to right hand pivot (+Z side)
    const propGroup = new THREE.Group();
    propGroup.position.set(0.04, -0.35, 0);
    rightArm.add(propGroup);

    if (role === 'guard') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.58, 7), woodRoleMat);
      shaft.position.set(0.04, 0.36, 0);
      propGroup.add(shaft);
      const spearHead = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 6), metalMat);
      spearHead.position.set(0.04, 1.24, 0);
      propGroup.add(spearHead);

      // Round riveted medieval buckler shield on left arm
      const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.045, 14), woodRoleMat);
      shield.rotation.z = Math.PI * 0.5;
      shield.position.set(0.05, -0.22, -0.08);
      leftArm.add(shield);
      const shieldRim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 6, 14), metalMat);
      shieldRim.rotation.y = Math.PI * 0.5;
      shieldRim.position.set(0.06, -0.22, -0.08);
      leftArm.add(shieldRim);
      const boss = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), goldMat);
      boss.position.set(0.08, -0.22, -0.08);
      leftArm.add(boss);
    } else if (role === 'baker') {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.96, 7), woodRoleMat);
      handle.position.set(0.24, -0.08, 0);
      handle.rotation.z = 0.72;
      propGroup.add(handle);
      const bristles = new THREE.Mesh(
        new THREE.ConeGeometry(0.115, 0.24, 8),
        this.charMat({ color: 0xcbb05e, roughness: 0.94 })
      );
      bristles.position.set(0.55, -0.42, 0);
      bristles.rotation.z = 0.72;
      propGroup.add(bristles);
    } else if (role === 'blacksmith') {
      const hShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.48, 7), woodRoleMat);
      hShaft.position.set(0.16, 0.05, 0);
      hShaft.rotation.z = -Math.PI * 0.38;
      propGroup.add(hShaft);
      const hHead = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.22, 8), darkMetalMat);
      hHead.position.set(0.36, 0.14, 0);
      propGroup.add(hHead);
    } else if (role === 'innkeeper' || role === 'patron') {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.15, 10), goldMat);
      mug.position.set(0.08, 0.02, 0);
      propGroup.add(mug);
      const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.012, 5, 8, Math.PI), goldMat);
      mugHandle.position.set(0.02, 0.02, 0);
      mugHandle.rotation.z = Math.PI * 0.5;
      propGroup.add(mugHandle);
      const foam = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 9, 7),
        this.rawSimpleMat({ color: 0xfff5d8, roughness: 0.92 })
      );
      foam.scale.set(1, 0.48, 1);
      foam.position.set(0.08, 0.1, 0);
      propGroup.add(foam);
    }

    // Soft rounded chat bubble pill (toggled via .visible — zero allocations!)
    const chatBubble = new THREE.Group();
    chatBubble.position.set(0, 1.56, 0);
    const plaque = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.085, 0.24, 5, 10),
      this.rawSimpleMat({ color: 0x1e1922, roughness: 0.85 })
    );
    plaque.rotation.x = Math.PI * 0.5;
    plaque.scale.set(0.36, 1, 1);
    chatBubble.add(plaque);
    const dotMat = this.rawSimpleMat({ color: 0xf5e8c8, emissive: 0x8a7c58, emissiveIntensity: 0.45 });
    for (const dz of [-0.1, 0, 0.1]) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.032, 7, 6), dotMat);
      dot.position.set(0.03, 0, dz);
      chatBubble.add(dot);
    }
    chatBubble.visible = false;
    root.add(chatBubble);

    return { root, body, leftLeg, rightLeg, leftArm, rightArm, cloak, chatBubble };
  }

  private buildVillagers(): void {
    const defs: Array<{
      id: string;
      role: AmbientVillager['role'];
      appearance: CharacterAppearance;
      scale: number;
      speed: number;
      waypoints: TownWaypoint[];
    }> = [
      {
        id: 'guard_gate',
        role: 'guard',
        scale: 0.96,
        appearance: { name: '', gender: 'male', outfit: 'mercenary', hairColor: '#261b16', cloakColor: '#3a4654', skinTone: '#e3bfa1' },
        speed: 1.0,
        waypoints: [
          { x: 14.8, y: 60.75, wait: 3.6, action: 'guard', facing: Math.PI * 0.5 },
          { x: 17.8, y: 60.75, wait: 3.8, action: 'guard', facing: Math.PI * 0.5 },
        ],
      },
      {
        id: 'baker_wife',
        role: 'baker',
        scale: 0.9,
        appearance: { name: '', gender: 'female', outfit: 'ranger', hairColor: '#694630', cloakColor: '#6f4c36', skinTone: '#edd3bc' },
        speed: 0.85,
        waypoints: [
          { x: 6.55, y: 71.55, wait: 4.5, action: 'sweep', facing: 0 },
          { x: 7.6, y: 71.55, wait: 3.8, action: 'sweep', facing: Math.PI },
        ],
      },
      {
        id: 'merchant_red',
        role: 'merchant_red',
        scale: 0.92,
        appearance: { name: '', gender: 'male', outfit: 'acolyte', hairColor: '#694630', cloakColor: '#6b1d28', skinTone: '#c99672' },
        speed: 0.72,
        waypoints: [
          { x: 12.15, y: 60.85, wait: 5.0, action: 'wave', facing: Math.PI * 0.35 },
          { x: 12.15, y: 61.18, wait: 4.0, action: 'idle', facing: Math.PI * 0.5 },
        ],
      },
      {
        id: 'merchant_green',
        role: 'merchant_green',
        scale: 0.92,
        appearance: { name: '', gender: 'female', outfit: 'wanderer', hairColor: '#261b16', cloakColor: '#2e4731', skinTone: '#e3bfa1' },
        speed: 0.72,
        waypoints: [
          { x: 15.62, y: 62.5, wait: 5.5, action: 'idle', facing: Math.PI * 0.5 },
          { x: 15.62, y: 62.9, wait: 4.2, action: 'wave', facing: Math.PI * 0.3 },
        ],
      },
      {
        id: 'courier',
        role: 'courier',
        scale: 0.9,
        appearance: { name: '', gender: 'male', outfit: 'ranger', hairColor: '#8f4b2c', cloakColor: '#2b3648', skinTone: '#e3bfa1' },
        speed: 1.9,
        waypoints: [
          { x: 13.55, y: 64.25, wait: 2.2, action: 'idle', facing: Math.PI },
          { x: 13.55, y: 70.6, wait: 1.1, action: 'idle', facing: 0 },
          { x: 16.4, y: 72.1, wait: 2.5, action: 'chat', facing: Math.PI * 0.25 },
          { x: 20.55, y: 69.5, wait: 2.4, action: 'wave', facing: 0 },
          { x: 19.6, y: 65.45, wait: 1.2, action: 'idle', facing: Math.PI },
          { x: 14.35, y: 65.15, wait: 2.0, action: 'idle', facing: Math.PI * 0.5 },
        ],
      },
      {
        // Cleanly clear of SE smithy wall (x1 = 21.0) & roof eaves, hammering outdoor anvil at (19.92, 76.22)!
        id: 'blacksmith',
        role: 'blacksmith',
        scale: 1.0,
        appearance: { name: '', gender: 'male', outfit: 'mercenary', hairColor: '#261b16', cloakColor: '#4a3222', skinTone: '#8a6f4e' },
        speed: 0.78,
        waypoints: [
          { x: 20.32, y: 76.26, wait: 6.5, action: 'hammer', facing: Math.PI },
          { x: 20.32, y: 75.55, wait: 2.2, action: 'idle', facing: Math.PI },
        ],
      },
      {
        id: 'innkeeper',
        role: 'innkeeper',
        scale: 0.94,
        appearance: { name: '', gender: 'male', outfit: 'acolyte', hairColor: '#694630', cloakColor: '#4a3222', skinTone: '#e3bfa1' },
        speed: 0.85,
        waypoints: [
          { x: 24.3, y: 69.1, wait: 4.8, action: 'mug', facing: Math.PI * 0.5 },
          { x: 23.3, y: 69.1, wait: 3.6, action: 'wave', facing: Math.PI * 0.65 },
        ],
      },
      {
        id: 'elder',
        role: 'elder',
        scale: 0.92,
        appearance: { name: '', gender: 'male', outfit: 'acolyte', hairColor: '#c4c8cf', cloakColor: '#5c554c', skinTone: '#edd3bc' },
        speed: 0,
        waypoints: [{ x: 12.8, y: 73.54, wait: 99, action: 'sit', facing: 0 }],
      },
      {
        id: 'herbalist',
        role: 'herbalist',
        scale: 0.9,
        appearance: { name: '', gender: 'female', outfit: 'wanderer', hairColor: '#8f4b2c', cloakColor: '#2e4731', skinTone: '#edd3bc' },
        speed: 0,
        waypoints: [{ x: 16.75, y: 73.62, wait: 99, action: 'chat', facing: 0 }],
      },
      {
        id: 'patron',
        role: 'patron',
        scale: 0.94,
        appearance: { name: '', gender: 'male', outfit: 'ranger', hairColor: '#261b16', cloakColor: '#4a3222', skinTone: '#c99672' },
        speed: 0.85,
        waypoints: [
          { x: 17.65, y: 73.62, wait: 6.0, action: 'chat', facing: Math.PI },
          { x: 17.65, y: 72.35, wait: 2.5, action: 'mug', facing: Math.PI },
        ],
      },
    ];

    defs.forEach((d, i) => {
      const rig = this.createVillagerRig(d.role, d.appearance, d.scale);
      const start = d.waypoints[0]!;
      const startYaw = aimAngleToYaw(start.facing ?? 0);
      rig.root.position.set(start.x, 0, start.y);
      rig.root.rotation.y = startYaw;
      this.group.add(rig.root);

      this.villagers.push({
        id: d.id,
        role: d.role,
        appearance: d.appearance,
        scale: d.scale,
        waypoints: d.waypoints,
        speed: d.speed,
        x: start.x,
        z: start.y,
        yaw: startYaw,
        targetYaw: startYaw,
        wpIdx: 0,
        waitTimer: 1.0 + (i % 3) * 0.9,
        walkPhase: (i * 0.27) % 1,
        moving: false,
        action: start.action,
        emotePhase: i * 1.4,
        rig,
      });
    });
  }

  private buildCritters(): void {
    const defs: Array<{
      kind: CritterRuntime['kind'];
      homeX: number;
      homeZ: number;
      roamX: number;
      roamZ: number;
      color: number;
      accent: number;
      phase: number;
    }> = [
      { kind: 'chicken', homeX: 5.4, homeZ: 71.75, roamX: 0.55, roamZ: 0.14, color: 0xe8e0cf, accent: 0xc9413a, phase: 0.3 },
      { kind: 'rooster', homeX: 7.9, homeZ: 72.1, roamX: 0.65, roamZ: 0.45, color: 0x8f4728, accent: 0xe03e34, phase: 1.1 },
      { kind: 'chicken', homeX: 18.0, homeZ: 76.75, roamX: 0.38, roamZ: 0.38, color: 0xd8ccb4, accent: 0xc9413a, phase: 2.2 },
      { kind: 'chicken', homeX: 25.0, homeZ: 70.6, roamX: 0.65, roamZ: 0.45, color: 0xcfc0a6, accent: 0xc9413a, phase: 3.1 },
      { kind: 'cat', homeX: 13.6, homeZ: 66.6, roamX: 0.85, roamZ: 0.55, color: 0xc47a3c, accent: 0xf0dec2, phase: 0.8 },
      { kind: 'pigeon', homeX: 10.2, homeZ: 63.3, roamX: 0.5, roamZ: 0.35, color: 0x8f949f, accent: 0x4d525c, phase: 0.5 },
      { kind: 'pigeon', homeX: 12.6, homeZ: 65.2, roamX: 0.5, roamZ: 0.35, color: 0x9ca2ad, accent: 0x545a66, phase: 1.7 },
      { kind: 'pigeon', homeX: 22.8, homeZ: 70.2, roamX: 0.6, roamZ: 0.4, color: 0x8a8f9a, accent: 0x4a4f5a, phase: 2.9 },
    ];

    const beakMat = this.charMat({ color: 0xe5b84b, roughness: 0.58 }, 0xffe4a8, 0.32);

    for (const d of defs) {
      const root = new THREE.Group();
      const head = new THREE.Group();
      let tail: THREE.Object3D | null = null;
      const bodyMat = this.charMat({ color: d.color, roughness: 0.84 }, 0xa8ccf8, 0.32);
      const accMat = this.charMat({ color: d.accent, roughness: 0.78 }, 0xa8ccf8, 0.3);

      if (d.kind === 'cat') {
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.24, 6, 10), bodyMat);
        torso.rotation.z = Math.PI * 0.5;
        torso.position.y = 0.19;
        torso.castShadow = true;
        root.add(torso);
        const belly = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 7), accMat);
        belly.scale.set(1.2, 0.62, 0.86);
        belly.position.set(0.02, 0.15, 0);
        root.add(belly);
        for (const lx of [-0.14, 0.14]) {
          for (const lz of [-0.065, 0.065]) {
            const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.08, 4, 6), bodyMat);
            leg.position.set(lx, 0.075, lz);
            root.add(leg);
          }
        }
        head.position.set(0.22, 0.27, 0);
        const hMesh = new THREE.Mesh(new THREE.SphereGeometry(0.098, 10, 8), bodyMat);
        hMesh.scale.set(1.05, 0.92, 0.98);
        head.add(hMesh);
        for (const ez of [-0.055, 0.055]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.085, 5), bodyMat);
          ear.position.set(0.01, 0.095, ez);
          head.add(ear);
        }
        root.add(head);

        const tPivot = new THREE.Group();
        tPivot.position.set(-0.2, 0.22, 0);
        const tMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.28, 5, 6), bodyMat);
        tMesh.position.set(-0.08, 0.13, 0);
        tMesh.rotation.z = 0.55;
        tPivot.add(tMesh);
        root.add(tPivot);
        tail = tPivot;
      } else {
        const sc = d.kind === 'pigeon' ? 0.72 : d.kind === 'rooster' ? 1.12 : 0.94;
        const torso = new THREE.Mesh(new THREE.SphereGeometry(0.16 * sc, 10, 8), bodyMat);
        torso.scale.set(1.25, 0.92, 0.85);
        torso.position.y = 0.17 * sc;
        torso.castShadow = true;
        root.add(torso);

        for (const lz of [-0.05 * sc, 0.05 * sc]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12 * sc, 5), beakMat);
          leg.position.set(0, 0.06 * sc, lz);
          root.add(leg);
        }

        head.position.set(0.14 * sc, 0.24 * sc, 0);
        const hMesh = new THREE.Mesh(new THREE.SphereGeometry(0.095 * sc, 9, 8), bodyMat);
        head.add(hMesh);
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03 * sc, 0.09 * sc, 5), beakMat);
        beak.rotation.z = -Math.PI * 0.5;
        beak.position.set(0.11 * sc, -0.01, 0);
        head.add(beak);
        if (d.kind === 'chicken' || d.kind === 'rooster') {
          const comb = new THREE.Mesh(new THREE.SphereGeometry(0.044 * sc, 7, 6), accMat);
          comb.scale.set(1.1, 0.85, 0.45);
          comb.position.set(0.02 * sc, 0.095 * sc, 0);
          head.add(comb);
        }
        root.add(head);

        const tMesh = new THREE.Mesh(
          new THREE.ConeGeometry(0.075 * sc, 0.18 * sc, 6),
          d.kind === 'rooster' ? accMat : bodyMat
        );
        tMesh.position.set(-0.2 * sc, 0.23 * sc, 0);
        tMesh.rotation.z = 0.52;
        root.add(tMesh);
        tail = tMesh;
      }

      root.position.set(d.homeX, 0, d.homeZ);
      this.group.add(root);

      this.critters.push({
        kind: d.kind,
        homeX: d.homeX,
        homeZ: d.homeZ,
        roamX: d.roamX,
        roamZ: d.roamZ,
        x: d.homeX,
        z: d.homeZ,
        targetX: d.homeX + d.roamX * 0.4,
        targetZ: d.homeZ,
        waitTimer: 1.0 + d.phase * 0.6,
        yaw: 0,
        phase: d.phase,
        hop: 0,
        root,
        head,
        tail,
      });
    }
  }

  private hideAllInactiveInstances(): void {
    this.tmpMat.makeTranslation(0, -100, 0);
    for (let i = 0; i < SPARK_CAP; i++) this.sparkMesh.setMatrixAt(i, this.tmpMat);
    for (let i = 0; i < LEAF_CAP; i++) this.leafMesh.setMatrixAt(i, this.tmpMat);
    for (let i = 0; i < BUTTERFLY_CAP * 2; i++) this.butterflyMesh.setMatrixAt(i, this.tmpMat);
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.leafMesh.instanceMatrix.needsUpdate = true;
    this.butterflyMesh.instanceMatrix.needsUpdate = true;
  }

  public reset(): void {
    this.tAnim = 0;
    this.hammerTimer = 0.6;
    this.smokeTimer = 0;
    this.steamTimer = 0;
    this.leafTimer = 0.3;
    this.noteTimer = 1.6;
    this.anvilFlashTimer = 0;

    for (const h of this.houses) {
      h.fade = 1;
      h.isTransparent = false;
      h.cutawayGroup.position.y = 0;
      for (const m of h.cutawayMaterials) {
        m.depthWrite = true;
        m.opacity = 1;
      }
    }

    this.villagers.forEach((v, i) => {
      const start = v.waypoints[0]!;
      v.x = start.x;
      v.z = start.y;
      v.wpIdx = 0;
      v.waitTimer = 1.0 + (i % 3) * 0.9;
      v.yaw = aimAngleToYaw(start.facing ?? 0);
      v.targetYaw = v.yaw;
      v.moving = false;
      v.action = start.action;
      v.rig.root.position.set(v.x, 0, v.z);
      v.rig.root.rotation.y = v.yaw;
      v.rig.chatBubble.visible = false;
    });

    for (const c of this.critters) {
      c.x = c.homeX;
      c.z = c.homeZ;
      c.targetX = c.homeX + c.roamX * 0.4;
      c.targetZ = c.homeZ;
      c.waitTimer = 1.0 + c.phase * 0.6;
      c.hop = 0;
      c.root.position.set(c.x, 0, c.z);
    }

    for (const p of this.sparkPool) p.active = false;
    for (const p of this.leafPool) p.active = false;
    for (const p of this.butterflyPool) p.active = false;
    for (const p of this.smokePool) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const p of this.steamPool) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const p of this.notePool) {
      p.active = false;
      p.sprite.visible = false;
    }
    this.hideAllInactiveInstances();
  }

  public update(core: GameState, playerX: number, playerY: number, camPos: THREE.Vector3, dt: number): void {
    if (this.disposed) return;
    const isFloor1 = core.floor === 1;
    this.group.visible = isFloor1;
    if (!isFloor1) return;

    if (core.currentSector !== 'village' && camPos.distanceTo(VILLAGE_CENTER) > MAX_ACTIVE_DIST) {
      return;
    }

    const effDt = clamp(dt, 0, 0.08);
    if (effDt <= 0) return;
    this.tAnim += effDt;

    this.updateHouseCutaways(playerX, playerY, camPos, effDt);
    this.updateProps(effDt);
    this.updateVillagers(effDt);
    this.updateCritters(effDt);
    this.updateParticles(effDt);
  }

  private updateHouseCutaways(px: number, pz: number, camPos: THREE.Vector3, dt: number): void {
    const lerpK = 1 - Math.exp(-9.5 * dt);

    for (const h of this.houses) {
      // Gentle hearth flicker on leaded-glass windows
      const flicker =
        1.38 +
        Math.sin(this.tAnim * 4.2 + h.phase) * 0.12 +
        Math.sin(this.tAnim * 9.3 + h.phase * 2.1) * 0.05;
      for (const wm of h.windowMaterials) {
        wm.emissiveIntensity = flicker;
      }

      // Full upper-house cutaway when hero stands north behind house OR camera sightline hits upper walls/roof!
      const behindNorth =
        pz < h.z1 + 0.15 &&
        pz > h.z1 - 4.8 &&
        px > h.x1 - 0.75 &&
        px < h.x2 + 0.75 &&
        camPos.z > h.z1;

      const hitsSightline =
        !behindNorth &&
        segmentHitsAABB(
          camPos.x,
          camPos.y,
          camPos.z,
          px,
          0.9,
          pz,
          h.x1 - 0.25,
          CUTAWAY_BASE_H,
          h.z1 - 0.25,
          h.x2 + 0.25,
          h.wallH + h.roofH + 0.25,
          h.z2 + 0.25
        );

      const targetFade = behindNorth || hitsSightline ? 0.14 : 1.0;
      h.fade += (targetFade - h.fade) * lerpK;
      if (Math.abs(h.fade - targetFade) < 0.004) h.fade = targetFade;

      const wantTrans = h.fade < 0.992;
      if (wantTrans !== h.isTransparent) {
        h.isTransparent = wantTrans;
        for (const m of h.cutawayMaterials) {
          m.depthWrite = !wantTrans;
        }
      }
      if (wantTrans || h.cutawayMaterials[0]?.opacity !== 1) {
        for (const m of h.cutawayMaterials) {
          m.opacity = h.fade;
        }
      }
      h.cutawayGroup.position.y = (h.fade - 1) * 0.12;
    }
  }

  private updateProps(dt: number): void {
    for (const s of this.stalls) {
      s.valence.rotation.x = Math.sin(this.tAnim * 2.7 + s.phase) * 0.14;
      s.lanternMat.emissiveIntensity = 1.65 + Math.sin(this.tAnim * 5.8 + s.phase) * 0.22;
    }

    if (this.tavernSignPivot) {
      this.tavernSignPivot.rotation.x = Math.sin(this.tAnim * 2.1) * 0.15;
    }
    if (this.wagonLanternPivot) {
      this.wagonLanternPivot.rotation.z = Math.sin(this.tAnim * 1.9 + 0.8) * 0.1;
      this.wagonLanternPivot.rotation.x = Math.cos(this.tAnim * 1.5) * 0.08;
    }

    if (this.forgeCoalMat) {
      this.forgeCoalMat.emissiveIntensity = 1.45 + Math.sin(this.tAnim * 7.2) * 0.22 + Math.sin(this.tAnim * 13.5) * 0.10;
    }

    for (const l of this.laundryCloths) {
      l.pivot.rotation.x = 0.08 + Math.sin(this.tAnim * 3.0 + l.phase) * 0.18;
      l.pivot.rotation.z = Math.sin(this.tAnim * 1.9 + l.phase * 0.7) * 0.04;
    }

    for (const p of this.gardenPlants) {
      p.obj.rotation.z = Math.sin(this.tAnim * 2.1 + p.phase) * 0.06;
    }

    if (this.anvilFlashTimer > 0 && this.anvilFlashMat && this.anvilFlashMesh) {
      this.anvilFlashTimer = Math.max(0, this.anvilFlashTimer - dt);
      const a = this.anvilFlashTimer / 0.16;
      this.anvilFlashMat.opacity = a * 0.72;
      const sc = 0.7 + (1 - a) * 1.35;
      this.anvilFlashMesh.scale.setScalar(sc);
      this.anvilFlashMesh.visible = this.anvilFlashTimer > 0.005;
    }
  }

  private updateVillagers(dt: number): void {
    for (const v of this.villagers) {
      const wp = v.waypoints[v.wpIdx]!;
      if (v.waypoints.length === 1 || v.speed <= 0) {
        v.moving = false;
        v.action = wp.action;
        if (wp.facing !== undefined) v.targetYaw = aimAngleToYaw(wp.facing);
      } else if (v.waitTimer > 0) {
        v.waitTimer -= dt;
        v.moving = false;
        v.action = wp.action;
        if (wp.facing !== undefined) v.targetYaw = aimAngleToYaw(wp.facing);
        if (v.waitTimer <= 0) {
          v.wpIdx = (v.wpIdx + 1) % v.waypoints.length;
        }
      } else {
        const dx = wp.x - v.x;
        const dz = wp.y - v.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.06) {
          v.x = wp.x;
          v.z = wp.y;
          v.waitTimer = wp.wait;
          v.moving = false;
          v.action = wp.action;
          if (wp.facing !== undefined) v.targetYaw = aimAngleToYaw(wp.facing);
        } else {
          const step = Math.min(dist, v.speed * dt);
          v.x += (dx / dist) * step;
          v.z += (dz / dist) * step;
          v.targetYaw = aimAngleToYaw(Math.atan2(dz, dx));
          v.walkPhase = (v.walkPhase + dt * (1.6 + v.speed * 0.85)) % 1;
          v.moving = true;
          v.action = 'idle';
        }
      }

      v.yaw = lerpAngle(v.yaw, v.targetYaw, 1 - Math.exp(-8.5 * dt));
      v.rig.root.position.set(v.x, 0, v.z);
      v.rig.root.rotation.y = v.yaw;

      const stride = v.moving ? Math.sin(v.walkPhase * Math.PI * 2) : 0;
      const breath = Math.sin(this.tAnim * 2.3 + v.emotePhase);

      if (v.action === 'sit') {
        v.rig.body.position.y = -0.02;
        v.rig.leftLeg.rotation.z = 1.38;
        v.rig.rightLeg.rotation.z = 1.38;
        v.rig.leftArm.rotation.z = 0.34;
        v.rig.rightArm.rotation.z = 0.34;
      } else {
        v.rig.body.position.y = v.moving ? Math.abs(stride) * 0.045 : breath * 0.012;
        v.rig.leftLeg.rotation.z = stride * 0.58;
        v.rig.rightLeg.rotation.z = -stride * 0.58;
        v.rig.leftArm.rotation.z = -stride * 0.42;
        v.rig.rightArm.rotation.z = stride * 0.42;
      }

      if (v.rig.cloak) {
        v.rig.cloak.rotation.z = (v.moving ? -0.16 : 0) + Math.sin(this.tAnim * 2.4 + v.emotePhase) * 0.05;
      }

      if (v.action === 'sweep' && !v.moving) {
        const sw = Math.sin(this.tAnim * 4.5);
        v.rig.rightArm.rotation.z = 0.4 + sw * 0.28;
        v.rig.rightArm.rotation.x = sw * 0.14;
        v.rig.leftArm.rotation.z = 0.35 - sw * 0.18;
      } else if (v.action === 'hammer' && !v.moving) {
        const phase = clamp(1 - this.hammerTimer / 1.05, 0, 1);
        const strike = phase >= 0.72 ? (phase - 0.72) / 0.28 : 0;
        const swing = phase < 0.72 ? 0.95 + (phase / 0.72) * 1.2 : 2.15 - strike * 1.2;
        v.rig.rightArm.rotation.z = swing;
        v.rig.body.rotation.z = phase >= 0.72 ? -strike * 0.16 : 0.04;
      } else if (v.action === 'mug' && !v.moving) {
        const lift = Math.max(0, Math.sin(this.tAnim * 1.8 + v.emotePhase));
        v.rig.rightArm.rotation.z = 0.35 + lift * 0.72;
        v.rig.body.rotation.z = 0;
      } else if (v.action === 'wave' && !v.moving) {
        v.rig.rightArm.rotation.z = 2.0 + Math.sin(this.tAnim * 5.2 + v.emotePhase) * 0.35;
        v.rig.body.rotation.z = 0;
      } else if (v.action === 'chat' && !v.moving) {
        v.rig.rightArm.rotation.z = 0.3 + Math.sin(this.tAnim * 3.1 + v.emotePhase) * 0.18;
        v.rig.body.rotation.z = 0;
      } else {
        v.rig.rightArm.rotation.x = 0;
        v.rig.body.rotation.z = 0;
      }

      v.rig.chatBubble.visible =
        v.action === 'chat' && Math.sin(this.tAnim * 0.8 + v.emotePhase) > 0.48;
    }
  }

  private updateCritters(dt: number): void {
    for (const c of this.critters) {
      if (c.waitTimer > 0) {
        c.waitTimer -= dt;
        c.hop = 0;
        if (c.waitTimer <= 0) {
          c.targetX = c.homeX + (Math.random() * 2 - 1) * c.roamX;
          c.targetZ = c.homeZ + (Math.random() * 2 - 1) * c.roamZ;
        }
      } else {
        const dx = c.targetX - c.x;
        const dz = c.targetZ - c.z;
        const d = Math.hypot(dx, dz);
        if (d <= 0.05) {
          c.x = c.targetX;
          c.z = c.targetZ;
          c.hop = 0;
          c.waitTimer = c.kind === 'cat' ? 3.2 + Math.random() * 3.2 : 1.1 + Math.random() * 2.1;
        } else {
          const spd = c.kind === 'cat' ? 0.85 : c.kind === 'pigeon' ? 0.95 : 1.1;
          const step = Math.min(d, spd * dt);
          c.x += (dx / d) * step;
          c.z += (dz / d) * step;
          c.yaw = lerpAngle(c.yaw, aimAngleToYaw(Math.atan2(dz, dx)), 1 - Math.exp(-10 * dt));
          c.phase = (c.phase + dt * 6.5) % (Math.PI * 2);
          c.hop = Math.abs(Math.sin(c.phase)) * (c.kind === 'cat' ? 0.02 : 0.075);
        }
      }

      c.root.position.set(c.x, c.hop, c.z);
      c.root.rotation.y = c.yaw;

      if (c.kind === 'cat') {
        if (c.tail) {
          c.tail.rotation.x = Math.sin(this.tAnim * 2.9 + c.phase) * 0.35;
        }
        c.head.rotation.y = Math.sin(this.tAnim * 1.1 + c.phase) * 0.25;
      } else {
        const pecking = c.waitTimer > 0 && Math.sin(this.tAnim * 4.5 + c.phase) > 0.65;
        c.head.rotation.z = pecking ? -0.68 : 0;
        if (c.tail) {
          c.tail.rotation.z = 0.52 + Math.sin(this.tAnim * 3.6 + c.phase) * 0.08;
        }
      }
    }
  }

  private spawnSparkBurst(): void {
    let spawned = 0;
    for (let i = 0; i < SPARK_CAP && spawned < 10; i++) {
      const p = this.sparkPool[i]!;
      if (p.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 1.9;
      p.active = true;
      p.x = ANVIL_WORLD_X;
      p.y = ANVIL_WORLD_Y;
      p.z = ANVIL_WORLD_Z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.55 + Math.random() * 2.0;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.32 + Math.random() * 0.28;
      p.maxLife = p.life;
      p.scale = 0.85 + Math.random() * 0.6;
      p.colorHex = spawned % 2 === 0 ? 0xfff2b2 : 0xff8c34;
      this.sparkMesh.setColorAt(i, this.tmpColor.setHex(p.colorHex));
      spawned++;
    }
    if (spawned > 0 && this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.anvilFlashTimer = 0.16;
  }

  private spawnSprite(
    pool: PuffParticle[],
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    startScale: number,
    endScale: number
  ): void {
    for (const p of pool) {
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = maxAge;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.startScale = startScale;
      p.endScale = endScale;
      p.sprite.position.set(x, y, z);
      p.sprite.scale.setScalar(startScale);
      p.mat.opacity = 0;
      p.sprite.visible = true;
      return;
    }
  }

  private updateParticles(dt: number): void {
    this.hammerTimer -= dt;
    if (this.hammerTimer <= 0) {
      this.hammerTimer = 1.05;
      let smith: AmbientVillager | null = null;
      for (let i = 0; i < this.villagers.length; i++) {
        if (this.villagers[i]!.id === 'blacksmith') {
          smith = this.villagers[i]!;
          break;
        }
      }
      if (smith && smith.action === 'hammer' && !smith.moving) {
        this.spawnSparkBurst();
      }
    }

    let sparkDirty = false;
    for (let i = 0; i < SPARK_CAP; i++) {
      const p = this.sparkPool[i]!;
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.tmpMat.makeTranslation(0, -100, 0);
        this.sparkMesh.setMatrixAt(i, this.tmpMat);
        sparkDirty = true;
        continue;
      }
      p.vy -= 5.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03) {
        p.y = 0.03;
        p.vy *= -0.35;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      const s = p.scale * (p.life / p.maxLife);
      this.tmpVec.set(p.x, p.y, p.z);
      this.tmpQuat.identity();
      this.tmpScale.set(s, s, s);
      this.tmpMat.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(i, this.tmpMat);
      sparkDirty = true;
    }
    if (sparkDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;

    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0) {
      this.smokeTimer = 0.3;
      const pickOutdoor = Math.random() < 0.22;
      if (pickOutdoor) {
        this.spawnSprite(
          this.smokePool,
          19.0 + (Math.random() - 0.5) * 0.12,
          2.32,
          76.08 + (Math.random() - 0.5) * 0.12,
          0.22 + Math.random() * 0.14,
          0.72 + Math.random() * 0.22,
          0.08 + Math.random() * 0.1,
          2.8,
          0.28,
          0.95
        );
      } else {
        const h = this.houses[Math.floor(Math.random() * this.houses.length)]!;
        this.spawnSprite(
          this.smokePool,
          h.chimneyTop.x + (Math.random() - 0.5) * 0.14,
          h.chimneyTop.y,
          h.chimneyTop.z + (Math.random() - 0.5) * 0.14,
          0.24 + Math.random() * 0.14,
          0.65 + Math.random() * 0.25,
          0.1 + Math.random() * 0.12,
          3.2 + Math.random() * 1.4,
          0.34,
          1.18
        );
      }
    }

    this.steamTimer -= dt;
    if (this.steamTimer <= 0) {
      this.steamTimer = 0.45;
      this.spawnSprite(
        this.steamPool,
        14.5 + (Math.random() - 0.5) * 0.18,
        1.04,
        73.5 + (Math.random() - 0.5) * 0.18,
        (Math.random() - 0.5) * 0.12,
        0.48 + Math.random() * 0.18,
        (Math.random() - 0.5) * 0.1,
        1.9,
        0.22,
        0.64
      );
    }

    this.noteTimer -= dt;
    if (this.noteTimer <= 0) {
      this.noteTimer = 2.5 + Math.random() * 1.6;
      this.spawnSprite(
        this.notePool,
        24.2 + (Math.random() - 0.5) * 0.8,
        1.9,
        68.3,
        (Math.random() - 0.5) * 0.14,
        0.55,
        0.12,
        2.1,
        0.32,
        0.44
      );
    }

    this.stepSpritePool(this.smokePool, dt, 0.22);
    this.stepSpritePool(this.steamPool, dt, 0.18);
    this.stepSpritePool(this.notePool, dt, 0.35);

    this.leafTimer -= dt;
    if (this.leafTimer <= 0) {
      this.leafTimer = 0.55 + Math.random() * 0.45;
      if (Math.random() < 0.3) {
        let bf: InstancedParticle | null = null;
        for (let i = 0; i < BUTTERFLY_CAP; i++) {
          if (!this.butterflyPool[i]!.active) {
            bf = this.butterflyPool[i]!;
            break;
          }
        }
        if (bf) {
          bf.active = true;
          bf.x = 5 + Math.random() * 19;
          bf.y = 0.85 + Math.random() * 1.3;
          bf.z = 61 + Math.random() * 15;
          bf.vx = (Math.random() - 0.5) * 0.55;
          bf.vy = (Math.random() - 0.5) * 0.14;
          bf.vz = (Math.random() - 0.5) * 0.4;
          bf.life = 3.8 + Math.random() * 2.0;
          bf.maxLife = bf.life;
          bf.scale = 1.0;
        }
      } else {
        let lf: InstancedParticle | null = null;
        for (let i = 0; i < LEAF_CAP; i++) {
          if (!this.leafPool[i]!.active) {
            lf = this.leafPool[i]!;
            break;
          }
        }
        if (lf) {
          lf.active = true;
          lf.x = 3 + Math.random() * 22;
          lf.y = 3.2 + Math.random() * 2.2;
          lf.z = 58 + Math.random() * 18;
          lf.vx = 0.42 + Math.random() * 0.28;
          lf.vy = -(0.35 + Math.random() * 0.25);
          lf.vz = 0.2 + Math.random() * 0.18;
          lf.life = 4.2 + Math.random() * 1.8;
          lf.maxLife = lf.life;
          lf.scale = 0.9 + Math.random() * 0.45;
        }
      }
    }

    let leafDirty = false;
    for (let i = 0; i < LEAF_CAP; i++) {
      const l = this.leafPool[i]!;
      if (!l.active) continue;
      l.life -= dt;
      if (l.life <= 0 || l.y <= 0.04) {
        l.active = false;
        this.tmpMat.makeTranslation(0, -100, 0);
        this.leafMesh.setMatrixAt(i, this.tmpMat);
        leafDirty = true;
        continue;
      }
      l.x += (l.vx + Math.sin(this.tAnim * 2.4 + l.phase) * 0.28) * dt;
      l.y += l.vy * dt;
      l.z += l.vz * dt;
      this.tmpVec.set(l.x, l.y, l.z);
      this.tmpEuler.set(this.tAnim * 1.9 + l.phase, this.tAnim * 1.4 + l.phase, this.tAnim * 2.3);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(l.scale);
      this.tmpMat.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.leafMesh.setMatrixAt(i, this.tmpMat);
      leafDirty = true;
    }
    if (leafDirty) this.leafMesh.instanceMatrix.needsUpdate = true;

    let bfDirty = false;
    for (let i = 0; i < BUTTERFLY_CAP; i++) {
      const b = this.butterflyPool[i]!;
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        this.tmpMat.makeTranslation(0, -100, 0);
        this.butterflyMesh.setMatrixAt(i * 2, this.tmpMat);
        this.butterflyMesh.setMatrixAt(i * 2 + 1, this.tmpMat);
        bfDirty = true;
        continue;
      }
      b.x += (b.vx + Math.sin(this.tAnim * 3.8 + b.phase) * 0.42) * dt;
      b.y += (b.vy + Math.sin(this.tAnim * 6.0 + b.phase) * 0.22) * dt;
      b.z += (b.vz + Math.cos(this.tAnim * 4.5 + b.phase) * 0.34) * dt;
      const flap = Math.sin(this.tAnim * 20 + b.phase) * 0.95;

      this.tmpVec.set(b.x, b.y, b.z);
      this.tmpEuler.set(0.3, this.tAnim * 0.8 + b.phase, flap);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(b.scale);
      this.tmpMat.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.butterflyMesh.setMatrixAt(i * 2, this.tmpMat);

      this.tmpEuler.set(0.3, this.tAnim * 0.8 + b.phase + Math.PI, -flap);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpMat.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.butterflyMesh.setMatrixAt(i * 2 + 1, this.tmpMat);
      bfDirty = true;
    }
    if (bfDirty) this.butterflyMesh.instanceMatrix.needsUpdate = true;
  }

  private stepSpritePool(pool: PuffParticle[], dt: number, driftAmp: number): void {
    for (const p of pool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const u = p.age / p.maxAge;
      p.sprite.position.x += (p.vx + Math.sin(this.tAnim * 1.8 + p.phase) * driftAmp) * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const sc = p.startScale + (p.endScale - p.startScale) * u;
      p.sprite.scale.setScalar(sc);
      p.mat.opacity = Math.sin(u * Math.PI) * p.baseOpacity;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    disposeObject3D(this.group);
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;
    this.group.clear();
  }
}
