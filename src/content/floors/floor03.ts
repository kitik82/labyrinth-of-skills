import { DIFFICULTIES } from '../difficulty.ts';
import { MONSTERS } from '../monsters.ts';
import type {
  DifficultyId,
  FloorTile,
  MapLight,
  MonsterEntity,
  NpcEntity,
  SectorId,
  TileDecorKind,
  TileKind,
} from '../../core/types/index.ts';
import { tileDefaults } from '../../core/world/grid.ts';

export const FLOOR3_WIDTH = 116;
export const FLOOR3_HEIGHT = 88;

export interface Floor3Landmarks {
  spawnPos: { x: number; y: number };
  dwarfPos: { x: number; y: number };
  midCampChestPos: { x: number; y: number };
  secretBrickPos: { x: number; y: number };
  secretChestPos: { x: number; y: number };
  bossDoorPos: Array<{ x: number; y: number }>;
  bossSpawnPos: { x: number; y: number };
  bossArenaRect: { x1: number; y1: number; x2: number; y2: number };
  stairsDownPos: { x: number; y: number };
}

export const FLOOR3_LANDMARKS: Floor3Landmarks = {
  spawnPos: { x: 10, y: 75 },
  dwarfPos: { x: 8, y: 72 },
  midCampChestPos: { x: 7, y: 45 },
  secretBrickPos: { x: 103, y: 73 },
  secretChestPos: { x: 109, y: 73 },
  bossDoorPos: [
    { x: 65, y: 17 },
    { x: 65, y: 18 },
  ],
  bossSpawnPos: { x: 92, y: 18 },
  bossArenaRect: { x1: 66, y1: 6, x2: 100, y2: 28 },
  stairsDownPos: { x: 107, y: 18 },
};

function makeMonster(
  id: string,
  defId: string,
  x: number,
  y: number,
  sector: SectorId,
  difficulty: DifficultyId,
  options: {
    patrolPoints?: Array<{ x: number; y: number }>;
    stealthed?: boolean;
  } = {}
): MonsterEntity {
  const def = MONSTERS[defId]!;
  const diff = DIFFICULTIES[difficulty];
  const hpMult = def.isBoss ? diff.bossHpMult : diff.ratHpMult;
  const maxHp = Math.max(1, Math.round(def.maxHp * hpMult));
  return {
    id,
    defId,
    name: def.name,
    x,
    y,
    homeX: x,
    homeY: y,
    patrolPoints: options.patrolPoints ?? [],
    patrolIndex: 0,
    hp: maxHp,
    maxHp,
    energy: 0,
    facingX: -1,
    facingY: 0,
    alive: true,
    alerted: false,
    inCombat: false,
    patternRead: 0,
    turnsFought: 0,
    hitByFireOrBomb: false,
    cleanHitsTaken: 0,
    sloppyHitsTaken: 0,
    phase: 1,
    statuses: [],
    telegraph: null,
    lastKnownPlayerX: null,
    lastKnownPlayerY: null,
    spriteKey: def.spriteKey,
    sector,
    isBoss: !!def.isBoss,
    isDummy: false,
    isNpcSpar: false,
    role: def.role,
    stealthed: options.stealthed ?? false,
    stealthRevealed: false,
  };
}

export function buildFloor3(difficulty: DifficultyId): {
  tiles: FloorTile[][];
  lights: MapLight[];
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
} {
  const W = FLOOR3_WIDTH;
  const H = FLOOR3_HEIGHT;
  const tiles: FloorTile[][] = [];
  const lights: MapLight[] = [];

  for (let y = 0; y < H; y++) {
    const row: FloorTile[] = [];
    for (let x = 0; x < W; x++) {
      const def = tileDefaults('wall');
      row.push({
        kind: 'wall',
        variant: (x * 13 + y * 5) % 4,
        sector: 'f3_barbican',
        walkable: def.walkable,
        transparent: def.transparent,
        fog: 0,
        blood: 0,
        oil: false,
        fireTurns: 0,
        inspected: false,
        discovered: false,
      });
    }
    tiles.push(row);
  }

  const setTile = (
    x: number,
    y: number,
    kind: TileKind,
    sector: SectorId,
    extra: Partial<FloorTile> = {}
  ) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const def = tileDefaults(kind);
    const t = tiles[y]![x]!;
    t.kind = kind;
    t.sector = sector;
    if (kind === 'door_iron' || kind === 'door_wood') {
      t.walkable = extra.walkable ?? false;
      t.transparent = extra.transparent ?? false;
    } else {
      t.walkable = extra.walkable ?? def.walkable;
      t.transparent = extra.transparent ?? def.transparent;
    }
    if (extra.hp !== undefined) t.hp = extra.hp;
    if (extra.label !== undefined) t.label = extra.label;
    if (extra.noteTitle !== undefined) t.noteTitle = extra.noteTitle;
    if (extra.noteText !== undefined) t.noteText = extra.noteText;
    if (extra.trapZone !== undefined) t.trapZone = extra.trapZone;
    if (extra.leverTarget !== undefined) t.leverTarget = extra.leverTarget;
    if (extra.decor !== undefined) t.decor = extra.decor;
  };

  const carveRect = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    kind: TileKind,
    sector: SectorId
  ) => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        setTile(x, y, kind, sector);
      }
    }
  };

  const addLight = (x: number, y: number, radius: number, color: MapLight['color']) => {
    lights.push({ x, y, radius, color });
  };

  const placeBrazier = (x: number, y: number, sector: SectorId, lit = true, radius = 6) => {
    setTile(x, y, lit ? 'brazier_lit' : 'brazier_unlit', sector);
    if (lit) addLight(x, y, radius, 'brazier');
  };

  const placeBanner = (x: number, y: number, sector: SectorId) => {
    setTile(x, y, 'war_banner', sector, { hp: 30 });
    addLight(x, y, 4, 'banner');
  };

  const placeTotem = (x: number, y: number, sector: SectorId) => {
    setTile(x, y, 'dread_totem', sector, { hp: 30 });
    addLight(x, y, 4, 'arcane');
  };

  const placeBarricade = (x: number, y: number, sector: SectorId) => {
    setTile(x, y, 'goblin_barricade', sector, { hp: 2 });
  };

  // =========================================================================
  // 1. Entry Safe Camp (SW): x 4..20, y 68..82
  // =========================================================================
  carveRect(4, 68, 20, 82, 'basalt_floor', 'f3_entry_camp');
  placeBrazier(6, 70, 'f3_entry_camp', true, 7);
  placeBrazier(18, 70, 'f3_entry_camp', true, 7);
  placeBrazier(6, 80, 'f3_entry_camp', true, 6);
  placeBrazier(18, 80, 'f3_entry_camp', true, 6);
  setTile(6, 74, 'crate', 'f3_entry_camp');
  setTile(6, 76, 'crate', 'f3_entry_camp');
  setTile(15, 72, 'crate', 'f3_entry_camp');
  setTile(15, 73, 'basalt_floor', 'f3_entry_camp', {
    noteTitle: 'Обгоревший указ гарнизона',
    noteText:
      '«Стяг держит строй, тотем ломает разум. Ломай их прежде, чем войдёшь в круг. В Тронный зал Повелителя не ходи без холодной головы.»',
  });

  // Entry -> Barbican corridor (framed iron door at 21, 75)
  carveRect(21, 74, 26, 76, 'basalt_floor', 'f3_barbican');
  setTile(21, 74, 'wall', 'f3_barbican');
  setTile(21, 76, 'wall', 'f3_barbican');
  setTile(21, 75, 'door_iron', 'f3_barbican');

  // =========================================================================
  // 2. Barbican Gatehouse (South-Center): x 27..56, y 62..82
  // =========================================================================
  carveRect(27, 62, 56, 82, 'basalt_floor', 'f3_barbican');
  // Gatehouse pillars
  for (const [px, py] of [
    [33, 66],
    [33, 78],
    [49, 66],
    [49, 78],
  ] as const) {
    setTile(px, py, 'pillar', 'f3_barbican');
  }
  // Barricades & oil barrels forming defensive chokepoints
  placeBarricade(36, 71, 'f3_barbican');
  placeBarricade(36, 72, 'f3_barbican');
  placeBarricade(36, 74, 'f3_barbican');
  setTile(38, 70, 'oil_barrel', 'f3_barbican');
  setTile(38, 76, 'oil_barrel', 'f3_barbican');
  setTile(46, 75, 'oil_barrel', 'f3_barbican');
  placeBanner(44, 72, 'f3_barbican');
  placeBrazier(29, 64, 'f3_barbican', true, 6);
  placeBrazier(54, 64, 'f3_barbican', true, 6);
  placeBrazier(29, 80, 'f3_barbican', true, 5);
  placeBrazier(54, 80, 'f3_barbican', true, 5);

  // Barbican -> Optional Trap Gauntlet corridor (framed door at 57, 72)
  carveRect(57, 71, 62, 73, 'basalt_floor', 'f3_trap_gauntlet');
  setTile(57, 71, 'wall', 'f3_trap_gauntlet');
  setTile(57, 73, 'wall', 'f3_trap_gauntlet');
  setTile(57, 72, 'door_iron', 'f3_trap_gauntlet');

  // Barbican -> Barracks main stairwell corridor (framed door at 41, 58)
  carveRect(40, 55, 42, 61, 'basalt_floor', 'f3_barbican');
  setTile(40, 58, 'wall', 'f3_barbican');
  setTile(42, 58, 'wall', 'f3_barbican');
  setTile(41, 58, 'door_iron', 'f3_barbican');

  // =========================================================================
  // 3. Optional Trap Kill-Box Corridor (SE): x 63..102, y 62..82
  // =========================================================================
  carveRect(63, 62, 102, 82, 'basalt_floor', 'f3_trap_gauntlet');
  // Internal stone baffles forcing tactical navigation around traps
  for (let x = 70; x <= 74; x++) setTile(x, 69, 'wall', 'f3_trap_gauntlet');
  for (let x = 83; x <= 88; x++) setTile(x, 75, 'wall', 'f3_trap_gauntlet');
  for (let y = 65; y <= 71; y++) setTile(93, y, 'wall', 'f3_trap_gauntlet');

  // Layered floor traps inside the optional kill-box
  for (const [tx, ty, kind] of [
    [66, 72, 'spike_trap'],
    [68, 70, 'snare_trap'],
    [68, 74, 'poison_vent'],
    [72, 74, 'flame_jet'],
    [76, 72, 'spike_trap'],
    [79, 66, 'poison_vent'],
    [82, 70, 'snare_trap'],
    [86, 68, 'flame_jet'],
    [90, 72, 'spike_trap'],
    [96, 73, 'snare_trap'],
    [99, 71, 'poison_vent'],
    [99, 75, 'flame_jet'],
  ] as const) {
    setTile(tx, ty, kind, 'f3_trap_gauntlet');
  }
  setTile(77, 77, 'oil_barrel', 'f3_trap_gauntlet');
  setTile(90, 78, 'oil_barrel', 'f3_trap_gauntlet');
  placeBrazier(65, 64, 'f3_trap_gauntlet', true, 5);
  placeBrazier(95, 64, 'f3_trap_gauntlet', true, 5);
  placeBrazier(95, 80, 'f3_trap_gauntlet', false);

  // Trap Gauntlet -> Barracks east flank (framed door at 80, 56)
  carveRect(79, 55, 81, 61, 'basalt_floor', 'f3_trap_gauntlet');
  setTile(79, 56, 'wall', 'f3_trap_gauntlet');
  setTile(81, 56, 'wall', 'f3_trap_gauntlet');
  setTile(80, 56, 'door_iron', 'f3_trap_gauntlet');

  // =========================================================================
  // 4. Hidden Secret Armory (East of Trap Gauntlet) — NO visual hints!
  // =========================================================================
  carveRect(104, 68, 112, 78, 'basalt_floor', 'f3_secret_armory');
  // Looks completely identical to a normal wall_face until inspected or revealed by skills
  setTile(FLOOR3_LANDMARKS.secretBrickPos.x, FLOOR3_LANDMARKS.secretBrickPos.y, 'secret_wall', 'f3_trap_gauntlet');
  setTile(FLOOR3_LANDMARKS.secretChestPos.x, FLOOR3_LANDMARKS.secretChestPos.y, 'chest_closed', 'f3_secret_armory');
  setTile(107, 70, 'crate', 'f3_secret_armory');
  setTile(107, 76, 'crate', 'f3_secret_armory');
  addLight(109, 73, 4, 'arcane');

  // =========================================================================
  // 5. Garrison Barracks (Middle): x 22..84, y 36..54
  // =========================================================================
  carveRect(22, 36, 84, 54, 'basalt_floor', 'f3_barracks');
  for (const [px, py] of [
    [30, 41],
    [30, 49],
    [46, 41],
    [46, 49],
    [62, 41],
    [62, 49],
    [76, 45],
  ] as const) {
    setTile(px, py, 'pillar', 'f3_barracks');
  }
  // Tactical props: 2 War Banners + 1 Dread Totem
  placeBanner(34, 44, 'f3_barracks');
  placeBanner(66, 44, 'f3_barracks');
  placeTotem(54, 46, 'f3_barracks');

  placeBarricade(42, 44, 'f3_barracks');
  placeBarricade(42, 45, 'f3_barracks');
  placeBarricade(58, 42, 'f3_barracks');
  setTile(36, 49, 'oil_barrel', 'f3_barracks');
  setTile(52, 40, 'oil_barrel', 'f3_barracks');
  setTile(70, 49, 'oil_barrel', 'f3_barracks');
  setTile(25, 51, 'crate', 'f3_barracks');
  setTile(80, 38, 'crate', 'f3_barracks');
  placeBrazier(24, 38, 'f3_barracks', true, 6);
  placeBrazier(54, 38, 'f3_barracks', true, 6);
  placeBrazier(82, 52, 'f3_barracks', true, 6);
  placeBrazier(24, 52, 'f3_barracks', false);

  // Lever in east barracks opens a shortcut straight toward the slag forge (never bypassing boss doors!)
  setTile(74, 35, 'door_shortcut', 'f3_barracks', { walkable: false, transparent: false });
  setTile(73, 35, 'wall', 'f3_barracks');
  setTile(75, 35, 'wall', 'f3_barracks');
  carveRect(74, 30, 74, 34, 'basalt_floor', 'f3_slag_forge');
  carveRect(64, 30, 74, 31, 'basalt_floor', 'f3_slag_forge');
  carveRect(64, 27, 64, 30, 'basalt_floor', 'f3_slag_forge');
  // Keep solid stone wall between shortcut corridor (y>=30) and Throne Hall (y<=28)
  for (let x = 65; x <= 74; x++) {
    setTile(x, 29, 'wall', 'f3_throne_hall');
  }
  setTile(78, 39, 'lever_off', 'f3_barracks', {
    leverTarget: { x: 74, y: 35 },
    label: 'Рычаг обходных ворот',
  });

  // Barracks -> Mid-Floor Safe Camp corridor (framed door at 21, 45)
  carveRect(18, 44, 21, 46, 'basalt_floor', 'f3_mid_camp');
  setTile(21, 44, 'wall', 'f3_mid_camp');
  setTile(21, 46, 'wall', 'f3_mid_camp');
  setTile(21, 45, 'door_iron', 'f3_mid_camp');

  // Barracks -> Slag Forge corridor (framed door at 37, 32)
  carveRect(36, 28, 38, 35, 'basalt_floor', 'f3_slag_forge');
  setTile(36, 32, 'wall', 'f3_slag_forge');
  setTile(38, 32, 'wall', 'f3_slag_forge');
  setTile(37, 32, 'door_iron', 'f3_slag_forge');

  // =========================================================================
  // 6. Mid-Floor Safe Camp (West-Middle): x 4..17, y 38..52
  // =========================================================================
  carveRect(4, 38, 17, 52, 'basalt_floor', 'f3_mid_camp');
  placeBrazier(6, 40, 'f3_mid_camp', true, 7);
  placeBrazier(15, 40, 'f3_mid_camp', true, 6);
  placeBrazier(6, 50, 'f3_mid_camp', true, 6);
  placeBrazier(15, 50, 'f3_mid_camp', true, 6);
  setTile(FLOOR3_LANDMARKS.midCampChestPos.x, FLOOR3_LANDMARKS.midCampChestPos.y, 'chest_closed', 'f3_mid_camp');
  setTile(10, 41, 'crate', 'f3_mid_camp');
  setTile(11, 41, 'basalt_floor', 'f3_mid_camp', {
    noteTitle: 'Пометка у костра',
    noteText:
      '«Здесь тихо — патрули не решаются заходить к старому очагу. Переведи дух перед кузнями шлака.»',
  });

  // =========================================================================
  // 7. Slag Forge & Pre-Boss Brazier Antechamber (NW -> North-Center): x 22..64, y 8..27
  // =========================================================================
  carveRect(22, 8, 64, 27, 'basalt_floor', 'f3_slag_forge');
  // Foundry pillars & orange molten slag pools (using ash_floor + forge lights)
  carveRect(26, 12, 31, 15, 'ash_floor', 'f3_slag_forge');
  carveRect(40, 20, 45, 24, 'ash_floor', 'f3_slag_forge');
  addLight(28, 13, 7, 'forge');
  addLight(42, 22, 7, 'forge');
  addLight(52, 12, 6, 'forge');
  setTile(34, 13, 'oil_barrel', 'f3_slag_forge');
  setTile(46, 14, 'oil_barrel', 'f3_slag_forge');
  setTile(30, 22, 'crate', 'f3_slag_forge');
  placeBanner(36, 17, 'f3_slag_forge');
  placeTotem(48, 17, 'f3_slag_forge');
  placeBarricade(39, 12, 'f3_slag_forge');
  placeBarricade(39, 13, 'f3_slag_forge');

  // Pre-boss antechamber braziers flanking the double boss doors
  placeBrazier(57, 13, 'f3_slag_forge', true, 6);
  placeBrazier(57, 22, 'f3_slag_forge', true, 6);
  placeBrazier(62, 15, 'f3_slag_forge', true, 6);
  placeBrazier(62, 20, 'f3_slag_forge', true, 6);

  // Double crimson boss doors into Throne Hall (framed at x=65)
  for (let y = 6; y <= 28; y++) {
    setTile(65, y, 'wall', 'f3_throne_hall');
  }
  for (const bd of FLOOR3_LANDMARKS.bossDoorPos) {
    setTile(bd.x, bd.y, 'door_boss', 'f3_slag_forge');
    addLight(bd.x, bd.y, 4, 'boss');
  }

  // =========================================================================
  // 8. Throne Hall — Boss Duel Arena (NE): x 66..100, y 6..28
  //    ONLY Goblin Lord starts here (1v1 duel -> Phase 2 adds emerge from grates!)
  // =========================================================================
  carveRect(66, 6, 100, 28, 'basalt_floor', 'f3_throne_hall');
  // Royal crimson carpet runner leading to the dais
  for (let x = 67; x <= 95; x++) {
    setTile(x, 17, 'carpet_crimson', 'f3_throne_hall');
    setTile(x, 18, 'carpet_crimson', 'f3_throne_hall');
  }
  // 4 cover pillars
  for (const [px, py] of [
    [74, 11],
    [74, 23],
    [88, 11],
    [88, 23],
  ] as const) {
    setTile(px, py, 'pillar', 'f3_throne_hall');
  }
  // 4 side iron grates where Phase 2 Goblin Assassin reinforcements emerge
  for (const [gx, gy] of [
    [78, 8],
    [84, 8],
    [78, 26],
    [84, 26],
  ] as const) {
    setTile(gx, gy, 'iron_grate_floor', 'f3_throne_hall');
  }
  // 4 dramatic corner braziers
  placeBrazier(69, 9, 'f3_throne_hall', true, 7);
  placeBrazier(69, 25, 'f3_throne_hall', true, 7);
  placeBrazier(97, 9, 'f3_throne_hall', true, 7);
  placeBrazier(97, 25, 'f3_throne_hall', true, 7);

  // =========================================================================
  // 9. Sealed Exit to Floor 4 (Far NE): x 101..111, y 14..22
  // =========================================================================
  carveRect(101, 14, 111, 22, 'basalt_floor', 'floor4_stairs');
  setTile(FLOOR3_LANDMARKS.stairsDownPos.x, FLOOR3_LANDMARKS.stairsDownPos.y, 'stairs_down', 'floor4_stairs');
  placeBrazier(104, 16, 'floor4_stairs', true, 6);
  placeBrazier(104, 20, 'floor4_stairs', true, 6);

  // Deterministic floor micro-decor (avoiding props/doors/traps/secret wall)
  const decorPool: TileDecorKind[] = ['cracks', 'rubble_small', 'bones', 'ore_vein'];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const t = tiles[y]![x]!;
      if (t.kind !== 'basalt_floor') continue;
      if (t.sector === 'f3_secret_armory' || t.sector === 'f3_entry_camp' || t.sector === 'f3_mid_camp') continue;
      const hash = (x * 73 + y * 151) % 97;
      if (hash === 0 || hash === 19 || hash === 43) {
        t.decor = decorPool[hash % decorPool.length];
      }
    }
  }

  // =========================================================================
  // Monsters (zero pre-placed adds in f3_throne_hall!)
  // =========================================================================
  const monsters: MonsterEntity[] = [
    // Barbican squad
    makeMonster('f3_barb_crusher_1', 'hobgoblin_crusher', 41, 72, 'f3_barbican', difficulty, {
      patrolPoints: [{ x: 40, y: 69 }, { x: 40, y: 76 }],
    }),
    makeMonster('f3_barb_shield_1', 'goblin_shield', 34, 73, 'f3_barbican', difficulty),
    makeMonster('f3_barb_spear_1', 'goblin_spear', 43, 66, 'f3_barbican', difficulty),
    makeMonster('f3_barb_archer_1', 'goblin_archer', 51, 72, 'f3_barbican', difficulty),
    makeMonster('f3_barb_drummer_1', 'goblin_drummer', 48, 74, 'f3_barbican', difficulty),
    makeMonster('f3_barb_skirm_1', 'goblin_skirmisher', 42, 78, 'f3_barbican', difficulty),

    // Trap Gauntlet ambushers
    makeMonster('f3_trap_assassin_1', 'goblin_assassin', 74, 72, 'f3_trap_gauntlet', difficulty, {
      stealthed: true,
    }),
    makeMonster('f3_trap_archer_1', 'goblin_archer', 88, 66, 'f3_trap_gauntlet', difficulty),
    makeMonster('f3_trap_mage_1', 'goblin_mage', 95, 77, 'f3_trap_gauntlet', difficulty),

    // Barracks garrison
    makeMonster('f3_bar_crusher_1', 'hobgoblin_crusher', 36, 46, 'f3_barracks', difficulty, {
      patrolPoints: [{ x: 35, y: 42 }, { x: 35, y: 49 }],
    }),
    makeMonster('f3_bar_crusher_2', 'hobgoblin_crusher', 68, 46, 'f3_barracks', difficulty),
    makeMonster('f3_bar_mage_1', 'goblin_mage', 51, 43, 'f3_barracks', difficulty),
    makeMonster('f3_bar_mage_2', 'goblin_mage', 72, 42, 'f3_barracks', difficulty),
    makeMonster('f3_bar_assassin_1', 'goblin_assassin', 44, 39, 'f3_barracks', difficulty, {
      stealthed: true,
    }),
    makeMonster('f3_bar_assassin_2', 'goblin_assassin', 60, 50, 'f3_barracks', difficulty, {
      stealthed: true,
    }),
    makeMonster('f3_bar_shield_1', 'goblin_shield', 28, 45, 'f3_barracks', difficulty),
    makeMonster('f3_bar_archer_1', 'goblin_archer', 63, 47, 'f3_barracks', difficulty),
    makeMonster('f3_bar_spear_1', 'goblin_spear', 49, 50, 'f3_barracks', difficulty),
    makeMonster('f3_bar_drummer_1', 'goblin_drummer', 56, 44, 'f3_barracks', difficulty),

    // Slag Forge vanguard
    makeMonster('f3_forge_crusher_1', 'hobgoblin_crusher', 34, 19, 'f3_slag_forge', difficulty),
    makeMonster('f3_forge_crusher_2', 'hobgoblin_crusher', 51, 20, 'f3_slag_forge', difficulty),
    makeMonster('f3_forge_mage_1', 'goblin_mage', 49, 13, 'f3_slag_forge', difficulty),
    makeMonster('f3_forge_assassin_1', 'goblin_assassin', 28, 22, 'f3_slag_forge', difficulty, {
      stealthed: true,
    }),
    makeMonster('f3_forge_assassin_2', 'goblin_assassin', 55, 17, 'f3_slag_forge', difficulty, {
      stealthed: true,
    }),
    makeMonster('f3_forge_spear_1', 'goblin_spear', 42, 16, 'f3_slag_forge', difficulty),
    makeMonster('f3_forge_spear_2', 'goblin_spear', 45, 18, 'f3_slag_forge', difficulty),

    // Boss: Goblin Lord (1v1 duel start!)
    makeMonster(
      'boss_goblin_lord',
      'goblin_lord',
      FLOOR3_LANDMARKS.bossSpawnPos.x,
      FLOOR3_LANDMARKS.bossSpawnPos.y,
      'f3_throne_hall',
      difficulty
    ),
  ];

  // NPCs: Dwarf Merchant in Entry Safe Camp
  const npcs: NpcEntity[] = [
    {
      id: 'lost_king_dwarf',
      name: 'Король Гномов (Торговец)',
      title: 'Лавка Бастиона',
      x: FLOOR3_LANDMARKS.dwarfPos.x,
      y: FLOOR3_LANDMARKS.dwarfPos.y,
      spriteKey: 'dwarf_king',
      visible: true,
      disposition: 10,
      flags: {},
    },
  ];

  return { tiles, lights, monsters, npcs };
}
