import * as THREE from 'three';
import type { RealtimeState, RtEvent } from '../core/realtime/types.ts';
import type { SectorId } from '../core/types/index.ts';

/**
 * Unified 3D/2D real-time renderer contract consumed by App.tsx and RealtimeInputController.
 *
 * Coordinate convention:
 * - Core tile coordinates (wx, wy) map to Three.js XZ ground plane:
 *   X = wx (east +), Y = height (up +), Z = wy (south +).
 * - Tile (tx, ty) center is (tx + 0.5, 0, ty + 0.5).
 */
export interface IRtRenderer {
  reset(): void;
  consumeEvents(events: RtEvent[]): void;
  screenToWorld(sx: number, sy: number): { x: number; y: number };
  worldToScreen(wx: number, wy: number, height?: number): { x: number; y: number };
  render(rt: RealtimeState, aimScreenX: number, aimScreenY: number, dt: number): void;
  dispose(): void;
}

export interface SectorMood {
  /** Key directional light color (hex). */
  keyColor: string;
  keyIntensity: number;
  /** Hemisphere sky & ground bounce colors. */
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** Distance fog color & density (FogExp2). */
  fogColor: string;
  fogDensity: number;
  /** Scene clear/background color. */
  bgColor: string;
  /** Subtle ambient fill multiplier. */
  ambientColor: string;
  ambientIntensity: number;
  /** ACES exposure tweak per sector mood. */
  exposure: number;
  /** UnrealBloomPass strength tweak per sector mood. */
  bloomStrength: number;
  /** Sun/key offset relative to focus target (normalized or directional). */
  keyDir: [number, number, number];
}

export const SECTOR_MOODS: Record<string, SectorMood> = {
  village: {
    keyColor: '#ffcf91',
    keyIntensity: 2.45,
    hemiSky: '#6e8ec9',
    hemiGround: '#242236',
    hemiIntensity: 1.32,
    fogColor: '#192133',
    fogDensity: 0.0135,
    bgColor: '#101522',
    ambientColor: '#7d8eb3',
    ambientIntensity: 0.44,
    exposure: 1.15,
    bloomStrength: 0.28,
    keyDir: [-13, 21, 13],
  },
  outer_corridors: {
    keyColor: '#8eb2e8',
    keyIntensity: 1.28,
    hemiSky: '#4e6aa0',
    hemiGround: '#1b1d30',
    hemiIntensity: 0.92,
    fogColor: '#111827',
    fogDensity: 0.026,
    bgColor: '#0a0e18',
    ambientColor: '#566d9e',
    ambientIntensity: 0.48,
    exposure: 1.16,
    bloomStrength: 0.32,
    keyDir: [-9, 19, 10],
  },
  shop: {
    keyColor: '#f6b86b',
    keyIntensity: 1.65,
    hemiSky: '#736584',
    hemiGround: '#281e24',
    hemiIntensity: 0.96,
    fogColor: '#181622',
    fogDensity: 0.022,
    bgColor: '#0e0c14',
    ambientColor: '#917866',
    ambientIntensity: 0.44,
    exposure: 1.16,
    bloomStrength: 0.32,
    keyDir: [-7, 17, 10],
  },
  storerooms: {
    keyColor: '#8fa9db',
    keyIntensity: 1.18,
    hemiSky: '#485d8c',
    hemiGround: '#1c1b29',
    hemiIntensity: 0.84,
    fogColor: '#111724',
    fogDensity: 0.028,
    bgColor: '#0a0d16',
    ambientColor: '#51638c',
    ambientIntensity: 0.44,
    exposure: 1.15,
    bloomStrength: 0.32,
    keyDir: [-9, 19, 8],
  },
  secret_corridor: {
    keyColor: '#a495d6',
    keyIntensity: 1.12,
    hemiSky: '#524882',
    hemiGround: '#191628',
    hemiIntensity: 0.78,
    fogColor: '#111022',
    fogDensity: 0.031,
    bgColor: '#090913',
    ambientColor: '#564d82',
    ambientIntensity: 0.40,
    exposure: 1.14,
    bloomStrength: 0.36,
    keyDir: [-6, 18, 10],
  },
  long_corridor: {
    keyColor: '#89ace0',
    keyIntensity: 1.22,
    hemiSky: '#496191',
    hemiGround: '#1a1d2c',
    hemiIntensity: 0.86,
    fogColor: '#111826',
    fogDensity: 0.027,
    bgColor: '#0a0e17',
    ambientColor: '#526894',
    ambientIntensity: 0.44,
    exposure: 1.15,
    bloomStrength: 0.32,
    keyDir: [-8, 19, 9],
  },
  life_spring: {
    keyColor: '#8af2df',
    keyIntensity: 1.88,
    hemiSky: '#6be3d4',
    hemiGround: '#1c3336',
    hemiIntensity: 1.12,
    fogColor: '#10242a',
    fogDensity: 0.019,
    bgColor: '#0a171c',
    ambientColor: '#58b8ae',
    ambientIntensity: 0.44,
    exposure: 1.16,
    bloomStrength: 0.38,
    keyDir: [4, 24, 6],
  },
  deep_warrens: {
    keyColor: '#8ab078',
    keyIntensity: 1.08,
    hemiSky: '#49664a',
    hemiGround: '#181f20',
    hemiIntensity: 0.78,
    fogColor: '#101918',
    fogDensity: 0.032,
    bgColor: '#09100f',
    ambientColor: '#4f6b52',
    ambientIntensity: 0.40,
    exposure: 1.14,
    bloomStrength: 0.34,
    keyDir: [-9, 17, 10],
  },
  boss_antechamber: {
    keyColor: '#dc7672',
    keyIntensity: 1.28,
    hemiSky: '#6b3852',
    hemiGround: '#221320',
    hemiIntensity: 0.82,
    fogColor: '#18101c',
    fogDensity: 0.028,
    bgColor: '#0e0911',
    ambientColor: '#7a4258',
    ambientIntensity: 0.42,
    exposure: 1.15,
    bloomStrength: 0.36,
    keyDir: [-8, 18, 9],
  },
  boss_arena: {
    keyColor: '#ea6c66',
    keyIntensity: 1.48,
    hemiSky: '#78364f',
    hemiGround: '#24121e',
    hemiIntensity: 0.88,
    fogColor: '#1a0f19',
    fogDensity: 0.023,
    bgColor: '#0f080e',
    ambientColor: '#843e54',
    ambientIntensity: 0.44,
    exposure: 1.16,
    bloomStrength: 0.38,
    keyDir: [-10, 20, 11],
  },
  floor2_stairs: {
    keyColor: '#82d6d2',
    keyIntensity: 1.32,
    hemiSky: '#4f7f8c',
    hemiGround: '#19202e',
    hemiIntensity: 0.86,
    fogColor: '#101824',
    fogDensity: 0.024,
    bgColor: '#0a0f17',
    ambientColor: '#56808c',
    ambientIntensity: 0.42,
    exposure: 1.15,
    bloomStrength: 0.34,
    keyDir: [0, 20, 8],
  },
};

export function getSectorMood(sector: SectorId | string): SectorMood {
  return SECTOR_MOODS[sector] ?? SECTOR_MOODS.outer_corridors!;
}

/** Converts core world tile coordinates (wx, wy) to Three.js XZ position at given height. */
export function tileToWorld(wx: number, wy: number, height = 0): THREE.Vector3 {
  return new THREE.Vector3(wx, height, wy);
}

/** Mutates target Vector3 in place for zero-allocation per-frame updates. */
export function tileToWorldInto(
  wx: number,
  wy: number,
  height: number,
  out: THREE.Vector3
): THREE.Vector3 {
  return out.set(wx, height, wy);
}

/** Converts Three.js world position back to core tile coordinates. */
export function worldToTile(pos: THREE.Vector3): { x: number; y: number } {
  return { x: pos.x, y: pos.z };
}

/** Converts a core 2D angle (atan2(dy, dx)) into Three.js Y-axis rotation where local +X faces east. */
export function aimAngleToYaw(aimAngle: number): number {
  return -aimAngle;
}

/** Deterministic coordinate hash returning [0, 1). */
export function hash2d(x: number, y: number, salt = 0): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + salt * 1442695041, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Safely disposes a single Three.js material and any owned Canvas/Data textures it references. */
export function disposeMaterial(mat: THREE.Material | THREE.Material[] | null | undefined): void {
  if (!mat) return;
  const list = Array.isArray(mat) ? mat : [mat];
  for (const m of list) {
    m.dispose();
  }
}

/**
 * Recursively disposes geometries and materials inside an Object3D subtree.
 * Note: shared PBR texture atlases cached in textures.ts are NOT disposed here — call textureBank.dispose() separately.
 */
export function disposeObject3D(root: THREE.Object3D | null | undefined): void {
  if (!root) return;
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      (obj as THREE.InstancedMesh).dispose();
    }
    const mesh = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!disposedMats.has(mat)) {
          disposedMats.add(mat);
          mat.dispose();
        }
      }
    }
  });
}

/** Minimal shared interface for procedural PBR texture sets returned by textures.ts. */
export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}
