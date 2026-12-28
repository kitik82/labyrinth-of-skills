import { DIFFICULTIES } from '../difficulty.ts';
import { MONSTERS } from '../monsters.ts';
import type {
  DifficultyId,
  FloorTile,
  MapLight,
  MonsterEntity,
  NpcEntity,
  SectorId,
  TileKind,
} from '../../core/types/index.ts';
import { tileDefaults } from '../../core/world/grid.ts';

export const FLOOR1_WIDTH = 96;
export const FLOOR1_HEIGHT = 76;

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
  // SECTOR 0: STARTER VILLAGE (SW: x 2..20, y 57..72)
  // =========================================================================
  // Lush dark-medieval meadow clearing
  fillRect(2, 57, 20, 72, 'grass', 'village');

  // Warm packed-earth lanes radiating from the central plaza
  fillRect(14, 57, 17, 62, 'dirt_path', 'village'); // path north to Gatekeeper & Cave Mouth
  fillRect(7, 62, 9, 65, 'dirt_path', 'village');   // path west to Training Yard
  fillRect(9, 66, 13, 70, 'dirt_path', 'village');  // southern village lane

  // Calm weathered cobblestone central plaza around the well
  fillRect(9, 62, 14, 66, 'cobble', 'village');

  // Cohesive multi-tile pitched-roof cottages (SW, SE, NW)
  fillRect(4, 67, 8, 69, 'house_wall', 'village');   // SW cottage (5x3)
  fillRect(14, 67, 18, 69, 'house_wall', 'village'); // SE cottage (5x3)
  fillRect(4, 58, 6, 59, 'house_wall', 'village');   // NW cottage (3x2)

  // Training yard timber fence
  for (let x = 5; x <= 8; x++) setTile(x, 60, 'fence', 'village');
  for (let y = 61; y <= 64; y++) setTile(5, y, 'fence', 'village');

  // Lush oak & pine trees framing the village perimeter (buffer walls stay clear!)
  const villageTrees: Array<[number, number, number]> = [
    [2, 57, 0], [3, 57, 1], [7, 57, 1], [9, 57, 0], [11, 57, 1], [13, 57, 0],
    [19, 57, 0], [20, 58, 1], [2, 60, 0], [3, 62, 1], [2, 64, 0], [3, 66, 1],
    [2, 69, 0], [2, 71, 1], [4, 71, 0], [6, 72, 1], [15, 71, 0], [18, 72, 1],
    [19, 61, 1], [20, 63, 0], [19, 65, 1], [20, 68, 0], [19, 70, 1],
  ];
  for (const [tx, ty, tv] of villageTrees) {
    setTile(tx, ty, 'tree', 'village', { variant: tv });
  }

  // Soft bushes tucked along cottage sides, fences & forest edge
  const villageBushes: Array<[number, number, number]> = [
    [8, 58, 0], [10, 58, 1], [12, 58, 0], [18, 59, 1],
    [4, 65, 0], [18, 62, 1], [18, 64, 0], [8, 70, 1],
    [14, 70, 0], [19, 60, 0], [3, 69, 1], [17, 65, 0],
  ];
  for (const [bx, by, bv] of villageBushes) {
    setTile(bx, by, 'bush', 'village', { variant: bv });
  }

  // Warm wrought-iron village lamp posts
  setTile(9, 62, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(14, 66, 'lantern', 'village', { label: 'Уличный фонарь' });
  setTile(15, 59, 'lantern', 'village', { label: 'Уличный фонарь' });

  // Central well
  setTile(11, 64, 'well', 'village', { label: 'Деревенский колодец' });
  // Community Board Post
  setTile(14, 63, 'board_post', 'village', { label: 'Доска Сообщества' });
  // Cave mouth connecting Village -> Sector I
  setTile(16, 56, 'cave_mouth', 'village', { label: 'Вход в Лабиринт' });
  setTile(16, 55, 'stone_floor', 'outer_corridors');
  setTile(16, 54, 'stone_floor', 'outer_corridors');
  addTorch(9, 62, 'village', 7);
  addTorch(14, 66, 'village', 7);
  addTorch(15, 59, 'village', 7);
  addTorch(11, 64, 'village', 6);

  // =========================================================================
  // SECTOR I: OUTER CORRIDORS & DWARF SHOP (South-Central: x 14..52, y 42..62)
  // =========================================================================
  // Entry hall from cave mouth
  fillRect(14, 48, 21, 53, 'stone_floor', 'outer_corridors', true);
  addTorch(17, 50);

  // Dwarf Shop Safe Zone (studio-sized alcove connected by short corridor)
  fillRect(22, 55, 29, 60, 'stone_floor', 'shop');
  fillRect(21, 52, 23, 54, 'stone_floor', 'outer_corridors'); // corridor to shop
  setTile(23, 55, 'door_wood', 'shop', { label: 'Дверь лавки' });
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
  addTorch(37, 46);
  addTorch(32, 42);

  // Open dangerous crossroads hub (connects North -> Long Corridor, East -> Storerooms, West -> Warrens)
  fillRect(36, 33, 45, 40, 'stone_floor', 'outer_corridors', true);
  addTorch(40, 36);

  // Passage East from Hall -> Storerooms
  fillRect(45, 45, 58, 47, 'stone_floor', 'outer_corridors', true);
  // Shortcut door from Storerooms back to Sector I (initially closed iron shortcut)
  fillRect(45, 49, 58, 51, 'stone_floor', 'outer_corridors', true);
  setTile(54, 50, 'door_shortcut', 'outer_corridors', { label: 'Короткий путь (кладовые)' });

  // =========================================================================
  // SECTOR II: EASTERN STOREROOMS & SECRET ARROW CORRIDOR (x 58..92, y 35..60)
  // =========================================================================
  fillRect(58, 41, 71, 55, 'stone_floor', 'storerooms', true);
  fillRect(62, 44, 67, 46, 'wall', 'storerooms');
  fillRect(62, 50, 67, 52, 'wall', 'storerooms');
  setTile(59, 42, 'crate', 'storerooms', { lootSeed: 101, label: 'Старый ящик' });
  setTile(60, 42, 'crate', 'storerooms', { lootSeed: 102, label: 'Ящик припасов' });
  setTile(69, 42, 'crate', 'storerooms', { lootSeed: 103, label: 'Складской ящик' });
  setTile(69, 54, 'crate', 'storerooms', { lootSeed: 104, label: 'Деревянный ящик' });
  setTile(60, 54, 'crate', 'storerooms', { lootSeed: 105, label: 'Разбитый ящик' });
  setTile(68, 48, 'pressure_plate', 'storerooms', { trapZone: 99, label: 'Старая плита' });
  addTorch(64, 48);
  addTorch(60, 44);

  // Empty dead-end room hiding the Secret Brick!
  fillRect(72, 50, 74, 52, 'stone_floor', 'storerooms');
  fillRect(75, 49, 77, 55, 'stone_floor', 'storerooms');
  // Displaced secret brick on the eastern wall (x=78, y=54)
  setTile(78, 54, 'secret_wall', 'storerooms', { label: 'Странная кладка' });
  // Small hint rubble nearby
  setTile(77, 50, 'rubble', 'storerooms');
  addTorch(76, 51, 'torch', 4);

  // SECRET ROOM: 3×14 Vertical Arrow Trap Corridor (x 79..81, y 39..54) -> Treasure alcove (x 82..90, y 39..42)
  fillRect(79, 53, 81, 55, 'stone_floor', 'secret_corridor');
  fillRect(79, 39, 81, 52, 'stone_floor', 'secret_corridor');
  // Arrow slit walls lining left side of secret corridor
  for (let y = 41; y <= 52; y++) {
    setTile(78, y, 'arrow_slit_wall', 'secret_corridor');
    setTile(82, y, 'arrow_slit_wall', 'secret_corridor');
  }
  // 4 progressive pressure plate zones (1 -> 5 -> 9 -> 15 arrows!)
  setTile(80, 51, 'pressure_plate', 'secret_corridor', { trapZone: 1, label: 'Нажимная плита (1 стрела)' });
  setTile(80, 48, 'pressure_plate', 'secret_corridor', { trapZone: 2, label: 'Нажимная плита (5 стрел)' });
  setTile(80, 45, 'pressure_plate', 'secret_corridor', { trapZone: 3, label: 'Нажимная плита (9 стрел)' });
  setTile(80, 42, 'pressure_plate', 'secret_corridor', { trapZone: 4, label: 'Нажимная плита (15 стрел)' });
  // Treasure room at north end
  fillRect(82, 39, 90, 42, 'stone_floor', 'secret_corridor');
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

  // Life Spring Safe Zone (square oasis with warm sand & turquoise glowing water)
  fillRect(35, 6, 49, 18, 'sand', 'life_spring');
  // Entrance threshold
  fillRect(40, 17, 42, 19, 'stone_floor', 'life_spring');
  // Turquoise water pool in center (waist-deep + deep-dive center)
  fillRect(39, 10, 45, 14, 'water_shallow', 'life_spring');
  setTile(42, 12, 'water_deep', 'life_spring', { label: 'Глубина Источника (нырнуть)' });
  setTile(43, 12, 'water_deep', 'life_spring', { label: 'Глубина Источника (нырнуть)' });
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
  // Pre-boss alcove
  fillRect(58, 18, 64, 23, 'stone_floor', 'boss_antechamber');
  setTile(60, 19, 'crate', 'boss_antechamber', { lootSeed: 301, label: 'Забытый ранец' });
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
    makeMonster('rat_store_2', 'big_rat', 67, 43, 'storerooms', difficulty, [
      { x: 61, y: 43 },
      { x: 69, y: 43 },
    ]),
    makeMonster('rat_store_3', 'big_rat', 66, 53, 'storerooms', difficulty, [
      { x: 61, y: 53 },
      { x: 69, y: 53 },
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
    makeMonster('rat_warren_4', 'mature_rat', 16, 13, 'deep_warrens', difficulty, [
      { x: 11, y: 14 },
      { x: 20, y: 12 },
    ]),
    makeMonster('rat_warren_5', 'big_rat', 14, 15, 'deep_warrens', difficulty, [
      { x: 11, y: 11 },
      { x: 19, y: 16 },
    ]),

    // Boss Hall guard rat
    makeMonster('rat_boss_path', 'mature_rat', 56, 26, 'outer_corridors', difficulty, [
      { x: 56, y: 21 },
      { x: 56, y: 32 },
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
      x: 26,
      y: 57,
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

  return { tiles, lights, monsters, npcs };
}
