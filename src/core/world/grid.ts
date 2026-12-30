import type { FloorTile, GameState, TileKind } from '../types/index.ts';

export function inBounds(state: Pick<GameState, 'width' | 'height'>, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < state.width && y < state.height;
}

export function getTile(state: Pick<GameState, 'width' | 'height' | 'tiles'>, x: number, y: number): FloorTile | null {
  if (!inBounds(state, x, y)) return null;
  return state.tiles[y]?.[x] ?? null;
}

export function isWalkable(state: Pick<GameState, 'width' | 'height' | 'tiles'>, x: number, y: number): boolean {
  const t = getTile(state, x, y);
  return !!t && t.walkable;
}

export function isTransparent(state: Pick<GameState, 'width' | 'height' | 'tiles'>, x: number, y: number): boolean {
  const t = getTile(state, x, y);
  return !!t && t.transparent;
}

export function tileDefaults(kind: TileKind): { walkable: boolean; transparent: boolean } {
  switch (kind) {
    case 'void':
    case 'wall':
    case 'secret_wall':
    case 'mural_wall':
    case 'arrow_slit_wall':
    case 'house_wall':
    case 'tree':
    case 'well':
    case 'pillar':
      return { walkable: false, transparent: false };
    case 'door_wood':
    case 'door_iron':
      return { walkable: true, transparent: true };
    case 'door_shortcut':
    case 'door_boss':
      return { walkable: true, transparent: false };
    case 'bush':
    case 'fence':
    case 'lantern':
    case 'crate':
    case 'chest_closed':
    case 'stele':
    case 'board_post':
    case 'goblin_barricade':
    case 'brazier_unlit':
    case 'brazier_lit':
    case 'altar_lakiratas':
    case 'altar_balthazar':
    case 'war_drum':
    case 'blood_brazier':
    case 'anvil':
    case 'cage_bars':
    case 'oil_barrel':
    case 'war_banner':
    case 'dread_totem':
      return { walkable: false, transparent: true };
    case 'pressure_plate':
    case 'spike_trap':
    case 'poison_vent':
    case 'flame_jet':
    case 'snare_trap':
    case 'mine_floor':
    case 'ash_floor':
    case 'crypt_floor':
    case 'obsidian_floor':
    case 'miasma_tile':
    case 'arcane_rune_floor':
    case 'basalt_floor':
    case 'iron_grate_floor':
    case 'carpet_crimson':
    case 'choking_ash':
    case 'ember_bed':
    case 'plague_pool':
      return { walkable: true, transparent: true };
    case 'smoke_cloud':
      return { walkable: true, transparent: false };
    default:
      return { walkable: true, transparent: true };
  }
}

export function isSafeZoneSector(sector: FloorTile['sector']): boolean {
  return (
    sector === 'village' ||
    sector === 'shop' ||
    sector === 'life_spring' ||
    sector === 'floor2_stairs' ||
    sector === 'f2_entry_camp' ||
    sector === 'floor3_stairs' ||
    sector === 'f3_entry_camp' ||
    sector === 'f3_mid_camp' ||
    sector === 'floor4_stairs' ||
    sector === 'f4_entry_camp' ||
    sector === 'f4_mid_camp' ||
    sector === 'floor5_stairs' ||
    sector === 'f5_entry_camp' ||
    sector === 'f5_mid_camp' ||
    sector === 'floor6_stairs'
  );
}

export function isMonsterHiddenFromPlayer(m: Pick<GameState['monsters'][number], 'stealthed' | 'stealthRevealed'>): boolean {
  return Boolean(m.stealthed && !m.stealthRevealed);
}

export function getMonsterAt(state: GameState, x: number, y: number) {
  return state.monsters.find((m) => m.alive && m.x === x && m.y === y) ?? null;
}

export function getNpcAt(state: GameState, x: number, y: number) {
  return state.npcs.find((n) => n.visible && n.x === x && n.y === y) ?? null;
}

export function manhattan(x1: number, y1: number, x2: number, y2: number): number {
  return Math.abs(x1 - x2) + Math.abs(y1 - y2);
}

export function chebyshev(x1: number, y1: number, x2: number, y2: number): number {
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));
}
