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

export const FLOOR4_WIDTH = 116;
export const FLOOR4_HEIGHT = 88;

export interface Floor4Landmarks {
  spawnPos: { x: number; y: number };
  dwarfPos: { x: number; y: number };
  blacksmithCampPos: { x: number; y: number };
  anvilPos: { x: number; y: number };
  midCampChestPos: { x: number; y: number };
  hearthChestPos: { x: number; y: number };
  altarPos: { x: number; y: number };
  altarArenaRect: { x1: number; y1: number; x2: number; y2: number };
  secretBrickPos: { x: number; y: number };
  secretChestPos: { x: number; y: number };
  secretRiddleBraziers: Array<{ x: number; y: number }>;
  bossDoorPos: Array<{ x: number; y: number }>;
  bossSpawnPos: { x: number; y: number };
  bossArenaRect: { x1: number; y1: number; x2: number; y2: number };
  stairsDownPos: { x: number; y: number };
}

export const FLOOR4_LANDMARKS: Floor4Landmarks = {
  spawnPos: { x: 10, y: 74 },
  dwarfPos: { x: 8, y: 70 },
  blacksmithCampPos: { x: 14, y: 70 },
  anvilPos: { x: 15, y: 70 },
  midCampChestPos: { x: 8, y: 45 },
  hearthChestPos: { x: 102, y: 43 },
  altarPos: { x: 87, y: 69 },
  altarArenaRect: { x1: 70, y1: 58, x2: 104, y2: 80 },
  secretBrickPos: { x: 20, y: 17 },
  secretChestPos: { x: 11, y: 17 },
  secretRiddleBraziers: [
    { x: 26, y: 66 },
    { x: 61, y: 38 },
    { x: 102, y: 36 },
  ],
  bossDoorPos: [
    { x: 61, y: 17 },
    { x: 61, y: 18 },
  ],
  bossSpawnPos: { x: 84, y: 18 },
  bossArenaRect: { x1: 62, y1: 6, x2: 100, y2: 29 },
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

export function buildFloor4(difficulty: DifficultyId): {
  tiles: FloorTile[][];
  lights: MapLight[];
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
} {
  const W = FLOOR4_WIDTH;
  const H = FLOOR4_HEIGHT;
  const tiles: FloorTile[][] = [];
  const lights: MapLight[] = [];

  for (let y = 0; y < H; y++) {
    const row: FloorTile[] = [];
    for (let x = 0; x < W; x++) {
      const def = tileDefaults('wall');
      row.push({
        kind: 'wall',
        variant: (x * 13 + y * 5) % 4,
        sector: 'f4_ash_gallery',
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
    label?: string
  ) => {
    setTile(
      x,
      y,
      lit ? 'brazier_lit' : 'brazier_unlit',
      sector,
      label ? { label } : {}
    );
    if (lit) addLight(x, y, radius, 'brazier');
  };

  const hashCoord = (x: number, y: number, salt = 0): number => {
    let h = Math.imul(x * 374761393 + y * 668265263 + salt * 1442695041, 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) % 1000;
  };

  // =========================================================================
  // 1. Entry Safe Camp (SW): x 4..20, y 66..80
  // =========================================================================
  carveRect(4, 66, 20, 80, 'basalt_floor', 'f4_entry_camp', 'ash_floor');
  carveRect(13, 69, 17, 72, 'obsidian_floor', 'f4_entry_camp');
  setTile(FLOOR4_LANDMARKS.anvilPos.x, FLOOR4_LANDMARKS.anvilPos.y, 'anvil', 'f4_entry_camp', {
    label: 'Походная наковальня',
  });
  placeBrazier(6, 68, 'f4_entry_camp', true, 7);
  placeBrazier(18, 68, 'f4_entry_camp', true, 7);
  placeBrazier(6, 78, 'f4_entry_camp', true, 6);
  placeBrazier(18, 78, 'f4_entry_camp', true, 6);
  addLight(FLOOR4_LANDMARKS.anvilPos.x, FLOOR4_LANDMARKS.anvilPos.y, 4, 'torch');

  setTile(5, 74, 'crate', 'f4_entry_camp', { lootSeed: 901, label: 'Ящик припасов' });
  setTile(5, 75, 'crate', 'f4_entry_camp', { lootSeed: 902, label: 'Ящик лагеря' });
  setTile(18, 76, 'crate', 'f4_entry_camp', { lootSeed: 903, label: 'Походный короб' });
  setTile(12, 73, 'basalt_floor', 'f4_entry_camp', {
    noteTitle: 'Памятка у очага',
    noteText:
      '«Орки чертогов держат Железную Стражу — тупой натиск лишь вязнет в стали. Жди паузы или сбивай стойку [Сокрушительным ударом] и тяжёлым клинком. Береги дыхание в тучах пепла и отбрасывай врагов в раскалённые угли.»',
  });

  // Entry -> Ash Gallery corridor (framed iron door at 21, 74)
  carveRect(21, 73, 23, 75, 'ash_floor', 'f4_ash_gallery');
  setTile(21, 73, 'wall', 'f4_ash_gallery');
  setTile(21, 75, 'wall', 'f4_ash_gallery');
  setTile(21, 74, 'door_iron', 'f4_ash_gallery', { label: 'Железная дверь в Пепельную галерею' });

  // =========================================================================
  // 2. Ash Gallery (S-central): x 24..64, y 64..82
  // =========================================================================
  carveRect(24, 64, 64, 82, 'ash_floor', 'f4_ash_gallery', 'basalt_floor');
  for (const [px, py] of [
    [31, 68],
    [31, 78],
    [44, 68],
    [44, 78],
    [57, 68],
    [57, 78],
  ] as const) {
    setTile(px, py, 'pillar', 'f4_ash_gallery');
  }

  // Patches of choking ash (flankable routes remain open)
  carveRect(34, 69, 37, 72, 'choking_ash', 'f4_ash_gallery');
  carveRect(47, 75, 51, 78, 'choking_ash', 'f4_ash_gallery');
  carveRect(56, 71, 59, 73, 'choking_ash', 'f4_ash_gallery');

  // Ember bed alcoves for knockback plays
  carveRect(35, 79, 38, 81, 'ember_bed', 'f4_ash_gallery');
  carveRect(48, 65, 52, 67, 'ember_bed', 'f4_ash_gallery');
  carveRect(60, 76, 62, 78, 'ember_bed', 'f4_ash_gallery');
  addLight(36, 80, 4, 'ember');
  addLight(50, 66, 4, 'ember');
  addLight(61, 77, 3, 'ember');

  // Secret riddle brazier #0 (SW/gallery wing)
  placeBrazier(26, 66, 'f4_ash_gallery', false, 6, 'Потухший очаг пепла [E]');
  setTile(28, 66, 'ash_floor', 'f4_ash_gallery', {
    noteTitle: 'Выбитый знак у очага',
    noteText:
      '«Первый из трёх уснувших очагов чертога. Вспыхнут все три — печать северного камня падёт.»',
  });

  // Ambient braziers & tactical props
  placeBrazier(26, 80, 'f4_ash_gallery', true, 5);
  placeBrazier(41, 66, 'f4_ash_gallery', true, 5);
  placeBrazier(62, 66, 'f4_ash_gallery', true, 5);
  placeBrazier(62, 80, 'f4_ash_gallery', true, 5);
  setTile(26, 78, 'crate', 'f4_ash_gallery', { lootSeed: 904, label: 'Обгоревший ящик' });
  setTile(61, 80, 'crate', 'f4_ash_gallery', { lootSeed: 905, label: 'Ящик караула' });
  setTile(39, 73, 'oil_barrel', 'f4_ash_gallery', { label: 'Бочка с маслом' });
  setTile(53, 73, 'oil_barrel', 'f4_ash_gallery', { label: 'Бочка с маслом' });

  // Ash Gallery -> Balthazar War-Shrine corridor (framed iron door at 67, 69)
  carveRect(65, 68, 69, 70, 'ash_floor', 'f4_ash_gallery');
  setTile(67, 68, 'wall', 'f4_ash_gallery');
  setTile(67, 70, 'wall', 'f4_ash_gallery');
  setTile(67, 69, 'door_iron', 'f4_ash_gallery', { label: 'Врата к Святилищу Бальтазара' });

  // Ash Gallery -> Guard Hall corridor (framed iron door at 44, 61)
  carveRect(43, 59, 45, 63, 'basalt_floor', 'f4_guard_hall');
  setTile(43, 61, 'wall', 'f4_guard_hall');
  setTile(45, 61, 'wall', 'f4_guard_hall');
  setTile(44, 61, 'door_iron', 'f4_guard_hall', { label: 'Дверь в Зал Пепельной Стражи' });

  // =========================================================================
  // 3. Balthazar War-Shrine Arena (SE): x 70..104, y 58..80 (NO regular monsters!)
  // =========================================================================
  carveRect(70, 58, 104, 80, 'obsidian_floor', 'f4_balthazar_arena');
  // Beveled octagonal shrine corners
  for (const [cx, cy] of [
    [70, 58], [71, 58], [70, 59],
    [104, 58], [103, 58], [104, 59],
    [70, 80], [71, 80], [70, 79],
    [104, 80], [103, 80], [104, 79],
  ] as const) {
    setTile(cx, cy, 'wall', 'f4_balthazar_arena');
  }
  // Crimson carpet approach and symmetric sanctum axis
  carveRect(70, 68, 84, 70, 'carpet_crimson', 'f4_balthazar_arena');
  carveRect(90, 68, 101, 70, 'carpet_crimson', 'f4_balthazar_arena');
  // Arcane rune halo surrounding the altar
  for (let y = 67; y <= 71; y++) {
    for (let x = 85; x <= 89; x++) {
      if (x === FLOOR4_LANDMARKS.altarPos.x && y === FLOOR4_LANDMARKS.altarPos.y) continue;
      setTile(x, y, 'arcane_rune_floor', 'f4_balthazar_arena');
    }
  }
  setTile(FLOOR4_LANDMARKS.altarPos.x, FLOOR4_LANDMARKS.altarPos.y, 'altar_balthazar', 'f4_balthazar_arena', {
    label: 'Алтарь Бальтазара [E]',
  });
  addLight(FLOOR4_LANDMARKS.altarPos.x, FLOOR4_LANDMARKS.altarPos.y, 10, 'balthazar');

  // 4 flanking monumental pillars
  for (const [px, py] of [
    [78, 63],
    [78, 75],
    [96, 63],
    [96, 75],
  ] as const) {
    setTile(px, py, 'pillar', 'f4_balthazar_arena');
    addLight(px, py, 5, 'balthazar');
  }
  placeBrazier(74, 61, 'f4_balthazar_arena', true, 6);
  placeBrazier(74, 77, 'f4_balthazar_arena', true, 6);
  placeBrazier(100, 61, 'f4_balthazar_arena', true, 6);
  placeBrazier(100, 77, 'f4_balthazar_arena', true, 6);

  setTile(72, 69, 'carpet_crimson', 'f4_balthazar_arena', {
    noteTitle: 'Обет Бальтазара',
    noteText:
      '«Здесь испытывают клинок три волны пепла и крови. Всякий, кто примет вызов, обязан достоять до конца — а чистая победа без единого глотка эликсира прославит воина пред алтарём.»',
  });

  // =========================================================================
  // 4. Mid-Floor Safe Camp (W-central): x 5..19, y 36..54 (NO monsters!)
  // =========================================================================
  carveRect(5, 36, 19, 54, 'basalt_floor', 'f4_mid_camp', 'ash_floor');
  placeBrazier(7, 38, 'f4_mid_camp', true, 7);
  placeBrazier(17, 38, 'f4_mid_camp', true, 6);
  placeBrazier(7, 52, 'f4_mid_camp', true, 6);
  placeBrazier(17, 52, 'f4_mid_camp', true, 6);
  setTile(FLOOR4_LANDMARKS.midCampChestPos.x, FLOOR4_LANDMARKS.midCampChestPos.y, 'chest_closed', 'f4_mid_camp', {
    label: 'Сундук привала',
  });
  setTile(6, 42, 'crate', 'f4_mid_camp', { lootSeed: 906, label: 'Ящик припасов' });
  setTile(6, 48, 'crate', 'f4_mid_camp', { lootSeed: 907, label: 'Походный ящик' });
  setTile(15, 51, 'crate', 'f4_mid_camp', { lootSeed: 908, label: 'Ящик с бинтами' });
  setTile(12, 42, 'basalt_floor', 'f4_mid_camp', {
    noteTitle: 'Уголёк привала',
    noteText:
      '«Пепельные патрули не суются к этому очагу. Омой ожоги, наложи шину и переведи дух, прежде чем идти к Залу Вождя и восточным горнам.»',
  });

  // Mid Camp -> Guard Hall corridor (framed iron door at 21, 46)
  carveRect(20, 45, 23, 47, 'basalt_floor', 'f4_mid_camp');
  setTile(21, 45, 'wall', 'f4_mid_camp');
  setTile(21, 47, 'wall', 'f4_mid_camp');
  setTile(21, 46, 'door_iron', 'f4_mid_camp', { label: 'Железная дверь к привалу' });

  // =========================================================================
  // 5. Guard Hall — Dueling Cloister (Central): x 24..64, y 36..58
  // =========================================================================
  carveRect(24, 36, 64, 58, 'basalt_floor', 'f4_guard_hall');
  carveRect(34, 43, 54, 51, 'ash_floor', 'f4_guard_hall');

  // Tactical pillars for dueling & shove-stuns
  for (const [px, py] of [
    [32, 41],
    [32, 53],
    [44, 41],
    [44, 53],
    [56, 41],
    [56, 53],
  ] as const) {
    setTile(px, py, 'pillar', 'f4_guard_hall');
  }

  // Tactical ash clouds & ember troughs inside the cloister
  setTile(38, 45, 'choking_ash', 'f4_guard_hall');
  setTile(38, 46, 'choking_ash', 'f4_guard_hall');
  setTile(39, 45, 'choking_ash', 'f4_guard_hall');
  setTile(49, 49, 'choking_ash', 'f4_guard_hall');
  setTile(50, 48, 'choking_ash', 'f4_guard_hall');
  setTile(50, 49, 'choking_ash', 'f4_guard_hall');

  carveRect(35, 38, 36, 39, 'ember_bed', 'f4_guard_hall');
  carveRect(52, 55, 53, 56, 'ember_bed', 'f4_guard_hall');
  addLight(35, 38, 4, 'ember');
  addLight(52, 55, 4, 'ember');

  // Secret riddle brazier #1 (guard hall wing)
  placeBrazier(61, 38, 'f4_guard_hall', false, 6, 'Потухший очаг пепла [E]');
  setTile(60, 40, 'basalt_floor', 'f4_guard_hall', {
    noteTitle: 'Наказ пепельной стражи',
    noteText:
      '«Три тёмных очага хранят память древних воителей: один в южной галерее, второй в зале стражи, третий у восточных горнов. Когда все три вспыхнут, северный камень у Врат Вождя отступит.»',
  });

  // Lit ambient braziers & props
  placeBrazier(26, 40, 'f4_guard_hall', true, 6);
  placeBrazier(26, 54, 'f4_guard_hall', true, 6);
  placeBrazier(62, 54, 'f4_guard_hall', true, 6);
  placeBrazier(40, 38, 'f4_guard_hall', true, 5);
  placeBrazier(48, 38, 'f4_guard_hall', true, 5);
  setTile(26, 38, 'crate', 'f4_guard_hall', { lootSeed: 909, label: 'Ящик стражи' });
  setTile(26, 56, 'crate', 'f4_guard_hall', { lootSeed: 910, label: 'Ящик с железом' });
  setTile(62, 56, 'crate', 'f4_guard_hall', { lootSeed: 911, label: 'Ящик с углём' });
  setTile(40, 52, 'oil_barrel', 'f4_guard_hall', { label: 'Бочка с маслом' });
  setTile(48, 42, 'oil_barrel', 'f4_guard_hall', { label: 'Бочка с маслом' });

  // Shortcut lever -> locked shortcut gate connecting Guard Hall NW to Warlord Gate (never bypasses door_boss!)
  carveRect(28, 29, 28, 34, 'basalt_floor', 'f4_warlord_gate');
  setTile(27, 35, 'wall', 'f4_guard_hall');
  setTile(29, 35, 'wall', 'f4_guard_hall');
  setTile(28, 35, 'door_shortcut', 'f4_guard_hall', {
    walkable: false,
    transparent: false,
    label: 'Решётка обходного хода',
  });
  setTile(62, 43, 'lever_off', 'f4_guard_hall', {
    leverTarget: { x: 28, y: 35 },
    label: 'Рычаг обходных ворот',
  });

  // Guard Hall -> Ember Hearth corridor (framed iron door at 67, 43)
  carveRect(65, 42, 66, 44, 'basalt_floor', 'f4_guard_hall');
  carveRect(67, 42, 69, 44, 'ash_floor', 'f4_ember_hearth');
  setTile(67, 42, 'wall', 'f4_ember_hearth');
  setTile(67, 44, 'wall', 'f4_ember_hearth');
  setTile(67, 43, 'door_iron', 'f4_ember_hearth', { label: 'Дверь в Горнило углей' });

  // Guard Hall -> Warlord Gate main corridor (framed iron door at 44, 32)
  carveRect(43, 29, 45, 35, 'basalt_floor', 'f4_warlord_gate');
  setTile(43, 32, 'wall', 'f4_warlord_gate');
  setTile(45, 32, 'wall', 'f4_warlord_gate');
  setTile(44, 32, 'door_iron', 'f4_warlord_gate', { label: 'Врата к Преддверию Вождя' });

  // =========================================================================
  // 6. Ember Hearth — Furnace Hall (E-central): x 70..104, y 34..52
  // =========================================================================
  carveRect(70, 34, 104, 52, 'basalt_floor', 'f4_ember_hearth', 'ash_floor');

  // Iron grate cross-bridges
  carveRect(72, 42, 100, 44, 'iron_grate_floor', 'f4_ember_hearth');
  carveRect(84, 36, 88, 50, 'iron_grate_floor', 'f4_ember_hearth');

  // Broad ember bed furnace troughs flanking the bridges
  carveRect(74, 36, 81, 38, 'ember_bed', 'f4_ember_hearth');
  carveRect(74, 48, 81, 50, 'ember_bed', 'f4_ember_hearth');
  carveRect(90, 36, 97, 38, 'ember_bed', 'f4_ember_hearth');
  carveRect(90, 48, 97, 50, 'ember_bed', 'f4_ember_hearth');
  addLight(77, 37, 6, 'forge');
  addLight(77, 49, 6, 'forge');
  addLight(93, 37, 6, 'forge');
  addLight(93, 49, 6, 'forge');

  // Choking ash vents around the center grate
  carveRect(80, 40, 82, 41, 'choking_ash', 'f4_ember_hearth');
  carveRect(80, 45, 82, 46, 'choking_ash', 'f4_ember_hearth');
  carveRect(92, 40, 94, 41, 'choking_ash', 'f4_ember_hearth');
  carveRect(92, 45, 94, 46, 'choking_ash', 'f4_ember_hearth');

  for (const [px, py] of [
    [76, 41],
    [76, 45],
    [98, 41],
    [98, 45],
  ] as const) {
    setTile(px, py, 'pillar', 'f4_ember_hearth');
  }

  // Secret riddle brazier #2 (east furnace hall)
  placeBrazier(102, 36, 'f4_ember_hearth', false, 6, 'Потухший очаг пепла [E]');
  setTile(100, 36, 'ash_floor', 'f4_ember_hearth', {
    noteTitle: 'Зов третьего очага',
    noteText: '«Последний остывший очаг у горнов. Вдохни в него огонь — и печать дрогнет.»',
  });

  // Hearth supply chest & props
  setTile(FLOOR4_LANDMARKS.hearthChestPos.x, FLOOR4_LANDMARKS.hearthChestPos.y, 'chest_closed', 'f4_ember_hearth', {
    label: 'Сундук кузнечного горна',
  });
  setTile(73, 41, 'oil_barrel', 'f4_ember_hearth', { label: 'Бочка с маслом' });
  setTile(83, 39, 'oil_barrel', 'f4_ember_hearth', { label: 'Бочка с маслом' });
  setTile(83, 47, 'oil_barrel', 'f4_ember_hearth', { label: 'Бочка с маслом' });
  setTile(99, 45, 'oil_barrel', 'f4_ember_hearth', { label: 'Бочка с маслом' });
  placeBrazier(72, 35, 'f4_ember_hearth', true, 6);
  placeBrazier(72, 51, 'f4_ember_hearth', true, 6);
  placeBrazier(102, 50, 'f4_ember_hearth', true, 6);

  // =========================================================================
  // 7. Warlord Gate — Pre-Boss Antechamber (N-central): x 21..60, y 8..28
  // =========================================================================
  carveRect(21, 8, 60, 28, 'ash_floor', 'f4_warlord_gate', 'basalt_floor');
  carveRect(28, 17, 60, 18, 'carpet_crimson', 'f4_warlord_gate');
  for (const [px, py] of [
    [34, 12],
    [34, 23],
    [48, 12],
    [48, 23],
  ] as const) {
    setTile(px, py, 'pillar', 'f4_warlord_gate');
  }
  placeBrazier(26, 10, 'f4_warlord_gate', true, 5);
  placeBrazier(26, 26, 'f4_warlord_gate', true, 5);
  placeBrazier(54, 14, 'f4_warlord_gate', true, 6);
  placeBrazier(54, 21, 'f4_warlord_gate', true, 6);
  placeBrazier(59, 15, 'f4_warlord_gate', true, 6);
  placeBrazier(59, 20, 'f4_warlord_gate', true, 6);

  setTile(52, 22, 'stele', 'f4_warlord_gate', {
    label: 'Каменная стела у врат',
    noteTitle: 'Последний завет бойца',
    noteText:
      '«За этими вратами ждёт поединок один на один — без свиты и уловок. Угли по краям выжгут кожу, пепел собьёт дыхание, но прячься за колонны от таранного рывка. Чистая победа принесёт достойную награду.»',
  });

  // Solid north-south wall separating Warlord Gate and Boss Arena, with double crimson boss doors at x=61
  for (let y = 6; y <= 29; y++) {
    setTile(61, y, 'wall', 'f4_boss_arena');
  }
  for (const bd of FLOOR4_LANDMARKS.bossDoorPos) {
    setTile(bd.x, bd.y, 'door_boss', 'f4_warlord_gate', { label: 'Врата Поединка Вождя' });
    addLight(bd.x, bd.y, 4, 'boss');
  }

  // =========================================================================
  // 8. Secret Sanctum (W-north): x 5..18, y 6..26 — ZERO visual hints on x=20 wall!
  // =========================================================================
  carveRect(5, 6, 18, 26, 'obsidian_floor', 'f4_secret_sanctum', 'basalt_floor');
  // Hidden threshold tile behind the flush secret wall at (20, 17)
  setTile(19, 17, 'obsidian_floor', 'f4_secret_sanctum');
  setTile(FLOOR4_LANDMARKS.secretBrickPos.x, FLOOR4_LANDMARKS.secretBrickPos.y, 'secret_wall', 'f4_warlord_gate');

  for (let y = 15; y <= 19; y++) {
    for (let x = 9; x <= 13; x++) {
      if (x === FLOOR4_LANDMARKS.secretChestPos.x && y === FLOOR4_LANDMARKS.secretChestPos.y) continue;
      setTile(x, y, 'arcane_rune_floor', 'f4_secret_sanctum');
    }
  }
  setTile(FLOOR4_LANDMARKS.secretChestPos.x, FLOOR4_LANDMARKS.secretChestPos.y, 'chest_closed', 'f4_secret_sanctum', {
    label: 'Сундук древнего святилища',
  });
  setTile(11, 14, 'stele', 'f4_secret_sanctum', {
    label: 'Скрижаль древнего воителя',
    noteTitle: 'Скрижаль древнего воителя',
    noteText:
      '«Ты разжёг три спящих очага и вошёл в забытый чертог без дрожи. Пусть закалённая сталь и гибкий шаг служат тебе в последнем бою.» (+1 СИЛ, +1 ЛОВ при осмотре)',
  });
  setTile(7, 8, 'crate', 'f4_secret_sanctum', { lootSeed: 912, label: 'Реликтовый ящик' });
  setTile(7, 24, 'crate', 'f4_secret_sanctum', { lootSeed: 913, label: 'Реликтовый ящик' });
  setTile(16, 8, 'crate', 'f4_secret_sanctum', { lootSeed: 914, label: 'Ящик святилища' });
  setTile(16, 24, 'crate', 'f4_secret_sanctum', { lootSeed: 915, label: 'Ящик святилища' });
  // Internal light only (wall is opaque so nothing leaks outside)
  addLight(FLOOR4_LANDMARKS.secretChestPos.x, FLOOR4_LANDMARKS.secretChestPos.y, 5, 'arcane');

  // =========================================================================
  // 9. Boss Arena (NE): x 62..100, y 6..29 — STRICTLY 1v1 honorable duel!
  //    ZERO backdoor bypassing door_boss; only other exit is east to floor5_stairs.
  // =========================================================================
  carveRect(62, 6, 100, 29, 'obsidian_floor', 'f4_boss_arena');
  // Beveled octagonal arena corners
  for (const [cx, cy] of [
    [62, 6], [63, 6], [62, 7],
    [100, 6], [99, 6], [100, 7],
    [62, 29], [63, 29], [62, 28],
    [100, 29], [99, 29], [100, 28],
  ] as const) {
    setTile(cx, cy, 'wall', 'f4_boss_arena');
  }
  carveRect(68, 10, 94, 25, 'ash_floor', 'f4_boss_arena');
  carveRect(62, 17, 67, 18, 'carpet_crimson', 'f4_boss_arena');

  // 4 well-spaced tactical pillars for luring orc_rush
  for (const [px, py] of [
    [74, 12],
    [74, 24],
    [90, 12],
    [90, 24],
  ] as const) {
    setTile(px, py, 'pillar', 'f4_boss_arena');
  }

  // Starting corner ember bed hearths (Phase 2 ignites outer ring dynamically)
  carveRect(65, 8, 66, 9, 'ember_bed', 'f4_boss_arena');
  carveRect(65, 26, 66, 27, 'ember_bed', 'f4_boss_arena');
  carveRect(96, 8, 97, 9, 'ember_bed', 'f4_boss_arena');
  carveRect(96, 26, 97, 27, 'ember_bed', 'f4_boss_arena');
  addLight(65, 8, 4, 'ember');
  addLight(65, 26, 4, 'ember');
  addLight(96, 8, 4, 'ember');
  addLight(96, 26, 4, 'ember');

  placeBrazier(68, 7, 'f4_boss_arena', true, 6);
  placeBrazier(68, 28, 'f4_boss_arena', true, 6);
  placeBrazier(94, 7, 'f4_boss_arena', true, 6);
  placeBrazier(94, 28, 'f4_boss_arena', true, 6);

  // =========================================================================
  // 10. Sealed Exit to Floor 5 (Far NE): x 102..112, y 12..24 (sector-gated)
  // =========================================================================
  carveRect(102, 12, 112, 24, 'obsidian_floor', 'floor5_stairs', 'basalt_floor');
  // Framed east exit opening between f4_boss_arena and floor5_stairs
  setTile(101, 17, 'obsidian_floor', 'floor5_stairs');
  setTile(101, 18, 'obsidian_floor', 'floor5_stairs');
  setTile(FLOOR4_LANDMARKS.stairsDownPos.x, FLOOR4_LANDMARKS.stairsDownPos.y, 'stairs_down', 'floor5_stairs', {
    label: 'Спуск на 5-й этаж',
  });
  placeBrazier(104, 15, 'floor5_stairs', true, 6);
  placeBrazier(104, 21, 'floor5_stairs', true, 6);
  addLight(FLOOR4_LANDMARKS.stairsDownPos.x, FLOOR4_LANDMARKS.stairsDownPos.y, 5, 'brazier');

  // =========================================================================
  // Monsters (ZERO in safe camps, Balthazar shrine, secret sanctum, stairs;
  //           STRICTLY 1v1 boss in f4_boss_arena!)
  // =========================================================================
  const monsters: MonsterEntity[] = [
    // Ash Gallery (4 orcs)
    makeMonster('f4_gal_sword_1', 'orc_swordsman', 38, 74, 'f4_ash_gallery', difficulty, {
      patrolPoints: [
        { x: 38, y: 74 },
        { x: 42, y: 74 },
      ],
    }),
    makeMonster('f4_gal_spear_1', 'orc_spearman', 50, 72, 'f4_ash_gallery', difficulty, {
      patrolPoints: [
        { x: 48, y: 72 },
        { x: 52, y: 72 },
      ],
    }),
    makeMonster('f4_gal_brawl_1', 'orc_brawler', 45, 76, 'f4_ash_gallery', difficulty),
    makeMonster('f4_gal_sword_2', 'orc_swordsman', 55, 69, 'f4_ash_gallery', difficulty),

    // Guard Hall dueling squad (2 swordsmen, 1 spearman, 1 brawler, 1 elite)
    makeMonster('f4_guard_sword_1', 'orc_swordsman', 35, 47, 'f4_guard_hall', difficulty, {
      patrolPoints: [
        { x: 35, y: 44 },
        { x: 35, y: 50 },
      ],
    }),
    makeMonster('f4_guard_spear_1', 'orc_spearman', 44, 47, 'f4_guard_hall', difficulty),
    makeMonster('f4_guard_brawl_1', 'orc_brawler', 41, 49, 'f4_guard_hall', difficulty),
    makeMonster('f4_guard_sword_2', 'orc_swordsman', 52, 44, 'f4_guard_hall', difficulty),
    makeMonster('f4_guard_elite_1', 'orc_elite', 58, 47, 'f4_guard_hall', difficulty),

    // Ember Hearth furnace squad (elite + brawler + spearman)
    makeMonster('f4_hearth_spear_1', 'orc_spearman', 78, 43, 'f4_ember_hearth', difficulty, {
      patrolPoints: [
        { x: 76, y: 43 },
        { x: 81, y: 43 },
      ],
    }),
    makeMonster('f4_hearth_brawl_1', 'orc_brawler', 86, 43, 'f4_ember_hearth', difficulty),
    makeMonster('f4_hearth_elite_1', 'orc_elite', 95, 43, 'f4_ember_hearth', difficulty),

    // Warlord Gate vanguard (elite + swordsman)
    makeMonster('f4_gate_sword_1', 'orc_swordsman', 40, 17, 'f4_warlord_gate', difficulty, {
      patrolPoints: [
        { x: 38, y: 16 },
        { x: 43, y: 19 },
      ],
    }),
    makeMonster('f4_gate_elite_1', 'orc_elite', 51, 18, 'f4_warlord_gate', difficulty),

    // Boss: Orc Warrior Boss (strictly 1v1!)
    makeMonster(
      'boss_orc_warrior',
      'orc_warrior_boss',
      FLOOR4_LANDMARKS.bossSpawnPos.x,
      FLOOR4_LANDMARKS.bossSpawnPos.y,
      'f4_boss_arena',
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
      title: 'Лавка Пепельных Чертогов',
      x: FLOOR4_LANDMARKS.dwarfPos.x,
      y: FLOOR4_LANDMARKS.dwarfPos.y,
      spriteKey: 'dwarf_king',
      visible: true,
      disposition: 10,
      flags: { floor4Merchant: true },
    },
    {
      id: 'captive_blacksmith',
      name: 'Спасённый кузнец',
      title: 'Мастер наковальни',
      x: FLOOR4_LANDMARKS.blacksmithCampPos.x,
      y: FLOOR4_LANDMARKS.blacksmithCampPos.y,
      spriteKey: 'captive_blacksmith',
      visible: false,
      disposition: 25,
      flags: { rescued: true },
    },
    {
      id: 'balthazar_altar',
      name: 'Алтарь Бальтазара',
      title: 'Бог Войны и Победы',
      x: FLOOR4_LANDMARKS.altarPos.x,
      y: FLOOR4_LANDMARKS.altarPos.y,
      spriteKey: 'altar_balthazar',
      visible: false,
      disposition: 0,
      flags: {},
    },
  ];

  // =========================================================================
  // Deterministic environmental decor (no Math.random(), zero hints near secret_wall)
  // =========================================================================
  const blockedDecor = new Set<string>();
  const blockPt = (x: number, y: number) => blockedDecor.add(`${x},${y}`);
  blockPt(FLOOR4_LANDMARKS.spawnPos.x, FLOOR4_LANDMARKS.spawnPos.y);
  blockPt(FLOOR4_LANDMARKS.dwarfPos.x, FLOOR4_LANDMARKS.dwarfPos.y);
  blockPt(FLOOR4_LANDMARKS.blacksmithCampPos.x, FLOOR4_LANDMARKS.blacksmithCampPos.y);
  blockPt(FLOOR4_LANDMARKS.anvilPos.x, FLOOR4_LANDMARKS.anvilPos.y);
  blockPt(FLOOR4_LANDMARKS.midCampChestPos.x, FLOOR4_LANDMARKS.midCampChestPos.y);
  blockPt(FLOOR4_LANDMARKS.hearthChestPos.x, FLOOR4_LANDMARKS.hearthChestPos.y);
  blockPt(FLOOR4_LANDMARKS.altarPos.x, FLOOR4_LANDMARKS.altarPos.y);
  blockPt(FLOOR4_LANDMARKS.secretBrickPos.x, FLOOR4_LANDMARKS.secretBrickPos.y);
  blockPt(FLOOR4_LANDMARKS.secretChestPos.x, FLOOR4_LANDMARKS.secretChestPos.y);
  blockPt(FLOOR4_LANDMARKS.bossSpawnPos.x, FLOOR4_LANDMARKS.bossSpawnPos.y);
  blockPt(FLOOR4_LANDMARKS.stairsDownPos.x, FLOOR4_LANDMARKS.stairsDownPos.y);
  for (const rb of FLOOR4_LANDMARKS.secretRiddleBraziers) blockPt(rb.x, rb.y);
  for (const n of npcs) blockPt(n.x, n.y);
  for (const m of monsters) blockPt(m.x, m.y);
  // Keep area right in front of the flush secret wall completely bare of visual hints
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 3; dx++) {
      blockPt(FLOOR4_LANDMARKS.secretBrickPos.x + dx, FLOOR4_LANDMARKS.secretBrickPos.y + dy);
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
        nb.kind === 'altar_balthazar' ||
        nb.kind === 'chest_closed' ||
        nb.kind === 'lever_off'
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
      const r = hashCoord(x, y, 811);
      if (t.sector === 'f4_entry_camp' || t.sector === 'f4_mid_camp') {
        if (r < 65) t.decor = r < 35 ? 'barrel' : 'candles';
      } else if (t.sector === 'f4_ash_gallery' || t.sector === 'f4_guard_hall') {
        if (r < 115) {
          const pick: readonly TileDecorKind[] = ['bones', 'cracks', 'rubble_small', 'ore_vein'];
          t.decor = pick[hashCoord(x, y, 919) % pick.length]!;
        }
      } else if (t.sector === 'f4_ember_hearth') {
        if (r < 110) {
          const pick: readonly TileDecorKind[] = ['cracks', 'rubble_small', 'ore_vein', 'bones'];
          t.decor = pick[hashCoord(x, y, 947) % pick.length]!;
        }
      } else if (t.sector === 'f4_balthazar_arena' || t.sector === 'f4_secret_sanctum' || t.sector === 'floor5_stairs') {
        if (r < 95) {
          const pick: readonly TileDecorKind[] = ['candles', 'cracks', 'rubble_small'];
          t.decor = pick[hashCoord(x, y, 971) % pick.length]!;
        }
      } else if (t.sector === 'f4_warlord_gate' || t.sector === 'f4_boss_arena') {
        if (r < 95) {
          const pick: readonly TileDecorKind[] = ['bones', 'cracks', 'rubble_small'];
          t.decor = pick[hashCoord(x, y, 991) % pick.length]!;
        }
      }
    }
  }

  return { tiles, lights, monsters, npcs };
}
