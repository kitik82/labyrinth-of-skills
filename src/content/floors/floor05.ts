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

export const FLOOR5_WIDTH = 116;
export const FLOOR5_HEIGHT = 88;

export interface Floor5Landmarks {
  spawnPos: { x: number; y: number };
  dwarfPos: { x: number; y: number };
  blacksmithCampPos: { x: number; y: number };
  anvilPos: { x: number; y: number };
  midCampChestPos: { x: number; y: number };
  sanctumChestPos: { x: number; y: number };
  secretBrickPos: { x: number; y: number };
  secretChestPos: { x: number; y: number };
  tornBannerPos: { x: number; y: number };
  secretCrackedDrums: Array<{ x: number; y: number }>;
  bossDoorPos: Array<{ x: number; y: number }>;
  bossSpawnPos: { x: number; y: number };
  bossArenaRect: { x1: number; y1: number; x2: number; y2: number };
  bloodBrazierPos: { x: number; y: number };
  stairsDownPos: { x: number; y: number };
  heraldPos: { x: number; y: number };
}

export const FLOOR5_LANDMARKS: Floor5Landmarks = {
  spawnPos: { x: 10, y: 74 },
  dwarfPos: { x: 8, y: 70 },
  blacksmithCampPos: { x: 14, y: 70 },
  anvilPos: { x: 15, y: 70 },
  midCampChestPos: { x: 8, y: 45 },
  sanctumChestPos: { x: 101, y: 69 },
  secretBrickPos: { x: 20, y: 17 },
  secretChestPos: { x: 9, y: 17 },
  tornBannerPos: { x: 30, y: 39 },
  secretCrackedDrums: [
    { x: 28, y: 39 },
    { x: 98, y: 69 },
  ],
  bossDoorPos: [
    { x: 61, y: 17 },
    { x: 61, y: 18 },
  ],
  bossSpawnPos: { x: 84, y: 18 },
  bossArenaRect: { x1: 62, y1: 6, x2: 100, y2: 29 },
  bloodBrazierPos: { x: 84, y: 9 },
  stairsDownPos: { x: 107, y: 18 },
  heraldPos: { x: 11, y: 13 },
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
    isEchoMiniBoss?: boolean;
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
    isEchoMiniBoss: options.isEchoMiniBoss ?? false,
  };
}

export function buildFloor5(difficulty: DifficultyId): {
  tiles: FloorTile[][];
  lights: MapLight[];
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
} {
  const W = FLOOR5_WIDTH;
  const H = FLOOR5_HEIGHT;
  const tiles: FloorTile[][] = [];
  const lights: MapLight[] = [];

  for (let y = 0; y < H; y++) {
    const row: FloorTile[] = [];
    for (let x = 0; x < W; x++) {
      const def = tileDefaults('wall');
      row.push({
        kind: 'wall',
        variant: (x * 13 + y * 5) % 4,
        sector: 'f5_outer_palisade',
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
    if (extra.lootSeed !== undefined) t.lootSeed = extra.lootSeed;
  };

  const carveRect = (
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
        const k = mosaicKind && (x * 11 + y * 7) % 5 === 0 ? mosaicKind : kind;
        setTile(x, y, k, sector);
      }
    }
  };

  const addLight = (x: number, y: number, radius: number, color: MapLight['color']) => {
    lights.push({ x, y, radius, color });
  };

  const placeBrazier = (
    x: number,
    y: number,
    sector: SectorId,
    lit = true,
    radius = 6,
    color: MapLight['color'] = 'brazier',
    label?: string
  ) => {
    setTile(
      x,
      y,
      lit ? 'brazier_lit' : 'brazier_unlit',
      sector,
      label ? { label } : {}
    );
    if (lit) addLight(x, y, radius, color);
  };

  const placeWarDrum = (x: number, y: number, sector: SectorId, label = 'Осадный барабан') => {
    setTile(x, y, 'war_drum', sector, { hp: 30, label });
  };

  const hashCoord = (x: number, y: number, salt = 0): number => {
    let h = Math.imul(x * 374761393 + y * 668265263 + salt * 1442695041, 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) % 1000;
  };

  // =========================================================================
  // 1. Entry Safe Camp (SW): x 4..20, y 66..80 (NO monsters!)
  // =========================================================================
  carveRect(4, 66, 20, 80, 'basalt_floor', 'f5_entry_camp', 'ash_floor');
  carveRect(13, 69, 17, 72, 'obsidian_floor', 'f5_entry_camp');
  setTile(FLOOR5_LANDMARKS.anvilPos.x, FLOOR5_LANDMARKS.anvilPos.y, 'anvil', 'f5_entry_camp', {
    label: 'Походная наковальня',
  });
  placeBrazier(6, 68, 'f5_entry_camp', true, 7, 'brazier');
  placeBrazier(18, 68, 'f5_entry_camp', true, 7, 'brazier');
  placeBrazier(6, 78, 'f5_entry_camp', true, 6, 'brazier');
  placeBrazier(18, 78, 'f5_entry_camp', true, 6, 'brazier');
  addLight(FLOOR5_LANDMARKS.anvilPos.x, FLOOR5_LANDMARKS.anvilPos.y, 4, 'torch');

  setTile(5, 74, 'crate', 'f5_entry_camp', { lootSeed: 1001, label: 'Ящик припасов' });
  setTile(5, 75, 'crate', 'f5_entry_camp', { lootSeed: 1002, label: 'Ящик лагеря' });
  setTile(18, 76, 'crate', 'f5_entry_camp', { lootSeed: 1003, label: 'Походный короб' });
  setTile(12, 73, 'basalt_floor', 'f5_entry_camp', {
    noteTitle: 'Донесение разведчика',
    noteText:
      '«Впереди Орочья Твердыня и Кровавое Плато вождя Латрана. Осадные барабаны раздувают ярость отрядов, щитоносцы смыкают фалангу, а шаманы крови проклинают зазевавшихся. Используй пелену дыма, чтобы сбить полёт дротиков, круши барабаны и гаси шаманов прежде, чем биться с тяжёлой пехотой.»',
  });

  // Entry -> Outer Palisade corridor (framed single iron door at 21, 74)
  carveRect(21, 73, 23, 75, 'ash_floor', 'f5_outer_palisade');
  setTile(21, 73, 'wall', 'f5_outer_palisade');
  setTile(21, 75, 'wall', 'f5_outer_palisade');
  setTile(21, 74, 'door_iron', 'f5_outer_palisade', { label: 'Железная дверь к внешнему палисаду' });

  // =========================================================================
  // 2. Outer Palisade — Siege Approach (S): x 24..64, y 64..82
  // =========================================================================
  carveRect(24, 64, 64, 82, 'ash_floor', 'f5_outer_palisade', 'basalt_floor');
  for (const [px, py] of [
    [31, 68],
    [31, 78],
    [44, 68],
    [44, 78],
    [57, 68],
    [57, 78],
  ] as const) {
    setTile(px, py, 'pillar', 'f5_outer_palisade');
  }

  // Siege barricades forming breachable approaches
  for (const [bx, by] of [
    [35, 70],
    [35, 71],
    [35, 75],
    [35, 76],
    [49, 69],
    [49, 70],
    [49, 76],
    [49, 77],
    [59, 72],
    [59, 75],
  ] as const) {
    setTile(bx, by, 'goblin_barricade', 'f5_outer_palisade', { label: 'Осадный завал' });
  }

  // Smoke cloud clusters breaking javelin line of sight
  carveRect(37, 70, 38, 71, 'smoke_cloud', 'f5_outer_palisade');
  carveRect(42, 74, 43, 75, 'smoke_cloud', 'f5_outer_palisade');
  carveRect(52, 71, 53, 72, 'smoke_cloud', 'f5_outer_palisade');

  // Tactical oil barrels & normal war drum
  setTile(39, 76, 'oil_barrel', 'f5_outer_palisade', { label: 'Бочка с маслом' });
  setTile(47, 73, 'oil_barrel', 'f5_outer_palisade', { label: 'Бочка с маслом' });
  setTile(55, 74, 'oil_barrel', 'f5_outer_palisade', { label: 'Бочка с маслом' });
  placeWarDrum(45, 71, 'f5_outer_palisade', 'Осадный барабан');

  placeBrazier(26, 66, 'f5_outer_palisade', true, 6, 'brazier');
  placeBrazier(26, 80, 'f5_outer_palisade', true, 6, 'brazier');
  placeBrazier(41, 66, 'f5_outer_palisade', true, 5, 'brazier');
  placeBrazier(62, 66, 'f5_outer_palisade', true, 5, 'brazier');
  placeBrazier(62, 80, 'f5_outer_palisade', true, 5, 'brazier');
  setTile(26, 78, 'crate', 'f5_outer_palisade', { lootSeed: 1004, label: 'Ящик караула' });
  setTile(61, 80, 'crate', 'f5_outer_palisade', { lootSeed: 1005, label: 'Осадный ящик' });

  // Outer Palisade -> Blood Sanctum corridor (framed iron door at 67, 69)
  carveRect(65, 68, 69, 70, 'ash_floor', 'f5_outer_palisade');
  setTile(67, 68, 'wall', 'f5_outer_palisade');
  setTile(67, 70, 'wall', 'f5_outer_palisade');
  setTile(67, 69, 'door_iron', 'f5_outer_palisade', { label: 'Врата в Кровавое Святилище' });

  // Outer Palisade -> Drum Courtyard corridor (framed iron door at 44, 61)
  carveRect(43, 59, 45, 63, 'basalt_floor', 'f5_drum_courtyard');
  setTile(43, 61, 'wall', 'f5_drum_courtyard');
  setTile(45, 61, 'wall', 'f5_drum_courtyard');
  setTile(44, 61, 'door_iron', 'f5_drum_courtyard', { label: 'Ворота во Двор Барабанов' });

  // =========================================================================
  // 3. Blood Sanctum — Ritual Wing (SE): x 70..104, y 58..80
  // =========================================================================
  carveRect(70, 58, 104, 80, 'basalt_floor', 'f5_blood_sanctum', 'obsidian_floor');
  // Beveled octagonal ritual corners
  for (const [cx, cy] of [
    [70, 58], [71, 58], [70, 59],
    [104, 58], [103, 58], [104, 59],
    [70, 80], [71, 80], [70, 79],
    [104, 80], [103, 80], [104, 79],
  ] as const) {
    setTile(cx, cy, 'wall', 'f5_blood_sanctum');
  }

  // Obsidian ritual dais & crimson approach carpet
  carveRect(82, 65, 92, 73, 'obsidian_floor', 'f5_blood_sanctum');
  carveRect(96, 67, 101, 71, 'obsidian_floor', 'f5_blood_sanctum');
  carveRect(70, 68, 81, 70, 'carpet_crimson', 'f5_blood_sanctum');

  // Flankable plague pools surrounding the central ritual axis
  carveRect(79, 61, 82, 63, 'plague_pool', 'f5_blood_sanctum');
  carveRect(79, 75, 82, 77, 'plague_pool', 'f5_blood_sanctum');
  carveRect(91, 61, 93, 62, 'plague_pool', 'f5_blood_sanctum');
  carveRect(91, 76, 93, 77, 'plague_pool', 'f5_blood_sanctum');

  for (const [px, py] of [
    [78, 64],
    [78, 74],
    [95, 64],
    [95, 74],
  ] as const) {
    setTile(px, py, 'pillar', 'f5_blood_sanctum');
    addLight(px, py, 5, 'blood_gold');
  }

  // Ambient blood-gold lit braziers (no boss blood_brazier outside arena)
  placeBrazier(74, 61, 'f5_blood_sanctum', true, 6, 'blood_gold');
  placeBrazier(74, 77, 'f5_blood_sanctum', true, 6, 'blood_gold');
  placeBrazier(100, 61, 'f5_blood_sanctum', true, 6, 'blood_gold');
  placeBrazier(100, 77, 'f5_blood_sanctum', true, 6, 'blood_gold');
  addLight(87, 69, 8, 'blood_gold');

  // Cracked secret drum #1 (in ritual wing)
  placeWarDrum(
    FLOOR5_LANDMARKS.secretCrackedDrums[1]!.x,
    FLOOR5_LANDMARKS.secretCrackedDrums[1]!.y,
    'f5_blood_sanctum',
    'Треснувший ритуальный барабан'
  );
  setTile(
    FLOOR5_LANDMARKS.sanctumChestPos.x,
    FLOOR5_LANDMARKS.sanctumChestPos.y,
    'chest_closed',
    'f5_blood_sanctum',
    { label: 'Сундук Кровавого Святилища' }
  );
  setTile(84, 66, 'oil_barrel', 'f5_blood_sanctum', { label: 'Бочка с маслом' });
  setTile(84, 72, 'oil_barrel', 'f5_blood_sanctum', { label: 'Бочка с маслом' });
  setTile(101, 64, 'crate', 'f5_blood_sanctum', { lootSeed: 1006, label: 'Ритуальный короб' });
  setTile(101, 74, 'crate', 'f5_blood_sanctum', { lootSeed: 1007, label: 'Ящик с зельями' });
  setTile(72, 69, 'carpet_crimson', 'f5_blood_sanctum', {
    noteTitle: 'Высеченная надпись на крови',
    noteText:
      '«Здесь шаманы окропляют железные обручи перед битвой. Скверна в каменных чашах прожигает сапоги и кожу — обходи багровые лужи, гаси заклинателей и прислушивайся к треснувшему гулу старых барабанов.»',
  });

  // =========================================================================
  // 4. Mid-Floor Safe Camp (W-central): x 5..19, y 36..54 (NO monsters!)
  // =========================================================================
  carveRect(5, 36, 19, 54, 'basalt_floor', 'f5_mid_camp', 'ash_floor');
  placeBrazier(7, 38, 'f5_mid_camp', true, 7, 'brazier');
  placeBrazier(17, 38, 'f5_mid_camp', true, 6, 'brazier');
  placeBrazier(7, 52, 'f5_mid_camp', true, 6, 'brazier');
  placeBrazier(17, 52, 'f5_mid_camp', true, 6, 'brazier');
  setTile(
    FLOOR5_LANDMARKS.midCampChestPos.x,
    FLOOR5_LANDMARKS.midCampChestPos.y,
    'chest_closed',
    'f5_mid_camp',
    { label: 'Сундук привала' }
  );
  setTile(6, 42, 'crate', 'f5_mid_camp', { lootSeed: 1008, label: 'Ящик припасов' });
  setTile(6, 48, 'crate', 'f5_mid_camp', { lootSeed: 1009, label: 'Походный ящик' });
  setTile(15, 51, 'crate', 'f5_mid_camp', { lootSeed: 1010, label: 'Ящик с бинтами' });
  setTile(12, 42, 'basalt_floor', 'f5_mid_camp', {
    noteTitle: 'Сводка у тихого очага',
    noteText:
      '«Гул осадных барабанов сюда не доходит. Смойте скверну, обновите перевязь и переведите дух — впереди Двор Барабанов и внутренний бастион вождя.»',
  });

  // Mid Camp -> Drum Courtyard corridor (framed single iron door at 21, 46)
  carveRect(20, 45, 23, 47, 'basalt_floor', 'f5_mid_camp');
  setTile(21, 45, 'wall', 'f5_mid_camp');
  setTile(21, 47, 'wall', 'f5_mid_camp');
  setTile(21, 46, 'door_iron', 'f5_mid_camp', { label: 'Железная дверь к привалу' });

  // =========================================================================
  // 5. Drum Courtyard (Central): x 24..64, y 36..58
  // =========================================================================
  carveRect(24, 36, 64, 58, 'basalt_floor', 'f5_drum_courtyard');
  carveRect(32, 42, 56, 52, 'ash_floor', 'f5_drum_courtyard');

  for (const [px, py] of [
    [32, 42],
    [32, 52],
    [44, 41],
    [44, 53],
    [56, 42],
    [56, 52],
  ] as const) {
    setTile(px, py, 'pillar', 'f5_drum_courtyard');
  }

  // Normal tactical war drum in courtyard center
  placeWarDrum(44, 47, 'f5_drum_courtyard', 'Осадный барабан');

  // Cracked secret drum #0 + Torn Banner clue nearby
  placeWarDrum(
    FLOOR5_LANDMARKS.secretCrackedDrums[0]!.x,
    FLOOR5_LANDMARKS.secretCrackedDrums[0]!.y,
    'f5_drum_courtyard',
    'Треснувший боевой барабан'
  );
  setTile(
    FLOOR5_LANDMARKS.tornBannerPos.x,
    FLOOR5_LANDMARKS.tornBannerPos.y,
    'basalt_floor',
    'f5_drum_courtyard',
    {
      label: 'Разорванное знамя',
      noteTitle: 'Разорванное знамя',
      noteText:
        '«На разорванном алом полотне выжжены строки о забытой часовне: "Два треснувших барабана отзовутся на зов клятвы — один в этом дворе, второй в кровавом святилище на юго-востоке. Расколи оба — и северный камень дрогнет".»',
    }
  );

  // Smoke clouds & plague pool patch
  setTile(37, 45, 'smoke_cloud', 'f5_drum_courtyard');
  setTile(37, 46, 'smoke_cloud', 'f5_drum_courtyard');
  setTile(38, 45, 'smoke_cloud', 'f5_drum_courtyard');
  setTile(50, 48, 'smoke_cloud', 'f5_drum_courtyard');
  setTile(50, 49, 'smoke_cloud', 'f5_drum_courtyard');
  setTile(51, 48, 'smoke_cloud', 'f5_drum_courtyard');
  carveRect(35, 55, 36, 56, 'plague_pool', 'f5_drum_courtyard');

  setTile(40, 50, 'oil_barrel', 'f5_drum_courtyard', { label: 'Бочка с маслом' });
  setTile(48, 44, 'oil_barrel', 'f5_drum_courtyard', { label: 'Бочка с маслом' });
  placeBrazier(26, 42, 'f5_drum_courtyard', true, 6, 'brazier');
  placeBrazier(26, 54, 'f5_drum_courtyard', true, 6, 'brazier');
  placeBrazier(62, 54, 'f5_drum_courtyard', true, 6, 'brazier');
  placeBrazier(40, 38, 'f5_drum_courtyard', true, 5, 'brazier');
  placeBrazier(48, 38, 'f5_drum_courtyard', true, 5, 'brazier');
  setTile(26, 56, 'crate', 'f5_drum_courtyard', { lootSeed: 1011, label: 'Ящик караула' });
  setTile(62, 56, 'crate', 'f5_drum_courtyard', { lootSeed: 1012, label: 'Ящик с железом' });
  setTile(58, 38, 'crate', 'f5_drum_courtyard', { lootSeed: 1013, label: 'Оружейный ящик' });

  // Shortcut gate connecting Drum Courtyard directly north to Plateau Gate (never bypasses door_boss!)
  carveRect(28, 29, 28, 34, 'basalt_floor', 'f5_plateau_gate');
  setTile(27, 35, 'wall', 'f5_drum_courtyard');
  setTile(29, 35, 'wall', 'f5_drum_courtyard');
  setTile(28, 35, 'door_shortcut', 'f5_drum_courtyard', {
    walkable: false,
    transparent: false,
    label: 'Решётка обходного хода',
  });

  // Drum Courtyard -> War Bastion corridor (framed single iron door at 67, 43)
  carveRect(65, 42, 66, 44, 'basalt_floor', 'f5_drum_courtyard');
  carveRect(67, 42, 69, 44, 'obsidian_floor', 'f5_war_bastion');
  setTile(67, 42, 'wall', 'f5_war_bastion');
  setTile(67, 44, 'wall', 'f5_war_bastion');
  setTile(67, 43, 'door_iron', 'f5_war_bastion', { label: 'Дверь во Внутренний Бастион' });

  // Drum Courtyard -> Plateau Gate main corridor (framed single iron door at 44, 32)
  carveRect(43, 29, 45, 35, 'basalt_floor', 'f5_plateau_gate');
  setTile(43, 32, 'wall', 'f5_plateau_gate');
  setTile(45, 32, 'wall', 'f5_plateau_gate');
  setTile(44, 32, 'door_iron', 'f5_plateau_gate', { label: 'Врата к Преддверию Плато' });

  // =========================================================================
  // 6. War Bastion — Inner Keep (E-central): x 70..104, y 34..52
  // =========================================================================
  carveRect(70, 34, 104, 52, 'basalt_floor', 'f5_war_bastion', 'obsidian_floor');
  carveRect(76, 38, 98, 48, 'obsidian_floor', 'f5_war_bastion');
  carveRect(72, 42, 100, 44, 'iron_grate_floor', 'f5_war_bastion');

  for (const [px, py] of [
    [76, 40],
    [76, 46],
    [96, 40],
    [96, 46],
  ] as const) {
    setTile(px, py, 'pillar', 'f5_war_bastion');
  }

  placeWarDrum(88, 43, 'f5_war_bastion', 'Боевой барабан бастиона');
  setTile(79, 41, 'oil_barrel', 'f5_war_bastion', { label: 'Бочка с маслом' });
  setTile(83, 46, 'oil_barrel', 'f5_war_bastion', { label: 'Бочка с маслом' });
  setTile(93, 41, 'oil_barrel', 'f5_war_bastion', { label: 'Бочка с маслом' });
  setTile(98, 45, 'oil_barrel', 'f5_war_bastion', { label: 'Бочка с маслом' });
  setTile(82, 39, 'smoke_cloud', 'f5_war_bastion');
  setTile(83, 39, 'smoke_cloud', 'f5_war_bastion');
  setTile(91, 47, 'smoke_cloud', 'f5_war_bastion');
  setTile(92, 47, 'smoke_cloud', 'f5_war_bastion');

  // Shortcut lever opening (28, 35) connecting Drum Courtyard -> Plateau Gate
  setTile(101, 43, 'lever_off', 'f5_war_bastion', {
    leverTarget: { x: 28, y: 35 },
    label: 'Рычаг обходной решётки',
  });

  placeBrazier(72, 36, 'f5_war_bastion', true, 6, 'brazier');
  placeBrazier(72, 50, 'f5_war_bastion', true, 6, 'brazier');
  placeBrazier(102, 36, 'f5_war_bastion', true, 6, 'blood_gold');
  placeBrazier(102, 50, 'f5_war_bastion', true, 6, 'blood_gold');
  setTile(102, 39, 'crate', 'f5_war_bastion', { lootSeed: 1014, label: 'Ящик бастиона' });
  setTile(102, 47, 'crate', 'f5_war_bastion', { lootSeed: 1015, label: 'Ящик с припасами' });

  // =========================================================================
  // 7. Plateau Gate — Pre-Boss Antechamber (N-central): x 21..60, y 8..28
  // =========================================================================
  carveRect(21, 8, 60, 28, 'ash_floor', 'f5_plateau_gate', 'basalt_floor');
  carveRect(28, 17, 60, 18, 'carpet_crimson', 'f5_plateau_gate');
  for (const [px, py] of [
    [34, 12],
    [34, 23],
    [48, 12],
    [48, 23],
  ] as const) {
    setTile(px, py, 'pillar', 'f5_plateau_gate');
  }
  placeBrazier(26, 10, 'f5_plateau_gate', true, 5, 'brazier');
  placeBrazier(26, 26, 'f5_plateau_gate', true, 5, 'brazier');
  placeBrazier(54, 14, 'f5_plateau_gate', true, 6, 'blood_gold');
  placeBrazier(54, 21, 'f5_plateau_gate', true, 6, 'blood_gold');
  placeBrazier(59, 15, 'f5_plateau_gate', true, 6, 'boss');
  placeBrazier(59, 20, 'f5_plateau_gate', true, 6, 'boss');

  setTile(52, 22, 'stele', 'f5_plateau_gate', {
    label: 'Стела Кровавого Плато',
    noteTitle: 'Закон Кровавого Плато',
    noteText:
      '«За алыми вратами ждёт вождь Латран — поединок один на один без свиты и пощады. Когда он возжжёт Кровавую жаровню, его удары сокрушат неподготовленного: гаси очаг и прячься за колонны от прыжка осадного топора.»',
  });

  // Solid north-south wall separating Plateau Gate and Blood Plateau, with double boss door at x=61
  for (let y = 6; y <= 29; y++) {
    setTile(61, y, 'wall', 'f5_blood_plateau');
  }
  for (const bd of FLOOR5_LANDMARKS.bossDoorPos) {
    setTile(bd.x, bd.y, 'door_boss', 'f5_plateau_gate', { label: 'Врата Кровавого Плато' });
    addLight(bd.x, bd.y, 4, 'boss');
  }

  // =========================================================================
  // 8. Secret Chapel «Часовня Первого Клятвоприносца» (NW): x 5..18, y 6..26
  //    Sealed behind flush secret_wall at (20, 17); ZERO adjacent lights or hints!
  // =========================================================================
  carveRect(5, 6, 18, 26, 'obsidian_floor', 'f5_secret_chapel', 'basalt_floor');
  // Hidden threshold tile behind the flush secret wall at (20, 17)
  setTile(19, 17, 'obsidian_floor', 'f5_secret_chapel');
  setTile(
    FLOOR5_LANDMARKS.secretBrickPos.x,
    FLOOR5_LANDMARKS.secretBrickPos.y,
    'secret_wall',
    'f5_plateau_gate'
  );

  for (let y = 15; y <= 19; y++) {
    for (let x = 7; x <= 11; x++) {
      if (x === FLOOR5_LANDMARKS.secretChestPos.x && y === FLOOR5_LANDMARKS.secretChestPos.y) continue;
      setTile(x, y, 'arcane_rune_floor', 'f5_secret_chapel');
    }
  }
  setTile(
    FLOOR5_LANDMARKS.secretChestPos.x,
    FLOOR5_LANDMARKS.secretChestPos.y,
    'chest_closed',
    'f5_secret_chapel',
    { label: 'Сундук Первого Клятвоприносца' }
  );
  setTile(11, 21, 'stele', 'f5_secret_chapel', {
    label: 'Скрижаль Первого Клятвоприносца',
    noteTitle: 'Часовня Первого Клятвоприносца',
    noteText:
      '«Здесь застыл отголосок первого воина, скрепившего обет крови в неравном бою. Сокруши его эхо — и Вестник Бальтазара явится воздать должное стойкости.»',
  });
  setTile(7, 8, 'crate', 'f5_secret_chapel', { lootSeed: 1016, label: 'Реликтовый ящик' });
  setTile(7, 24, 'crate', 'f5_secret_chapel', { lootSeed: 1017, label: 'Реликтовый ящик' });
  setTile(16, 8, 'crate', 'f5_secret_chapel', { lootSeed: 1018, label: 'Ящик часовни' });
  setTile(16, 24, 'crate', 'f5_secret_chapel', { lootSeed: 1019, label: 'Ящик часовни' });
  // Internal blood-gold lights only (opaque stone prevents leaking toward x=20)
  addLight(10, 17, 6, 'blood_gold');
  addLight(8, 9, 5, 'blood_gold');
  addLight(8, 25, 5, 'blood_gold');

  // =========================================================================
  // 9. Blood Plateau Boss Arena (NE): x 62..100, y 6..29 — STRICTLY 1v1!
  //    ZERO backdoor bypassing door_boss; only other exit is east to floor6_stairs.
  // =========================================================================
  carveRect(62, 6, 100, 29, 'obsidian_floor', 'f5_blood_plateau');
  // Beveled octagonal plateau corners
  for (const [cx, cy] of [
    [62, 6], [63, 6], [62, 7],
    [100, 6], [99, 6], [100, 7],
    [62, 29], [63, 29], [62, 28],
    [100, 29], [99, 29], [100, 28],
  ] as const) {
    setTile(cx, cy, 'wall', 'f5_blood_plateau');
  }
  carveRect(68, 10, 94, 25, 'basalt_floor', 'f5_blood_plateau', 'ash_floor');
  carveRect(62, 17, 67, 18, 'carpet_crimson', 'f5_blood_plateau');

  // 4 well-spaced tactical pillars
  for (const [px, py] of [
    [74, 12],
    [74, 24],
    [90, 12],
    [90, 24],
  ] as const) {
    setTile(px, py, 'pillar', 'f5_blood_plateau');
  }

  // Dedicated Blood Brazier tile: starts as obsidian_floor so Stance II ignites it into blood_brazier
  setTile(
    FLOOR5_LANDMARKS.bloodBrazierPos.x,
    FLOOR5_LANDMARKS.bloodBrazierPos.y,
    'obsidian_floor',
    'f5_blood_plateau',
    { label: 'Место Кровавой жаровни' }
  );

  placeBrazier(68, 7, 'f5_blood_plateau', true, 6, 'blood_gold');
  placeBrazier(68, 28, 'f5_blood_plateau', true, 6, 'blood_gold');
  placeBrazier(94, 7, 'f5_blood_plateau', true, 6, 'blood_gold');
  placeBrazier(94, 28, 'f5_blood_plateau', true, 6, 'blood_gold');

  // =========================================================================
  // 10. Sealed Exit to Floor 6 (Far NE): x 102..112, y 12..24 (sector-gated)
  // =========================================================================
  carveRect(102, 12, 112, 24, 'obsidian_floor', 'floor6_stairs', 'basalt_floor');
  // Framed east exit opening between f5_blood_plateau and floor6_stairs
  setTile(101, 17, 'obsidian_floor', 'floor6_stairs');
  setTile(101, 18, 'obsidian_floor', 'floor6_stairs');
  setTile(
    FLOOR5_LANDMARKS.stairsDownPos.x,
    FLOOR5_LANDMARKS.stairsDownPos.y,
    'stairs_down',
    'floor6_stairs',
    { label: 'Спуск на 6-й этаж' }
  );
  placeBrazier(104, 15, 'floor6_stairs', true, 6, 'blood_gold');
  placeBrazier(104, 21, 'floor6_stairs', true, 6, 'blood_gold');
  addLight(FLOOR5_LANDMARKS.stairsDownPos.x, FLOOR5_LANDMARKS.stairsDownPos.y, 5, 'blood_gold');

  // =========================================================================
  // Monsters (15 regulars + 1 optional echo mini-boss + 1 boss = 17 total;
  //           ZERO in f5_entry_camp, f5_mid_camp, floor6_stairs;
  //           STRICTLY 1v1 orc_chief_latran in f5_blood_plateau;
  //           STRICTLY 1 orc_echo_bearer in f5_secret_chapel!)
  // =========================================================================
  const monsters: MonsterEntity[] = [
    // Outer Palisade (3): shieldbearer, javelineer, berserker
    makeMonster('f5_pal_shield_1', 'orc_shieldbearer', 39, 73, 'f5_outer_palisade', difficulty, {
      patrolPoints: [
        { x: 38, y: 73 },
        { x: 41, y: 73 },
      ],
    }),
    makeMonster('f5_pal_jav_1', 'orc_javelineer', 54, 73, 'f5_outer_palisade', difficulty, {
      patrolPoints: [
        { x: 52, y: 73 },
        { x: 56, y: 73 },
      ],
    }),
    makeMonster('f5_pal_bers_1', 'orc_berserker', 47, 76, 'f5_outer_palisade', difficulty),

    // Blood Sanctum (3): blood_shaman, shieldbearer, berserker
    makeMonster('f5_sanct_shaman_1', 'orc_blood_shaman', 89, 69, 'f5_blood_sanctum', difficulty),
    makeMonster('f5_sanct_shield_1', 'orc_shieldbearer', 83, 68, 'f5_blood_sanctum', difficulty),
    makeMonster('f5_sanct_bers_1', 'orc_berserker', 86, 73, 'f5_blood_sanctum', difficulty),

    // Drum Courtyard (4): honor_guard, blood_shaman, shieldbearer, javelineer
    makeMonster('f5_court_honor_1', 'orc_honor_guard', 57, 47, 'f5_drum_courtyard', difficulty),
    makeMonster('f5_court_shaman_1', 'orc_blood_shaman', 47, 47, 'f5_drum_courtyard', difficulty),
    makeMonster('f5_court_shield_1', 'orc_shieldbearer', 35, 47, 'f5_drum_courtyard', difficulty, {
      patrolPoints: [
        { x: 35, y: 44 },
        { x: 35, y: 50 },
      ],
    }),
    makeMonster('f5_court_jav_1', 'orc_javelineer', 52, 43, 'f5_drum_courtyard', difficulty),

    // War Bastion (3): honor_guard, javelineer, blood_shaman
    makeMonster('f5_bast_honor_1', 'orc_honor_guard', 80, 43, 'f5_war_bastion', difficulty, {
      patrolPoints: [
        { x: 78, y: 43 },
        { x: 82, y: 43 },
      ],
    }),
    makeMonster('f5_bast_jav_1', 'orc_javelineer', 94, 43, 'f5_war_bastion', difficulty),
    makeMonster('f5_bast_shaman_1', 'orc_blood_shaman', 91, 40, 'f5_war_bastion', difficulty),

    // Plateau Gate (2): shieldbearer, berserker
    makeMonster('f5_gate_shield_1', 'orc_shieldbearer', 40, 17, 'f5_plateau_gate', difficulty, {
      patrolPoints: [
        { x: 38, y: 16 },
        { x: 43, y: 19 },
      ],
    }),
    makeMonster('f5_gate_bers_1', 'orc_berserker', 50, 18, 'f5_plateau_gate', difficulty),

    // Secret Chapel optional mini-boss (1): orc_echo_bearer
    makeMonster('f5_echo_bearer', 'orc_echo_bearer', 14, 17, 'f5_secret_chapel', difficulty, {
      isEchoMiniBoss: true,
    }),

    // Blood Plateau Boss (strictly 1v1!): orc_chief_latran
    makeMonster(
      'boss_orc_chief_latran',
      'orc_chief_latran',
      FLOOR5_LANDMARKS.bossSpawnPos.x,
      FLOOR5_LANDMARKS.bossSpawnPos.y,
      'f5_blood_plateau',
      difficulty
    ),
  ];

  // =========================================================================
  // NPCs
  // =========================================================================
  const npcs: NpcEntity[] = [
    {
      id: 'lost_king_dwarf',
      name: 'Потерянный король',
      title: 'Лавка Орочьей Твердыни',
      x: FLOOR5_LANDMARKS.dwarfPos.x,
      y: FLOOR5_LANDMARKS.dwarfPos.y,
      spriteKey: 'dwarf_king',
      visible: true,
      disposition: 10,
      flags: { floor5Merchant: true },
    },
    {
      id: 'captive_blacksmith',
      name: 'Спасённый кузнец',
      title: 'Мастер наковальни',
      x: FLOOR5_LANDMARKS.blacksmithCampPos.x,
      y: FLOOR5_LANDMARKS.blacksmithCampPos.y,
      spriteKey: 'captive_blacksmith',
      visible: false,
      disposition: 25,
      flags: { rescued: true },
    },
    {
      id: 'balthazar_herald',
      name: 'Вестник Бальтазара',
      title: 'Голос Первого Клятвоприносца',
      x: FLOOR5_LANDMARKS.heraldPos.x,
      y: FLOOR5_LANDMARKS.heraldPos.y,
      spriteKey: 'balthazar_herald',
      visible: false,
      disposition: 15,
      flags: {},
    },
  ];

  // =========================================================================
  // Deterministic environmental decor (zero Math.random(), zero hints near secret_wall)
  // =========================================================================
  const blockedDecor = new Set<string>();
  const blockPt = (x: number, y: number) => blockedDecor.add(`${x},${y}`);
  blockPt(FLOOR5_LANDMARKS.spawnPos.x, FLOOR5_LANDMARKS.spawnPos.y);
  blockPt(FLOOR5_LANDMARKS.dwarfPos.x, FLOOR5_LANDMARKS.dwarfPos.y);
  blockPt(FLOOR5_LANDMARKS.blacksmithCampPos.x, FLOOR5_LANDMARKS.blacksmithCampPos.y);
  blockPt(FLOOR5_LANDMARKS.anvilPos.x, FLOOR5_LANDMARKS.anvilPos.y);
  blockPt(FLOOR5_LANDMARKS.midCampChestPos.x, FLOOR5_LANDMARKS.midCampChestPos.y);
  blockPt(FLOOR5_LANDMARKS.sanctumChestPos.x, FLOOR5_LANDMARKS.sanctumChestPos.y);
  blockPt(FLOOR5_LANDMARKS.secretBrickPos.x, FLOOR5_LANDMARKS.secretBrickPos.y);
  blockPt(FLOOR5_LANDMARKS.secretChestPos.x, FLOOR5_LANDMARKS.secretChestPos.y);
  blockPt(FLOOR5_LANDMARKS.tornBannerPos.x, FLOOR5_LANDMARKS.tornBannerPos.y);
  blockPt(FLOOR5_LANDMARKS.bossSpawnPos.x, FLOOR5_LANDMARKS.bossSpawnPos.y);
  blockPt(FLOOR5_LANDMARKS.bloodBrazierPos.x, FLOOR5_LANDMARKS.bloodBrazierPos.y);
  blockPt(FLOOR5_LANDMARKS.stairsDownPos.x, FLOOR5_LANDMARKS.stairsDownPos.y);
  blockPt(FLOOR5_LANDMARKS.heraldPos.x, FLOOR5_LANDMARKS.heraldPos.y);
  for (const d of FLOOR5_LANDMARKS.secretCrackedDrums) blockPt(d.x, d.y);
  for (const n of npcs) blockPt(n.x, n.y);
  for (const m of monsters) blockPt(m.x, m.y);
  // Keep area right in front of the flush secret wall completely bare of visual hints
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 3; dx++) {
      blockPt(FLOOR5_LANDMARKS.secretBrickPos.x + dx, FLOOR5_LANDMARKS.secretBrickPos.y + dy);
    }
  }

  const campDecor: Array<[number, number, TileDecorKind]> = [
    [6, 76, 'barrel'],
    [7, 79, 'barrel'],
    [13, 69, 'candles'],
    [17, 72, 'candles'],
    [10, 67, 'barrel'],
    [10, 38, 'barrel'],
    [14, 39, 'candles'],
    [16, 48, 'barrel'],
  ];
  for (const [cx, cy, cd] of campDecor) {
    const ct = tiles[cy]?.[cx];
    if (ct && ct.walkable && !ct.decor && !ct.noteText && !blockedDecor.has(`${cx},${cy}`)) {
      ct.decor = cd;
    }
  }

  const isDecorEligible = (x: number, y: number): boolean => {
    const t = tiles[y]![x]!;
    if (!t.walkable || t.decor || t.noteText || blockedDecor.has(`${x},${y}`)) return false;
    if (t.kind !== 'basalt_floor' && t.kind !== 'ash_floor' && t.kind !== 'obsidian_floor') {
      return false;
    }
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      const nb = tiles[y + dy]?.[x + dx];
      if (!nb) continue;
      if (
        nb.kind.startsWith('door_') ||
        nb.kind === 'stairs_down' ||
        nb.kind === 'secret_wall' ||
        nb.kind === 'chest_closed' ||
        nb.kind === 'lever_off' ||
        nb.kind === 'war_drum' ||
        nb.kind === 'blood_brazier'
      ) {
        return false;
      }
    }
    return true;
  };

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (!isDecorEligible(x, y)) continue;
      const t = tiles[y]![x]!;
      const r = hashCoord(x, y, 1021);
      if (t.sector === 'f5_entry_camp' || t.sector === 'f5_mid_camp') {
        if (r < 65) t.decor = r < 35 ? 'barrel' : 'candles';
      } else if (t.sector === 'f5_outer_palisade' || t.sector === 'f5_drum_courtyard') {
        if (r < 115) {
          const pick: readonly TileDecorKind[] = ['bones', 'cracks', 'rubble_small', 'ore_vein'];
          t.decor = pick[hashCoord(x, y, 1033) % pick.length]!;
        }
      } else if (t.sector === 'f5_war_bastion' || t.sector === 'f5_blood_sanctum') {
        if (r < 105) {
          const pick: readonly TileDecorKind[] = ['cracks', 'rubble_small', 'candles', 'bones'];
          t.decor = pick[hashCoord(x, y, 1051) % pick.length]!;
        }
      } else if (t.sector === 'f5_secret_chapel' || t.sector === 'floor6_stairs') {
        if (r < 95) {
          const pick: readonly TileDecorKind[] = ['candles', 'cracks', 'rubble_small'];
          t.decor = pick[hashCoord(x, y, 1069) % pick.length]!;
        }
      } else if (t.sector === 'f5_plateau_gate' || t.sector === 'f5_blood_plateau') {
        if (r < 95) {
          const pick: readonly TileDecorKind[] = ['bones', 'cracks', 'rubble_small'];
          t.decor = pick[hashCoord(x, y, 1087) % pick.length]!;
        }
      }
    }
  }

  return { tiles, lights, monsters, npcs };
}
