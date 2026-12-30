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

export const FLOOR2_WIDTH = 116;
export const FLOOR2_HEIGHT = 88;

export interface Floor2Landmarks {
  spawnPos: { x: number; y: number };
  anvilPos: { x: number; y: number };
  blacksmithCampPos: { x: number; y: number };
  cagePos: { x: number; y: number };
  blacksmithCagePos: { x: number; y: number };
  miasmaChestPos: { x: number; y: number };
  altarPos: { x: number; y: number };
  altarArenaRect: { x1: number; y1: number; x2: number; y2: number };
  secretBrickPos: { x: number; y: number };
  secretChestPos: { x: number; y: number };
  bossDoorPos: Array<{ x: number; y: number }>;
  bossSpawnPos: { x: number; y: number };
  bossArenaRect: { x1: number; y1: number; x2: number; y2: number };
  stairsDownPos: { x: number; y: number };
}

export const FLOOR2_LANDMARKS: Floor2Landmarks = {
  spawnPos: { x: 10, y: 74 },
  anvilPos: { x: 14, y: 71 },
  blacksmithCampPos: { x: 13, y: 71 },
  cagePos: { x: 58, y: 44 },
  blacksmithCagePos: { x: 58, y: 42 },
  miasmaChestPos: { x: 10, y: 36 },
  altarPos: { x: 92, y: 68 },
  altarArenaRect: { x1: 80, y1: 58, x2: 104, y2: 78 },
  secretBrickPos: { x: 17, y: 17 },
  secretChestPos: { x: 7, y: 17 },
  bossDoorPos: [
    { x: 69, y: 17 },
    { x: 69, y: 18 },
  ],
  bossSpawnPos: { x: 90, y: 18 },
  bossArenaRect: { x1: 70, y1: 8, x2: 100, y2: 28 },
  stairsDownPos: { x: 107, y: 18 },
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
    role: def.role,
  };
}

export function buildFloor2(difficulty: DifficultyId): {
  tiles: FloorTile[][];
  lights: MapLight[];
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
} {
  const W = FLOOR2_WIDTH;
  const H = FLOOR2_HEIGHT;
  const tiles: FloorTile[][] = [];
  const lights: MapLight[] = [];

  for (let y = 0; y < H; y++) {
    const row: FloorTile[] = [];
    for (let x = 0; x < W; x++) {
      const def = tileDefaults('wall');
      row.push({
        kind: 'wall',
        variant: (x * 11 + y * 7) % 4,
        sector: 'goblin_mines',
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
      // Every iron/wood door on Floor 2 starts CLOSED until the player opens it.
      t.walkable = extra.walkable ?? false;
      t.transparent = extra.transparent ?? false;
    } else {
      t.walkable = extra.walkable ?? def.walkable;
      t.transparent = extra.transparent ?? def.transparent;
    }
    if (extra.label !== undefined) t.label = extra.label;
    if (extra.noteTitle !== undefined) t.noteTitle = extra.noteTitle;
    if (extra.noteText !== undefined) t.noteText = extra.noteText;
    if (extra.trapZone !== undefined) t.trapZone = extra.trapZone;
    if (extra.lootSeed !== undefined) t.lootSeed = extra.lootSeed;
    if (extra.variant !== undefined) t.variant = extra.variant;
    if (extra.decor !== undefined) t.decor = extra.decor;
    if (extra.hp !== undefined) t.hp = extra.hp;
    if (extra.leverTarget !== undefined) t.leverTarget = extra.leverTarget;
  };

  const fillRect = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    kind: TileKind,
    sector: SectorId,
    mosaicKind?: TileKind
  ) => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const k = mosaicKind && (x * 13 + y * 5) % 4 === 0 ? mosaicKind : kind;
        setTile(x, y, k, sector);
      }
    }
  };

  const addLight = (x: number, y: number, color: MapLight['color'] = 'brazier', radius = 6) => {
    lights.push({ x, y, radius, color });
  };

  // =========================================================================
  // SECTOR 1: f2_entry_camp (SW Safe Zone: x 4..18, y 68..81)
  // =========================================================================
  fillRect(4, 68, 18, 81, 'mine_floor', 'f2_entry_camp', 'stone_floor');
  // Camp workshop stone pad near anvil
  fillRect(12, 70, 16, 73, 'stone_floor', 'f2_entry_camp');
  setTile(14, 71, 'anvil', 'f2_entry_camp', { label: 'Наковальня кузнеца' });
  setTile(9, 72, 'brazier_lit', 'f2_entry_camp', { label: 'Горящая жаровня' });
  setTile(15, 76, 'brazier_lit', 'f2_entry_camp', { label: 'Горящая жаровня' });
  addLight(9, 72, 'brazier', 7);
  addLight(15, 76, 'brazier', 6);
  addLight(14, 71, 'torch', 5);

  setTile(5, 80, 'crate', 'f2_entry_camp', { lootSeed: 601, label: 'Ящик стоянки' });
  setTile(6, 80, 'crate', 'f2_entry_camp', { lootSeed: 602, label: 'Припасы разведчиков' });
  setTile(5, 69, 'rubble', 'f2_entry_camp');
  setTile(12, 75, 'stone_floor', 'f2_entry_camp', {
    noteTitle: 'Журнал спуска: 2-й этаж',
    noteText:
      '«Остерегайся рога гоблинов-барабанщиков — он сзывает всю стаю. На западе тянет ядовитыми миазмами: без противоядий и огня туда не суйся. В центральном логове держат пленного кузнеца — освободи его, и наковальня оживёт.»',
  });

  // East framed exit into goblin_mines (single closed door at y=74 aligned with spawn)
  fillRect(19, 73, 24, 74, 'mine_floor', 'goblin_mines');
  setTile(20, 73, 'wall', 'goblin_mines');
  setTile(20, 74, 'door_wood', 'goblin_mines', { label: 'Дверь в Рудники Охры' });

  // =========================================================================
  // SECTOR 2: goblin_mines (Lower-West & South-Central ochre shafts)
  // =========================================================================
  // West Shaft (x 25..41, y 62..78)
  fillRect(25, 62, 41, 78, 'mine_floor', 'goblin_mines', 'ash_floor');
  fillRect(31, 68, 35, 72, 'wall', 'goblin_mines'); // central ore pillar
  setTile(28, 66, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(28, 74, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(38, 66, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(38, 74, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(30, 69, 'oil_barrel', 'goblin_mines', { label: 'Бочка с маслом' });
  setTile(29, 71, 'brazier_unlit', 'goblin_mines', { label: 'Потухшая жаровня [E]' });
  setTile(37, 65, 'brazier_unlit', 'goblin_mines', { label: 'Потухшая жаровня [E]' });
  setTile(30, 64, 'spike_trap', 'goblin_mines', { label: 'Шипы рудников' });
  setTile(36, 76, 'spike_trap', 'goblin_mines', { label: 'Шипы рудников' });
  setTile(33, 75, 'snare_trap', 'goblin_mines', { label: 'Охотничий капкан' });
  setTile(26, 77, 'crate', 'goblin_mines', { lootSeed: 603, label: 'Шахтёрский ящик' });
  setTile(26, 63, 'crate', 'goblin_mines', { lootSeed: 604, label: 'Ящик с охрой' });
  setTile(27, 73, 'mine_floor', 'goblin_mines', {
    noteTitle: 'Обгорелая табличка',
    noteText: '«Зажигай потухшие жаровни [E] — свет режет тьму штолен и не даёт застрельщикам бить из тени.»',
  });
  addLight(25, 73, 'torch', 5);
  addLight(39, 70, 'torch', 5);

  // Connecting cross-shaft (x 42..47, y 66..74) with N/S framed single closed iron door
  fillRect(42, 66, 47, 74, 'mine_floor', 'goblin_mines');
  for (let y = 66; y <= 68; y++) setTile(44, y, 'wall', 'goblin_mines');
  for (let y = 70; y <= 74; y++) setTile(44, y, 'wall', 'goblin_mines');
  setTile(44, 69, 'door_iron', 'goblin_mines', { label: 'Шахтная решётчатая дверь' });
  setTile(43, 68, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(43, 70, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });

  // East Shaft (x 48..64, y 56..79)
  fillRect(48, 56, 64, 79, 'mine_floor', 'goblin_mines', 'ash_floor');
  fillRect(54, 62, 57, 65, 'wall', 'goblin_mines'); // north ore pillar
  fillRect(54, 71, 57, 74, 'wall', 'goblin_mines'); // south ore pillar
  setTile(50, 68, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(51, 68, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(60, 64, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(60, 72, 'goblin_barricade', 'goblin_mines', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(58, 63, 'oil_barrel', 'goblin_mines', { label: 'Бочка с маслом' });
  setTile(52, 60, 'brazier_unlit', 'goblin_mines', { label: 'Потухшая жаровня [E]' });
  setTile(59, 68, 'brazier_unlit', 'goblin_mines', { label: 'Потухшая жаровня [E]' });
  setTile(63, 65, 'brazier_unlit', 'goblin_mines', { label: 'Потухшая жаровня [E]' });
  setTile(51, 63, 'spike_trap', 'goblin_mines', { label: 'Шипы рудников' });
  setTile(58, 76, 'spike_trap', 'goblin_mines', { label: 'Шипы рудников' });
  setTile(55, 68, 'snare_trap', 'goblin_mines', { label: 'Капкан у завала' });
  setTile(63, 78, 'crate', 'goblin_mines', { lootSeed: 605, label: 'Разбитый ящик обоза' });
  setTile(49, 57, 'crate', 'goblin_mines', { lootSeed: 606, label: 'Узловой ящик рудника' });
  addLight(51, 69, 'torch', 5);
  addLight(62, 68, 'torch', 5);

  // NW framed passage: goblin_mines -> miasma_drift (single closed door)
  fillRect(27, 55, 28, 61, 'mine_floor', 'goblin_mines');
  setTile(27, 59, 'door_wood', 'goblin_mines', { label: 'Дверь к Ядовитому штреку' });
  setTile(28, 59, 'wall', 'goblin_mines');

  // N framed passage: goblin_mines -> goblin_warrens (single closed door)
  fillRect(56, 50, 57, 55, 'mine_floor', 'goblin_mines');
  setTile(56, 54, 'door_iron', 'goblin_mines', { label: 'Железная дверь в Логово' });
  setTile(57, 54, 'wall', 'goblin_mines');

  // E framed passage: goblin_mines -> lakiratas_altar (single closed door)
  fillRect(65, 67, 74, 68, 'mine_floor', 'goblin_mines');
  fillRect(75, 67, 79, 68, 'obsidian_floor', 'lakiratas_altar');
  setTile(72, 67, 'door_iron', 'goblin_mines', { label: 'Дверь к Алтарю Лакиратаса' });
  setTile(72, 68, 'wall', 'goblin_mines');

  // =========================================================================
  // SECTOR 3: miasma_drift (West dark toxic drift: x 6..30, y 33..54)
  // =========================================================================
  fillRect(6, 33, 30, 54, 'ash_floor', 'miasma_drift', 'mine_floor');
  fillRect(15, 41, 18, 44, 'wall', 'miasma_drift');
  fillRect(22, 47, 25, 49, 'wall', 'miasma_drift');

  // Miasma gas pockets (edges remain passable for cautious routing)
  fillRect(9, 39, 13, 45, 'miasma_tile', 'miasma_drift');
  setTile(14, 42, 'miasma_tile', 'miasma_drift');
  setTile(11, 42, 'poison_vent', 'miasma_drift', { label: 'Ядовитая расщелина' });
  setTile(13, 45, 'poison_vent', 'miasma_drift', { label: 'Ядовитая расщелина' });

  fillRect(20, 50, 24, 53, 'miasma_tile', 'miasma_drift');
  setTile(22, 51, 'poison_vent', 'miasma_drift', { label: 'Ядовитая расщелина' });

  fillRect(15, 35, 20, 38, 'miasma_tile', 'miasma_drift');
  setTile(18, 36, 'poison_vent', 'miasma_drift', { label: 'Ядовитая расщелина' });

  addLight(11, 42, 'miasma', 5);
  addLight(22, 51, 'miasma', 4);
  addLight(18, 36, 'miasma', 4);

  setTile(8, 48, 'brazier_unlit', 'miasma_drift', { label: 'Потухшая жаровня [E]' });
  setTile(12, 34, 'brazier_unlit', 'miasma_drift', { label: 'Потухшая жаровня [E]' });
  setTile(26, 42, 'brazier_unlit', 'miasma_drift', { label: 'Потухшая жаровня [E]' });
  setTile(7, 52, 'crate', 'miasma_drift', { lootSeed: 607, label: 'Заброшенный ранец' });
  setTile(10, 36, 'chest_closed', 'miasma_drift', { label: 'Сундук среди миазм' });
  setTile(9, 35, 'ash_floor', 'miasma_drift', {
    noteTitle: 'Надпись углём',
    noteText: '«Дым жжёт лёгкие — не задерживайся в зелёном тумане и держи под рукой противоядия.»',
  });

  // E framed passage: miasma_drift -> goblin_warrens (single closed door)
  fillRect(31, 42, 39, 43, 'mine_floor', 'goblin_warrens');
  setTile(35, 42, 'door_wood', 'goblin_warrens', { label: 'Дверь в Центральное логово' });
  setTile(35, 43, 'wall', 'goblin_warrens');

  // N framed passage: miasma_drift -> buried_crypt (single closed door)
  fillRect(23, 28, 24, 32, 'ash_floor', 'buried_crypt');
  setTile(23, 30, 'door_iron', 'buried_crypt', { label: 'Решётка Осквернённого склепа' });
  setTile(24, 30, 'wall', 'buried_crypt');

  // =========================================================================
  // SECTOR 4: goblin_warrens (Central hub: x 40..76, y 33..49)
  // =========================================================================
  fillRect(40, 33, 76, 49, 'mine_floor', 'goblin_warrens', 'ash_floor');
  // Cavern rib walls creating distinct tactical bays
  fillRect(44, 44, 48, 47, 'wall', 'goblin_warrens');
  fillRect(44, 35, 48, 38, 'wall', 'goblin_warrens');
  fillRect(68, 35, 72, 38, 'wall', 'goblin_warrens');
  fillRect(68, 44, 72, 47, 'wall', 'goblin_warrens');

  // Tactical barricades & traps
  setTile(42, 39, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(42, 45, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(50, 39, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(50, 44, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(65, 39, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(65, 44, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(73, 40, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(49, 35, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(64, 35, 'goblin_barricade', 'goblin_warrens', { label: 'Гоблинская баррикада', hp: 2 });
  setTile(43, 43, 'oil_barrel', 'goblin_warrens', { label: 'Бочка с маслом' });
  setTile(67, 43, 'oil_barrel', 'goblin_warrens', { label: 'Бочка с маслом' });
  setTile(61, 36, 'lever_off', 'goblin_warrens', {
    label: 'Рычаг решётки (Логово — Святилище)',
    leverTarget: { x: 63, y: 27 },
  });

  setTile(49, 41, 'brazier_unlit', 'goblin_warrens', { label: 'Потухшая жаровня [E]' });
  setTile(66, 41, 'brazier_unlit', 'goblin_warrens', { label: 'Потухшая жаровня [E]' });
  setTile(58, 36, 'brazier_unlit', 'goblin_warrens', { label: 'Потухшая жаровня [E]' });
  setTile(58, 47, 'brazier_unlit', 'goblin_warrens', { label: 'Потухшая жаровня [E]' });
  setTile(52, 42, 'brazier_lit', 'goblin_warrens', { label: 'Костёр охраны' });
  addLight(52, 42, 'brazier', 6);
  addLight(62, 42, 'torch', 5);

  setTile(51, 36, 'spike_trap', 'goblin_warrens', { label: 'Шипы логова' });
  setTile(64, 46, 'spike_trap', 'goblin_warrens', { label: 'Шипы логова' });
  setTile(70, 41, 'snare_trap', 'goblin_warrens', { label: 'Капкан логова' });

  setTile(41, 34, 'crate', 'goblin_warrens', { lootSeed: 608, label: 'Трофейный ящик' });
  setTile(41, 48, 'crate', 'goblin_warrens', { lootSeed: 609, label: 'Ящик с костями' });
  setTile(75, 34, 'crate', 'goblin_warrens', { lootSeed: 610, label: 'Склад гоблинов' });
  setTile(75, 48, 'crate', 'goblin_warrens', { lootSeed: 611, label: 'Трофейный ларь' });

  // Captive Blacksmith Cage (x 56..60, y 40..44; single cage_bars door facing south at 58,44)
  fillRect(57, 41, 59, 43, 'stone_floor', 'goblin_warrens');
  for (let x = 56; x <= 60; x++) {
    setTile(x, 40, 'wall', 'goblin_warrens');
    setTile(x, 44, 'wall', 'goblin_warrens');
  }
  for (let y = 41; y <= 43; y++) {
    setTile(56, y, 'wall', 'goblin_warrens');
    setTile(60, y, 'wall', 'goblin_warrens');
  }
  setTile(58, 44, 'cage_bars', 'goblin_warrens', { label: 'Железная клетка [E]' });

  // N framed passage: goblin_warrens -> buried_crypt (single closed door)
  fillRect(49, 28, 50, 32, 'crypt_floor', 'buried_crypt');
  setTile(49, 30, 'door_iron', 'buried_crypt', { label: 'Дверь в Осквернённый склеп' });
  setTile(50, 30, 'wall', 'buried_crypt');

  // NE framed passage: goblin_warrens -> Boss Antechamber (single closed door)
  fillRect(63, 21, 64, 32, 'crypt_floor', 'buried_crypt');
  setTile(63, 27, 'door_iron', 'buried_crypt', { label: 'Тяжёлые врата к святилищу' });
  setTile(64, 27, 'wall', 'buried_crypt');

  // SE framed passage: goblin_warrens -> lakiratas_altar (single closed door)
  fillRect(74, 50, 75, 52, 'mine_floor', 'goblin_warrens');
  fillRect(74, 51, 87, 52, 'obsidian_floor', 'lakiratas_altar');
  fillRect(86, 53, 87, 57, 'obsidian_floor', 'lakiratas_altar');
  setTile(86, 55, 'door_iron', 'lakiratas_altar', { label: 'Врата к Алтарю Лакиратаса' });
  setTile(87, 55, 'wall', 'lakiratas_altar');

  // =========================================================================
  // SECTOR 5: lakiratas_altar (SE crimson obsidian shrine: x 80..104, y 58..78)
  // =========================================================================
  fillRect(80, 58, 104, 78, 'obsidian_floor', 'lakiratas_altar');
  // Beveled octagonal shrine corners
  for (const [cx, cy] of [
    [80, 58], [81, 58], [80, 59],
    [104, 58], [103, 58], [104, 59],
    [80, 78], [81, 78], [80, 77],
    [104, 78], [103, 78], [104, 77],
  ]) {
    setTile(cx!, cy!, 'wall', 'lakiratas_altar');
  }
  // Arcane rune halo around the altar (walkable)
  for (let y = 66; y <= 70; y++) {
    for (let x = 90; x <= 94; x++) {
      if (x === 92 && y === 68) continue;
      setTile(x, y, 'arcane_rune_floor', 'lakiratas_altar');
    }
  }
  setTile(92, 68, 'altar_lakiratas', 'lakiratas_altar', { label: 'Алтарь Лакиратаса [E]' });
  // Framing pillars
  for (const [px, py] of [
    [86, 62],
    [98, 62],
    [86, 74],
    [98, 74],
    [86, 68],
    [98, 68],
  ]) {
    setTile(px!, py!, 'pillar', 'lakiratas_altar');
  }
  // Warning inscriptions at both entrances
  const altarWarning =
    '«Здесь спит Слуга Лакиратаса. Разбудишь — либо одолей, либо прими кару бегства (алтарь запечатается, и кровь покинет тело).»';
  setTile(81, 67, 'obsidian_floor', 'lakiratas_altar', {
    noteTitle: 'Предупреждение на обсидиане',
    noteText: altarWarning,
  });
  setTile(86, 59, 'obsidian_floor', 'lakiratas_altar', {
    noteTitle: 'Предупреждение на обсидиане',
    noteText: altarWarning,
  });
  addLight(92, 68, 'crimson_altar', 9);
  addLight(86, 62, 'crimson_altar', 5);
  addLight(98, 62, 'crimson_altar', 5);
  addLight(86, 74, 'crimson_altar', 5);
  addLight(98, 74, 'crimson_altar', 5);

  // =========================================================================
  // SECTOR 6: buried_crypt (NW / North-Central ruined crypt: NO ghost NPC!)
  // =========================================================================
  fillRect(18, 9, 56, 27, 'crypt_floor', 'buried_crypt', 'ash_floor');
  fillRect(28, 12, 31, 14, 'wall', 'buried_crypt');
  fillRect(42, 12, 45, 14, 'wall', 'buried_crypt');
  fillRect(28, 21, 31, 23, 'wall', 'buried_crypt');
  fillRect(42, 21, 45, 23, 'wall', 'buried_crypt');
  for (const [px, py] of [
    [22, 13],
    [22, 22],
    [36, 17],
    [52, 13],
    [52, 22],
  ]) {
    setTile(px!, py!, 'pillar', 'buried_crypt');
  }
  setTile(26, 10, 'rubble', 'buried_crypt');
  setTile(38, 25, 'rubble', 'buried_crypt');
  setTile(49, 11, 'rubble', 'buried_crypt');
  setTile(20, 26, 'rubble', 'buried_crypt');

  setTile(24, 17, 'brazier_unlit', 'buried_crypt', { label: 'Потухшая жаровня [E]' });
  setTile(36, 12, 'brazier_unlit', 'buried_crypt', { label: 'Потухшая жаровня [E]' });
  setTile(36, 23, 'brazier_unlit', 'buried_crypt', { label: 'Потухшая жаровня [E]' });
  setTile(50, 17, 'brazier_unlit', 'buried_crypt', { label: 'Потухшая жаровня [E]' });

  setTile(43, 10, 'crate', 'buried_crypt', { lootSeed: 612, label: 'Разбитый реликварий' });
  setTile(30, 26, 'crate', 'buried_crypt', { lootSeed: 613, label: 'Урна павших' });
  setTile(47, 26, 'lever_off', 'buried_crypt', {
    label: 'Рычаг решётки (Склеп — Логово)',
    leverTarget: { x: 49, y: 30 },
  });

  setTile(35, 20, 'crypt_floor', 'buried_crypt', {
    noteTitle: 'Эпитафия безымянных',
    noteText:
      '«Павшие искатели не нашли покоя под этими плитами. Те, кто искал силу без цены, оставили здесь лишь пепел и выцарапанные предостережения.»',
  });
  setTile(20, 17, 'crypt_floor', 'buried_crypt', {
    noteTitle: 'Записка на каменной плите',
    noteText:
      '«Западная стена склепа глухо отдаёт пустотой. Прислушайся [F], прежде чем уходить. А за восточной багровой дверью берегись рун Шамана.»',
  });
  setTile(53, 18, 'crypt_floor', 'buried_crypt', {
    noteTitle: 'Обгорелый свиток',
    noteText:
      '«Шаман гоблинов черпает защиту в алтарных рунах и зовёт стража. Прячься за колоннами от его лучей и бей с флангов.»',
  });

  // =========================================================================
  // SECTOR 7: f2_secret_vault (Behind secret_wall west of buried_crypt)
  // =========================================================================
  setTile(17, 17, 'secret_wall', 'buried_crypt', { label: 'Странная плита склепа' });
  setTile(16, 17, 'arcane_rune_floor', 'f2_secret_vault');

  fillRect(6, 9, 15, 24, 'crypt_floor', 'f2_secret_vault');
  fillRect(8, 12, 13, 21, 'arcane_rune_floor', 'f2_secret_vault');
  setTile(10, 14, 'pressure_plate', 'f2_secret_vault', {
    trapZone: 21,
    label: 'Руническая плита I (Рассвет)',
  });
  setTile(10, 17, 'pressure_plate', 'f2_secret_vault', {
    trapZone: 22,
    label: 'Руническая плита II (Полдень)',
  });
  setTile(10, 20, 'pressure_plate', 'f2_secret_vault', {
    trapZone: 23,
    label: 'Руническая плита III (Закат)',
  });
  setTile(14, 17, 'arcane_rune_floor', 'f2_secret_vault', {
    noteTitle: 'Печать древнего тайника',
    noteText:
      '«Три плиты поют в порядке пути солнца: север, центр, юг. В глубине зала хранится жезл блуждающих духов.»',
  });
  setTile(7, 17, 'chest_closed', 'f2_secret_vault', { label: 'Тайный сундук духов' });
  addLight(7, 17, 'arcane', 5);
  addLight(10, 17, 'arcane', 6);

  // =========================================================================
  // SECTOR 8: Boss Antechamber -> f2_boss_sanctum -> floor3_stairs (NE)
  // =========================================================================
  // East framed passage: buried_crypt -> Boss Antechamber (single closed door)
  fillRect(57, 17, 60, 18, 'crypt_floor', 'buried_crypt');
  setTile(59, 17, 'door_iron', 'buried_crypt', { label: 'Дверь к преддверию святилища' });
  setTile(59, 18, 'wall', 'buried_crypt');

  // Pre-boss antechamber (x 61..68, y 16..20)
  fillRect(61, 16, 68, 20, 'crypt_floor', 'buried_crypt');
  setTile(67, 16, 'brazier_lit', 'buried_crypt', { label: 'Священная жаровня' });
  setTile(67, 20, 'brazier_lit', 'buried_crypt', { label: 'Священная жаровня' });
  setTile(65, 18, 'crypt_floor', 'buried_crypt', {
    noteTitle: 'Кровь на пороге',
    noteText: '«За багровой дверью — Шаман гоблинов и его личный страж. Не оставляй спину открытой.»',
  });
  addLight(68, 17, 'boss', 6);
  addLight(68, 18, 'boss', 6);

  // Twin framed boss doors (N/S walled at y=16, y=19)
  setTile(69, 17, 'door_boss', 'buried_crypt', { label: 'Багровая дверь (Шаман)' });
  setTile(69, 18, 'door_boss', 'buried_crypt', { label: 'Багровая дверь (Шаман)' });

  // Boss Sanctum Arena (x 70..100, y 8..28)
  fillRect(70, 8, 100, 28, 'obsidian_floor', 'f2_boss_sanctum');
  fillRect(70, 16, 100, 20, 'crypt_floor', 'f2_boss_sanctum');
  // Shaman arcane rune dais
  for (let y = 15; y <= 21; y++) {
    for (let x = 86; x <= 93; x++) {
      if (x >= 88 && x <= 91 && y >= 17 && y <= 19) continue;
      setTile(x, y, 'arcane_rune_floor', 'f2_boss_sanctum');
    }
  }
  // 4 tactical cover pillars
  setTile(77, 13, 'pillar', 'f2_boss_sanctum');
  setTile(77, 23, 'pillar', 'f2_boss_sanctum');
  setTile(93, 13, 'pillar', 'f2_boss_sanctum');
  setTile(93, 23, 'pillar', 'f2_boss_sanctum');
  // Corner unlit braziers player can ignite during battle
  setTile(74, 10, 'brazier_unlit', 'f2_boss_sanctum', { label: 'Жаровня святилища [E]' });
  setTile(74, 26, 'brazier_unlit', 'f2_boss_sanctum', { label: 'Жаровня святилища [E]' });
  setTile(97, 10, 'brazier_unlit', 'f2_boss_sanctum', { label: 'Жаровня святилища [E]' });
  setTile(97, 26, 'brazier_unlit', 'f2_boss_sanctum', { label: 'Жаровня святилища [E]' });
  addLight(89, 18, 'arcane', 8);
  addLight(72, 10, 'boss', 6);
  addLight(98, 26, 'boss', 6);

  // Framed east door -> floor3_stairs (single closed door aligned with stairs at y=18)
  setTile(101, 17, 'wall', 'floor3_stairs');
  setTile(101, 18, 'door_iron', 'floor3_stairs', { label: 'Врата спуска на 3-й этаж' });

  // Floor 3 Stairs alcove (x 102..111, y 14..22)
  fillRect(102, 14, 111, 22, 'stone_floor', 'floor3_stairs');
  setTile(105, 15, 'pillar', 'floor3_stairs');
  setTile(105, 21, 'pillar', 'floor3_stairs');
  setTile(109, 15, 'pillar', 'floor3_stairs');
  setTile(109, 21, 'pillar', 'floor3_stairs');
  setTile(107, 18, 'stairs_down', 'floor3_stairs', { label: 'Лестница на 3-й этаж' });
  setTile(104, 18, 'stone_floor', 'floor3_stairs', {
    noteTitle: 'Рубеж глубин',
    noteText: '«Путь ниже открыт. Не забудь заскочить к спасённому кузнецу на стоянке, если трофеи ещё тяготят ранец.»',
  });
  addLight(107, 18, 'spring', 7);
  addLight(103, 18, 'brazier', 5);

  // =========================================================================
  // MONSTERS (NOTE: lakiratas_servant is NOT pre-spawned; altar spawns it!)
  // =========================================================================
  const monsters: MonsterEntity[] = [
    // goblin_mines patrols
    makeMonster('gob_mine_skirm_1', 'goblin_skirmisher', 30, 65, 'goblin_mines', difficulty, [
      { x: 27, y: 65 },
      { x: 39, y: 65 },
    ]),
    makeMonster('gob_mine_arch_1', 'goblin_archer', 39, 75, 'goblin_mines', difficulty, [
      { x: 36, y: 75 },
      { x: 40, y: 75 },
    ]),
    makeMonster('gob_mine_shield_1', 'goblin_shield', 33, 76, 'goblin_mines', difficulty, [
      { x: 28, y: 76 },
      { x: 38, y: 76 },
    ]),
    makeMonster('gob_mine_spear_1', 'goblin_spear', 52, 68, 'goblin_mines', difficulty, [
      { x: 49, y: 68 },
      { x: 58, y: 68 },
    ]),
    makeMonster('gob_mine_skirm_2', 'goblin_skirmisher', 60, 67, 'goblin_mines', difficulty, [
      { x: 59, y: 60 },
      { x: 61, y: 75 },
    ]),
    makeMonster('gob_mine_arch_2', 'goblin_archer', 61, 59, 'goblin_mines', difficulty, [
      { x: 58, y: 59 },
      { x: 63, y: 59 },
    ]),

    // miasma_drift lurkers
    makeMonster('gob_miasma_skirm_1', 'goblin_skirmisher', 19, 46, 'miasma_drift', difficulty, [
      { x: 13, y: 48 },
      { x: 27, y: 45 },
    ]),
    makeMonster('gob_miasma_arch_1', 'goblin_archer', 25, 36, 'miasma_drift', difficulty, [
      { x: 22, y: 35 },
      { x: 28, y: 38 },
    ]),
    makeMonster('gob_miasma_skirm_2', 'goblin_skirmisher', 12, 48, 'miasma_drift', difficulty, [
      { x: 8, y: 46 },
      { x: 17, y: 49 },
    ]),

    // goblin_warrens cage guard squad!
    makeMonster('gob_cage_shield', 'goblin_shield', 58, 46, 'goblin_warrens', difficulty, [
      { x: 57, y: 46 },
      { x: 59, y: 46 },
    ]),
    makeMonster('gob_cage_spear', 'goblin_spear', 57, 47, 'goblin_warrens', difficulty, [
      { x: 56, y: 47 },
      { x: 60, y: 47 },
    ]),
    makeMonster('gob_cage_drummer', 'goblin_drummer', 62, 42, 'goblin_warrens', difficulty, [
      { x: 62, y: 41 },
      { x: 62, y: 43 },
    ]),
    makeMonster('gob_cage_archer', 'goblin_archer', 62, 45, 'goblin_warrens', difficulty, [
      { x: 61, y: 45 },
      { x: 63, y: 45 },
    ]),

    // goblin_warrens outer patrols
    makeMonster('gob_warren_skirm_1', 'goblin_skirmisher', 45, 41, 'goblin_warrens', difficulty, [
      { x: 41, y: 41 },
      { x: 51, y: 41 },
    ]),
    makeMonster('gob_warren_shield_2', 'goblin_shield', 69, 41, 'goblin_warrens', difficulty, [
      { x: 64, y: 41 },
      { x: 74, y: 41 },
    ]),
    makeMonster('gob_warren_spear_2', 'goblin_spear', 52, 34, 'goblin_warrens', difficulty, [
      { x: 49, y: 34 },
      { x: 63, y: 34 },
    ]),
    makeMonster('gob_warren_arch_2', 'goblin_archer', 73, 45, 'goblin_warrens', difficulty, [
      { x: 73, y: 39 },
      { x: 74, y: 46 },
    ]),

    // buried_crypt lurkers
    makeMonster('gob_crypt_skirm_1', 'goblin_skirmisher', 25, 18, 'buried_crypt', difficulty, [
      { x: 21, y: 18 },
      { x: 33, y: 18 },
    ]),
    makeMonster('gob_crypt_spear_1', 'goblin_spear', 38, 13, 'buried_crypt', difficulty, [
      { x: 33, y: 15 },
      { x: 41, y: 15 },
    ]),
    makeMonster('gob_crypt_arch_1', 'goblin_archer', 49, 24, 'buried_crypt', difficulty, [
      { x: 46, y: 24 },
      { x: 54, y: 24 },
    ]),

    // Boss Sanctum: Goblin Shaman & Personal Guard
    makeMonster('boss_goblin_shaman', 'goblin_shaman', 90, 18, 'f2_boss_sanctum', difficulty),
    makeMonster('boss_goblin_guard', 'goblin_guard', 85, 18, 'f2_boss_sanctum', difficulty),
  ];

  // =========================================================================
  // NPCs (NO Buried Hero ghost NPC on Floor 2!)
  // =========================================================================
  const npcs: NpcEntity[] = [
    {
      id: 'lost_king_dwarf',
      name: 'Потерянный король',
      title: 'Гном-торговец',
      x: 8,
      y: 71,
      spriteKey: 'dwarf_king',
      visible: true,
      disposition: 10,
      flags: { floor2Merchant: true },
    },
    {
      id: 'captive_blacksmith',
      name: 'Пленный кузнец',
      title: 'Мастер наковальни',
      x: FLOOR2_LANDMARKS.blacksmithCagePos.x,
      y: FLOOR2_LANDMARKS.blacksmithCagePos.y,
      spriteKey: 'captive_blacksmith',
      visible: true,
      disposition: 20,
      flags: { rescued: false },
    },
    {
      id: 'lakiratas_altar',
      name: 'Алтарь Лакиратаса',
      title: 'Бог Борьбы и Смерти',
      x: FLOOR2_LANDMARKS.altarPos.x,
      y: FLOOR2_LANDMARKS.altarPos.y,
      spriteKey: 'altar_lakiratas',
      visible: false,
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
  blockPt(FLOOR2_LANDMARKS.spawnPos.x, FLOOR2_LANDMARKS.spawnPos.y);
  blockPt(FLOOR2_LANDMARKS.anvilPos.x, FLOOR2_LANDMARKS.anvilPos.y);
  blockPt(FLOOR2_LANDMARKS.blacksmithCampPos.x, FLOOR2_LANDMARKS.blacksmithCampPos.y);
  blockPt(FLOOR2_LANDMARKS.cagePos.x, FLOOR2_LANDMARKS.cagePos.y);
  blockPt(FLOOR2_LANDMARKS.blacksmithCagePos.x, FLOOR2_LANDMARKS.blacksmithCagePos.y);
  blockPt(FLOOR2_LANDMARKS.miasmaChestPos.x, FLOOR2_LANDMARKS.miasmaChestPos.y);
  blockPt(FLOOR2_LANDMARKS.altarPos.x, FLOOR2_LANDMARKS.altarPos.y);
  blockPt(FLOOR2_LANDMARKS.secretBrickPos.x, FLOOR2_LANDMARKS.secretBrickPos.y);
  blockPt(FLOOR2_LANDMARKS.secretChestPos.x, FLOOR2_LANDMARKS.secretChestPos.y);
  blockPt(FLOOR2_LANDMARKS.bossSpawnPos.x, FLOOR2_LANDMARKS.bossSpawnPos.y);
  blockPt(FLOOR2_LANDMARKS.stairsDownPos.x, FLOOR2_LANDMARKS.stairsDownPos.y);
  blockPt(47, 26);
  blockPt(61, 36);
  blockPt(30, 69);
  blockPt(58, 63);
  blockPt(43, 43);
  blockPt(67, 43);
  for (const n of npcs) blockPt(n.x, n.y);
  for (const m of monsters) blockPt(m.x, m.y);

  // Hand-placed barrels & candles in f2_entry_camp
  const campDecor: Array<[number, number, TileDecorKind]> = [
    [6, 78, 'barrel'],
    [7, 79, 'barrel'],
    [12, 70, 'candles'],
    [16, 73, 'candles'],
    [10, 69, 'barrel'],
  ];
  for (const [cx, cy, cd] of campDecor) {
    const ct = tiles[cy]?.[cx];
    if (ct && ct.walkable && !ct.decor && !blockedDecor.has(`${cx},${cy}`)) {
      ct.decor = cd;
    }
  }

  const isDecorEligibleF2 = (x: number, y: number): boolean => {
    const t = tiles[y]![x]!;
    if (!t.walkable || t.decor || t.noteText || blockedDecor.has(`${x},${y}`)) return false;
    if (
      t.kind !== 'mine_floor' &&
      t.kind !== 'ash_floor' &&
      t.kind !== 'crypt_floor' &&
      t.kind !== 'obsidian_floor' &&
      t.kind !== 'stone_floor'
    ) {
      return false;
    }
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      const nb = tiles[y + dy]?.[x + dx];
      if (!nb) continue;
      if (
        nb.kind.startsWith('door_') ||
        nb.kind === 'stairs_down' ||
        nb.kind === 'cage_bars' ||
        nb.kind === 'altar_lakiratas' ||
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
      if (!isDecorEligibleF2(x, y)) continue;
      const t = tiles[y]![x]!;
      const r = hashCoord(x, y, 401);
      if (t.sector === 'f2_entry_camp') {
        if (r < 75) {
          t.decor = r < 40 ? 'barrel' : 'candles';
        }
      } else if (t.sector === 'goblin_mines' || t.sector === 'goblin_warrens') {
        if (r < 140) {
          const pick: readonly TileDecorKind[] = ['ore_vein', 'mine_rail', 'rubble_small', 'barrel', 'cracks'];
          t.decor = pick[hashCoord(x, y, 509) % pick.length]!;
        }
      } else if (t.sector === 'miasma_drift') {
        if (r < 135) {
          const pick: readonly TileDecorKind[] = ['bones', 'cracks', 'moss_patch'];
          t.decor = pick[hashCoord(x, y, 613) % pick.length]!;
        }
      } else if (
        t.sector === 'buried_crypt' ||
        t.sector === 'lakiratas_altar' ||
        t.sector === 'f2_boss_sanctum' ||
        t.sector === 'floor3_stairs' ||
        t.sector === 'f2_secret_vault'
      ) {
        if (r < 120) {
          const pick: readonly TileDecorKind[] = ['tombstone', 'bones', 'candles', 'cracks'];
          t.decor = pick[hashCoord(x, y, 719) % pick.length]!;
        }
      }
    }
  }

  return { tiles, lights, monsters, npcs };
}
