import type {
  DifficultyId,
  FloorTile,
  MapLight,
  MonsterEntity,
  NpcEntity,
  SectorId,
} from '../../core/types/index.ts';
import { buildFloor1, FLOOR1_HEIGHT, FLOOR1_LANDMARKS, FLOOR1_WIDTH } from './floor01.ts';
import { buildFloor2, FLOOR2_HEIGHT, FLOOR2_LANDMARKS, FLOOR2_WIDTH } from './floor02.ts';
import { buildFloor3, FLOOR3_HEIGHT, FLOOR3_LANDMARKS, FLOOR3_WIDTH } from './floor03.ts';
import { buildFloor4, FLOOR4_HEIGHT, FLOOR4_LANDMARKS, FLOOR4_WIDTH } from './floor04.ts';
import { buildFloor5, FLOOR5_HEIGHT, FLOOR5_LANDMARKS, FLOOR5_WIDTH } from './floor05.ts';

export interface BuiltFloor {
  tiles: FloorTile[][];
  lights: MapLight[];
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
}

export interface ChestLootDef {
  items: Array<{ itemId: string; count: number }>;
  logText: string;
  toastText: string;
}

export interface FloorLandmarksCommon {
  bossDoorPos?: Array<{ x: number; y: number }>;
  lifeSpringCenter?: { x: number; y: number };
  secretBrickPos?: { x: number; y: number };
  secretRiddleBraziers?: Array<{ x: number; y: number }>;
  secretCrackedDrums?: Array<{ x: number; y: number }>;
  tornBannerPos?: { x: number; y: number };
  bloodBrazierPos?: { x: number; y: number };
  heraldPos?: { x: number; y: number };
  altarPos?: { x: number; y: number };
  anvilPos?: { x: number; y: number };
  cagePos?: { x: number; y: number };
  stairsDownPos: { x: number; y: number };
  bossArenaRect?: { x1: number; y1: number; x2: number; y2: number };
  altarArenaRect?: { x1: number; y1: number; x2: number; y2: number };
  ambushTriggerRect?: { x1: number; y1: number; x2: number; y2: number };
  floor2DwarfPos?: { x: number; y: number };
  blacksmithCampPos?: { x: number; y: number };
}

export interface FloorDef {
  id: number;
  name: string;
  width: number;
  height: number;
  entrySector: SectorId;
  spawnPos: { x: number; y: number };
  darkSectors: SectorId[];
  bossArenaSector?: SectorId;
  stairsSector?: SectorId;
  chestLoot: Record<string, ChestLootDef>;
  landmarks: FloorLandmarksCommon;
  build(difficulty: DifficultyId): BuiltFloor;
}

const FLOOR_REGISTRY: Record<number, FloorDef> = {
  1: {
    id: 1,
    name: 'Деревня и Крысиные катакомбы',
    width: FLOOR1_WIDTH,
    height: FLOOR1_HEIGHT,
    entrySector: 'village',
    spawnPos: { ...FLOOR1_LANDMARKS.villageSpawn },
    darkSectors: ['deep_warrens', 'secret_corridor', 'boss_arena'],
    bossArenaSector: 'boss_arena',
    stairsSector: 'floor2_stairs',
    chestLoot: {
      [`${FLOOR1_LANDMARKS.secretChestPos.x},${FLOOR1_LANDMARKS.secretChestPos.y}`]: {
        items: [
          { itemId: 'staff_of_flame', count: 1 },
          { itemId: 'sharpening_stone', count: 1 },
        ],
        logText:
          '[ Сундук открыт! Получено: Посох пламени (магия Огненный шар) и Древний точильный камень! ]',
        toastText: '[ ПОСОХ ПЛАМЕНИ ПОЛУЧЕН! ]',
      },
    },
    landmarks: {
      bossDoorPos: FLOOR1_LANDMARKS.bossDoorPos,
      lifeSpringCenter: FLOOR1_LANDMARKS.lifeSpringCenter,
      secretBrickPos: FLOOR1_LANDMARKS.secretBrickPos,
      stairsDownPos: FLOOR1_LANDMARKS.stairsDownPos,
      bossArenaRect: FLOOR1_LANDMARKS.bossArenaRect,
      ambushTriggerRect: FLOOR1_LANDMARKS.ambushTriggerRect,
      floor2DwarfPos: FLOOR1_LANDMARKS.floor2DwarfPos,
    },
    build: buildFloor1,
  },
  2: {
    id: 2,
    name: 'Рудники Охры и Осквернённый склеп',
    width: FLOOR2_WIDTH,
    height: FLOOR2_HEIGHT,
    entrySector: 'f2_entry_camp',
    spawnPos: { ...FLOOR2_LANDMARKS.spawnPos },
    darkSectors: ['miasma_drift', 'buried_crypt', 'f2_secret_vault', 'f2_boss_sanctum'],
    bossArenaSector: 'f2_boss_sanctum',
    stairsSector: 'floor3_stairs',
    chestLoot: {
      [`${FLOOR2_LANDMARKS.secretChestPos.x},${FLOOR2_LANDMARKS.secretChestPos.y}`]: {
        items: [{ itemId: 'wand_of_random_spirits', count: 1 }],
        logText:
          '[ Сундук открыт! Получено: Жезл случайных духов (навык Случайная атака духа)! ]',
        toastText: '[ ЖЕЗЛ СЛУЧАЙНЫХ ДУХОВ ПОЛУЧЕН! ]',
      },
      [`${FLOOR2_LANDMARKS.miasmaChestPos.x},${FLOOR2_LANDMARKS.miasmaChestPos.y}`]: {
        items: [
          { itemId: 'antidote_herb', count: 2 },
          { itemId: 'oil_flask', count: 2 },
          { itemId: 'fire_bomb', count: 1 },
        ],
        logText:
          '[ Сундук среди миазм открыт! Получено: Очищающий корень ×2, Фляга масла ×2 и Огненная бомба ×1! ]',
        toastText: '[ ПРИПАСЫ МИАЗМЕННОГО ШТРЕКА ПОЛУЧЕНЫ! ]',
      },
    },
    landmarks: {
      bossDoorPos: FLOOR2_LANDMARKS.bossDoorPos,
      secretBrickPos: FLOOR2_LANDMARKS.secretBrickPos,
      altarPos: FLOOR2_LANDMARKS.altarPos,
      anvilPos: FLOOR2_LANDMARKS.anvilPos,
      cagePos: FLOOR2_LANDMARKS.cagePos,
      stairsDownPos: FLOOR2_LANDMARKS.stairsDownPos,
      bossArenaRect: FLOOR2_LANDMARKS.bossArenaRect,
      altarArenaRect: FLOOR2_LANDMARKS.altarArenaRect,
      blacksmithCampPos: FLOOR2_LANDMARKS.blacksmithCampPos,
    },
    build: buildFloor2,
  },
  3: {
    id: 3,
    name: 'Бастион Хобгоблинов и Залы Знамени',
    width: FLOOR3_WIDTH,
    height: FLOOR3_HEIGHT,
    entrySector: 'f3_entry_camp',
    spawnPos: { ...FLOOR3_LANDMARKS.spawnPos },
    darkSectors: ['f3_trap_gauntlet', 'f3_barracks', 'f3_secret_armory', 'f3_throne_hall'],
    bossArenaSector: 'f3_throne_hall',
    stairsSector: 'floor4_stairs',
    chestLoot: {
      [`${FLOOR3_LANDMARKS.secretChestPos.x},${FLOOR3_LANDMARKS.secretChestPos.y}`]: {
        items: [
          { itemId: 'citadel_plate_vest', count: 1 },
          { itemId: 'warden_talisman', count: 1 },
          { itemId: 'calming_tonic', count: 2 },
        ],
        logText:
          '[ Сундук тайного арсенала открыт! Получено: Пластинчатый панцирь Бастиона, Талисман стойкого разума и Успокаивающий отвар ×2! ]',
        toastText: '[ СНАРЯЖЕНИЕ БАСТИОНА ПОЛУЧЕНО! ]',
      },
      [`${FLOOR3_LANDMARKS.midCampChestPos.x},${FLOOR3_LANDMARKS.midCampChestPos.y}`]: {
        items: [
          { itemId: 'calming_tonic', count: 1 },
          { itemId: 'hp_potion', count: 1 },
          { itemId: 'bandage', count: 2 },
        ],
        logText:
          '[ Сундук привала открыт! Получено: Успокаивающий отвар, Зелье здоровья и Бинт ×2! ]',
        toastText: '[ ПРИПАСЫ ПРИВАЛА ПОЛУЧЕНЫ ]',
      },
    },
    landmarks: {
      bossDoorPos: FLOOR3_LANDMARKS.bossDoorPos,
      secretBrickPos: FLOOR3_LANDMARKS.secretBrickPos,
      stairsDownPos: FLOOR3_LANDMARKS.stairsDownPos,
      bossArenaRect: FLOOR3_LANDMARKS.bossArenaRect,
      floor2DwarfPos: FLOOR3_LANDMARKS.dwarfPos,
    },
    build: buildFloor3,
  },
  4: {
    id: 4,
    name: 'Пепельные Чертоги Орков',
    width: FLOOR4_WIDTH,
    height: FLOOR4_HEIGHT,
    entrySector: 'f4_entry_camp',
    spawnPos: { ...FLOOR4_LANDMARKS.spawnPos },
    darkSectors: [
      'f4_ash_gallery',
      'f4_guard_hall',
      'f4_ember_hearth',
      'f4_secret_sanctum',
      'f4_boss_arena',
    ],
    bossArenaSector: 'f4_boss_arena',
    stairsSector: 'floor5_stairs',
    chestLoot: {
      [`${FLOOR4_LANDMARKS.secretChestPos.x},${FLOOR4_LANDMARKS.secretChestPos.y}`]: {
        items: [
          { itemId: 'heavy_greatsword', count: 1 },
          { itemId: 'designated_stat_potion', count: 1 },
          { itemId: 'ashen_salve', count: 2 },
        ],
        logText:
          '[ Сундук тайного святилища открыт! Получено: Тяжёлый двуручный меч, Зелье направленной характеристики и Пепельная мазь ×2! ]',
        toastText: '[ РЕЛИКВИЯ ПЕПЕЛЬНЫХ ЧЕРТОГОВ ПОЛУЧЕНА! ]',
      },
      [`${FLOOR4_LANDMARKS.midCampChestPos.x},${FLOOR4_LANDMARKS.midCampChestPos.y}`]: {
        items: [
          { itemId: 'hp_potion', count: 1 },
          { itemId: 'ashen_salve', count: 2 },
          { itemId: 'bandage', count: 2 },
          { itemId: 'splint', count: 1 },
        ],
        logText:
          '[ Сундук привала открыт! Получено: Зелье здоровья, Пепельная мазь ×2, Бинт ×2 и Шина! ]',
        toastText: '[ ПРИПАСЫ ПРИВАЛА ПОЛУЧЕНЫ ]',
      },
      [`${FLOOR4_LANDMARKS.hearthChestPos.x},${FLOOR4_LANDMARKS.hearthChestPos.y}`]: {
        items: [
          { itemId: 'ashen_salve', count: 2 },
          { itemId: 'hp_potion', count: 1 },
          { itemId: 'ash_iron_ingot', count: 2 },
          { itemId: 'orc_trophy_hide', count: 2 },
        ],
        logText:
          '[ Сундук горна открыт! Получено: Пепельная мазь ×2, Зелье здоровья, Слиток пепельного железа ×2 и Трофейная шкура орка ×2! ]',
        toastText: '[ ПРИПАСЫ ГОРНА ПОЛУЧЕНЫ! ]',
      },
    },
    landmarks: {
      bossDoorPos: FLOOR4_LANDMARKS.bossDoorPos,
      secretBrickPos: FLOOR4_LANDMARKS.secretBrickPos,
      secretRiddleBraziers: FLOOR4_LANDMARKS.secretRiddleBraziers,
      altarPos: FLOOR4_LANDMARKS.altarPos,
      anvilPos: FLOOR4_LANDMARKS.anvilPos,
      stairsDownPos: FLOOR4_LANDMARKS.stairsDownPos,
      bossArenaRect: FLOOR4_LANDMARKS.bossArenaRect,
      altarArenaRect: FLOOR4_LANDMARKS.altarArenaRect,
      floor2DwarfPos: FLOOR4_LANDMARKS.dwarfPos,
      blacksmithCampPos: FLOOR4_LANDMARKS.blacksmithCampPos,
    },
    build: buildFloor4,
  },
  5: {
    id: 5,
    name: 'Орочья Твердыня: Кровавое Плато Вождя',
    width: FLOOR5_WIDTH,
    height: FLOOR5_HEIGHT,
    entrySector: 'f5_entry_camp',
    spawnPos: { ...FLOOR5_LANDMARKS.spawnPos },
    darkSectors: [
      'f5_outer_palisade',
      'f5_drum_courtyard',
      'f5_blood_sanctum',
      'f5_war_bastion',
      'f5_secret_chapel',
      'f5_blood_plateau',
    ],
    bossArenaSector: 'f5_blood_plateau',
    stairsSector: 'floor6_stairs',
    chestLoot: {
      [`${FLOOR5_LANDMARKS.secretChestPos.x},${FLOOR5_LANDMARKS.secretChestPos.y}`]: {
        items: [
          { itemId: 'blood_oath_band', count: 1 },
          { itemId: 'designated_stat_potion', count: 1 },
          { itemId: 'plague_ward_tonic', count: 2 },
        ],
        logText:
          '[ Сундук Первого Клятвоприносца открыт! Получено: Перстень кровавого обета, Зелье направленной характеристики и Отвар от скверны ×2! ]',
        toastText: '[ РЕЛИКВИЯ КЛЯТВОПРИНОСЦА ПОЛУЧЕНА! ]',
      },
      [`${FLOOR5_LANDMARKS.midCampChestPos.x},${FLOOR5_LANDMARKS.midCampChestPos.y}`]: {
        items: [
          { itemId: 'hp_potion', count: 2 },
          { itemId: 'plague_ward_tonic', count: 2 },
          { itemId: 'bandage', count: 3 },
          { itemId: 'splint', count: 2 },
        ],
        logText:
          '[ Сундук привала открыт! Получено: Зелье здоровья ×2, Отвар от скверны ×2, Бинт ×3 и Шина ×2! ]',
        toastText: '[ ПРИПАСЫ ПРИВАЛА ПОЛУЧЕНЫ ]',
      },
      [`${FLOOR5_LANDMARKS.sanctumChestPos.x},${FLOOR5_LANDMARKS.sanctumChestPos.y}`]: {
        items: [
          { itemId: 'plague_ward_tonic', count: 2 },
          { itemId: 'calming_tonic', count: 2 },
          { itemId: 'warlord_blood_iron', count: 2 },
          { itemId: 'hp_potion', count: 1 },
        ],
        logText:
          '[ Сундук Кровавого Святилища открыт! Получено: Отвар от скверны ×2, Успокаивающий отвар ×2, Кровавое железо вождя ×2 и Зелье здоровья! ]',
        toastText: '[ ДАРЫ КРОВАВОГО СВЯТИЛИЩА ПОЛУЧЕНЫ! ]',
      },
    },
    landmarks: {
      bossDoorPos: FLOOR5_LANDMARKS.bossDoorPos,
      secretBrickPos: FLOOR5_LANDMARKS.secretBrickPos,
      secretCrackedDrums: FLOOR5_LANDMARKS.secretCrackedDrums,
      tornBannerPos: FLOOR5_LANDMARKS.tornBannerPos,
      bloodBrazierPos: FLOOR5_LANDMARKS.bloodBrazierPos,
      heraldPos: FLOOR5_LANDMARKS.heraldPos,
      anvilPos: FLOOR5_LANDMARKS.anvilPos,
      stairsDownPos: FLOOR5_LANDMARKS.stairsDownPos,
      bossArenaRect: FLOOR5_LANDMARKS.bossArenaRect,
      floor2DwarfPos: FLOOR5_LANDMARKS.dwarfPos,
      blacksmithCampPos: FLOOR5_LANDMARKS.blacksmithCampPos,
    },
    build: buildFloor5,
  },
};

export function registerFloor(def: FloorDef): void {
  FLOOR_REGISTRY[def.id] = def;
}

export function getFloorDef(floor: number): FloorDef | null {
  return FLOOR_REGISTRY[floor] ?? null;
}

export function hasFloor(floor: number): boolean {
  return Boolean(FLOOR_REGISTRY[floor]);
}

export function getRegisteredFloorIds(): number[] {
  return Object.keys(FLOOR_REGISTRY)
    .map(Number)
    .sort((a, b) => a - b);
}
