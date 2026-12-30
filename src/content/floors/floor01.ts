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

export const FLOOR1_WIDTH = 112;
export const FLOOR1_HEIGHT = 86;

export interface Floor1Landmarks {
  villageSpawn: { x: number; y: number };
  dummyPos: { x: number; y: number };
  boardPostPos: { x: number; y: number };
  gatekeeperPos: { x: number; y: number };
  caveMouthPos: { x: number; y: number };
  shopDwarfPos: { x: number; y: number };
  shortcutDoorPos: { x: number; y: number };
  secretBrickPos: { x: number; y: number };
  secretChestPos: { x: number; y: number };
  secretLeverPos: { x: number; y: number };
  ambushTriggerRect: { x1: number; y1: number; x2: number; y2: number };
  lifeSpringCenter: { x: number; y: number };
  lifeSpringDiveTiles: Array<{ x: number; y: number }>;
  ainsharPos: { x: number; y: number };
  stelePos: { x: number; y: number };
  muralPos: { x: number; y: number };
  bossDoorPos: { x: number; y: number }[];
  bossSpawnPos: { x: number; y: number };
  bossArenaRect: { x1: number; y1: number; x2: number; y2: number };
  stairsDownPos: { x: number; y: number };
  floor2DwarfPos: { x: number; y: number };
}

export const FLOOR1_LANDMARKS: Floor1Landmarks = {
  villageSpawn: { x: 10, y: 65 },
  dummyPos: { x: 7, y: 62 },
  boardPostPos: { x: 14, y: 63 },
  gatekeeperPos: { x: 16, y: 58 },
  caveMouthPos: { x: 16, y: 56 },
  shopDwarfPos: { x: 26, y: 57 },
  shortcutDoorPos: { x: 54, y: 50 },
  secretBrickPos: { x: 78, y: 54 },
  secretChestPos: { x: 89, y: 40 },
  secretLeverPos: { x: 87, y: 40 },
  ambushTriggerRect: { x1: 35, y1: 22, x2: 47, y2: 26 },
  lifeSpringCenter: { x: 42, y: 12 },
  lifeSpringDiveTiles: [
    { x: 42, y: 12 },
    { x: 43, y: 12 },
  ],
  ainsharPos: { x: 47, y: 10 },
  stelePos: { x: 47, y: 10 },
  muralPos: { x: 9, y: 12 },
  bossDoorPos: [
    { x: 65, y: 20 },
    { x: 65, y: 21 },
  ],
  bossSpawnPos: { x: 80, y: 18 },
  bossArenaRect: { x1: 66, y1: 6, x2: 89, y2: 29 },
  stairsDownPos: { x: 90, y: 18 },
  floor2DwarfPos: { x: 92, y: 16 },
};

function makeMonster(
  id: string,
  defId: string,
  x: number,
  y: number,
  sector: SectorId,
  difficulty: DifficultyId,
  patrolPoints: Array<{ x: number; y: number }> = []
): MonsterEntity {
  const def = MONSTERS[defId]!;
  const diff = DIFFICULTIES[difficulty];
  const hpMult = def.isBoss ? diff.bossHpMult : def.isDummy || def.isNpcSpar ? 1 : diff.ratHpMult;
  const maxHp = Math.max(1, Math.round(def.maxHp * hpMult));
  return {
    id,
    defId,
    name: def.name,
    x,
    y,
    homeX: x,
    homeY: y,
    patrolPoints,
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
    isDummy: !!def.isDummy,
    isNpcSpar: !!def.isNpcSpar,
  };
}

export function buildFloor1(difficulty: DifficultyId): {
  tiles: FloorTile[][];
  lights: MapLight[];
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
} {
  const W = FLOOR1_WIDTH;
  const H = FLOOR1_HEIGHT;
  const tiles: FloorTile[][] = [];
  const lights: MapLight[] = [];

  for (let y = 0; y < H; y++) {
    const row: FloorTile[] = [];
    for (let x = 0; x < W; x++) {
      const def = tileDefaults('wall');
      row.push({
        kind: 'wall',
        variant: (x * 7 + y * 13) % 4,
        sector: 'outer_corridors',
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
    t.walkable = def.walkable;
    t.transparent = def.transparent;
    if (extra.label !== undefined) t.label = extra.label;
    if (extra.trapZone !== undefined) t.trapZone = extra.trapZone;
    if (extra.lootSeed !== undefined) t.lootSeed = extra.lootSeed;
    if (extra.variant !== undefined) t.variant = extra.variant;
    if (extra.decor !== undefined) t.decor = extra.decor;
    if (extra.hp !== undefined) t.hp = extra.hp;
    if (extra.leverTarget !== undefined) t.leverTarget = extra.leverTarget;
    if (extra.walkable !== undefined) t.walkable = extra.walkable;
    if (extra.transparent !== undefined) t.transparent = extra.transparent;
  };

  const fillRect = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    kind: TileKind,
    sector: SectorId,
    mosaic?: boolean
  ) => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const k = mosaic && (x * 11 + y * 5) % 3 === 0 ? 'moss_floor' : kind;
        setTile(x, y, k, sector);
      }
    }
  };

  const addTorch = (x: number, y: number, color: MapLight['color'] = 'torch', radius = 6) => {
    lights.push({ x, y, radius, color });
  };

  // =========================================================================
  // SECTOR 0: STARTER VILLAGE / FRONTIER TOWN
  // North clearing (x 2..20, y 57..62) + expanded Market & Craft Quarters
  // (x 2..28, y 63..81). Keeps y<=62 x>=21 sealed away from Labyrinth shop!
  // =========================================================================
  // Lush dark-medieval meadow clearing + expanded South & East town quarters
  fillRect(2, 57, 20, 72, 'grass', 'village');
  fillRect(2, 73, 28, 81, 'grass', 'village');
  fillRect(21, 63, 28, 72, 'grass', 'village');

  // Connected packed-earth lanes & avenues radiating from the central plaza
  fillRect(14, 57, 17, 62, 'dirt_path', 'village'); // Cave Gate lane north to Gatekeeper & Cave Mouth
  fillRect(7, 62, 9, 65, 'dirt_path', 'village');   // lane west to Training Yard
  fillRect(10, 66, 14, 71, 'dirt_path', 'village'); // main Market Avenue south
  fillRect(15, 64, 21, 66, 'dirt_path', 'village'); // East Craft Lane north of SE cottage
  fillRect(19, 66, 22, 74, 'dirt_path', 'village'); // lane connecting Tavern & Smithy yards
  fillRect(9, 71, 20, 76, 'dirt_path', 'village');  // southern Caravan & Hearth courtyard
  fillRect(5, 73, 10, 74, 'dirt_path', 'village');  // porch lane in front of Guildhall

  // Weathered cobblestone town squares (Central Well Plaza, Market Avenue, Tavern Yard, Hearth Courtyard)
  fillRect(9, 62, 15, 66, 'cobble', 'village');
  fillRect(10, 67, 13, 71, 'cobble', 'village');
  fillRect(19, 68, 27, 71, 'cobble', 'village');
  fillRect(11, 71, 18, 75, 'cobble', 'village');

  // Cohesive multi-tile pitched-roof cottages, inn, guildhall & smithy (all span >= 3 for doors + glowing windows!)
  fillRect(4, 58, 6, 59, 'house_wall', 'village');   // NW Watch cottage (3x2)
  fillRect(4, 67, 8, 69, 'house_wall', 'village');   // SW Bakery cottage (5x3)
  fillRect(15, 67, 18, 69, 'house_wall', 'village'); // SE Apothecary cottage (4x3)
  fillRect(22, 65, 26, 67, 'house_wall', 'village'); // East Tavern «Золотой клинок» (5x3)
  fillRect(5, 75, 9, 77, 'house_wall', 'village');   // SW Merchant Guildhall (5x3)
  fillRect(21, 75, 25, 77, 'house_wall', 'village'); // SE Blacksmith workshop (5x3)

  // Training yard timber fence (preserves dummy at 7,62 & west lane!)
  for (let x = 5; x <= 8; x++) setTile(x, 60, 'fence', 'village');
  for (let y = 61; y <= 64; y++) setTile(5, y, 'fence', 'village');

  // Low timber fence bordering the SW bakery kitchen garden & caravan yard
  for (let x = 4; x <= 6; x++) setTile(x, 72, 'fence', 'village');
  setTile(4, 71, 'fence', 'village');
  setTile(26, 72, 'fence', 'village');
  setTile(27, 72, 'fence', 'village');

  // Lush oak & pine trees framing the town perimeter & sealing dungeon shop buffer (y=63, x=21..28)
  const villageTrees: Array<[number, number, number]> = [
    // North forest border & shop buffer
    [2, 57, 0], [3, 57, 1], [7, 57, 1], [9, 57, 0], [11, 57, 1], [13, 57, 0],
    [19, 57, 0], [20, 58, 1], [20, 60, 0], [20, 62, 1],
    [21, 63, 0], [23, 63, 1], [25, 63, 0], [27, 63, 1], [28, 63, 0],
    // West border
    [2, 60, 0], [3, 62, 1], [2, 64, 0], [3, 66, 1], [2, 69, 0], [2, 72, 1],
    [2, 75, 0], [2, 78, 1], [3, 80, 0],
    // East border
    [28, 65, 1], [28, 68, 0], [28, 71, 1], [28, 74, 0], [28, 77, 1], [27, 80, 0],
    // South border
    [5, 80, 1], [8, 80, 0], [11, 80, 1], [14, 80, 0], [17, 80, 1], [20, 80, 0], [23, 80, 1], [25, 80, 0],
    // Cozy town courtyard accent trees
    [3, 74, 1], [26, 74, 0], [10, 78, 1], [19, 79, 0],
  ];
  for (const [tx, ty, tv] of villageTrees) {
    setTile(tx, ty, 'tree', 'village', { variant: tv });
  }

  // Soft bushes tucked along cottage walls, fences, gardens & forest edges
  const villageBushes: Array<[number, number, number]> = [
    [8, 58, 0], [10, 58, 1], [12, 58, 0], [19, 59, 1],
    [4, 65, 0], [19, 63, 1], [22, 64, 0], [26, 64, 1],
    [3, 69, 1], [18, 63, 0], [27, 67, 1], [27, 70, 0],
    [4, 78, 0], [8, 78, 1], [12, 78, 0], [16, 78, 1], [22, 78, 0], [25, 78, 1],
    [3, 77, 1], [10, 77, 0], [19, 73, 1], [20, 78, 0],
  ];
  for (const [bx, by, bv] of villageBushes) {
    setTile(bx, by, 'bush', 'village', { variant: bv });
  }

  // Warm wrought-iron town lamp posts flanking every street & square
  setTile(9, 62, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(14, 66, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(14, 59, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(18, 59, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(21, 68, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(26, 68, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(9, 71, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(18, 71, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(11, 76, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(21, 78, 'lantern', 'village', { label: 'Уличный фонарь' });

  // Central town landmarks (exact coordinates kept for tests & dialogue!)
  setTile(11, 64, 'well', 'village', { label: 'Деревенский колодец' });
  setTile(14, 63, 'board_post', 'village', { label: 'Доска Сообщества' });

  // Living town hearth (communal campfire in southern courtyard) + outdoor smithy forge & anvil
  setTile(14, 73, 'brazier_lit', 'village', { label: 'Городской костёр' });
  setTile(19, 76, 'brazier_lit', 'village', { label: 'Кузнечный горн' });
  setTile(20, 76, 'anvil', 'village', { label: 'Наковальня' });

  // Cave mouth connecting Village -> Sector I
  setTile(16, 56, 'cave_mouth', 'village', { label: 'Вход в Лабиринт' });
  setTile(16, 55, 'stone_floor', 'outer_corridors');
  setTile(16, 54, 'stone_floor', 'outer_corridors');

  // Rich warm twilight lighting pools across the town
  addTorch(9, 62, 'village', 7);
  addTorch(14, 66, 'village', 7);
  addTorch(14, 59, 'village', 6);
  addTorch(18, 59, 'village', 6);
  addTorch(11, 64, 'village', 6);
  addTorch(21, 68, 'village', 7);
  addTorch(26, 68, 'village', 6);
  addTorch(9, 71, 'village', 6);
  addTorch(18, 71, 'village', 6);
  addTorch(11, 76, 'village', 6);
  addTorch(21, 78, 'village', 6);
  addTorch(14, 73, 'brazier', 7);
  addTorch(19, 76, 'forge', 7);

  // =========================================================================
  // SECTOR I: OUTER CORRIDORS & DWARF SHOP (South-Central: x 14..52, y 42..62)
  // =========================================================================
  // Entry hall from cave mouth
  fillRect(14, 48, 21, 53, 'stone_floor', 'outer_corridors', true);
  setTile(18, 51, 'stone_floor', 'outer_corridors', {
    noteTitle: 'Записка у входа',
    noteText: '«То, что кажется бесполезной привычкой на первом этаже, внизу спасает жизнь. Не торопись проскочить мимо.»',
  });
  addTorch(17, 50);

  // Dwarf Shop Safe Zone inside the labyrinth
  fillRect(22, 56, 29, 60, 'stone_floor', 'shop');
  fillRect(23, 52, 23, 54, 'stone_floor', 'outer_corridors'); // corridor to shop (W/E walled)
  setTile(23, 55, 'door_wood', 'shop', { label: 'Дверь в лавку гнома' });
  setTile(28, 59, 'crate', 'shop', { lootSeed: 106, label: 'Ящик припасов' });
  setTile(25, 57, 'stone_floor', 'shop', { decor: 'barrel' });
  setTile(27, 57, 'stone_floor', 'shop', { decor: 'barrel' });
  addTorch(25, 57, 'torch', 6);
  addTorch(28, 56, 'torch', 5);

  // First Rat Corridor & Pillared Tactics Hall
  fillRect(22, 49, 34, 51, 'stone_floor', 'outer_corridors', true);
  fillRect(31, 41, 44, 52, 'stone_floor', 'outer_corridors', true);
  // Tactical pillars for line-of-sight & cornering rats
  setTile(34, 44, 'pillar', 'outer_corridors');
  setTile(40, 44, 'pillar', 'outer_corridors');
  setTile(34, 49, 'pillar', 'outer_corridors');
  setTile(40, 49, 'pillar', 'outer_corridors');
  setTile(33, 43, 'oil_barrel', 'outer_corridors', { label: 'Бочка с маслом' });
  setTile(37, 47, 'stone_floor', 'outer_corridors', {
    noteTitle: 'Обрывок дневника',
    noteText: '«Крысы ловкие, но тупые: толкни её в стену или на шипы — сама потеряет равновесие.»',
  });
  addTorch(37, 46);
  addTorch(32, 42);

  // Open dangerous crossroads hub (connects North -> Long Corridor, East -> Storerooms, West -> Warrens)
  fillRect(36, 33, 45, 40, 'stone_floor', 'outer_corridors', true);
  addTorch(40, 36);

  // Passage East from Hall -> Storerooms
  fillRect(45, 45, 58, 47, 'stone_floor', 'outer_corridors', true);
  // Shortcut door from Storerooms back to Sector I (initially closed iron shortcut, N/S walled)
  fillRect(45, 49, 58, 51, 'stone_floor', 'outer_corridors', true);
  setTile(54, 49, 'wall', 'outer_corridors');
  setTile(54, 50, 'door_shortcut', 'outer_corridors', {
    label: 'Короткий путь (кладовые)',
    walkable: false,
    transparent: false,
  });
  setTile(54, 51, 'wall', 'outer_corridors');

  // =========================================================================
  // SECTOR II: EASTERN STOREROOMS & SECRET ARROW CORRIDOR (x 58..92, y 35..60)
  // =========================================================================
  fillRect(58, 41, 71, 55, 'stone_floor', 'storerooms', true);
  fillRect(62, 44, 67, 46, 'wall', 'storerooms');
  fillRect(62, 50, 67, 52, 'wall', 'storerooms');
  setTile(59, 50, 'lever_off', 'storerooms', {
    label: 'Рычаг короткого пути (кладовые)',
    leverTarget: { x: 54, y: 50 },
  });
  setTile(59, 42, 'crate', 'storerooms', { lootSeed: 101, label: 'Старый ящик' });
  setTile(60, 42, 'crate', 'storerooms', { lootSeed: 102, label: 'Ящик припасов' });
  setTile(69, 42, 'crate', 'storerooms', { lootSeed: 103, label: 'Складской ящик' });
  setTile(69, 54, 'crate', 'storerooms', { lootSeed: 104, label: 'Деревянный ящик' });
  setTile(60, 54, 'crate', 'storerooms', { lootSeed: 105, label: 'Разбитый ящик' });

  // Northern supply vault choke (trapZone 99, arrow crossfire — unavoidable on BOTH approaches)
  setTile(64, 40, 'arrow_slit_wall', 'storerooms');
  setTile(64, 44, 'arrow_slit_wall', 'storerooms');
  setTile(63, 40, 'arrow_slit_wall', 'storerooms');
  setTile(65, 40, 'arrow_slit_wall', 'storerooms');
  setTile(63, 44, 'arrow_slit_wall', 'storerooms');
  setTile(65, 44, 'arrow_slit_wall', 'storerooms');
  for (let y = 41; y <= 43; y++) {
    setTile(64, y, 'pressure_plate', 'storerooms', { trapZone: 99, label: 'Нажимная плита склада (стрелы)' });
  }
  setTile(67, 44, 'arrow_slit_wall', 'storerooms');
  setTile(67, 45, 'arrow_slit_wall', 'storerooms');
  setTile(67, 46, 'arrow_slit_wall', 'storerooms');
  setTile(71, 44, 'arrow_slit_wall', 'storerooms');
  setTile(71, 45, 'arrow_slit_wall', 'storerooms');
  setTile(71, 46, 'arrow_slit_wall', 'storerooms');
  for (let x = 68; x <= 70; x++) {
    setTile(x, 45, 'pressure_plate', 'storerooms', { trapZone: 99, label: 'Нажимная плита склада (стрелы)' });
  }
  setTile(62, 42, 'poison_vent', 'storerooms', { label: 'Ядовитая отдушина склада' });
  setTile(66, 42, 'poison_vent', 'storerooms', { label: 'Ядовитая отдушина склада' });
  setTile(69, 46, 'snare_trap', 'storerooms', { label: 'Капкан склада' });

  // Southern supply vault choke (trapZone 98, poison darts — keeps middle aisle to secretBrick open)
  setTile(65, 52, 'arrow_slit_wall', 'storerooms');
  setTile(66, 52, 'arrow_slit_wall', 'storerooms');
  setTile(67, 52, 'arrow_slit_wall', 'storerooms');
  setTile(65, 56, 'arrow_slit_wall', 'storerooms');
  setTile(66, 56, 'arrow_slit_wall', 'storerooms');
  setTile(67, 56, 'arrow_slit_wall', 'storerooms');
  for (let y = 53; y <= 55; y++) {
    setTile(66, y, 'pressure_plate', 'storerooms', { trapZone: 98, label: 'Нажимная плита (ядовитые дротики)' });
  }
  setTile(67, 53, 'wall', 'storerooms');
  setTile(72, 53, 'arrow_slit_wall', 'storerooms');
  for (let x = 68; x <= 71; x++) {
    setTile(x, 53, 'pressure_plate', 'storerooms', { trapZone: 98, label: 'Нажимная плита (ядовитые дротики)' });
  }
  setTile(64, 54, 'poison_vent', 'storerooms', { label: 'Ядовитая отдушина склада' });
  setTile(69, 55, 'snare_trap', 'storerooms', { label: 'Капкан склада' });
  setTile(70, 52, 'snare_trap', 'storerooms', { label: 'Капкан склада' });
  addTorch(64, 48);
  addTorch(60, 44);
  addTorch(69, 43);
  addTorch(69, 54);

  // Empty dead-end room hiding the Secret Brick!
  fillRect(72, 50, 74, 52, 'stone_floor', 'storerooms');
  fillRect(75, 49, 77, 55, 'stone_floor', 'storerooms');
  // Displaced secret brick on the eastern wall (x=78, y=54)
  setTile(78, 54, 'secret_wall', 'storerooms', { label: 'Странная кладка' });
  // Small hint rubble nearby
  setTile(77, 50, 'rubble', 'storerooms');
  setTile(76, 53, 'stone_floor', 'storerooms', {
    noteTitle: 'Нацарапано на плите',
    noteText: '«Восточный камень звучит пусто. Прислушайся [F] возле трещин и дверей — за ними кто-то дышит.»',
  });
  addTorch(76, 51, 'torch', 4);

  // SECRET ROOM: 3×14 Vertical Arrow Trap Corridor (x 79..81, y 39..54) -> Treasure alcove (x 82..90, y 39..42)
  fillRect(79, 53, 81, 55, 'stone_floor', 'secret_corridor');
  fillRect(79, 39, 81, 52, 'stone_floor', 'secret_corridor');
  // Arrow slit walls lining left & right sides of secret corridor
  for (let y = 41; y <= 52; y++) {
    setTile(78, y, 'arrow_slit_wall', 'secret_corridor');
    setTile(82, y, 'arrow_slit_wall', 'secret_corridor');
  }
  // 4 progressive full-width pressure plate lines (1 -> 5 -> 9 -> 15 arrows!)
  const secretTrapRows: Array<[number, number, string]> = [
    [51, 1, 'Нажимная плита (1 стрела)'],
    [48, 2, 'Нажимная плита (5 стрел)'],
    [45, 3, 'Нажимная плита (9 стрел)'],
    [42, 4, 'Нажимная плита (15 стрел)'],
  ];
  for (const [ry, zone, label] of secretTrapRows) {
    for (let x = 79; x <= 81; x++) {
      setTile(x, ry, 'pressure_plate', 'secret_corridor', { trapZone: zone, label });
    }
  }
  // Full-width spike trap rows interleaved between arrow waves
  for (const sy of [49, 46, 43]) {
    for (let x = 79; x <= 81; x++) {
      setTile(x, sy, 'spike_trap', 'secret_corridor', { label: 'Шипы тайного коридора' });
    }
  }
  // Treasure room at north end
  fillRect(82, 39, 90, 42, 'stone_floor', 'secret_corridor');
  setTile(83, 40, 'snare_trap', 'secret_corridor', { label: 'Капкан сокровищницы' });
  setTile(83, 41, 'snare_trap', 'secret_corridor', { label: 'Капкан сокровищницы' });
  setTile(89, 40, 'chest_closed', 'secret_corridor', { label: 'Сундук тайной комнаты' });
  setTile(87, 40, 'lever_off', 'secret_corridor', { label: 'Рычаг ловушки' });
  addTorch(86, 40, 'torch', 6);
  addTorch(80, 46, 'torch', 4);

  // =========================================================================
  // SECTOR III: LONG CORRIDOR AMBUSH & LIFE SPRING (North: x 34..52, y 6..32)
  // =========================================================================
  fillRect(39, 19, 43, 32, 'stone_floor', 'long_corridor', true);
  // Wide enough to maneuver against the 3-rat ambush!
  fillRect(36, 22, 46, 26, 'stone_floor', 'long_corridor', true);
  addTorch(41, 29);
  addTorch(41, 24);
  addTorch(41, 19);

  // Life Spring Safe Zone (square oasis with lush grass & turquoise glowing water)
  fillRect(35, 6, 49, 18, 'grass', 'life_spring');
  // Entrance threshold
  fillRect(40, 17, 42, 19, 'stone_floor', 'life_spring');
  setTile(41, 16, 'grass', 'life_spring', {
    noteTitle: 'Мокрый пергамент',
    noteText: '«Вода убирает раны, но не усталость разума. А в самой глубине, на последнем вдохе, тело учится новому.»',
  });
  // Turquoise water pool in center (waist-deep + deep-dive center)
  fillRect(39, 10, 45, 14, 'water_shallow', 'life_spring');
  setTile(42, 12, 'water_deep', 'life_spring', { label: 'Глубина Источника (нырнуть)' });
  setTile(43, 12, 'water_deep', 'life_spring', { label: 'Глубина Источника (нырнуть)' });
  // Bushes & flowers framing the grassy rim (leaving approach, pool rim & Ainshar clear)
  const springBushes: Array<[number, number, number]> = [
    [36, 7, 0], [37, 7, 1], [47, 7, 0], [48, 7, 1],
    [36, 17, 1], [48, 17, 0], [36, 12, 0], [48, 12, 1],
  ];
  for (const [bx, by, bv] of springBushes) {
    setTile(bx, by, 'bush', 'life_spring', { variant: bv });
  }
  const springDecor: Array<[number, number, TileDecorKind]> = [
    [38, 8, 'flowers'], [46, 8, 'flowers'], [38, 15, 'flowers'], [46, 15, 'flowers'],
    [37, 10, 'moss_patch'], [47, 14, 'moss_patch'], [44, 8, 'moss_patch'], [40, 8, 'flowers'],
    [37, 14, 'flowers'], [47, 12, 'moss_patch'],
  ];
  for (const [dx, dy, dc] of springDecor) {
    setTile(dx, dy, 'grass', 'life_spring', { decor: dc });
  }
  addTorch(42, 12, 'spring', 10);
  addTorch(37, 8, 'spring', 6);
  addTorch(47, 16, 'spring', 6);

  // =========================================================================
  // SECTOR IV: DEEP WARRENS / NEST (Optional hardcore NW wing: x 5..35, y 8..40)
  // =========================================================================
  // Passage West from crossroads
  fillRect(22, 36, 35, 38, 'warren_floor', 'deep_warrens');
  // Lower Nest Chamber
  fillRect(10, 29, 23, 41, 'warren_floor', 'deep_warrens');
  setTile(14, 33, 'rubble', 'deep_warrens');
  setTile(19, 37, 'pillar', 'deep_warrens');
  setTile(12, 39, 'crate', 'deep_warrens', { lootSeed: 201, label: 'Вещи павшего искателя' });
  addTorch(16, 35, 'torch', 5);

  // Winding dark passage North
  fillRect(11, 18, 15, 29, 'warren_floor', 'deep_warrens');
  for (let x = 11; x <= 15; x++) {
    setTile(x, 25, 'snare_trap', 'deep_warrens', { label: 'Капкан крысиных нор' });
    setTile(x, 22, 'poison_vent', 'deep_warrens', { label: 'Ядовитая отдушина нор' });
  }
  // Upper Nest & Ancient Mural Room (Levinenof Clue!)
  fillRect(6, 9, 22, 18, 'warren_floor', 'deep_warrens');
  setTile(9, 12, 'mural_wall', 'deep_warrens', { label: 'Древняя фреска (осмотреть)' });
  setTile(9, 13, 'warren_floor', 'deep_warrens');
  setTile(18, 10, 'crate', 'deep_warrens', { lootSeed: 202, label: 'Старый сундучок' });
  setTile(20, 16, 'rubble', 'deep_warrens');
  // Bonus connection from Warrens Upper Chamber eastward toward Long Corridor entrance (risky loop!)
  fillRect(22, 15, 35, 16, 'warren_floor', 'deep_warrens');
  fillRect(35, 15, 35, 22, 'warren_floor', 'deep_warrens');
  addTorch(9, 14, 'mural', 5);
  addTorch(16, 13, 'torch', 4);

  // =========================================================================
  // SECTOR V: BOSS ANTECHAMBER -> CRIMSON DOOR -> 24×24 ARENA -> FLOOR 2 STAIRS
  // =========================================================================
  // Route East from Crossroads / North corridor to Boss Antechamber
  fillRect(45, 34, 57, 36, 'stone_floor', 'outer_corridors', true);
  fillRect(55, 19, 57, 36, 'stone_floor', 'outer_corridors', true);
  for (let x = 55; x <= 57; x++) {
    setTile(x, 28, 'spike_trap', 'outer_corridors', { label: 'Шипы (путь к боссу)' });
  }
  setTile(56, 24, 'snare_trap', 'outer_corridors', { label: 'Капкан (путь к боссу)' });
  // Pre-boss alcove
  fillRect(58, 18, 64, 23, 'stone_floor', 'boss_antechamber');
  setTile(60, 19, 'crate', 'boss_antechamber', { lootSeed: 301, label: 'Забытый ранец' });
  setTile(62, 20, 'stone_floor', 'boss_antechamber', {
    noteTitle: 'Запись охотника',
    noteText: '«Не жги Хозяйку залпа — шкура сгорит. Лучше встань за каменной колонной и замани её разбег прямо в столб.»',
  });
  addTorch(61, 20, 'torch', 5);

  // Double Crimson Boss Door!
  setTile(65, 20, 'door_boss', 'boss_antechamber', { label: 'Красная дверь (Босс)' });
  setTile(65, 21, 'door_boss', 'boss_antechamber', { label: 'Красная дверь (Босс)' });
  addTorch(64, 20, 'boss', 6);
  addTorch(64, 21, 'boss', 6);

  // Giant 24×24 Boss Arena (~150m room!)
  fillRect(66, 6, 89, 29, 'stone_floor', 'boss_arena', true);
  // Tactical pillars & rubble inside Boss Arena
  const arenaPillars = [
    [71, 11],
    [83, 11],
    [71, 24],
    [83, 24],
    [77, 17],
  ];
  for (const [px, py] of arenaPillars) setTile(px!, py!, 'pillar', 'boss_arena');
  setTile(74, 14, 'rubble', 'boss_arena');
  setTile(80, 22, 'rubble', 'boss_arena');
  addTorch(70, 9, 'boss', 7);
  addTorch(85, 9, 'boss', 7);
  addTorch(70, 26, 'boss', 7);
  addTorch(85, 26, 'boss', 7);

  // Floor 2 Stairs & Final Dwarf Meeting
  fillRect(90, 15, 93, 20, 'stone_floor', 'floor2_stairs');
  setTile(90, 18, 'stairs_down', 'floor2_stairs', { label: 'Лестница на 2-й этаж' });
  addTorch(91, 17, 'spring', 5);

  // =========================================================================
  // WING A: «Забытая караулка» (South-Central/East: x 33..70, y 53..78)
  // =========================================================================
  // Walled north entrance corridor from Pillared Tactics Hall (y = 52 -> 59)
  fillRect(37, 53, 37, 59, 'stone_floor', 'outer_corridors', true);
  setTile(37, 55, 'door_iron', 'outer_corridors', { label: 'Железная дверь (Забытая караулка)' });
  addTorch(37, 54, 'torch', 5);
  addTorch(37, 58, 'torch', 5);

  // West Guard Post Chamber
  fillRect(33, 60, 45, 70, 'stone_floor', 'outer_corridors', true);
  setTile(36, 63, 'pillar', 'outer_corridors');
  setTile(42, 63, 'pillar', 'outer_corridors');
  setTile(36, 67, 'pillar', 'outer_corridors');
  setTile(42, 67, 'pillar', 'outer_corridors');
  setTile(34, 61, 'crate', 'outer_corridors', { lootSeed: 401, label: 'Старый ящик караула' });
  setTile(34, 69, 'crate', 'outer_corridors', { lootSeed: 402, label: 'Сундук дозорного' });
  setTile(43, 61, 'oil_barrel', 'outer_corridors', { label: 'Бочка с маслом' });
  setTile(40, 61, 'rubble', 'outer_corridors');
  setTile(38, 69, 'rubble', 'outer_corridors');
  addTorch(39, 65, 'torch', 6);
  addTorch(34, 62, 'torch', 4);
  addTorch(44, 68, 'torch', 4);

  // Guard Armory Alcove (south of West Guard Post, framed wooden door)
  setTile(39, 71, 'door_wood', 'outer_corridors', { label: 'Дверь оружейной' });
  setTile(39, 72, 'spike_trap', 'outer_corridors', { label: 'Шипы оружейной' });
  fillRect(35, 73, 44, 78, 'stone_floor', 'outer_corridors', true);
  setTile(38, 75, 'pillar', 'outer_corridors');
  setTile(41, 75, 'pillar', 'outer_corridors');
  setTile(36, 77, 'crate', 'outer_corridors', { lootSeed: 403, label: 'Ящик арсенала' });
  setTile(43, 77, 'crate', 'outer_corridors', { lootSeed: 404, label: 'Оружейный ларь' });
  addTorch(39, 76, 'torch', 5);
  addTorch(36, 74, 'torch', 4);

  // Full-width Arrow-Trap Hallway connecting West & East Guard Chambers (trapZone 97)
  fillRect(46, 64, 56, 66, 'stone_floor', 'outer_corridors', true);
  for (let x = 48; x <= 54; x++) {
    setTile(x, 63, 'arrow_slit_wall', 'outer_corridors');
    setTile(x, 67, 'arrow_slit_wall', 'outer_corridors');
  }
  for (let y = 64; y <= 66; y++) {
    setTile(49, y, 'pressure_plate', 'outer_corridors', { trapZone: 97, label: 'Нажимная плита караулки (стрелы)' });
    setTile(51, y, 'flame_jet', 'outer_corridors', { label: 'Огнемётное сопло караулки' });
    setTile(53, y, 'pressure_plate', 'outer_corridors', { trapZone: 97, label: 'Нажимная плита караулки (стрелы)' });
  }
  addTorch(47, 65, 'torch', 4);
  addTorch(51, 65, 'torch', 5);
  addTorch(55, 65, 'torch', 4);

  // East Guard Chamber (loops back north into Southern Storerooms!)
  fillRect(57, 59, 70, 70, 'stone_floor', 'storerooms', true);
  setTile(60, 62, 'pillar', 'storerooms');
  setTile(67, 62, 'pillar', 'storerooms');
  setTile(60, 68, 'pillar', 'storerooms');
  setTile(67, 68, 'pillar', 'storerooms');
  setTile(64, 65, 'rubble', 'storerooms');
  addTorch(63, 61, 'torch', 5);
  addTorch(63, 68, 'torch', 5);
  addTorch(69, 65, 'torch', 5);

  // Walled loop passage up into Southern Storerooms (x = 62, y = 56..58)
  fillRect(62, 56, 62, 58, 'stone_floor', 'storerooms', true);
  setTile(62, 57, 'door_shortcut', 'storerooms', {
    label: 'Решётка короткого пути (в кладовые)',
    walkable: false,
    transparent: false,
  });
  setTile(63, 59, 'lever_off', 'storerooms', {
    label: 'Рычаг короткого пути (караулка)',
    leverTarget: { x: 62, y: 57 },
  });
  addTorch(62, 58, 'torch', 4);

  // =========================================================================
  // WING B: «Восточные катакомбы» (East: x 95..108, y 23..66)
  // =========================================================================
  // Deep tunnel under secret room from East Guard Chamber (y = 64..66)
  fillRect(71, 65, 75, 65, 'warren_floor', 'deep_warrens');
  setTile(73, 65, 'door_iron', 'deep_warrens', { label: 'Дверь в катакомбы' });
  fillRect(76, 64, 102, 66, 'warren_floor', 'deep_warrens');
  addTorch(79, 65, 'torch', 5);
  addTorch(86, 65, 'torch', 5);
  addTorch(93, 65, 'torch', 5);
  addTorch(100, 65, 'torch', 5);

  // Vertical rise into Lower Catacombs
  fillRect(100, 57, 102, 64, 'warren_floor', 'deep_warrens');

  // Lower Catacombs Hall
  fillRect(95, 46, 107, 56, 'warren_floor', 'deep_warrens');
  setTile(98, 49, 'pillar', 'deep_warrens');
  setTile(104, 49, 'pillar', 'deep_warrens');
  setTile(98, 53, 'pillar', 'deep_warrens');
  setTile(104, 53, 'pillar', 'deep_warrens');
  setTile(101, 51, 'rubble', 'deep_warrens');
  setTile(96, 54, 'rubble', 'deep_warrens');
  setTile(105, 48, 'oil_barrel', 'deep_warrens', { label: 'Бочка с маслом' });
  setTile(96, 47, 'crate', 'deep_warrens', { lootSeed: 501, label: 'Ящик катакомб' });
  addTorch(101, 47, 'torch', 5);
  addTorch(101, 55, 'torch', 5);
  addTorch(96, 51, 'torch', 4);
  addTorch(106, 51, 'torch', 4);

  // Full-width Poison-Dart Choke (trapZone 96)
  fillRect(100, 39, 102, 45, 'warren_floor', 'deep_warrens');
  for (let y = 40; y <= 44; y++) {
    setTile(99, y, 'arrow_slit_wall', 'deep_warrens');
    setTile(103, y, 'arrow_slit_wall', 'deep_warrens');
  }
  for (let x = 100; x <= 102; x++) {
    setTile(x, 40, 'spike_trap', 'deep_warrens', { label: 'Шипы катакомб' });
    setTile(x, 41, 'pressure_plate', 'deep_warrens', { trapZone: 96, label: 'Плита катакомб (ядовитые дротики)' });
    setTile(x, 42, 'poison_vent', 'deep_warrens', { label: 'Ядовитая отдушина катакомб' });
    setTile(x, 43, 'pressure_plate', 'deep_warrens', { trapZone: 96, label: 'Плита катакомб (ядовитые дротики)' });
  }
  addTorch(101, 42, 'torch', 4);

  // Upper Catacombs Burial Crypt
  fillRect(95, 28, 108, 38, 'warren_floor', 'deep_warrens');
  setTile(98, 31, 'pillar', 'deep_warrens');
  setTile(105, 31, 'pillar', 'deep_warrens');
  setTile(98, 35, 'pillar', 'deep_warrens');
  setTile(105, 35, 'pillar', 'deep_warrens');
  setTile(101, 33, 'rubble', 'deep_warrens');
  setTile(106, 36, 'rubble', 'deep_warrens');
  setTile(96, 29, 'crate', 'deep_warrens', { lootSeed: 502, label: 'Древний саркофаг' });
  setTile(107, 29, 'crate', 'deep_warrens', { lootSeed: 503, label: 'Забытый тайник' });
  addTorch(96, 33, 'torch', 5);
  addTorch(107, 33, 'torch', 5);
  addTorch(101, 29, 'torch', 5);
  addTorch(101, 37, 'torch', 4);

  // Reliquary chamber north of Upper Crypt (framed wooden door)
  setTile(101, 27, 'door_wood', 'deep_warrens', { label: 'Дверь усыпальницы' });
  fillRect(99, 23, 104, 26, 'warren_floor', 'deep_warrens');
  setTile(102, 24, 'crate', 'deep_warrens', { lootSeed: 504, label: 'Реликварий катакомб' });
  addTorch(101, 25, 'mural', 5);

  // =========================================================================
  // LIVING PATROLLING MONSTERS
  // =========================================================================
  const monsters: MonsterEntity[] = [
    // Village Training Dummy
    makeMonster('dummy_1', 'training_dummy', 7, 62, 'village', difficulty),

    // Sector I patrolling Big Rats
    makeMonster('rat_outer_1', 'big_rat', 25, 50, 'outer_corridors', difficulty, [
      { x: 23, y: 50 },
      { x: 31, y: 50 },
    ]),
    makeMonster('rat_outer_2', 'big_rat', 37, 45, 'outer_corridors', difficulty, [
      { x: 33, y: 46 },
      { x: 42, y: 46 },
    ]),
    makeMonster('rat_outer_3', 'big_rat', 40, 38, 'outer_corridors', difficulty, [
      { x: 37, y: 35 },
      { x: 44, y: 38 },
    ]),
    makeMonster('rat_east_hall', 'big_rat', 51, 46, 'outer_corridors', difficulty, [
      { x: 47, y: 46 },
      { x: 56, y: 46 },
    ]),

    // Sector II Storerooms rats
    makeMonster('rat_store_1', 'big_rat', 64, 48, 'storerooms', difficulty, [
      { x: 60, y: 48 },
      { x: 69, y: 48 },
    ]),
    makeMonster('rat_store_2', 'big_rat', 60, 43, 'storerooms', difficulty, [
      { x: 60, y: 43 },
      { x: 63, y: 43 },
    ]),
    makeMonster('rat_store_3', 'big_rat', 61, 54, 'storerooms', difficulty, [
      { x: 61, y: 54 },
      { x: 65, y: 54 },
    ]),

    // Sector IV Deep Warrens / Nest (tougher packs + Mature Rats!)
    makeMonster('rat_warren_1', 'big_rat', 15, 35, 'deep_warrens', difficulty, [
      { x: 12, y: 32 },
      { x: 21, y: 39 },
    ]),
    makeMonster('rat_warren_2', 'mature_rat', 17, 32, 'deep_warrens', difficulty, [
      { x: 12, y: 38 },
      { x: 21, y: 31 },
    ]),
    makeMonster('rat_warren_3', 'big_rat', 13, 23, 'deep_warrens', difficulty, [
      { x: 13, y: 19 },
      { x: 13, y: 27 },
    ]),
    // Rat Den Cluster #2: Upper Nest near Ancient Mural (alpha + plague + 2× mature)
    makeMonster('rat_warren_4', 'alpha_rat', 16, 13, 'deep_warrens', difficulty, [
      { x: 11, y: 14 },
      { x: 20, y: 12 },
    ]),
    makeMonster('rat_warren_5', 'plague_rat', 14, 15, 'deep_warrens', difficulty, [
      { x: 11, y: 11 },
      { x: 19, y: 16 },
    ]),
    makeMonster('rat_warren_6', 'mature_rat', 19, 13, 'deep_warrens', difficulty, [
      { x: 15, y: 11 },
      { x: 21, y: 14 },
    ]),
    makeMonster('rat_warren_7', 'mature_rat', 12, 16, 'deep_warrens', difficulty, [
      { x: 7, y: 16 },
      { x: 17, y: 17 },
    ]),

    // Boss Hall guard rat
    makeMonster('rat_boss_path', 'armored_rat', 56, 26, 'outer_corridors', difficulty, [
      { x: 56, y: 21 },
      { x: 56, y: 32 },
    ]),

    // Wing A: «Забытая караулка» patrolling rats
    makeMonster('rat_guard_1', 'big_rat', 39, 62, 'outer_corridors', difficulty, [
      { x: 35, y: 62 },
      { x: 43, y: 62 },
    ]),
    makeMonster('rat_guard_2', 'big_rat', 39, 68, 'outer_corridors', difficulty, [
      { x: 35, y: 68 },
      { x: 43, y: 68 },
    ]),
    makeMonster('rat_armory', 'mature_rat', 40, 76, 'outer_corridors', difficulty, [
      { x: 36, y: 76 },
      { x: 43, y: 74 },
    ]),
    // Rat Den Cluster #1: East Guard Chamber (armored + plague + 2× big_rat)
    makeMonster('rat_guard_east_1', 'armored_rat', 63, 63, 'storerooms', difficulty, [
      { x: 58, y: 63 },
      { x: 69, y: 63 },
    ]),
    makeMonster('rat_guard_east_2', 'plague_rat', 63, 67, 'storerooms', difficulty, [
      { x: 58, y: 67 },
      { x: 69, y: 67 },
    ]),
    makeMonster('rat_guard_east_3', 'big_rat', 61, 60, 'storerooms', difficulty, [
      { x: 58, y: 60 },
      { x: 68, y: 60 },
    ]),
    makeMonster('rat_guard_east_4', 'big_rat', 65, 69, 'storerooms', difficulty, [
      { x: 59, y: 69 },
      { x: 69, y: 69 },
    ]),

    // Wing B: «Восточные катакомбы» patrolling rats
    makeMonster('rat_tunnel', 'big_rat', 84, 65, 'deep_warrens', difficulty, [
      { x: 77, y: 65 },
      { x: 94, y: 65 },
    ]),
    makeMonster('rat_cata_low_1', 'big_rat', 101, 50, 'deep_warrens', difficulty, [
      { x: 96, y: 50 },
      { x: 106, y: 50 },
    ]),
    makeMonster('rat_cata_low_2', 'mature_rat', 101, 54, 'deep_warrens', difficulty, [
      { x: 97, y: 54 },
      { x: 106, y: 54 },
    ]),
    // Rat Den Cluster #3: Upper Catacombs guarding the Reliquary (alpha + armored + plague + mature)
    makeMonster('rat_cata_up_1', 'armored_rat', 101, 35, 'deep_warrens', difficulty, [
      { x: 96, y: 34 },
      { x: 106, y: 34 },
    ]),
    makeMonster('rat_cata_up_2', 'alpha_rat', 101, 29, 'deep_warrens', difficulty, [
      { x: 98, y: 29 },
      { x: 104, y: 29 },
    ]),
    makeMonster('rat_cata_up_3', 'plague_rat', 102, 32, 'deep_warrens', difficulty, [
      { x: 96, y: 32 },
      { x: 107, y: 32 },
    ]),
    makeMonster('rat_cata_up_4', 'mature_rat', 100, 37, 'deep_warrens', difficulty, [
      { x: 96, y: 37 },
      { x: 105, y: 37 },
    ]),

    // Sector V: GIANT RAT BOSS!
    makeMonster('boss_giant_rat', 'giant_rat_boss', 80, 18, 'boss_arena', difficulty),
  ];

  // =========================================================================
  // NPCs (Mode-dependent!)
  // =========================================================================
  const diff = DIFFICULTIES[difficulty];
  const npcs: NpcEntity[] = [
    {
      id: 'broken_man',
      name: 'Сломанный человек',
      title: 'Привратник Лабиринта',
      x: 16,
      y: 58,
      spriteKey: 'broken_man',
      visible: true,
      disposition: diff.livingNpcs ? 0 : 30,
      flags: { introduced: false, gaveGear: false, gaveWrist: false },
    },
    {
      id: 'lost_king_dwarf',
      name: 'Потерянный король',
      title: 'Гном-торговец',
      x: FLOOR1_LANDMARKS.shopDwarfPos.x,
      y: FLOOR1_LANDMARKS.shopDwarfPos.y,
      spriteKey: 'dwarf_king',
      visible: true,
      disposition: diff.livingNpcs ? -10 : 40,
      flags: { introduced: false, trialAsked: false, rewarded: false, floor2Moved: false },
    },
    {
      id: 'ainshar',
      name: 'Айнцхар',
      title: 'Искатель Божественного',
      x: 47,
      y: 10,
      spriteKey: 'ainshar',
      visible: false, // Arrives at Life Spring on True Mode after player discovers it
      disposition: 0,
      flags: { trialDone: false, passed: false, gaveTechnique: false, sparDone: false, toldLevinenof: false, departed: false },
    },
    {
      id: 'ancient_stele',
      name: 'Древняя стела',
      title: 'Древний памятный камень',
      x: 47,
      y: 10,
      spriteKey: 'stele',
      visible: !diff.ainsharPresent,
      disposition: 0,
      flags: {},
    },
  ];

  // =========================================================================
  // DETERMINISTIC ENVIRONMENTAL DECOR (no Math.random())
  // =========================================================================
  const hashCoord = (x: number, y: number, salt = 0): number => {
    let h = Math.imul(x * 374761393 + y * 668265263 + salt * 1442695041, 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) % 1000;
  };
  const blockedDecor = new Set<string>();
  const blockPt = (x: number, y: number) => blockedDecor.add(`${x},${y}`);
  blockPt(FLOOR1_LANDMARKS.villageSpawn.x, FLOOR1_LANDMARKS.villageSpawn.y);
  blockPt(FLOOR1_LANDMARKS.dummyPos.x, FLOOR1_LANDMARKS.dummyPos.y);
  blockPt(FLOOR1_LANDMARKS.boardPostPos.x, FLOOR1_LANDMARKS.boardPostPos.y);
  blockPt(FLOOR1_LANDMARKS.gatekeeperPos.x, FLOOR1_LANDMARKS.gatekeeperPos.y);
  blockPt(FLOOR1_LANDMARKS.caveMouthPos.x, FLOOR1_LANDMARKS.caveMouthPos.y);
  blockPt(FLOOR1_LANDMARKS.shopDwarfPos.x, FLOOR1_LANDMARKS.shopDwarfPos.y);
  blockPt(FLOOR1_LANDMARKS.ainsharPos.x, FLOOR1_LANDMARKS.ainsharPos.y);
  blockPt(FLOOR1_LANDMARKS.stairsDownPos.x, FLOOR1_LANDMARKS.stairsDownPos.y);
  blockPt(FLOOR1_LANDMARKS.floor2DwarfPos.x, FLOOR1_LANDMARKS.floor2DwarfPos.y);
  blockPt(59, 50);
  blockPt(63, 59);
  blockPt(33, 43);
  blockPt(43, 61);
  blockPt(105, 48);
  for (const n of npcs) blockPt(n.x, n.y);
  for (const m of monsters) blockPt(m.x, m.y);

  // Hand-placed barrels by village cottages, tavern, smithy & well
  const villageBarrels: Array<[number, number]> = [
    [9, 67],
    [8, 66],
    [7, 59],
    [19, 67],
    [22, 68],
    [25, 68],
    [14, 70],
    [10, 75],
    [21, 74],
    [26, 76],
    [15, 76],
  ];
  for (const [bx, by] of villageBarrels) {
    const bt = tiles[by]?.[bx];
    if (bt && bt.walkable && !bt.decor && !blockedDecor.has(`${bx},${by}`)) {
      bt.decor = 'barrel';
    }
  }

  const isDecorEligibleF1 = (x: number, y: number): boolean => {
    const t = tiles[y]![x]!;
    if (!t.walkable || t.decor || t.noteText || blockedDecor.has(`${x},${y}`)) return false;
    if (
      t.kind !== 'grass' &&
      t.kind !== 'cobble' &&
      t.kind !== 'dirt_path' &&
      t.kind !== 'stone_floor' &&
      t.kind !== 'moss_floor' &&
      t.kind !== 'warren_floor'
    ) {
      return false;
    }
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      const nb = tiles[y + dy]?.[x + dx];
      if (!nb) continue;
      if (
        nb.kind.startsWith('door_') ||
        nb.kind === 'stairs_down' ||
        nb.kind === 'cave_mouth' ||
        nb.kind === 'pressure_plate' ||
        nb.kind === 'spike_trap' ||
        nb.kind === 'poison_vent' ||
        nb.kind === 'flame_jet' ||
        nb.kind === 'snare_trap'
      ) {
        return false;
      }
    }
    return true;
  };

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (!isDecorEligibleF1(x, y)) continue;
      const t = tiles[y]![x]!;
      const r = hashCoord(x, y, 101);
      if (t.sector === 'village') {
        if (t.kind === 'grass' && r < 140) {
          t.decor = r < 95 ? 'flowers' : 'moss_patch';
        }
      } else if (t.sector === 'life_spring') {
        if (t.kind === 'grass' && r < 120) {
          t.decor = r < 70 ? 'flowers' : 'moss_patch';
        }
      } else if (t.sector === 'outer_corridors' || t.sector === 'storerooms' || t.sector === 'shop') {
        if (r < 115) {
          const pick: readonly TileDecorKind[] = ['moss_patch', 'cracks', 'rubble_small', 'barrel'];
          // Prefer barrels near walls/crates
          const nearWall =
            !tiles[y - 1]?.[x]?.walkable ||
            !tiles[y + 1]?.[x]?.walkable ||
            !tiles[y]?.[x - 1]?.walkable ||
            !tiles[y]?.[x + 1]?.walkable;
          if (r >= 92 && nearWall) {
            t.decor = 'barrel';
          } else {
            t.decor = pick[hashCoord(x, y, 211) % 3]!;
          }
        }
      } else if (
        t.sector === 'deep_warrens' ||
        t.sector === 'long_corridor' ||
        t.sector === 'boss_arena' ||
        t.sector === 'boss_antechamber'
      ) {
        if (r < 125) {
          const pick: readonly TileDecorKind[] = ['bones', 'cracks', 'rubble_small', 'moss_patch'];
          t.decor = pick[hashCoord(x, y, 307) % pick.length]!;
        }
      }
    }
  }

  return { tiles, lights, monsters, npcs };
}
