import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ITEMS } from '../content/items.ts';
import { getActiveWeapon } from '../core/combat/stats.ts';
import type { RealtimeState, WeaponAnimStyle } from '../core/realtime/types.ts';
import type { CharacterAppearance, OutfitId } from '../core/types/index.ts';
import type { LoadedGltfAsset, StylizedGltfBank } from './gltfLoader.ts';
import { applyCharacterStylized } from './stylizedShader.ts';
import type { PBRTextureBank } from './textures.ts';
import { aimAngleToYaw, disposeObject3D } from './types.ts';
import { createShield3D, createWeapon3D, type Shield3DHandle, type Weapon3DHandle } from './weapons3d.ts';

const OUTFIT_SET: readonly OutfitId[] = ['wanderer', 'mercenary', 'ranger', 'acolyte'];
const GHOST_POOL_SIZE = 8;
const HERO_RIM_COLOR = 0xc4dcff;
const HERO_RIM_STRENGTH = 0.48;

function resolveOutfit(a: CharacterAppearance): OutfitId {
  return a.outfit && OUTFIT_SET.includes(a.outfit) ? a.outfit : 'wanderer';
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function shortestAngleDiff(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function markCastReceive(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (mat && (mat.transparent || (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial)) {
      mesh.castShadow = false;
      return;
    }
    const geo = mesh.geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const radius = (geo.boundingSphere?.radius ?? 0) * Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z);
    // Skip tiny buckles/eyebrows/gems/straps from the shadow pass to slash draw calls cleanly
    mesh.castShadow = radius >= 0.12;
  });
}

function extrudeCenteredZ(
  shape: THREE.Shape,
  depth: number,
  bevelThickness = 0.005,
  bevelSize = 0.004,
  curveSegments = 12
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
    curveSegments,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a curved flared cylindrical-arc tasset / gothic robe panel hugging the hips,
 * with subtle vertical cloth folds and a tapered gothic pointed hem.
 * centerAngle=0 faces +X (front), centerAngle=PI faces -X (back).
 */
function buildCurvedSkirtPanelGeo(
  topRadiusX: number,
  topRadiusZ: number,
  botRadiusX: number,
  botRadiusZ: number,
  height: number,
  arcAngle: number,
  pointDrop: number,
  centerAngle: number,
  cols = 10,
  rows = 4
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const rx = lerp(topRadiusX, botRadiusX, Math.pow(v, 0.85));
    const rz = lerp(topRadiusZ, botRadiusZ, Math.pow(v, 0.85));
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const phi = centerAngle + (u - 0.5) * arcAngle;
      const edgeFade = 1 - Math.abs(u - 0.5) * 2; // 1 center, 0 outer edge
      const fold = Math.sin(u * Math.PI * 3.0) * 0.013 * v;
      const drop = Math.pow(Math.max(0, edgeFade), 1.35) * pointDrop * v;
      const y = -v * height - drop;
      const x = (rx + fold) * Math.cos(phi);
      const z = (rz + fold) * Math.sin(phi);
      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = (r + 1) * stride + c;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a curved tapered cloth ribbon / scarf tail / acolyte stole hanging with gentle organic drape. */
function buildCurvedRibbonGeo(
  topW: number,
  botW: number,
  length: number,
  curveX: number,
  curveZ: number,
  pointedTip = true,
  rows = 6
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const hw = lerp(topW, botW, v) * 0.5;
    const ox = Math.sin(v * Math.PI * 0.85) * curveX + v * v * curveX * 0.25;
    const oz = v * v * curveZ;
    const y = -v * length;
    const tipDrop = pointedTip && r === rows ? -botW * 0.42 : 0;

    positions.push(
      ox, y, oz - hw,
      ox + 0.008, y + tipDrop, oz,
      ox, y, oz + hw
    );
    uvs.push(0, 1 - v, 0.5, 1 - v, 1, 1 - v);
  }

  for (let r = 0; r < rows; r++) {
    const a = r * 3;
    const b = (r + 1) * 3;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a rounded curved leather belt pouch (zero BoxGeometry!). */
function buildRoundedPouchGroup(
  matLeather: THREE.Material,
  matLeatherDark: THREE.Material,
  matBrass: THREE.Material
): THREE.Group {
  const pouch = new THREE.Group();
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-0.038, 0.038);
  bodyShape.lineTo(0.038, 0.038);
  bodyShape.quadraticCurveTo(0.048, -0.012, 0.036, -0.046);
  bodyShape.quadraticCurveTo(0, -0.062, -0.036, -0.046);
  bodyShape.quadraticCurveTo(-0.048, -0.012, -0.038, 0.038);
  const body = new THREE.Mesh(extrudeCenteredZ(bodyShape, 0.048, 0.010, 0.007, 10), matLeather);
  pouch.add(body);

  const flapShape = new THREE.Shape();
  flapShape.moveTo(-0.044, 0.046);
  flapShape.lineTo(0.044, 0.046);
  flapShape.quadraticCurveTo(0.048, 0.010, 0.0, -0.012);
  flapShape.quadraticCurveTo(-0.048, 0.010, -0.044, 0.046);
  const flap = new THREE.Mesh(extrudeCenteredZ(flapShape, 0.056, 0.007, 0.005, 10), matLeatherDark);
  flap.position.y = 0.004;
  pouch.add(flap);

  const stud = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), matBrass);
  stud.position.set(0, -0.002, 0.033);
  pouch.add(stud);
  const stud2 = stud.clone();
  stud2.position.z = -0.033;
  pouch.add(stud2);

  return pouch;
}

/** Builds a sculpted rounded cuffed medieval boot with flat grounded sole at y = -0.340 (world 0.000). */
function buildSculptedBootFootGeo(width: number): THREE.BufferGeometry {
  // Side profile in XY plane (x = heel->toe along +X, y = height with sole strictly at y = -0.340!)
  const shape = new THREE.Shape();
  shape.moveTo(-0.052, -0.340);       // heel bottom rear
  shape.lineTo(0.148, -0.340);        // sole flat contact
  shape.quadraticCurveTo(0.176, -0.338, 0.178, -0.312); // rounded toe front
  shape.quadraticCurveTo(0.172, -0.278, 0.118, -0.268); // toe dome top
  shape.quadraticCurveTo(0.068, -0.262, 0.044, -0.232); // vamp rising smoothly to ankle
  shape.lineTo(-0.046, -0.232);       // ankle back
  shape.quadraticCurveTo(-0.062, -0.282, -0.052, -0.340); // sculpted heel curve
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.007,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -width * 0.5);
  // Clamp sole minimum strictly to -0.340 after bevel expansion so boots rest dead flush at y = 0.000!
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < -0.340) pos.setY(i, -0.340);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

interface GhostEntry {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  cloakMat: THREE.MeshStandardMaterial;
}

interface CloakSpring {
  angleZ: number;
  velZ: number;
  angleX: number;
  velX: number;
}

export class HeroRig3D {
  /** Scene root kept at world origin so world-space dash afterimage ghosts stay planted. */
  readonly group: THREE.Group;

  private readonly textures: PBRTextureBank;
  private readonly gltfBank: StylizedGltfBank | null;
  private aiHeroRoot: THREE.Group | null = null;
  private aiHeroMixer: THREE.AnimationMixer | null = null;
  private aiHeroActions = new Map<string, THREE.AnimationAction>();
  private aiHeroActiveAnim: string | null = null;
  private aiHeroHandR: THREE.Object3D | null = null;
  private aiHeroHandL: THREE.Object3D | null = null;
  private aiHeroWeaponPivotR: THREE.Group | null = null;
  private aiHeroShieldPivotL: THREE.Group | null = null;
  private aiHeroMat: THREE.MeshStandardMaterial | null = null;
  private aiHeroReady = false;
  private aiHeroActive = false;
  private aiHeroDisposed = false;
  private readonly aiTmpVec = new THREE.Vector3();
  private readonly heroPivot: THREE.Group;
  private readonly bodyPivot: THREE.Group;
  private readonly dynamicBodyGroup: THREE.Group;
  private readonly ghostGroup: THREE.Group;

  // Ground contact ring & aim indicator
  private readonly contactRing: THREE.Mesh;
  private readonly contactMat: THREE.MeshBasicMaterial;
  private readonly aimPip: THREE.Mesh;
  private readonly aimPipMat: THREE.MeshBasicMaterial;

  // Parry glow aura hexagon (only visible during parryWindow > 0)
  private readonly parryAura: THREE.Group;
  private readonly parryAuraMat: THREE.MeshStandardMaterial;
  private readonly parryRingMat: THREE.MeshStandardMaterial;

  // Articulated rig nodes (populated by buildBody)
  private pelvis: THREE.Group | null = null;
  private torso: THREE.Group | null = null;
  private headGroup: THREE.Group | null = null;
  private legL: THREE.Group | null = null;
  private legR: THREE.Group | null = null;
  private kneeL: THREE.Group | null = null;
  private kneeR: THREE.Group | null = null;
  private armL: THREE.Group | null = null;
  private armR: THREE.Group | null = null;
  private forearmL: THREE.Group | null = null;
  private forearmR: THREE.Group | null = null;
  private socketRightHand: THREE.Group | null = null;
  private socketLeftHand: THREE.Group | null = null;
  private cloakSegments: THREE.Group[] = [];
  private robeSkirtFront: THREE.Object3D | null = null;
  private robeSkirtBack: THREE.Object3D | null = null;
  private quiverGroup: THREE.Group | null = null;
  private braidGroup: THREE.Group | null = null;

  // Persistent recolorable PBR materials (never duplicated on color change)
  private readonly matCloak: THREE.MeshStandardMaterial;
  private readonly matCloakDark: THREE.MeshStandardMaterial;
  private readonly matTunic: THREE.MeshStandardMaterial;
  private readonly matTrousers: THREE.MeshStandardMaterial;
  private readonly matLeather: THREE.MeshStandardMaterial;
  private readonly matLeatherDark: THREE.MeshStandardMaterial;
  private readonly matIron: THREE.MeshStandardMaterial;
  private readonly matBrass: THREE.MeshStandardMaterial;
  private readonly matSkin: THREE.MeshStandardMaterial;
  private readonly matHair: THREE.MeshStandardMaterial;
  private readonly matEyeDark: THREE.MeshStandardMaterial;
  private readonly matEyeGlint: THREE.MeshBasicMaterial;
  private readonly matWood: THREE.MeshStandardMaterial;
  private readonly matFletch: THREE.MeshStandardMaterial;
  private readonly tintableMaterials: THREE.MeshStandardMaterial[];

  // Equipped 3D weapons
  private weaponHandle: Weapon3DHandle | null = null;
  private shieldHandle: Shield3DHandle | null = null;
  private currentWeaponItemId: string | null = null;
  private currentOffHandItemId: string | null = null;
  private activeWeaponStyle: WeaponAnimStyle = 'unarmed';

  // Appearance state tracking
  private builtOutfit: OutfitId | null = null;
  private builtGender: 'male' | 'female' | null = null;
  private lastCloakHex = '';
  private lastHairHex = '';
  private lastSkinHex = '';

  // Animation state
  private currentYaw = 0;
  private yawInitialized = false;
  private animTime = 0;
  private prevFlashIntensity = 0;
  private readonly cloakSprings: CloakSpring[] = [
    { angleZ: -0.14, velZ: 0, angleX: 0, velX: 0 },
    { angleZ: -0.10, velZ: 0, angleX: 0, velX: 0 },
    { angleZ: -0.08, velZ: 0, angleX: 0, velX: 0 },
  ];

  // Afterimage ghost pool & preserved per-ghost yaw WeakMap!
  private readonly ghosts: GhostEntry[] = [];
  private readonly sharedGhostGeos: THREE.BufferGeometry[] = [];
  private ghostYaws = new WeakMap<object, number>();

  // Reusable scratch math objects (zero per-frame allocations)
  private readonly scratchColor = new THREE.Color();
  private readonly scratchColor2 = new THREE.Color();
  private readonly scratchCyan = new THREE.Color('#28d8ff');
  private readonly scratchGold = new THREE.Color('#ffcf54');
  private readonly scratchCrimson = new THREE.Color('#ff423c');
  private readonly scratchBlack = new THREE.Color('#000000');

  constructor(textures: PBRTextureBank, gltfBank?: StylizedGltfBank) {
    this.textures = textures;
    this.gltfBank = gltfBank ?? null;
    this.group = new THREE.Group();
    this.group.name = 'hero_rig_root';

    this.heroPivot = new THREE.Group();
    this.heroPivot.name = 'hero_world_pivot';
    this.group.add(this.heroPivot);

    this.bodyPivot = new THREE.Group();
    this.bodyPivot.name = 'hero_body_pivot';
    this.heroPivot.add(this.bodyPivot);

    this.dynamicBodyGroup = new THREE.Group();
    this.dynamicBodyGroup.name = 'hero_dynamic_body';
    this.bodyPivot.add(this.dynamicBodyGroup);

    if (this.gltfBank) {
      this.gltfBank
        .load('ai_hero_seeker.glb')
        .then((asset) => this.mountAiHero(asset))
        .catch(() => {
          // Keep procedural hero seamlessly if GLB fails to load
        });
    }

    this.ghostGroup = new THREE.Group();
    this.ghostGroup.name = 'hero_ghost_pool';
    this.group.add(this.ghostGroup);

    // Fetch normal/roughness micro-detail textures (never dispose shared atlas textures!)
    const clothTex = textures.get('cloth_blue', 1, 1);
    const leatherTex = textures.get('leather', 1, 1);
    const ironTex = textures.get('iron', 1, 1);
    const brassTex = textures.get('brass', 1, 1);
    const woodTex = textures.get('wood', 1, 1);
    const fletchTex = textures.get('cloth_red', 1, 1);

    // Cloak/tunic omit hue-biased diffuse map so ANY player dye hex renders 100% faithfully with cloth normal/roughness!
    this.matCloak = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#4a3222',
        normalMap: clothTex.normalMap,
        roughnessMap: clothTex.roughnessMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.90,
        metalness: 0.04,
        side: THREE.DoubleSide,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matCloakDark = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#342217',
        normalMap: clothTex.normalMap,
        roughnessMap: clothTex.roughnessMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.92,
        metalness: 0.04,
        side: THREE.DoubleSide,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matTunic = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#463b34',
        normalMap: clothTex.normalMap,
        roughnessMap: clothTex.roughnessMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.88,
        metalness: 0.04,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matTrousers = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#312b2a',
        normalMap: clothTex.normalMap,
        roughnessMap: clothTex.roughnessMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.90,
        metalness: 0.04,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matLeather = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#64422c',
        map: leatherTex.map,
        normalMap: leatherTex.normalMap,
        roughnessMap: leatherTex.roughnessMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.84,
        metalness: 0.08,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matLeatherDark = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#3e291e',
        map: leatherTex.map,
        normalMap: leatherTex.normalMap,
        roughnessMap: leatherTex.roughnessMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.86,
        metalness: 0.10,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matIron = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#9ca4b2',
        map: ironTex.map,
        normalMap: ironTex.normalMap,
        roughnessMap: ironTex.roughnessMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.40,
        metalness: 0.88,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matBrass = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#e0b462',
        map: brassTex.map,
        normalMap: brassTex.normalMap,
        roughnessMap: brassTex.roughnessMap,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughness: 0.34,
        metalness: 0.90,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matSkin = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#c99672',
        roughness: 0.70,
        metalness: 0.02,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matHair = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#261b16',
        normalMap: clothTex.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughness: 0.80,
        metalness: 0.06,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matEyeDark = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#191418',
        roughness: 0.25,
        metalness: 0.1,
      }),
      HERO_RIM_COLOR,
      0.22
    );
    this.matEyeGlint = new THREE.MeshBasicMaterial({ color: '#f2e8dc' });
    this.matWood = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#7a5435',
        map: woodTex.map,
        normalMap: woodTex.normalMap,
        roughnessMap: woodTex.roughnessMap,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughness: 0.84,
        metalness: 0.04,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );
    this.matFletch = applyCharacterStylized(
      new THREE.MeshStandardMaterial({
        color: '#b63832',
        map: fletchTex.map,
        roughness: 0.90,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
      HERO_RIM_COLOR,
      HERO_RIM_STRENGTH
    );

    this.tintableMaterials = [
      this.matCloak,
      this.matCloakDark,
      this.matTunic,
      this.matTrousers,
      this.matLeather,
      this.matLeatherDark,
      this.matIron,
      this.matBrass,
      this.matSkin,
      this.matHair,
    ];

    // Subtle grounded contact ring + aim chevron pip for crisp dungeon readability
    const ringGeo = new THREE.RingGeometry(0.31, 0.39, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    this.contactMat = new THREE.MeshBasicMaterial({
      color: '#d8bc82',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.contactRing = new THREE.Mesh(ringGeo, this.contactMat);
    this.contactRing.position.y = 0.018;
    this.heroPivot.add(this.contactRing);

    const pipShape = new THREE.Shape();
    pipShape.moveTo(0.50, 0);
    pipShape.lineTo(0.37, 0.075);
    pipShape.lineTo(0.40, 0);
    pipShape.lineTo(0.37, -0.075);
    pipShape.closePath();
    const pipGeo = new THREE.ShapeGeometry(pipShape);
    pipGeo.rotateX(Math.PI * 0.5);
    this.aimPipMat = new THREE.MeshBasicMaterial({
      color: '#f2d38a',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.aimPip = new THREE.Mesh(pipGeo, this.aimPipMat);
    this.aimPip.position.y = 0.024;
    this.bodyPivot.add(this.aimPip);

    // Parry golden hexagon shield glow (HDR emissive for crisp bloom only while parrying!)
    this.parryAura = new THREE.Group();
    this.parryAura.visible = false;
    this.parryAura.position.set(0.42, 0.86, 0);

    const hexGeo = new THREE.CircleGeometry(0.44, 6);
    hexGeo.rotateY(Math.PI * 0.5);
    this.parryAuraMat = new THREE.MeshStandardMaterial({
      color: '#ffd86b',
      emissive: new THREE.Color('#ffbe30'),
      emissiveIntensity: 1.9,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.parryAura.add(new THREE.Mesh(hexGeo, this.parryAuraMat));

    const hexBorderGeo = new THREE.RingGeometry(0.39, 0.45, 6);
    hexBorderGeo.rotateY(Math.PI * 0.5);
    this.parryRingMat = new THREE.MeshStandardMaterial({
      color: '#fff2a8',
      emissive: new THREE.Color('#ffd040'),
      emissiveIntensity: 2.6,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.parryAura.add(new THREE.Mesh(hexBorderGeo, this.parryRingMat));

    const innerHexGeo = new THREE.RingGeometry(0.22, 0.25, 6);
    innerHexGeo.rotateY(Math.PI * 0.5);
    this.parryAura.add(new THREE.Mesh(innerHexGeo, this.parryRingMat));
    this.bodyPivot.add(this.parryAura);

    // Build sleek rounded capsule/flared-cloak ghost pool
    this.initGhostPool();

    // Build default wanderer male body immediately so hero is never empty on frame 0
    this.buildBody('wanderer', 'male');
  }

  /** Sleek rounded capsule + flared sweeping lathe-cloak silhouettes for dash afterimages. */
  private initGhostPool(): void {
    const torsoGeo = new THREE.CapsuleGeometry(0.145, 0.30, 6, 12);
    const headGeo = new THREE.SphereGeometry(0.132, 12, 10);
    const legsGeo = new THREE.CapsuleGeometry(0.115, 0.34, 5, 10);
    const cloakPts = [
      new THREE.Vector2(0.08, 0.36),
      new THREE.Vector2(0.16, 0.24),
      new THREE.Vector2(0.21, 0.06),
      new THREE.Vector2(0.29, -0.22),
      new THREE.Vector2(0.34, -0.38),
    ];
    const cloakGeo = new THREE.LatheGeometry(cloakPts, 14, Math.PI * 0.30, Math.PI * 1.40);
    // LatheGeometry phi=0 is +Z; rotateY(+PI/2) puts open front gap directly on +X and flowing cape on -X!
    cloakGeo.rotateY(Math.PI * 0.5);
    this.sharedGhostGeos.push(torsoGeo, headGeo, legsGeo, cloakGeo);

    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const g = new THREE.Group();
      g.visible = false;

      const bodyMat = new THREE.MeshStandardMaterial({
        color: '#64e6ff',
        emissive: new THREE.Color('#2ad8ff'),
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        roughness: 0.28,
        metalness: 0.1,
        toneMapped: false,
      });
      const cloakMat = new THREE.MeshStandardMaterial({
        color: '#46c4ff',
        emissive: new THREE.Color('#1ea0ff'),
        emissiveIntensity: 1.2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });

      const legs = new THREE.Mesh(legsGeo, bodyMat);
      legs.position.y = 0.29;
      const torso = new THREE.Mesh(torsoGeo, bodyMat);
      torso.position.y = 0.80;
      const head = new THREE.Mesh(headGeo, bodyMat);
      head.position.y = 1.22;
      const cloak = new THREE.Mesh(cloakGeo, cloakMat);
      cloak.position.set(-0.08, 0.72, 0);
      cloak.rotation.z = -0.26;

      g.add(legs, torso, head, cloak);
      this.ghostGroup.add(g);
      this.ghosts.push({ group: g, bodyMat, cloakMat });
    }
  }

  private clearDynamicBody(): void {
    // Detach weapons cleanly BEFORE disposing body geometries so weapon handles survive outfit/gender switches
    if (this.weaponHandle?.group.parent) {
      this.weaponHandle.group.parent.remove(this.weaponHandle.group);
    }
    if (this.shieldHandle?.group.parent) {
      this.shieldHandle.group.parent.remove(this.shieldHandle.group);
    }

    const disposedGeos = new Set<THREE.BufferGeometry>();
    this.dynamicBodyGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry };
      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
    });
    this.dynamicBodyGroup.clear();
    this.cloakSegments = [];
    this.pelvis = null;
    this.torso = null;
    this.headGroup = null;
    this.legL = null;
    this.legR = null;
    this.kneeL = null;
    this.kneeR = null;
    this.armL = null;
    this.armR = null;
    this.forearmL = null;
    this.forearmR = null;
    this.socketRightHand = null;
    this.socketLeftHand = null;
    this.robeSkirtFront = null;
    this.robeSkirtBack = null;
    this.quiverGroup = null;
    this.braidGroup = null;
  }

  private buildBody(outfit: OutfitId, gender: 'male' | 'female'): void {
    this.clearDynamicBody();
    this.builtOutfit = outfit;
    this.builtGender = gender;

    const isMale = gender === 'male';
    const shoulderZ = isMale ? 0.226 : 0.188;
    const chestScaleZ = isMale ? 1.09 : 0.90;
    const chestScaleX = isMale ? 0.78 : 0.72;
    const waistScaleZ = isMale ? 0.96 : 0.79;
    const hipZ = isMale ? 0.102 : 0.098;
    const armRadius = isMale ? 0.056 : 0.047;
    const legRadius = isMale ? 0.072 : 0.064;

    // ─── PELVIS (world y = 0.58) ───────────────────────────────────────────
    const pelvis = new THREE.Group();
    pelvis.position.set(0, 0.58, 0);
    this.dynamicBodyGroup.add(pelvis);
    this.pelvis = pelvis;

    const hipGeo = new THREE.CylinderGeometry(0.145 * waistScaleZ, 0.156 * (isMale ? 1.02 : 1.08), 0.16, 16);
    hipGeo.scale(0.84, 1, 1.08);
    const hipMesh = new THREE.Mesh(hipGeo, outfit === 'acolyte' ? this.matCloakDark : this.matTrousers);
    hipMesh.position.y = 0.01;
    pelvis.add(hipMesh);

    // Wide sculpted medieval belt + beveled oval-hex brass buckle (zero box!)
    const beltGeo = new THREE.CylinderGeometry(0.155 * waistScaleZ, 0.160 * waistScaleZ, 0.068, 16);
    beltGeo.scale(0.86, 1, 1.08);
    const belt = new THREE.Mesh(beltGeo, this.matLeatherDark);
    belt.position.y = 0.055;
    pelvis.add(belt);

    const buckleShape = new THREE.Shape();
    buckleShape.moveTo(-0.036, 0.024);
    buckleShape.quadraticCurveTo(0, 0.036, 0.036, 0.024);
    buckleShape.lineTo(0.042, 0);
    buckleShape.lineTo(0.036, -0.024);
    buckleShape.quadraticCurveTo(0, -0.036, -0.036, -0.024);
    buckleShape.lineTo(-0.042, 0);
    buckleShape.closePath();
    const hole = new THREE.Path();
    hole.absellipse(0, 0, 0.022, 0.015, 0, Math.PI * 2, true, 0);
    buckleShape.holes.push(hole);
    const buckleGeo = extrudeCenteredZ(buckleShape, 0.018, 0.005, 0.004, 10);
    buckleGeo.rotateY(Math.PI * 0.5);
    const buckle = new THREE.Mesh(buckleGeo, this.matBrass);
    buckle.position.set(0.136 * waistScaleZ, 0.055, 0);
    pelvis.add(buckle);

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.005, 0.044, 6), this.matBrass);
    pin.position.set(0.144 * waistScaleZ, 0.055, 0);
    pin.rotation.x = Math.PI * 0.5;
    pelvis.add(pin);

    // Outfit-specific waist details
    if (outfit === 'mercenary') {
      // Twin rounded sculpted leather saddlebag belt pouches (zero boxes!)
      for (const side of [-1, 1]) {
        const pouch = buildRoundedPouchGroup(this.matLeather, this.matLeatherDark, this.matBrass);
        pouch.position.set(-0.015, 0.005, side * (0.172 * waistScaleZ + 0.026));
        pouch.rotation.set(side * 0.14, 0, 0);
        pelvis.add(pouch);
      }
    }

    // Curved flared cylindrical-arc tassets / split gothic robe skirts (zero flat boxes!)
    if (outfit === 'acolyte') {
      const frontSkirtGroup = new THREE.Group();
      frontSkirtGroup.position.set(0, 0.01, 0);
      const frontGeo = buildCurvedSkirtPanelGeo(
        0.135 * waistScaleZ, 0.165 * waistScaleZ,
        0.195 * waistScaleZ, 0.235 * waistScaleZ,
        0.38, 1.85, 0.06, 0, 12, 4
      );
      frontSkirtGroup.add(new THREE.Mesh(frontGeo, this.matCloak));
      // Curved brass lower trim arc hugging front hem
      const trimGeo = buildCurvedSkirtPanelGeo(
        0.193 * waistScaleZ, 0.233 * waistScaleZ,
        0.200 * waistScaleZ, 0.240 * waistScaleZ,
        0.032, 1.82, 0.058, 0, 12, 1
      );
      const trimMesh = new THREE.Mesh(trimGeo, this.matBrass);
      trimMesh.position.y = -0.355;
      frontSkirtGroup.add(trimMesh);
      pelvis.add(frontSkirtGroup);
      this.robeSkirtFront = frontSkirtGroup;

      const backSkirtGroup = new THREE.Group();
      backSkirtGroup.position.set(0, 0.01, 0);
      const backGeo = buildCurvedSkirtPanelGeo(
        0.135 * waistScaleZ, 0.165 * waistScaleZ,
        0.215 * waistScaleZ, 0.255 * waistScaleZ,
        0.41, 2.15, 0.075, Math.PI, 12, 4
      );
      backSkirtGroup.add(new THREE.Mesh(backGeo, this.matCloakDark));
      pelvis.add(backSkirtGroup);
      this.robeSkirtBack = backSkirtGroup;
    } else if (outfit === 'wanderer' || outfit === 'ranger') {
      const frontTasset = new THREE.Group();
      frontTasset.position.set(0, 0.025, 0);
      const frontGeo = buildCurvedSkirtPanelGeo(
        0.135 * waistScaleZ, 0.155 * waistScaleZ,
        0.168 * waistScaleZ, 0.192 * waistScaleZ,
        0.22, 1.55, 0.055, 0, 10, 3
      );
      frontTasset.add(new THREE.Mesh(frontGeo, outfit === 'ranger' ? this.matLeather : this.matTunic));
      pelvis.add(frontTasset);
      this.robeSkirtFront = frontTasset;

      const backTasset = new THREE.Group();
      backTasset.position.set(0, 0.025, 0);
      const backGeo = buildCurvedSkirtPanelGeo(
        0.135 * waistScaleZ, 0.155 * waistScaleZ,
        0.178 * waistScaleZ, 0.205 * waistScaleZ,
        0.24, 1.75, 0.065, Math.PI, 10, 3
      );
      backTasset.add(new THREE.Mesh(backGeo, outfit === 'ranger' ? this.matCloakDark : this.matTunic));
      pelvis.add(backTasset);
      this.robeSkirtBack = backTasset;
    } else if (outfit === 'mercenary') {
      // Twin curved leather/iron hip tassets over thighs
      const tFront = new THREE.Group();
      tFront.position.set(0, 0.02, 0);
      for (const sgn of [-1, 1]) {
        const tg = buildCurvedSkirtPanelGeo(
          0.140 * waistScaleZ, 0.168 * waistScaleZ,
          0.165 * waistScaleZ, 0.198 * waistScaleZ,
          0.19, 0.72, 0.032, sgn * Math.PI * 0.42, 7, 2
        );
        tFront.add(new THREE.Mesh(tg, this.matLeatherDark));
      }
      pelvis.add(tFront);
      this.robeSkirtFront = tFront;
    }

    // ─── LEGS (total length 0.58 => sole touches y = 0.000!) ───────────────
    const buildLeg = (side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } => {
      const hip = new THREE.Group();
      hip.position.set(0, 0, side * hipZ);
      pelvis.add(hip);

      // Thigh (smooth 14-seg tapered cylinder)
      const thigh = new THREE.Mesh(
        new THREE.CylinderGeometry(legRadius, legRadius * 0.84, 0.26, 14),
        this.matTrousers
      );
      thigh.position.y = -0.12;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.24, 0);
      hip.add(knee);

      const kneeCap = new THREE.Mesh(
        new THREE.SphereGeometry(legRadius * 0.80, 12, 10),
        outfit === 'mercenary' ? this.matIron : this.matLeatherDark
      );
      kneeCap.scale.set(1.08, 0.92, 0.96);
      kneeCap.position.set(0.015, 0, 0);
      knee.add(kneeCap);

      // Sculpted shin & flared turned-down medieval leather boot cuff (world sole y = 0.000)
      const bootShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(legRadius * 0.88, legRadius * 0.72, 0.28, 14),
        this.matLeatherDark
      );
      bootShaft.position.y = -0.145;
      knee.add(bootShaft);

      const cuffPts = [
        new THREE.Vector2(legRadius * 0.78, -0.078),
        new THREE.Vector2(legRadius * 0.96, -0.068),
        new THREE.Vector2(legRadius * 1.08, -0.010),
        new THREE.Vector2(legRadius * 0.98, 0.002),
        new THREE.Vector2(legRadius * 0.82, -0.006),
      ];
      const cuff = new THREE.Mesh(new THREE.LatheGeometry(cuffPts, 14), this.matLeather);
      knee.add(cuff);

      // Brass ankle strap buckle
      const ankleStrap = new THREE.Mesh(
        new THREE.TorusGeometry(legRadius * 0.74, 0.009, 6, 14),
        this.matLeather
      );
      ankleStrap.rotation.x = Math.PI * 0.5;
      ankleStrap.position.y = -0.24;
      knee.add(ankleStrap);

      // Sculpted rounded medieval boot foot strictly grounded at local y = -0.340 (world 0.000!)
      const bootFoot = new THREE.Mesh(buildSculptedBootFootGeo(legRadius * 1.32), this.matLeatherDark);
      knee.add(bootFoot);

      return { hip, knee };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);
    this.legL = leftLeg.hip;
    this.kneeL = leftLeg.knee;
    this.legR = rightLeg.hip;
    this.kneeR = rightLeg.knee;

    // ─── TORSO (pelvis +0.06 => world y = 0.64..1.08) ─────────────────────
    const torso = new THREE.Group();
    torso.rotation.order = 'YXZ';
    torso.position.set(0, 0.06, 0);
    pelvis.add(torso);
    this.torso = torso;

    const chestMat = outfit === 'mercenary' ? this.matLeather : outfit === 'acolyte' ? this.matCloak : this.matTunic;
    // Smooth tapered chest lathe with sculpted heroic silhouette (16 radial segments!)
    const chestPts = [
      new THREE.Vector2(0.142, 0.0),
      new THREE.Vector2(0.148, 0.08),
      new THREE.Vector2(0.172, 0.24),
      new THREE.Vector2(0.192, 0.36),
      new THREE.Vector2(0.155, 0.43),
      new THREE.Vector2(0.082, 0.45),
    ];
    const chestGeo = new THREE.LatheGeometry(chestPts, 16);
    chestGeo.scale(chestScaleX, 1, chestScaleZ);
    const chest = new THREE.Mesh(chestGeo, chestMat);
    torso.add(chest);

    // Outfit-specific sculpted torso gear (zero boxy slabs!)
    if (outfit === 'wanderer') {
      // Cozy draped traveler cowl/scarf around neck & shoulders
      const cowlGeo = new THREE.CylinderGeometry(0.145, 0.205, 0.14, 16, 1, true);
      cowlGeo.scale(0.88, 1, 1.06);
      const cowlMesh = new THREE.Mesh(cowlGeo, this.matCloakDark);
      cowlMesh.position.set(0, 0.405, 0);
      torso.add(cowlMesh);

      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.048, 10, 18), this.matCloakDark);
      scarf.rotation.x = Math.PI * 0.5;
      scarf.scale.set(0.95, 1.15, 1.0);
      scarf.position.set(0, 0.415, 0);
      torso.add(scarf);

      const scarfTail = new THREE.Mesh(buildCurvedRibbonGeo(0.095, 0.072, 0.28, -0.055, 0.025, true), this.matCloak);
      scarfTail.position.set(-0.125, 0.39, 0.085);
      scarfTail.rotation.set(0.12, 0, -0.18);
      torso.add(scarfTail);

      // Contoured diagonal satchel strap wrapping chest ellipse
      const strapCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.08, 0.41, -0.13),
        new THREE.Vector3(0.135 * chestScaleX, 0.30, -0.06),
        new THREE.Vector3(0.148 * chestScaleX, 0.16, 0.04),
        new THREE.Vector3(0.09, 0.02, 0.13 * waistScaleZ),
      ]);
      torso.add(new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 14, 0.017, 7, false), this.matLeatherDark));
    } else if (outfit === 'mercenary') {
      // Sculpted curved medieval brigandine cuirass shell proud over torso (zero flat box!)
      const cuirassGeo = buildCurvedSkirtPanelGeo(
        0.198 * chestScaleX + 0.015, 0.200 * chestScaleZ,
        0.158 * chestScaleX + 0.014, 0.160 * waistScaleZ,
        0.28, 2.10, 0.048, 0, 14, 3
      );
      const cuirass = new THREE.Mesh(cuirassGeo, this.matIron);
      cuirass.position.y = 0.38;
      torso.add(cuirass);

      // Curved brass breastplate central ridge proud of cuirass
      const ridgeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.200 * chestScaleX + 0.022, 0.37, 0),
        new THREE.Vector3(0.195 * chestScaleX + 0.024, 0.24, 0),
        new THREE.Vector3(0.168 * chestScaleX + 0.020, 0.09, 0),
      ]);
      torso.add(new THREE.Mesh(new THREE.TubeGeometry(ridgeCurve, 10, 0.012, 7, false), this.matBrass));

      // Contoured leather cross-chest harness straps
      for (const sgn of [-1, 1]) {
        const harness = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.08, 0.42, sgn * 0.11),
          new THREE.Vector3(0.192 * chestScaleX + 0.016, 0.31, sgn * 0.09),
          new THREE.Vector3(0.188 * chestScaleX + 0.020, 0.17, 0),
          new THREE.Vector3(0.11, 0.04, -sgn * 0.12),
        ]);
        torso.add(new THREE.Mesh(new THREE.TubeGeometry(harness, 14, 0.015, 7, false), this.matLeatherDark));
      }

      // Layered beveled iron pauldron on LEFT shoulder (-Z) + leather shoulder guard on RIGHT (+Z)
      const leftPauldronGroup = new THREE.Group();
      leftPauldronGroup.position.set(0.0, 0.395, -shoulderZ - 0.008);
      leftPauldronGroup.rotation.x = -0.35;
      const lame1 = new THREE.Mesh(
        new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.50),
        this.matIron
      );
      const lame2 = new THREE.Mesh(
        new THREE.SphereGeometry(0.108, 14, 8, 0, Math.PI * 2, Math.PI * 0.22, Math.PI * 0.36),
        this.matIron
      );
      lame2.position.y = -0.028;
      const trimBand = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.012, 8, 16), this.matBrass);
      trimBand.position.y = -0.022;
      trimBand.rotation.x = Math.PI * 0.5;
      leftPauldronGroup.add(lame1, lame2, trimBand);
      torso.add(leftPauldronGroup);

      const rightGuard = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
        this.matLeatherDark
      );
      rightGuard.position.set(0.0, 0.388, shoulderZ + 0.005);
      rightGuard.rotation.x = 0.30;
      torso.add(rightGuard);
    } else if (outfit === 'ranger') {
      // Draped scarf/cowl collar: male gets a slightly fuller draped shoulder cowl, female gets sleek scarf —
      // BOTH strictly keep head & hair fully exposed (NO hood covering head, especially ranger_female!).
      if (isMale) {
        const cowlGeo = new THREE.CylinderGeometry(0.140, 0.215, 0.13, 16, 1, true);
        cowlGeo.scale(0.90, 1, 1.08);
        const cowl = new THREE.Mesh(cowlGeo, this.matCloakDark);
        cowl.position.set(-0.01, 0.405, 0);
        torso.add(cowl);
      }

      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.046, 10, 18), this.matCloakDark);
      scarf.rotation.x = Math.PI * 0.5;
      scarf.scale.set(0.95, 1.12, 1.0);
      scarf.position.set(0, 0.415, 0);
      torso.add(scarf);

      const scarfDrop = new THREE.Mesh(buildCurvedRibbonGeo(0.088, 0.068, 0.22, 0.036, -0.025, true), this.matCloak);
      scarfDrop.position.set(0.118, 0.39, -0.045);
      torso.add(scarfDrop);

      // Asymmetrical sweeping hunter shoulder mantle wrapping over left shoulder (-Z)
      const mantle = new THREE.Mesh(
        new THREE.SphereGeometry(0.188, 14, 10, 0, Math.PI * 1.15, 0, Math.PI * 0.54),
        this.matCloak
      );
      mantle.position.set(-0.02, 0.40, -0.05);
      mantle.rotation.set(-0.18, Math.PI * 0.45, -0.15);
      mantle.scale.set(1.1, 0.72, 1.22);
      torso.add(mantle);

      // Contoured cross-chest leather bow strap
      const bowStrap = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.09, 0.41, -0.11),
        new THREE.Vector3(0.145 * chestScaleX, 0.29, -0.03),
        new THREE.Vector3(0.148 * chestScaleX, 0.16, 0.07),
        new THREE.Vector3(0.06, 0.03, 0.13 * waistScaleZ),
      ]);
      torso.add(new THREE.Mesh(new THREE.TubeGeometry(bowStrap, 14, 0.014, 7, false), this.matLeatherDark));
    } else if (outfit === 'acolyte') {
      // High flared stand-up scalloped collar mantle behind neck (-X and ±Z), open cleanly in front (+X)
      const collarGeo = new THREE.CylinderGeometry(0.225, 0.148, 0.20, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56);
      // Cylinder theta=0 is +Z; rotate Y by +PI/2 puts the open front gap directly on +X!
      collarGeo.rotateY(Math.PI * 0.5);
      const highCollar = new THREE.Mesh(collarGeo, this.matCloak);
      highCollar.position.set(-0.02, 0.47, 0);
      torso.add(highCollar);

      // Brass border arc along collar top (gap aligned at +X)
      const rimGeo = new THREE.TorusGeometry(0.225, 0.013, 8, 20, Math.PI * 1.56);
      rimGeo.rotateX(Math.PI * 0.5);
      rimGeo.rotateY(-Math.PI * 0.22);
      const collarRim = new THREE.Mesh(rimGeo, this.matBrass);
      collarRim.position.set(-0.02, 0.568, 0);
      torso.add(collarRim);

      // Ornate front brass clasp holding mantle
      const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 1), this.matBrass);
      clasp.scale.set(0.55, 1.15, 1.35);
      clasp.position.set(0.148 * chestScaleX + 0.04, 0.365, 0);
      torso.add(clasp);

      // Curved draped gothic stole hanging cleanly down front chest contour
      const stole = new THREE.Mesh(buildCurvedRibbonGeo(0.088, 0.072, 0.36, 0.022, 0, true), this.matCloakDark);
      stole.position.set(0.132 * chestScaleX + 0.03, 0.36, 0);
      torso.add(stole);
    }

    // ─── QUIVER ON BACK (visible whenever holding a bow!) ──────────────────
    const quiver = new THREE.Group();
    quiver.position.set(-0.148, 0.26, -0.055);
    quiver.rotation.set(-0.46, 0, 0.22);
    quiver.visible = this.activeWeaponStyle === 'bow';

    const qBody = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.042, 0.42, 12), this.matLeather);
    quiver.add(qBody);
    const qRim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.011, 8, 14), this.matBrass);
    qRim.rotation.x = Math.PI * 0.5;
    qRim.position.y = 0.21;
    quiver.add(qRim);

    const arrowShaftGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6);
    const fShape = new THREE.Shape();
    fShape.moveTo(0, -0.028);
    fShape.lineTo(0.026, -0.008);
    fShape.lineTo(0.018, 0.030);
    fShape.lineTo(0, 0.028);
    fShape.closePath();
    const fletchGeo = extrudeCenteredZ(fShape, 0.003, 0, 0, 6);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.3;
      const sx = Math.cos(a) * 0.022;
      const sz = Math.sin(a) * 0.022;
      const s = new THREE.Mesh(arrowShaftGeo, this.matWood);
      s.position.set(sx, 0.25 + (i % 2) * 0.03, sz);
      const f = new THREE.Mesh(fletchGeo, this.matFletch);
      f.position.set(sx, 0.31 + (i % 2) * 0.03, sz);
      f.rotation.y = a;
      quiver.add(s, f);
    }
    torso.add(quiver);
    this.quiverGroup = quiver;

    // ─── 3-SEGMENT CURVED RAVENSWATCH GOTHIC SPRING CLOAK ──────────────────
    const cloakAnchor = new THREE.Group();
    cloakAnchor.position.set(outfit === 'ranger' ? -0.105 : -0.115, 0.40, outfit === 'ranger' ? -0.04 : 0);
    torso.add(cloakAnchor);

    const segLengths =
      outfit === 'acolyte' ? [0.27, 0.29, 0.28] : outfit === 'mercenary' ? [0.22, 0.21, 0.18] : [0.25, 0.26, 0.24];
    const segWidths =
      outfit === 'acolyte'
        ? [0.38, 0.46, 0.56]
        : outfit === 'ranger'
          ? [0.30, 0.36, 0.44]
          : outfit === 'mercenary'
            ? [0.31, 0.34, 0.34]
            : [0.36, 0.43, 0.52];

    let parent: THREE.Object3D = cloakAnchor;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      if (i > 0) seg.position.set(0, -segLengths[i - 1]! + 0.02, 0);

      const len = segLengths[i]!;
      const topW = segWidths[Math.max(0, i - 1)]!;
      const botW = segWidths[i]!;
      const geo = this.buildCloakSegmentGeo(topW, botW, len, i === 2, i);
      const mesh = new THREE.Mesh(geo, i === 2 ? this.matCloakDark : this.matCloak);
      seg.add(mesh);

      parent.add(seg);
      this.cloakSegments.push(seg);
      parent = seg;
    }

    // ─── HEAD & FACE (torso +0.46 => world y = 1.10, crown ~1.42) ──────────
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.46, 0);
    torso.add(headGroup);
    this.headGroup = headGroup;

    // Smooth neck sinking cleanly into torso collar
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.13, 14), this.matSkin);
    neck.position.y = 0.02;
    headGroup.add(neck);

    // Smooth high-res sculpted head cranium + subtle rounded jaw taper toward +X
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.140, 18, 14), this.matSkin);
    cranium.scale.set(1.04, 1.07, 0.94);
    cranium.position.set(0.008, 0.16, 0);
    headGroup.add(cranium);

    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.076, 12, 10), this.matSkin);
    chin.position.set(0.056, 0.082, 0);
    chin.scale.set(1.12, 0.92, isMale ? 1.14 : 0.92);
    headGroup.add(chin);

    // Ears
    const earGeo = new THREE.SphereGeometry(0.028, 9, 8);
    for (const sgn of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, this.matSkin);
      ear.scale.set(0.55, 1.0, 0.7);
      ear.position.set(-0.01, 0.155, sgn * 0.128);
      headGroup.add(ear);
    }

    // Sculpted rounded nose bridge pointing +X
    const nose = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.028, 4, 8), this.matSkin);
    nose.rotation.z = -Math.PI * 0.42;
    nose.position.set(0.152, 0.142, 0);
    headGroup.add(nose);

    // Eyes & curved tapered eyebrows facing +X (zero BoxGeometry!)
    const eyeGeo = new THREE.SphereGeometry(0.018, 10, 10);
    const glintGeo = new THREE.SphereGeometry(0.007, 8, 8);
    for (const sgn of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, this.matEyeDark);
      eye.position.set(0.130, 0.168, sgn * 0.048);
      headGroup.add(eye);

      const glint = new THREE.Mesh(glintGeo, this.matEyeGlint);
      glint.position.set(0.145, 0.174, sgn * 0.045);
      headGroup.add(glint);

      const browCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.136, 0.190, sgn * 0.024),
        new THREE.Vector3(0.134, 0.199, sgn * 0.048),
        new THREE.Vector3(0.120, 0.192, sgn * 0.072),
      ]);
      const brow = new THREE.Mesh(
        new THREE.TubeGeometry(browCurve, 8, isMale ? 0.009 : 0.0065, 6, false),
        this.matHair
      );
      headGroup.add(brow);
    }

    // Outfit & Gender-accurate Hair / Hood!
    // STRICT RULE: ranger_female (and ranger_male), mercenary, and acolyte have STRICTLY NO HOOD on head!
    if (outfit === 'wanderer') {
      this.buildHoodAndFringe(headGroup, isMale);
    } else {
      this.buildHair(headGroup, outfit, isMale);
    }

    // ─── ARMS & RIGID HAND SOCKETS (smooth 14-seg limbs, zero boxy wraps!) ─
    const buildArm = (side: -1 | 1): {
      upper: THREE.Group;
      forearm: THREE.Group;
      socket: THREE.Group;
    } => {
      const upper = new THREE.Group();
      upper.rotation.order = 'YXZ';
      upper.position.set(0, 0.37, side * shoulderZ);
      torso.add(upper);

      // Rounded shoulder cap overlapping torso seamlessly
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(armRadius * 1.24, 12, 10),
        outfit === 'mercenary' && side === -1 ? this.matIron : this.matCloak
      );
      upper.add(cap);

      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(armRadius * 1.04, armRadius * 0.90, 0.21, 14),
        outfit === 'mercenary' ? this.matTunic : this.matCloak
      );
      sleeve.position.y = -0.105;
      upper.add(sleeve);

      const forearm = new THREE.Group();
      forearm.position.set(0, -0.20, 0);
      upper.add(forearm);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(armRadius * 0.88, 12, 10), this.matTunic);
      forearm.add(elbow);

      // Sculpted flared leather archer/knight bracer on lower forearm
      const bracerPts = [
        new THREE.Vector2(armRadius * 0.78, -0.195),
        new THREE.Vector2(armRadius * 0.86, -0.10),
        new THREE.Vector2(armRadius * 0.98, -0.008),
        new THREE.Vector2(armRadius * 0.88, 0.0),
      ];
      const bracer = new THREE.Mesh(
        new THREE.LatheGeometry(bracerPts, 14),
        outfit === 'ranger' ? this.matLeather : this.matLeatherDark
      );
      forearm.add(bracer);

      const wristTrim = new THREE.Mesh(
        new THREE.TorusGeometry(armRadius * 0.82, 0.011, 8, 14),
        this.matBrass
      );
      wristTrim.rotation.x = Math.PI * 0.5;
      wristTrim.position.y = -0.185;
      forearm.add(wristTrim);

      // Rigid hand socket directly at wrist end (0, -0.21, 0)
      const socket = new THREE.Group();
      socket.rotation.order = 'ZYX';
      socket.position.set(0, -0.21, 0);
      forearm.add(socket);

      // Rounded leather combat gauntlet / clenched fist centered rigidly around grip origin (0,0,0)
      const fist = new THREE.Mesh(new THREE.SphereGeometry(armRadius * 0.90, 12, 10), this.matSkin);
      fist.scale.set(1.08, 0.95, 0.92);
      socket.add(fist);

      const gauntletCuff = new THREE.Mesh(
        new THREE.CylinderGeometry(armRadius * 0.96, armRadius * 0.86, armRadius * 0.96, 12),
        this.matLeatherDark
      );
      gauntletCuff.position.y = 0.014;
      socket.add(gauntletCuff);

      const knucklePlate = new THREE.Mesh(
        new THREE.CapsuleGeometry(armRadius * 0.34, armRadius * 0.72, 4, 8),
        outfit === 'mercenary' ? this.matIron : this.matLeather
      );
      knucklePlate.rotation.x = Math.PI * 0.5;
      knucklePlate.position.set(armRadius * 0.56, 0.004, 0);
      socket.add(knucklePlate);

      return { upper, forearm, socket };
    };

    const rightArm = buildArm(1);
    const leftArm = buildArm(-1);
    this.armR = rightArm.upper;
    this.forearmR = rightArm.forearm;
    this.socketRightHand = rightArm.socket;
    this.armL = leftArm.upper;
    this.forearmL = leftArm.forearm;
    this.socketLeftHand = leftArm.socket;

    // Re-attach existing weapon / shield rigidly into the newly built sockets
    if (this.weaponHandle) {
      this.socketRightHand.add(this.weaponHandle.group);
    }
    if (this.shieldHandle) {
      this.socketLeftHand.add(this.shieldHandle.group);
    }

    markCastReceive(this.dynamicBodyGroup);
  }

  /**
   * Builds a curved, arched, billowing Ravenswatch gothic cloak segment.
   * Segment 2 flares into a dramatic triple-pointed dark-fantasy gothic hem!
   */
  private buildCloakSegmentGeo(
    topW: number,
    botW: number,
    len: number,
    pointedHem: boolean,
    segIdx: number
  ): THREE.BufferGeometry {
    const cols = 8;
    const rows = 3;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const w = lerp(topW, botW, v);
      const hw = w * 0.5;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const t = u * 2 - 1; // -1..+1 across width
        const z = t * hw;
        // Concave wrap arching smoothly around back shoulders + vertical cloth pleats
        const archX = -0.058 * (1 - t * t) - segIdx * 0.008 * v;
        const pleatX = Math.cos(u * Math.PI * 4.0) * 0.015 * (0.35 + v * 0.65);
        // Gothic triple-point silhouette on final segment (long center lance + swept side wings!)
        let hemDrop = 0;
        if (pointedHem && r === rows) {
          const centerLance = Math.pow(Math.max(0, 1 - Math.abs(t) * 1.45), 1.4) * len * 0.42;
          const sideWings = Math.pow(Math.abs(t), 2.2) * len * 0.20;
          hemDrop = centerLance + sideWings - len * 0.14;
        }
        const y = -v * len - hemDrop;
        positions.push(archX + pleatX, y, z);
        uvs.push(u, 1 - v);
      }
    }

    const stride = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * stride + c;
        const b = a + 1;
        const d = (r + 1) * stride + c;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildHoodAndFringe(headGroup: THREE.Group, isMale: boolean): void {
    // Deep cowl wrapping crown, back (-X), and sides (±Z) while leaving face clear along +X!
    // SphereGeometry phi=0 is -X (back), phi=PI is +X (front).
    const hoodDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.168, 16, 12, -Math.PI * 0.72, Math.PI * 1.44, 0, Math.PI * 0.74),
      this.matCloak
    );
    hoodDome.position.set(-0.018, 0.175, 0);
    hoodDome.scale.set(1.12, 1.08, 1.05);
    headGroup.add(hoodDome);

    // Swept pointed Ravenswatch hood tail drooping back-down (-X)
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.04, 0.24, 0),
      new THREE.Vector3(-0.15, 0.22, 0),
      new THREE.Vector3(-0.26, 0.11, 0),
    ]);
    const tailPts = tailCurve.getPoints(12);
    const tailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tailPts), 10, 0.088, 10, false);
    const tPos = tailGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < tPos.count; i++) {
      const px = tPos.getX(i);
      const t = clamp((-px - 0.04) / 0.22, 0, 1);
      const center = tailCurve.getPoint(t);
      const scale = 1 - t * 0.82;
      tPos.setXYZ(
        i,
        center.x + (px - center.x) * scale,
        center.y + (tPos.getY(i) - center.y) * scale,
        center.z + (tPos.getZ(i) - center.z) * scale
      );
    }
    tPos.needsUpdate = true;
    tailGeo.computeVertexNormals();
    headGroup.add(new THREE.Mesh(tailGeo, this.matCloakDark));

    // Overhanging front brow rim framing face cleanly along +X
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.027, 9, 18, Math.PI * 0.94), this.matCloakDark);
    brim.rotation.y = Math.PI * 0.5;
    brim.rotation.z = Math.PI * 0.03;
    brim.position.set(0.068, 0.19, 0);
    brim.scale.set(1.0, 1.15, 0.95);
    headGroup.add(brim);

    // Sculpted curved hair bangs peeking naturally beneath hood brim (zero boxes!)
    const bangCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.095, 0.232, -0.075),
      new THREE.Vector3(0.128, 0.242, 0),
      new THREE.Vector3(0.095, 0.230, 0.075),
    ]);
    headGroup.add(new THREE.Mesh(new THREE.TubeGeometry(bangCurve, 10, 0.028, 7, false), this.matHair));

    if (!isMale) {
      for (const sgn of [-1, 1]) {
        const lock = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.16, 8), this.matHair);
        lock.position.set(0.075, 0.13, sgn * 0.112);
        lock.rotation.set(sgn * 0.08, 0, Math.PI + 0.16);
        headGroup.add(lock);
      }
    }
  }

  private buildHair(headGroup: THREE.Group, outfit: OutfitId, isMale: boolean): void {
    // Full cranium hair cap (STRICTLY NO hood!)
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.152, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      this.matHair
    );
    cap.scale.set(1.08, 1.04, 0.98);
    cap.position.set(-0.008, 0.175, 0);
    headGroup.add(cap);

    // Rear hair mass covering back of head
    const backMass = new THREE.Mesh(new THREE.SphereGeometry(0.139, 14, 12), this.matHair);
    backMass.scale.set(0.96, 1.08, 0.96);
    backMass.position.set(-0.055, 0.145, 0);
    headGroup.add(backMass);

    // Sculpted swept bangs (zero boxy slabs!)
    const bangCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.082, 0.250, -0.095),
      new THREE.Vector3(0.132, 0.268, isMale ? 0.0 : -0.015),
      new THREE.Vector3(0.082, 0.244, 0.095),
    ]);
    headGroup.add(new THREE.Mesh(new THREE.TubeGeometry(bangCurve, 12, 0.036, 8, false), this.matHair));

    // Swept crown tuft for Ravenswatch stylized silhouette
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 8), this.matHair);
    tuft.position.set(0.06, 0.305, isMale ? 0.02 : -0.03);
    tuft.rotation.set(isMale ? 0.25 : -0.35, 0, -0.85);
    headGroup.add(tuft);

    if (!isMale) {
      // Soft shoulder-framing curved side locks for female silhouettes
      const sideLen = outfit === 'ranger' ? 0.22 : 0.20;
      for (const sgn of [-1, 1]) {
        const lock = new THREE.Mesh(
          new THREE.CylinderGeometry(0.030, 0.012, sideLen, 9),
          this.matHair
        );
        lock.position.set(0.030, 0.12, sgn * 0.132);
        lock.rotation.set(sgn * 0.10, 0, 0.12);
        headGroup.add(lock);
      }

      // Animated braid / ponytail trailing gracefully behind head (-X)
      const braid = new THREE.Group();
      braid.position.set(-0.135, 0.13, 0);
      const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.18, 10), this.matHair);
      seg1.position.set(-0.03, -0.09, 0);
      seg1.rotation.z = -0.35;
      const seg2 = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.16, 9), this.matHair);
      seg2.position.set(-0.08, -0.22, 0);
      seg2.rotation.z = Math.PI - 0.22;
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.009, 8, 12), this.matBrass);
      tie.position.set(-0.015, -0.02, 0);
      tie.rotation.x = Math.PI * 0.5;
      braid.add(seg1, seg2, tie);
      headGroup.add(braid);
      this.braidGroup = braid;
    } else {
      // Rugged sculpted swept side locks
      for (const sgn of [-1, 1]) {
        const sideLock = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.13, 8), this.matHair);
        sideLock.position.set(0.012, 0.13, sgn * 0.130);
        sideLock.rotation.set(sgn * 0.12, 0, Math.PI + 0.18);
        headGroup.add(sideLock);
      }
      if (outfit === 'ranger') {
        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.070, 0.20, 9), this.matHair);
        tail.position.set(-0.125, 0.10, 0);
        tail.rotation.z = Math.PI * 0.65;
        headGroup.add(tail);
      }
    }
  }

  private syncAppearance(a: CharacterAppearance): void {
    const outfit = resolveOutfit(a);
    const gender: 'male' | 'female' = a.gender === 'female' ? 'female' : 'male';
    if (outfit !== this.builtOutfit || gender !== this.builtGender) {
      this.buildBody(outfit, gender);
    }

    const cloakHex = a.cloakColor || '#4a3222';
    const hairHex = a.hairColor || '#261b16';
    const skinHex = a.skinTone || '#c99672';

    if (cloakHex !== this.lastCloakHex) {
      this.lastCloakHex = cloakHex;
      this.matCloak.color.set(cloakHex);
      this.scratchColor.set(cloakHex).multiplyScalar(0.68);
      this.matCloakDark.color.copy(this.scratchColor);
    }
    if (hairHex !== this.lastHairHex) {
      this.lastHairHex = hairHex;
      this.matHair.color.set(hairHex);
    }
    if (skinHex !== this.lastSkinHex) {
      this.lastSkinHex = skinHex;
      this.matSkin.color.set(skinHex);
    }
  }

  private syncGear(rt: RealtimeState): void {
    const activeItem = getActiveWeapon(rt.core.player);
    const weaponId = activeItem?.itemId ?? null;
    if (weaponId !== this.currentWeaponItemId) {
      this.currentWeaponItemId = weaponId;
      if (this.weaponHandle) {
        if (this.weaponHandle.group.parent) {
          this.weaponHandle.group.parent.remove(this.weaponHandle.group);
        }
        this.weaponHandle.dispose();
        this.weaponHandle = null;
      }
      if (weaponId) {
        this.weaponHandle = createWeapon3D(weaponId, this.textures);
        this.activeWeaponStyle = this.weaponHandle.style;
        if (this.socketRightHand) {
          this.socketRightHand.add(this.weaponHandle.group);
        }
      } else {
        this.activeWeaponStyle = 'unarmed';
      }
      if (this.quiverGroup) {
        this.quiverGroup.visible = this.activeWeaponStyle === 'bow';
      }
    }

    const offInst = rt.core.player.equipment.offHand;
    const offDef = offInst ? ITEMS[offInst.itemId] : null;
    const offShieldId =
      offInst && (offDef?.category === 'shield' || offDef?.weaponKind === 'shield') ? offInst.itemId : null;
    if (offShieldId !== this.currentOffHandItemId) {
      this.currentOffHandItemId = offShieldId;
      if (this.shieldHandle) {
        if (this.shieldHandle.group.parent) {
          this.shieldHandle.group.parent.remove(this.shieldHandle.group);
        }
        this.shieldHandle.dispose();
        this.shieldHandle = null;
      }
      if (offShieldId) {
        this.shieldHandle = createShield3D(offShieldId, this.textures);
        if (this.socketLeftHand) {
          this.socketLeftHand.add(this.shieldHandle.group);
        }
      }
    }
  }

  private updateGhosts(rt: RealtimeState): void {
    const list = rt.ghosts;
    const count = Math.min(GHOST_POOL_SIZE, list.length);
    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const entry = this.ghosts[i]!;
      if (i >= count) {
        entry.group.visible = false;
        continue;
      }
      const g = list[i]!;
      const ratio = g.maxLife > 0 ? clamp(g.life / g.maxLife, 0, 1) : 0;
      if (ratio <= 0.01) {
        entry.group.visible = false;
        continue;
      }
      let yaw = this.ghostYaws.get(g);
      if (yaw === undefined) {
        yaw = this.currentYaw;
        this.ghostYaws.set(g, yaw);
      }
      entry.group.visible = true;
      entry.group.position.set(g.x, 0, g.y);
      entry.group.rotation.y = yaw;
      entry.group.scale.set(1.0 + (1 - ratio) * 0.12, 1.0 - (1 - ratio) * 0.08, 1.0);

      if (g.tint === 'gold') {
        this.scratchColor.set('#ffd65c');
        this.scratchColor2.set('#ffaa20');
      } else if (g.tint === 'crimson') {
        this.scratchColor.set('#ff524c');
        this.scratchColor2.set('#d41828');
      } else {
        this.scratchColor.set('#58e8ff');
        this.scratchColor2.set('#1ea8ff');
      }
      entry.bodyMat.color.copy(this.scratchColor);
      entry.bodyMat.emissive.copy(this.scratchColor2);
      entry.bodyMat.opacity = ratio * 0.42;
      entry.cloakMat.color.copy(this.scratchColor);
      entry.cloakMat.emissive.copy(this.scratchColor2);
      entry.cloakMat.opacity = ratio * 0.34;
    }
  }

  private updateBowAnimation(drawAmount: number): void {
    const wh = this.weaponHandle;
    if (!wh || wh.style !== 'bow') return;
    const pull = clamp(drawAmount, 0, 1) * 0.24;
    if (wh.stringMesh) {
      const posAttr = wh.stringMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(1, -0.20 - pull, 0, 0);
      posAttr.needsUpdate = true;
    }
    if (wh.arrowMesh) {
      wh.arrowMesh.position.x = -0.02 - pull;
    }
  }

  private updateCrystalAnimation(dt: number, pulsing: number): void {
    const wh = this.weaponHandle;
    if (!wh?.crystal) return;
    const t = this.animTime;
    if (wh.style === 'staff') {
      wh.crystal.rotation.x += dt * (1.5 + pulsing * 4.5);
      wh.crystal.rotation.y += dt * (1.1 + pulsing * 3.0);
      const s = 1.0 + Math.sin(t * 4.2) * 0.06 + pulsing * 0.28;
      wh.crystal.scale.setScalar(s);
      const embers = wh.crystal.userData.embers as THREE.Mesh[] | undefined;
      if (embers) {
        for (let i = 0; i < embers.length; i++) {
          const e = embers[i]!;
          const a = t * (2.4 + i * 0.35) + (i * Math.PI * 2) / embers.length;
          e.position.set(
            Math.sin(a * 0.9) * 0.065,
            Math.cos(a) * (0.095 + pulsing * 0.03),
            Math.sin(a) * (0.095 + pulsing * 0.03)
          );
        }
      }
    } else {
      // Lakiratas sword pulsing crimson rune core
      const s = 1.0 + Math.sin(t * 3.6) * 0.04;
      wh.crystal.scale.set(1, s, 1);
    }
  }

  private mountAiHero(asset: LoadedGltfAsset): void {
    if (this.aiHeroDisposed) return;
    const wrapper = new THREE.Group();
    wrapper.name = 'ai_hero_seeker_root';
    const clone = cloneSkinned(asset.scene) as THREE.Group;
    // Hero faces +Z in glTF export -> rotate +90deg Y so front faces +X (aimAngleToYaw)
    clone.rotation.y = Math.PI * 0.5;
    wrapper.add(clone);
    wrapper.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(wrapper);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const targetH = 1.62;
    const s = size.y > 0.05 ? targetH / size.y : 1.62;
    clone.scale.setScalar(s);
    clone.position.set(-center.x * s, -box.min.y * s, -center.z * s);

    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh.material instanceof THREE.MeshStandardMaterial) {
        const m = mesh.material.clone();
        m.roughness = Math.max(m.roughness, 0.72);
        m.metalness = Math.min(m.metalness, 0.35);
        applyCharacterStylized(m, HERO_RIM_COLOR, 0.56);
        mesh.material = m;
        this.aiHeroMat = m;
      }
    });

    const handR = clone.getObjectByName('Hand.R') ?? clone.getObjectByName('HandR') ?? null;
    const handL = clone.getObjectByName('Hand.L') ?? clone.getObjectByName('HandL') ?? null;
    const mixer = new THREE.AnimationMixer(clone);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of asset.animations) {
      actions.set(clip.name, mixer.clipAction(clip));
    }

    this.aiHeroWeaponPivotR = new THREE.Group();
    this.aiHeroWeaponPivotR.name = 'ai_hero_weapon_r';
    this.aiHeroShieldPivotL = new THREE.Group();
    this.aiHeroShieldPivotL.name = 'ai_hero_shield_l';
    this.bodyPivot.add(this.aiHeroWeaponPivotR);
    this.bodyPivot.add(this.aiHeroShieldPivotL);

    wrapper.visible = false;
    this.bodyPivot.add(wrapper);

    this.aiHeroRoot = wrapper;
    this.aiHeroMixer = mixer;
    this.aiHeroActions = actions;
    this.aiHeroHandR = handR;
    this.aiHeroHandL = handL;
    this.aiHeroReady = true;
    this.playAiHeroAnim('Idle', 0.01, true, 1.0);
  }

  private playAiHeroAnim(name: string, fade = 0.12, loop = true, timeScale = 1.0): void {
    const next = this.aiHeroActions.get(name);
    if (!next) return;
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = timeScale;
    if (this.aiHeroActiveAnim === name) return;
    const prev = this.aiHeroActiveAnim ? this.aiHeroActions.get(this.aiHeroActiveAnim) : null;
    next.reset();
    next.play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fade, true);
    }
    this.aiHeroActiveAnim = name;
  }

  update(rt: RealtimeState, dt: number): void {
    const safeDt = clamp(dt, 0, 0.05);
    this.animTime += safeDt;

    const p = rt.player;
    this.syncAppearance(rt.core.player.appearance);
    this.syncGear(rt);

    // Toggle sculpted AI Hero Seeker for male appearances (female keeps procedural outfit rig seamlessly)
    const useAiHero = this.aiHeroReady && (rt.core.player.appearance.gender ?? 'male') === 'male';
    if (useAiHero !== this.aiHeroActive) {
      this.aiHeroActive = useAiHero;
      this.dynamicBodyGroup.visible = !useAiHero;
      if (this.aiHeroRoot) this.aiHeroRoot.visible = useAiHero;
      if (useAiHero) {
        if (this.weaponHandle && this.aiHeroWeaponPivotR) {
          this.aiHeroWeaponPivotR.add(this.weaponHandle.group);
        }
        if (this.shieldHandle && this.aiHeroShieldPivotL) {
          this.aiHeroShieldPivotL.add(this.shieldHandle.group);
        }
      } else {
        if (this.weaponHandle && this.socketRightHand) {
          this.socketRightHand.add(this.weaponHandle.group);
        }
        if (this.shieldHandle && this.socketLeftHand) {
          this.socketLeftHand.add(this.shieldHandle.group);
        }
      }
    }
    // Keep newly swapped weapons/shields attached to active hand socket
    if (useAiHero) {
      if (this.weaponHandle && this.aiHeroWeaponPivotR && this.weaponHandle.group.parent !== this.aiHeroWeaponPivotR) {
        this.aiHeroWeaponPivotR.add(this.weaponHandle.group);
      }
      if (this.shieldHandle && this.aiHeroShieldPivotL && this.shieldHandle.group.parent !== this.aiHeroShieldPivotL) {
        this.aiHeroShieldPivotL.add(this.shieldHandle.group);
      }
    }

    // Position root smoothly in world XZ
    this.heroPivot.position.set(p.x, 0, p.y);

    // Rotate bodyPivot smoothly toward aimAngle (-aimAngle makes local +X face target!)
    const targetYaw = aimAngleToYaw(p.aimAngle);
    if (!this.yawInitialized) {
      this.currentYaw = targetYaw;
      this.yawInitialized = true;
    } else {
      const diff = shortestAngleDiff(this.currentYaw, targetYaw);
      const turnRate = p.swingTimer > 0 ? 22 : 16;
      this.currentYaw += diff * (1 - Math.exp(-turnRate * safeDt));
    }
    this.bodyPivot.rotation.y = this.currentYaw;

    // Velocity in body local frame for lean & billowing spring cloak
    const cosY = Math.cos(this.currentYaw);
    const sinY = Math.sin(this.currentYaw);
    const worldVx = p.vx + (p.dashTimer > 0 ? p.dashDirX * 9 : 0);
    const worldVy = p.vy + (p.dashTimer > 0 ? p.dashDirY * 9 : 0);
    // Inverse Ry(yaw) transform: localX = worldX*cos - worldZ*sin, localZ = worldX*sin + worldZ*cos
    const localFwdVel = worldVx * cosY - worldVy * sinY;
    const localSideVel = worldVx * sinY + worldVy * cosY;
    const speed = Math.hypot(worldVx, worldVy);

    // Contact ring subtle breath + parry/dash color hint
    const ringScale = 1.0 + Math.sin(this.animTime * 2.4) * 0.03 + (p.dashTimer > 0 ? 0.14 : 0);
    this.contactRing.scale.setScalar(ringScale);
    if (p.parryWindow > 0) {
      this.contactMat.color.set('#ffda66');
      this.contactMat.opacity = 0.62;
    } else if (p.dashTimer > 0) {
      this.contactMat.color.set('#44e2ff');
      this.contactMat.opacity = 0.56;
    } else {
      this.contactMat.color.set('#d8bc82');
      this.contactMat.opacity = 0.26;
    }

    // Parry hexagon glow aura
    const parryActive = p.parryWindow > 0;
    this.parryAura.visible = parryActive;
    if (parryActive) {
      const pulse = 0.94 + Math.sin(this.animTime * 26) * 0.08;
      this.parryAura.scale.setScalar(pulse);
      this.parryAuraMat.opacity = 0.20 + Math.sin(this.animTime * 20) * 0.07;
      this.parryRingMat.emissiveIntensity = 2.4 + Math.sin(this.animTime * 22) * 0.5;
    }

    // Dash squash/stretch lunge feel
    if (p.dashTimer > 0) {
      this.bodyPivot.scale.set(1.16, 0.89, 0.92);
    } else {
      this.bodyPivot.scale.set(
        lerp(this.bodyPivot.scale.x, 1.0, Math.min(1, safeDt * 18)),
        lerp(this.bodyPivot.scale.y, 1.0, Math.min(1, safeDt * 18)),
        lerp(this.bodyPivot.scale.z, 1.0, Math.min(1, safeDt * 18))
      );
    }

    // Emissive status flashes (damage hitFlash, dash cyan tint, parry golden rim)
    const hitActive = p.hitFlash > 0;
    const dashActive = p.dashTimer > 0;
    const flashIntensity = hitActive ? Math.min(1.0, p.hitFlash * 5) : dashActive ? 0.42 : parryActive ? 0.24 : 0;
    if (flashIntensity > 0.005 || this.prevFlashIntensity > 0.005) {
      const targetColor = hitActive ? this.scratchCrimson : dashActive ? this.scratchCyan : this.scratchGold;
      for (const m of this.tintableMaterials) {
        m.emissive.copy(flashIntensity > 0.005 ? targetColor : this.scratchBlack);
        m.emissiveIntensity = flashIntensity;
      }
      if (this.aiHeroMat) {
        this.aiHeroMat.emissive.copy(flashIntensity > 0.005 ? targetColor : this.scratchBlack);
        this.aiHeroMat.emissiveIntensity = flashIntensity;
      }
      this.prevFlashIntensity = flashIntensity;
    }

    // Drive sculpted AI Hero Seeker skeletal AnimationMixer & bone-tracked weapon/shield sockets
    if (useAiHero && this.aiHeroMixer && this.aiHeroRoot) {
      const movingFast = p.walking && Math.hypot(worldVx, worldVy) > 0.15;
      if (p.swingTimer > 0) {
        this.playAiHeroAnim('Attack', 0.06, false, 1.85);
      } else if (movingFast) {
        const rate = clamp(Math.hypot(worldVx, worldVy) / 3.8, 0.85, 1.45);
        this.playAiHeroAnim('Run', 0.11, true, rate);
      } else {
        this.playAiHeroAnim('Idle', 0.14, true, 1.0);
      }
      this.aiHeroMixer.update(safeDt);
      this.bodyPivot.updateMatrixWorld(true);
      if (this.aiHeroHandR && this.aiHeroWeaponPivotR) {
        this.aiHeroHandR.getWorldPosition(this.aiTmpVec);
        this.bodyPivot.worldToLocal(this.aiTmpVec);
        this.aiHeroWeaponPivotR.position.copy(this.aiTmpVec);
        this.aiHeroWeaponPivotR.rotation.set(0.18, 0, p.swingTimer > 0 ? -0.95 : -0.32);
      }
      if (this.aiHeroHandL && this.aiHeroShieldPivotL) {
        this.aiHeroHandL.getWorldPosition(this.aiTmpVec);
        this.bodyPivot.worldToLocal(this.aiTmpVec);
        this.aiHeroShieldPivotL.position.copy(this.aiTmpVec);
        this.aiHeroShieldPivotL.rotation.set(0, 0.25, p.parryWindow > 0 ? 0.55 : 0.08);
      }
    }

    // Walk & Idle transforms
    const walkWave = Math.sin(p.walkPhase * Math.PI * 2);
    const walkCos = Math.cos(p.walkPhase * Math.PI * 2);
    const isWalking = p.walking && speed > 0.15;
    const strideAmp = isWalking ? clamp(speed / 4.2, 0.4, 1.0) : 0;
    const idleBreath = Math.sin(this.animTime * 2.5);

    if (this.pelvis && this.torso && this.headGroup && this.legL && this.legR && this.kneeL && this.kneeR) {
      // Grounded pelvis bob (0 when feet planted!)
      this.pelvis.position.y =
        0.58 + (isWalking ? Math.abs(walkCos) * 0.042 * strideAmp : idleBreath * 0.012);

      // Leg stride & rear-hinged knee flex
      if (isWalking) {
        this.legR.rotation.z = walkWave * 0.56 * strideAmp;
        this.legL.rotation.z = -walkWave * 0.56 * strideAmp;
        this.kneeR.rotation.z =
          -Math.max(0, -walkWave) * 0.58 * strideAmp -
          Math.max(0, Math.sin(p.walkPhase * Math.PI * 2 - 0.9)) * 0.22 * strideAmp;
        this.kneeL.rotation.z =
          -Math.max(0, walkWave) * 0.58 * strideAmp -
          Math.max(0, Math.sin(p.walkPhase * Math.PI * 2 + Math.PI - 0.9)) * 0.22 * strideAmp;
      } else if (p.dashTimer > 0) {
        this.legR.rotation.z = 0.42;
        this.legL.rotation.z = -0.58;
        this.kneeR.rotation.z = -0.35;
        this.kneeL.rotation.z = -0.45;
      } else {
        this.legR.rotation.z = lerp(this.legR.rotation.z, 0.05, Math.min(1, safeDt * 12));
        this.legL.rotation.z = lerp(this.legL.rotation.z, -0.06, Math.min(1, safeDt * 12));
        this.kneeR.rotation.z = lerp(this.kneeR.rotation.z, -0.04, Math.min(1, safeDt * 12));
        this.kneeL.rotation.z = lerp(this.kneeL.rotation.z, -0.04, Math.min(1, safeDt * 12));
      }

      // Robe/tasset panels gently part with stride
      if (this.robeSkirtFront) {
        this.robeSkirtFront.rotation.z = isWalking ? Math.abs(walkWave) * 0.24 * strideAmp : 0.02;
      }
      if (this.robeSkirtBack) {
        this.robeSkirtBack.rotation.z = isWalking ? -Math.abs(walkWave) * 0.24 * strideAmp - 0.05 : -0.04;
      }

      // Torso forward lean into velocity/dash + idle breath expansion
      let torsoLeanZ = -clamp(localFwdVel * 0.04, -0.08, 0.22) - (p.dashTimer > 0 ? 0.26 : 0);
      let torsoTwistY = isWalking ? -walkWave * 0.08 * strideAmp : Math.sin(this.animTime * 1.4) * 0.025;
      let torsoTiltX = clamp(localSideVel * 0.025, -0.10, 0.10);

      // ─── ARMS & 3-PHASE COMBAT ANIMATION ──────────────────────────────
      if (this.armR && this.forearmR && this.socketRightHand && this.armL && this.forearmL && this.socketLeftHand) {
        const swinging = p.swingTimer > 0 && p.swingDuration > 0;
        const blockHeld = p.blockHeld || p.parryWindow > 0;
        const hasShieldOff = this.currentOffHandItemId !== null;

        // Default heroic combat-ready idle/walk poses
        let rArmX = -0.16;
        let rArmY = 0;
        let rArmZ = 0.34 - (isWalking ? walkWave * 0.22 * strideAmp : 0);
        let rForeZ = 0.26;
        let rSockX = 0;
        let rSockY = 0;
        let rSockZ = -0.14;

        let lArmX = 0.18;
        let lArmY = 0;
        let lArmZ = hasShieldOff ? 0.62 : 0.20 + (isWalking ? walkWave * 0.22 * strideAmp : 0);
        let lForeZ = hasShieldOff ? 0.42 : 0.28;
        let lSockX = 0;
        let lSockY = 0;
        let lSockZ = hasShieldOff ? -1.04 : 0;

        let bowDraw = 0;
        let crystalPulse = 0;

        if (this.activeWeaponStyle === 'spear') {
          rArmZ = 0.54;
          rForeZ = 0.36;
          rSockZ = -0.78;
        } else if (this.activeWeaponStyle === 'staff') {
          rArmZ = 0.52;
          rForeZ = 0.32;
          rSockZ = -0.45;
        } else if (this.activeWeaponStyle === 'bow') {
          rArmX = -0.06;
          rArmZ = 1.24;
          rForeZ = 0.08;
          rSockX = 0.22;
          rSockZ = -1.32;
          lArmX = 0.42;
          lArmZ = 0.96;
          lForeZ = 0.18;
          bowDraw = 0.08;
        }

        // Active Block / Parry raises shield / forearm across chest!
        if (blockHeld && !swinging) {
          if (hasShieldOff) {
            lArmX = 0.52;
            lArmZ = 1.05;
            lForeZ = 0.42;
            lSockZ = -1.46;
            lSockY = -0.25;
            torsoTwistY += 0.22;
            torsoLeanZ -= 0.06;
          } else {
            rArmX = 0.38;
            rArmZ = 1.08;
            rForeZ = 0.52;
            rSockX = 0.95;
            rSockZ = -0.82;
            torsoTwistY -= 0.18;
          }
        }

        // 3-phase attack swing (windup -> explosive strike -> crisp recovery)
        if (swinging) {
          const u = 1 - clamp(p.swingTimer / p.swingDuration, 0, 1);
          const style = p.swingStyle || this.activeWeaponStyle;
          const isFinisher = p.comboStep === 0 && !p.swingFlip;
          const flip = p.swingFlip ? -1 : 1;

          let env: number;
          if (u < 0.18) {
            const k = u / 0.18;
            env = -Math.sin(k * Math.PI * 0.5);
          } else if (u < 0.60) {
            const k = (u - 0.18) / 0.42;
            env = lerp(-1, 1, 1 - Math.pow(1 - k, 2.6));
          } else {
            const k = (u - 0.60) / 0.40;
            env = lerp(1, 0, k * k);
          }

          if (style === 'spear') {
            const thrust =
              u < 0.20 ? -0.35 * (u / 0.20) : u < 0.58 ? lerp(-0.35, 1.0, (u - 0.20) / 0.38) : lerp(1.0, 0, (u - 0.58) / 0.42);
            torsoTwistY += -0.22 * thrust;
            torsoLeanZ += -0.14 * Math.max(0, thrust);
            rArmX = -0.10;
            rArmZ = 0.85 + thrust * 0.58;
            rForeZ = 0.15 + Math.max(0, thrust) * 0.08;
            rSockX = 0;
            rSockY = 0;
            rSockZ = -(rArmZ + rForeZ) - 0.04;
          } else if (style === 'bow') {
            const draw = u < 0.52 ? Math.sin((u / 0.52) * Math.PI * 0.5) : lerp(1, 0.0, Math.min(1, (u - 0.52) / 0.14));
            bowDraw = draw;
            rArmX = -0.04;
            rArmZ = 1.32;
            rForeZ = 0.06;
            rSockX = 0.22;
            rSockZ = -1.38;
            lArmX = 0.55;
            lArmZ = 1.18 - draw * 0.92;
            lForeZ = 0.15 + draw * 1.15;
            torsoTwistY += -0.34 * draw;
          } else if (style === 'staff') {
            const push =
              u < 0.26 ? -0.45 * (u / 0.26) : u < 0.62 ? lerp(-0.45, 1.0, (u - 0.26) / 0.36) : lerp(1.0, 0, (u - 0.62) / 0.38);
            crystalPulse = Math.max(0, push);
            torsoTwistY += -0.18 * push;
            torsoLeanZ += -0.10 * Math.max(0, push);
            rArmX = -0.12;
            rArmZ = 0.78 + push * 0.58;
            rForeZ = 0.25 - push * 0.12;
            rSockZ = -(rArmZ + rForeZ) + 0.08;
          } else if (style === 'shield') {
            const bash =
              u < 0.24 ? -0.4 * (u / 0.24) : u < 0.60 ? lerp(-0.4, 1.0, (u - 0.24) / 0.36) : lerp(1.0, 0, (u - 0.60) / 0.40);
            torsoTwistY += 0.32 * bash;
            torsoLeanZ += -0.18 * Math.max(0, bash);
            if (hasShieldOff) {
              lArmX = 0.42;
              lArmZ = 0.95 + bash * 0.55;
              lForeZ = 0.30;
              lSockZ = -(lArmZ + lForeZ);
            } else {
              rArmX = 0.20;
              rArmZ = 0.95 + bash * 0.55;
              rForeZ = 0.25;
              rSockZ = -(rArmZ + rForeZ);
            }
          } else if (style === 'unarmed') {
            const punch =
              u < 0.18 ? -0.35 * (u / 0.18) : u < 0.55 ? lerp(-0.35, 1.0, (u - 0.18) / 0.37) : lerp(1.0, 0, (u - 0.55) / 0.45);
            const useLeft = p.swingFlip;
            torsoTwistY += (useLeft ? 0.32 : -0.32) * punch;
            torsoLeanZ += -0.14 * Math.max(0, punch);
            if (useLeft) {
              lArmX = 0.08;
              lArmZ = 0.72 + punch * 0.85;
              lForeZ = 0.55 - punch * 0.48;
              rArmZ = 0.55;
              rForeZ = 0.62;
            } else {
              rArmX = isFinisher ? -0.45 * Math.max(0, punch) : -0.08;
              rArmZ = 0.72 + punch * 0.85;
              rForeZ = 0.55 - punch * 0.48;
              lArmZ = 0.55;
              lForeZ = 0.62;
            }
          } else {
            // Sword / Dagger true horizontal sweeping arcs around torso vertical UP (+Y)!
            const sweepScale = style === 'dagger' ? 0.88 : isFinisher ? 1.08 : 0.96;
            const swingYaw = env * 1.15 * flip * sweepScale;
            torsoTwistY += swingYaw * 0.38;
            torsoLeanZ += -0.12 * (1 - Math.abs(u - 0.45) * 1.5);
            rArmY = swingYaw * 0.85;
            rArmZ = 1.24 + (isFinisher ? 0.10 : 0.0);
            rArmX = -0.10;
            rForeZ = 0.20;
            rSockX = flip * Math.PI * 0.48;
            rSockY = 0;
            rSockZ = -(rArmZ + rForeZ) + 0.06;
          }
        }

        const armLerp = swinging ? 1 : Math.min(1, safeDt * 18);
        this.armR.rotation.set(
          lerp(this.armR.rotation.x, rArmX, armLerp),
          lerp(this.armR.rotation.y, rArmY, armLerp),
          lerp(this.armR.rotation.z, rArmZ, armLerp)
        );
        this.forearmR.rotation.z = lerp(this.forearmR.rotation.z, rForeZ, armLerp);
        this.socketRightHand.rotation.set(
          lerp(this.socketRightHand.rotation.x, rSockX, armLerp),
          lerp(this.socketRightHand.rotation.y, rSockY, armLerp),
          lerp(this.socketRightHand.rotation.z, rSockZ, armLerp)
        );

        this.armL.rotation.set(
          lerp(this.armL.rotation.x, lArmX, armLerp),
          lerp(this.armL.rotation.y, lArmY, armLerp),
          lerp(this.armL.rotation.z, lArmZ, armLerp)
        );
        this.forearmL.rotation.z = lerp(this.forearmL.rotation.z, lForeZ, armLerp);
        this.socketLeftHand.rotation.set(
          lerp(this.socketLeftHand.rotation.x, lSockX, armLerp),
          lerp(this.socketLeftHand.rotation.y, lSockY, armLerp),
          lerp(this.socketLeftHand.rotation.z, lSockZ, armLerp)
        );

        this.updateBowAnimation(bowDraw);
        this.updateCrystalAnimation(safeDt, crystalPulse);
      }

      this.torso.rotation.set(torsoTiltX, torsoTwistY, torsoLeanZ);
      this.headGroup.rotation.set(
        -torsoTiltX * 0.4,
        -torsoTwistY * 0.55,
        -torsoLeanZ * 0.55 + Math.sin(this.animTime * 1.8) * 0.02
      );

      // Gentle female braid sway
      if (this.braidGroup) {
        this.braidGroup.rotation.z = -clamp(localFwdVel * 0.07, 0, 0.42) - (p.dashTimer > 0 ? 0.35 : 0);
        this.braidGroup.rotation.x = clamp(localSideVel * 0.05, -0.25, 0.25) + Math.sin(this.animTime * 3.1) * 0.05;
      }
    }

    // ─── 3-SEGMENT SPRING-PHYSICS BILLOWING GOTHIC CLOAK ───────────────────
    for (let i = 0; i < this.cloakSegments.length; i++) {
      const seg = this.cloakSegments[i]!;
      const sp = this.cloakSprings[i]!;
      const gust = Math.sin(this.animTime * (3.2 + i * 0.75) - i * 0.9) * (0.045 + i * 0.025);
      const speedFlare = clamp(localFwdVel * 0.075, -0.02, 0.48) * (0.65 + i * 0.35);
      const dashFlare = p.dashTimer > 0 ? 0.34 * (0.7 + i * 0.28) : 0;
      const targetZ = clamp(-0.10 - i * 0.05 - speedFlare - dashFlare + gust, -0.95, -0.05);
      const targetX = clamp(localSideVel * 0.065 * (0.6 + i * 0.35) + Math.cos(this.animTime * 2.5 + i) * 0.025, -0.45, 0.45);

      const stiffness = 62 - i * 12;
      const damping = 9.5 - i * 1.2;
      sp.velZ += ((targetZ - sp.angleZ) * stiffness - sp.velZ * damping) * safeDt;
      sp.velX += ((targetX - sp.angleX) * stiffness - sp.velX * damping) * safeDt;
      sp.angleZ = clamp(sp.angleZ + sp.velZ * safeDt, -1.05, -0.04);
      sp.angleX = clamp(sp.angleX + sp.velX * safeDt, -0.55, 0.55);

      seg.rotation.set(sp.angleX, 0, sp.angleZ);
    }

    // ─── WORLD-SPACE AFTERIMAGE GHOSTS ────────────────────────────────────
    this.updateGhosts(rt);
  }

  reset(): void {
    this.yawInitialized = false;
    this.currentYaw = 0;
    this.ghostYaws = new WeakMap<object, number>();
    this.animTime = 0;
    this.prevFlashIntensity = 0;
    for (let i = 0; i < this.cloakSprings.length; i++) {
      const sp = this.cloakSprings[i]!;
      sp.angleZ = -0.10 - i * 0.03;
      sp.velZ = 0;
      sp.angleX = 0;
      sp.velX = 0;
    }
    for (const m of this.tintableMaterials) {
      m.emissive.copy(this.scratchBlack);
      m.emissiveIntensity = 0;
    }
    for (const g of this.ghosts) {
      g.group.visible = false;
    }
    this.parryAura.visible = false;
    this.updateBowAnimation(0);
  }

  dispose(): void {
    this.aiHeroDisposed = true;
    if (this.aiHeroMixer && this.aiHeroRoot) {
      this.aiHeroMixer.stopAllAction();
      this.aiHeroMixer.uncacheRoot(this.aiHeroRoot);
      this.aiHeroMixer = null;
    }
    if (this.aiHeroMat) {
      this.aiHeroMat.dispose();
      this.aiHeroMat = null;
    }
    this.clearDynamicBody();
    if (this.weaponHandle) {
      this.weaponHandle.dispose();
      this.weaponHandle = null;
    }
    if (this.shieldHandle) {
      this.shieldHandle.dispose();
      this.shieldHandle = null;
    }

    this.contactRing.geometry.dispose();
    this.contactMat.dispose();
    this.aimPip.geometry.dispose();
    this.aimPipMat.dispose();

    disposeObject3D(this.parryAura);
    for (const g of this.ghosts) {
      g.bodyMat.dispose();
      g.cloakMat.dispose();
    }
    for (const geo of this.sharedGhostGeos) {
      geo.dispose();
    }
    this.sharedGhostGeos.length = 0;

    for (const m of this.tintableMaterials) {
      m.dispose();
    }
    this.matEyeDark.dispose();
    this.matEyeGlint.dispose();
    this.matWood.dispose();
    this.matFletch.dispose();

    this.group.clear();
  }
}
