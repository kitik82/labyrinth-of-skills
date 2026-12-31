import * as THREE from 'three';
import { ITEMS } from '../content/items.ts';
import type { WeaponAnimStyle } from '../core/realtime/types.ts';
import { applyCharacterStylized } from './stylizedShader.ts';
import type { PBRTextureBank, PBRTextureKey } from './textures.ts';
import { disposeObject3D } from './types.ts';

export interface Weapon3DHandle {
  group: THREE.Group;
  crystal?: THREE.Object3D;
  stringMesh?: THREE.Line;
  arrowMesh?: THREE.Group;
  tipLocal: THREE.Vector3;
  style: WeaponAnimStyle;
  dispose: () => void;
}

export interface Shield3DHandle {
  group: THREE.Group;
  dispose: () => void;
}

const CANONICAL_VISUAL_IDS = new Set<string>([
  'weapon_sword',
  'weapon_lakiratas_sword',
  'weapon_heavy_greatsword',
  'weapon_orc_cleaver',
  'weapon_dagger',
  'weapon_spear',
  'weapon_orc_war_spear',
  'weapon_lord_glaive',
  'weapon_bow',
  'weapon_staff',
  'weapon_wand_spirits',
  'weapon_shield',
  'weapon_shield_wood',
  'weapon_shield_tower',
  'weapon_phalanx_shield',
]);

const WEAPON_RIM_COLOR = 0xd8e8ff;
const WEAPON_RIM_STRENGTH = 0.34;

/** Maps an item ID (or visual key) to one of the 15 procedural 3D weapon/shield models. */
export function resolveWeaponVisualId(itemId: string | null | undefined): string | null {
  if (!itemId) return null;
  if (CANONICAL_VISUAL_IDS.has(itemId)) {
    return itemId === 'weapon_shield' ? 'weapon_shield_wood' : itemId;
  }

  switch (itemId) {
    case 'rusty_sword':
      return 'weapon_sword';
    case 'lakiratas_sword':
    case 'lakiratas_relic_sword':
      return 'weapon_lakiratas_sword';
    case 'heavy_greatsword':
      return 'weapon_heavy_greatsword';
    case 'orc_cleaver':
    case 'rusty_mine_pick':
      return 'weapon_orc_cleaver';
    case 'old_dagger':
    case 'goblin_dagger':
    case 'assassin_dirk':
    case 'rat_bone_dagger':
      return 'weapon_dagger';
    case 'iron_spear':
    case 'goblin_spear':
    case 'clawed_spear':
      return 'weapon_spear';
    case 'orc_war_spear':
      return 'weapon_orc_war_spear';
    case 'goblin_lord_glaive':
      return 'weapon_lord_glaive';
    case 'crude_bow':
      return 'weapon_bow';
    case 'staff_of_flame':
      return 'weapon_staff';
    case 'wand_of_random_spirits':
      return 'weapon_wand_spirits';
    case 'wooden_shield':
    case 'goblin_buckler':
      return 'weapon_shield_wood';
    case 'heavy_tower_shield':
    case 'mine_shield':
      return 'weapon_shield_tower';
    case 'phalanx_war_shield':
      return 'weapon_phalanx_shield';
    default:
      break;
  }

  const def = ITEMS[itemId];
  if (!def) return null;

  if (def.spriteKey && CANONICAL_VISUAL_IDS.has(def.spriteKey)) {
    return def.spriteKey === 'weapon_shield' ? 'weapon_shield_wood' : def.spriteKey;
  }
  if (def.weaponKind === 'bow' || def.category === 'bow') return 'weapon_bow';
  if (def.weaponKind === 'staff' || def.category === 'staff') {
    return def.tags.includes('relic') ? 'weapon_wand_spirits' : 'weapon_staff';
  }
  if (def.weaponKind === 'dagger') return 'weapon_dagger';
  if (def.weaponKind === 'spear') return 'weapon_spear';
  if (def.weaponKind === 'shield' || def.category === 'shield') {
    if (def.tags.includes('heavy')) return 'weapon_shield_tower';
    return 'weapon_shield_wood';
  }
  if (def.weaponKind === 'sword' || def.category === 'weapon') return 'weapon_sword';
  return null;
}

/** Creates a stylized PBR weapon/shield material with crisp cool moonlight rim highlights. */
function makeTexMat(
  textures: PBRTextureBank,
  key: PBRTextureKey,
  opts: THREE.MeshStandardMaterialParameters,
  repeatX = 1,
  repeatY = 1
): THREE.MeshStandardMaterial {
  const set = textures.get(key, repeatX, repeatY);
  const mat = new THREE.MeshStandardMaterial({
    map: set.map,
    normalMap: set.normalMap,
    roughnessMap: set.roughnessMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    ...opts,
  });
  return applyCharacterStylized(mat, WEAPON_RIM_COLOR, WEAPON_RIM_STRENGTH);
}

function markShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

/**
 * Builds a chamfered 8-vertex diamond-fuller tapered blade extending along +X from x=0 to x=length.
 * Wide profile lies along Y (±width/2), edge bevels & recessed blood-groove along Z (±thickness/2).
 */
function buildTaperedBladeGeometry(
  length: number,
  baseHalfW: number,
  midHalfW: number,
  midT: number,
  tipLen: number,
  thickness: number,
  curveY = 0,
  fullerDepth = 0.28
): THREE.BufferGeometry {
  const stations: Array<{ x: number; hw: number; hz: number; fz: number; fw: number; yOff: number }> = [
    { x: 0, hw: baseHalfW, hz: thickness * 0.58, fz: thickness * (0.58 - fullerDepth * 0.4), fw: baseHalfW * 0.34, yOff: 0 },
    { x: length * (midT * 0.45), hw: baseHalfW * 0.55 + midHalfW * 0.45, hz: thickness * 0.52, fz: thickness * (0.52 - fullerDepth * 0.45), fw: midHalfW * 0.30, yOff: curveY * 0.18 },
    { x: length * midT, hw: midHalfW, hz: thickness * 0.48, fz: thickness * (0.48 - fullerDepth * 0.42), fw: midHalfW * 0.26, yOff: curveY * 0.50 },
    { x: length - tipLen, hw: midHalfW * 0.84, hz: thickness * 0.36, fz: thickness * 0.34, fw: midHalfW * 0.16, yOff: curveY * 0.84 },
    { x: length, hw: 0.002, hz: 0.002, fz: 0.001, fw: 0.001, yOff: curveY },
  ];

  // Cross-section ring of 8 vertices per station (gives sharp edges + sunlit bevel shoulders + recessed fuller groove!)
  const ring = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i]!;
    const u = s.x / Math.max(0.01, length);
    positions.push(
      s.x, s.yOff + s.hw, 0,       // 0 top cutting edge
      s.x, s.yOff + s.fw, s.hz,    // 1 front upper ridge
      s.x, s.yOff, s.fz,           // 2 front recessed fuller
      s.x, s.yOff - s.fw, s.hz,    // 3 front lower ridge
      s.x, s.yOff - s.hw, 0,       // 4 bottom cutting edge
      s.x, s.yOff - s.fw, -s.hz,   // 5 back lower ridge
      s.x, s.yOff, -s.fz,          // 6 back recessed fuller
      s.x, s.yOff + s.fw, -s.hz    // 7 back upper ridge
    );
    uvs.push(
      u, 1.0,
      u, 0.72,
      u, 0.5,
      u, 0.28,
      u, 0.0,
      u, 0.28,
      u, 0.5,
      u, 0.72
    );
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const a = i * ring;
    const b = (i + 1) * ring;
    for (let k = 0; k < ring; k++) {
      const k2 = (k + 1) % ring;
      indices.push(a + k, b + k, b + k2);
      indices.push(a + k, b + k2, a + k2);
    }
  }
  // Base cap fan
  for (let k = 1; k < ring - 1; k++) {
    indices.push(0, k + 1, k);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a variable-radius curved organic tube (tapered roots, bow limbs, gnarled wood crowns). */
function buildTaperedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  radialSegments: number,
  radiusFn: (t: number) => number
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, pt);
    n.copy(frames.normals[i]!);
    b.copy(frames.binormals[i]!);
    const r = radiusFn(t);

    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = Math.cos(v);
      positions.push(
        pt.x + r * (cos * n.x + sin * b.x),
        pt.y + r * (cos * n.y + sin * b.y),
        pt.z + r * (cos * n.z + sin * b.z)
      );
      uvs.push(t, j / radialSegments);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const c = (i + 1) * stride + j;
      const d = (i + 1) * stride + (j + 1);
      const e = i * stride + (j + 1);
      indices.push(a, c, e, c, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds an extruded flat silhouette oriented with thickness centered on Z=0. */
function extrudeCentered(shape: THREE.Shape, depth: number, bevelThickness = 0.006, bevelSize = 0.005): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Gently bends an XY-extruded heater shield geometry backward in X as |Z| increases so it reads as a curved shield. */
function bendShieldAlongZ(geo: THREE.BufferGeometry, curvature: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setX(i, x - z * z * curvature);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

function addGripAndPommel(
  group: THREE.Group,
  textures: PBRTextureBank,
  opts: {
    gripLen: number;
    gripStart: number;
    gripRadius: number;
    pommelRadius: number;
    pommelColor?: string;
    leatherColor?: string;
    pommelStyle?: 'sphere' | 'octa' | 'disk' | 'spike';
    metalKey?: PBRTextureKey;
  }
): void {
  const leatherMat = makeTexMat(
    textures,
    'leather',
    { color: opts.leatherColor ?? '#5b3a29', roughness: 0.9, metalness: 0.06 },
    1,
    2
  );
  const metalMat = makeTexMat(textures, opts.metalKey ?? 'iron', {
    color: opts.pommelColor ?? '#9ca3af',
    roughness: 0.42,
    metalness: 0.85,
  });

  // Slightly ergonomic waisted grip using lathe profile
  const gripPts = [
    new THREE.Vector2(opts.gripRadius * 0.90, 0),
    new THREE.Vector2(opts.gripRadius * 1.05, opts.gripLen * 0.25),
    new THREE.Vector2(opts.gripRadius * 0.94, opts.gripLen * 0.52),
    new THREE.Vector2(opts.gripRadius * 1.06, opts.gripLen * 0.82),
    new THREE.Vector2(opts.gripRadius * 0.96, opts.gripLen),
  ];
  const gripGeo = new THREE.LatheGeometry(gripPts, 14);
  gripGeo.rotateZ(-Math.PI * 0.5);
  const grip = new THREE.Mesh(gripGeo, leatherMat);
  grip.position.x = opts.gripStart;
  group.add(grip);

  // Subtle leather/metal wrap rings
  const ringCount = Math.max(2, Math.floor(opts.gripLen / 0.052));
  const ringGeo = new THREE.TorusGeometry(opts.gripRadius * 1.04, opts.gripRadius * 0.14, 8, 14);
  ringGeo.rotateY(Math.PI * 0.5);
  for (let i = 0; i < ringCount; i++) {
    const t = (i + 0.5) / ringCount;
    const r = new THREE.Mesh(ringGeo, i === 0 || i === ringCount - 1 ? metalMat : leatherMat);
    r.position.x = opts.gripStart + t * opts.gripLen;
    r.scale.setScalar(i === 0 || i === ringCount - 1 ? 1.10 : 0.96);
    group.add(r);
  }

  let pommelGeo: THREE.BufferGeometry;
  if (opts.pommelStyle === 'octa') {
    pommelGeo = new THREE.OctahedronGeometry(opts.pommelRadius, 0);
  } else if (opts.pommelStyle === 'disk') {
    pommelGeo = new THREE.CylinderGeometry(opts.pommelRadius * 1.16, opts.pommelRadius * 1.16, opts.pommelRadius * 0.72, 16);
    pommelGeo.rotateX(Math.PI * 0.5);
  } else if (opts.pommelStyle === 'spike') {
    pommelGeo = new THREE.ConeGeometry(opts.pommelRadius * 0.96, opts.pommelRadius * 2.5, 10);
    pommelGeo.rotateZ(Math.PI * 0.5);
  } else {
    pommelGeo = new THREE.DodecahedronGeometry(opts.pommelRadius, 1);
  }
  const pommel = new THREE.Mesh(pommelGeo, metalMat);
  pommel.position.x = opts.gripStart - opts.pommelRadius * 0.62;
  group.add(pommel);
}

function buildSword(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const steelMat = makeTexMat(textures, 'iron', { color: '#cdd2da', roughness: 0.44, metalness: 0.86 });
  const rustBladeMat = makeTexMat(textures, 'iron', { color: '#bfb0a3', roughness: 0.56, metalness: 0.76 });
  const fullerMat = makeTexMat(textures, 'iron', { color: '#4d4745', roughness: 0.68, metalness: 0.72 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#dcb262', roughness: 0.36, metalness: 0.88 });

  addGripAndPommel(group, textures, {
    gripLen: 0.22,
    gripStart: -0.14,
    gripRadius: 0.024,
    pommelRadius: 0.036,
    pommelColor: '#cfa65a',
    metalKey: 'brass',
    pommelStyle: 'disk',
  });

  // Sculpted arched gothic brass crossguard (zero boxy bars!)
  const guardShape = new THREE.Shape();
  guardShape.moveTo(-0.020, 0.0);
  guardShape.quadraticCurveTo(-0.014, 0.08, 0.024, 0.142);
  guardShape.lineTo(0.044, 0.132);
  guardShape.quadraticCurveTo(0.022, 0.068, 0.036, 0.0);
  guardShape.quadraticCurveTo(0.022, -0.068, 0.044, -0.132);
  guardShape.lineTo(0.024, -0.142);
  guardShape.quadraticCurveTo(-0.014, -0.08, -0.020, 0.0);
  const guard = new THREE.Mesh(extrudeCentered(guardShape, 0.032, 0.007, 0.006), brassMat);
  guard.position.x = 0.085;
  group.add(guard);

  const finialGeo = new THREE.OctahedronGeometry(0.025, 1);
  const topFin = new THREE.Mesh(finialGeo, brassMat);
  topFin.position.set(0.118, 0.138, 0);
  const botFin = new THREE.Mesh(finialGeo, brassMat);
  botFin.position.set(0.118, -0.138, 0);
  group.add(topFin, botFin);

  // Beveled ricasso rain-guard collar
  const collarShape = new THREE.Shape();
  collarShape.moveTo(0, 0.052);
  collarShape.quadraticCurveTo(0.045, 0.046, 0.056, 0.0);
  collarShape.quadraticCurveTo(0.045, -0.046, 0, -0.052);
  collarShape.closePath();
  const collar = new THREE.Mesh(extrudeCentered(collarShape, 0.030, 0.005, 0.004), steelMat);
  collar.position.x = 0.104;
  group.add(collar);

  // Diamond-fuller beveled blade
  const blade = new THREE.Mesh(
    buildTaperedBladeGeometry(0.84, 0.046, 0.040, 0.56, 0.19, 0.030, 0, 0.42),
    rustBladeMat
  );
  blade.position.x = 0.105;
  group.add(blade);

  // Recessed dark blood-groove inlay along blade center
  const fullerGeo = new THREE.CylinderGeometry(0.006, 0.004, 0.48, 8);
  fullerGeo.rotateZ(Math.PI * 0.5);
  fullerGeo.scale(1, 1.35, 2.2);
  const fuller = new THREE.Mesh(fullerGeo, fullerMat);
  fuller.position.x = 0.37;
  group.add(fuller);

  return { group, tipLocal: new THREE.Vector3(0.95, 0, 0) };
}

function buildLakiratasSword(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3; crystal: THREE.Object3D } {
  const group = new THREE.Group();
  const darkBladeMat = makeTexMat(textures, 'iron', {
    color: '#34222b',
    roughness: 0.30,
    metalness: 0.90,
  });
  const edgeMat = makeTexMat(textures, 'iron', {
    color: '#ab5a68',
    roughness: 0.34,
    metalness: 0.88,
  });
  const goldMat = makeTexMat(textures, 'brass', {
    color: '#ebb95b',
    roughness: 0.28,
    metalness: 0.92,
  });
  const crimsonGlowMat = new THREE.MeshStandardMaterial({
    color: '#ff3648',
    emissive: new THREE.Color('#ff1c2c'),
    emissiveIntensity: 2.35,
    roughness: 0.18,
    metalness: 0.25,
    toneMapped: false,
  });

  addGripAndPommel(group, textures, {
    gripLen: 0.28,
    gripStart: -0.20,
    gripRadius: 0.028,
    pommelRadius: 0.044,
    leatherColor: '#3a151c',
    pommelColor: '#e2b552',
    metalKey: 'brass',
    pommelStyle: 'octa',
  });

  // Ruby inset in pommel
  const pommelGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.025, 0), crimsonGlowMat);
  pommelGem.position.x = -0.246;
  group.add(pommelGem);

  // Ornate winged golden guard
  const guardShape = new THREE.Shape();
  guardShape.moveTo(0, 0.20);
  guardShape.quadraticCurveTo(0.085, 0.16, 0.13, 0.22);
  guardShape.quadraticCurveTo(0.075, 0.095, 0.056, 0.064);
  guardShape.lineTo(0.056, -0.064);
  guardShape.quadraticCurveTo(0.075, -0.095, 0.13, -0.22);
  guardShape.quadraticCurveTo(0.085, -0.16, 0, -0.20);
  guardShape.quadraticCurveTo(-0.048, -0.10, -0.044, 0.0);
  guardShape.quadraticCurveTo(-0.048, 0.10, 0, 0.20);
  guardShape.closePath();
  const guard = new THREE.Mesh(extrudeCentered(guardShape, 0.040, 0.009, 0.007), goldMat);
  guard.position.x = 0.10;
  group.add(guard);

  const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), crimsonGlowMat);
  coreGem.position.x = 0.122;
  coreGem.scale.set(1.25, 0.85, 0.85);
  group.add(coreGem);

  // Relic chamfered blade body
  const blade = new THREE.Mesh(
    buildTaperedBladeGeometry(1.14, 0.064, 0.056, 0.62, 0.24, 0.036, 0, 0.45),
    darkBladeMat
  );
  blade.position.x = 0.12;
  group.add(blade);

  // Sharpened crimson-tinted outer bevel sheen
  const outerEdge = new THREE.Mesh(
    buildTaperedBladeGeometry(1.12, 0.068, 0.059, 0.62, 0.23, 0.012, 0, 0.1),
    edgeMat
  );
  outerEdge.position.x = 0.12;
  group.add(outerEdge);

  // Glowing crimson core spine & diamond runic inlays
  const coreGroup = new THREE.Group();
  const coreGeo = new THREE.CylinderGeometry(0.007, 0.003, 0.78, 6);
  coreGeo.rotateZ(Math.PI * 0.5);
  coreGeo.scale(1, 1.15, 2.35);
  const coreStrip = new THREE.Mesh(coreGeo, crimsonGlowMat);
  coreStrip.position.x = 0.54;
  coreGroup.add(coreStrip);

  const runeGeo = new THREE.OctahedronGeometry(0.025, 0);
  for (let i = 0; i < 4; i++) {
    const rune = new THREE.Mesh(runeGeo, crimsonGlowMat);
    rune.position.set(0.28 + i * 0.16, 0, 0);
    rune.scale.set(0.85, 1.05 - i * 0.11, 0.75);
    coreGroup.add(rune);
  }
  group.add(coreGroup);

  return { group, tipLocal: new THREE.Vector3(1.26, 0, 0), crystal: coreGroup };
}

function buildHeavyGreatsword(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const darkSteelMat = makeTexMat(textures, 'iron', { color: '#6b7380', roughness: 0.44, metalness: 0.86 });
  const bevelMat = makeTexMat(textures, 'iron', { color: '#b4bcc8', roughness: 0.34, metalness: 0.90 });
  const fullerMat = makeTexMat(textures, 'iron', { color: '#333842', roughness: 0.66, metalness: 0.72 });

  addGripAndPommel(group, textures, {
    gripLen: 0.36,
    gripStart: -0.28,
    gripRadius: 0.030,
    pommelRadius: 0.048,
    leatherColor: '#3b2920',
    pommelColor: '#5c6370',
    pommelStyle: 'spike',
  });

  // Sculpted sweeping iron crossguard (zero boxy bars!)
  const guardShape = new THREE.Shape();
  guardShape.moveTo(-0.026, 0);
  guardShape.quadraticCurveTo(-0.018, 0.11, 0.036, 0.195);
  guardShape.lineTo(0.068, 0.175);
  guardShape.quadraticCurveTo(0.030, 0.092, 0.048, 0);
  guardShape.quadraticCurveTo(0.030, -0.092, 0.068, -0.175);
  guardShape.lineTo(0.036, -0.195);
  guardShape.quadraticCurveTo(-0.018, -0.11, -0.026, 0);
  const guard = new THREE.Mesh(extrudeCentered(guardShape, 0.044, 0.009, 0.007), darkSteelMat);
  guard.position.x = 0.092;
  group.add(guard);

  const quillConeGeo = new THREE.ConeGeometry(0.028, 0.095, 8);
  const qTop = new THREE.Mesh(quillConeGeo, darkSteelMat);
  qTop.position.set(0.145, 0.215, 0);
  qTop.rotation.z = -0.45;
  const qBot = new THREE.Mesh(quillConeGeo, darkSteelMat);
  qBot.position.set(0.145, -0.215, 0);
  qBot.rotation.z = Math.PI + 0.45;
  group.add(qTop, qBot);

  // Broad chamfered two-handed blade with recessed fuller
  const blade = new THREE.Mesh(
    buildTaperedBladeGeometry(1.24, 0.084, 0.074, 0.65, 0.22, 0.042, 0, 0.48),
    bevelMat
  );
  blade.position.x = 0.12;
  group.add(blade);

  const innerFlat = new THREE.Mesh(
    buildTaperedBladeGeometry(1.06, 0.056, 0.048, 0.66, 0.18, 0.044, 0, 0.52),
    darkSteelMat
  );
  innerFlat.position.x = 0.12;
  group.add(innerFlat);

  const fullerGeo = new THREE.CylinderGeometry(0.011, 0.006, 0.78, 8);
  fullerGeo.rotateZ(Math.PI * 0.5);
  fullerGeo.scale(1, 1.3, 2.2);
  const fuller = new THREE.Mesh(fullerGeo, fullerMat);
  fuller.position.x = 0.56;
  group.add(fuller);

  // Twin curved parrying spikes (flukes)
  const flukeGeo = new THREE.ConeGeometry(0.023, 0.10, 7);
  const fTop = new THREE.Mesh(flukeGeo, darkSteelMat);
  fTop.position.set(0.32, 0.102, 0);
  fTop.rotation.z = -0.58;
  const fBot = new THREE.Mesh(flukeGeo, darkSteelMat);
  fBot.position.set(0.32, -0.102, 0);
  fBot.rotation.z = Math.PI + 0.58;
  group.add(fTop, fBot);

  return { group, tipLocal: new THREE.Vector3(1.36, 0, 0) };
}

function buildOrcCleaver(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const crudeIronMat = makeTexMat(textures, 'iron', { color: '#504e55', roughness: 0.60, metalness: 0.80 });
  const edgeMat = makeTexMat(textures, 'iron', { color: '#b4aca3', roughness: 0.40, metalness: 0.86 });
  const boneMat = makeTexMat(textures, 'hay', { color: '#d0bea0', roughness: 0.80, metalness: 0.04 });

  addGripAndPommel(group, textures, {
    gripLen: 0.25,
    gripStart: -0.17,
    gripRadius: 0.029,
    pommelRadius: 0.040,
    leatherColor: '#4e2f20',
    pommelColor: '#5c585f',
    pommelStyle: 'octa',
  });

  // Bone cross-binding collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.036, 0.064, 12), boneMat);
  collar.rotation.z = Math.PI * 0.5;
  collar.position.x = 0.09;
  group.add(collar);

  // Brutal notched cleaver silhouette
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.04);
  shape.lineTo(0.24, -0.055);
  shape.lineTo(0.28, -0.025);
  shape.lineTo(0.32, -0.068);
  shape.lineTo(0.56, -0.098);
  shape.lineTo(0.60, -0.058);
  shape.lineTo(0.64, -0.105);
  shape.lineTo(0.80, -0.088);
  shape.lineTo(0.85, 0.025);
  shape.lineTo(0.76, 0.095);
  shape.lineTo(0.45, 0.072);
  shape.lineTo(0.18, 0.055);
  shape.lineTo(0, 0.044);
  shape.closePath();

  const blade = new THREE.Mesh(extrudeCentered(shape, 0.028, 0.007, 0.006), crudeIronMat);
  blade.position.x = 0.11;
  group.add(blade);

  // Contoured curved cutting edge gleam hugging the lower belly (zero box!)
  const edgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.35, -0.065, 0),
    new THREE.Vector3(0.58, -0.096, 0),
    new THREE.Vector3(0.78, -0.104, 0),
    new THREE.Vector3(0.92, -0.086, 0),
    new THREE.Vector3(0.96, 0.020, 0),
  ]);
  const edgeMesh = new THREE.Mesh(
    buildTaperedTubeGeometry(edgeCurve, 16, 6, (t) => (t < 0.85 ? 0.014 : 0.006)),
    edgeMat
  );
  edgeMesh.scale.set(1, 1.1, 0.6);
  group.add(edgeMesh);

  // Bone rivets near spine
  const rivetGeo = new THREE.SphereGeometry(0.014, 8, 8);
  for (let i = 0; i < 3; i++) {
    const rv = new THREE.Mesh(rivetGeo, boneMat);
    rv.position.set(0.18 + i * 0.11, 0.035, 0.020);
    const rv2 = rv.clone();
    rv2.position.z = -0.020;
    group.add(rv, rv2);
  }

  return { group, tipLocal: new THREE.Vector3(0.96, 0, 0) };
}

function buildDagger(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const darkSteelMat = makeTexMat(textures, 'iron', { color: '#828b9c', roughness: 0.34, metalness: 0.88 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#c4984f', roughness: 0.38, metalness: 0.88 });

  addGripAndPommel(group, textures, {
    gripLen: 0.15,
    gripStart: -0.10,
    gripRadius: 0.019,
    pommelRadius: 0.026,
    leatherColor: '#2d2424',
    pommelColor: '#b88f4c',
    metalKey: 'brass',
    pommelStyle: 'octa',
  });

  // Swept S-curve sculpted brass guard (zero boxy bar!)
  const guardShape = new THREE.Shape();
  guardShape.moveTo(-0.014, 0);
  guardShape.quadraticCurveTo(-0.012, 0.055, 0.024, 0.088);
  guardShape.lineTo(0.036, 0.078);
  guardShape.quadraticCurveTo(0.014, 0.042, 0.024, 0);
  guardShape.quadraticCurveTo(0.014, -0.042, 0.036, -0.078);
  guardShape.lineTo(0.024, -0.088);
  guardShape.quadraticCurveTo(-0.012, -0.055, -0.014, 0);
  const guard = new THREE.Mesh(extrudeCentered(guardShape, 0.024, 0.005, 0.004), brassMat);
  guard.position.x = 0.058;
  group.add(guard);

  const blade = new THREE.Mesh(
    buildTaperedBladeGeometry(0.49, 0.034, 0.025, 0.48, 0.19, 0.022, 0.044, 0.38),
    darkSteelMat
  );
  blade.position.x = 0.072;
  group.add(blade);

  return { group, tipLocal: new THREE.Vector3(0.56, 0.04, 0) };
}

function buildSpear(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const woodMat = makeTexMat(textures, 'wood', { color: '#8a6542', roughness: 0.82, metalness: 0.06 }, 3, 1);
  const ironMat = makeTexMat(textures, 'iron', { color: '#b6becb', roughness: 0.36, metalness: 0.88 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#d4ab62', roughness: 0.40, metalness: 0.86 });

  const shaftGeo = new THREE.CylinderGeometry(0.021, 0.019, 1.62, 14);
  shaftGeo.rotateZ(Math.PI * 0.5);
  const shaft = new THREE.Mesh(shaftGeo, woodMat);
  shaft.position.x = 0.16;
  group.add(shaft);

  const butt = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.10, 10), ironMat);
  butt.rotation.z = Math.PI * 0.5;
  butt.position.x = -0.68;
  group.add(butt);

  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.024, 0.12, 14), brassMat);
  socket.rotation.z = Math.PI * 0.5;
  socket.position.x = 0.98;
  group.add(socket);

  const head = new THREE.Mesh(
    buildTaperedBladeGeometry(0.42, 0.034, 0.062, 0.35, 0.24, 0.028, 0, 0.30),
    ironMat
  );
  head.position.x = 1.02;
  group.add(head);

  return { group, tipLocal: new THREE.Vector3(1.44, 0, 0) };
}

function buildOrcWarSpear(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const woodMat = makeTexMat(textures, 'wood_dark', { color: '#4c382c', roughness: 0.86, metalness: 0.08 }, 3, 1);
  const ironMat = makeTexMat(textures, 'iron', { color: '#737882', roughness: 0.46, metalness: 0.86 });
  const clothMat = makeTexMat(textures, 'cloth_red', { color: '#9c2a30', roughness: 0.92, metalness: 0.02 });

  const shaftGeo = new THREE.CylinderGeometry(0.024, 0.022, 1.72, 14);
  shaftGeo.rotateZ(Math.PI * 0.5);
  const shaft = new THREE.Mesh(shaftGeo, woodMat);
  shaft.position.x = 0.18;
  group.add(shaft);

  const bandGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.045, 14);
  bandGeo.rotateZ(Math.PI * 0.5);
  for (const bx of [-0.52, -0.15, 0.42, 0.78, 1.02]) {
    const b = new THREE.Mesh(bandGeo, ironMat);
    b.position.x = bx;
    group.add(b);
  }

  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.028, 0.13, 14), clothMat);
  wrap.rotation.z = Math.PI * 0.5;
  wrap.position.x = 0.92;
  group.add(wrap);

  const shape = new THREE.Shape();
  shape.moveTo(0, 0.030);
  shape.lineTo(-0.07, 0.098);
  shape.lineTo(0.11, 0.074);
  shape.lineTo(0.24, 0.054);
  shape.lineTo(0.46, 0.0);
  shape.lineTo(0.24, -0.054);
  shape.lineTo(0.11, -0.074);
  shape.lineTo(-0.07, -0.098);
  shape.lineTo(0, -0.030);
  shape.closePath();

  const head = new THREE.Mesh(extrudeCentered(shape, 0.024, 0.007, 0.006), ironMat);
  head.position.x = 1.06;
  group.add(head);

  return { group, tipLocal: new THREE.Vector3(1.52, 0, 0) };
}

function buildLordGlaive(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const group = new THREE.Group();
  const shaftMat = makeTexMat(textures, 'wood_dark', { color: '#3b2420', roughness: 0.80, metalness: 0.08 }, 3, 1);
  const steelMat = makeTexMat(textures, 'iron', { color: '#d4dbe5', roughness: 0.28, metalness: 0.92 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#e6b85a', roughness: 0.30, metalness: 0.90 });
  const tasselMat = makeTexMat(textures, 'cloth_red', { color: '#b42230', roughness: 0.92, metalness: 0.02 });

  const shaftGeo = new THREE.CylinderGeometry(0.024, 0.021, 1.72, 14);
  shaftGeo.rotateZ(Math.PI * 0.5);
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.position.x = 0.14;
  group.add(shaft);

  const butt = new THREE.Mesh(new THREE.ConeGeometry(0.029, 0.14, 10), brassMat);
  butt.rotation.z = Math.PI * 0.5;
  butt.position.x = -0.75;
  group.add(butt);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.028, 0.15, 14), brassMat);
  collar.rotation.z = Math.PI * 0.5;
  collar.position.x = 0.98;
  group.add(collar);

  const shape = new THREE.Shape();
  shape.moveTo(0, -0.028);
  shape.lineTo(0.24, -0.038);
  shape.quadraticCurveTo(0.45, -0.015, 0.62, 0.068);
  shape.quadraticCurveTo(0.44, 0.098, 0.22, 0.074);
  shape.lineTo(0.05, 0.050);
  shape.lineTo(-0.024, 0.094);
  shape.lineTo(-0.01, 0.028);
  shape.closePath();

  const blade = new THREE.Mesh(extrudeCentered(shape, 0.019, 0.006, 0.005), steelMat);
  blade.position.x = 1.02;
  group.add(blade);

  const tasselRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.007, 8, 14), brassMat);
  tasselRing.position.set(0.95, -0.048, 0);
  group.add(tasselRing);

  const tasselTop = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.13, 12), tasselMat);
  tasselTop.position.set(0.95, -0.11, 0);
  group.add(tasselTop);

  const tasselTail = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.044, 0.11, 12), tasselMat);
  tasselTail.position.set(0.95, -0.18, 0);
  group.add(tasselTail);

  return { group, tipLocal: new THREE.Vector3(1.64, 0.06, 0) };
}

function buildBow(textures: PBRTextureBank): {
  group: THREE.Group;
  tipLocal: THREE.Vector3;
  stringMesh: THREE.Line;
  arrowMesh: THREE.Group;
} {
  const group = new THREE.Group();
  const woodMat = makeTexMat(textures, 'wood', { color: '#825732', roughness: 0.78, metalness: 0.06 }, 2, 1);
  const hornMat = makeTexMat(textures, 'wood_dark', { color: '#2b2420', roughness: 0.42, metalness: 0.14 });
  const leatherMat = makeTexMat(textures, 'leather', { color: '#4c3222', roughness: 0.90, metalness: 0.05 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#d8ab5b', roughness: 0.36, metalness: 0.88 });
  const ironMat = makeTexMat(textures, 'iron', { color: '#bdc5d1', roughness: 0.36, metalness: 0.88 });
  const fletchMat = makeTexMat(textures, 'cloth_red', { color: '#c04038', roughness: 0.92, metalness: 0.02 });

  // Organically tapered recurve bow limbs (thicker at riser, graceful tapered tips!)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.20, 0.46, 0),
    new THREE.Vector3(-0.15, 0.38, 0),
    new THREE.Vector3(-0.04, 0.22, 0),
    new THREE.Vector3(0.02, 0.0, 0),
    new THREE.Vector3(-0.04, -0.22, 0),
    new THREE.Vector3(-0.15, -0.38, 0),
    new THREE.Vector3(-0.20, -0.46, 0),
  ]);
  const limbGeo = buildTaperedTubeGeometry(curve, 32, 10, (t) => {
    const center = 1 - Math.abs(t - 0.5) * 2; // 1 at riser, 0 at tips
    return 0.011 + Math.pow(center, 0.7) * 0.015;
  });
  group.add(new THREE.Mesh(limbGeo, woodMat));

  // Ergonomic leather grip riser with brass end rings
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.14, 14), leatherMat);
  grip.position.set(0.02, 0, 0);
  group.add(grip);

  const ringGeo = new THREE.TorusGeometry(0.028, 0.006, 8, 14);
  ringGeo.rotateX(Math.PI * 0.5);
  for (const ry of [-0.07, 0.07]) {
    const r = new THREE.Mesh(ringGeo, brassMat);
    r.position.set(0.02, ry, 0);
    group.add(r);
  }

  // Curved dark horn tip nocks
  const nockGeo = new THREE.ConeGeometry(0.021, 0.065, 10);
  const topNock = new THREE.Mesh(nockGeo, hornMat);
  topNock.position.set(-0.21, 0.47, 0);
  topNock.rotation.z = 0.65;
  const botNock = new THREE.Mesh(nockGeo, hornMat);
  botNock.position.set(-0.21, -0.47, 0);
  botNock.rotation.z = Math.PI - 0.65;
  group.add(topNock, botNock);

  // Animated bowstring (3 vertices: top tip, nock midpoint, bottom tip)
  const stringPositions = new Float32Array([
    -0.20, 0.46, 0,
    -0.20, 0.0, 0,
    -0.20, -0.46, 0,
  ]);
  const stringGeo = new THREE.BufferGeometry();
  stringGeo.setAttribute('position', new THREE.BufferAttribute(stringPositions, 3));
  const stringMat = new THREE.LineBasicMaterial({ color: '#e6dcc5' });
  const stringMesh = new THREE.Line(stringGeo, stringMat);
  stringMesh.frustumCulled = false;
  group.add(stringMesh);

  // Animated nocked arrow along +X with clipped feather fletching (zero boxes!)
  const arrowMesh = new THREE.Group();
  const arrowShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 8), woodMat);
  arrowShaft.rotation.z = Math.PI * 0.5;
  arrowShaft.position.x = 0.11;
  arrowMesh.add(arrowShaft);

  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.078, 4), ironMat);
  arrowHead.rotation.z = -Math.PI * 0.5;
  arrowHead.position.x = 0.45;
  arrowMesh.add(arrowHead);

  const fShape = new THREE.Shape();
  fShape.moveTo(-0.045, 0);
  fShape.lineTo(-0.01, 0.025);
  fShape.lineTo(0.042, 0.018);
  fShape.lineTo(0.045, 0);
  fShape.closePath();
  const featherGeo = extrudeCentered(fShape, 0.003, 0, 0);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(featherGeo, fletchMat);
    f.position.set(-0.15, 0, 0);
    f.rotation.x = (i * Math.PI * 2) / 3;
    arrowMesh.add(f);
  }
  arrowMesh.position.x = -0.02;
  group.add(arrowMesh);

  return { group, tipLocal: new THREE.Vector3(0.45, 0, 0), stringMesh, arrowMesh };
}

function buildFlameStaff(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3; crystal: THREE.Object3D } {
  const group = new THREE.Group();
  const woodMat = makeTexMat(textures, 'wood_dark', { color: '#4d3328', roughness: 0.86, metalness: 0.04 }, 3, 1);
  const ironMat = makeTexMat(textures, 'iron', { color: '#3f3d47', roughness: 0.50, metalness: 0.84 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#d09950', roughness: 0.38, metalness: 0.88 });

  // Organic tapered gnarled twisted wood staff (-0.46..+0.90)
  const shaftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, -0.01, 0.0),
    new THREE.Vector3(-0.12, 0.018, 0.018),
    new THREE.Vector3(0.24, -0.018, -0.012),
    new THREE.Vector3(0.60, 0.020, 0.014),
    new THREE.Vector3(0.90, 0.0, 0.0),
  ]);
  const shaft = new THREE.Mesh(
    buildTaperedTubeGeometry(shaftCurve, 28, 10, (t) => 0.019 + Math.sin(t * Math.PI) * 0.005 + Math.pow(t, 3) * 0.012),
    woodMat
  );
  group.add(shaft);

  // Bronze bindings
  const ringGeo = new THREE.TorusGeometry(0.028, 0.008, 8, 14);
  ringGeo.rotateY(Math.PI * 0.5);
  for (const rx of [-0.36, 0.14, 0.68, 0.88]) {
    const ring = new THREE.Mesh(ringGeo, brassMat);
    ring.position.x = rx;
    group.add(ring);
  }

  // Gnarled twisted wood/root crown + wrought-iron ribs wrapping the floating HDR crystal at x = 1.06
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const twist = angle + 0.52;
    const rootCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.84, Math.cos(angle) * 0.024, Math.sin(angle) * 0.024),
      new THREE.Vector3(0.96, Math.cos(angle + 0.25) * 0.115, Math.sin(angle + 0.25) * 0.115),
      new THREE.Vector3(1.11, Math.cos(twist) * 0.112, Math.sin(twist) * 0.112),
      new THREE.Vector3(1.23, Math.cos(twist + 0.2) * 0.036, Math.sin(twist + 0.2) * 0.036),
    ]);
    const mat = i % 2 === 0 ? woodMat : ironMat;
    const root = new THREE.Mesh(
      buildTaperedTubeGeometry(rootCurve, 16, 7, (t) => 0.016 * (1 - t * 0.6)),
      mat
    );
    group.add(root);
  }

  // Delicate brass containment band inside crown
  const cradleRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.008, 8, 20), brassMat);
  cradleRing.rotation.y = Math.PI * 0.5;
  cradleRing.position.x = 1.05;
  group.add(cradleRing);

  // Floating HDR crimson-orange flame crystal + inner core + orbiting embers (never stylized-dimmed!)
  const crystalGroup = new THREE.Group();
  crystalGroup.position.set(1.06, 0, 0);

  const flameMat = new THREE.MeshStandardMaterial({
    color: '#ff9038',
    emissive: new THREE.Color('#ff4e14'),
    emissiveIntensity: 2.5,
    roughness: 0.15,
    metalness: 0.1,
    toneMapped: false,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: '#fff6c4',
    emissive: new THREE.Color('#ffd668'),
    emissiveIntensity: 2.8,
    roughness: 0.1,
    metalness: 0.0,
    toneMapped: false,
  });

  const outerCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), flameMat);
  outerCrystal.scale.set(1.35, 0.85, 0.85);
  const innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), coreMat);
  crystalGroup.add(outerCrystal, innerCore);

  const emberGeo = new THREE.OctahedronGeometry(0.015, 0);
  const embers: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const e = new THREE.Mesh(emberGeo, i % 2 === 0 ? coreMat : flameMat);
    const a = (i * Math.PI) / 2;
    e.position.set(Math.sin(a) * 0.06, Math.cos(a) * 0.095, Math.sin(a + 1.2) * 0.095);
    crystalGroup.add(e);
    embers.push(e);
  }
  crystalGroup.userData.embers = embers;
  group.add(crystalGroup);

  return { group, tipLocal: new THREE.Vector3(1.16, 0, 0), crystal: crystalGroup };
}

function buildSpiritWand(textures: PBRTextureBank): { group: THREE.Group; tipLocal: THREE.Vector3; crystal: THREE.Object3D } {
  const group = new THREE.Group();
  const barkMat = makeTexMat(textures, 'bark', { color: '#a6afbe', roughness: 0.62, metalness: 0.18 }, 2, 1);
  const silverMat = makeTexMat(textures, 'iron', { color: '#d4dcee', roughness: 0.26, metalness: 0.92 });

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.0, 0.0),
    new THREE.Vector3(0.06, 0.015, -0.012),
    new THREE.Vector3(0.36, -0.016, 0.012),
    new THREE.Vector3(0.62, 0.0, 0.0),
  ]);
  const shaft = new THREE.Mesh(
    buildTaperedTubeGeometry(curve, 24, 10, (t) => 0.013 + Math.sin(t * Math.PI) * 0.004 + Math.pow(t, 2) * 0.005),
    barkMat
  );
  group.add(shaft);

  const ringGeo = new THREE.TorusGeometry(0.020, 0.006, 8, 14);
  ringGeo.rotateY(Math.PI * 0.5);
  for (const rx of [-0.14, 0.18, 0.56]) {
    const r = new THREE.Mesh(ringGeo, silverMat);
    r.position.x = rx;
    group.add(r);
  }

  for (const side of [-1, 1]) {
    const prong = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.56, side * 0.014, 0),
      new THREE.Vector3(0.68, side * 0.078, side * 0.016),
      new THREE.Vector3(0.80, side * 0.056, -side * 0.01),
    ]);
    group.add(new THREE.Mesh(buildTaperedTubeGeometry(prong, 14, 7, (t) => 0.011 * (1 - t * 0.55)), silverMat));
  }

  const crystalGroup = new THREE.Group();
  crystalGroup.position.set(0.74, 0, 0);

  const cyanMat = new THREE.MeshStandardMaterial({
    color: '#9cf0ff',
    emissive: new THREE.Color('#42c8ff'),
    emissiveIntensity: 2.2,
    roughness: 0.14,
    metalness: 0.2,
    toneMapped: false,
  });
  const violetMat = new THREE.MeshStandardMaterial({
    color: '#c9a6ff',
    emissive: new THREE.Color('#9556ff'),
    emissiveIntensity: 1.9,
    roughness: 0.18,
    metalness: 0.2,
    toneMapped: false,
  });

  const mainCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.052, 0), cyanMat);
  mainCrystal.scale.set(1.4, 0.8, 0.8);
  crystalGroup.add(mainCrystal);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.007, 8, 22), violetMat);
  halo.rotation.set(0.5, 0.35, 0.2);
  crystalGroup.add(halo);

  const embers: THREE.Mesh[] = [];
  const moteGeo = new THREE.OctahedronGeometry(0.012, 0);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(moteGeo, i === 0 ? cyanMat : violetMat);
    const a = (i * Math.PI * 2) / 3;
    m.position.set(Math.cos(a) * 0.04, Math.sin(a) * 0.085, Math.cos(a + 0.9) * 0.085);
    crystalGroup.add(m);
    embers.push(m);
  }
  crystalGroup.userData.embers = embers;
  group.add(crystalGroup);

  return { group, tipLocal: new THREE.Vector3(0.84, 0, 0), crystal: crystalGroup };
}

function buildWoodShield(textures: PBRTextureBank): THREE.Group {
  const group = new THREE.Group();
  const oakMat = makeTexMat(textures, 'wood', { color: '#946a45', roughness: 0.84, metalness: 0.04 });
  const rimMat = makeTexMat(textures, 'iron', { color: '#727882', roughness: 0.44, metalness: 0.86 });
  const leatherMat = makeTexMat(textures, 'leather', { color: '#462e20', roughness: 0.90, metalness: 0.04 });

  // Dished convex round oak buckler profile facing +X (zero flat cylinder disk!)
  const lathePts = [
    new THREE.Vector2(0.0, 0.072),
    new THREE.Vector2(0.08, 0.068),
    new THREE.Vector2(0.18, 0.052),
    new THREE.Vector2(0.28, 0.024),
    new THREE.Vector2(0.28, -0.008),
    new THREE.Vector2(0.18, 0.018),
    new THREE.Vector2(0.0, 0.036),
  ];
  const diskGeo = new THREE.LatheGeometry(lathePts, 24);
  diskGeo.rotateZ(-Math.PI * 0.5);
  diskGeo.translate(0.024, 0, 0);
  group.add(new THREE.Mesh(diskGeo, oakMat));

  // Curved iron cross-strap conforming tightly to the convex buckler face (zero mesh-scale X shift!)
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.056, -0.268, 0),
    new THREE.Vector3(0.083, -0.135, 0),
    new THREE.Vector3(0.098, 0.0, 0),
    new THREE.Vector3(0.083, 0.135, 0),
    new THREE.Vector3(0.056, 0.268, 0),
  ]);
  const strap = new THREE.Mesh(
    buildTaperedTubeGeometry(strapCurve, 14, 8, () => 0.013),
    rimMat
  );
  group.add(strap);

  // Outer beveled iron rim + rivet studs
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.282, 0.024, 10, 26), rimMat);
  rim.rotation.y = Math.PI * 0.5;
  rim.position.x = 0.032;
  group.add(rim);

  const rivetGeo = new THREE.SphereGeometry(0.011, 7, 7);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const rv = new THREE.Mesh(rivetGeo, rimMat);
    rv.position.set(0.054, Math.cos(a) * 0.278, Math.sin(a) * 0.278);
    group.add(rv);
  }

  // Smooth domed steel center boss with collar flange
  const bossFlange = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 16), rimMat);
  bossFlange.rotation.y = Math.PI * 0.5;
  bossFlange.position.x = 0.092;
  group.add(bossFlange);

  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), rimMat);
  boss.rotation.z = -Math.PI * 0.5;
  boss.position.x = 0.088;
  group.add(boss);

  // Rear grip handle & rounded leather straps centered cleanly at (0,0,0)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 10), leatherMat);
  group.add(handle);
  const strutGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.054, 8);
  strutGeo.rotateZ(Math.PI * 0.5);
  const sTop = new THREE.Mesh(strutGeo, leatherMat);
  sTop.position.set(0.025, 0.056, 0);
  const sBot = new THREE.Mesh(strutGeo, leatherMat);
  sBot.position.set(0.025, -0.056, 0);
  group.add(sTop, sBot);

  return group;
}

function buildTowerShield(textures: PBRTextureBank): THREE.Group {
  const group = new THREE.Group();
  const darkOakMat = makeTexMat(textures, 'wood_dark', { color: '#5c4132', roughness: 0.84, metalness: 0.06 });
  const ironMat = makeTexMat(textures, 'iron', { color: '#6b727e', roughness: 0.42, metalness: 0.88 });
  const brassMat = makeTexMat(textures, 'brass', { color: '#d0a254', roughness: 0.36, metalness: 0.88 });
  const leatherMat = makeTexMat(textures, 'leather', { color: '#3b261b', roughness: 0.90, metalness: 0.04 });

  // Smooth curved tall tower shield body facing +X (extruded arc — true thin curved plank wall, no pie wedge!)
  const height = 0.78;
  const wHalf = 0.22;
  const bowDepth = 0.058;
  const thickness = 0.032;
  const arcShape = new THREE.Shape();
  arcShape.moveTo(0.035, -wHalf);
  arcShape.quadraticCurveTo(0.035 + bowDepth, 0, 0.035, wHalf);
  arcShape.lineTo(0.035 + thickness, wHalf);
  arcShape.quadraticCurveTo(0.035 + thickness + bowDepth, 0, 0.035 + thickness, -wHalf);
  arcShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(arcShape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 2,
    steps: 1,
    curveSegments: 16,
  });
  bodyGeo.translate(0, 0, -height * 0.5);
  bodyGeo.rotateX(-Math.PI * 0.5);
  bodyGeo.computeVertexNormals();
  group.add(new THREE.Mesh(bodyGeo, darkOakMat));

  // Reinforced horizontal curved iron straps hugging the arched front face
  for (const hy of [-0.28, 0.0, 0.28]) {
    const strapShape = new THREE.Shape();
    strapShape.moveTo(0.032, -0.228);
    strapShape.quadraticCurveTo(0.032 + bowDepth, 0, 0.032, 0.228);
    strapShape.lineTo(0.082, 0.228);
    strapShape.quadraticCurveTo(0.082 + bowDepth, 0, 0.082, -0.228);
    strapShape.closePath();
    const strapGeo = new THREE.ExtrudeGeometry(strapShape, {
      depth: 0.044,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 16,
    });
    strapGeo.translate(0, 0, -0.022);
    strapGeo.rotateX(-Math.PI * 0.5);
    strapGeo.computeVertexNormals();
    const strap = new THREE.Mesh(strapGeo, ironMat);
    strap.position.y = hy;
    group.add(strap);
  }

  // Beveled rounded vertical edge rails (zero raw box!)
  const railGeo = new THREE.CylinderGeometry(0.024, 0.024, height + 0.03, 10);
  for (const sz of [-0.222, 0.222]) {
    const rail = new THREE.Mesh(railGeo, ironMat);
    rail.scale.set(1.25, 1, 0.85);
    rail.position.set(0.054, 0, sz);
    group.add(rail);
  }

  // Top & bottom curved trim bars
  for (const hy of [-height * 0.5, height * 0.5]) {
    const trimShape = new THREE.Shape();
    trimShape.moveTo(0.030, -0.234);
    trimShape.quadraticCurveTo(0.030 + bowDepth, 0, 0.030, 0.234);
    trimShape.lineTo(0.084, 0.234);
    trimShape.quadraticCurveTo(0.084 + bowDepth, 0, 0.084, -0.234);
    trimShape.closePath();
    const trimGeo = new THREE.ExtrudeGeometry(trimShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 16,
    });
    trimGeo.translate(0, 0, -0.021);
    trimGeo.rotateX(-Math.PI * 0.5);
    trimGeo.computeVertexNormals();
    const bar = new THREE.Mesh(trimGeo, ironMat);
    bar.position.y = hy;
    group.add(bar);
  }

  // Brass corner studs + curved boss plate proud of the steel face
  const studGeo = new THREE.SphereGeometry(0.015, 8, 8);
  for (const [sy, sz] of [[-0.28, -0.18], [-0.28, 0.18], [0.28, -0.18], [0.28, 0.18]] as const) {
    const st = new THREE.Mesh(studGeo, brassMat);
    st.position.set(0.095, sy, sz);
    group.add(st);
  }

  const boss = new THREE.Mesh(new THREE.OctahedronGeometry(0.082, 2), ironMat);
  boss.scale.set(0.45, 1.15, 0.92);
  boss.position.set(0.118, 0.04, 0);
  group.add(boss);

  // Rear grip handle centered at (0,0,0)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.16, 10), leatherMat);
  group.add(handle);
  const strutGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.056, 8);
  strutGeo.rotateZ(Math.PI * 0.5);
  const sTop = new THREE.Mesh(strutGeo, leatherMat);
  sTop.position.set(0.026, 0.065, 0);
  const sBot = new THREE.Mesh(strutGeo, leatherMat);
  sBot.position.set(0.026, -0.065, 0);
  group.add(sTop, sBot);

  return group;
}

function buildPhalanxShield(textures: PBRTextureBank): THREE.Group {
  const group = new THREE.Group();
  const crimsonMat = makeTexMat(textures, 'cloth_red', { color: '#82202a', roughness: 0.56, metalness: 0.28 });
  const bronzeMat = makeTexMat(textures, 'brass', { color: '#e0b058', roughness: 0.32, metalness: 0.90 });
  const darkIronMat = makeTexMat(textures, 'iron', { color: '#4c505a', roughness: 0.44, metalness: 0.86 });
  const leatherMat = makeTexMat(textures, 'leather', { color: '#3b241a', roughness: 0.90, metalness: 0.05 });

  // Tapered heater/phalanx silhouette curved cleanly around Y so face bows toward +X
  const shape = new THREE.Shape();
  shape.moveTo(-0.24, 0.34);
  shape.quadraticCurveTo(0, 0.39, 0.24, 0.34);
  shape.lineTo(0.24, -0.06);
  shape.quadraticCurveTo(0.22, -0.28, 0, -0.40);
  shape.quadraticCurveTo(-0.22, -0.28, -0.24, -0.06);
  shape.closePath();

  const plateGeo = extrudeCentered(shape, 0.036, 0.008, 0.007);
  plateGeo.rotateY(Math.PI * 0.5);
  bendShieldAlongZ(plateGeo, 0.72);
  const plate = new THREE.Mesh(plateGeo, crimsonMat);
  plate.position.x = 0.088;
  group.add(plate);

  // Bronze rim curved synchronously with face
  const rimGeo = extrudeCentered(shape, 0.026, 0.008, 0.015);
  rimGeo.rotateY(Math.PI * 0.5);
  bendShieldAlongZ(rimGeo, 0.72);
  const rim = new THREE.Mesh(rimGeo, bronzeMat);
  rim.position.x = 0.078;
  rim.scale.set(1, 1.045, 1.06);
  group.add(rim);

  // Embossed tapered vertical crest rib (zero boxy slab!)
  const ribGeo = new THREE.CylinderGeometry(0.012, 0.008, 0.62, 10);
  ribGeo.scale(1.0, 1, 1.9);
  const rib = new THREE.Mesh(ribGeo, bronzeMat);
  rib.position.set(0.114, 0.0, 0);
  group.add(rib);

  // Curved chevron wings hugging the bowed shield face (zero mesh-scale X shift!)
  const chevCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.116 - 0.19 * 0.19 * 0.72, 0.145, -0.19),
    new THREE.Vector3(0.120, 0.045, 0),
    new THREE.Vector3(0.116 - 0.19 * 0.19 * 0.72, 0.145, 0.19),
  ]);
  const chev = new THREE.Mesh(
    buildTaperedTubeGeometry(chevCurve, 18, 8, (t) => 0.011 + Math.sin(t * Math.PI) * 0.008),
    bronzeMat
  );
  group.add(chev);

  // Central domed bronze boss
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.080, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), bronzeMat);
  boss.rotation.z = -Math.PI * 0.5;
  boss.position.x = 0.110;
  group.add(boss);

  // Decorative dark-iron rivets following curved shield depth
  const rivetGeo = new THREE.SphereGeometry(0.013, 8, 8);
  for (const [ry, rz] of [
    [0.31, -0.18], [0.34, 0], [0.31, 0.18],
    [0.10, -0.22], [0.10, 0.22],
    [-0.12, -0.19], [-0.12, 0.19],
    [-0.31, 0],
  ] as const) {
    const rv = new THREE.Mesh(rivetGeo, darkIronMat);
    rv.position.set(0.112 - rz * rz * 0.72, ry, rz);
    group.add(rv);
  }

  // Rear grip handle centered at (0,0,0)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.16, 10), leatherMat);
  group.add(handle);
  const strutGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.056, 8);
  strutGeo.rotateZ(Math.PI * 0.5);
  const sTop = new THREE.Mesh(strutGeo, leatherMat);
  sTop.position.set(0.028, 0.065, 0);
  const sBot = new THREE.Mesh(strutGeo, leatherMat);
  sBot.position.set(0.028, -0.065, 0);
  group.add(sTop, sBot);

  return group;
}

/** Builds a detailed procedural 3D shield mesh with grip at (0,0,0) and outer face normal along +X. */
export function createShield3D(itemId: string, textures: PBRTextureBank): Shield3DHandle {
  const visId = resolveWeaponVisualId(itemId) ?? 'weapon_shield_wood';
  let group: THREE.Group;
  switch (visId) {
    case 'weapon_phalanx_shield':
      group = buildPhalanxShield(textures);
      break;
    case 'weapon_shield_tower':
      group = buildTowerShield(textures);
      break;
    default:
      group = buildWoodShield(textures);
      break;
  }
  group.name = `shield_${visId}`;
  markShadows(group);
  return {
    group,
    dispose: () => disposeObject3D(group),
  };
}

/** Builds a detailed procedural 3D weapon mesh with grip at (0,0,0) and forward tip along +X. */
export function createWeapon3D(itemId: string, textures: PBRTextureBank): Weapon3DHandle {
  const visId = resolveWeaponVisualId(itemId);
  if (!visId) {
    const empty = new THREE.Group();
    return {
      group: empty,
      tipLocal: new THREE.Vector3(0.25, 0, 0),
      style: 'unarmed',
      dispose: () => disposeObject3D(empty),
    };
  }

  let group: THREE.Group;
  let crystal: THREE.Object3D | undefined;
  let stringMesh: THREE.Line | undefined;
  let arrowMesh: THREE.Group | undefined;
  let tipLocal = new THREE.Vector3(0.9, 0, 0);
  let style: WeaponAnimStyle = 'sword';

  switch (visId) {
    case 'weapon_lakiratas_sword': {
      const built = buildLakiratasSword(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      crystal = built.crystal;
      style = 'sword';
      break;
    }
    case 'weapon_heavy_greatsword': {
      const built = buildHeavyGreatsword(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'sword';
      break;
    }
    case 'weapon_orc_cleaver': {
      const built = buildOrcCleaver(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'sword';
      break;
    }
    case 'weapon_dagger': {
      const built = buildDagger(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'dagger';
      break;
    }
    case 'weapon_spear': {
      const built = buildSpear(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'spear';
      break;
    }
    case 'weapon_orc_war_spear': {
      const built = buildOrcWarSpear(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'spear';
      break;
    }
    case 'weapon_lord_glaive': {
      const built = buildLordGlaive(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'spear';
      break;
    }
    case 'weapon_bow': {
      const built = buildBow(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      stringMesh = built.stringMesh;
      arrowMesh = built.arrowMesh;
      style = 'bow';
      break;
    }
    case 'weapon_staff': {
      const built = buildFlameStaff(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      crystal = built.crystal;
      style = 'staff';
      break;
    }
    case 'weapon_wand_spirits': {
      const built = buildSpiritWand(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      crystal = built.crystal;
      style = 'staff';
      break;
    }
    case 'weapon_shield':
    case 'weapon_shield_wood':
    case 'weapon_shield_tower':
    case 'weapon_phalanx_shield': {
      const sh = createShield3D(visId, textures);
      group = sh.group;
      tipLocal = new THREE.Vector3(0.28, 0, 0);
      style = 'shield';
      break;
    }
    case 'weapon_sword':
    default: {
      const built = buildSword(textures);
      group = built.group;
      tipLocal = built.tipLocal;
      style = 'sword';
      break;
    }
  }

  group.name = `weapon_${visId}`;
  markShadows(group);

  return {
    group,
    crystal,
    stringMesh,
    arrowMesh,
    tipLocal,
    style,
    dispose: () => disposeObject3D(group),
  };
}
