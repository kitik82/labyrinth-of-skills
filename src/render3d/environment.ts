import * as THREE from 'three';
import type { FloorTile, GameState, MapLight, SectorId, TileDecorKind, TileKind } from '../core/types/index.ts';
import type { RealtimeState } from '../core/realtime/types.ts';
import type { PBRTextureBank, PBRTextureKey } from './textures.ts';
import { applyEnvironmentStylized } from './stylizedShader.ts';
import { disposeObject3D, hash2d } from './types.ts';

export interface EnvLightDef {
  x: number;
  y: number;
  color: string;
  intensity: number;
  distance: number;
  flicker: number;
  kind: string;
}

const WALL_HEIGHT = 2.4;
const WALL_CAP_H = 0.17;
const CUTAWAY_SCALE_MIN = 0.24;
const PILLAR_CUTAWAY_MIN = 0.52;

const WATER_VERTEX_SHADER = /* glsl */ `
  attribute float aDepth;
  attribute float aShore;

  uniform float uTime;

  varying vec3 vWorldPos;
  varying float vDepth;
  varying float vShore;
  varying float vWaveH;

  #include <fog_pars_vertex>

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float distCenter = length(wp.xz - vec2(43.0, 12.5));
    float ripple1 = sin(wp.x * 3.1 + uTime * 2.1) * cos(wp.z * 2.7 - uTime * 1.65) * 0.014;
    float ripple2 = sin(distCenter * 4.8 - uTime * 2.6) * 0.012 * (0.4 + aDepth * 0.6);
    float ripple3 = cos((wp.x - wp.z) * 5.2 + uTime * 2.9) * 0.007;
    float h = (ripple1 + ripple2 + ripple3) * (0.35 + aShore * 0.65);
    wp.y += h;

    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;

    vWorldPos = wp.xyz;
    vDepth = aDepth;
    vShore = aShore;
    vWaveH = h;

    #include <fog_vertex>
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;

  varying vec3 vWorldPos;
  varying float vDepth;
  varying float vShore;
  varying float vWaveH;

  #include <fog_pars_fragment>

  float wavePattern(vec2 p, float t) {
    float a = sin(p.x * 3.4 + t * 1.1 + sin(p.y * 2.9 - t * 0.85));
    float b = cos(p.y * 3.8 - t * 0.95 + cos(p.x * 2.6 + t * 1.25));
    float c = sin((p.x + p.y) * 2.4 + t * 0.7);
    return (a + b + c) / 3.0;
  }

  float causticLayer(vec2 p, float t) {
    float n1 = wavePattern(p * 1.55, t * 1.2);
    float n2 = wavePattern(p * 2.35 + vec2(3.7, -2.1), -t * 1.05);
    float ridge = 1.0 - abs(n1 + n2) * 0.72;
    return pow(clamp(ridge, 0.0, 1.0), 4.0);
  }

  void main() {
    vec2 uv = vWorldPos.xz;
    float c1 = causticLayer(uv, uTime);
    float c2 = causticLayer(uv * 1.32 + vec2(-1.4, 2.8), uTime * 0.85 + 2.0);
    float caustics = clamp(c1 * 0.65 + c2 * 0.55, 0.0, 1.0);

    vec3 shallowCol = vec3(0.08, 0.58, 0.56);
    vec3 midCol = vec3(0.05, 0.44, 0.50);
    vec3 deepCol = vec3(0.03, 0.28, 0.36);

    float depthMix = smoothstep(0.0, 0.55, vShore) * 0.5 + vDepth * 0.5;
    vec3 baseCol = mix(shallowCol, midCol, smoothstep(0.0, 0.5, depthMix));
    baseCol = mix(baseCol, deepCol, smoothstep(0.45, 1.0, vDepth));

    // Subsurface emerald-turquoise glow radiating from the dive center
    float distCenter = length(uv - vec2(42.75, 12.5));
    float heartPulse = 0.82 + 0.18 * sin(uTime * 2.4);
    float heartGlow = exp(-distCenter * distCenter * 0.42) * heartPulse;

    // Gentle concentric dive ring shimmer
    float ringWave = smoothstep(0.08, 0.0, abs(fract(distCenter * 0.42 - uTime * 0.28) - 0.5) - 0.34);
    ringWave *= exp(-distCenter * 0.35);

    // Shoreline foam edge
    float foamNoise = 0.5 + 0.5 * wavePattern(uv * 3.8, uTime * 1.6);
    float foamBand = (1.0 - smoothstep(0.02, 0.34, vShore)) * (0.55 + 0.45 * foamNoise);

    vec3 col = baseCol;
    col += vec3(0.24, 0.98, 0.88) * caustics * (0.36 + vDepth * 0.35);
    // Selective HDR glow in deep oasis core so UnrealBloomPass picks it up gracefully
    col += vec3(0.20, 1.25, 1.08) * heartGlow * 0.72;
    col += vec3(0.32, 1.12, 1.00) * ringWave * 0.28;
    col += vec3(0.75, 0.98, 0.95) * foamBand * 0.55;
    col += vec3(0.18, 0.55, 0.58) * max(0.0, vWaveH * 9.0);

    float alpha = mix(0.76, 0.93, clamp(vShore * 0.5 + vDepth * 0.5 + foamBand * 0.25, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);

    #include <fog_fragment>
  }
`;

const SHAFT_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SHAFT_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec3 vDir = normalize(vViewPos);
    float edgeFade = pow(abs(dot(vNormalView, vDir)), 1.65);
    float bottomFade = smoothstep(0.0, 0.16, vUv.y);
    float topFade = 1.0 - smoothstep(0.45, 1.0, vUv.y);
    float streak = 0.72 + 0.28 * sin(vUv.x * 18.84 + uTime * 0.45 + vUv.y * 4.0);
    float pulse = 0.85 + 0.15 * sin(uTime * 1.35 + vUv.y * 2.5);
    float alpha = edgeFade * bottomFade * topFade * streak * pulse * uOpacity;
    gl_FragColor = vec4(uColor * (0.9 + 0.4 * pulse), alpha);
  }
`;

interface InstancedRef {
  mesh: THREE.InstancedMesh;
  index: number;
  baseColor: THREE.Color;
  basePos?: THREE.Vector3;
  baseQuat?: THREE.Quaternion;
  baseScale?: THREE.Vector3;
  hidden?: boolean;
}

interface QuoinRef {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  z: number;
  quat: THREE.Quaternion;
  sx: number;
  sy: number;
  sz: number;
}

interface CutawayEntry {
  tx: number;
  ty: number;
  bodyMesh: THREE.InstancedMesh;
  bodyIndex: number;
  capMesh: THREE.InstancedMesh | null;
  capIndex: number;
  slitMesh: THREE.InstancedMesh | null;
  slitIndices: number[];
  quoinRefs: QuoinRef[];
  isPillar: boolean;
  isSecretWall: boolean;
  hidden: boolean;
  curScale: number;
  targetScale: number;
  baseColor: THREE.Color;
}

interface DoorAnim {
  tx: number;
  ty: number;
  group: THREE.Group;
  kind: 'door_wood' | 'door_iron' | 'door_shortcut' | 'door_boss';
  pivotA: THREE.Object3D;
  portcullis: THREE.Object3D | null;
  sealMat: THREE.MeshStandardMaterial | null;
  bossSide: -1 | 0 | 1;
  openProgress: number; // 0 closed, 1 open
}

interface LeverAnim {
  tx: number;
  ty: number;
  group: THREE.Group;
  handlePivot: THREE.Object3D;
  gemMat: THREE.MeshStandardMaterial;
  onProgress: number;
}

interface ChestAnim {
  tx: number;
  ty: number;
  group: THREE.Group;
  lidPivot: THREE.Object3D;
  gleamMesh: THREE.Mesh;
  openProgress: number;
}

interface TrapAnim {
  tx: number;
  ty: number;
  key: string;
  kind: 'spike_trap' | 'pressure_plate' | 'poison_vent' | 'flame_jet' | 'snare_trap';
  group: THREE.Group;
  partA: THREE.Object3D | null;
  partB: THREE.Object3D | null;
  glowMat: THREE.MeshStandardMaterial | null;
  extraMesh: THREE.Mesh | null;
  animVal: number;
}

interface FlameAnim {
  group: THREE.Object3D;
  tongueA: THREE.Mesh;
  tongueB: THREE.Mesh;
  emberMat: THREE.MeshStandardMaterial;
  phase: number;
  baseScale: number;
  isCampfire: boolean;
}

interface NoteAnim {
  group: THREE.Group;
  scroll: THREE.Object3D;
  haloMat: THREE.MeshBasicMaterial;
  baseY: number;
  phase: number;
}

interface MuralAnim {
  mat: THREE.MeshStandardMaterial;
  phase: number;
}

interface PoolAlloc {
  count: number;
  items: Array<{
    tx: number;
    ty: number;
    pos: THREE.Vector3;
    quat: THREE.Quaternion;
    scale: THREE.Vector3;
    color: THREE.Color;
    hidden?: boolean;
  }>;
}

function makePool(): PoolAlloc {
  return { count: 0, items: [] };
}

function pushPool(
  pool: PoolAlloc,
  tx: number,
  ty: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  colorHexOrObj: THREE.Color,
  hidden = false
): number {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  const idx = pool.items.length;
  pool.items.push({
    tx,
    ty,
    pos: new THREE.Vector3(x, y, z),
    quat: q,
    scale: new THREE.Vector3(sx, sy, sz),
    color: colorHexOrObj.clone(),
    hidden,
  });
  pool.count = pool.items.length;
  return idx;
}

function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const expanded: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  for (const raw of geos) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    totalVerts += pos.count;
    expanded.push(g);
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of expanded) {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const n = pos.count;
    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    uvs.set(uv.array as Float32Array, offset * 2);
    offset += n;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Blends vertex normals radially outward (with slight upward bias) from a crown center
 * so overlapping foliage lobes shade like lush hand-painted Ravenswatch tree crowns
 * instead of faceted polygons.
 */
function softenCanopyNormals(
  geo: THREE.BufferGeometry,
  cx: number,
  cy: number,
  cz: number,
  blend = 0.82,
  upBias = 0.36
): void {
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const tmpN = new THREE.Vector3();
  const rad = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    rad.set(px - cx, py - cy + upBias, pz - cz);
    if (rad.lengthSq() > 0.0001) rad.normalize();
    else rad.set(0, 1, 0);
    tmpN.set(norm.getX(i), norm.getY(i), norm.getZ(i)).lerp(rad, blend).normalize();
    norm.setXYZ(i, tmpN.x, tmpN.y, tmpN.z);
  }
  norm.needsUpdate = true;
}

/** Builds a lofted ring geometry with chamfered corners (used for gothic walls & caps). */
function buildChamferedPrism(
  rings: Array<{ half: number; chamfer: number; y: number; v: number }>
): THREE.BufferGeometry {
  const mkProfile = (half: number, c: number): Array<[number, number]> => {
    const s = Math.max(0.01, half - c);
    return [
      [-s, half],
      [s, half],
      [half, s],
      [half, -s],
      [s, -half],
      [-s, -half],
      [-half, -s],
      [-half, s],
    ];
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const sides = 8;

  for (let r = 0; r < rings.length - 1; r++) {
    const lo = rings[r]!;
    const hi = rings[r + 1]!;
    const pLo = mkProfile(lo.half, lo.chamfer);
    const pHi = mkProfile(hi.half, hi.chamfer);

    let accU = 0;
    for (let i = 0; i < sides; i++) {
      const ni = (i + 1) % sides;
      const a0 = pLo[i]!;
      const b0 = pLo[ni]!;
      const a1 = pHi[i]!;
      const b1 = pHi[ni]!;
      const segLen = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
      const u0 = accU * 0.85;
      const u1 = (accU + segLen) * 0.85;
      accU += segLen;

      // Quad (a0 -> b0 -> b1, a0 -> b1 -> a1), outward CCW winding
      pos.push(a0[0], lo.y, a0[1], b0[0], lo.y, b0[1], b1[0], hi.y, b1[1]);
      uv.push(u0, lo.v, u1, lo.v, u1, hi.v);

      pos.push(a0[0], lo.y, a0[1], b1[0], hi.y, b1[1], a1[0], hi.y, a1[1]);
      uv.push(u0, lo.v, u1, hi.v, u0, hi.v);
    }
  }

  // Top cap (CCW looking from +Y so normal points upward +Y)
  const top = rings[rings.length - 1]!;
  const pTop = mkProfile(top.half, top.chamfer);
  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    const a = pTop[i]!;
    const b = pTop[ni]!;
    pos.push(0, top.y, 0, a[0], top.y, a[1], b[0], top.y, b[1]);
    uv.push(0.5, 0.5, a[0] * 0.5 + 0.5, a[1] * 0.5 + 0.5, b[0] * 0.5 + 0.5, b[1] * 0.5 + 0.5);
  }

  // Bottom cap (CCW looking from -Y so normal points downward -Y)
  const bot = rings[0]!;
  const pBot = mkProfile(bot.half, bot.chamfer);
  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    const a = pBot[i]!;
    const b = pBot[ni]!;
    pos.push(0, bot.y, 0, b[0], bot.y, b[1], a[0], bot.y, a[1]);
    uv.push(0.5, 0.5, b[0] * 0.5 + 0.5, b[1] * 0.5 + 0.5, a[0] * 0.5 + 0.5, a[1] * 0.5 + 0.5);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function mapLightColor(kind: MapLight['color']): { color: string; intensity: number; flicker: number; mult: number } {
  switch (kind) {
    case 'village':
      return { color: '#ffb85c', intensity: 1.85, flicker: 0.08, mult: 1.65 };
    case 'torch':
      return { color: '#ff9340', intensity: 2.15, flicker: 0.22, mult: 1.75 };
    case 'brazier':
      return { color: '#ff7b2a', intensity: 2.75, flicker: 0.26, mult: 1.9 };
    case 'forge':
      return { color: '#ff5b1f', intensity: 3.1, flicker: 0.30, mult: 2.0 };
    case 'spring':
      return { color: '#3ee8d2', intensity: 2.55, flicker: 0.09, mult: 2.0 };
    case 'mural':
      return { color: '#c2a5ff', intensity: 1.95, flicker: 0.10, mult: 1.75 };
    case 'boss':
      return { color: '#ff463c', intensity: 2.55, flicker: 0.18, mult: 1.85 };
    case 'crimson_altar':
      return { color: '#e63a4c', intensity: 2.4, flicker: 0.14, mult: 1.8 };
    case 'arcane':
      return { color: '#7098ff', intensity: 2.2, flicker: 0.12, mult: 1.75 };
    case 'miasma':
      return { color: '#7cd94f', intensity: 1.8, flicker: 0.16, mult: 1.65 };
    case 'banner':
      return { color: '#f2784b', intensity: 1.8, flicker: 0.14, mult: 1.6 };
    case 'ember':
      return { color: '#ff6c2b', intensity: 2.2, flicker: 0.24, mult: 1.7 };
    case 'balthazar':
      return { color: '#ff5630', intensity: 2.6, flicker: 0.16, mult: 1.9 };
    case 'blood_gold':
      return { color: '#ffaa44', intensity: 2.4, flicker: 0.15, mult: 1.8 };
    default:
      return { color: '#ff9c4a', intensity: 2.0, flicker: 0.18, mult: 1.7 };
  }
}

function getFloorKeyForSector(sector: SectorId): 'stone_floor' | 'warren_floor' | 'grass' {
  if (sector === 'deep_warrens') return 'warren_floor';
  if (sector === 'village' || sector === 'life_spring') return 'grass';
  return 'stone_floor';
}

function isWallLike(kind: TileKind): boolean {
  return kind === 'wall' || kind === 'secret_wall' || kind === 'mural_wall' || kind === 'arrow_slit_wall';
}

function isWaterKind(kind: TileKind): boolean {
  return kind === 'water_shallow' || kind === 'water_deep';
}

function isTrapKind(kind: TileKind): boolean {
  return (
    kind === 'spike_trap' ||
    kind === 'pressure_plate' ||
    kind === 'poison_vent' ||
    kind === 'flame_jet' ||
    kind === 'snare_trap'
  );
}

/** Deterministic smooth 2D height undulation for organic ground vertices (zero cracks on shared edges). */
function organicGroundHeight(wx: number, wz: number): number {
  const n1 = Math.sin(wx * 0.72 + wz * 0.34) * Math.cos(wz * 0.68 - wx * 0.29);
  const n2 = Math.sin(wx * 1.48 - wz * 1.22) * 0.45;
  return (n1 + n2) * 0.019;
}

export class Environment3D {
  readonly group: THREE.Group;
  readonly dynamicLights: EnvLightDef[] = [];

  private textures: PBRTextureBank;
  private width = 0;
  private height = 0;
  private elapsed = 0;

  private waterMaterial: THREE.ShaderMaterial | null = null;
  private foliageUniforms = { uTime: { value: 0 } };
  private shaftUniformsList: Array<{ uTime: { value: number }; uOpacity: { value: number }; uColor: { value: THREE.Color } }> = [];

  // Continuous splat-blended terrain state
  private splatAData: Uint8Array = new Uint8Array(0);
  private splatBData: Uint8Array = new Uint8Array(0);
  private splatATex: THREE.DataTexture | null = null;
  private splatBTex: THREE.DataTexture | null = null;
  private splatDirtyA = false;
  private splatDirtyB = false;

  private tileRefs: Array<InstancedRef[]> = [];
  private lastTileKinds: TileKind[] = [];
  private lastTileLooted: Uint8Array = new Uint8Array(0);
  private lastTileInspected: Uint8Array = new Uint8Array(0);
  private lastTileVisCode: Uint8Array = new Uint8Array(0);

  private cutawayEntries: CutawayEntry[] = [];
  private cutawayByTile: Int32Array = new Int32Array(0);
  private activeCutSet = new Set<number>();

  private crateRefs = new Map<number, InstancedRef[]>();
  private oilBarrelRefs = new Map<number, InstancedRef[]>();
  private rubbleReservePool: { mesh: THREE.InstancedMesh; used: number; max: number } | null = null;
  private rubblePlacedKeys = new Set<number>();

  private doors: DoorAnim[] = [];
  private levers: LeverAnim[] = [];
  private chests: ChestAnim[] = [];
  private traps: TrapAnim[] = [];
  private flames: FlameAnim[] = [];
  private notes: NoteAnim[] = [];
  private murals: MuralAnim[] = [];
  private springRingMat: THREE.MeshBasicMaterial | null = null;
  private stairRuneMat: THREE.MeshStandardMaterial | null = null;
  private underBedMesh: THREE.Mesh | null = null;

  private villageAdjacentWall: Uint8Array = new Uint8Array(0);
  private dirtyMeshes = new Set<THREE.InstancedMesh>();
  private dirtyMatrixMeshes = new Set<THREE.InstancedMesh>();
  private built = false;

  private readonly pbrMatCache = new Map<string, THREE.MeshStandardMaterial>();

  // Reusable scratch objects (zero per-frame allocations)
  private readonly _mat4 = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _color = new THREE.Color();
  private readonly _euler = new THREE.Euler();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _playerWorld = new THREE.Vector3();

  constructor(core: GameState, textures: PBRTextureBank) {
    this.group = new THREE.Group();
    this.group.name = 'Environment3D';
    this.textures = textures;
    this.rebuild(core);
  }

  private getPbrMaterial(
    key: PBRTextureKey,
    opts: {
      repeatX?: number;
      repeatY?: number;
      roughness?: number;
      metalness?: number;
      normalScale?: number;
      color?: string | number;
      emissive?: string | number;
      emissiveIntensity?: number;
      side?: THREE.Side;
      sway?: boolean;
      vertexColors?: boolean;
      rimStrength?: number;
      rimColor?: THREE.ColorRepresentation;
      groundAoHeight?: number;
      macroScale?: number;
    } = {}
  ): THREE.MeshStandardMaterial {
    const cacheKey = `${key}|${opts.repeatX ?? 1}|${opts.repeatY ?? 1}|${opts.roughness ?? 1}|${opts.metalness ?? 0}|${opts.normalScale ?? 1}|${opts.color ?? ''}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? 0}|${opts.side ?? 0}|${opts.sway ? 1 : 0}|${opts.vertexColors ? 1 : 0}|${opts.rimStrength ?? -1}|${opts.groundAoHeight ?? -1}|${opts.macroScale ?? -1}`;
    const cached = this.pbrMatCache.get(cacheKey);
    if (cached) return cached;

    const tex = this.textures.get(key, opts.repeatX ?? 1, opts.repeatY ?? 1);
    const mat = new THREE.MeshStandardMaterial({
      color: opts.color ?? 0xffffff,
      map: tex.map,
      normalMap: tex.normalMap,
      roughnessMap: tex.roughnessMap,
      ...(tex.emissiveMap ? { emissiveMap: tex.emissiveMap } : {}),
      roughness: opts.roughness ?? 1.0,
      metalness: opts.metalness ?? 0.0,
      normalScale: new THREE.Vector2(opts.normalScale ?? 1.0, opts.normalScale ?? 1.0),
      emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      side: opts.side ?? THREE.FrontSide,
      vertexColors: opts.vertexColors ?? false,
    });

    if (opts.sway) {
      const uniforms = this.foliageUniforms;
      mat.customProgramCacheKey = () => 'env-foliage-sway-v2';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uniforms.uTime;
        shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float swayPhase = float(gl_InstanceID) * 1.73;
          #ifdef USE_INSTANCING
            swayPhase += instanceMatrix[3].x * 0.41 + instanceMatrix[3].z * 0.57;
          #endif
          float swayWeight = clamp(position.y * 0.48, 0.0, 1.35);
          transformed.x += sin(uTime * 1.45 + swayPhase) * 0.052 * swayWeight;
          transformed.z += cos(uTime * 1.12 + swayPhase * 1.25) * 0.036 * swayWeight;`
        );
      };
    }

    // Apply Ravenswatch gouache/indigo-shadow/rim stylized shading (chains safely onto sway hook!)
    const isFoliage = key === 'foliage';
    applyEnvironmentStylized(mat, {
      rimColor: opts.rimColor ?? (isFoliage ? 0x98c9a8 : 0x7ea4d4),
      rimStrength: opts.rimStrength ?? (isFoliage ? 0.16 : 0.12),
      rimPower: isFoliage ? 2.4 : 2.9,
      painterlyBands: isFoliage ? 0.46 : 0.42,
      shadowTint: isFoliage ? 0x102232 : 0x131d34,
      shadowTintStrength: 0.34,
      macroScale: opts.macroScale ?? (key === 'wall' || key === 'wall_top' || key === 'foliage' ? 0.15 : 0.12),
      macroStrength: isFoliage ? 0.14 : 0.11,
      groundAoHeight: opts.groundAoHeight ?? (isFoliage ? 0.0 : 0.46),
      groundAoStrength: 0.28,
      cacheKeyTag: opts.sway ? `env-sway-${key}` : `env-${key}`,
    });

    this.pbrMatCache.set(cacheKey, mat);
    return mat;
  }

  private clearWorld(): void {
    disposeObject3D(this.group);
    this.pbrMatCache.clear();
    if (this.splatATex) {
      this.splatATex.dispose();
      this.splatATex = null;
    }
    if (this.splatBTex) {
      this.splatBTex.dispose();
      this.splatBTex = null;
    }
    while (this.group.children.length > 0) {
      const c = this.group.children[0];
      if (c) this.group.remove(c);
    }
    this.dynamicLights.length = 0;
    this.shaftUniformsList.length = 0;
    this.tileRefs = [];
    this.cutawayEntries = [];
    this.activeCutSet.clear();
    this.crateRefs.clear();
    this.oilBarrelRefs.clear();
    this.rubbleReservePool = null;
    this.rubblePlacedKeys.clear();
    this.doors = [];
    this.levers = [];
    this.chests = [];
    this.traps = [];
    this.flames = [];
    this.notes = [];
    this.murals = [];
    this.springRingMat = null;
    this.stairRuneMat = null;
    this.waterMaterial = null;
    this.underBedMesh = null;
    this.dirtyMeshes.clear();
    this.dirtyMatrixMeshes.clear();
    this.splatDirtyA = false;
    this.splatDirtyB = false;
    this.built = false;
  }

  reset(core: GameState): void {
    this.elapsed = 0;
    this.rebuild(core);
  }

  rebuild(core: GameState): void {
    this.clearWorld();

    const W = core.width;
    const H = core.height;
    this.width = W;
    this.height = H;
    const total = W * H;

    this.tileRefs = Array.from({ length: total }, () => []);
    this.lastTileKinds = new Array<TileKind>(total);
    this.lastTileLooted = new Uint8Array(total);
    this.lastTileInspected = new Uint8Array(total);
    this.lastTileVisCode = new Uint8Array(total);
    this.cutawayByTile = new Int32Array(total).fill(-1);
    this.villageAdjacentWall = new Uint8Array(total);
    this.splatAData = new Uint8Array(total * 4);
    this.splatBData = new Uint8Array(total * 4);

    const tileAt = (x: number, y: number): FloorTile | null => {
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      return core.tiles[y]?.[x] ?? null;
    };

    // Precompute village-bordering walls so twilight cliffs stay softly visible from the meadow
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = tileAt(x, y);
        if (!t) continue;
        this.lastTileKinds[y * W + x] = t.kind;
        this.lastTileLooted[y * W + x] = t.containerLooted ? 1 : 0;
        this.lastTileInspected[y * W + x] = t.inspected ? 1 : 0;
        if (isWallLike(t.kind)) {
          let nearVillage = false;
          for (let dy = -1; dy <= 1 && !nearVillage; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nb = tileAt(x + dx, y + dy);
              if (nb && nb.sector === 'village') {
                nearVillage = true;
                break;
              }
            }
          }
          if (nearVillage) this.villageAdjacentWall[y * W + x] = 1;
        }
      }
    }

    // Populate dynamicLights from core.lights
    for (const l of core.lights) {
      const cfg = mapLightColor(l.color);
      this.dynamicLights.push({
        x: l.x + 0.5,
        y: l.y + 0.5,
        color: cfg.color,
        intensity: cfg.intensity,
        distance: Math.max(4.5, l.radius * cfg.mult),
        flicker: cfg.flicker,
        kind: l.color,
      });
    }

    // Dark subterranean bed beneath cutaway walls, stairs, and water basin edges
    const bedGeo = new THREE.PlaneGeometry(W + 12, H + 12);
    bedGeo.rotateX(-Math.PI / 2);
    const bedMat = new THREE.MeshStandardMaterial({
      color: 0x090a10,
      roughness: 1.0,
      metalness: 0.0,
    });
    const underBed = new THREE.Mesh(bedGeo, bedMat);
    underBed.position.set(W * 0.5, -0.15, H * 0.5);
    underBed.receiveShadow = true;
    this.underBedMesh = underBed;
    this.group.add(underBed);

    // -----------------------------------------------------------------
    // 1. Build Unified Organic Splat-Blended Terrain Mesh + DataTextures
    // -----------------------------------------------------------------
    this.buildTerrainSplat(core, tileAt);

    // Instance pools
    const pHousePad = makePool();
    const pWaterBasin = makePool();
    const pSpringCoping = makePool();

    const pWallBody = makePool();
    const pWallCap = makePool();
    const pArrowSlit = makePool();
    const pPillar = makePool();
    const pWallQuoin = makePool();
    const pCliffBoulder = makePool();
    const pMossBoulder = makePool();

    const pOakTrunk = makePool();
    const pOakCanopy = makePool();
    const pPineTrunk = makePool();
    const pPineCanopy = makePool();
    const pBush = makePool();
    const pBerries = makePool();

    // Organic ground foliage & flagstone scatter pools
    const pGrassTuft = makePool();
    const pFern = makePool();
    const pFlagstone = makePool();
    const pPebble = makePool();

    const pFencePost = makePool();
    const pFenceRail = makePool();
    const pLanternBody = makePool();
    const pLanternGlow = makePool();

    const pCrate = makePool();
    const pOilBarrelWood = makePool();
    const pOilBarrelBand = makePool();
    const pOilBarrelCap = makePool();
    const pRubble = makePool();

    // Decor pools
    const pDecBarrel = makePool();
    const pDecFlowers = makePool();
    const pDecMoss = makePool();
    const pDecBones = makePool();
    const pDecCracks = makePool();
    const pDecRubbleSmall = makePool();

    interface WallMeta {
      tx: number;
      ty: number;
      bodyIdx: number;
      capIdx: number;
      slitIdxs: number[];
      quoinIdxs: Array<{ index: number; x: number; z: number; rotY: number }>;
      isPillar: boolean;
      isSecretWall: boolean;
      baseColor: THREE.Color;
    }
    const wallMetas: WallMeta[] = [];
    const crateIndices: Array<{ idx: number; poolIdx: number; baseColor: THREE.Color }> = [];
    const oilIndices: Array<{ idx: number; wIdx: number; bIdx: number; cIdx: number; baseColor: THREE.Color }> = [];

    const isExposedSolid = (x: number, y: number): boolean => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nb = tileAt(x + dx, y + dy);
          if (nb && nb.kind !== 'wall' && nb.kind !== 'void') {
            return true;
          }
        }
      }
      return false;
    };

    // Never place telltale corner quoins or cliff boulders near a secret_wall!
    const nearSecretWall = (x: number, y: number): boolean => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (tileAt(x + dx, y + dy)?.kind === 'secret_wall') return true;
        }
      }
      return false;
    };

    const isClearForGroundScatter = (t: FloorTile, x: number, y: number): boolean => {
      if (t.noteTitle || t.noteText || isTrapKind(t.kind)) return false;
      if (x === 10 && y === 65) return false; // player spawn clear
      if (x === 16 && y === 58) return false; // gatekeeper
      if (x === 16 && y === 57) return false; // cave entrance approach
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
        const nb = tileAt(x + dx, y + dy);
        if (!nb) continue;
        if (nb.kind.startsWith('door_') || nb.kind === 'stairs_down' || nb.kind === 'cave_mouth' || isTrapKind(nb.kind)) {
          return false;
        }
      }
      return true;
    };

    const tmpCol = new THREE.Color();
    const waterTiles: Array<{ x: number; y: number; deep: boolean }> = [];

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = tileAt(x, y);
        if (!t || t.kind === 'void') continue;
        const flatIdx = y * W + x;
        const k = t.kind;

        // -------------------------------------------------------------
        // 1. Flat House Pad & Water Basin (All regular floors use terrain mesh!)
        // -------------------------------------------------------------
        if (k === 'house_wall') {
          // Strictly <= y=0.01 so town3d.ts has completely clear space above y=0.02!
          const l = 0.88 + hash2d(x, y, 11) * 0.14;
          tmpCol.setRGB(l * 0.96, l * 0.92, l * 0.86);
          pushPool(pHousePad, x, y, x + 0.5, -0.055, y + 0.5, 0, 0, 0, 1.004, 1, 1.004, tmpCol);
        } else if (k === 'water_shallow' || k === 'water_deep') {
          const deep = k === 'water_deep';
          waterTiles.push({ x, y, deep });
          tmpCol.setRGB(deep ? 0.16 : 0.30, deep ? 0.36 : 0.48, deep ? 0.42 : 0.50);
          const bedTopY = deep ? -0.78 : -0.34;
          pushPool(pWaterBasin, x, y, x + 0.5, bedTopY - 0.08, y + 0.5, 0, 0, 0, 1.02, 1, 1.02, tmpCol);

          // Sculpted rounded limestone coping stones framing the Life Spring pool
          const rimCol = new THREE.Color(0x9cb4ac);
          for (const [dx, dy, ry] of [
            [0, -1, 0],
            [0, 1, 0],
            [-1, 0, Math.PI * 0.5],
            [1, 0, Math.PI * 0.5],
          ] as const) {
            const nb = tileAt(x + dx, y + dy);
            if (!nb || !isWaterKind(nb.kind)) {
              const jitter = (hash2d(x, y, dx * 7 + dy * 13) - 0.5) * 0.04;
              pushPool(
                pSpringCoping,
                x,
                y,
                x + 0.5 + dx * 0.48,
                -0.02 + jitter * 0.35,
                y + 0.5 + dy * 0.48,
                0,
                ry + jitter * 0.8,
                0,
                1.08,
                0.92 + jitter,
                0.26,
                rimCol
              );
            }
          }
        }

        // -------------------------------------------------------------
        // 2. Sculpted Organic Ground Foliage & Beveled Flagstone Scatter
        // -------------------------------------------------------------
        if ((k === 'grass' || k === 'bush' || k === 'tree' || k === 'fence') && isClearForGroundScatter(t, x, y)) {
          const nearPath =
            tileAt(x + 1, y)?.kind === 'dirt_path' ||
            tileAt(x - 1, y)?.kind === 'dirt_path' ||
            tileAt(x, y + 1)?.kind === 'dirt_path' ||
            tileAt(x, y - 1)?.kind === 'dirt_path' ||
            tileAt(x + 1, y)?.kind === 'cobble' ||
            tileAt(x - 1, y)?.kind === 'cobble' ||
            tileAt(x, y + 1)?.kind === 'cobble' ||
            tileAt(x, y - 1)?.kind === 'cobble';
          const nearTree =
            k === 'tree' ||
            k === 'bush' ||
            tileAt(x + 1, y)?.kind === 'tree' ||
            tileAt(x - 1, y)?.kind === 'tree' ||
            tileAt(x, y + 1)?.kind === 'tree' ||
            tileAt(x, y - 1)?.kind === 'tree';

          const tufts = t.sector === 'life_spring' ? 4 : nearPath || nearTree ? 3 : 2;
          for (let i = 0; i < tufts; i++) {
            const hx = hash2d(x, y, 401 + i * 17);
            const hz = hash2d(x, y, 419 + i * 23);
            if (k === 'grass' && i >= 2 && hx > 0.72) continue;
            const ox = (hx - 0.5) * 0.82;
            const oz = (hz - 0.5) * 0.82;
            const wx = x + 0.5 + ox;
            const wz = y + 0.5 + oz;
            const gy = t.sector === 'life_spring' ? 0.0 : organicGroundHeight(wx, wz) * 0.75;
            const sc = 0.74 + hash2d(x, y, 431 + i * 11) * 0.62;
            const yaw = hash2d(x, y, 449 + i * 13) * Math.PI * 2;
            if (t.sector === 'life_spring') {
              tmpCol.setRGB(0.56 + hx * 0.2, 0.96 + hz * 0.16, 0.78 + hx * 0.16);
            } else if (hx > 0.78) {
              tmpCol.setRGB(0.86, 0.88, 0.46); // golden twilight tip grass
            } else {
              tmpCol.setRGB(0.62 + hx * 0.22, 0.84 + hz * 0.22, 0.50 + hx * 0.14);
            }
            pushPool(pGrassTuft, x, y, wx, gy, wz, 0, yaw, 0, sc, sc * (0.85 + hz * 0.38), sc, tmpCol);
          }

          if ((nearTree || t.sector === 'life_spring') && hash2d(x, y, 461) < (t.sector === 'life_spring' ? 0.46 : 0.32)) {
            const ox = (hash2d(x, y, 467) - 0.5) * 0.58;
            const oz = (hash2d(x, y, 479) - 0.5) * 0.58;
            const sc = 0.78 + hash2d(x, y, 487) * 0.46;
            const yaw = hash2d(x, y, 491) * Math.PI * 2;
            if (t.sector === 'life_spring') tmpCol.setRGB(0.46, 0.98, 0.78);
            else tmpCol.setRGB(0.48, 0.78, 0.46);
            pushPool(pFern, x, y, x + 0.5 + ox, 0.0, y + 0.5 + oz, 0, yaw, 0, sc, sc, sc, tmpCol);
          }
        }

        // Flagstone slabs & cobble curb scatter along town transitions & dungeon halls
        if (k === 'dirt_path' || k === 'cobble' || k === 'stone_floor' || k === 'moss_floor' || k === 'warren_floor') {
          if (isClearForGroundScatter(t, x, y)) {
            const h = hash2d(x, y, 509);
            if (k === 'dirt_path') {
              const adjCobble =
                tileAt(x + 1, y)?.kind === 'cobble' ||
                tileAt(x - 1, y)?.kind === 'cobble' ||
                tileAt(x, y + 1)?.kind === 'cobble' ||
                tileAt(x, y - 1)?.kind === 'cobble';
              if (adjCobble && h < 0.72) {
                const count = h < 0.36 ? 2 : 1;
                for (let i = 0; i < count; i++) {
                  const ox = (hash2d(x, y, 521 + i * 7) - 0.5) * 0.68;
                  const oz = (hash2d(x, y, 523 + i * 11) - 0.5) * 0.68;
                  const sc = 0.75 + hash2d(x, y, 541 + i * 13) * 0.48;
                  tmpCol.setRGB(0.84, 0.80, 0.74);
                  pushPool(pFlagstone, x, y, x + 0.5 + ox, 0.012, y + 0.5 + oz, 0, hash2d(x, y, 547 + i) * 6.28, 0, sc, 0.85, sc * 0.88, tmpCol);
                }
              } else if (h < 0.24) {
                const ox = (hash2d(x, y, 557) - 0.5) * 0.72;
                const oz = (hash2d(x, y, 563) - 0.5) * 0.72;
                tmpCol.setRGB(0.76, 0.72, 0.64);
                pushPool(pPebble, x, y, x + 0.5 + ox, 0.008, y + 0.5 + oz, 0, h * 6.28, 0, 0.85, 0.75, 0.85, tmpCol);
              }
            } else if ((k === 'stone_floor' || k === 'moss_floor') && h < 0.28) {
              const ox = (hash2d(x, y, 569) - 0.5) * 0.56;
              const oz = (hash2d(x, y, 571) - 0.5) * 0.56;
              const sc = 0.82 + hash2d(x, y, 577) * 0.54;
              if (t.sector === 'boss_arena' || t.sector === 'boss_antechamber') tmpCol.setRGB(0.92, 0.72, 0.70);
              else if (k === 'moss_floor') tmpCol.setRGB(0.74, 0.86, 0.76);
              else tmpCol.setRGB(0.82, 0.85, 0.92);
              pushPool(pFlagstone, x, y, x + 0.5 + ox, 0.01, y + 0.5 + oz, 0, h * 6.28, 0, sc, 0.78, sc * 0.9, tmpCol);
            } else if (k === 'warren_floor' && h < 0.26) {
              const ox = (hash2d(x, y, 587) - 0.5) * 0.62;
              const oz = (hash2d(x, y, 593) - 0.5) * 0.62;
              tmpCol.setRGB(0.70, 0.64, 0.56);
              pushPool(pPebble, x, y, x + 0.5 + ox, 0.008, y + 0.5 + oz, 0, h * 6.28, 0, 1.0, 0.85, 1.0, tmpCol);
            }
          }
        }

        // -------------------------------------------------------------
        // 3. Sculpted Gothic Walls, Secret Wall (ZERO hint!), Quoins & Cliff Boulders
        // -------------------------------------------------------------
        if (k === 'wall' || k === 'secret_wall') {
          if (k === 'wall' && !isExposedSolid(x, y)) continue;
          const lum = 0.86 + hash2d(x, y, 29) * 0.22;
          // Sector-tinted dungeon masonry — secret_wall uses the EXACT same hash & material as wall!
          if (t.sector === 'boss_arena' || t.sector === 'boss_antechamber') {
            tmpCol.setRGB(lum * 1.05, lum * 0.82, lum * 0.82);
          } else if (t.sector === 'deep_warrens') {
            tmpCol.setRGB(lum * 0.92, lum * 0.90, lum * 0.82);
          } else if (t.sector === 'life_spring') {
            tmpCol.setRGB(lum * 0.86, lum * 1.02, lum * 0.98);
          } else {
            tmpCol.setRGB(lum * 0.94, lum * 0.96, lum * 1.04);
          }
          const bodyIdx = pushPool(pWallBody, x, y, x + 0.5, 0, y + 0.5, 0, 0, 0, 1, 1, 1, tmpCol);
          const capCol = tmpCol.clone().multiplyScalar(0.86);
          const capIdx = pushPool(pWallCap, x, y, x + 0.5, WALL_HEIGHT, y + 0.5, 0, 0, 0, 1, 1, 1, capCol);
          const quoinIdxs: Array<{ index: number; x: number; z: number; rotY: number }> = [];

          // Attach sculpted gothic corner quoins & straight-span buttress pilasters (skip near secret_wall!)
          if (k === 'wall' && !nearSecretWall(x, y)) {
            const wN = !isWallLike(tileAt(x, y - 1)?.kind ?? 'void') && tileAt(x, y - 1)?.kind !== 'void';
            const wS = !isWallLike(tileAt(x, y + 1)?.kind ?? 'void') && tileAt(x, y + 1)?.kind !== 'void';
            const wE = !isWallLike(tileAt(x + 1, y)?.kind ?? 'void') && tileAt(x + 1, y)?.kind !== 'void';
            const wW = !isWallLike(tileAt(x - 1, y)?.kind ?? 'void') && tileAt(x - 1, y)?.kind !== 'void';
            const qCol = capCol.clone().multiplyScalar(1.06);

            const corners: Array<[boolean, number, number, number]> = [
              [wS && wE, 0.46, 0.46, 0],
              [wS && wW, -0.46, 0.46, Math.PI * 0.5],
              [wN && wE, 0.46, -0.46, -Math.PI * 0.5],
              [wN && wW, -0.46, -0.46, Math.PI],
            ];
            for (const [ok, ox, oz, rotY] of corners) {
              if (!ok) continue;
              const qx = x + 0.5 + ox;
              const qz = y + 0.5 + oz;
              const qi = pushPool(pWallQuoin, x, y, qx, 0, qz, 0, rotY, 0, 1, 1, 1, qCol);
              quoinIdxs.push({ index: qi, x: qx, z: qz, rotY });
            }

            // Straight-span gothic pilaster ribs every ~4 tiles on exposed long faces
            if (quoinIdxs.length === 0 && (x + y) % 4 === 0) {
              if (wS && tileAt(x, y + 1)?.sector !== 'village') {
                const qx = x + 0.5;
                const qz = y + 0.99;
                const qi = pushPool(pWallQuoin, x, y, qx, 0, qz, 0, 0, 0, 0.85, 0.98, 0.72, qCol);
                quoinIdxs.push({ index: qi, x: qx, z: qz, rotY: 0 });
              } else if (wN && tileAt(x, y - 1)?.sector !== 'village') {
                const qx = x + 0.5;
                const qz = y + 0.01;
                const qi = pushPool(pWallQuoin, x, y, qx, 0, qz, 0, Math.PI, 0, 0.85, 0.98, 0.72, qCol);
                quoinIdxs.push({ index: qi, x: qx, z: qz, rotY: Math.PI });
              }
            }

            // Sculpted organic cliff rock outcroppings along village north cliff, life_spring grotto & deep_warrens!
            const villageNorthCliff =
              y === 56 && x >= 2 && x <= 20 && (x <= 14 || x >= 18); // strictly leaves cave_mouth x=15..17 clear!
            const lifeSpringGrotto =
              (tileAt(x, y + 1)?.sector === 'life_spring' ||
                tileAt(x, y - 1)?.sector === 'life_spring' ||
                tileAt(x + 1, y)?.sector === 'life_spring' ||
                tileAt(x - 1, y)?.sector === 'life_spring') &&
              (wN || wS || wE || wW) &&
              hash2d(x, y, 613) < 0.55;
            const warrenOutcrop =
              t.sector === 'deep_warrens' && (wN || wS || wE || wW) && hash2d(x, y, 617) < 0.34;

            if (villageNorthCliff) {
              const ox = (hash2d(x, y, 619) - 0.5) * 0.28;
              const sc = 0.82 + hash2d(x, y, 631) * 0.45;
              const yaw = hash2d(x, y, 641) * Math.PI * 2;
              tmpCol.setRGB(0.68, 0.68, 0.72);
              pushPool(pCliffBoulder, x, y, x + 0.5 + ox, 0.0, y + 0.78, 0, yaw, 0, sc * 1.15, sc * 1.38, sc * 0.88, tmpCol);
              if (hash2d(x, y, 647) < 0.65) {
                tmpCol.setRGB(0.56, 0.76, 0.58);
                pushPool(pMossBoulder, x, y, x + 0.5 - ox * 0.7, 0.0, y + 1.02, 0, yaw + 1.1, 0, sc * 0.56, sc * 0.44, sc * 0.52, tmpCol);
              }
            } else if (lifeSpringGrotto) {
              const dx = wE ? 0.38 : wW ? -0.38 : 0;
              const dz = wS ? 0.38 : wN ? -0.38 : 0;
              const sc = 0.68 + hash2d(x, y, 653) * 0.42;
              tmpCol.setRGB(0.56, 0.82, 0.72);
              pushPool(pMossBoulder, x, y, x + 0.5 + dx, 0.0, y + 0.5 + dz, 0, hash2d(x, y, 659) * 6.28, 0, sc * 1.05, sc * 0.92, sc, tmpCol);
            } else if (warrenOutcrop) {
              const dx = wE ? 0.36 : wW ? -0.36 : 0;
              const dz = wS ? 0.36 : wN ? -0.36 : 0;
              const sc = 0.64 + hash2d(x, y, 661) * 0.38;
              tmpCol.setRGB(0.76, 0.70, 0.62);
              pushPool(pCliffBoulder, x, y, x + 0.5 + dx, 0.0, y + 0.5 + dz, 0, hash2d(x, y, 673) * 6.28, 0, sc, sc * 0.85, sc * 0.92, tmpCol);
            }
          }

          wallMetas.push({
            tx: x,
            ty: y,
            bodyIdx,
            capIdx,
            slitIdxs: [],
            quoinIdxs,
            isPillar: false,
            isSecretWall: k === 'secret_wall',
            baseColor: tmpCol.clone(),
          });
        } else if (k === 'mural_wall') {
          const muralCol = new THREE.Color(0.96, 0.92, 1.02);
          const bodyIdx = pushPool(pWallBody, x, y, x + 0.5, 0, y + 0.5, 0, 0, 0, 1, 1, 1, muralCol);
          const capIdx = pushPool(pWallCap, x, y, x + 0.5, WALL_HEIGHT, y + 0.5, 0, 0, 0, 1, 1, 1, muralCol.clone().multiplyScalar(0.88));
          wallMetas.push({
            tx: x,
            ty: y,
            bodyIdx,
            capIdx,
            slitIdxs: [],
            quoinIdxs: [],
            isPillar: false,
            isSecretWall: false,
            baseColor: muralCol.clone(),
          });
          this.buildMuralDetail(x, y, tileAt);
        } else if (k === 'arrow_slit_wall') {
          const slitCol = new THREE.Color(0.88, 0.88, 0.94);
          const bodyIdx = pushPool(pWallBody, x, y, x + 0.5, 0, y + 0.5, 0, 0, 0, 1, 1, 1, slitCol);
          const capIdx = pushPool(pWallCap, x, y, x + 0.5, WALL_HEIGHT, y + 0.5, 0, 0, 0, 1, 1, 1, slitCol.clone().multiplyScalar(0.84));
          const slitIdxs: number[] = [];
          const darkSlit = new THREE.Color(0x0b0b0f);
          const faces: Array<[number, number, number]> = [
            [0, 1, 0],
            [0, -1, Math.PI],
            [1, 0, Math.PI * 0.5],
            [-1, 0, -Math.PI * 0.5],
          ];
          let placedAny = false;
          for (const [dx, dy, ry] of faces) {
            const nb = tileAt(x + dx, y + dy);
            if (nb && nb.walkable) {
              placedAny = true;
              const sIdx = pushPool(
                pArrowSlit,
                x,
                y,
                x + 0.5 + dx * 0.506,
                1.28,
                y + 0.5 + dy * 0.506,
                0,
                ry,
                0,
                1,
                1,
                1,
                darkSlit
              );
              slitIdxs.push(sIdx);
            }
          }
          if (!placedAny) {
            slitIdxs.push(pushPool(pArrowSlit, x, y, x + 0.5, 1.28, y + 1.006, 0, 0, 0, 1, 1, 1, darkSlit));
          }
          wallMetas.push({
            tx: x,
            ty: y,
            bodyIdx,
            capIdx,
            slitIdxs,
            quoinIdxs: [],
            isPillar: false,
            isSecretWall: false,
            baseColor: slitCol.clone(),
          });
        } else if (k === 'pillar') {
          const lum = 0.90 + hash2d(x, y, 53) * 0.14;
          if (t.sector === 'boss_arena') tmpCol.setRGB(lum * 1.05, lum * 0.85, lum * 0.84);
          else if (t.sector === 'deep_warrens') tmpCol.setRGB(lum * 0.92, lum * 0.88, lum * 0.80);
          else tmpCol.setRGB(lum * 0.96, lum * 0.97, lum * 1.02);
          const bodyIdx = pushPool(pPillar, x, y, x + 0.5, 0, y + 0.5, 0, hash2d(x, y, 59) * 0.08, 0, 1, 1, 1, tmpCol);
          wallMetas.push({
            tx: x,
            ty: y,
            bodyIdx,
            capIdx: -1,
            slitIdxs: [],
            quoinIdxs: [],
            isPillar: true,
            isSecretWall: false,
            baseColor: tmpCol.clone(),
          });
        }

        // -------------------------------------------------------------
        // 4. Architectural Landmarks
        // -------------------------------------------------------------
        else if (k === 'cave_mouth') {
          this.buildCaveMouth(x, y);
        } else if (k === 'stairs_down') {
          this.buildStairsDown(x, y);
        }

        // -------------------------------------------------------------
        // 5. Doors & Mechanisms
        // -------------------------------------------------------------
        else if (k === 'door_wood' || k === 'door_iron' || k === 'door_shortcut' || k === 'door_boss') {
          this.buildDoor(t, x, y, tileAt);
        } else if (k === 'lever_off' || k === 'lever_on') {
          this.buildLever(t, x, y, tileAt);
        } else if (k === 'chest_closed' || k === 'chest_open') {
          this.buildChest(t, x, y);
        }

        // -------------------------------------------------------------
        // 6. All 5 Animated Traps
        // -------------------------------------------------------------
        else if (
          k === 'spike_trap' ||
          k === 'pressure_plate' ||
          k === 'poison_vent' ||
          k === 'flame_jet' ||
          k === 'snare_trap'
        ) {
          this.buildTrap(k, x, y);
        }

        // -------------------------------------------------------------
        // 7. Props & Lush Painterly Trees/Bushes
        // -------------------------------------------------------------
        else if (k === 'tree') {
          // Avoid towering oak canopy eclipsing the hero near se_smithy south edge (keep tile solid in map data)
          if (t.sector === 'village' && x === 19 && y === 79) {
            const g = 0.86 + hash2d(x, y, 113) * 0.2;
            tmpCol.setRGB(g * 0.72, g * 1.00, g * 0.66);
            pushPool(pBush, x, y, x + 0.5, 0, y + 0.72, 0, 0.6, 0, 0.92, 0.68, 0.92, tmpCol);
            pushPool(pBerries, x, y, x + 0.5, 0, y + 0.72, 0, 0.6, 0, 0.92, 0.68, 0.92, new THREE.Color(1.08, 0.34, 0.30));
          } else {
            const isPine = t.variant % 2 === 1;
            const sc = 0.88 + hash2d(x, y, 83) * 0.30;
            const yaw = hash2d(x, y, 89) * Math.PI * 2;
            const ox = (hash2d(x, y, 91) - 0.5) * 0.14;
            const oz = (hash2d(x, y, 97) - 0.5) * 0.14;
            if (isPine) {
              const barkCol = new THREE.Color(0.82, 0.75, 0.68);
              pushPool(pPineTrunk, x, y, x + 0.5 + ox, 0, y + 0.5 + oz, 0, yaw, 0, sc, sc, sc, barkCol);
              const green = 0.78 + hash2d(x, y, 101) * 0.28;
              tmpCol.setRGB(green * 0.60, green * 0.94, green * 0.72);
              pushPool(pPineCanopy, x, y, x + 0.5 + ox, 0, y + 0.5 + oz, 0, yaw, 0, sc, sc, sc, tmpCol);
            } else {
              const barkCol = new THREE.Color(0.90, 0.81, 0.70);
              pushPool(pOakTrunk, x, y, x + 0.5 + ox, 0, y + 0.5 + oz, 0, yaw, 0, sc, sc, sc, barkCol);
              const warm = hash2d(x, y, 103);
              if (warm > 0.76) {
                tmpCol.setRGB(1.06, 0.82, 0.46); // warm golden autumn oak accent
              } else {
                const g = 0.80 + warm * 0.30;
                tmpCol.setRGB(g * 0.72, g * 1.00, g * 0.66);
              }
              pushPool(pOakCanopy, x, y, x + 0.5 + ox, 0, y + 0.5 + oz, 0, yaw, 0, sc, sc, sc, tmpCol);
            }
          }
        } else if (k === 'bush') {
          const sc = 0.84 + hash2d(x, y, 107) * 0.30;
          const yaw = hash2d(x, y, 109) * Math.PI * 2;
          const g = 0.82 + hash2d(x, y, 113) * 0.28;
          if (t.sector === 'life_spring') tmpCol.setRGB(g * 0.62, g * 1.12, g * 0.92);
          else tmpCol.setRGB(g * 0.72, g * 1.00, g * 0.66);
          pushPool(pBush, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, sc, sc * 0.88, sc, tmpCol);
          const berryCol = t.sector === 'life_spring' ? new THREE.Color(0.45, 1.15, 1.12) : new THREE.Color(1.08, 0.34, 0.30);
          pushPool(pBerries, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, sc, sc * 0.88, sc, berryCol);
        } else if (k === 'fence') {
          const woodCol = new THREE.Color(0.95, 0.86, 0.74);
          pushPool(pFencePost, x, y, x + 0.5, 0.42, y + 0.5, 0, 0, 0, 1, 1, 1, woodCol);
          const conn: Array<[number, number, number]> = [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, Math.PI * 0.5],
            [0, -1, Math.PI * 0.5],
          ];
          for (const [dx, dy, ry] of conn) {
            const nb = tileAt(x + dx, y + dy);
            if (nb && nb.kind === 'fence') {
              const rx = Math.abs(dx) * 0.52;
              const rz = Math.abs(dy) * 0.52;
              const len = Math.max(rx, rz);
              pushPool(pFenceRail, x, y, x + 0.5 + dx * 0.25, 0.62, y + 0.5 + dy * 0.25, 0, ry, 0, len, 1, 1, woodCol);
              pushPool(pFenceRail, x, y, x + 0.5 + dx * 0.25, 0.32, y + 0.5 + dy * 0.25, 0, ry, 0, len, 1, 1, woodCol);
            }
          }
        } else if (k === 'lantern') {
          let armAngle = 0;
          if (tileAt(x + 1, y)?.kind === 'cobble' || tileAt(x + 1, y)?.kind === 'dirt_path') armAngle = 0;
          else if (tileAt(x - 1, y)?.kind === 'cobble' || tileAt(x - 1, y)?.kind === 'dirt_path') armAngle = Math.PI;
          else if (tileAt(x, y + 1)?.kind === 'cobble' || tileAt(x, y + 1)?.kind === 'dirt_path') armAngle = -Math.PI * 0.5;
          else if (tileAt(x, y - 1)?.kind === 'cobble' || tileAt(x, y - 1)?.kind === 'dirt_path') armAngle = Math.PI * 0.5;
          const ironCol = new THREE.Color(0.85, 0.88, 0.94);
          pushPool(pLanternBody, x, y, x + 0.5, 0, y + 0.5, 0, armAngle, 0, 1, 1, 1, ironCol);
          const glowCol = new THREE.Color(1.0, 0.92, 0.76);
          pushPool(pLanternGlow, x, y, x + 0.5, 0, y + 0.5, 0, armAngle, 0, 1, 1, 1, glowCol);
        } else if (k === 'well') {
          this.buildWell(x, y);
        } else if (k === 'board_post') {
          this.buildBoardPost(x, y);
        } else if (k === 'brazier_lit') {
          this.buildBrazier(x, y, x === 14 && y === 73);
        } else if (k === 'brazier_unlit') {
          this.buildBrazierUnlit(x, y);
        } else if (k === 'anvil') {
          this.buildAnvil(x, y);
        } else if (k === 'crate') {
          const yaw = (hash2d(x, y, 127) - 0.5) * 0.42;
          const cCol = new THREE.Color(0.95 + hash2d(x, y, 131) * 0.1, 0.90, 0.82);
          const poolIdx = pushPool(pCrate, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, 1, 1, 1, cCol);
          crateIndices.push({ idx: flatIdx, poolIdx, baseColor: cCol });
        } else if (k === 'oil_barrel') {
          const yaw = hash2d(x, y, 137) * Math.PI * 2;
          const wCol = new THREE.Color(0.68, 0.58, 0.52);
          const bCol = new THREE.Color(0.88, 0.48, 0.34);
          const cCol = new THREE.Color(0.18, 0.16, 0.18);
          const wIdx = pushPool(pOilBarrelWood, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, 1, 1, 1, wCol);
          const bIdx = pushPool(pOilBarrelBand, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, 1, 1, 1, bCol);
          const cIdx = pushPool(pOilBarrelCap, x, y, x + 0.5, 0.77, y + 0.5, 0, yaw, 0, 1, 1, 1, cCol);
          oilIndices.push({ idx: flatIdx, wIdx, bIdx, cIdx, baseColor: wCol });
        } else if (k === 'rubble') {
          const yaw = hash2d(x, y, 139) * Math.PI * 2;
          const lum = 0.82 + hash2d(x, y, 149) * 0.24;
          tmpCol.setRGB(lum * 0.95, lum * 0.94, lum * 0.98);
          pushPool(pRubble, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, 1, 1, 1, tmpCol);
        }

        // -------------------------------------------------------------
        // 8. TileDecorKind
        // -------------------------------------------------------------
        if (t.decor) {
          this.pushDecor(
            t.decor,
            t,
            x,
            y,
            tileAt,
            pDecBarrel,
            pDecFlowers,
            pDecMoss,
            pDecBones,
            pDecCracks,
            pDecRubbleSmall
          );
        }

        // -------------------------------------------------------------
        // 9. Fallen-explorer glowing parchment notes
        // -------------------------------------------------------------
        if (t.noteTitle || t.noteText) {
          this.buildNoteScroll(x, y);
        }
      }
    }

    // Reserve extra rubble slots so oil barrels breaking in real time spawn rubble smoothly
    const rubbleReserveCount = 24;
    const rubbleBaseCount = pRubble.count;
    for (let i = 0; i < rubbleReserveCount; i++) {
      pushPool(pRubble, -1, -1, 0, -5, 0, 0, 0, 0, 0, 0, 0, new THREE.Color(0.86, 0.84, 0.82), true);
    }

    const makeInst = (
      name: string,
      pool: PoolAlloc,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean,
      trackTiles = true
    ): THREE.InstancedMesh | null => {
      if (pool.count === 0) {
        geo.dispose();
        return null;
      }
      const mesh = new THREE.InstancedMesh(geo, mat, pool.count);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.frustumCulled = false;

      for (let i = 0; i < pool.count; i++) {
        const it = pool.items[i]!;
        if (it.hidden) {
          this._scale.set(0, 0, 0);
          this._mat4.compose(it.pos, it.quat, this._scale);
        } else {
          this._mat4.compose(it.pos, it.quat, it.scale);
        }
        mesh.setMatrixAt(i, this._mat4);
        mesh.setColorAt(i, it.color);
        if (trackTiles && it.tx >= 0 && it.ty >= 0) {
          const ref: InstancedRef = {
            mesh,
            index: i,
            baseColor: it.color,
            basePos: it.pos,
            baseQuat: it.quat,
            baseScale: it.scale,
            hidden: it.hidden,
          };
          this.tileRefs[it.ty * W + it.tx]?.push(ref);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
      return mesh;
    };

    // Flat foundation pad under houses + water basin + rounded coping rim
    makeInst('floor_house_pad', pHousePad, new THREE.BoxGeometry(1, 0.13, 1), this.getPbrMaterial('cobble', { normalScale: 0.85, roughness: 0.92 }), false, true);
    makeInst('water_basin', pWaterBasin, new THREE.BoxGeometry(1, 0.16, 1), this.getPbrMaterial('stone', { normalScale: 0.7, roughness: 0.65 }), false, true);
    makeInst('spring_coping', pSpringCoping, this.buildCopingSlabGeometry(), this.getPbrMaterial('stone', { normalScale: 0.85, roughness: 0.82 }), true, true);

    // Sculpted Gothic Wall geometry (bottom anchored at y=0 for seamless cutaway Y scaling!)
    const wallBodyGeo = this.buildGothicWallBodyGeometry();
    const wallCapGeo = this.buildGothicWallCapGeometry();
    const wallQuoinGeo = this.buildWallQuoinGeometry();
    const cliffBoulderGeo = this.buildSculptedBoulderGeometry(0.56, 11);
    const arrowSlitGeo = this.buildArrowSlitInsertGeometry();
    const pillarGeo = this.buildPillarGeometry();

    const wallBodyMesh = makeInst('wall_body', pWallBody, wallBodyGeo, this.getPbrMaterial('wall', { normalScale: 1.25, roughness: 0.94 }), true, true);
    const wallCapMesh = makeInst('wall_cap', pWallCap, wallCapGeo, this.getPbrMaterial('wall_top', { normalScale: 1.0, roughness: 0.95 }), false, true);
    const wallQuoinMesh = makeInst('wall_quoins', pWallQuoin, wallQuoinGeo, this.getPbrMaterial('wall_top', { normalScale: 1.15, roughness: 0.92 }), false, true);
    makeInst('cliff_boulders', pCliffBoulder, cliffBoulderGeo.clone(), this.getPbrMaterial('wall', { normalScale: 1.18, roughness: 0.95 }), true, true);
    makeInst('moss_boulders', pMossBoulder, cliffBoulderGeo, this.getPbrMaterial('moss', { normalScale: 0.95, roughness: 0.96 }), false, true);
    const arrowSlitMesh = makeInst(
      'arrow_slits',
      pArrowSlit,
      arrowSlitGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.45 }),
      false,
      false
    );
    const pillarMesh = makeInst('pillars', pPillar, pillarGeo, this.getPbrMaterial('wall', { normalScale: 1.15, roughness: 0.90 }), true, true);

    // Wire cutaway entries (including attached corner quoins!)
    for (const meta of wallMetas) {
      const targetMesh = meta.isPillar ? pillarMesh : wallBodyMesh;
      if (!targetMesh) continue;
      const quoinRefs: QuoinRef[] = [];
      if (wallQuoinMesh && meta.quoinIdxs.length > 0) {
        for (const q of meta.quoinIdxs) {
          const it = pWallQuoin.items[q.index]!;
          quoinRefs.push({
            mesh: wallQuoinMesh,
            index: q.index,
            x: q.x,
            z: q.z,
            quat: it.quat.clone(),
            sx: it.scale.x,
            sy: it.scale.y,
            sz: it.scale.z,
          });
        }
      }
      const entryIdx = this.cutawayEntries.length;
      this.cutawayEntries.push({
        tx: meta.tx,
        ty: meta.ty,
        bodyMesh: targetMesh,
        bodyIndex: meta.bodyIdx,
        capMesh: meta.isPillar ? null : wallCapMesh,
        capIndex: meta.capIdx,
        slitMesh: meta.slitIdxs.length > 0 ? arrowSlitMesh : null,
        slitIndices: meta.slitIdxs,
        quoinRefs,
        isPillar: meta.isPillar,
        isSecretWall: meta.isSecretWall,
        hidden: false,
        curScale: 1.0,
        targetScale: 1.0,
        baseColor: meta.baseColor,
      });
      this.cutawayByTile[meta.ty * W + meta.tx] = entryIdx;
    }

    // Lush Painterly Foliage & Trees (soft radial normals + swaying GPU wind!)
    makeInst('tree_oak_trunk', pOakTrunk, this.buildOakTrunkGeometry(), this.getPbrMaterial('bark', { normalScale: 1.25, roughness: 0.96 }), true, true);
    makeInst('tree_oak_canopy', pOakCanopy, this.buildOakCanopyGeometry(), this.getPbrMaterial('foliage', { normalScale: 0.55, roughness: 0.90, sway: true }), true, true);
    makeInst('tree_pine_trunk', pPineTrunk, this.buildPineTrunkGeometry(), this.getPbrMaterial('bark', { normalScale: 1.25, roughness: 0.96 }), true, true);
    makeInst('tree_pine_canopy', pPineCanopy, this.buildPineCanopyGeometry(), this.getPbrMaterial('foliage', { normalScale: 0.55, roughness: 0.90, sway: true }), true, true);
    makeInst('bushes', pBush, this.buildBushGeometry(), this.getPbrMaterial('foliage', { normalScale: 0.55, roughness: 0.92, sway: true }), true, true);
    makeInst(
      'bush_berries',
      pBerries,
      this.buildBushBerriesGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05 }),
      false,
      false
    );

    // Lush 3D Ground Foliage & Sculpted Flagstone Scatter
    makeInst(
      'ground_grass_tufts',
      pGrassTuft,
      this.buildGrassTuftGeometry(),
      this.getPbrMaterial('foliage', { normalScale: 0.25, roughness: 0.90, sway: true, side: THREE.DoubleSide, rimStrength: 0.22, rimColor: 0xaad996 }),
      false,
      true
    );
    makeInst(
      'ground_ferns',
      pFern,
      this.buildFernGeometry(),
      this.getPbrMaterial('foliage', { normalScale: 0.35, roughness: 0.88, sway: true, side: THREE.DoubleSide, rimStrength: 0.20, rimColor: 0x8cdba8 }),
      false,
      true
    );
    makeInst(
      'ground_flagstones',
      pFlagstone,
      this.buildFlagstoneGeometry(),
      this.getPbrMaterial('stone', { normalScale: 1.0, roughness: 0.88, groundAoHeight: 0.0 }),
      false,
      true
    );
    makeInst(
      'ground_pebbles',
      pPebble,
      this.buildSmallRubbleGeometry(),
      this.getPbrMaterial('stone', { normalScale: 0.9, roughness: 0.94, groundAoHeight: 0.0 }),
      false,
      true
    );

    // Fences & lanterns
    makeInst('fence_posts', pFencePost, new THREE.BoxGeometry(0.13, 0.86, 0.13), this.getPbrMaterial('wood_dark', { normalScale: 1.0, roughness: 0.93 }), true, true);
    makeInst('fence_rails', pFenceRail, new THREE.BoxGeometry(1.0, 0.09, 0.065), this.getPbrMaterial('wood', { normalScale: 0.9, roughness: 0.92 }), true, true);
    makeInst('lantern_body', pLanternBody, this.buildLanternBodyGeometry(), this.getPbrMaterial('iron', { normalScale: 0.8, roughness: 0.48, metalness: 0.82 }), true, true);
    makeInst(
      'lantern_glow',
      pLanternGlow,
      this.buildLanternGlowGeometry(),
      new THREE.MeshStandardMaterial({
        color: 0xffd088,
        emissive: 0xffa642,
        emissiveIntensity: 2.35,
        roughness: 0.25,
        metalness: 0.0,
      }),
      false,
      false
    );

    // Crates, oil barrels & rubble
    const crateMesh = makeInst('crates', pCrate, this.buildCrateGeometry(), this.getPbrMaterial('wood', { normalScale: 1.0, roughness: 0.88 }), true, true);
    if (crateMesh) {
      for (const c of crateIndices) {
        const it = pCrate.items[c.poolIdx]!;
        this.crateRefs.set(c.idx, [{ mesh: crateMesh, index: c.poolIdx, baseColor: c.baseColor, basePos: it.pos, baseQuat: it.quat, baseScale: it.scale }]);
      }
    }
    const oilWoodMesh = makeInst('oil_barrels_wood', pOilBarrelWood, this.buildBarrelBodyGeometry(), this.getPbrMaterial('wood_dark', { normalScale: 1.0, roughness: 0.82 }), true, true);
    const oilBandMesh = makeInst('oil_barrels_band', pOilBarrelBand, this.buildOilBarrelBandGeometry(), this.getPbrMaterial('iron', { normalScale: 0.6, roughness: 0.45, metalness: 0.85 }), true, true);
    const oilCapMesh = makeInst(
      'oil_barrels_cap',
      pOilBarrelCap,
      new THREE.CylinderGeometry(0.22, 0.22, 0.025, 12),
      new THREE.MeshStandardMaterial({ color: 0x16141a, roughness: 0.14, metalness: 0.35 }),
      false,
      true
    );
    for (const o of oilIndices) {
      const list: InstancedRef[] = [];
      if (oilWoodMesh) list.push({ mesh: oilWoodMesh, index: o.wIdx, baseColor: o.baseColor });
      if (oilBandMesh) list.push({ mesh: oilBandMesh, index: o.bIdx, baseColor: new THREE.Color(0.88, 0.48, 0.34) });
      if (oilCapMesh) list.push({ mesh: oilCapMesh, index: o.cIdx, baseColor: new THREE.Color(0.18, 0.16, 0.18) });
      this.oilBarrelRefs.set(o.idx, list);
    }

    const rubbleMesh = makeInst('rubble', pRubble, this.buildRubbleGeometry(), this.getPbrMaterial('stone', { normalScale: 1.05, roughness: 0.94 }), true, true);
    if (rubbleMesh) {
      this.rubbleReservePool = { mesh: rubbleMesh, used: rubbleBaseCount, max: pRubble.count };
    }

    // Decor InstancedMeshes
    makeInst('dec_barrel', pDecBarrel, this.buildBarrelBodyGeometry(), this.getPbrMaterial('wood', { normalScale: 0.95, roughness: 0.88 }), true, true);
    makeInst(
      'dec_flowers',
      pDecFlowers,
      this.buildFlowerClusterGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 }),
      false,
      true
    );
    makeInst(
      'dec_moss',
      pDecMoss,
      this.buildMossPatchGeometry(),
      this.getPbrMaterial('moss', { normalScale: 0.8, roughness: 0.96, groundAoHeight: 0.0 }),
      false,
      true
    );
    makeInst(
      'dec_bones',
      pDecBones,
      this.buildBonesGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0 }),
      false,
      true
    );
    makeInst(
      'dec_cracks',
      pDecCracks,
      this.buildCracksGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0, metalness: 0.0 }),
      false,
      true
    );
    makeInst(
      'dec_rubble_small',
      pDecRubbleSmall,
      this.buildSmallRubbleGeometry(),
      this.getPbrMaterial('stone', { normalScale: 0.9, roughness: 0.94, groundAoHeight: 0.0 }),
      false,
      true
    );

    // Custom animated GLSL Water + volumetric light-shaft cones for the Life Spring
    if (waterTiles.length > 0) {
      this.buildLifeSpringWater(waterTiles, tileAt);
    }

    // Wall-mounted wrought-iron torch sconces anchored to real walls near dungeon lights
    this.buildWallSconces(core.lights, tileAt);

    this.built = true;
    this.syncFogAndDirty(core, true);
  }

  // -------------------------------------------------------------------
  // Unified Continuous Splat-Blended Organic Terrain
  // -------------------------------------------------------------------

  private computeTileSplatWeights(
    t: FloorTile,
    x: number,
    y: number,
    tileAt: (x: number, y: number) => FloorTile | null
  ): { g: number; d: number; c: number; s: number; m: number; w: number } {
    const k = t.kind;
    if (k === 'grass') return { g: 1, d: 0, c: 0, s: 0, m: 0, w: 0 };
    if (k === 'dirt_path' || k === 'cave_mouth') return { g: 0, d: 1, c: 0, s: 0, m: 0, w: 0 };
    if (k === 'cobble' || k === 'house_wall') return { g: 0, d: 0, c: 1, s: 0, m: 0, w: 0 };
    if (k === 'moss_floor') return { g: 0, d: 0, c: 0, s: 0, m: 1, w: 0 };
    if (k === 'warren_floor') return { g: 0, d: 0, c: 0, s: 0, m: 0, w: 1 };
    if (k === 'stone_floor') return { g: 0, d: 0, c: 0, s: 1, m: 0, w: 0 };

    if (k === 'tree' || k === 'bush' || k === 'fence') {
      if (t.sector === 'village') {
        let cc = 0, dd = 0, gg = 0;
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          const nb = tileAt(x + dx, y + dy);
          if (!nb) continue;
          if (nb.kind === 'cobble') cc++;
          else if (nb.kind === 'dirt_path') dd++;
          else if (nb.kind === 'grass') gg++;
        }
        if (cc > dd && cc > gg) return { g: 0, d: 0, c: 1, s: 0, m: 0, w: 0 };
        if (dd > gg) return { g: 0, d: 1, c: 0, s: 0, m: 0, w: 0 };
      }
      return { g: 1, d: 0, c: 0, s: 0, m: 0, w: 0 };
    }

    if (k === 'well' || k === 'board_post' || k === 'anvil' || k === 'brazier_lit') {
      if (t.sector === 'village') return { g: 0, d: 0, c: 1, s: 0, m: 0, w: 0 };
    }

    if (k === 'lantern') {
      if (t.sector === 'village') {
        let cc = 0, dd = 0, gg = 0;
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          const nb = tileAt(x + dx, y + dy);
          if (!nb) continue;
          if (nb.kind === 'cobble') cc++;
          else if (nb.kind === 'dirt_path') dd++;
          else if (nb.kind === 'grass') gg++;
        }
        if (cc >= dd && cc >= gg && cc > 0) return { g: 0, d: 0, c: 1, s: 0, m: 0, w: 0 };
        if (dd >= gg && dd > 0) return { g: 0, d: 1, c: 0, s: 0, m: 0, w: 0 };
        return { g: 1, d: 0, c: 0, s: 0, m: 0, w: 0 };
      }
    }

    // Walls & solid rock propagate nearest walkable floor material so FBM splat perturbation never bleeds to zero
    if (isWallLike(k) || k === 'void') {
      let g = 0, d = 0, c = 0, s = 0, m = 0, w = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nb = tileAt(x + dx, y + dy);
          if (!nb || isWallLike(nb.kind) || nb.kind === 'void' || isWaterKind(nb.kind)) continue;
          count++;
          if (nb.kind === 'grass' || nb.kind === 'tree' || nb.kind === 'bush' || nb.kind === 'fence') g++;
          else if (nb.kind === 'dirt_path' || nb.kind === 'cave_mouth') d++;
          else if (nb.kind === 'cobble' || nb.kind === 'house_wall') c++;
          else if (nb.kind === 'moss_floor') m++;
          else if (nb.kind === 'warren_floor') w++;
          else s++;
        }
      }
      if (count > 0) {
        return { g: g / count, d: d / count, c: c / count, s: s / count, m: m / count, w: w / count };
      }
      const fk = getFloorKeyForSector(t.sector);
      if (fk === 'grass') return { g: 1, d: 0, c: 0, s: 0, m: 0, w: 0 };
      if (fk === 'warren_floor') return { g: 0, d: 0, c: 0, s: 0, m: 0, w: 1 };
      return { g: 0, d: 0, c: 0, s: 1, m: 0, w: 0 };
    }

    const fk = getFloorKeyForSector(t.sector);
    if (fk === 'grass') return { g: 1, d: 0, c: 0, s: 0, m: 0, w: 0 };
    if (fk === 'warren_floor') return { g: 0, d: 0, c: 0, s: 0, m: 0, w: 1 };
    return { g: 0, d: 0, c: 0, s: 1, m: 0, w: 0 };
  }

  private sectorTintFor(sector: SectorId, out: THREE.Color): THREE.Color {
    if (sector === 'boss_arena' || sector === 'boss_antechamber') {
      return out.setRGB(1.06, 0.80, 0.78);
    }
    if (sector === 'shop') {
      return out.setRGB(1.08, 0.96, 0.82);
    }
    if (sector === 'secret_corridor') {
      return out.setRGB(0.90, 0.90, 1.06);
    }
    if (sector === 'floor2_stairs') {
      return out.setRGB(0.84, 1.04, 1.04);
    }
    if (sector === 'life_spring') {
      return out.setRGB(0.84, 1.12, 0.96);
    }
    if (sector === 'deep_warrens') {
      return out.setRGB(0.94, 0.88, 0.78);
    }
    if (sector === 'village') {
      return out.setRGB(1.00, 1.00, 0.92);
    }
    return out.setRGB(0.93, 0.96, 1.04);
  }

  private buildTerrainSplat(core: GameState, tileAt: (x: number, y: number) => FloorTile | null): void {
    const W = this.width;
    const H = this.height;
    const inVillageSector = core.currentSector === 'village';

    // Fill W x H splat DataTextures (RGBA, LinearFilter, flipY=false!)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = tileAt(x, y);
        const o = (y * W + x) * 4;
        if (!t) {
          this.splatAData[o + 3] = 255;
          this.splatBData[o + 2] = 255;
          this.splatBData[o + 3] = 46;
          continue;
        }
        const wt = this.computeTileSplatWeights(t, x, y, tileAt);
        this.splatAData[o] = Math.round(wt.g * 255);
        this.splatAData[o + 1] = Math.round(wt.d * 255);
        this.splatAData[o + 2] = Math.round(wt.c * 255);
        this.splatAData[o + 3] = Math.round(wt.s * 255);

        // Compute wall-proximity cavity AO (darkens floor crevices around solid walls & pillars)
        let ao = 1.0;
        for (const [dx, dy, pen] of [
          [0, -1, 0.48],
          [0, 1, 0.48],
          [-1, 0, 0.48],
          [1, 0, 0.48],
          [-1, -1, 0.22],
          [1, -1, 0.22],
          [-1, 1, 0.22],
          [1, 1, 0.22],
        ] as const) {
          const nb = tileAt(x + dx, y + dy);
          if (nb && (isWallLike(nb.kind) || nb.kind === 'pillar' || nb.kind === 'house_wall')) {
            ao -= pen * 0.46;
          }
        }
        ao = Math.max(0.36, Math.min(1.0, ao));

        const visF = this.computeVisFactor(t, y * W + x, inVillageSector);
        this.splatBData[o] = Math.round(wt.m * 255);
        this.splatBData[o + 1] = Math.round(wt.w * 255);
        this.splatBData[o + 2] = Math.round(ao * 255);
        this.splatBData[o + 3] = Math.round(visF * 255);
      }
    }

    const splatATex = new THREE.DataTexture(this.splatAData, W, H, THREE.RGBAFormat);
    splatATex.magFilter = THREE.LinearFilter;
    splatATex.minFilter = THREE.LinearFilter;
    splatATex.wrapS = THREE.ClampToEdgeWrapping;
    splatATex.wrapT = THREE.ClampToEdgeWrapping;
    splatATex.colorSpace = THREE.NoColorSpace;
    splatATex.flipY = false;
    splatATex.needsUpdate = true;

    const splatBTex = new THREE.DataTexture(this.splatBData, W, H, THREE.RGBAFormat);
    splatBTex.magFilter = THREE.LinearFilter;
    splatBTex.minFilter = THREE.LinearFilter;
    splatBTex.wrapS = THREE.ClampToEdgeWrapping;
    splatBTex.wrapT = THREE.ClampToEdgeWrapping;
    splatBTex.colorSpace = THREE.NoColorSpace;
    splatBTex.flipY = false;
    splatBTex.needsUpdate = true;

    this.splatATex = splatATex;
    this.splatBTex = splatBTex;

    // Build continuous 2x2-subdivided terrain mesh across all non-water / non-stairs tiles
    const sub = 2;
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const tmpTint = new THREE.Color();
    const cAcc = new THREE.Color();

    const shouldKeepUndulationFlat = (gx: number, gz: number): boolean => {
      const cx = Math.floor(gx);
      const cz = Math.floor(gz);
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const nb = tileAt(cx + dx, cz + dy);
          if (!nb) return true;
          if (
            nb.kind === 'house_wall' ||
            nb.kind === 'cobble' ||
            nb.kind === 'well' ||
            nb.kind === 'board_post' ||
            nb.kind === 'anvil' ||
            nb.kind === 'brazier_lit' ||
            nb.kind === 'stairs_down' ||
            isWaterKind(nb.kind) ||
            isTrapKind(nb.kind) ||
            nb.kind.startsWith('door_') ||
            nb.sector === 'life_spring' ||
            nb.sector === 'boss_arena'
          ) {
            return true;
          }
        }
      }
      return false;
    };

    const vertexHeightAt = (vx: number, vz: number): number => {
      if (shouldKeepUndulationFlat(vx, vz)) return 0.0;
      return organicGroundHeight(vx, vz);
    };

    const vertexTintAt = (vx: number, vz: number, out: THREE.Color): THREE.Color => {
      out.setRGB(0, 0, 0);
      let cnt = 0;
      const bx = Math.floor(vx);
      const bz = Math.floor(vz);
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const nb = tileAt(bx + dx, bz + dy);
          if (!nb || nb.kind === 'void') continue;
          this.sectorTintFor(nb.sector, tmpTint);
          out.r += tmpTint.r;
          out.g += tmpTint.g;
          out.b += tmpTint.b;
          cnt++;
        }
      }
      if (cnt > 0) {
        out.r /= cnt;
        out.g /= cnt;
        out.b /= cnt;
      } else {
        out.setRGB(1, 1, 1);
      }
      return out;
    };

    const pushV = (vx: number, vz: number) => {
      const h = vertexHeightAt(vx, vz);
      positions.push(vx, h, vz);
      if (shouldKeepUndulationFlat(vx, vz)) {
        normals.push(0, 1, 0);
      } else {
        const eps = 0.08;
        const dhdx = (organicGroundHeight(vx + eps, vz) - organicGroundHeight(vx - eps, vz)) / (eps * 2);
        const dhdz = (organicGroundHeight(vx, vz + eps) - organicGroundHeight(vx, vz - eps)) / (eps * 2);
        const inv = 1 / Math.hypot(-dhdx, 1, -dhdz);
        normals.push(-dhdx * inv, inv, -dhdz * inv);
      }
      vertexTintAt(vx, vz, cAcc);
      colors.push(cAcc.r, cAcc.g, cAcc.b);
      uvs.push(vx / W, vz / H);
    };

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = tileAt(x, y);
        if (!t || t.kind === 'void' || isWaterKind(t.kind) || t.kind === 'stairs_down') continue;
        // Skip deeply buried interior rock far from any walkable room
        let keep = !isWallLike(t.kind);
        if (!keep) {
          for (let dy = -1; dy <= 1 && !keep; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nb = tileAt(x + dx, y + dy);
              if (nb && nb.kind !== 'wall' && nb.kind !== 'void') {
                keep = true;
                break;
              }
            }
          }
        }
        if (!keep) continue;

        for (let j = 0; j < sub; j++) {
          for (let i = 0; i < sub; i++) {
            const x0 = x + i / sub;
            const x1 = x + (i + 1) / sub;
            const z0 = y + j / sub;
            const z1 = y + (j + 1) / sub;
            // CCW upward-facing triangles (+Y normal)
            pushV(x0, z0);
            pushV(x0, z1);
            pushV(x1, z1);
            pushV(x0, z0);
            pushV(x1, z1);
            pushV(x1, z0);
          }
        }
      }
    }

    const terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    terrainGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    terrainGeo.computeBoundingSphere();

    // Sample 6 albedos + 2 normal maps + 2 splat maps (10 samplers + 1 shadowMap = 11 <= 16 WebGL2 limit!)
    const tGrass = this.textures.get('grass', 1, 1);
    const tDirt = this.textures.get('dirt', 1, 1);
    const tCobble = this.textures.get('cobble', 1, 1);
    const tStone = this.textures.get('stone', 1, 1);
    const tMoss = this.textures.get('moss', 1, 1);
    const tWarren = this.textures.get('warren', 1, 1);

    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.90,
      metalness: 0.0,
      vertexColors: true,
    });

    const mapSize = new THREE.Vector2(W, H);
    terrainMat.customProgramCacheKey = () => 'rw-terrain-splat-v1';
    terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.tSplatA = { value: splatATex };
      shader.uniforms.tSplatB = { value: splatBTex };
      shader.uniforms.tGrass = { value: tGrass.map };
      shader.uniforms.tDirt = { value: tDirt.map };
      shader.uniforms.tCobble = { value: tCobble.map };
      shader.uniforms.tStone = { value: tStone.map };
      shader.uniforms.tMoss = { value: tMoss.map };
      shader.uniforms.tWarren = { value: tWarren.map };
      shader.uniforms.tNormCobble = { value: tCobble.normalMap };
      shader.uniforms.tNormStone = { value: tStone.normalMap };
      shader.uniforms.uMapSize = { value: mapSize };

      shader.vertexShader = 'varying vec3 vTerWorldPos;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 terWp = modelMatrix * vec4(transformed, 1.0);
        vTerWorldPos = terWp.xyz;
        #include <project_vertex>`
      );

      shader.fragmentShader =
        `uniform sampler2D tSplatA;
        uniform sampler2D tSplatB;
        uniform sampler2D tGrass;
        uniform sampler2D tDirt;
        uniform sampler2D tCobble;
        uniform sampler2D tStone;
        uniform sampler2D tMoss;
        uniform sampler2D tWarren;
        uniform sampler2D tNormCobble;
        uniform sampler2D tNormStone;
        uniform vec2 uMapSize;
        varying vec3 vTerWorldPos;

        float terHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }

        float terNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(terHash(i), terHash(i + vec2(1.0, 0.0)), f.x),
            mix(terHash(i + vec2(0.0, 1.0)), terHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        float terFbm(vec2 p) {
          return terNoise(p) * 0.65 + terNoise(p * 2.13 + vec2(5.7, -3.1)) * 0.35;
        }
        \n` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `float terStoneMix = 0.0;
        float terCobbleMix = 0.0;
        float terMossMix = 0.0;
        vec2 terUv = vTerWorldPos.xz * 0.48;
        {
          vec2 baseSplatUv = vTerWorldPos.xz / uMapSize;
          float nx = terFbm(vTerWorldPos.xz * 1.15 + vec2(1.9, 4.3)) - 0.5;
          float nz = terFbm(vTerWorldPos.xz * 1.15 + vec2(-6.1, 2.7)) - 0.5;
          // Perturb terrain borders by +-0.38 tile so straight 90-degree grid seams vanish completely!
          vec2 pSplatUv = clamp(baseSplatUv + vec2(nx, nz) * (0.76 / uMapSize), vec2(0.0), vec2(1.0));

          vec4 sa = texture2D(tSplatA, pSplatUv);
          vec4 sb = texture2D(tSplatB, pSplatUv);
          // Sample cavity AO and fog visibility on lightly-perturbed base UVs so walls stay razor-grounded
          vec4 sbClean = texture2D(tSplatB, clamp(baseSplatUv + vec2(nx, nz) * (0.14 / uMapSize), vec2(0.0), vec2(1.0)));

          vec3 cGrass = texture2D(tGrass, terUv).rgb;
          vec3 cDirt = texture2D(tDirt, terUv * 1.08).rgb;
          vec3 cCobble = texture2D(tCobble, terUv * 1.62).rgb;
          vec3 cStone = texture2D(tStone, terUv * 0.96).rgb;
          vec3 cMoss = texture2D(tMoss, terUv * 1.06).rgb;
          vec3 cWarren = texture2D(tWarren, terUv * 1.02).rgb;

          // Subtle macro hue/value breakup so large fields & boss arena never look tiled
          float mac = terFbm(vTerWorldPos.xz * 0.16);
          vec3 macWash = mix(vec3(0.88, 0.94, 1.04), vec3(1.08, 1.00, 0.89), mac);

          float lG = dot(cGrass, vec3(0.3, 0.59, 0.11));
          float lD = dot(cDirt, vec3(0.3, 0.59, 0.11));
          float lC = dot(cCobble, vec3(0.3, 0.59, 0.11));
          float lS = dot(cStone, vec3(0.3, 0.59, 0.11));
          float lM = dot(cMoss, vec3(0.3, 0.59, 0.11));
          float lW = dot(cWarren, vec3(0.3, 0.59, 0.11));

          // Height-blending: cobblestones poke cleanly through dirt/grass, moss creeps into stone seams!
          float mG = sa.r * (0.44 + lG * 0.50);
          float mD = sa.g * (0.38 + lD * 0.44);
          float mC = sa.b * (0.50 + lC * 0.62);
          float mS = sa.a * (0.46 + lS * 0.52);
          float mM = sb.r * (0.48 + lM * 0.58);
          float mW = sb.g * (0.40 + lW * 0.48);

          float maxH = max(max(max(mG, mD), max(mC, mS)), max(mM, mW));
          float blendW = 0.21;
          float bG = max(mG - (maxH - blendW), 0.0);
          float bD = max(mD - (maxH - blendW), 0.0);
          float bC = max(mC - (maxH - blendW), 0.0);
          float bS = max(mS - (maxH - blendW), 0.0);
          float bM = max(mM - (maxH - blendW), 0.0);
          float bW = max(mW - (maxH - blendW), 0.0);
          float bSum = max(bG + bD + bC + bS + bM + bW, 0.0001);
          bG /= bSum; bD /= bSum; bC /= bSum; bS /= bSum; bM /= bSum; bW /= bSum;

          vec3 alb = cGrass * bG + cDirt * bD + cCobble * bC + cStone * bS + cMoss * bM + cWarren * bW;
          alb *= macWash;

          // Rich indigo-charcoal wall-proximity cavity AO + smooth bilinear fog visibility
          float ao = sbClean.b;
          float vis = sbClean.a;
          alb = mix(alb * vec3(0.46, 0.50, 0.66), alb, smoothstep(0.28, 1.0, ao));
          vec3 dimVisCol = alb * vec3(0.90, 0.94, 1.06);
          alb = mix(dimVisCol, alb, smoothstep(0.45, 0.95, vis)) * max(0.16, vis);

          diffuseColor.rgb *= alb;
          terStoneMix = bS + bM + bW;
          terCobbleMix = bC;
          terMossMix = bM;
        }`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(0.95 - terCobbleMix * 0.16 - terMossMix * 0.12 - terStoneMix * 0.06, 0.68, 0.98);`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 nCob = texture2D(tNormCobble, terUv * 1.62).xyz * 2.0 - 1.0;
          vec3 nSto = texture2D(tNormStone, terUv * 0.96).xyz * 2.0 - 1.0;
          vec3 tn = mix(nCob, nSto, clamp(terStoneMix, 0.0, 1.0));
          float bumpStr = 0.45 + terCobbleMix * 0.55 + terStoneMix * 0.45;
          vec3 tRight = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          vec3 tFwd = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
          normal = normalize(normal + (tRight * tn.x - tFwd * tn.y) * bumpStr);
        }`
      );
    };

    // Chain Ravenswatch gouache light ramp + deep midnight-indigo shadow grading onto the terrain!
    applyEnvironmentStylized(terrainMat, {
      macroScale: 0,
      groundAoHeight: 0,
      rimStrength: 0.04,
      rimPower: 3.2,
      painterlyBands: 0.34,
      shadowTint: 0x111b32,
      shadowTintStrength: 0.38,
      cacheKeyTag: 'rw-terrain-finish',
    });

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.name = 'terrain_splat';
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    this.group.add(terrainMesh);
  }

  private pushDecor(
    decor: TileDecorKind,
    _t: FloorTile,
    x: number,
    y: number,
    tileAt: (x: number, y: number) => FloorTile | null,
    pBarrel: PoolAlloc,
    pFlowers: PoolAlloc,
    pMoss: PoolAlloc,
    pBones: PoolAlloc,
    pCracks: PoolAlloc,
    pRubbleSmall: PoolAlloc
  ): void {
    const yaw = hash2d(x, y, 211) * Math.PI * 2;
    if (decor === 'barrel') {
      let ox = 0;
      let oz = 0;
      if (!tileAt(x - 1, y)?.walkable) ox -= 0.14;
      else if (!tileAt(x + 1, y)?.walkable) ox += 0.14;
      if (!tileAt(x, y - 1)?.walkable) oz -= 0.14;
      else if (!tileAt(x, y + 1)?.walkable) oz += 0.14;
      pushPool(pBarrel, x, y, x + 0.5 + ox, 0, y + 0.5 + oz, 0, yaw, 0, 0.78, 0.78, 0.78, new THREE.Color(0.92, 0.84, 0.72));
    } else if (decor === 'flowers') {
      const palette = [
        new THREE.Color(0.98, 0.86, 0.36),
        new THREE.Color(0.95, 0.92, 0.84),
        new THREE.Color(0.84, 0.68, 0.96),
        new THREE.Color(0.96, 0.62, 0.56),
      ];
      const pick = palette[Math.floor(hash2d(x, y, 223) * palette.length)]!;
      pushPool(pFlowers, x, y, x + 0.5, 0.012, y + 0.5, 0, yaw, 0, 1, 1, 1, pick);
    } else if (decor === 'moss_patch') {
      const g = 0.76 + hash2d(x, y, 227) * 0.28;
      pushPool(pMoss, x, y, x + 0.5, 0.012, y + 0.5, 0, yaw, 0, 0.85 + hash2d(x, y, 229) * 0.3, 1, 0.85 + hash2d(x, y, 233) * 0.3, new THREE.Color(g * 0.74, g * 1.04, g * 0.72));
    } else if (decor === 'bones') {
      const b = 0.84 + hash2d(x, y, 239) * 0.14;
      pushPool(pBones, x, y, x + 0.5, 0.014, y + 0.5, 0, yaw, 0, 0.92, 0.92, 0.92, new THREE.Color(b * 0.94, b * 0.89, b * 0.78));
    } else if (decor === 'cracks') {
      pushPool(pCracks, x, y, x + 0.5, 0.008, y + 0.5, 0, yaw, 0, 0.95, 1, 0.95, new THREE.Color(0.14, 0.14, 0.17));
    } else if (decor === 'rubble_small') {
      const s = 0.78 + hash2d(x, y, 241) * 0.26;
      pushPool(pRubbleSmall, x, y, x + 0.5, 0, y + 0.5, 0, yaw, 0, 1, 1, 1, new THREE.Color(s * 0.92, s * 0.90, s * 0.94));
    }
  }

  // -------------------------------------------------------------------
  // Handcrafted Landmarks & Dynamic Objects
  // -------------------------------------------------------------------

  private buildLifeSpringWater(waterTiles: Array<{ x: number; y: number; deep: boolean }>, tileAt: (x: number, y: number) => FloorTile | null): void {
    const sub = 3;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const depths: number[] = [];
    const shores: number[] = [];

    const isWater = (tx: number, ty: number) => {
      const nb = tileAt(tx, ty);
      return !!nb && isWaterKind(nb.kind);
    };

    const shoreValueAt = (wx: number, wz: number): number => {
      let minDist = 1.6;
      const cx = Math.floor(wx);
      const cz = Math.floor(wz);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!isWater(cx + dx, cz + dy)) {
            const nx = Math.max(cx + dx, Math.min(wx, cx + dx + 1));
            const nz = Math.max(cz + dy, Math.min(wz, cz + dy + 1));
            const d = Math.hypot(wx - nx, wz - nz);
            if (d < minDist) minDist = d;
          }
        }
      }
      return Math.min(1, minDist / 0.85);
    };

    const depthValueAt = (wx: number, wz: number): number => {
      const d = Math.hypot(wx - 43.0, wz - 12.5);
      return Math.max(0, Math.min(1, 1.0 - (d - 0.55) / 2.6));
    };

    const pushVert = (wx: number, wz: number) => {
      positions.push(wx, -0.055, wz);
      normals.push(0, 1, 0);
      uvs.push(wx * 0.25, wz * 0.25);
      depths.push(depthValueAt(wx, wz));
      shores.push(shoreValueAt(wx, wz));
    };

    for (const wt of waterTiles) {
      for (let j = 0; j < sub; j++) {
        for (let i = 0; i < sub; i++) {
          const x0 = wt.x + i / sub;
          const x1 = wt.x + (i + 1) / sub;
          const z0 = wt.y + j / sub;
          const z1 = wt.y + (j + 1) / sub;
          pushVert(x0, z0);
          pushVert(x0, z1);
          pushVert(x1, z1);
          pushVert(x0, z0);
          pushVert(x1, z1);
          pushVert(x1, z0);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
    geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shores, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.waterMaterial = mat;
    const waterMesh = new THREE.Mesh(geo, mat);
    waterMesh.name = 'life_spring_water';
    waterMesh.renderOrder = 2;
    this.group.add(waterMesh);

    const ringGeo = new THREE.RingGeometry(0.68, 0.88, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.32, 1.45, 1.25),
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.springRingMat = ringMat;
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(42.95, -0.45, 12.5);
    this.group.add(ringMesh);

    const crystalGeo = new THREE.OctahedronGeometry(0.22, 0);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x3ef0dd,
      emissive: 0x26e5c8,
      emissiveIntensity: 1.9,
      roughness: 0.15,
      metalness: 0.1,
    });
    for (const [cx, cy, cz, s] of [
      [42.5, -0.58, 12.2, 1.1],
      [43.4, -0.54, 12.8, 0.9],
      [42.9, -0.62, 12.6, 1.35],
    ] as const) {
      const m = new THREE.Mesh(crystalGeo, crystalMat);
      m.position.set(cx, cy, cz);
      m.scale.set(s * 0.7, s * 1.4, s * 0.7);
      m.rotation.set(0.2, cx, 0.1);
      this.group.add(m);
    }

    const shaftSpecs = [
      { rBot: 2.35, rTop: 1.05, h: 7.4, op: 0.11, tiltX: 0.10, tiltZ: -0.06, color: new THREE.Color(0.28, 1.05, 0.94) },
      { rBot: 1.55, rTop: 0.72, h: 6.2, op: 0.14, tiltX: 0.10, tiltZ: -0.06, color: new THREE.Color(0.45, 1.15, 1.02) },
      { rBot: 3.15, rTop: 1.55, h: 8.6, op: 0.06, tiltX: 0.12, tiltZ: -0.08, color: new THREE.Color(0.22, 0.85, 0.82) },
    ];
    for (const spec of shaftSpecs) {
      const sGeo = new THREE.CylinderGeometry(spec.rTop, spec.rBot, spec.h, 24, 1, true);
      sGeo.translate(0, spec.h * 0.5, 0);
      const u = {
        uTime: { value: 0 },
        uOpacity: { value: spec.op },
        uColor: { value: spec.color },
      };
      this.shaftUniformsList.push(u);
      const sMat = new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: SHAFT_VERTEX_SHADER,
        fragmentShader: SHAFT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const cone = new THREE.Mesh(sGeo, sMat);
      cone.position.set(42.5, -0.05, 12.5);
      cone.rotation.set(spec.tiltX, 0, spec.tiltZ);
      cone.renderOrder = 3;
      this.group.add(cone);
    }
  }

  private buildMuralDetail(x: number, y: number, tileAt: (x: number, y: number) => FloorTile | null): void {
    const faceSouth = tileAt(x, y + 1)?.walkable ?? true;
    const faceZ = faceSouth ? y + 1.012 : y - 0.012;
    const rotY = faceSouth ? 0 : Math.PI;
    const frameGroup = new THREE.Group();
    frameGroup.position.set(x + 0.5, 1.25, faceZ);
    frameGroup.rotation.y = rotY;

    const muralMat = this.getPbrMaterial('mural', {
      roughness: 0.72,
      metalness: 0.1,
      emissive: 0x3ecfb8,
      emissiveIntensity: 0.78,
    });
    this.murals.push({ mat: muralMat, phase: x * 0.7 + y * 1.1 });

    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.48, 0.045), muralMat);
    frameGroup.add(plaque);

    const trimMat = this.getPbrMaterial('brass', { roughness: 0.42, metalness: 0.78 });
    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.08, 0.075), trimMat);
    topTrim.position.y = 0.76;
    const botTrim = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.08, 0.075), trimMat);
    botTrim.position.y = -0.76;
    frameGroup.add(topTrim, botTrim);

    const sigilMat = new THREE.MeshStandardMaterial({
      color: 0xf7e1a1,
      emissive: 0x62f0d8,
      emissiveIntensity: 1.45,
      roughness: 0.25,
    });
    const sigil = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 6, 20), sigilMat);
    sigil.position.z = 0.032;
    frameGroup.add(sigil);

    this.group.add(frameGroup);
  }

  private buildCaveMouth(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);

    const stoneMat = this.getPbrMaterial('wall', { normalScale: 1.25, roughness: 0.94 });
    const capMat = this.getPbrMaterial('wall_top', { normalScale: 1.0, roughness: 0.95 });
    const mossMat = this.getPbrMaterial('moss', { normalScale: 0.9, roughness: 0.96 });

    for (const sx of [-1, 1] as const) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.35, 1.05), stoneMat);
      jamb.position.set(sx * 0.68, 1.175, -0.05);
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      g.add(jamb);

      const base = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 1.18), capMat);
      base.position.set(sx * 0.68, 0.18, -0.05);
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);
    }

    const archCount = 9;
    const archR = 0.72;
    for (let i = 0; i < archCount; i++) {
      const a = (i / (archCount - 1)) * Math.PI;
      const isKey = i === 4;
      const bw = isKey ? 0.32 : 0.25;
      const bh = isKey ? 0.42 : 0.32;
      const vBlock = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, isKey ? 1.12 : 1.02), capMat);
      vBlock.position.set(Math.cos(a) * archR, 1.62 + Math.sin(a) * archR, -0.04);
      vBlock.rotation.z = a - Math.PI * 0.5;
      vBlock.castShadow = true;
      vBlock.receiveShadow = true;
      g.add(vBlock);
    }

    // Preserved dark cliff brow blending seamlessly into the north cliff wall
    const cliffMat = this.getPbrMaterial('wall', { normalScale: 1.15, roughness: 0.94, color: 0x7d7a7e });
    const brow = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.44, 1.06), cliffMat);
    brow.position.set(0, 2.34, -0.14);
    brow.castShadow = true;
    brow.receiveShadow = true;
    g.add(brow);

    const portalMat = new THREE.MeshBasicMaterial({ color: 0x050509 });
    const portalBack = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 2.15), portalMat);
    portalBack.position.set(0, 1.05, -0.44);
    g.add(portalBack);

    const portalArch = new THREE.Mesh(new THREE.CircleGeometry(0.56, 16, 0, Math.PI), portalMat);
    portalArch.position.set(0, 1.62, -0.43);
    g.add(portalArch);

    const threshold = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.06, 0.55), capMat);
    threshold.position.set(0, 0.03, 0.22);
    threshold.receiveShadow = true;
    g.add(threshold);

    // Sculpted organic cliff rock boulders framing the cave entrance
    const boulderGeo = this.buildSculptedBoulderGeometry(0.36, 7);
    const boulderData: Array<[number, number, number, number, number]> = [
      [-1.12, 0.0, 0.22, 1.25, 1.12],
      [1.10, 0.0, 0.26, 1.18, 1.06],
      [-0.94, 0.0, 0.54, 0.72, 0.62],
      [0.98, 0.0, 0.48, 0.68, 0.58],
      [-0.58, 2.52, -0.04, 0.92, 0.50],
      [0.54, 2.48, 0.02, 0.88, 0.46],
    ];
    for (const [bx, by, bz, bs, sy] of boulderData) {
      const m = new THREE.Mesh(boulderGeo, by > 2 ? mossMat : cliffMat);
      m.position.set(bx, by, bz);
      m.scale.set(bs, sy, bs);
      m.rotation.set(0, bz * 3.1 + bx * 1.4, 0);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }

    const emberMat = new THREE.MeshStandardMaterial({ color: 0xffaa44, emissive: 0xff6e20, emissiveIntensity: 2.6, roughness: 0.4 });
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.5, metalness: 0.82 });
    for (const sx of [-1, 1] as const) {
      const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.03, 0.28, 6), ironMat);
      holder.position.set(sx * 0.62, 1.48, 0.52);
      holder.rotation.x = 0.26;
      g.add(holder);

      const fg = new THREE.Group();
      fg.position.set(sx * 0.62, 1.66, 0.56);
      const tA = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 6), emberMat);
      const tB = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 5), emberMat);
      tB.rotation.z = 0.25;
      tA.position.y = 0.08;
      tB.position.y = 0.06;
      fg.add(tA, tB);
      g.add(fg);
      this.flames.push({ group: fg, tongueA: tA, tongueB: tB, emberMat, phase: sx * 1.7, baseScale: 0.88, isCampfire: false });
    }

    this.group.add(g);
  }

  private buildStairsDown(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);

    const stoneMat = this.getPbrMaterial('stone', { normalScale: 1.0, roughness: 0.88 });
    const capMat = this.getPbrMaterial('wall_top', { normalScale: 1.0, roughness: 0.92 });
    const darkMat = new THREE.MeshBasicMaterial({ color: 0x05080c });

    const pit = new THREE.Mesh(new THREE.BoxGeometry(0.98, 1.25, 0.94), darkMat);
    pit.position.set(0.06, -0.66, 0);
    g.add(pit);

    const steps = 7;
    for (let i = 0; i < steps; i++) {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.82), stoneMat);
      const sx = -0.38 + i * 0.135;
      const sy = -0.06 - i * 0.135;
      tread.position.set(sx, sy, 0);
      tread.receiveShadow = true;
      g.add(tread);
    }

    for (const sz of [-1, 1] as const) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.52, 0.14), capMat);
      rail.position.set(0, 0.24, sz * 0.45);
      rail.castShadow = true;
      rail.receiveShadow = true;
      g.add(rail);
    }

    const runeMat = new THREE.MeshStandardMaterial({
      color: 0x7ef7e4,
      emissive: 0x3adcc8,
      emissiveIntensity: 1.85,
      roughness: 0.2,
      metalness: 0.2,
    });
    this.stairRuneMat = runeMat;

    for (const sz of [-1, 1] as const) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.05, 0.18), capMat);
      post.position.set(-0.46, 0.52, sz * 0.46);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);

      const band = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 0.20), runeMat);
      band.position.set(-0.46, 0.78, sz * 0.46);
      g.add(band);

      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), runeMat);
      gem.position.set(-0.46, 1.15, sz * 0.46);
      g.add(gem);
    }

    this.group.add(g);
  }

  private buildDoor(t: FloorTile, x: number, y: number, tileAt: (x: number, y: number) => FloorTile | null): void {
    const k = t.kind as 'door_wood' | 'door_iron' | 'door_shortcut' | 'door_boss';
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);

    const stoneMat = this.getPbrMaterial('wall_top', { normalScale: 1.05, roughness: 0.92 });
    const ironMat = this.getPbrMaterial('iron', { normalScale: 0.85, roughness: 0.48, metalness: 0.84 });
    const brassMat = this.getPbrMaterial('brass', { roughness: 0.36, metalness: 0.86 });

    const wallNS = !tileAt(x, y - 1)?.walkable && !tileAt(x, y + 1)?.walkable;
    const isBoss = k === 'door_boss';
    const alongZ = isBoss ? true : wallNS;

    if (isBoss) {
      // Twin crimson cathedral doors across (65,20) and (65,21) — preserving exact 0.96 flush leaves!
      const isNorthHalf = tileAt(x, y + 1)?.kind === 'door_boss';
      const bossSide: -1 | 1 = isNorthHalf ? -1 : 1;

      const jambBase = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.28, 0.26), stoneMat);
      jambBase.position.set(0, 0.14, bossSide * 0.46);
      jambBase.castShadow = true;
      jambBase.receiveShadow = true;
      g.add(jambBase);

      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.48, 0.20), stoneMat);
      jamb.position.set(0, 1.24, bossSide * 0.46);
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      g.add(jamb);

      // Curved gothic arch voussoirs sweeping cleanly across the monumental twin gates
      const seamZ = isNorthHalf ? 0.50 : -0.50;
      for (let i = 0; i < 4; i++) {
        const a = isNorthHalf ? Math.PI - (i / 3) * (Math.PI * 0.48) : (i / 3) * (Math.PI * 0.48);
        const isKey = i === 3;
        const vBlock = new THREE.Mesh(
          new THREE.BoxGeometry(isKey ? 0.42 : 0.38, isKey ? 0.34 : 0.28, isKey ? 0.28 : 0.26),
          stoneMat
        );
        vBlock.position.set(0, 2.26 + Math.sin(a) * 0.40, seamZ + Math.cos(a) * 0.96);
        vBlock.rotation.x = Math.cos(a) * -0.45;
        vBlock.castShadow = true;
        g.add(vBlock);
      }

      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 1.12), stoneMat);
      lintel.position.set(0, 2.34, 0);
      lintel.castShadow = true;
      lintel.receiveShadow = true;
      g.add(lintel);

      const pivot = new THREE.Group();
      pivot.position.set(0, 0, bossSide * 0.46);

      const leafDir = -bossSide;
      const crimsonMat = this.getPbrMaterial('cloth_red', { color: 0xa82a2a, normalScale: 0.9, roughness: 0.72, metalness: 0.08 });
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.18, 0.96), crimsonMat);
      leaf.position.set(0, 1.09, leafDir * 0.48);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      pivot.add(leaf);

      for (const ry of [0.35, 1.08, 1.85]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.96), ironMat);
        strap.position.set(0, ry, leafDir * 0.48);
        pivot.add(strap);
      }

      const sealMat = new THREE.MeshStandardMaterial({
        color: 0xffe296,
        emissive: 0xffb636,
        emissiveIntensity: 1.95,
        roughness: 0.25,
        metalness: 0.6,
      });
      const halfArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.042, 8, 18, Math.PI),
        sealMat
      );
      halfArc.rotation.y = Math.PI * 0.5;
      halfArc.rotation.z = isNorthHalf ? -Math.PI * 0.5 : Math.PI * 0.5;
      halfArc.position.set(-0.082, 1.24, leafDir * 0.96);
      pivot.add(halfArc);

      const halfArcBack = halfArc.clone();
      halfArcBack.position.x = 0.082;
      pivot.add(halfArcBack);

      const knocker = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 6, 12), brassMat);
      knocker.rotation.y = Math.PI * 0.5;
      knocker.position.set(-0.09, 1.08, leafDir * 0.72);
      pivot.add(knocker);

      g.add(pivot);
      this.group.add(g);
      const isOpen = t.walkable && t.transparent;
      this.doors.push({
        tx: x,
        ty: y,
        group: g,
        kind: k,
        pivotA: pivot,
        portcullis: null,
        sealMat,
        bossSide,
        openProgress: isOpen ? 1 : 0,
      });
      return;
    }

    // Standard single doorway with curved 7-block stone voussoir arch & stepped jamb plinths!
    if (alongZ) g.rotation.y = Math.PI * 0.5;

    for (const sx of [-1, 1] as const) {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.36), stoneMat);
      plinth.position.set(sx * 0.45, 0.12, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      g.add(plinth);

      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.88, 0.30), stoneMat);
      jamb.position.set(sx * 0.45, 1.06, 0);
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      g.add(jamb);

      const impost = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.10, 0.35), stoneMat);
      impost.position.set(sx * 0.45, 2.00, 0);
      impost.castShadow = true;
      g.add(impost);
    }

    // Curved 7-block stone voussoir arch ring crowning the doorway
    const vCount = 7;
    for (let i = 0; i < vCount; i++) {
      const a = (i / (vCount - 1)) * Math.PI;
      const isKey = i === 3;
      const vb = new THREE.Mesh(
        new THREE.BoxGeometry(isKey ? 0.21 : 0.18, isKey ? 0.28 : 0.20, isKey ? 0.38 : 0.33),
        stoneMat
      );
      vb.position.set(Math.cos(a) * 0.43, 2.02 + Math.sin(a) * 0.42, 0);
      vb.rotation.z = a - Math.PI * 0.5;
      vb.castShadow = true;
      vb.receiveShadow = true;
      g.add(vb);
    }

    if (k === 'door_shortcut') {
      const port = new THREE.Group();
      for (let i = -3; i <= 3; i++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.08, 6), ironMat);
        bar.position.set(i * 0.115, 1.08, 0);
        bar.castShadow = true;
        port.add(bar);
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.12, 5), ironMat);
        spike.rotation.x = Math.PI;
        spike.position.set(i * 0.115, 0.06, 0);
        port.add(spike);
      }
      for (const ry of [0.35, 1.05, 1.75]) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.065, 0.07), ironMat);
        cross.position.set(0, ry, 0);
        cross.castShadow = true;
        port.add(cross);
      }
      g.add(port);
      this.group.add(g);
      this.doors.push({
        tx: x,
        ty: y,
        group: g,
        kind: k,
        pivotA: port,
        portcullis: port,
        sealMat: null,
        bossSide: 0,
        openProgress: t.walkable ? 1 : 0,
      });
      return;
    }

    const pivot = new THREE.Group();
    pivot.position.set(-0.37, 0, 0);
    const leafMat = k === 'door_iron'
      ? ironMat
      : this.getPbrMaterial('wood_dark', { normalScale: 1.0, roughness: 0.86 });
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.74, 2.02, 0.10), leafMat);
    leaf.position.set(0.37, 1.01, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    pivot.add(leaf);

    for (const ry of [0.42, 1.04, 1.66]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.075, 0.125), ironMat);
      band.position.set(0.37, ry, 0);
      pivot.add(band);
    }
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 10), brassMat);
    handle.position.set(0.64, 1.04, 0.07);
    const handleBack = handle.clone();
    handleBack.position.z = -0.07;
    pivot.add(handle, handleBack);

    g.add(pivot);
    this.group.add(g);
    this.doors.push({
      tx: x,
      ty: y,
      group: g,
      kind: k,
      pivotA: pivot,
      portcullis: null,
      sealMat: null,
      bossSide: 0,
      openProgress: t.walkable ? 1 : 0,
    });
  }

  private buildLever(t: FloorTile, x: number, y: number, tileAt: (x: number, y: number) => FloorTile | null): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);
    if (!tileAt(x, y - 1)?.walkable) g.rotation.y = 0;
    else if (!tileAt(x - 1, y)?.walkable) g.rotation.y = Math.PI * 0.5;

    const stoneMat = this.getPbrMaterial('stone', { roughness: 0.9 });
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.45, metalness: 0.85 });
    const woodMat = this.getPbrMaterial('wood', { roughness: 0.88 });
    const brassMat = this.getPbrMaterial('brass', { roughness: 0.35, metalness: 0.86 });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.54), stoneMat);
    plinth.position.y = 0.07;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.36), ironMat);
    housing.position.y = 0.18;
    g.add(housing);

    const pivot = new THREE.Group();
    pivot.position.y = 0.18;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.62, 8), woodMat);
    shaft.position.y = 0.31;
    shaft.castShadow = true;
    pivot.add(shaft);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), brassMat);
    knob.position.y = 0.64;
    pivot.add(knob);

    const isOn = t.kind === 'lever_on';
    pivot.rotation.x = isOn ? 0.62 : -0.62;
    g.add(pivot);

    const gemMat = new THREE.MeshStandardMaterial({
      color: isOn ? 0x62f5a8 : 0xff9a38,
      emissive: isOn ? 0x2de582 : 0xc95e1a,
      emissiveIntensity: isOn ? 1.85 : 0.9,
      roughness: 0.25,
    });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.052, 0), gemMat);
    gem.position.set(0, 0.18, 0.24);
    g.add(gem);

    this.group.add(g);
    this.levers.push({ tx: x, ty: y, group: g, handlePivot: pivot, gemMat, onProgress: isOn ? 1 : 0 });
  }

  private buildChest(t: FloorTile, x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);
    g.rotation.y = -Math.PI * 0.5;

    const woodMat = this.getPbrMaterial('wood_dark', { normalScale: 1.0, roughness: 0.85 });
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.44, metalness: 0.84 });
    const brassMat = this.getPbrMaterial('brass', { roughness: 0.34, metalness: 0.88 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.38, 0.52), woodMat);
    body.position.y = 0.19;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    for (const sx of [-0.30, 0.30] as const) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.40, 0.55), ironMat);
      band.position.set(sx, 0.19, 0);
      g.add(band);
    }

    const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.06), brassMat);
    lockPlate.position.set(0, 0.30, 0.27);
    g.add(lockPlate);

    const lining = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.04, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x5c181e, roughness: 0.9 })
    );
    lining.position.y = 0.365;
    g.add(lining);

    const gleamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.5, 1.18, 0.38),
      transparent: true,
      opacity: t.kind === 'chest_open' ? 0.65 : 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const gleam = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.34), gleamMat);
    gleam.rotation.x = -Math.PI * 0.5;
    gleam.position.y = 0.39;
    g.add(gleam);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.38, -0.26);
    const lidGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.76, 12, 1, false, 0, Math.PI);
    lidGeo.rotateZ(Math.PI * 0.5);
    const lid = new THREE.Mesh(lidGeo, woodMat);
    lid.position.set(0, 0, 0.26);
    lid.castShadow = true;
    lid.receiveShadow = true;
    lidPivot.add(lid);

    for (const sx of [-0.30, 0.30] as const) {
      const lBandGeo = new THREE.CylinderGeometry(0.275, 0.275, 0.068, 12, 1, false, 0, Math.PI);
      lBandGeo.rotateZ(Math.PI * 0.5);
      const lb = new THREE.Mesh(lBandGeo, ironMat);
      lb.position.set(sx, 0, 0.26);
      lidPivot.add(lb);
    }

    const isOpen = t.kind === 'chest_open';
    lidPivot.rotation.x = isOpen ? -1.72 : 0;
    g.add(lidPivot);

    this.group.add(g);
    this.chests.push({ tx: x, ty: y, group: g, lidPivot, gleamMesh: gleam, openProgress: isOpen ? 1 : 0 });
  }

  private buildTrap(
    kind: 'spike_trap' | 'pressure_plate' | 'poison_vent' | 'flame_jet' | 'snare_trap',
    x: number,
    y: number
  ): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);
    const key = `${x},${y}`;

    const ironMat = this.getPbrMaterial('iron', { roughness: 0.42, metalness: 0.86 });
    const brassMat = this.getPbrMaterial('brass', { roughness: 0.42, metalness: 0.8 });
    const stoneMat = this.getPbrMaterial('stone', { roughness: 0.9 });

    if (kind === 'spike_trap') {
      const pit = new THREE.Mesh(
        new THREE.BoxGeometry(0.84, 0.04, 0.84),
        new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.95 })
      );
      pit.position.y = 0.008;
      g.add(pit);

      for (const p of [-0.39, -0.13, 0.13, 0.39]) {
        const bx = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.032, 0.06), ironMat);
        bx.position.set(0, 0.025, p);
        bx.receiveShadow = true;
        const bz = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.032, 0.84), ironMat);
        bz.position.set(p, 0.025, 0);
        bz.receiveShadow = true;
        g.add(bx, bz);
      }

      const spikeGroup = new THREE.Group();
      const spGeo = new THREE.ConeGeometry(0.055, 0.58, 6);
      spGeo.translate(0, 0.29, 0);
      const spMat = new THREE.MeshStandardMaterial({ color: 0xbac4cf, roughness: 0.24, metalness: 0.92 });
      for (const ox of [-0.26, 0, 0.26]) {
        for (const oz of [-0.26, 0, 0.26]) {
          const sp = new THREE.Mesh(spGeo, spMat);
          sp.position.set(ox, 0, oz);
          sp.castShadow = true;
          spikeGroup.add(sp);
        }
      }
      spikeGroup.position.y = -0.52;
      g.add(spikeGroup);

      const glowMat = new THREE.MeshStandardMaterial({
        color: 0x3b1818,
        emissive: 0xd93829,
        emissiveIntensity: 0.0,
        roughness: 0.6,
      });
      const rim = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.74), glowMat);
      rim.rotation.x = -Math.PI * 0.5;
      rim.position.y = 0.029;
      g.add(rim);

      this.group.add(g);
      this.traps.push({ tx: x, ty: y, key, kind, group: g, partA: spikeGroup, partB: null, glowMat, extraMesh: null, animVal: 0 });
    } else if (kind === 'pressure_plate') {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.022, 0.88), ironMat);
      collar.position.y = 0.011;
      collar.receiveShadow = true;
      g.add(collar);

      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.068, 0.74), stoneMat);
      slab.position.y = 0.044;
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);

      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xc29e5f,
        emissive: 0xe69838,
        emissiveIntensity: 0.06,
        roughness: 0.5,
      });
      const glyph = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.19, 4), glowMat);
      glyph.rotation.x = -Math.PI * 0.5;
      glyph.rotation.z = Math.PI * 0.25;
      glyph.position.y = 0.080;
      g.add(glyph);

      this.group.add(g);
      this.traps.push({ tx: x, ty: y, key, kind, group: g, partA: slab, partB: glyph, glowMat, extraMesh: null, animVal: 0 });
    } else if (kind === 'poison_vent') {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.40, 0.06, 8), brassMat);
      collar.position.y = 0.03;
      collar.receiveShadow = true;
      g.add(collar);

      const holeMat = new THREE.MeshStandardMaterial({
        color: 0x162b16,
        emissive: 0x4ae632,
        emissiveIntensity: 0.25,
        roughness: 0.55,
      });
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.062, 8), holeMat);
      hole.position.y = 0.031;
      g.add(hole);

      for (const offset of [-0.14, 0, 0.14]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.025, 0.04), ironMat);
        bar.position.set(0, 0.064, offset);
        g.add(bar);
      }

      const vaporMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.45, 1.45, 0.35),
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const vapor = new THREE.Mesh(new THREE.ConeGeometry(0.44, 1.15, 12, 1, true), vaporMat);
      vapor.rotation.x = Math.PI;
      vapor.position.y = 0.62;
      g.add(vapor);

      this.group.add(g);
      this.traps.push({ tx: x, ty: y, key, kind, group: g, partA: vapor, partB: null, glowMat: holeMat, extraMesh: vapor, animVal: 0 });
    } else if (kind === 'flame_jet') {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.05, 8), ironMat);
      plate.position.y = 0.025;
      plate.receiveShadow = true;
      g.add(plate);

      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.14, 10), brassMat);
      nozzle.position.y = 0.09;
      nozzle.castShadow = true;
      g.add(nozzle);

      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x3b1a0c,
        emissive: 0xff6218,
        emissiveIntensity: 0.32,
        roughness: 0.45,
      });
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.15, 8), coreMat);
      core.position.y = 0.095;
      g.add(core);

      const jetMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.4, 1.12, 0.28),
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.48, 10), jetMat);
      jet.position.y = 0.85;
      g.add(jet);

      this.group.add(g);
      this.traps.push({ tx: x, ty: y, key, kind, group: g, partA: jet, partB: null, glowMat: coreMat, extraMesh: jet, animVal: 0 });
    } else {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.032, 6, 16), ironMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.036;
      g.add(ring);

      const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.03, 10), brassMat);
      pan.position.y = 0.028;
      g.add(pan);

      const buildJaw = (side: -1 | 1): THREE.Group => {
        const jg = new THREE.Group();
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.024, 6, 12, Math.PI), ironMat);
        jg.add(arc);
        for (let i = 1; i < 6; i++) {
          const a = (i / 6) * Math.PI;
          const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.085, 4), ironMat);
          tooth.position.set(Math.cos(a) * 0.275, Math.sin(a) * 0.275, 0);
          tooth.rotation.z = a + Math.PI * 0.5;
          jg.add(tooth);
        }
        jg.position.y = 0.04;
        jg.rotation.x = side > 0 ? 1.38 : -1.38;
        return jg;
      };

      const jawL = buildJaw(-1);
      const jawR = buildJaw(1);
      g.add(jawL, jawR);

      this.group.add(g);
      this.traps.push({ tx: x, ty: y, key, kind, group: g, partA: jawL, partB: jawR, glowMat: null, extraMesh: null, animVal: 1.38 });
    }
  }

  private buildWell(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);

    const cobbleMat = this.getPbrMaterial('wall', { repeatX: 2, repeatY: 1, normalScale: 1.0, roughness: 0.92 });
    const woodMat = this.getPbrMaterial('wood_dark', { normalScale: 0.95, roughness: 0.90 });
    const roofMat = this.getPbrMaterial('roof_tile', { repeatX: 2, repeatY: 1, normalScale: 1.0, roughness: 0.85 });
    const hayMat = this.getPbrMaterial('hay', { roughness: 0.95 });
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.45, metalness: 0.82 });

    const pts = [
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.49, 0.0),
      new THREE.Vector2(0.50, 0.68),
      new THREE.Vector2(0.54, 0.72),
      new THREE.Vector2(0.54, 0.82),
      new THREE.Vector2(0.30, 0.82),
      new THREE.Vector2(0.30, 0.0),
    ];
    const ringGeo = new THREE.LatheGeometry(pts, 18);
    const ring = new THREE.Mesh(ringGeo, cobbleMat);
    ring.castShadow = true;
    ring.receiveShadow = true;
    g.add(ring);

    const waterDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.31, 16),
      new THREE.MeshStandardMaterial({ color: 0x16424a, roughness: 0.14, metalness: 0.55 })
    );
    waterDisc.rotation.x = -Math.PI * 0.5;
    waterDisc.position.y = 0.52;
    g.add(waterDisc);

    for (const sx of [-0.42, 0.42] as const) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.55, 0.10), woodMat);
      post.position.set(sx, 1.48, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
    }

    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.96, 10), woodMat);
    axle.rotation.z = Math.PI * 0.5;
    axle.position.set(0, 1.38, 0);
    g.add(axle);

    const ropeCoil = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 10), hayMat);
    ropeCoil.rotation.z = Math.PI * 0.5;
    ropeCoil.position.set(0, 1.38, 0);
    g.add(ropeCoil);

    const dropRope = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.58, 6), hayMat);
    dropRope.position.set(0, 1.06, 0);
    g.add(dropRope);

    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.08, 0.18, 10), woodMat);
    bucket.position.set(0, 0.72, 0);
    g.add(bucket);

    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.04), ironMat);
    crank.position.set(0.52, 1.46, 0);
    g.add(crank);

    for (const sz of [-1, 1] as const) {
      const slope = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.68), roofMat);
      slope.position.set(0, 2.26, sz * 0.26);
      slope.rotation.x = sz * 0.58;
      slope.castShadow = true;
      slope.receiveShadow = true;
      g.add(slope);
    }
    const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.22, 8), woodMat);
    ridge.rotation.z = Math.PI * 0.5;
    ridge.position.set(0, 2.46, 0);
    g.add(ridge);

    this.group.add(g);
  }

  private buildBoardPost(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);
    g.rotation.y = -0.35;

    const woodMat = this.getPbrMaterial('wood_dark', { roughness: 0.90 });
    const plankMat = this.getPbrMaterial('wood', { roughness: 0.88 });
    const roofMat = this.getPbrMaterial('roof_tile', { roughness: 0.86 });

    for (const sx of [-0.46, 0.46] as const) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.85, 0.11), woodMat);
      post.position.set(sx, 0.925, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
    }

    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.72, 0.07), plankMat);
    panel.position.set(0, 1.28, 0);
    panel.castShadow = true;
    panel.receiveShadow = true;
    g.add(panel);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.07, 0.42), roofMat);
    hood.position.set(0, 1.78, 0);
    hood.rotation.x = 0.22;
    hood.castShadow = true;
    g.add(hood);

    const paperColors = [0xf2e4c4, 0xe8d5ad, 0xf7edd4, 0xe5cfa0, 0xefe0bc];
    const sealMat = new THREE.MeshStandardMaterial({ color: 0xa62626, roughness: 0.5 });
    const spots: Array<[number, number, number, number]> = [
      [-0.28, 1.40, 0.08, 1.0],
      [-0.02, 1.38, -0.06, 0.95],
      [0.26, 1.36, 0.11, 0.90],
      [-0.18, 1.12, -0.09, 0.92],
      [0.16, 1.11, 0.05, 1.0],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [px, py, rot, sc] = spots[i]!;
      const pMat = new THREE.MeshStandardMaterial({ color: paperColors[i % paperColors.length], roughness: 0.85 });
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.20 * sc, 0.24 * sc, 0.012), pMat);
      sheet.position.set(px, py, 0.042);
      sheet.rotation.z = rot;
      g.add(sheet);

      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 6), sealMat);
      pin.position.set(px, py + 0.08 * sc, 0.052);
      g.add(pin);
    }

    this.group.add(g);
  }

  private buildBrazier(x: number, y: number, isVillageCampfire: boolean): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);

    const ironMat = this.getPbrMaterial('iron', { roughness: 0.48, metalness: 0.82 });
    const emberMat = new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: 0xff6a1a,
      emissiveIntensity: isVillageCampfire ? 2.6 : 2.8,
      roughness: 0.35,
    });

    if (isVillageCampfire) {
      // Kept strictly below y=0.72 so town3d.ts cooking tripod clears cleanly!
      const stoneMat = this.getPbrMaterial('wall', { roughness: 0.94 });
      const stoneGeo = this.buildSculptedBoulderGeometry(0.115, 3);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const st = new THREE.Mesh(stoneGeo, stoneMat);
        st.position.set(Math.cos(a) * 0.41, 0.0, Math.sin(a) * 0.41);
        st.scale.set(1.25, 0.88, 1.0);
        st.rotation.y = a;
        st.castShadow = true;
        st.receiveShadow = true;
        g.add(st);
      }
      const ashBed = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.38, 0.08, 12),
        new THREE.MeshStandardMaterial({ color: 0x261f1e, roughness: 0.98 })
      );
      ashBed.position.y = 0.04;
      g.add(ashBed);

      const woodMat = this.getPbrMaterial('bark', { roughness: 0.96 });
      for (let i = 0; i < 3; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.56, 7), woodMat);
        log.position.set(0, 0.13, 0);
        log.rotation.set(Math.PI * 0.42, (i / 3) * Math.PI * 2, 0.2);
        g.add(log);
      }

      const coals = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.07, 10), emberMat);
      coals.position.y = 0.11;
      g.add(coals);

      const fg = new THREE.Group();
      fg.position.y = 0.18;
      const tA = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 7), emberMat);
      tA.position.y = 0.20;
      const tB = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.34, 6), emberMat);
      tB.position.set(0.06, 0.16, -0.04);
      tB.rotation.z = -0.18;
      fg.add(tA, tB);
      g.add(fg);

      this.flames.push({ group: fg, tongueA: tA, tongueB: tB, emberMat, phase: x * 0.9 + y * 0.7, baseScale: 0.92, isCampfire: true });
    } else {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.025, 0.52, 6), ironMat);
        leg.position.set(Math.cos(a) * 0.24, 0.24, Math.sin(a) * 0.24);
        leg.rotation.set(Math.sin(a) * 0.28, 0, -Math.cos(a) * 0.28);
        leg.castShadow = true;
        g.add(leg);
      }
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.20, 0.24, 12), ironMat);
      bowl.position.y = 0.48;
      bowl.castShadow = true;
      bowl.receiveShadow = true;
      g.add(bowl);

      const coals = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.24, 0.09, 10), emberMat);
      coals.position.y = 0.58;
      g.add(coals);

      const fg = new THREE.Group();
      fg.position.y = 0.62;
      const tA = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.38, 7), emberMat);
      tA.position.y = 0.18;
      const tB = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.30, 6), emberMat);
      tB.position.set(-0.05, 0.14, 0.05);
      tB.rotation.z = 0.2;
      fg.add(tA, tB);
      g.add(fg);

      this.flames.push({ group: fg, tongueA: tA, tongueB: tB, emberMat, phase: x * 1.1 + y * 0.5, baseScale: 1.0, isCampfire: false });
    }

    this.group.add(g);
  }

  private buildBrazierUnlit(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.56, metalness: 0.78 });
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.18, 0.24, 12), ironMat);
    bowl.position.y = 0.44;
    bowl.castShadow = true;
    g.add(bowl);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.024, 0.46, 6), ironMat);
      leg.position.set(Math.cos(a) * 0.22, 0.22, Math.sin(a) * 0.22);
      g.add(leg);
    }
    this.group.add(g);
  }

  private buildAnvil(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);
    g.rotation.y = -0.35;

    const barkMat = this.getPbrMaterial('bark', { roughness: 0.96 });
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.36, metalness: 0.90 });

    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.35, 0.40, 12), barkMat);
    stump.position.y = 0.20;
    stump.castShadow = true;
    stump.receiveShadow = true;
    g.add(stump);

    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.325, 0.045, 12), ironMat);
    hoop.position.y = 0.34;
    g.add(hoop);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.28), ironMat);
    foot.position.y = 0.44;
    foot.castShadow = true;
    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.18), ironMat);
    waist.position.y = 0.55;
    waist.castShadow = true;
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.22), ironMat);
    face.position.set(-0.04, 0.69, 0);
    face.castShadow = true;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.34, 8), ironMat);
    horn.rotation.z = -Math.PI * 0.5;
    horn.position.set(0.39, 0.69, 0);
    horn.castShadow = true;
    g.add(foot, waist, face, horn);

    this.group.add(g);
  }

  private buildNoteScroll(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x + 0.5, 0, y + 0.5);

    const scroll = new THREE.Group();
    scroll.position.y = 0.36;
    scroll.rotation.set(0.28, hash2d(x, y, 251) * Math.PI * 2, 0.18);

    const paperMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c4,
      emissive: 0xe6ad38,
      emissiveIntensity: 0.92,
      roughness: 0.55,
    });
    const rollMat = this.getPbrMaterial('wood_dark', { roughness: 0.85 });
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xb82424, roughness: 0.4 });

    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.26), paperMat);
    scroll.add(sheet);

    for (const sx of [-0.18, 0.18] as const) {
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.30, 8), rollMat);
      roller.rotation.x = Math.PI * 0.5;
      roller.position.set(sx, 0.01, 0);
      scroll.add(roller);
    }

    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.018, 8), waxMat);
    seal.position.set(0.06, 0.02, 0.04);
    scroll.add(seal);

    g.add(scroll);

    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.55, 1.18, 0.42),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.32, 20), haloMat);
    halo.rotation.x = -Math.PI * 0.5;
    halo.position.y = 0.03;
    g.add(halo);

    this.group.add(g);
    this.notes.push({ group: g, scroll, haloMat, baseY: 0.36, phase: x * 0.8 + y * 1.3 });
  }

  private buildWallSconces(lights: MapLight[], tileAt: (x: number, y: number) => FloorTile | null): void {
    const ironMat = this.getPbrMaterial('iron', { roughness: 0.48, metalness: 0.85 });
    const placedWalls = new Set<string>();

    for (const l of lights) {
      if (l.color !== 'torch' && l.color !== 'boss' && l.color !== 'mural') continue;
      let mount: { wx: number; wz: number; nx: number; nz: number } | null = null;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
        const nb = tileAt(l.x + dx, l.y + dy);
        if (nb && nb.kind === 'wall') {
          const wk = `${l.x + dx},${l.y + dy},${dx},${dy}`;
          if (!placedWalls.has(wk)) {
            placedWalls.add(wk);
            mount = { wx: l.x + dx + 0.5 - dx * 0.52, wz: l.y + dy + 0.5 - dy * 0.52, nx: -dx, nz: -dy };
            break;
          }
        }
      }
      if (!mount) continue;

      const fg = new THREE.Group();
      fg.position.set(mount.wx + mount.nx * 0.08, 1.56, mount.wz + mount.nz * 0.08);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.06), ironMat);
      bracket.position.y = -0.14;
      fg.add(bracket);

      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.04, 0.14, 6), ironMat);
      cup.position.y = -0.02;
      fg.add(cup);

      const isBoss = l.color === 'boss';
      const isMural = l.color === 'mural';
      const emberMat = new THREE.MeshStandardMaterial({
        color: isBoss ? 0xff6248 : isMural ? 0xc2a5ff : 0xffb347,
        emissive: isBoss ? 0xe62e1e : isMural ? 0x8062ff : 0xff6e18,
        emissiveIntensity: 2.5,
        roughness: 0.35,
      });
      const tA = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 6), emberMat);
      tA.position.y = 0.14;
      const tB = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 5), emberMat);
      tB.position.set(0.03, 0.10, -0.02);
      tB.rotation.z = -0.22;
      fg.add(tA, tB);

      this.group.add(fg);
      this.flames.push({ group: fg, tongueA: tA, tongueB: tB, emberMat, phase: l.x * 1.3 + l.y * 0.9, baseScale: 0.95, isCampfire: false });
    }
  }

  // -------------------------------------------------------------------
  // Sculpted Gothic & Painterly Procedural Geometries
  // -------------------------------------------------------------------

  private buildGothicWallBodyGeometry(): THREE.BufferGeometry {
    // Bottom anchored at y=0 for seamless south-wall cutaway scaling:
    // flared sloped plinth base -> chamfered shaft -> corbel shoulder
    return buildChamferedPrism([
      { half: 0.545, chamfer: 0.055, y: 0.0, v: 0.0 },
      { half: 0.545, chamfer: 0.055, y: 0.10, v: 0.10 },
      { half: 0.502, chamfer: 0.048, y: 0.36, v: 0.38 },
      { half: 0.502, chamfer: 0.048, y: 2.16, v: 1.92 },
      { half: 0.528, chamfer: 0.052, y: 2.40, v: 2.16 },
    ]);
  }

  private buildGothicWallCapGeometry(): THREE.BufferGeometry {
    // Overhanging beveled chiseled cornice cap (bottom anchored at y=0)
    return buildChamferedPrism([
      { half: 0.555, chamfer: 0.062, y: 0.0, v: 0.0 },
      { half: 0.555, chamfer: 0.062, y: 0.08, v: 0.35 },
      { half: 0.505, chamfer: 0.072, y: WALL_CAP_H, v: 1.0 },
    ]);
  }

  private buildWallQuoinGeometry(): THREE.BufferGeometry {
    // Stepped gothic corner buttress pilaster with alternating quoined stone blocks
    const geos: THREE.BufferGeometry[] = [];
    const base = buildChamferedPrism([
      { half: 0.17, chamfer: 0.035, y: 0.0, v: 0.0 },
      { half: 0.16, chamfer: 0.032, y: 0.40, v: 0.4 },
      { half: 0.125, chamfer: 0.025, y: 0.56, v: 0.56 },
      { half: 0.125, chamfer: 0.025, y: 2.38, v: 2.2 },
    ]);
    geos.push(base);

    const quoinHeights = [0.68, 1.04, 1.40, 1.76, 2.10];
    for (let i = 0; i < quoinHeights.length; i++) {
      const qy = quoinHeights[i]!;
      const wide = i % 2 === 0;
      const q = new THREE.BoxGeometry(wide ? 0.28 : 0.22, 0.22, wide ? 0.22 : 0.28);
      q.translate(0, qy, 0);
      geos.push(q);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildSculptedBoulderGeometry(radius: number, seed: number): THREE.BufferGeometry {
    const geo = new THREE.DodecahedronGeometry(radius, 1);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n1 = Math.sin(x * 4.2 + seed) * Math.cos(y * 3.8 - seed * 0.7) * Math.sin(z * 4.6 + seed * 1.3);
      const n2 = Math.cos((x + z) * 6.5 - y * 3.2) * 0.5;
      const disp = 1.0 + n1 * 0.20 + n2 * 0.09;
      let ny = y * disp;
      // Flatten underside so boulders sit firmly planted in soil/cliff base
      if (ny < -radius * 0.35) ny = -radius * 0.35 + (ny + radius * 0.35) * 0.2;
      pos.setXYZ(i, x * disp, ny + radius * 0.42, z * disp);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  private buildCopingSlabGeometry(): THREE.BufferGeometry {
    return buildChamferedPrism([
      { half: 0.50, chamfer: 0.08, y: -0.09, v: 0 },
      { half: 0.50, chamfer: 0.08, y: 0.05, v: 0.6 },
      { half: 0.46, chamfer: 0.10, y: 0.095, v: 1 },
    ]);
  }

  private buildFlagstoneGeometry(): THREE.BufferGeometry {
    const geo = new THREE.CylinderGeometry(0.28, 0.33, 0.036, 7);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const warp = 1.0 + Math.sin(Math.atan2(z, x) * 3.0 + 0.8) * 0.14;
      pos.setXYZ(i, x * warp * 1.18, y, z * warp * 0.88);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  private buildGrassTuftGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const uv: number[] = [];
    const blades = 5;
    for (let b = 0; b < blades; b++) {
      const yaw = (b / blades) * Math.PI * 2 + (b % 2) * 0.24;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const lean = 0.08 + (b % 3) * 0.04;
      const h = 0.24 + (b % 3) * 0.075;
      const w0 = 0.048;
      const w1 = 0.030;
      const ox = Math.cos(yaw + 0.9) * 0.045;
      const oz = Math.sin(yaw + 0.9) * 0.045;

      const x0L = ox - sinY * w0;
      const z0L = oz + cosY * w0;
      const x0R = ox + sinY * w0;
      const z0R = oz - cosY * w0;

      const x1L = ox + cosY * (lean * 0.45) - sinY * w1;
      const z1L = oz + sinY * (lean * 0.45) + cosY * w1;
      const x1R = ox + cosY * (lean * 0.45) + sinY * w1;
      const z1R = oz + sinY * (lean * 0.45) - cosY * w1;

      const xT = ox + cosY * lean;
      const zT = oz + sinY * lean;

      // Lower quad
      pos.push(x0L, -0.01, z0L, x0R, -0.01, z0R, x1R, h * 0.56, z1R);
      uv.push(0, 0, 1, 0, 1, 0.55);
      pos.push(x0L, -0.01, z0L, x1R, h * 0.56, z1R, x1L, h * 0.56, z1L);
      uv.push(0, 0, 1, 0.55, 0, 0.55);
      // Curved tapered tip triangle
      pos.push(x1L, h * 0.56, z1L, x1R, h * 0.56, z1R, xT, h, zT);
      uv.push(0, 0.55, 1, 0.55, 0.5, 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    softenCanopyNormals(geo, 0, -0.25, 0, 0.92, 0.85);
    geo.computeBoundingSphere();
    return geo;
  }

  private buildFernGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const uv: number[] = [];
    const fronds = 6;
    for (let f = 0; f < fronds; f++) {
      const yaw = (f / fronds) * Math.PI * 2 + (f % 2) * 0.16;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const len = 0.36 + (f % 2) * 0.09;
      const archH = 0.24 + (f % 3) * 0.04;
      const wMid = 0.105;

      const x0L = -sinY * 0.03;
      const z0L = cosY * 0.03;
      const x0R = sinY * 0.03;
      const z0R = -cosY * 0.03;

      const xmL = cosY * (len * 0.55) - sinY * wMid;
      const zmL = sinY * (len * 0.55) + cosY * wMid;
      const xmR = cosY * (len * 0.55) + sinY * wMid;
      const zmR = sinY * (len * 0.55) - cosY * wMid;

      const xt = cosY * len;
      const zt = sinY * len;

      pos.push(x0L, 0.02, z0L, x0R, 0.02, z0R, xmR, archH, zmR);
      uv.push(0, 0, 1, 0, 1, 0.55);
      pos.push(x0L, 0.02, z0L, xmR, archH, zmR, xmL, archH, zmL);
      uv.push(0, 0, 1, 0.55, 0, 0.55);
      pos.push(xmL, archH, zmL, xmR, archH, zmR, xt, 0.08, zt);
      uv.push(0, 0.55, 1, 0.55, 0.5, 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    softenCanopyNormals(geo, 0, -0.3, 0, 0.85, 0.9);
    geo.computeBoundingSphere();
    return geo;
  }

  private buildArrowSlitInsertGeometry(): THREE.BufferGeometry {
    const slot = new THREE.BoxGeometry(0.46, 0.18, 0.04);
    const barL = new THREE.BoxGeometry(0.03, 0.18, 0.055);
    barL.translate(-0.12, 0, 0);
    const barR = new THREE.BoxGeometry(0.03, 0.18, 0.055);
    barR.translate(0.12, 0, 0);
    const out = mergeGeometriesSimple([slot, barL, barR]);
    slot.dispose();
    barL.dispose();
    barR.dispose();
    return out;
  }

  private buildPillarGeometry(): THREE.BufferGeometry {
    // Stepped gothic plinth -> molded collar -> fluted 12-sided tapered column -> neck ring -> lotus capital -> abacus
    const geos: THREE.BufferGeometry[] = [];
    const plinth = buildChamferedPrism([
      { half: 0.44, chamfer: 0.07, y: 0.0, v: 0 },
      { half: 0.44, chamfer: 0.07, y: 0.18, v: 0.25 },
      { half: 0.37, chamfer: 0.09, y: 0.28, v: 0.4 },
    ]);
    geos.push(plinth);

    const torusBase = new THREE.TorusGeometry(0.30, 0.055, 7, 12);
    torusBase.rotateX(Math.PI * 0.5);
    torusBase.translate(0, 0.32, 0);
    geos.push(torusBase);

    // Fluted 12-sided column shaft with subtle carved concave channels
    const shaft = new THREE.CylinderGeometry(0.26, 0.31, 1.66, 24, 2);
    const sp = shaft.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i);
      const vz = sp.getZ(i);
      const ang = Math.atan2(vz, vx);
      const flute = 1.0 - Math.pow(Math.abs(Math.sin(ang * 4.0)), 2.0) * 0.085;
      sp.setX(i, vx * flute);
      sp.setZ(i, vz * flute);
    }
    shaft.translate(0, 1.19, 0);
    shaft.computeVertexNormals();
    geos.push(shaft);

    const neckBand = new THREE.TorusGeometry(0.27, 0.042, 6, 12);
    neckBand.rotateX(Math.PI * 0.5);
    neckBand.translate(0, 2.02, 0);
    geos.push(neckBand);

    const capFlare = new THREE.CylinderGeometry(0.42, 0.27, 0.24, 8);
    capFlare.translate(0, 2.16, 0);
    geos.push(capFlare);

    const abacus = buildChamferedPrism([
      { half: 0.45, chamfer: 0.06, y: 2.28, v: 0 },
      { half: 0.45, chamfer: 0.06, y: 2.42, v: 0.35 },
    ]);
    geos.push(abacus);

    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildOakTrunkGeometry(): THREE.BufferGeometry {
    // Gnarled curved main trunk + 4 buttress roots + 3 crooked branches
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.04, 0.55, -0.02),
      new THREE.Vector3(-0.06, 1.18, 0.05),
      new THREE.Vector3(0.03, 1.85, -0.03),
    ]);
    const trunk = new THREE.TubeGeometry(curve, 10, 0.22, 8, false);
    const tp = trunk.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < tp.count; i++) {
      const y = tp.getY(i);
      const t = Math.max(0, Math.min(1, y / 1.85));
      const c = curve.getPoint(t);
      const scale = 1.24 - t * 0.62;
      tp.setX(i, c.x + (tp.getX(i) - c.x) * scale);
      tp.setZ(i, c.z + (tp.getZ(i) - c.z) * scale);
    }
    trunk.computeVertexNormals();

    const geos: THREE.BufferGeometry[] = [trunk];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.35;
      const rc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a) * 0.14, 0.36, Math.sin(a) * 0.14),
        new THREE.Vector3(Math.cos(a) * 0.32, 0.12, Math.sin(a) * 0.32),
        new THREE.Vector3(Math.cos(a) * 0.44, -0.02, Math.sin(a) * 0.44),
      ]);
      geos.push(new THREE.TubeGeometry(rc, 5, 0.085, 6, false));
    }

    const branchSpecs: Array<[number, number, number, number, number]> = [
      [0.02, 1.32, 0.02, 0.56, 0.22],
      [-0.04, 1.44, 0.04, -0.52, -0.26],
      [0.0, 1.56, -0.02, 0.18, 0.52],
    ];
    for (const [bx, by, bz, dx, dz] of branchSpecs) {
      const bc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(bx, by, bz),
        new THREE.Vector3(bx + dx * 0.55, by + 0.34, bz + dz * 0.55),
        new THREE.Vector3(bx + dx, by + 0.56, bz + dz),
      ]);
      geos.push(new THREE.TubeGeometry(bc, 5, 0.068, 6, false));
    }

    const out = mergeGeometriesSimple(geos);
    const uvAttr = out.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getY(i), uvAttr.getX(i));
      }
    }
    for (const g of geos) g.dispose();
    return out;
  }

  private buildOakCanopyGeometry(): THREE.BufferGeometry {
    // 7 overlapping softly sculpted rounded bough clusters with radial-upward painted normals!
    const lobes: Array<[number, number, number, number, number, number]> = [
      [0.0, 2.28, 0.0, 0.78, 0.56, 0.74],
      [0.54, 2.02, 0.24, 0.56, 0.44, 0.52],
      [-0.50, 1.98, -0.22, 0.54, 0.42, 0.56],
      [0.16, 2.06, -0.48, 0.48, 0.40, 0.46],
      [-0.18, 2.08, 0.48, 0.50, 0.40, 0.48],
      [-0.22, 2.58, 0.18, 0.48, 0.42, 0.46],
      [0.24, 2.54, -0.18, 0.46, 0.40, 0.44],
    ];
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < lobes.length; i++) {
      const [lx, ly, lz, sx, sy, sz] = lobes[i]!;
      const g = new THREE.SphereGeometry(1.0, 8, 6);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const puff = 1.0 + Math.sin(vx * 3.8 + i * 2.1) * Math.cos(vz * 3.5 - i * 1.4) * 0.13 + Math.sin(vy * 4.5 + i) * 0.06;
        pos.setXYZ(v, vx * sx * puff + lx, vy * sy * puff + ly, vz * sz * puff + lz);
      }
      g.computeVertexNormals();
      // Blend toward overall crown radial normal so boughs shade like a single lush painted crown
      softenCanopyNormals(g, lx * 0.35, 1.85, lz * 0.35, 0.84, 0.38);
      geos.push(g);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildPineTrunkGeometry(): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.025, 0.65, 0.02),
      new THREE.Vector3(0.02, 1.35, -0.015),
      new THREE.Vector3(0, 2.05, 0),
    ]);
    const trunk = new THREE.TubeGeometry(curve, 8, 0.16, 7, false);
    const tp = trunk.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < tp.count; i++) {
      const y = tp.getY(i);
      const t = Math.max(0, Math.min(1, y / 2.05));
      const c = curve.getPoint(t);
      const s = 1.30 - t * 0.72;
      tp.setX(i, c.x + (tp.getX(i) - c.x) * s);
      tp.setZ(i, c.z + (tp.getZ(i) - c.z) * s);
    }
    trunk.computeVertexNormals();
    const geos: THREE.BufferGeometry[] = [trunk];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const rc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a) * 0.12, 0.28, Math.sin(a) * 0.12),
        new THREE.Vector3(Math.cos(a) * 0.34, -0.02, Math.sin(a) * 0.34),
      ]);
      geos.push(new THREE.TubeGeometry(rc, 3, 0.068, 5, false));
    }
    const out = mergeGeometriesSimple(geos);
    const uvAttr = out.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getY(i), uvAttr.getX(i));
      }
    }
    for (const g of geos) g.dispose();
    return out;
  }

  private buildPineCanopyGeometry(): THREE.BufferGeometry {
    // 5 lush scalloped drooping needle-bough whorls (rounded painted tiers — zero plastic cones!)
    const tiers: Array<[number, number, number, number]> = [
      [1.36, 0.94, 0.44, 7],
      [1.86, 0.80, 0.42, 7],
      [2.32, 0.65, 0.39, 6],
      [2.76, 0.48, 0.36, 6],
      [3.16, 0.28, 0.34, 5],
    ];
    const geos: THREE.BufferGeometry[] = [];
    for (let t = 0; t < tiers.length; t++) {
      const [cy, rad, h, scallops] = tiers[t]!;
      const g = new THREE.SphereGeometry(1.0, 10, 5);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const ang = Math.atan2(vz, vx) + t * 0.55;
        const scallop = 0.86 + 0.19 * Math.sin(ang * scallops);
        // Droop lower skirt gently outward like real spruce boughs weighed down in twilight
        const skirt = vy < 0.05 ? 1.18 - vy * 0.35 : 0.96 - vy * 0.45;
        const droop = vy < 0.0 ? Math.abs(Math.sin(ang * scallops)) * -0.14 : 0.0;
        pos.setXYZ(i, vx * rad * scallop * skirt, cy + vy * h + droop, vz * rad * scallop * skirt);
      }
      g.computeVertexNormals();
      softenCanopyNormals(g, 0, cy - 0.55, 0, 0.80, 0.48);
      geos.push(g);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildBushGeometry(): THREE.BufferGeometry {
    // 5 plump overlapping rounded foliage cushions with smooth upward painted normals
    const puffs: Array<[number, number, number, number, number, number]> = [
      [0.0, 0.26, 0.0, 0.42, 0.30, 0.38],
      [0.26, 0.20, 0.17, 0.29, 0.24, 0.28],
      [-0.24, 0.20, -0.16, 0.28, 0.22, 0.28],
      [0.18, 0.19, -0.22, 0.24, 0.20, 0.24],
      [-0.16, 0.22, 0.22, 0.25, 0.21, 0.24],
    ];
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < puffs.length; i++) {
      const [px, py, pz, sx, sy, sz] = puffs[i]!;
      const g = new THREE.SphereGeometry(1.0, 7, 5);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const bump = 1.0 + Math.sin(vx * 4.2 + i) * Math.cos(vz * 4.2 - i) * 0.10;
        pos.setXYZ(v, vx * sx * bump + px, Math.max(0.0, vy * sy * bump + py), vz * sz * bump + pz);
      }
      g.computeVertexNormals();
      softenCanopyNormals(g, 0, 0.05, 0, 0.80, 0.42);
      geos.push(g);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildBushBerriesGeometry(): THREE.BufferGeometry {
    const geos: THREE.BufferGeometry[] = [];
    const pts: Array<[number, number, number]> = [
      [0.24, 0.34, 0.26],
      [-0.22, 0.32, 0.18],
      [0.06, 0.44, -0.20],
      [0.34, 0.26, 0.04],
      [-0.14, 0.38, -0.26],
    ];
    for (const [bx, by, bz] of pts) {
      const s = new THREE.SphereGeometry(0.036, 6, 5);
      s.translate(bx, by, bz);
      geos.push(s);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildLanternBodyGeometry(): THREE.BufferGeometry {
    const base = new THREE.CylinderGeometry(0.11, 0.16, 0.28, 8);
    base.translate(0, 0.14, 0);
    const pole = new THREE.CylinderGeometry(0.04, 0.058, 2.38, 8);
    pole.translate(0, 1.38, 0);
    const arm = new THREE.BoxGeometry(0.46, 0.045, 0.045);
    arm.translate(0.21, 2.52, 0);
    const brace = new THREE.BoxGeometry(0.28, 0.032, 0.032);
    brace.rotateZ(0.72);
    brace.translate(0.11, 2.40, 0);
    const hood = new THREE.ConeGeometry(0.18, 0.14, 6);
    hood.translate(0.40, 2.38, 0);
    const bottomCap = new THREE.CylinderGeometry(0.11, 0.05, 0.08, 6);
    bottomCap.translate(0.40, 2.02, 0);
    const chain = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 5);
    chain.translate(0.40, 2.46, 0);
    const out = mergeGeometriesSimple([base, pole, arm, brace, hood, bottomCap, chain]);
    base.dispose();
    pole.dispose();
    arm.dispose();
    brace.dispose();
    hood.dispose();
    bottomCap.dispose();
    chain.dispose();
    return out;
  }

  private buildLanternGlowGeometry(): THREE.BufferGeometry {
    const glass = new THREE.CylinderGeometry(0.105, 0.09, 0.26, 6);
    glass.translate(0.40, 2.19, 0);
    return glass;
  }

  private buildCrateGeometry(): THREE.BufferGeometry {
    const core = new THREE.BoxGeometry(0.64, 0.62, 0.64);
    core.translate(0, 0.31, 0);
    const topRim = new THREE.BoxGeometry(0.70, 0.06, 0.70);
    topRim.translate(0, 0.59, 0);
    const botRim = new THREE.BoxGeometry(0.70, 0.06, 0.70);
    botRim.translate(0, 0.03, 0);
    const out = mergeGeometriesSimple([core, topRim, botRim]);
    core.dispose();
    topRim.dispose();
    botRim.dispose();
    return out;
  }

  private buildBarrelBodyGeometry(): THREE.BufferGeometry {
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.23, 0.0),
      new THREE.Vector2(0.28, 0.22),
      new THREE.Vector2(0.295, 0.39),
      new THREE.Vector2(0.28, 0.56),
      new THREE.Vector2(0.23, 0.78),
      new THREE.Vector2(0.0, 0.78),
    ];
    return new THREE.LatheGeometry(pts, 12);
  }

  private buildOilBarrelBandGeometry(): THREE.BufferGeometry {
    const h1 = new THREE.CylinderGeometry(0.265, 0.265, 0.045, 12);
    h1.translate(0, 0.14, 0);
    const h2 = new THREE.CylinderGeometry(0.302, 0.302, 0.065, 12);
    h2.translate(0, 0.39, 0);
    const h3 = new THREE.CylinderGeometry(0.265, 0.265, 0.045, 12);
    h3.translate(0, 0.64, 0);
    const out = mergeGeometriesSimple([h1, h2, h3]);
    h1.dispose();
    h2.dispose();
    h3.dispose();
    return out;
  }

  private buildRubbleGeometry(): THREE.BufferGeometry {
    const geos: THREE.BufferGeometry[] = [];
    const specs: Array<[number, number, number, number, number, number]> = [
      [0.0, 0.12, 0.0, 0.26, 0.18, 0.22],
      [-0.22, 0.09, 0.14, 0.18, 0.13, 0.17],
      [0.21, 0.10, -0.15, 0.20, 0.14, 0.18],
      [0.14, 0.07, 0.22, 0.14, 0.10, 0.12],
      [-0.18, 0.08, -0.20, 0.15, 0.11, 0.14],
    ];
    for (const [x, y, z, sx, sy, sz] of specs) {
      const d = new THREE.DodecahedronGeometry(1.0, 0);
      d.scale(sx, sy, sz);
      d.rotateY(x * 4.5 + z * 2.1);
      d.translate(x, y, z);
      geos.push(d);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildFlowerClusterGeometry(): THREE.BufferGeometry {
    const geos: THREE.BufferGeometry[] = [];
    const pts: Array<[number, number]> = [
      [-0.22, -0.14],
      [0.18, -0.18],
      [0.04, 0.14],
      [-0.18, 0.22],
      [0.24, 0.10],
    ];
    for (const [fx, fz] of pts) {
      const blossom = new THREE.CylinderGeometry(0.055, 0.025, 0.045, 5);
      blossom.translate(fx, 0.06, fz);
      geos.push(blossom);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  private buildMossPatchGeometry(): THREE.BufferGeometry {
    const p1 = new THREE.CylinderGeometry(0.28, 0.34, 0.02, 7);
    p1.scale(1.1, 1, 0.85);
    const p2 = new THREE.CylinderGeometry(0.18, 0.22, 0.022, 7);
    p2.translate(0.18, 0, 0.14);
    const out = mergeGeometriesSimple([p1, p2]);
    p1.dispose();
    p2.dispose();
    return out;
  }

  private buildBonesGeometry(): THREE.BufferGeometry {
    const b1 = new THREE.CylinderGeometry(0.024, 0.024, 0.38, 5);
    b1.rotateZ(Math.PI * 0.5);
    b1.rotateY(0.45);
    b1.translate(-0.08, 0.025, 0.06);
    const b2 = new THREE.CylinderGeometry(0.020, 0.020, 0.28, 5);
    b2.rotateZ(Math.PI * 0.5);
    b2.rotateY(-0.85);
    b2.translate(0.12, 0.025, -0.10);
    const skull = new THREE.DodecahedronGeometry(0.075, 0);
    skull.scale(1.1, 0.88, 1.0);
    skull.translate(0.02, 0.065, 0.08);
    const out = mergeGeometriesSimple([b1, b2, skull]);
    b1.dispose();
    b2.dispose();
    skull.dispose();
    return out;
  }

  private buildCracksGeometry(): THREE.BufferGeometry {
    const c1 = new THREE.BoxGeometry(0.58, 0.008, 0.028);
    c1.rotateY(0.52);
    const c2 = new THREE.BoxGeometry(0.32, 0.008, 0.024);
    c2.rotateY(-0.62);
    c2.translate(0.12, 0, 0.09);
    const out = mergeGeometriesSimple([c1, c2]);
    c1.dispose();
    c2.dispose();
    return out;
  }

  private buildSmallRubbleGeometry(): THREE.BufferGeometry {
    const geos: THREE.BufferGeometry[] = [];
    for (const [x, z, r] of [
      [-0.14, 0.12, 0.078],
      [0.12, -0.10, 0.065],
      [0.02, 0.04, 0.056],
    ] as const) {
      const d = new THREE.DodecahedronGeometry(r, 1);
      d.scale(1.22, 0.68, 1.04);
      d.translate(x, r * 0.36, z);
      geos.push(d);
    }
    const out = mergeGeometriesSimple(geos);
    for (const g of geos) g.dispose();
    return out;
  }

  // -------------------------------------------------------------------
  // Fog, Visibility & Dynamic Tile Sync
  // -------------------------------------------------------------------

  private computeVisFactor(t: FloorTile, idx: number, inVillageSector: boolean): number {
    if (inVillageSector) {
      if (t.sector === 'village') return 1.0;
      if (this.villageAdjacentWall[idx] === 1) return 0.72;
    }
    if (t.fog === 2) return 1.0;
    if (t.fog === 1 || t.discovered) return 0.54;
    return 0.18;
  }

  private syncFogAndDirty(core: GameState, forceAll = false): void {
    const W = this.width;
    const H = this.height;
    const inVillageSector = core.currentSector === 'village';
    this.dirtyMeshes.clear();
    this.splatDirtyA = false;
    this.splatDirtyB = false;

    for (let y = 0; y < H; y++) {
      const row = core.tiles[y];
      if (!row) continue;
      for (let x = 0; x < W; x++) {
        const t = row[x];
        if (!t) continue;
        const idx = y * W + x;

        const prevKind = this.lastTileKinds[idx];
        const prevLoot = this.lastTileLooted[idx] ?? 0;
        const prevInsp = this.lastTileInspected[idx] ?? 0;
        const curLoot = t.containerLooted ? 1 : 0;
        const curInsp = t.inspected ? 1 : 0;

        if (prevKind !== t.kind || prevLoot !== curLoot || prevInsp !== curInsp) {
          this.handleTileStateChange(t, prevKind ?? t.kind, idx);
          this.lastTileKinds[idx] = t.kind;
          this.lastTileLooted[idx] = curLoot;
          this.lastTileInspected[idx] = curInsp;
        }

        const visF = this.computeVisFactor(t, idx, inVillageSector);
        const visCode = Math.round(visF * 100);
        if (!forceAll && this.lastTileVisCode[idx] === visCode) continue;
        this.lastTileVisCode[idx] = visCode;

        // Update terrain fog visibility alpha byte directly inside tSplatB
        const sbIdx = idx * 4 + 3;
        const visByte = Math.round(visF * 255);
        if (this.splatBData[sbIdx] !== visByte) {
          this.splatBData[sbIdx] = visByte;
          this.splatDirtyB = true;
        }

        const refs = this.tileRefs[idx];
        if (refs && refs.length > 0) {
          for (let i = 0; i < refs.length; i++) {
            const ref = refs[i]!;
            this._color.copy(ref.baseColor).multiplyScalar(visF);
            if (visCode === 54) {
              this._color.r *= 0.90;
              this._color.g *= 0.94;
              this._color.b *= 1.06;
            }
            ref.mesh.setColorAt(ref.index, this._color);
            this.dirtyMeshes.add(ref.mesh);
          }
        }
      }
    }

    for (const mesh of this.dirtyMeshes) {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (this.splatDirtyA && this.splatATex) {
      this.splatATex.needsUpdate = true;
      this.splatDirtyA = false;
    }
    if (this.splatDirtyB && this.splatBTex) {
      this.splatBTex.needsUpdate = true;
      this.splatDirtyB = false;
    }
  }

  private handleTileStateChange(t: FloorTile, prevKind: TileKind, idx: number): void {
    // Secret wall opened -> hide wall/cap & update splat texel to clean stone_floor (floor quad already lives underneath!)
    if (prevKind === 'secret_wall' && t.kind !== 'secret_wall') {
      const cutIdx = this.cutawayByTile[idx] ?? -1;
      if (cutIdx >= 0) {
        const entry = this.cutawayEntries[cutIdx];
        if (entry) {
          entry.hidden = true;
          this._scale.set(0, 0, 0);
          this._pos.set(entry.tx + 0.5, -10, entry.ty + 0.5);
          this._quat.identity();
          this._mat4.compose(this._pos, this._quat, this._scale);
          entry.bodyMesh.setMatrixAt(entry.bodyIndex, this._mat4);
          this.dirtyMatrixMeshes.add(entry.bodyMesh);
          if (entry.capMesh && entry.capIndex >= 0) {
            entry.capMesh.setMatrixAt(entry.capIndex, this._mat4);
            this.dirtyMatrixMeshes.add(entry.capMesh);
          }
        }
      }
      const o = idx * 4;
      this.splatAData[o] = 0;
      this.splatAData[o + 1] = 0;
      this.splatAData[o + 2] = 0;
      this.splatAData[o + 3] = 255;
      this.splatBData[o] = 0;
      this.splatBData[o + 1] = 0;
      this.splatBData[o + 2] = 255;
      this.splatDirtyA = true;
      this.splatDirtyB = true;
    }

    // Crate looted or broken -> hide crate geometry
    if (prevKind === 'crate' && (t.kind !== 'crate' || t.containerLooted)) {
      const refs = this.crateRefs.get(idx);
      if (refs) {
        this._scale.set(0, 0, 0);
        this._pos.set(0, -10, 0);
        this._quat.identity();
        this._mat4.compose(this._pos, this._quat, this._scale);
        for (const r of refs) {
          r.mesh.setMatrixAt(r.index, this._mat4);
          this.dirtyMatrixMeshes.add(r.mesh);
        }
      }
    }

    // Oil barrel burst -> hide barrel and spawn rubble chunk from reserve pool
    if (prevKind === 'oil_barrel' && t.kind !== 'oil_barrel') {
      const refs = this.oilBarrelRefs.get(idx);
      if (refs) {
        this._scale.set(0, 0, 0);
        this._pos.set(0, -10, 0);
        this._quat.identity();
        this._mat4.compose(this._pos, this._quat, this._scale);
        for (const r of refs) {
          r.mesh.setMatrixAt(r.index, this._mat4);
          this.dirtyMatrixMeshes.add(r.mesh);
        }
      }
      if (!this.rubblePlacedKeys.has(idx) && this.rubbleReservePool && this.rubbleReservePool.used < this.rubbleReservePool.max) {
        this.rubblePlacedKeys.add(idx);
        const slot = this.rubbleReservePool.used++;
        const tx = idx % this.width;
        const ty = Math.floor(idx / this.width);
        this._pos.set(tx + 0.5, 0, ty + 0.5);
        this._euler.set(0, hash2d(tx, ty, 311) * Math.PI * 2, 0);
        this._quat.setFromEuler(this._euler);
        this._scale.set(0.92, 0.72, 0.92);
        this._mat4.compose(this._pos, this._quat, this._scale);
        this.rubbleReservePool.mesh.setMatrixAt(slot, this._mat4);
        this._color.setRGB(0.62, 0.54, 0.48);
        this.rubbleReservePool.mesh.setColorAt(slot, this._color);
        this.dirtyMatrixMeshes.add(this.rubbleReservePool.mesh);
        this.dirtyMeshes.add(this.rubbleReservePool.mesh);
      }
    }
  }

  // -------------------------------------------------------------------
  // Per-frame Update (Zero Allocations)
  // -------------------------------------------------------------------

  update(rt: RealtimeState, camPos: THREE.Vector3, dt: number): void {
    if (!this.built) return;
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    this.elapsed += clampedDt;
    const t = this.elapsed;

    // 1. Shaders
    if (this.waterMaterial) {
      const uTime = this.waterMaterial.uniforms['uTime'];
      if (uTime) uTime.value = t;
    }
    this.foliageUniforms.uTime.value = t;
    for (let i = 0; i < this.shaftUniformsList.length; i++) {
      this.shaftUniformsList[i]!.uTime.value = t;
    }

    // 2. Dynamic tile state & fog tint updates
    this.dirtyMatrixMeshes.clear();
    this.syncFogAndDirty(rt.core, false);

    // 3. South-wall, quoin & pillar cutaway smoothing along 3D sightline camPos -> player
    this.updateCutaway(rt, camPos, clampedDt);

    for (const mesh of this.dirtyMatrixMeshes) {
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Doors & Portcullises
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i]!;
      const tile = rt.core.tiles[d.ty]?.[d.tx];
      const wantOpen = !tile
        ? false
        : d.kind === 'door_boss'
          ? tile.walkable && tile.transparent
          : tile.walkable;
      const target = wantOpen ? 1 : 0;
      const step = clampedDt * 4.2;
      if (Math.abs(d.openProgress - target) > 0.001) {
        d.openProgress += Math.sign(target - d.openProgress) * Math.min(step, Math.abs(target - d.openProgress));
      }
      const e = 1 - (1 - d.openProgress) * (1 - d.openProgress);
      if (d.portcullis) {
        d.portcullis.position.y = e * 1.98;
      } else if (d.kind === 'door_boss') {
        d.pivotA.rotation.y = -d.bossSide * e * 1.38;
        if (d.sealMat) {
          const pulse = 0.85 + 0.15 * Math.sin(t * 2.8);
          d.sealMat.emissiveIntensity = (1.95 * (1 - e * 0.72)) * pulse;
        }
      } else {
        d.pivotA.rotation.y = e * 1.42;
      }
    }

    // 5. Levers
    for (let i = 0; i < this.levers.length; i++) {
      const lv = this.levers[i]!;
      const tile = rt.core.tiles[lv.ty]?.[lv.tx];
      const target = tile?.kind === 'lever_on' ? 1 : 0;
      if (Math.abs(lv.onProgress - target) > 0.001) {
        lv.onProgress += Math.sign(target - lv.onProgress) * Math.min(clampedDt * 5.0, Math.abs(target - lv.onProgress));
        lv.handlePivot.rotation.x = -0.62 + lv.onProgress * 1.24;
        if (lv.onProgress > 0.5) {
          lv.gemMat.color.setHex(0x62f5a8);
          lv.gemMat.emissive.setHex(0x2de582);
          lv.gemMat.emissiveIntensity = 1.85;
        } else {
          lv.gemMat.color.setHex(0xff9a38);
          lv.gemMat.emissive.setHex(0xc95e1a);
          lv.gemMat.emissiveIntensity = 0.9;
        }
      }
    }

    // 6. Chests
    for (let i = 0; i < this.chests.length; i++) {
      const ch = this.chests[i]!;
      const tile = rt.core.tiles[ch.ty]?.[ch.tx];
      const target = tile?.kind === 'chest_open' ? 1 : 0;
      if (Math.abs(ch.openProgress - target) > 0.001) {
        ch.openProgress += Math.sign(target - ch.openProgress) * Math.min(clampedDt * 3.8, Math.abs(target - ch.openProgress));
        ch.lidPivot.rotation.x = -ch.openProgress * 1.72;
      }
      const gm = ch.gleamMesh.material as THREE.MeshBasicMaterial;
      gm.opacity = ch.openProgress * (0.48 + 0.14 * Math.sin(t * 3.1));
    }

    // 7. All 5 Animated Traps
    for (let i = 0; i < this.traps.length; i++) {
      const tr = this.traps[i]!;
      const tile = rt.core.tiles[tr.ty]?.[tr.tx];
      const disarmed = !!tile?.trapDisarmed;
      const runtime = rt.traps[tr.key];
      const phase = disarmed ? 'idle' : runtime?.phase ?? 'idle';

      if (tr.kind === 'spike_trap' && tr.partA) {
        let targetY = -0.52;
        let glow = 0.0;
        if (phase === 'warning') {
          targetY = -0.34 + Math.sin(t * 28.0) * 0.025;
          glow = 0.85 + 0.45 * Math.sin(t * 16.0);
        } else if (phase === 'active') {
          targetY = 0.0;
          glow = 1.1;
        } else if (phase === 'cooldown') {
          targetY = -0.44;
          glow = 0.2;
        }
        tr.partA.position.y += (targetY - tr.partA.position.y) * Math.min(1, clampedDt * 18.0);
        if (tr.glowMat) tr.glowMat.emissiveIntensity = glow;
      } else if (tr.kind === 'pressure_plate' && tr.partA) {
        const playerOn = Math.abs(rt.player.x - (tr.tx + 0.5)) < 0.55 && Math.abs(rt.player.y - (tr.ty + 0.5)) < 0.55;
        const pressed = phase === 'active' || phase === 'warning' || playerOn;
        const targetY = pressed ? 0.012 : 0.044;
        tr.partA.position.y += (targetY - tr.partA.position.y) * Math.min(1, clampedDt * 14.0);
        if (tr.partB) tr.partB.position.y = tr.partA.position.y + 0.036;
        if (tr.glowMat) {
          tr.glowMat.emissiveIntensity = disarmed ? 0.0 : pressed ? 1.35 : 0.14;
        }
      } else if (tr.kind === 'poison_vent' && tr.glowMat && tr.extraMesh) {
        const vm = tr.extraMesh.material as THREE.MeshBasicMaterial;
        if (phase === 'warning') {
          tr.glowMat.emissiveIntensity = 0.95 + 0.5 * Math.sin(t * 14.0);
          vm.opacity = 0.20 + 0.12 * Math.sin(t * 14.0);
          tr.extraMesh.scale.set(0.65, 0.45, 0.65);
        } else if (phase === 'active') {
          tr.glowMat.emissiveIntensity = 2.25;
          vm.opacity = 0.55 + 0.15 * Math.sin(t * 9.0);
          tr.extraMesh.scale.set(1.0 + 0.12 * Math.sin(t * 8.0), 1.0 + 0.16 * Math.cos(t * 7.0), 1.0);
        } else {
          tr.glowMat.emissiveIntensity = disarmed ? 0.0 : 0.28 + 0.12 * Math.sin(t * 2.0 + tr.tx);
          vm.opacity = Math.max(0, vm.opacity - clampedDt * 2.2);
        }
      } else if (tr.kind === 'flame_jet' && tr.glowMat && tr.extraMesh) {
        const jm = tr.extraMesh.material as THREE.MeshBasicMaterial;
        if (phase === 'warning') {
          tr.glowMat.emissiveIntensity = 1.45 + 0.55 * Math.sin(t * 18.0);
          jm.opacity = 0.25 + 0.15 * Math.sin(t * 18.0);
          tr.extraMesh.scale.set(0.42, 0.26, 0.42);
          tr.extraMesh.position.y = 0.28;
        } else if (phase === 'active') {
          const flick = 0.9 + 0.22 * Math.sin(t * 32.0 + tr.tx);
          tr.glowMat.emissiveIntensity = 2.85;
          jm.opacity = 0.82;
          tr.extraMesh.scale.set(1.05, flick * 1.15, 1.05);
          tr.extraMesh.position.y = 0.85 * flick;
        } else {
          tr.glowMat.emissiveIntensity = disarmed ? 0.0 : 0.34 + 0.12 * Math.sin(t * 3.0 + tr.ty);
          jm.opacity = Math.max(0, jm.opacity - clampedDt * 3.4);
        }
      } else if (tr.kind === 'snare_trap' && tr.partA && tr.partB) {
        const snapped = !disarmed && (phase === 'active' || phase === 'cooldown');
        const jitter = !disarmed && phase === 'warning' ? Math.sin(t * 30.0) * 0.08 : 0;
        const target = snapped ? 0.18 : 1.38 + jitter;
        tr.animVal += (target - tr.animVal) * Math.min(1, clampedDt * (snapped ? 26.0 : 8.0));
        tr.partA.rotation.x = -tr.animVal;
        tr.partB.rotation.x = tr.animVal;
      }
    }

    // 8. Flickering braziers, campfire & wall torch sconces
    for (let i = 0; i < this.flames.length; i++) {
      const fl = this.flames[i]!;
      const ph = fl.phase;
      const f1 = 0.88 + 0.16 * Math.sin(t * 9.5 + ph) + 0.08 * Math.sin(t * 17.3 + ph * 2.1);
      const f2 = 0.85 + 0.20 * Math.cos(t * 11.2 + ph * 1.4);
      const maxH = fl.isCampfire ? Math.min(1.06, f1) : f1;
      fl.tongueA.scale.set(fl.baseScale * (0.94 + 0.08 * f2), fl.baseScale * maxH, fl.baseScale * (0.94 + 0.08 * f2));
      fl.tongueB.scale.set(fl.baseScale * 0.9, fl.baseScale * f2 * 0.96, fl.baseScale * 0.9);
      fl.group.rotation.y = Math.sin(t * 3.6 + ph) * 0.22;
      fl.emberMat.emissiveIntensity = 2.25 + 0.55 * f1;
    }

    // 9. Hovering golden parchment notes
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      n.scroll.position.y = n.baseY + Math.sin(t * 2.4 + n.phase) * 0.055;
      n.scroll.rotation.y += clampedDt * 0.45;
      n.haloMat.opacity = 0.30 + 0.16 * Math.sin(t * 3.2 + n.phase);
    }

    // 10. Mural, Life Spring rune ring & Stairs runes gentle breathing pulse
    for (let i = 0; i < this.murals.length; i++) {
      const m = this.murals[i]!;
      m.mat.emissiveIntensity = 0.65 + 0.25 * Math.sin(t * 1.8 + m.phase);
    }
    if (this.springRingMat) {
      this.springRingMat.opacity = 0.32 + 0.18 * Math.sin(t * 2.2);
    }
    if (this.stairRuneMat) {
      this.stairRuneMat.emissiveIntensity = 1.65 + 0.45 * Math.sin(t * 2.4);
    }
  }

  private updateCutaway(rt: RealtimeState, camPos: THREE.Vector3, dt: number): void {
    const px = rt.player.x;
    const pz = rt.player.y;
    this._playerWorld.set(px, 0.85, pz);
    this._rayDir.subVectors(camPos, this._playerWorld);
    const dxRay = this._rayDir.x;
    const dzRay = this._rayDir.z;
    const lenSq = dxRay * dxRay + dzRay * dzRay;

    this.activeCutSet.forEach((entryIdx) => {
      const e = this.cutawayEntries[entryIdx];
      if (e) e.targetScale = 1.0;
    });

    const minX = Math.max(0, Math.floor(Math.min(px, camPos.x) - 2.5));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(px, camPos.x) + 2.5));
    const minZ = Math.max(0, Math.floor(Math.min(pz, camPos.z) - 2.0));
    const maxZ = Math.min(this.height - 1, Math.ceil(Math.max(pz, camPos.z) + 2.5));
    const clampedMinX = Math.max(minX, Math.floor(px - 7));
    const clampedMaxX = Math.min(maxX, Math.ceil(px + 7));
    const clampedMinZ = Math.max(minZ, Math.floor(pz - 5));
    const clampedMaxZ = Math.min(maxZ, Math.ceil(pz + 9));

    for (let tz = clampedMinZ; tz <= clampedMaxZ; tz++) {
      for (let tx = clampedMinX; tx <= clampedMaxX; tx++) {
        const entryIdx = this.cutawayByTile[tz * this.width + tx] ?? -1;
        if (entryIdx < 0) continue;
        const e = this.cutawayEntries[entryIdx]!;
        if (e.hidden) continue;

        const wx = tx + 0.5;
        const wz = tz + 0.5;
        let shouldCut = false;

        if (lenSq > 0.25) {
          const tProj = ((wx - px) * dxRay + (wz - pz) * dzRay) / lenSq;
          if (tProj > 0.04 && tProj < 0.92) {
            const projX = px + dxRay * tProj;
            const projZ = pz + dzRay * tProj;
            const latDist = Math.hypot(wx - projX, wz - projZ);
            const rayY = this._playerWorld.y + this._rayDir.y * tProj;
            const maxLat = e.isPillar ? 0.85 : 2.15;
            if (latDist < maxLat && rayY < WALL_HEIGHT + 0.65) {
              shouldCut = true;
            }
          }
        }

        if (!shouldCut && !e.isPillar && wz > pz + 0.4 && wz <= pz + 2.65 && Math.abs(wx - px) < 2.2) {
          shouldCut = true;
        }

        if (shouldCut) {
          e.targetScale = e.isPillar ? PILLAR_CUTAWAY_MIN : CUTAWAY_SCALE_MIN;
          this.activeCutSet.add(entryIdx);
        }
      }
    }

    const lerpRate = Math.min(1, dt * 11.5);
    this._quat.identity();
    this.activeCutSet.forEach((entryIdx) => {
      const e = this.cutawayEntries[entryIdx]!;
      if (e.hidden) {
        this.activeCutSet.delete(entryIdx);
        return;
      }
      const prev = e.curScale;
      e.curScale += (e.targetScale - e.curScale) * lerpRate;
      if (Math.abs(e.curScale - e.targetScale) < 0.006) e.curScale = e.targetScale;

      if (Math.abs(e.curScale - prev) > 0.0005) {
        const sy = e.curScale;
        this._pos.set(e.tx + 0.5, 0, e.ty + 0.5);
        this._scale.set(1, sy, 1);
        this._mat4.compose(this._pos, this._quat, this._scale);
        e.bodyMesh.setMatrixAt(e.bodyIndex, this._mat4);
        this.dirtyMatrixMeshes.add(e.bodyMesh);

        if (e.capMesh && e.capIndex >= 0) {
          this._pos.set(e.tx + 0.5, WALL_HEIGHT * sy, e.ty + 0.5);
          this._scale.set(1, 0.72 + sy * 0.28, 1);
          this._mat4.compose(this._pos, this._quat, this._scale);
          e.capMesh.setMatrixAt(e.capIndex, this._mat4);
          this.dirtyMatrixMeshes.add(e.capMesh);
        }

        // Scale attached corner quoins & pilaster ribs cleanly with the wall (zero floating!)
        if (e.quoinRefs.length > 0) {
          for (let q = 0; q < e.quoinRefs.length; q++) {
            const qr = e.quoinRefs[q]!;
            this._pos.set(qr.x, 0, qr.z);
            this._scale.set(qr.sx, qr.sy * sy, qr.sz);
            this._mat4.compose(this._pos, qr.quat, this._scale);
            qr.mesh.setMatrixAt(qr.index, this._mat4);
            this.dirtyMatrixMeshes.add(qr.mesh);
          }
        }

        // Preserved zero-closure cutaway slit loop
        if (e.slitMesh && e.slitIndices.length > 0) {
          const slitScale = sy > 0.65 ? 1 : 0;
          const refList = this.tileRefs[e.ty * this.width + e.tx];
          if (refList) {
            for (let s = 0; s < e.slitIndices.length; s++) {
              const si = e.slitIndices[s]!;
              for (let rIdx = 0; rIdx < refList.length; rIdx++) {
                const ref = refList[rIdx]!;
                if (ref.mesh === e.slitMesh && ref.index === si) {
                  if (ref.basePos && ref.baseQuat) {
                    this._scale.set(slitScale, slitScale, slitScale);
                    this._mat4.compose(ref.basePos, ref.baseQuat, this._scale);
                    e.slitMesh.setMatrixAt(si, this._mat4);
                    this.dirtyMatrixMeshes.add(e.slitMesh);
                  }
                  break;
                }
              }
            }
          }
        }
      }

      if (e.curScale === 1.0 && e.targetScale === 1.0) {
        this.activeCutSet.delete(entryIdx);
      }
    });
  }

  dispose(): void {
    this.clearWorld();
  }
}
