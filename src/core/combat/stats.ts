import { ITEMS } from '../../content/items.ts';
import { TITLES } from '../../content/skills.ts';
import type { AttackBreakdownPart, DerivedStats, EquipmentSlot, GameState, ItemInstance, PlayerState } from '../types/index.ts';
import { isHeadInjured, isLegInjured, isArmInjured } from './anatomy.ts';
import { hasStatus } from './statuses.ts';

export const EQUIP_SLOTS_ALL: readonly EquipmentSlot[] = [
  'mainHand',
  'offHand',
  'beltQuick',
  'belt',
  'armor',
  'wristGuard',
  'gloves',
  'ring1',
  'ring2',
] as const;

export const EQUIP_SLOT_LABELS: Record<EquipmentSlot, string> = {
  mainHand: 'Основная рука',
  offHand: 'Вторая рука / Щит',
  beltQuick: 'Запасное оружие [Q]',
  belt: 'Пояс',
  armor: 'Броня',
  wristGuard: 'Наруч',
  gloves: 'Перчатки',
  ring1: 'Кольцо I',
  ring2: 'Кольцо II',
};

export function isSkillUnlocked(player: PlayerState, id: string): boolean {
  return player.skills[id]?.status === 'unlocked';
}

export function getSkillMastery(player: PlayerState, id: string): number {
  return player.skills[id]?.status === 'unlocked' ? player.skills[id]!.mastery : 0;
}

export function getActiveWeapon(player: PlayerState): ItemInstance | null {
  return player.activeWeaponSet === 'belt' && player.equipment.beltQuick
    ? player.equipment.beltQuick
    : player.equipment.mainHand;
}

export function hasEquippedItem(player: PlayerState, itemId: string): boolean {
  return EQUIP_SLOTS_ALL.some((s) => player.equipment[s]?.itemId === itemId);
}

export function countItemInInventory(player: PlayerState, itemId: string): number {
  let total = 0;
  for (const it of player.inventory) {
    if (it && it.itemId === itemId) total += it.count;
  }
  return total;
}

export function findHighestQualityHide(player: PlayerState): number {
  let best = 0;
  for (const it of player.inventory) {
    if (it && (it.itemId === 'big_rat_hide' || it.itemId === 'giant_rat_hide')) {
      best = Math.max(best, it.quality ?? 0);
    }
  }
  return best;
}

export function getTitleIntBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.intBonus ?? 0), 0);
}

export function getTitleAtkBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.atkBonus ?? 0), 0);
}

export function getTitleDefBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.defBonus ?? 0), 0);
}

export function getTitleAccBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.accBonus ?? 0), 0);
}

export function getTitleHpBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.hpBonus ?? 0), 0);
}

export function getTitleBossDamageBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.bossDamageBonus ?? 0), 0);
}

export function getTitleDispositionBonus(player: PlayerState): number {
  return player.titles.reduce((sum, id) => sum + (TITLES[id]?.npcDispositionBonus ?? 0), 0);
}

export function getTitleMasteryMult(player: PlayerState): number {
  return player.titles.reduce((mult, id) => mult * (TITLES[id]?.masteryGainMult ?? 1), 1);
}

export function getPlayerMagicResistPct(player: PlayerState): number {
  let pct = 0;
  if (isSkillUnlocked(player, 'magic_resistance')) {
    const m = getSkillMastery(player, 'magic_resistance');
    pct += 25 + Math.min(15, Math.floor(m * 0.15));
  }
  for (const slot of EQUIP_SLOTS_ALL) {
    const inst = player.equipment[slot];
    if (!inst) continue;
    const def = ITEMS[inst.itemId];
    if (def?.magicResistPct) pct += def.magicResistPct;
  }
  return Math.min(70, pct);
}

export function isNearLitBrazier(state: GameState, x: number, y: number, radius = 5): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const t = state.tiles[y + dy]?.[x + dx];
      if (t?.kind === 'brazier_lit') return true;
    }
  }
  return false;
}

export function getActiveWeaponSkillId(player: PlayerState): string | null {
  const active = getActiveWeapon(player);
  if (!active) return null;
  const def = ITEMS[active.itemId];
  return def?.grantsWeaponSkill ?? null;
}

export function computeDerivedStats(player: PlayerState, options?: { inDarkness?: boolean; sustainedStacks?: number }): DerivedStats {
  const ignorePenalties = hasStatus(player.statuses, 'unyielding_will');

  let str = player.baseStrength;
  let intl = player.baseIntelligence + getTitleIntBonus(player);
  let agi = player.baseAgility;

  // Hunger penalties (never kills, but weakens stats)
  if (!ignorePenalties) {
    if (player.hunger >= 85) {
      str = Math.max(1, str - 2);
      intl = Math.max(1, intl - 2);
      agi = Math.max(1, agi - 2);
    } else if (player.hunger >= 60) {
      str = Math.max(1, str - 1);
      intl = Math.max(1, intl - 1);
      agi = Math.max(1, agi - 1);
    }
  }

  // Max HP / MP / Stamina
  let bonusHp = 0;
  let bonusMp = 0;
  let defense = 0;

  for (const slot of EQUIP_SLOTS_ALL) {
    const inst = player.equipment[slot];
    if (!inst) continue;
    const def = ITEMS[inst.itemId];
    if (!def) continue;
    bonusHp += def.hpBonus;
    bonusMp += def.mpBonus;
    defense += def.defenseBonus;
  }
  defense += (player.armorFortifyBonus ?? 0) + getTitleDefBonus(player);

  // Level HP base: 100 at lvl 1, +10 per lvl
  const maxHp = 100 + (player.level - 1) * 10 + bonusHp + getTitleHpBonus(player) + (player.bonusMaxHp ?? 0);
  const maxMp = 10 + (player.level - 1) * 2 + Math.max(0, intl - 10) + bonusMp + (player.bonusMaxMp ?? 0);
  const maxStamina = 60 + str * 2 + agi;

  // Attack power & Iyrak Weapons Technique aggregator
  const iyrakActive = isSkillUnlocked(player, 'iyrak_weapons_technique');
  const attackBreakdown: AttackBreakdownPart[] = [];
  const baseAtk = Math.max(2, Math.floor(2 + str * 0.28));
  attackBreakdown.push({ source: `Базовая сила (СИЛ ${str})`, bonus: baseAtk });

  const disarmed = hasStatus(player.statuses, 'disarmed');
  let equipAtk = 0;
  if (iyrakActive && !disarmed) {
    // Iyrak sums attack bonuses from ALL worn equipment slots (use active weapon set, NEVER backpack items!)
    const activeSetSlot: EquipmentSlot = player.activeWeaponSet === 'belt' && player.equipment.beltQuick ? 'beltQuick' : 'mainHand';
    for (const slot of [activeSetSlot, 'offHand', 'gloves', 'ring1', 'ring2'] as EquipmentSlot[]) {
      const inst = player.equipment[slot];
      if (!inst) continue;
      const def = ITEMS[inst.itemId];
      if (def && def.attackBonus > 0) {
        equipAtk += def.attackBonus;
        attackBreakdown.push({ source: `${def.name}`, bonus: def.attackBonus });
      }
    }
    const iyrakBonus = Math.floor(getSkillMastery(player, 'iyrak_weapons_technique') / 35);
    if (iyrakBonus > 0) {
      equipAtk += iyrakBonus;
      attackBreakdown.push({ source: 'Мастерство Айрак', bonus: iyrakBonus });
    }
  } else if (!disarmed) {
    const active = getActiveWeapon(player);
    if (active) {
      const def = ITEMS[active.itemId];
      if (def && def.attackBonus > 0) {
        equipAtk += def.attackBonus;
        attackBreakdown.push({ source: def.name, bonus: def.attackBonus });
      }
    } else if (player.equipment.offHand) {
      const def = ITEMS[player.equipment.offHand.itemId];
      if (def && def.attackBonus > 0) {
        equipAtk += def.attackBonus;
        attackBreakdown.push({ source: def.name, bonus: def.attackBonus });
      }
    }
  } else if (player.equipment.gloves) {
    const def = ITEMS[player.equipment.gloves.itemId];
    if (def && def.attackBonus > 0) {
      equipAtk += def.attackBonus;
      attackBreakdown.push({ source: def.name, bonus: def.attackBonus });
    }
  }

  // Universal Belt ATK bonus (applies in BOTH Normal and True, never double-counted by Iyrak!)
  const beltInst = player.equipment.belt ?? null;
  if (beltInst) {
    const beltDef = ITEMS[beltInst.itemId];
    if (beltDef && beltDef.attackBonus > 0) {
      equipAtk += beltDef.attackBonus;
      attackBreakdown.push({ source: beltDef.name, bonus: beltDef.attackBonus });
    }
  }

  // Two-handed grip bonus (e.g. Heavy Greatsword when offHand is empty)
  const activeForGrip = disarmed ? null : getActiveWeapon(player);
  const gripDef = activeForGrip ? ITEMS[activeForGrip.itemId] : null;
  if (gripDef?.twoHandedBonusAtk && !player.equipment.offHand) {
    equipAtk += gripDef.twoHandedBonusAtk;
    attackBreakdown.push({ source: 'Двуручный хват', bonus: gripDef.twoHandedBonusAtk });
  }

  if ((!getActiveWeapon(player) || disarmed) && isSkillUnlocked(player, 'unarmed_grit')) {
    equipAtk += 4;
    attackBreakdown.push({ source: 'Упрямство безоружного', bonus: 4 });
  }

  // Sustained Combat bonus stacks (up to +3 ATK in prolonged active combat)
  const sustainedStacks = options?.sustainedStacks ?? 0;
  if (isSkillUnlocked(player, 'sustained_combat') && sustainedStacks > 0) {
    const scAtk = Math.min(3, sustainedStacks);
    equipAtk += scAtk;
    attackBreakdown.push({ source: 'Длительный бой', bonus: scAtk });
  }

  const titleAtk = getTitleAtkBonus(player);
  if (titleAtk > 0) {
    equipAtk += titleAtk;
    attackBreakdown.push({ source: 'Титулы', bonus: titleAtk });
  }

  if (hasStatus(player.statuses, 'rage')) {
    equipAtk += 4;
    attackBreakdown.push({ source: 'Зелье ярости', bonus: 4 });
  }

  // Status & Pain adjustments
  let attackMult = 1.0;
  if (hasStatus(player.statuses, 'breathless_attack')) {
    attackMult *= 1.35;
    attackBreakdown.push({ source: 'Атака без дыхания', bonus: Math.round((baseAtk + equipAtk) * 0.35) });
  }
  if (isSkillUnlocked(player, 'threshold_of_death') && player.hp <= maxHp * 0.25) {
    attackMult *= 1.25;
    attackBreakdown.push({ source: 'На пороге смерти', bonus: Math.round((baseAtk + equipAtk) * 0.25) });
  }

  const attackPower = Math.max(1, Math.floor((baseAtk + equipAtk) * attackMult));

  // Accuracy
  let accuracy = 78 + agi * 1.4;
  const active = getActiveWeapon(player);
  if (active && !disarmed) accuracy += ITEMS[active.itemId]?.accuracyBonus ?? 0;
  if (isSkillUnlocked(player, 'swordsmanship') || isSkillUnlocked(player, 'iyrak_weapons_technique')) accuracy += 5;
  if (active && ITEMS[active.itemId]?.weaponKind === 'bow' && isSkillUnlocked(player, 'archery')) {
    accuracy += 10 + Math.floor(getSkillMastery(player, 'archery') * 0.1);
  }
  if (isSkillUnlocked(player, 'discernment')) accuracy += 8;
  if (isSkillUnlocked(player, 'sustained_combat') && sustainedStacks > 0) accuracy += Math.min(3, sustainedStacks) * 5;
  if (hasStatus(player.statuses, 'breathless_attack')) accuracy += 12;
  const titleAcc = getTitleAccBonus(player);
  if (titleAcc > 0) accuracy += titleAcc;

  if (!ignorePenalties) {
    if (isArmInjured(player.anatomy)) accuracy -= 14;
    if (player.pain >= 30) {
      const painRed = isSkillUnlocked(player, 'pain_reduction') ? 0.45 : 1.0;
      accuracy -= Math.round((player.pain / 5) * painRed);
    }
    if (player.mentalFatigue >= 60) accuracy -= 10;
    if (hasStatus(player.statuses, 'fear')) accuracy -= 12;
    if (hasStatus(player.statuses, 'blood_curse')) accuracy -= 10;
    if (hasStatus(player.statuses, 'confusion')) accuracy -= isSkillUnlocked(player, 'mental_resistance') ? 6 : 18;
    if (hasStatus(player.statuses, 'ash_choke') && !hasStatus(player.statuses, 'breathless')) accuracy -= 15;
    if (options?.inDarkness && !isSkillUnlocked(player, 'dark_adaptation')) accuracy -= 10;
  }

  // Evasion
  let evasion = 6 + agi * 1.1;
  if (isSkillUnlocked(player, 'enhanced_sensation')) evasion += 15;
  if (isSkillUnlocked(player, 'dark_adaptation')) evasion += 5;
  if (isSkillUnlocked(player, 'threshold_of_death') && player.hp <= maxHp * 0.25) evasion += 10;
  if (!ignorePenalties && isLegInjured(player.anatomy)) evasion -= 12;

  // FOV radius
  let fovRadius = 7;
  if (isSkillUnlocked(player, 'field_of_vision')) {
    const m = getSkillMastery(player, 'field_of_vision');
    fovRadius += m >= 60 ? 2 : 1;
  }
  if (isSkillUnlocked(player, 'dark_adaptation')) fovRadius += 1;
  if (options?.inDarkness && !isSkillUnlocked(player, 'dark_adaptation')) fovRadius = Math.max(4, fovRadius - 2);
  if (hasStatus(player.statuses, 'ash_choke') && !hasStatus(player.statuses, 'breathless')) fovRadius = Math.max(3, fovRadius - 2);
  if (isHeadInjured(player.anatomy) && !ignorePenalties) fovRadius = Math.max(4, fovRadius - 1);

  // Move TU cost
  let moveCostTu = 100 - Math.min(20, Math.max(0, agi - 10) * 1.2);
  if (!ignorePenalties && isLegInjured(player.anatomy)) moveCostTu += 35;

  return {
    level: player.level,
    maxHp,
    maxMp,
    maxStamina,
    strength: str,
    intelligence: intl,
    agility: agi,
    attackPower,
    defense,
    accuracy: Math.max(35, Math.min(99, Math.round(accuracy))),
    evasion: Math.max(0, Math.min(60, Math.round(evasion))),
    fovRadius,
    moveCostTu: Math.max(65, Math.round(moveCostTu)),
    iyrakActive,
    attackBreakdown,
  };
}

export function getPlayerSectorLabel(state: GameState): string {
  switch (state.currentSector) {
    case 'village':
      return 'Стартовая деревня';
    case 'outer_corridors':
      return 'Внешние коридоры';
    case 'shop':
      return 'Лавка Потерянного короля';
    case 'storerooms':
      return 'Восточные кладовые';
    case 'secret_corridor':
      return 'Секретный коридор';
    case 'long_corridor':
      return 'Длинный коридор';
    case 'life_spring':
      return 'Источник жизни';
    case 'deep_warrens':
      return 'Сырые норы (Гнездовье)';
    case 'boss_antechamber':
      return 'Преддверие зала босса';
    case 'boss_arena':
      return 'Зал Гигантской крысы';
    case 'floor2_stairs':
      return 'Спуск на 2-й этаж';
    case 'f2_entry_camp':
      return 'Лагерь у рудников';
    case 'goblin_mines':
      return 'Рудники Охры';
    case 'goblin_warrens':
      return 'Гоблинские штольни';
    case 'miasma_drift':
      return 'Штрек миазмов';
    case 'lakiratas_altar':
      return 'Алтарь Лакиратаса';
    case 'buried_crypt':
      return 'Осквернённый склеп';
    case 'f2_secret_vault':
      return 'Тайный чертог';
    case 'f2_boss_sanctum':
      return 'Святилище шамана';
    case 'floor3_stairs':
      return 'Спуск на 3-й этаж';
    case 'f3_entry_camp':
      return 'Стоянка Бастиона';
    case 'f3_barbican':
      return 'Внешний барбакан';
    case 'f3_trap_gauntlet':
      return 'Коридор капканов';
    case 'f3_barracks':
      return 'Казармы хобгоблинов';
    case 'f3_mid_camp':
      return 'Очаг бастиона';
    case 'f3_slag_forge':
      return 'Шлаковая кузня';
    case 'f3_secret_armory':
      return 'Тайник лазутчиков';
    case 'f3_throne_hall':
      return 'Тронный зал Знамени';
    case 'floor4_stairs':
      return 'Лестница на 4-й этаж';
    case 'f4_entry_camp':
      return 'Пепельный привал';
    case 'f4_ash_gallery':
      return 'Пепельные галереи';
    case 'f4_guard_hall':
      return 'Зал Железной стойки';
    case 'f4_ember_hearth':
      return 'Тлеющее горнило';
    case 'f4_balthazar_arena':
      return 'Алтарь Бальтазара';
    case 'f4_secret_sanctum':
      return 'Тайная оружейная чертогов';
    case 'f4_mid_camp':
      return 'Очаг воителей';
    case 'f4_warlord_gate':
      return 'Врата Воителя';
    case 'f4_boss_arena':
      return 'Пепельная арена Воителя';
    case 'floor5_stairs':
      return 'Лестница на 5-й этаж';
    case 'f5_entry_camp':
      return 'Осадный привал';
    case 'f5_outer_palisade':
      return 'Внешний частокол';
    case 'f5_drum_courtyard':
      return 'Двор Барабанов';
    case 'f5_blood_sanctum':
      return 'Капище крови';
    case 'f5_mid_camp':
      return 'Затишье у башни';
    case 'f5_war_bastion':
      return 'Внутренний бастион';
    case 'f5_secret_chapel':
      return 'Часовня Первого Клятвоприносца';
    case 'f5_plateau_gate':
      return 'Врата Кровавого Плато';
    case 'f5_blood_plateau':
      return 'Кровавое Плато Вождя';
    case 'floor6_stairs':
      return 'Лестница на 6-й этаж';
  }
}
