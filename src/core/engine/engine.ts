import { COMMUNITY_GUIDES } from '../../content/community.ts';
import { DIFFICULTIES } from '../../content/difficulty.ts';
import { getFloorDef, hasFloor } from '../../content/floors/index.ts';
import { ITEMS } from '../../content/items.ts';
import { MONSTERS } from '../../content/monsters.ts';
import { DIALOGUES } from '../../content/npcs.ts';
import { BLACKSMITH_RECIPES } from '../../content/recipes.ts';
import { SKILLS } from '../../content/skills.ts';
import type {
  BodyZone,
  CharacterAppearance,
  DifficultyId,
  EquipmentSlot,
  GameEvent,
  GameState,
  MonsterEntity,
  NpcEntity,
  PlayerCommand,
  ProjectileEntity,
} from '../types/index.ts';
import { normalizeAppearance } from '../narrative/chronicles.ts';
import { pickNextRatTarget } from '../ai/ratAI.ts';
import { pickNextGoblinTarget } from '../ai/goblinAI.ts';
import { isOrcRole, pickNextOrcTarget } from '../ai/orcAI.ts';
import { isFloor5OrcRole, pickNextFloor5OrcTarget } from '../ai/floor5AI.ts';
import {
  BODY_ZONE_LABELS,
  BODY_ZONES,
  createHealthyAnatomy,
  damageBodyZone,
  fullyRestoreBody,
  getZoneSeverity,
  hasAnyCrippledZone,
  isHeadInjured,
  totalBleedingTurns,
} from '../combat/anatomy.ts';
import {
  addItemToInventory,
  computeItemSellPrice,
  consumeItemById,
  consumeItemFromInventory,
  findArrowSlot,
  INVENTORY_SIZE,
  tickSpoilage,
} from '../combat/inventory.ts';
import {
  computeDerivedStats,
  countItemInInventory,
  findHighestQualityHide,
  getActiveWeapon,
  getActiveWeaponSkillId,
  getPlayerMagicResistPct,
  getPlayerSectorLabel,
  getTitleBossDamageBonus,
  hasEquippedItem,
  isNearLitBrazier,
  isSkillUnlocked,
} from '../combat/stats.ts';
import { addOrRefreshStatus, hasStatus, removeStatus, tickStatuses } from '../combat/statuses.ts';
import { createRngState, rngChance, rngInt, rngPick } from './rng.ts';
import { getVisibleCommunityPosts, syncCommunityUnlocks } from '../narrative/community.ts';
import { buildDwarfShopStock } from '../narrative/shop.ts';
import { grantExp, performMentalCheck } from '../progression/leveling.ts';
import {
  addMastery,
  advanceSkillProgress,
  appendLog,
  createInitialSkills,
  grantTitle,
  pushToast,
  showOnceHint,
  syncStaffSkill,
  tickSkillCooldowns,
  unlockSkill,
} from '../progression/skillEngine.ts';
export { showOnceHint };
import { createInitialTelemetry } from '../progression/telemetry.ts';
import { hasLineOfSight, recomputeFov } from '../world/fov.ts';
import {
  chebyshev,
  getMonsterAt,
  getNpcAt,
  getTile,
  inBounds,
  isMonsterHiddenFromPlayer,
  isSafeZoneSector,
  isWalkable,
  manhattan,
} from '../world/grid.ts';
import { normalizeDir, traceLine } from '../world/trajectory.ts';

export function getOrCreateFloorProgress(player: GameState['player'], floor: number) {
  if (!player.floorProgress) player.floorProgress = {};
  if (!player.floorProgress[floor]) {
    player.floorProgress[floor] = {
      bossDefeated: floor === 1 ? player.bossDefeated : false,
      bossArenaEntered: floor === 1 ? Boolean(player.bossArenaEntered) : false,
      bossArenaLeft: floor === 1 ? Boolean(player.bossArenaLeft) : false,
      bossScorchTier: floor === 1 ? player.bossScorchTier : undefined,
      altarState: floor === 2 ? 'idle' : undefined,
      blacksmithRescued: false,
      secretPuzzleSolved: false,
      secretPlatesPressed: [],
      sustainedCombatStreak: 0,
      thresholdRescueUsed: false,
    };
  }
  return player.floorProgress[floor]!;
}

export function enterFloor(state: GameState, floorNumber: number, events: GameEvent[]): boolean {
  const floorDef = getFloorDef(floorNumber);
  if (!floorDef) return false;
  const built = floorDef.build(state.difficulty);

  state.floor = floorNumber;
  state.width = floorDef.width;
  state.height = floorDef.height;
  state.tiles = built.tiles;
  state.lights = built.lights;
  state.monsters = built.monsters;
  state.npcs = built.npcs;
  state.projectiles = [];
  state.lootDrops = [];
  state.trapCorridor = {
    disabled: false,
    arrowCountFired: 0,
    zoneCooldowns: {},
  };
  state.activeDialogue = null;
  state.activeShopNpcId = null;
  state.activeCraftOpen = false;
  state.floorCleared = false;
  state.currentSector = floorDef.entrySector;

  state.player.x = floorDef.spawnPos.x;
  state.player.y = floorDef.spawnPos.y;
  state.player.facingX = 1;
  state.player.facingY = 0;
  if (floorNumber >= 2) {
    state.player.floor2Reached = true;
    state.player.shopUnlocked = true;
  }
  state.shopStock = buildDwarfShopStock(state);
  getOrCreateFloorProgress(state.player, floorNumber);
  if (floorNumber >= 4 && getOrCreateFloorProgress(state.player, 2).blacksmithRescued) {
    const smith = state.npcs.find((n) => n.id === 'captive_blacksmith');
    if (smith) {
      smith.visible = true;
      smith.flags.rescued = true;
      const campPos = floorDef.landmarks.blacksmithCampPos;
      if (campPos) {
        smith.x = campPos.x;
        smith.y = campPos.y;
      }
    }
  }
  recomputeFov(state, state.player.x, state.player.y, getPlayerDerived(state).fovRadius);

  const msg = `[ ЭТАЖ ${floorNumber}: ${floorDef.name} ]`;
  appendLog(state, 'system', msg);
  pushToast(state, msg, 'gold');
  events.push({ type: 'SFX', sfx: 'levelup' });
  return true;
}

export function createNewGame(
  difficulty: DifficultyId,
  seed = 20200101,
  attemptNumber = 1,
  appearance?: CharacterAppearance
): GameState {
  const floorDef = getFloorDef(1)!;
  const { tiles, lights, monsters, npcs } = floorDef.build(difficulty);
  const diff = DIFFICULTIES[difficulty];
  const heroAppearance: CharacterAppearance = normalizeAppearance(appearance);

  const state: GameState = {
    version: 1,
    difficulty,
    seed,
    rngState: createRngState(seed),
    floor: 1,
    width: floorDef.width,
    height: floorDef.height,
    tiles,
    lights,
    player: {
      name: heroAppearance.name,
      appearance: heroAppearance,
      x: floorDef.spawnPos.x,
      y: floorDef.spawnPos.y,
      facingX: 1,
      facingY: 0,
      level: 1,
      exp: 0,
      expToNext: 80,
      hp: 100,
      mp: 10,
      stamina: 90,
      baseStrength: 10,
      baseIntelligence: 10,
      baseAgility: 10,
      gold: 0,
      energy: 0,
      pain: 0,
      hunger: 0,
      mentalFatigue: 0,
      anatomy: createHealthyAnatomy(),
      statuses: [],
      inventory: Array.from({ length: INVENTORY_SIZE }, () => null),
      equipment: {
        mainHand: null,
        offHand: null,
        beltQuick: null,
        belt: null,
        armor: null,
        wristGuard: null,
        gloves: null,
        ring1: null,
        ring2: null,
      },
      activeWeaponSet: 'main',
      skills: createInitialSkills(),
      equippedActiveSkills: [null, null, null],
      titles: [],
      telemetry: createInitialTelemetry(),
      dive: {
        active: false,
        oxygen: 6,
        maxOxygen: 6,
        strikeCycles: 0,
        lastBreathDepthReached: false,
      },
      sparring: {
        active: false,
        phase: 1,
        turnsRemaining: 0,
        totalTurnsPerPhase: 8,
        betweenPhases: false,
      },
      enduranceCooldown: 0,
      weaponPoisonTurns: 0,
      armorFortifyBonus: 0,
      shoveCooldown: 0,
      hasSeenTutorialRat: false,
      lifeSpringDiscovered: false,
      lifeSpringMarked: false,
      secretRoomDiscovered: false,
      muralRead: false,
      levinenofClueKnown: false,
      levinenofToldToAinshar: false,
      ambushTriggered: false,
      ainsharArrived: false,
      ainsharTrialActive: false,
      bossDefeated: false,
      floorProgress: {
        1: { bossDefeated: false, bossArenaEntered: false, bossArenaLeft: false },
      },
      floor2Reached: false,
      dwarfFinalMet: false,
      dwarfInitialReturned: false,
      dwarfGiftedShield: false,
      brokenManGiftedWrist: false,
      shopUnlocked: !diff.dwarfRequiresTrial,
      shopMarkup: 1.0,
      hasHighQualityHide: false,
    },
    monsters,
    npcs,
    projectiles: [],
    lootDrops: [],
    trapCorridor: {
      disabled: false,
      arrowCountFired: 0,
      zoneCooldowns: {},
    },
    community: {
      day: 1,
      survivalRate: diff.livingNpcs ? 42 : 70,
      publishedGuideIds: [],
      unreadCount: 0,
      seenPostIds: [],
      oilTipUnlocked: false,
      levinenofHintUnlocked: false,
      chatMessages: [],
    },
    turn: 0,
    timeSeconds: 0,
    log: [],
    nextLogId: 1,
    nextUid: 1,
    activeDialogue: null,
    activeShopNpcId: null,
    shopStock: [],
    isDead: false,
    deathCause: null,
    floorCleared: false,
    runAttemptNumber: attemptNumber,
    runFinishedRecorded: false,
    leaderboardRecorded: false,
    currentSector: 'village',
    nextToastId: 1,
    pendingToasts: [],
  };

  // Starter supplies in backpack (small bandage + ration so player sees UI working)
  addItemToInventory(state, 'bandage', 2);
  addItemToInventory(state, 'ration', 2);
  state.shopStock = buildDwarfShopStock(state);

  appendLog(
    state,
    'system',
    `[ Режим: «${diff.name}» | Попытка #${attemptNumber} | Смерть сбрасывает забег полностью. ]`
  );
  appendLog(
    state,
    'info',
    'Вы очнулись в средневековой деревне у входа в Лабиринт. Поговорите со Сломанным человеком у пещеры на севере.'
  );

  recomputeFov(state, state.player.x, state.player.y, computeDerivedStats(state.player).fovRadius);
  // Reveal the open outdoor Starter Village clearing so Turn 0 feels lush & welcoming
  for (let y = 56; y <= 73; y++) {
    for (let x = 1; x <= 20; x++) {
      const vt = state.tiles[y]?.[x];
      if (vt && vt.sector === 'village') {
        vt.fog = 2;
        vt.discovered = true;
      }
    }
  }
  syncCommunityUnlocks(state);
  return state;
}

function isPlayerInDarkness(state: GameState): boolean {
  const floorDef = getFloorDef(state.floor);
  if (!floorDef || !floorDef.darkSectors.includes(state.currentSector)) return false;
  return !isNearLitBrazier(state, state.player.x, state.player.y, 5);
}

function getSustainedStacks(state: GameState): number {
  const streak = getOrCreateFloorProgress(state.player, state.floor).sustainedCombatStreak ?? 0;
  return Math.min(3, Math.floor(streak / 5));
}

function getPlayerDerived(state: GameState) {
  return computeDerivedStats(state.player, {
    inDarkness: isPlayerInDarkness(state),
    sustainedStacks: getSustainedStacks(state),
  });
}

function tryThresholdOfDeathRescue(state: GameState, events: GameEvent[]): boolean {
  const p = state.player;
  if (!isSkillUnlocked(p, 'threshold_of_death')) return false;
  const fp = getOrCreateFloorProgress(p, state.floor);
  if (fp.thresholdRescueUsed) return false;
  fp.thresholdRescueUsed = true;
  p.hp = 1;
  appendLog(state, 'skill', '[ НА ПОРОГЕ СМЕРТИ! ] Смертельный удар оставляет вас на 1 HP (1 раз за этаж)!');
  pushToast(state, '[ ПОРОГ СМЕРТИ: 1 HP ]', 'gold');
  events.push({ type: 'ENDURANCE', x: p.x, y: p.y, text: '1 HP!', sfx: 'skill' });
  return true;
}

export function applyMagicDamageToPlayer(
  state: GameState,
  rawDmg: number,
  sourceLabel: string,
  events: GameEvent[],
  inActiveCombat = true
): number {
  const p = state.player;
  if (hasStatus(p.statuses, 'endurance_invuln')) {
    appendLog(state, 'skill', `[ Стойкость ] ${sourceLabel} полностью поглощён!`);
    events.push({ type: 'BLOCK', x: p.x, y: p.y, text: '0 (СТОЙКОСТЬ)', sfx: 'shield_clang' });
    return 0;
  }

  let dmg = rawDmg;
  if (hasStatus(p.statuses, 'deflection_ready')) {
    removeStatus(p.statuses, 'deflection_ready');
    dmg = Math.max(1, Math.round(dmg * 0.25));
    addMastery(state, 'deflection', 15, events);
    appendLog(state, 'skill', `[ ОТКЛОНЕНИЕ! ] ${sourceLabel} рассеян на 75% (получено ${dmg} урона)!`);
    pushToast(state, '[ РАЗРЯД ОТКЛОНЁН ]', 'cyan');
    events.push({ type: 'DEFLECT', x: p.x, y: p.y, text: 'ОТКЛОНЕНО', sfx: 'shield_clang' });
  } else if (hasStatus(p.statuses, 'active_block')) {
    dmg = Math.max(1, Math.round(dmg * 0.65));
    events.push({ type: 'BLOCK', x: p.x, y: p.y, text: 'БЛОК', sfx: 'shield_clang' });
  }

  const mResist = getPlayerMagicResistPct(p);
  if (mResist > 0) {
    dmg = Math.max(1, Math.round(dmg * (1 - mResist / 100)));
  }

  if (inActiveCombat) {
    p.telemetry.magicHitsEndured = (p.telemetry.magicHitsEndured ?? 0) + 1;
    advanceSkillProgress(state, 'magic_resistance', 1, events);
    if (isSkillUnlocked(p, 'magic_resistance')) addMastery(state, 'magic_resistance', 5, events);
  }

  if (dmg >= p.hp && isSkillUnlocked(p, 'endurance') && p.enduranceCooldown <= 0) {
    p.hp = 1;
    p.enduranceCooldown = SKILLS.endurance!.cooldownTurns;
    addOrRefreshStatus(p.statuses, 'endurance_invuln', 2, 1);
    appendLog(state, 'skill', '[ СТОЙКОСТЬ! ] Смертельный удар чарами пережит на 1 HP!');
    events.push({ type: 'ENDURANCE', x: p.x, y: p.y, text: 'СТОЙКОСТЬ!', sfx: 'skill' });
    return 0;
  }

  if (dmg >= p.hp && tryThresholdOfDeathRescue(state, events)) {
    return 0;
  }

  p.hp = Math.max(0, p.hp - dmg);
  events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmg, sfx: 'arcane_cast' });
  appendLog(state, 'damage', `${sourceLabel} поражает вас на ${dmg} маг. урона!${mResist > 0 ? ` (сопр. ${mResist}%)` : ''}`);
  if (p.hp <= 0) {
    killPlayer(state, `Сражён чарами (${sourceLabel})`, events);
  }
  return dmg;
}

export function applyConfusionToPlayer(
  state: GameState,
  dc: number,
  reason: string,
  events: GameEvent[],
  inActiveCombat = true
): boolean {
  const p = state.player;
  if (inActiveCombat) {
    advanceSkillProgress(state, 'mental_resistance', 1, events);
  }
  const passed = performMentalCheck(state, dc, reason, events);
  if (passed) {
    if (isSkillUnlocked(p, 'mental_resistance')) addMastery(state, 'mental_resistance', 8, events);
    return false;
  }
  const turns = isSkillUnlocked(p, 'mental_resistance') ? 2 : 4;
  addOrRefreshStatus(p.statuses, 'confusion', turns, 1);
  appendLog(state, 'danger', `[ Замешательство (${turns} х.) ] Разум сбит: точность снижена!`);
  return true;
}

function tryUnlockNormalDeflection(state: GameState, events: GameEvent[]): void {
  const p = state.player;
  if (isSkillUnlocked(p, 'deflection')) return;
  const total = (p.telemetry.arrowsBlockedOrDodged ?? 0) + (p.telemetry.heavyHitsBlocked ?? 0);
  if (total >= 6) {
    unlockSkill(state, 'deflection', events, 1);
    appendLog(state, 'skill', '[ Рефлекс отточен! ] Отразив серию стрел и тяжёлых ударов, вы постигли «Отклонение»!');
  }
}

export const TEMP_REWIND_ON_DEATH = true;

export function cloneGameState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function prepareRewoundFloorState(
  snapshot: GameState,
  previousDeathCause?: string | null
): GameState {
  const rewound = cloneGameState(snapshot);
  rewound.isDead = false;
  rewound.deathCause = null;
  rewound.runFinishedRecorded = false;
  rewound.leaderboardRecorded = false;
  rewound.activeDialogue = null;
  rewound.activeShopNpcId = null;
  rewound.activeCraftOpen = false;
  recomputeFov(rewound, rewound.player.x, rewound.player.y, computeDerivedStats(rewound.player).fovRadius);
  const causeNote = previousDeathCause ? ` (гибель: ${previousDeathCause})` : '';
  appendLog(
    rewound,
    'system',
    `[ ВРЕМЯ ОТКАЧЕНО! ]${causeNote} Вы вернулись ко входу на ${rewound.floor}-й этаж со всеми навыками, характеристиками и предметами.`
  );
  pushToast(rewound, `[ ОТКАТ КО ВХОДУ НА ${rewound.floor}-Й ЭТАЖ ]`, 'gold');
  return rewound;
}

function killPlayer(state: GameState, cause: string, events: GameEvent[]): void {
  state.player.hp = 0;
  state.isDead = true;
  state.deathCause = cause;
  state.activeDialogue = null;
  state.activeShopNpcId = null;
  if (TEMP_REWIND_ON_DEATH) {
    appendLog(
      state,
      'danger',
      `[ ВЫ ПОГИБЛИ: ${cause} ] Время можно откатить к моменту входа на ${state.floor}-й этаж.`
    );
    pushToast(state, '[ ПОРАЖЕНИЕ — ДОСТУПЕН ОТКАТ ]', 'crimson');
  } else {
    appendLog(state, 'danger', `[ ВЫ ПОГИБЛИ: ${cause} ] Прогресс забега утрачен навсегда.`);
    pushToast(state, '[ ПОРАЖЕНИЕ — ЗАБЕГ СБРОШЕН ]', 'crimson');
  }
  events.push({ type: 'PLAYER_DEATH', text: cause, sfx: 'death' });
}

type FireSource = 'bomb' | 'oil' | 'staff' | 'trap';

function getBossScorchTier(mon: MonsterEntity): 'clean' | 'singed' | 'charred' {
  const bombHits = mon.bombHitsTaken ?? 0;
  const bombOilRatio = (mon.bombOilDamageTaken ?? 0) / Math.max(1, mon.maxHp);
  if (bombHits >= 2 || bombOilRatio > 0.35) return 'charred';
  if (bombHits >= 1 || bombOilRatio > 0) return 'singed';
  return 'clean';
}

function computeLootQuality(state: GameState, mon: MonsterEntity): number {
  if (mon.isBoss) {
    const tier = getBossScorchTier(mon);
    if (tier === 'charred') return rngInt(state.rngState, 5, 15);
    if (tier === 'singed') return rngInt(state.rngState, 30, 50);
  }
  const base = 56;
  const speedBonus = Math.max(0, 22 - Math.max(0, mon.turnsFought - 2) * 4);
  const precisionBonus = Math.min(20, mon.cleanHitsTaken * 5);
  const firePenalty = mon.isBoss
    ? (mon.staffFireDamageTaken ?? 0) > 0
      ? 15
      : 0
    : mon.hitByFireOrBomb
      ? 38
      : 0;
  const sloppyPenalty = Math.min(20, mon.sloppyHitsTaken * 4);
  const rnd = rngInt(state.rngState, -3, 3);
  return Math.max(5, Math.min(98, base + speedBonus + precisionBonus - firePenalty - sloppyPenalty + rnd));
}

function handleMonsterDeath(state: GameState, mon: MonsterEntity, events: GameEvent[]): void {
  if (!mon.alive) return;
  mon.alive = false;
  mon.telegraph = null;

  const p = state.player;
  const def = MONSTERS[mon.defId]!;
  const tile = getTile(state, mon.x, mon.y);
  if (tile) tile.blood = Math.min(3, tile.blood + (mon.isBoss ? 3 : 2));

  // Loot quality, boss scorch tier & arena retreat check (per-floor!)
  const bossTier = mon.isBoss ? getBossScorchTier(mon) : 'clean';
  const fledBossArena =
    mon.isBoss &&
    Boolean(state.floor === 1 ? p.bossArenaLeft : getOrCreateFloorProgress(p, state.floor).bossArenaLeft);
  const bossRewardTier: 'clean' | 'reduced' | 'charred' = !mon.isBoss
    ? 'clean'
    : bossTier === 'charred'
      ? 'charred'
      : bossTier === 'singed' || fledBossArena
        ? 'reduced'
        : 'clean';
  const quality = computeLootQuality(state, mon);
  const rawGold = rngInt(state.rngState, def.goldMin, def.goldMax);
  const goldMult = mon.isBoss ? (bossRewardTier === 'charred' ? 0.25 : bossRewardTier === 'reduced' ? 0.6 : 1.0) : 1.0;
  const gold = Math.round(rawGold * goldMult);
  p.gold += gold;

  const derived = computeDerivedStats(p);
  if (def.hpOnKill > 0) {
    p.hp = Math.min(derived.maxHp, p.hp + def.hpOnKill);
  }
  if (!mon.isDummy && !mon.isNpcSpar && p.equipment.belt?.itemId === 'fighting_spirit_belt') {
    p.hp = Math.min(derived.maxHp, p.hp + 12);
    p.mp = Math.min(derived.maxMp, p.mp + 3);
    p.stamina = Math.min(derived.maxStamina, p.stamina + 10);
    appendLog(state, 'skill', '[ Пояс боевого духа ] Победа питает тело и дух (+12 HP, +3 MP, +10 СТ).');
    events.push({ type: 'HEAL', x: p.x, y: p.y, amount: 12, text: '+12 HP' });
  }

  const droppedItems: Array<{ itemId: string; count: number; quality?: number }> = [];
  for (const d of def.drops) {
    if (rngChance(state.rngState, d.chance)) {
      const cnt = rngInt(state.rngState, d.minCount, d.maxCount);
      const q = d.usesQuality ? quality : undefined;
      const res = addItemToInventory(state, d.itemId, cnt, q);
      droppedItems.push({ itemId: d.itemId, count: cnt, quality: q });
      if (d.itemId === 'big_rat_hide' && (q ?? 0) >= 75) {
        p.hasHighQualityHide = true;
      }
      if (res.leftover > 0) {
        state.lootDrops.push({
          id: `drop_${state.nextUid++}`,
          x: mon.x,
          y: mon.y,
          items: [{ uid: `it_${state.nextUid++}`, itemId: d.itemId, count: res.leftover, quality: q }],
          gold: 0,
        });
      }
    }
  }

  const defeatedVerb = mon.defId.includes('rat') ? 'повержена' : 'повержен';
  const qText = mon.isBoss || def.drops.some((d) => d.usesQuality) ? ` (качество трофеев: ${quality}%)` : '';
  appendLog(state, 'combat', `${mon.name} ${defeatedVerb}! +${gold}G, +${def.hpOnKill} HP${qText}.`);
  events.push({ type: 'SFX', sfx: 'rat_death', x: mon.x, y: mon.y });

  if (!mon.isDummy && !mon.isNpcSpar) {
    p.telemetry.ratKills += 1;
    if (quality >= 75) p.telemetry.cleanKills += 1;

    if (p.telemetry.ratKills === 1) {
      p.gold += 100;
      appendLog(state, 'system', '[ Первая победа над монстром! +100G ]');
      grantTitle(state, 'brave_one', events);
    }

    // Breathless attack unlock check: finish enemy while breathless!
    if (hasStatus(p.statuses, 'breathless') || p.dive.strikeCycles >= 2) {
      p.telemetry.breathlessKills += 1;
      if (hasStatus(p.statuses, 'breathless')) {
        advanceSkillProgress(state, 'breathless_attack', 2, events);
      }
    }

    // Unyielding Will unlock: win a tough fight while crippled or Pain >= 60
    if (hasAnyCrippledZone(p.anatomy) || p.pain >= 60) {
      p.telemetry.crippledWins += 1;
      advanceSkillProgress(state, 'unyielding_will', 1, events);
    }

    const expMult = mon.isBoss ? (bossRewardTier === 'charred' ? 0.3 : bossRewardTier === 'reduced' ? 0.6 : 1.0) : 1.0;
    grantExp(state, Math.round(def.expReward * expMult), events);
  }

  // Monster kill telemetry (Floor 2 goblins count toward goblin_breaker tracking)
  if (!mon.isDummy && !mon.isNpcSpar && mon.defId.startsWith('goblin_')) {
    p.telemetry.goblinsKilled = (p.telemetry.goblinsKilled ?? 0) + 1;
  }

  // Floor 5 shieldbearer death clears phalanx shield_brace from allies with no other shieldbearer nearby
  if (mon.role === 'orc_shieldbearer') {
    for (const ally of state.monsters) {
      if (!ally.alive || ally.id === mon.id || !hasStatus(ally.statuses, 'shield_brace')) continue;
      if (chebyshev(ally.x, ally.y, mon.x, mon.y) > 1) continue;
      const stillCovered = state.monsters.some(
        (sb) => sb.alive && sb.id !== mon.id && sb.role === 'orc_shieldbearer' && chebyshev(ally.x, ally.y, sb.x, sb.y) <= 1
      );
      if (!stillCovered) removeStatus(ally.statuses, 'shield_brace');
    }
  }

  // Floor 5 shaman blood-curse tracking -> curse_warden title
  if (!mon.isDummy && !mon.isNpcSpar && mon.defId === 'orc_blood_shaman') {
    const fp5 = getOrCreateFloorProgress(p, 5);
    fp5.shamansDefeated = (fp5.shamansDefeated ?? 0) + 1;
    if (fp5.shamansDefeated >= 2 && !p.titles.includes('curse_warden')) {
      grantTitle(state, 'curse_warden', events);
    }
  }

  // Floor 5 secret chapel mini-boss -> reveal Balthazar Herald
  if (mon.defId === 'orc_echo_bearer') {
    const fp5 = getOrCreateFloorProgress(p, 5);
    fp5.echoDefeated = true;
    const herald = state.npcs.find((n) => n.id === 'balthazar_herald');
    if (herald) {
      herald.visible = true;
      const hp = getFloorDef(5)?.landmarks.heraldPos;
      if (hp) {
        herald.x = hp.x;
        herald.y = hp.y;
      }
    }
    appendLog(
      state,
      'system',
      '[ НЕУПОКОЕННЫЙ ЗНАМЕНОСЕЦ ОБРЁЛ ПОКОЙ! ] В центре часовни проявляется фигура Вестника Бальтазара.'
    );
    pushToast(state, '[ ВЕСТНИК БАЛЬТАЗАРА ЯВИЛСЯ! ]', 'gold');
    events.push({ type: 'SFX', sfx: 'spring_chime' });
  }

  // Lakiratas Servant Victory!
  if (mon.defId === 'lakiratas_servant_awakened') {
    const fp2 = getOrCreateFloorProgress(p, 2);
    fp2.altarState = 'cleared';
    grantTitle(state, 'lakiratas_champion', events);
    p.baseStrength += 2;
    addItemToInventory(state, 'designated_stat_potion', 1);
    appendLog(
      state,
      'system',
      '[ ИСТИННЫЙ АЛТАРЬ ЛАКИРАТАСА ПОКОРЁН! ] Пробуждённый Слуга пал в честной схватке! Награда: Багровый клинок Лакиратаса [Реликвия], титул «Вестник Лакиратаса», СИЛ +2 и Зелье характеристик!'
    );
    pushToast(state, '[ РЕЛИКВИЯ ЛАКИРАТАСА ПОЛУЧЕНА! ]', 'gold');
    events.push({ type: 'SFX', sfx: 'altar_pulse' });
  } else if (mon.defId === 'lakiratas_servant') {
    const fp2 = getOrCreateFloorProgress(p, 2);
    fp2.altarState = 'cleared';
    if (mon.awakened) {
      grantTitle(state, 'lakiratas_favored', events);
      p.baseStrength += 1;
      appendLog(
        state,
        'system',
        '[ АЛТАРЬ ЛАКИРАТАСА ПОКОРЁН! ] Пробуждённый Слуга пал в честном бою! Вы получили титул «Избранник Лакиратаса» и СИЛ +1!'
      );
      pushToast(state, '[ МЕЧ ЛАКИРАТАСА ПОЛУЧЕН! ]', 'gold');
    } else {
      appendLog(
        state,
        'system',
        '[ Слуга Лакиратаса повержен до пробуждения. Алтарь утих. ]'
      );
      pushToast(state, '[ АЛТАРЬ ОЧИЩЕН ]', 'gold');
    }
    events.push({ type: 'SFX', sfx: 'altar_pulse' });
  }

  // Boss victory rewards!
  if (mon.isBoss && mon.defId === 'goblin_shaman') {
    const fp2 = getOrCreateFloorProgress(p, 2);
    fp2.bossDefeated = true;
    fp2.bossScorchTier = bossTier;
    if (bossRewardTier === 'clean') {
      addItemToInventory(state, 'random_stat_potion', 1);
      grantTitle(state, 'goblin_breaker', events);
      appendLog(
        state,
        'system',
        '[ БОСС 2-ГО ЭТАЖА ПОВЕРЖЕН! ] Чистая победа над Гоблином с посохом! Полные награды и титул «Сокрушитель рудников» получены. Путь к лестнице на 3-й этаж открыт.'
      );
      pushToast(state, '[ ШАМАН ПОВЕРЖЕН! ]', 'gold');
    } else if (bossRewardTier === 'reduced') {
      if (!fledBossArena) {
        addItemToInventory(state, 'random_stat_potion', 1);
      }
      const reason =
        bossTier === 'singed' && fledBossArena
          ? 'огонь опалил оберег и вы покинули святилище'
          : bossTier === 'singed'
            ? 'огонь бомб/масла опалил оберег'
            : 'вы покинули святилище до победы';
      appendLog(
        state,
        'system',
        `[ БОСС 2-ГО ЭТАЖА ПОВЕРЖЕН ] Но ${reason} — награда и опыт снижены (без титула${fledBossArena ? ' и без зелья характеристик' : ''}). Путь на 3-й этаж открыт.`
      );
      pushToast(state, '[ ШАМАН ПОВЕРЖЕН (НАГРАДА СНИЖЕНА) ]', 'gold');
    } else {
      appendLog(
        state,
        'system',
        '[ БОСС 2-ГО ЭТАЖА ПОВЕРЖЕН ] Оберег шамана полностью обуглен взрывами — трофеи, золото и опыт резко снижены (без титула и зелья). Путь на 3-й этаж открыт.'
      );
      pushToast(state, '[ ШАМАН ОБУГЛЕН (МИН. НАГРАДА) ]', 'crimson');
    }
    events.push({ type: 'SFX', sfx: 'levelup' });
  } else if (mon.isBoss && mon.defId === 'orc_chief_latran') {
    const fp5 = getOrCreateFloorProgress(p, 5);
    fp5.bossDefeated = true;
    fp5.bossScorchTier = bossTier;
    if (bossRewardTier === 'clean') {
      giveItemOrDrop(state, 'random_stat_potion', 1);
      giveItemOrDrop(state, 'designated_stat_potion', 1);
      grantTitle(state, 'stronghold_breaker', events);
      if (!isSkillUnlocked(p, 'warlord_instinct')) {
        unlockSkill(state, 'warlord_instinct', events, 10);
      } else {
        addMastery(state, 'warlord_instinct', 12, events);
      }
      appendLog(
        state,
        'system',
        '[ ВОЖДЬ ЛАТРАН ПОВЕРЖЕН! ] Чистая победа на Кровавом Плато! Вы получили Серьгу Бальты, титул «Сокрушитель Твердыни», «Боевой инстинкт» и зелья характеристик. Путь на 6-й этаж открыт.'
      );
      pushToast(state, '[ СОКРУШИТЕЛЬ ТВЕРДЫНИ! ]', 'gold');
    } else if (bossRewardTier === 'reduced') {
      if (!fledBossArena) {
        giveItemOrDrop(state, 'random_stat_potion', 1);
      }
      const reason =
        bossTier === 'singed' && fledBossArena
          ? 'огонь бомб/масла опалил серьгу и вы покинули плато'
          : bossTier === 'singed'
            ? 'огонь бомб/масла опалил серьгу'
            : 'вы покинули Кровавое Плато до победы';
      appendLog(
        state,
        'system',
        `[ ВОЖДЬ ЛАТРАН ПОВЕРЖЕН ] Но ${reason} — награда и опыт снижены (без титула${fledBossArena ? ' и без зелья характеристик' : ''}). Путь на 6-й этаж открыт.`
      );
      pushToast(state, '[ ЛАТРАН ПОВЕРЖЕН (НАГРАДА СНИЖЕНА) ]', 'gold');
    } else {
      appendLog(
        state,
        'system',
        '[ ВОЖДЬ ЛАТРАН ПОВЕРЖЕН ] Доспех и награды опалены взрывами — золото и опыт резко снижены (без титула и зелья). Путь на 6-й этаж открыт.'
      );
      pushToast(state, '[ ЛАТРАН ОБУГЛЕН (МИН. НАГРАДА) ]', 'crimson');
    }
    events.push({ type: 'SFX', sfx: 'levelup' });
  } else if (mon.isBoss && mon.defId === 'orc_warrior_boss') {
    const fp4 = getOrCreateFloorProgress(p, 4);
    fp4.bossDefeated = true;
    fp4.bossScorchTier = bossTier;
    if (bossRewardTier === 'clean') {
      giveItemOrDrop(state, 'random_stat_potion', 1);
      giveItemOrDrop(state, 'designated_stat_potion', 1);
      grantTitle(state, 'ash_conqueror', events);
      appendLog(
        state,
        'system',
        '[ ОРК-ВОИТЕЛЬ ПОВЕРЖЕН! ] Честная дуэль завершена чистой победой! Вы получили Пепельный наруч, титул «Победитель Пепельных Чертогов» и зелья характеристик. Путь на 5-й этаж открыт.'
      );
      pushToast(state, '[ ПОБЕДИТЕЛЬ ПЕПЕЛЬНЫХ ЧЕРТОГОВ! ]', 'gold');
    } else if (bossRewardTier === 'reduced') {
      if (!fledBossArena) {
        giveItemOrDrop(state, 'random_stat_potion', 1);
      }
      const reason =
        bossTier === 'singed' && fledBossArena
          ? 'огонь бомб/масла опалил наруч и вы покинули арену'
          : bossTier === 'singed'
            ? 'огонь бомб/масла опалил наруч'
            : 'вы покинули арену до победы';
      appendLog(
        state,
        'system',
        `[ ОРК-ВОИТЕЛЬ ПОВЕРЖЕН ] Но ${reason} — награда и опыт снижены (без титула${fledBossArena ? ' и без зелья характеристик' : ''}). Путь на 5-й этаж открыт.`
      );
      pushToast(state, '[ ВОИТЕЛЬ ПОВЕРЖЕН (НАГРАДА СНИЖЕНА) ]', 'gold');
    } else {
      appendLog(
        state,
        'system',
        '[ ОРК-ВОИТЕЛЬ ПОВЕРЖЕН ] Доспех обуглен взрывами — золото и опыт резко снижены (без титула и зелья). Путь на 5-й этаж открыт.'
      );
      pushToast(state, '[ ВОИТЕЛЬ ОБУГЛЕН (МИН. НАГРАДА) ]', 'crimson');
    }
    events.push({ type: 'SFX', sfx: 'levelup' });
  } else if (mon.isBoss && mon.defId === 'goblin_lord') {
    const fp3 = getOrCreateFloorProgress(p, 3);
    fp3.bossDefeated = true;
    fp3.bossScorchTier = bossTier;
    if (bossRewardTier === 'clean') {
      addItemToInventory(state, 'random_stat_potion', 1);
      addItemToInventory(state, 'designated_stat_potion', 1);
      grantTitle(state, 'king_slayer', events);
      appendLog(
        state,
        'system',
        '[ ПОВЕЛИТЕЛЬ ГОБЛИНОВ ПОВЕРЖЕН! ] Чистая победа! Вы получили титул «Убийца королей», Глефу Повелителя и зелья характеристик. Путь к лестнице на 4-й этаж открыт.'
      );
      pushToast(state, '[ УБИЙЦА КОРОЛЕЙ! ]', 'gold');
    } else if (bossRewardTier === 'reduced') {
      if (!fledBossArena) {
        addItemToInventory(state, 'random_stat_potion', 1);
      }
      const reason =
        bossTier === 'singed' && fledBossArena
          ? 'огонь опалил доспех и вы покинули тронный зал'
          : bossTier === 'singed'
            ? 'огонь бомб/масла опалил доспех'
            : 'вы покинули тронный зал до победы';
      appendLog(
        state,
        'system',
        `[ ПОВЕЛИТЕЛЬ ГОБЛИНОВ ПОВЕРЖЕН ] Но ${reason} — награда и опыт снижены (без титула${fledBossArena ? ' и без зелья характеристик' : ''}). Путь на 4-й этаж открыт.`
      );
      pushToast(state, '[ ПОВЕЛИТЕЛЬ ПОВЕРЖЕН (НАГРАДА СНИЖЕНА) ]', 'gold');
    } else {
      appendLog(
        state,
        'system',
        '[ ПОВЕЛИТЕЛЬ ГОБЛИНОВ ПОВЕРЖЕН ] Доспех обуглен взрывами — трофеи, золото и опыт резко снижены (без титула и зелья). Путь на 4-й этаж открыт.'
      );
      pushToast(state, '[ ПОВЕЛИТЕЛЬ ОБУГЛЕН (МИН. НАГРАДА) ]', 'crimson');
    }
    events.push({ type: 'SFX', sfx: 'levelup' });
  } else if (mon.isBoss) {
    p.bossDefeated = true;
    p.bossScorchTier = bossTier;
    const fp1 = getOrCreateFloorProgress(p, 1);
    fp1.bossDefeated = true;
    fp1.bossScorchTier = bossTier;
    const diff = DIFFICULTIES[state.difficulty];
    if (bossRewardTier === 'clean') {
      addItemToInventory(state, 'random_stat_potion', 1);
      if (diff.allowSupremeSoloRewards || p.secretRoomDiscovered) {
        addItemToInventory(state, 'designated_stat_potion', diff.allowSupremeSoloRewards ? 2 : 1);
      }
      grantTitle(state, 'clean_hunter', events);
      const activeWep = getActiveWeapon(p);
      const wKind = activeWep ? ITEMS[activeWep.itemId]?.weaponKind ?? 'unarmed' : 'unarmed';
      if (wKind === 'sword' || wKind === 'dagger') advanceSkillProgress(state, 'swordsmanship', 2, events);
      else if (wKind === 'bow') advanceSkillProgress(state, 'archery', 2, events);
      else if (wKind === 'shield' || p.equipment.offHand?.itemId === 'heavy_tower_shield') advanceSkillProgress(state, 'shieldmanship', 2, events);
      else if (wKind === 'unarmed') advanceSkillProgress(state, 'unarmed_grit', 2, events);
      appendLog(state, 'system', '[ Квест 1-го этажа выполнен! Босс повержен чисто — полные награды получены! ]');
      pushToast(state, '[ ЧИСТАЯ ПОБЕДА НАД БОССОМ! ]', 'gold');
    } else if (bossRewardTier === 'reduced') {
      if (!fledBossArena) {
        addItemToInventory(state, 'random_stat_potion', 1);
      }
      const reason =
        bossTier === 'singed' && fledBossArena
          ? 'шкура опалена, и вы покидали зал во время боя'
          : bossTier === 'singed'
            ? 'его шкура опалена огнём'
            : 'вы покидали зал во время боя';
      const detail = fledBossArena ? 'золото, опыт и зелья статов потеряны/урезаны' : 'золото, опыт и зелья урезаны';
      appendLog(state, 'system', `[ Босс повержен, но ${reason}: ${detail}. ]`);
      pushToast(state, bossTier === 'singed' ? '[ БОСС ПОВЕРЖЕН (ОПАЛЕНА) ]' : '[ БОСС ПОВЕРЖЕН (ОТСТУПЛЕНИЕ) ]', 'gold');
    } else {
      appendLog(state, 'danger', '[ Босс обуглен дотла: зелья статов не сохранились, золото и опыт резко урезаны. ]');
      pushToast(state, '[ БОСС ПОВЕРЖЕН (ОБУГЛЕНА) ]', 'crimson');
    }
    // Keep merchant in the starting location (no awkward post-boss selective popup shop at stairs)
    syncCommunityUnlocks(state);
  }

  // Surviving summoned adds flee when their boss falls
  if (mon.isBoss) {
    let fled = 0;
    for (const add of state.monsters) {
      if (add.alive && add.id.startsWith('boss_add_')) {
        add.alive = false;
        add.telegraph = null;
        fled++;
      }
    }
    if (fled > 0) {
      appendLog(
        state,
        'info',
        mon.defId === 'goblin_lord'
          ? 'Оставшиеся убийцы в ужасе бросаются назад в решётки!'
          : 'Оставшиеся крысы в ужасе скрываются в трещинах свода.'
      );
    }
  }

  // Balthazar 3-Wave Victory Gauntlet progression (Floor 4)
  if (mon.isBalthazarWave) {
    const fp4 = getOrCreateFloorProgress(p, 4);
    const remaining = state.monsters.some((m) => m.alive && m.isBalthazarWave);
    if (!remaining) {
      if (fp4.balthazarState === 'wave1') {
        fp4.balthazarState = 'wave2';
        spawnBalthazarWave(state, 2, events);
      } else if (fp4.balthazarState === 'wave2') {
        fp4.balthazarState = 'wave3';
        spawnBalthazarWave(state, 3, events);
      } else if (fp4.balthazarState === 'wave3') {
        fp4.balthazarState = 'cleared';
        giveItemOrDrop(state, 'fighting_spirit_belt', 1);
        if (fp4.balthazarNoPotions && !fp4.balthazarOathPotionsUsed) {
          grantTitle(state, 'balthazar_chosen', events);
          giveItemOrDrop(state, 'designated_stat_potion', 1);
          appendLog(
            state,
            'system',
            '[ ИСПЫТАНИЕ БАЛЬТАЗАРА ПРОЙДЕНО БЕЗ ЗЕЛИЙ! ] Бог Победы склоняет голову: получены «Пояс боевого духа», титул «Избранник Бальтазара» и Зелье характеристик!'
          );
          pushToast(state, '[ ИЗБРАННИК БАЛЬТАЗАРА! ]', 'gold');
        } else {
          appendLog(
            state,
            'system',
            '[ ИСПЫТАНИЕ БАЛЬТАЗАРА ПРОЙДЕНО! ] Все три волны пали! Награда: «Пояс боевого духа» (+3 АТК, +3 ЗАЩ, +12 HP/+3 MP/+10 СТ за победу).'
          );
          pushToast(state, '[ ПОЯС БОЕВОГО ДУХА ПОЛУЧЕН! ]', 'gold');
        }
        events.push({ type: 'SFX', sfx: 'levelup' });
      }
    }
  }
}

function getStaminaCost(p: GameState['player'], baseCost: number): number {
  if (baseCost <= 0) return 0;
  return isSkillUnlocked(p, 'sustained_combat') ? Math.max(1, Math.round(baseCost * 0.65)) : baseCost;
}

function breakOrcGuard(
  state: GameState,
  mon: MonsterEntity,
  events: GameEvent[],
  sourceLabel: string,
  sunderTurns = 4
): boolean {
  const hadGuard = hasStatus(mon.statuses, 'orc_guard') || hasStatus(mon.statuses, 'shield_brace');
  if (!hadGuard) return false;
  removeStatus(mon.statuses, 'orc_guard');
  removeStatus(mon.statuses, 'shield_brace');
  addOrRefreshStatus(mon.statuses, 'armor_sunder', sunderTurns, 1);
  addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
  if (mon.telegraph && !hasStatus(mon.statuses, 'berserk')) {
    mon.telegraph = null;
  }
  appendLog(state, 'skill', `[ ПРОЛОМ СТОЙКИ! ] ${sourceLabel} сбивает защиту ${mon.name} (-4 ЗАЩ на ${sunderTurns} х., потеря баланса)!`);
  events.push({ type: 'DEFLECT', x: mon.x, y: mon.y, text: 'ПРОЛОМ!', sfx: 'anvil_clang' });
  return true;
}

function isTacticalProp(kind: string): boolean {
  return kind === 'war_banner' || kind === 'dread_totem' || kind === 'war_drum' || kind === 'blood_brazier';
}

function getSealedStairMessage(state: GameState, sector: string): string | null {
  const p = state.player;
  if (sector === 'floor2_stairs' && state.floor === 1 && !p.bossDefeated) {
    return 'Путь к лестнице на 2-й этаж преграждён — сначала победите Гигантскую крысу!';
  }
  if (sector === 'floor3_stairs' && state.floor === 2 && !getOrCreateFloorProgress(p, 2).bossDefeated) {
    return 'Путь к лестнице на 3-й этаж запечатан — сначала повергните Гоблина с посохом!';
  }
  if (sector === 'floor4_stairs' && state.floor === 3 && !getOrCreateFloorProgress(p, 3).bossDefeated) {
    return 'Путь к лестнице на 4-й этаж запечатан — сначала повергните Повелителя гоблинов!';
  }
  if (sector === 'floor5_stairs' && state.floor === 4 && !getOrCreateFloorProgress(p, 4).bossDefeated) {
    return 'Путь к лестнице на 5-й этаж запечатан — сначала повергните Орка-Воителя!';
  }
  if (sector === 'floor6_stairs' && state.floor === 5 && !getOrCreateFloorProgress(p, 5).bossDefeated) {
    return 'Путь к лестнице на 6-й этаж запечатан — сначала повергните Вождя Латрана!';
  }
  return null;
}

function applyPostStepEffects(state: GameState, nx: number, ny: number, events: GameEvent[]): void {
  const p = state.player;
  const t = getTile(state, nx, ny);
  if (!t) return;

  // Threshold of Death (6А): early warning before stepping onto armed traps or hidden ambushers!
  if (isSkillUnlocked(p, 'threshold_of_death')) {
    let warnedTrap = false;
    for (let dy = -1; dy <= 1 && !warnedTrap; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const wt = getTile(state, nx + dx, ny + dy);
        if (wt && isDisarmableTrap(wt)) {
          wt.inspected = true;
          warnedTrap = true;
          appendLog(state, 'skill', '[ На пороге смерти ] Холодок по спине — рядом скрытая ловушка!');
          pushToast(state, '[ ЧУТЬЁ: ЛОВУШКА РЯДОМ ]', 'gold');
          break;
        }
      }
    }
    const ambusher = state.monsters.find(
      (m) => m.alive && m.stealthed && !m.stealthRevealed && manhattan(m.x, m.y, nx, ny) <= 3
    );
    if (ambusher) {
      appendLog(state, 'skill', '[ На пороге смерти ] Затылок жжёт — кто-то затаился поблизости в тени!');
      pushToast(state, '[ ЧУТЬЁ: ЗАСАДА РЯДОМ ]', 'crimson');
    }
  }

  // Check loot drop pickup prompt
  if (state.lootDrops.some((d) => d.x === nx && d.y === ny)) {
    appendLog(state, 'info', 'На земле лежит добыча — нажмите [E], чтобы подобрать.');
  }

  // Auto-read fallen-explorer note or past-death epitaph on first step
  if (t.noteText && !t.inspected) {
    t.inspected = true;
    appendLog(state, 'info', `[ ${t.noteTitle ?? 'Записка'} ] ${t.noteText}`);
    pushToast(state, t.noteTitle ?? 'Найдена записка', 'gold');
    if (state.floor === 4 && t.sector === 'f4_secret_sanctum') {
      const fp4 = getOrCreateFloorProgress(p, 4);
      if (!fp4.secretStatBonusClaimed) {
        fp4.secretStatBonusClaimed = true;
        p.baseStrength += 1;
        p.baseAgility += 1;
        appendLog(state, 'system', '[ НАСЛЕДИЕ ТАЙНОЙ ОРУЖЕЙНОЙ! ] СИЛ +1, ЛОВ +1 навсегда!');
        pushToast(state, '[ СИЛ +1 • ЛОВ +1 ]', 'gold');
        events.push({ type: 'SFX', sfx: 'levelup' });
      }
    }
    if (state.floor === 5) {
      const tb = getFloorDef(5)?.landmarks.tornBannerPos;
      if (tb && tb.x === nx && tb.y === ny) {
        const fp5 = getOrCreateFloorProgress(p, 5);
        fp5.secretBannerRead = true;
        maybeOpenFloor5SecretChapel(state, events);
      }
    }
  }
}

function knockbackMonster(
  state: GameState,
  mon: MonsterEntity,
  dx: number,
  dy: number,
  events: GameEvent[],
  label: string
): void {
  if (!mon.alive || (dx === 0 && dy === 0)) return;
  const nx = mon.x + Math.sign(dx);
  const ny = mon.y + Math.sign(dy);
  const nt = getTile(state, nx, ny);
  const violatesArenaLock =
    !nt ||
    nt.kind === 'door_boss' ||
    (mon.role === 'orc_chief_latran' && nt.sector !== 'f5_blood_plateau') ||
    (mon.role === 'orc_echo_bearer' && nt.sector !== 'f5_secret_chapel') ||
    (mon.role === 'orc_warrior_boss' && nt.sector !== 'f4_boss_arena') ||
    (mon.defId === 'goblin_lord' && nt.sector !== 'f3_throne_hall');
  if (violatesArenaLock || !nt.walkable || getMonsterAt(state, nx, ny) || (nx === state.player.x && ny === state.player.y)) {
    applyDamageToMonster(state, mon, 8, { events, isClean: true, label: `${label} (удар о преграду)` });
    if (mon.alive) addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
    return;
  }
  mon.x = nx;
  mon.y = ny;
  if (nt.kind === 'ember_bed') {
    breakOrcGuard(state, mon, events, 'Тлеющие угли', 3);
    applyDamageToMonster(state, mon, 16, { events, isFire: true, fireSource: 'trap', label: 'Тлеющие угли' });
    if (mon.alive) {
      addOrRefreshStatus(mon.statuses, 'burn', 5, 1);
      addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
      appendLog(state, 'skill', `[ ОЖОГ НА УГЛЯХ! ] ${mon.name} отброшен прямо в раскалённые угли (+16 огня, Ожог 5 х.)!`);
    }
  }
}

function pushPlayerByEnemy(
  state: GameState,
  dx: number,
  dy: number,
  steps: number,
  sourceLabel: string,
  events: GameEvent[]
): void {
  const p = state.player;
  const sdx = Math.sign(dx);
  const sdy = Math.sign(dy);
  if (sdx === 0 && sdy === 0) return;
  let moved = 0;
  for (let i = 0; i < steps; i++) {
    const nx = p.x + sdx;
    const ny = p.y + sdy;
    const nt = getTile(state, nx, ny);
    if (!nt || !nt.walkable || getMonsterAt(state, nx, ny) || getNpcAt(state, nx, ny)) {
      if (moved === 0) return;
      p.hp = Math.max(0, p.hp - 5);
      p.pain = Math.min(100, p.pain + 10);
      appendLog(state, 'danger', `${sourceLabel} отшвыривает вас в стену (-5 HP, боль)!`);
      if (p.hp <= 0) killPlayer(state, `Разбит о стену (${sourceLabel})`, events);
      return;
    }
    p.x = nx;
    p.y = ny;
    moved++;
    if (nt.kind === 'ember_bed') {
      const fireMult = p.equipment.wristGuard?.itemId === 'ashen_wrist_guard' ? 0.5 : 1;
      const dmg = Math.max(1, Math.round(6 * fireMult));
      p.hp = Math.max(0, p.hp - dmg);
      addOrRefreshStatus(p.statuses, 'burn', 3, 1);
      appendLog(state, 'danger', `${sourceLabel} швыряет вас на тлеющие угли! (-${dmg} HP, [Ожог]!)`);
      if (p.hp <= 0) {
        killPlayer(state, 'Сгорел на тлеющих углях', events);
        return;
      }
    }
  }
}

function applyDisarmToPlayer(state: GameState, turns: number, sourceLabel: string, events: GameEvent[]): void {
  const p = state.player;
  if (hasStatus(p.statuses, 'unyielding_will') || hasStatus(p.statuses, 'deflection_ready')) {
    appendLog(state, 'skill', `[ Стойкий хват ] Вы удерживаете оружие, сорвав захват (${sourceLabel})!`);
    return;
  }
  addOrRefreshStatus(p.statuses, 'disarmed', turns, 1);
  appendLog(state, 'danger', `[ ОБЕЗОРУЖЕН! ] ${sourceLabel} выбивает ваше оружие на ${turns} х.!`);
  pushToast(state, `[ ОБЕЗОРУЖЕН (${turns} х.) ]`, 'crimson');
  events.push({ type: 'SFX', x: p.x, y: p.y, sfx: 'disarm_clang' });
}

function spawnAshAt(state: GameState, cx: number, cy: number, radius: number): void {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const t = getTile(state, cx + dx, cy + dy);
      if (!t || !t.walkable) continue;
      if (t.kind === 'ash_floor' || t.kind === 'basalt_floor' || t.kind === 'obsidian_floor' || t.kind === 'stone_floor') {
        t.kind = 'choking_ash';
      }
    }
  }
}

function igniteBalthazarEmbers(state: GameState, mon: MonsterEntity): void {
  const arena = getFloorDef(4)?.landmarks.bossArenaRect;
  if (!arena) return;
  for (let y = arena.y1; y <= arena.y2; y++) {
    for (let x = arena.x1; x <= arena.x2; x++) {
      const t = getTile(state, x, y);
      if (!t || !t.walkable || t.sector !== 'f4_boss_arena') continue;
      const nearEdge =
        (x <= arena.x1 + 2 || x >= arena.x2 - 2 || y <= arena.y1 + 2 || y >= arena.y2 - 2) &&
        !(x >= arena.x2 - 1 && (y === 17 || y === 18));
      if (nearEdge && (x + y) % 2 === 0 && (t.kind === 'ash_floor' || t.kind === 'obsidian_floor' || t.kind === 'basalt_floor')) {
        t.kind = 'ember_bed';
        if ((x + y) % 4 === 0 && !state.lights.some((l) => l.x === x && l.y === y)) {
          state.lights.push({ x, y, radius: 3, color: 'ember' });
        }
      }
    }
  }
  spawnAshAt(state, mon.x, mon.y, 2);
}

function spawnBalthazarWave(state: GameState, wave: 1 | 2 | 3, events: GameEvent[]): void {
  const altarPos = getFloorDef(4)?.landmarks.altarPos ?? { x: 87, y: 69 };
  const diff = DIFFICULTIES[state.difficulty];
  const defs =
    wave === 1
      ? ['orc_swordsman', 'orc_spearman']
      : wave === 2
        ? ['orc_brawler', 'orc_swordsman']
        : ['orc_elite'];
  const offsets = [
    { dx: -4, dy: 0 },
    { dx: 4, dy: 0 },
    { dx: 0, dy: -4 },
    { dx: 0, dy: 4 },
  ];
  defs.forEach((defId, idx) => {
    const def = MONSTERS[defId]!;
    const off = offsets[idx % offsets.length]!;
    let sx = altarPos.x + off.dx;
    let sy = altarPos.y + off.dy;
    const t = getTile(state, sx, sy);
    if (!t || !t.walkable || getMonsterAt(state, sx, sy) || (sx === state.player.x && sy === state.player.y)) {
      let placed = false;
      for (let r = 1; r <= 3 && !placed; r++) {
        for (let dy = -r; dy <= r && !placed; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const cx = altarPos.x + off.dx + dx;
            const cy = altarPos.y + off.dy + dy;
            const ct = getTile(state, cx, cy);
            if (ct?.walkable && !getMonsterAt(state, cx, cy) && !(cx === state.player.x && cy === state.player.y)) {
              sx = cx;
              sy = cy;
              placed = true;
              break;
            }
          }
        }
      }
    }
    const maxHp = Math.max(1, Math.round(def.maxHp * diff.ratHpMult));
    state.monsters.push({
      id: `balthazar_w${wave}_${idx}_${state.nextUid++}`,
      defId,
      name: def.name,
      x: sx,
      y: sy,
      homeX: sx,
      homeY: sy,
      patrolPoints: [],
      patrolIndex: 0,
      hp: maxHp,
      maxHp,
      energy: 0,
      facingX: Math.sign(state.player.x - sx) || -1,
      facingY: Math.sign(state.player.y - sy),
      alive: true,
      alerted: true,
      inCombat: true,
      patternRead: 0,
      turnsFought: 0,
      hitByFireOrBomb: false,
      cleanHitsTaken: 0,
      sloppyHitsTaken: 0,
      phase: 1,
      statuses: [],
      telegraph: null,
      lastKnownPlayerX: state.player.x,
      lastKnownPlayerY: state.player.y,
      spriteKey: def.spriteKey,
      sector: 'f4_balthazar_arena',
      isBoss: false,
      isDummy: false,
      isNpcSpar: false,
      role: def.role,
      isBalthazarWave: true,
    });
  });
  appendLog(state, 'danger', `[ ИСПЫТАНИЕ БАЛЬТАЗАРА — ВОЛНА ${wave}/3! ] Бойцы орков выходят на обсидиан арены!`);
  pushToast(state, `[ ВОЛНА ${wave}/3! ]`, 'gold');
  events.push({ type: 'BOSS_PHASE', x: altarPos.x, y: altarPos.y, text: `ВОЛНА ${wave}/3`, sfx: 'boss_roar' });
}

function applyDamageToMonster(
  state: GameState,
  mon: MonsterEntity,
  rawDmg: number,
  options: {
    events: GameEvent[];
    isFire?: boolean;
    fireSource?: FireSource;
    isClean?: boolean;
    isCrit?: boolean;
    breaksGuard?: boolean;
    extraArmorPierce?: number;
    label?: string;
  }
): void {
  const def = MONSTERS[mon.defId]!;
  let dmg = rawDmg;
  if (hasStatus(mon.statuses, 'off_balance')) {
    dmg = Math.round(dmg * 1.5);
  }
  const activeWep = getActiveWeapon(state.player);
  const armorPierce =
    (!options.isFire && activeWep && !hasStatus(state.player.statuses, 'disarmed')
      ? ITEMS[activeWep.itemId]?.armorPierce ?? 0
      : 0) + (options.extraArmorPierce ?? 0);
  const effectiveDef = Math.max(
    0,
    def.defense +
      (hasStatus(mon.statuses, 'shield_brace') ? 4 : 0) +
      (hasStatus(mon.statuses, 'orc_guard') ? 8 : 0) -
      (hasStatus(mon.statuses, 'armor_sunder') ? 4 : 0) -
      armorPierce
  );
  if (options.isFire && mon.bombWardActive && options.fireSource === 'bomb') {
    dmg = Math.max(1, Math.round(dmg * 0.5));
    appendLog(state, 'danger', `${mon.name}: магический барьер поглощает половину урона бомбы!`);
  }
  if (!options.isFire && !options.breaksGuard && hasStatus(mon.statuses, 'orc_guard')) {
    dmg = Math.max(1, Math.round(dmg * 0.5));
  }
  dmg = Math.max(1, dmg - (options.isFire ? 0 : effectiveDef));
  const bossDmgBonus = getTitleBossDamageBonus(state.player);
  if (
    bossDmgBonus > 0 &&
    (mon.isBoss || mon.role === 'lakiratas_servant' || mon.defId === 'alpha_rat' || mon.defId === 'goblin_guard')
  ) {
    dmg = Math.max(1, Math.round(dmg * (1 + bossDmgBonus)));
  }

  if (mon.stealthed) {
    mon.stealthed = false;
    mon.stealthRevealed = true;
    appendLog(state, 'combat', `${mon.name} срывается с покрова тени!`);
  }

  if (options.isFire) {
    mon.hitByFireOrBomb = true;
    if (options.fireSource === 'bomb' || options.fireSource === 'oil') {
      const hadScorch = (mon.bombHitsTaken ?? 0) > 0 || (mon.bombOilDamageTaken ?? 0) > 0;
      if (options.fireSource === 'bomb') {
        mon.bombHitsTaken = (mon.bombHitsTaken ?? 0) + 1;
      }
      mon.bombOilDamageTaken = (mon.bombOilDamageTaken ?? 0) + dmg;
      if (mon.isBoss && !hadScorch) {
        appendLog(
          state,
          'danger',
          state.floor === 5
            ? 'Пламя опалило Серьгу Бальты Вождя Латрана — награда и ценность трофеев падают!'
            : state.floor === 4
              ? 'Пламя опалило наруч Орка-Воителя — награда и ценность трофеев падают!'
              : state.floor === 3
                ? 'Пламя опалило доспех Повелителя гоблинов — награда и ценность трофеев падают!'
                : state.floor === 2
                  ? 'Пламя опалило оберег Шамана — награда и ценность трофеев падают!'
                  : 'Пламя опалило шкуру Гигантской крысы — награда и ценность трофеев падают!'
        );
      }
    } else if (options.fireSource === 'staff') {
      mon.staffFireDamageTaken = (mon.staffFireDamageTaken ?? 0) + dmg;
    }
  } else if (options.isClean) {
    mon.cleanHitsTaken += 1;
  } else {
    mon.sloppyHitsTaken += 1;
  }

  mon.hp -= dmg;
  const bossArenaSector = getFloorDef(state.floor)?.bossArenaSector ?? null;
  if (mon.isBoss && bossArenaSector) {
    const fp = getOrCreateFloorProgress(state.player, state.floor);
    const attackerSector = getTile(state, state.player.x, state.player.y)?.sector ?? state.currentSector;
    if (!fp.bossDefeated && attackerSector !== bossArenaSector && !fp.bossArenaLeft) {
      fp.bossArenaEntered = true;
      fp.bossArenaLeft = true;
      if (state.floor === 1) {
        state.player.bossArenaEntered = true;
        state.player.bossArenaLeft = true;
      }
      appendLog(
        state,
        'danger',
        state.floor === 5
          ? 'Вы атакуете Вождя Латрана из-за порога Кровавого Плато — полная награда за бой потеряна!'
          : state.floor === 4
            ? 'Вы атакуете Орка-Воителя из-за порога арены — полная награда за бой потеряна!'
            : state.floor === 3
              ? 'Вы атакуете Повелителя гоблинов из-за порога тронного зала — полная награда за бой потеряна!'
              : state.floor === 2
                ? 'Вы атакуете Гоблина с посохом из-за порога святилища — полная награда за бой потеряна!'
                : 'Вы атакуете Гигантскую крысу из-за порога зала — полная награда за бой потеряна!'
      );
    }
  }
  const tile = getTile(state, mon.x, mon.y);
  if (tile && !mon.isDummy && !mon.isNpcSpar) tile.blood = Math.min(3, tile.blood + 1);

  options.events.push({
    type: 'DAMAGE',
    entityId: mon.id,
    x: mon.x,
    y: mon.y,
    amount: dmg,
    crit: options.isCrit || hasStatus(mon.statuses, 'off_balance'),
    sfx: options.isFire ? 'fire' : 'hit_enemy',
  });
  appendLog(
    state,
    'combat',
    `${options.label ? options.label + ': ' : ''}${mon.name} получает ${dmg} урона${hasStatus(mon.statuses, 'off_balance') ? ' (по открытой цели!)' : ''}.`
  );

  // Break paralysis on direct hit (canonical!)
  if (hasStatus(mon.statuses, 'paralysis') && !options.isFire) {
    removeStatus(mon.statuses, 'paralysis');
  }

  if (mon.isNpcSpar) {
    mon.hp = mon.maxHp;
    return;
  }

  if (mon.isDummy) {
    mon.hp = mon.maxHp;
    return;
  }

  if (mon.hp <= 0) {
    handleMonsterDeath(state, mon, options.events);
  }
}

function resolveMonsterAttack(state: GameState, mon: MonsterEntity, events: GameEvent[]): void {
  const p = state.player;
  const tg = mon.telegraph;
  if (!tg) return;
  const derived = computeDerivedStats(p);

  // Counter active skill: guaranteed evade + 2.5x counterstrike!
  if (hasStatus(p.statuses, 'deflection_ready') && tg.kind === 'ainshar_trial') {
    removeStatus(p.statuses, 'deflection_ready');
    appendLog(state, 'skill', '[ Отклонение! ] Вы уводите невозможный удар Айнцхара в сторону!');
    events.push({ type: 'DEFLECT', x: p.x, y: p.y, text: 'ОТКЛОНЕНО', sfx: 'shield_clang' });
    return;
  }

  // Player Evasion check (non-trial attacks)
  if (tg.kind !== 'ainshar_trial' && !hasStatus(p.statuses, 'active_block')) {
    if (rngChance(state.rngState, derived.evasion / 100)) {
      appendLog(state, 'combat', `Вы ловко уклоняетесь от атаки (${mon.name})!`);
      p.telemetry.agiActions += 2;
      events.push({ type: 'MISS', x: p.x, y: p.y, text: 'УКЛОНЕНИЕ', sfx: 'whoosh' });
      // Reward Counter combo progression if enemy was telegraphing
      if (mon.isBoss || !mon.isNpcSpar) {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
      }
      return;
    }
  }

  // Endurance invulnerability frame
  if (hasStatus(p.statuses, 'endurance_invuln')) {
    appendLog(state, 'skill', '[ Стойкость ] Удар полностью обнулён!');
    events.push({ type: 'BLOCK', x: p.x, y: p.y, text: '0 (СТОЙКОСТЬ)', sfx: 'shield_clang' });
    return;
  }

  let incoming = tg.expectedDamage;
  let wasBlocked = false;

  // Deflection active skill (reduces damage by 75%)
  if (hasStatus(p.statuses, 'deflection_ready')) {
    removeStatus(p.statuses, 'deflection_ready');
    incoming = Math.max(1, Math.round(incoming * 0.25));
    appendLog(state, 'skill', `[ Отклонение ] Вектор удара смещён! Урон срезан до ${incoming}.`);
    events.push({ type: 'DEFLECT', x: p.x, y: p.y, text: 'ОТКЛОНЕНИЕ', sfx: 'shield_clang' });
    if (mon.isBoss) {
      p.telemetry.bossDeflected = true;
    }
  }

  const isHeavyCrimson =
    tg.kind === 'crimson_cleave' ||
    tg.kind === 'disarm_sweep' ||
    tg.kind === 'lord_execution' ||
    tg.kind === 'crusher_slam' ||
    tg.kind === 'orc_heavy_slash' ||
    tg.kind === 'orc_impale' ||
    tg.kind === 'orc_limb_breaker' ||
    tg.kind === 'orc_wide_cleave' ||
    tg.kind === 'orc_berserk_rend' ||
    tg.kind === 'orc_rush' ||
    tg.kind === 'siege_leap' ||
    tg.kind === 'echo_cleave';

  // Warlord Instinct: negates the first ambush/stealth hit bonus per encounter!
  const fpNow = getOrCreateFloorProgress(p, state.floor);
  if (
    (tg.kind === 'assassin_ambush' || mon.stealthed) &&
    isSkillUnlocked(p, 'warlord_instinct') &&
    !fpNow.warlordAmbushGuardUsed
  ) {
    fpNow.warlordAmbushGuardUsed = true;
    incoming = Math.max(1, Math.round(incoming * 0.55));
    addMastery(state, 'warlord_instinct', 8, events);
    appendLog(state, 'skill', '[ Боевой инстинкт ] Вы предчувствуете удар из засады и гасите его критическую мощь!');
    pushToast(state, '[ ЗАСАДА ОСЛАБЛЕНА ]', 'gold');
  }

  // Active Block stance!
  let blockScale = 1.0;
  if (hasStatus(p.statuses, 'active_block')) {
    wasBlocked = true;
    const offDef = p.equipment.offHand ? ITEMS[p.equipment.offHand.itemId] : null;
    const isTowerShield = p.equipment.offHand?.itemId === 'heavy_tower_shield' || p.equipment.offHand?.itemId === 'mine_shield';
    const hasShield = isTowerShield || offDef?.category === 'shield';
    let reduction = hasShield ? 0.65 : 0.4;
    if (hasShield && isSkillUnlocked(p, 'shieldmanship')) {
      reduction = Math.min(0.85, reduction + 0.16);
    }
    if (isHeavyCrimson) {
      reduction = Math.min(0.45, reduction);
      p.stamina = Math.max(0, p.stamina - 6);
    }
    blockScale = isHeavyCrimson ? 0.65 : isTowerShield ? 0.32 : hasShield ? 0.48 : 0.65;
    const isLethalThreat = incoming >= p.hp && !tg.nonLethal;
    const isHeavy = incoming >= 12 || mon.isBoss || Boolean(mon.role);

    incoming = Math.max(0, Math.round(incoming * (1 - reduction)));
    p.telemetry.blocksSucceeded += 1;
    if (isHeavy) {
      p.telemetry.heavyHitsBlocked = (p.telemetry.heavyHitsBlocked ?? 0) + 1;
      tryUnlockNormalDeflection(state, events);
    }
    p.telemetry.strActions += 2;
    advanceSkillProgress(state, 'block', 1, events);
    if (hasShield) advanceSkillProgress(state, 'shieldmanship', 1, events);
    events.push({ type: 'BLOCK', x: p.x, y: p.y, text: 'БЛОК!', sfx: 'shield_clang' });
    events.push({ type: 'BLOCK_IMPACT', x: p.x, y: p.y, sfx: 'shield_clang' });

    // Wooden shield warning against Giant Rat Boss
    if (mon.defId === 'giant_rat_boss' && p.equipment.offHand?.itemId === 'wooden_shield') {
      appendLog(state, 'danger', 'Когти Гигантской крысы трещат по деревянному щиту — он едва держит!');
    }

    // Counter window against attacker! (2 turns so end-of-turn tickStatuses leaves 1 full player counter turn)
    addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
    appendLog(state, 'combat', `Вы встречаете удар (${mon.name}) блоком! (${mon.name} теряет баланс.)`);

    // Endurance unlock: block a genuine lethal threat while low HP!
    if (isLethalThreat && p.hp <= derived.maxHp * 0.3) {
      p.telemetry.lethalBlocksSurvived += 1;
      advanceSkillProgress(state, 'endurance', 1, events);
      appendLog(state, 'skill', 'На лезвии гибели вы устояли перед смертельным выпадом!');
    }
  }

  // Passive Defense & Block threshold
  const blockThreshold = isSkillUnlocked(p, 'block') ? 1 + Math.floor((p.skills.block?.mastery ?? 0) / 35) : 0;
  const defScale = isHeavyCrimson ? 0.2 : 0.55;
  let dmg = Math.max(0, incoming - Math.round(derived.defense * defScale));
  if (blockThreshold > 0 && dmg <= blockThreshold && dmg > 0) {
    appendLog(state, 'skill', `[ Блок ] Слабый удар (${dmg}) полностью поглощён!`);
    events.push({ type: 'BLOCK_IMPACT', x: p.x, y: p.y, sfx: 'shield_clang' });
    dmg = 0;
  }

  // Non-lethal Ainshar sparring / trial
  if (tg.nonLethal) {
    const applied = Math.min(dmg, Math.max(0, p.hp - 1));
    p.hp = Math.max(1, p.hp - applied);
    events.push({ type: 'DAMAGE', x: p.x, y: p.y, amount: dmg, sfx: 'hit_player' });
    appendLog(state, 'npc', `${mon.name} наносит нелетальный удар (${dmg} ед., поглощено стойкой).`);
    return;
  }

  // Endurance Main Skill trigger: negate fatal hit!
  if (dmg >= p.hp && isSkillUnlocked(p, 'endurance') && p.enduranceCooldown <= 0) {
    p.hp = 1;
    p.enduranceCooldown = SKILLS.endurance!.cooldownTurns;
    addOrRefreshStatus(p.statuses, 'endurance_invuln', 2, 1);
    appendLog(state, 'skill', '[ СТОЙКОСТЬ! ] Смертельный удар полностью обнулён! (1 HP, неуязвимость на 1 ход)');
    pushToast(state, '[ СТОЙКОСТЬ СРАБОТАЛА! ]', 'gold');
    events.push({ type: 'ENDURANCE', x: p.x, y: p.y, text: 'СТОЙКОСТЬ!', sfx: 'skill' });
    return;
  }

  // Threshold of Death once-per-floor rescue!
  if (dmg >= p.hp && tryThresholdOfDeathRescue(state, events)) {
    return;
  }

  p.hp = Math.max(0, p.hp - dmg);
  const zone: BodyZone = tg.targetZone ?? rngPick(state.rngState, BODY_ZONES);
  const rawLoss = dmg > 0 ? Math.min(34, Math.round(dmg * (mon.isBoss ? 1.8 : 1.4) * (tg.kind === 'orc_limb_breaker' ? 1.6 : 1))) : 0;
  const loss = dmg > 0 ? Math.max(1, Math.round(rawLoss * blockScale)) : 0;
  const bleedTurns =
    !wasBlocked && (mon.isBoss || tg.kind === 'assassin_ambush' || tg.kind === 'orc_impale') && dmg >= 8
      ? 4
      : !wasBlocked && dmg >= 6 && rngChance(state.rngState, 0.3)
        ? 3
        : wasBlocked && mon.isBoss && dmg >= 8 && rngChance(state.rngState, 0.25)
          ? 2
          : 0;
  const rawPainAdd = dmg > 0 ? Math.max(1, Math.min(28, Math.round(dmg * 1.1 * blockScale * (tg.kind === 'orc_limb_breaker' ? 1.25 : 1)))) : 0;
  const painAdd = hasStatus(p.statuses, 'rage') ? Math.round(rawPainAdd * 1.35) : rawPainAdd;

  if (loss > 0) {
    const sev = damageBodyZone(p, zone, loss, bleedTurns, painAdd);
    if (bleedTurns > 0) addOrRefreshStatus(p.statuses, 'bleeding', bleedTurns, 1);
    if (sev === 'severe') {
      appendLog(state, 'danger', `Тяжёлая травма: ${BODY_ZONE_LABELS[zone]}! Используйте шину или бинт.`);
    } else if (sev === 'moderate' && !wasBlocked) {
      appendLog(state, 'danger', `Ранение: ${BODY_ZONE_LABELS[zone]}.`);
    }
  }

  events.push({
    type: 'DAMAGE',
    entityId: 'player',
    x: p.x,
    y: p.y,
    amount: dmg,
    sfx: dmg > 0 ? 'hit_player' : 'shield_clang',
  });
  appendLog(
    state,
    dmg > 0 ? 'damage' : 'combat',
    `${mon.name} атакует (${BODY_ZONE_LABELS[zone]}): ${dmg} урона${bleedTurns > 0 ? ' + Кровотечение!' : ''}`
  );

  // Small mental strain from brutal hits
  if (dmg >= 15) {
    const diff = DIFFICULTIES[state.difficulty];
    const compMult = isSkillUnlocked(p, 'composure') ? 0.8 : 1.0;
    p.mentalFatigue = Math.min(100, p.mentalFatigue + Math.round(4 * diff.mentalFatigueMult * compMult));
  }

  // Plague Rat venomous & fever-inducing bite!
  if (mon.defId === 'plague_rat' && dmg > 0) {
    const resist = isSkillUnlocked(p, 'disease_resistance') ? 0.35 : 0;
    if (rngChance(state.rngState, Math.max(0.2, 0.65 * (1 - resist)))) {
      addOrRefreshStatus(p.statuses, 'poison', 5, 1);
      appendLog(state, 'danger', `${mon.name} впрыскивает яд [Яд]!`);
    }
    if (rngChance(state.rngState, Math.max(0.1, 0.3 * (1 - resist)))) {
      addOrRefreshStatus(p.statuses, 'rat_fever', 28, 1);
      appendLog(state, 'danger', 'Чумной укус вызывает [Крысиную лихорадку]!');
    }
  }

  if (p.hp <= 0) {
    killPlayer(state, `Убит монстром: ${mon.name} (${getPlayerSectorLabel(state)})`, events);
  }
}

function fireArrowWave(state: GameState, zone: number, events: GameEvent[]): void {
  if (state.trapCorridor.disabled) return;
  const cd = state.trapCorridor.zoneCooldowns[zone] ?? 0;
  if (cd > 0) return;

  // Canonical progressive arrow waves for secret corridor: 1 -> 5 -> 9 -> 15!
  const counts: Record<number, number> = {
    1: 1,
    2: 5,
    3: 9,
    4: 15,
    96: 2, // Eastern Catacombs poison-dart choke
    97: 4, // Forgotten Guardhouse arrow crossfire
    98: 2, // Southern Storeroom poison-dart choke
    99: 2, // Northern Storeroom arrow choke
  };
  const total = counts[zone] ?? 2;
  state.trapCorridor.zoneCooldowns[zone] = zone <= 4 ? 4 : 3;
  state.trapCorridor.arrowCountFired += total;

  appendLog(
    state,
    'danger',
    `Щёлк! Нажимная плита срабатывает — из бойниц вылетает залп (${total} ${total === 1 ? 'стрела' : total < 5 ? 'стрелы' : 'стрел'})!`
  );
  events.push({ type: 'TRAP_FIRE', x: state.player.x, y: state.player.y, amount: total, sfx: 'trap_click' });

  // Side-wing & storeroom dynamic traps (zones >= 90): scan from player for nearby arrow_slit_wall tiles
  if (zone >= 90) {
    const px = state.player.x;
    const py = state.player.y;
    const slits: Array<{ sx: number; sy: number; dx: number; dy: number }> = [];
    const dirs: Array<[number, number]> = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [ox, oy] of dirs) {
      for (let dist = 1; dist <= 6; dist++) {
        const cx = px + ox * dist;
        const cy = py + oy * dist;
        const tile = getTile(state, cx, cy);
        if (!tile) break;
        if (tile.kind === 'arrow_slit_wall') {
          slits.push({ sx: cx - ox, sy: cy - oy, dx: -ox, dy: -oy });
          break;
        }
        if (!tile.walkable) break;
      }
    }

    const baseKind: ProjectileEntity['kind'] = zone === 96 || zone === 98 ? 'arrow_poison' : 'arrow_regular';
    const dmg = state.difficulty === 'true' ? (zone === 96 || zone === 97 ? 10 : 8) : 6;

    if (slits.length > 0) {
      for (let i = 0; i < total; i++) {
        const sl = slits[i % slits.length]!;
        const kind: ProjectileEntity['kind'] =
          zone === 97 && i === total - 1 ? 'arrow_paralysis' : baseKind;
        state.projectiles.push({
          id: `pr_${state.nextUid++}`,
          kind,
          x: sl.sx,
          y: sl.sy,
          dx: sl.dx,
          dy: sl.dy,
          owner: 'trap',
          damage: dmg,
          stepsPerTurn: 2,
          rangeLeft: 8,
          alive: true,
          targetZone: rngPick(state.rngState, BODY_ZONES),
        });
      }
      return;
    }

    // Fallback if no arrow_slit_wall adjacent
    state.projectiles.push({
      id: `pr_${state.nextUid++}`,
      kind: baseKind,
      x: px,
      y: Math.max(0, py - 2),
      dx: 0,
      dy: 1,
      owner: 'trap',
      damage: dmg,
      stepsPerTurn: 4,
      rangeLeft: 8,
      alive: true,
      targetZone: rngPick(state.rngState, BODY_ZONES),
    });
    return;
  }

  // Secret corridor (zones 1..4): crossfire across ALL 3 columns (x=79..81) from both slit walls!
  const py = zone === 1 ? 51 : zone === 2 ? 48 : zone === 3 ? 45 : 42;
  for (let i = 0; i < total; i++) {
    const fromLeft = i % 2 === 0;
    const kind: ProjectileEntity['kind'] =
      i > 0 && i % 7 === 0 ? 'arrow_paralysis' : i > 0 && i % 5 === 0 ? 'arrow_poison' : 'arrow_regular';
    const laneOffset = total === 1 ? 0 : (i % 3) - 1;
    state.projectiles.push({
      id: `pr_${state.nextUid++}`,
      kind,
      x: fromLeft ? 79 : 81,
      y: py + (total >= 5 && i >= 2 ? laneOffset : 0),
      dx: fromLeft ? 1 : -1,
      dy: 0,
      owner: 'trap',
      damage: state.difficulty === 'true' ? (zone === 4 ? 10 : 8) : 6,
      stepsPerTurn: 2,
      rangeLeft: 4,
      alive: true,
      targetZone: rngPick(state.rngState, BODY_ZONES),
    });
  }
}

function resolveProjectiles(state: GameState, events: GameEvent[]): void {
  const p = state.player;
  const derived = getPlayerDerived(state);

  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const pr = state.projectiles[i]!;
    if (!pr.alive) {
      state.projectiles.splice(i, 1);
      continue;
    }

    for (let s = 0; s < pr.stepsPerTurn && pr.alive; s++) {
      const nx = pr.x + pr.dx;
      const ny = pr.y + pr.dy;
      if (pr.rangeLeft <= 0) {
        pr.alive = false;
        break;
      }
      pr.rangeLeft -= 1;

      if (!inBounds(state, nx, ny)) {
        pr.alive = false;
        break;
      }

      const t = state.tiles[ny]![nx]!;
      // Any projectile hitting an oil barrel bursts it (fireball ignites immediately!)
      if (t.kind === 'oil_barrel') {
        burstOilBarrel(state, nx, ny, pr.kind === 'fireball', events);
        pr.alive = false;
        break;
      }
      // Player projectiles can chip barricades and tactical props (fireballs also detonate!)
      if (pr.owner === 'player' && isTacticalProp(t.kind)) {
        if (pr.kind === 'fireball') {
          detonateFire(state, nx, ny, 14 + Math.round((derived.intelligence - 10) * 1.5), events, 'staff');
        } else {
          damageTacticalProp(state, nx, ny, Math.max(4, pr.damage), events);
        }
        pr.alive = false;
        break;
      }
      if (pr.owner === 'player' && t.kind === 'goblin_barricade') {
        damageBarricade(state, nx, ny, 1, events);
        pr.alive = false;
        break;
      }
      // Fireball hits oil, barricade, or wall -> explode!
      if (pr.kind === 'fireball' && (t.oil || !t.walkable || t.kind === 'door_boss' || getMonsterAt(state, nx, ny))) {
        detonateFire(state, nx, ny, 14 + Math.round((derived.intelligence - 10) * 1.5), events, t.oil ? 'oil' : 'staff');
        pr.alive = false;
        break;
      }

      if (t.kind === 'door_boss' || (!t.walkable && !t.transparent) || (t.kind === 'smoke_cloud' && pr.kind !== 'fireball')) {
        pr.alive = false;
        break;
      }

      pr.x = nx;
      pr.y = ny;

      // Player hits arrow, thrown weapon, or spell projectile
      if (pr.owner !== 'player' && pr.x === p.x && pr.y === p.y) {
        if (pr.kind === 'arcane_bolt' || pr.kind === 'blood_bolt') {
          applyMagicDamageToPlayer(
            state,
            pr.damage,
            pr.kind === 'blood_bolt' ? 'Кровавый разряд' : 'Магический разряд',
            events,
            true
          );
          pr.alive = false;
          if (state.isDead) return;
          break;
        }

        const isThrownHeavy = pr.kind === 'javelin' || pr.kind === 'throwing_axe';

        if (hasStatus(p.statuses, 'deflection_ready') && pr.kind !== 'fireball') {
          p.telemetry.arrowsCaughtOrDodged += 1;
          p.telemetry.arrowsBlockedOrDodged = (p.telemetry.arrowsBlockedOrDodged ?? 0) + 1;
          removeStatus(p.statuses, 'deflection_ready');
          addMastery(state, 'deflection', 12, events);
          appendLog(
            state,
            'skill',
            isThrownHeavy
              ? '[ ОТКЛОНЕНИЕ! ] Вы отводите брошенное оружие в сторону без урона!'
              : '[ ОТКЛОНЕНИЕ! ] Вы отбиваете летящую стрелу в сторону без урона!'
          );
          pushToast(state, isThrownHeavy ? '[ БРОСОК ОТКЛОНЁН ]' : '[ СТРЕЛА ОТКЛОНЕНА ]', 'cyan');
          events.push({ type: 'DEFLECT', x: p.x, y: p.y, text: 'ОТКЛОНЕНО', sfx: 'deflect' });
          pr.alive = false;
          break;
        }

        const canCatch =
          !isThrownHeavy &&
          (derived.agility >= 12 ||
            isSkillUnlocked(p, 'block') ||
            isSkillUnlocked(p, 'field_of_vision') ||
            hasStatus(p.statuses, 'active_block'));
        const catchChance = Math.min(0.45, 0.14 + (derived.agility - 10) * 0.025 + (hasStatus(p.statuses, 'active_block') ? 0.28 : 0));

        if (!isThrownHeavy && pr.kind !== 'fireball' && pr.kind !== 'spirit_shard' && canCatch && rngChance(state.rngState, catchChance)) {
          const itemId =
            pr.kind === 'arrow_paralysis'
              ? 'arrow_paralysis'
              : pr.kind === 'arrow_poison'
                ? 'arrow_poison'
                : 'arrow_regular';
          addItemToInventory(state, itemId, 1);
          p.telemetry.arrowsCaughtOrDodged += 1;
          p.telemetry.arrowsBlockedOrDodged = (p.telemetry.arrowsBlockedOrDodged ?? 0) + 1;
          tryUnlockNormalDeflection(state, events);
          p.telemetry.agiActions += 1;
          advanceSkillProgress(state, 'enhanced_sensation', 1, events);
          appendLog(state, 'skill', `Вы на лету перехватываете стрелу (${ITEMS[itemId]?.name})!`);
          events.push({ type: 'ARROW_CAUGHT', x: p.x, y: p.y, text: '+1 СТРЕЛА', sfx: 'whoosh' });
          pr.alive = false;
          break;
        }

        // Hit by arrow or thrown weapon!
        let dmg = Math.max(1, pr.damage - Math.round(derived.defense * (isThrownHeavy ? 0.5 : 0.4)));
        const wasBlockedProj = hasStatus(p.statuses, 'active_block');
        if (wasBlockedProj) {
          const offDef = p.equipment.offHand ? ITEMS[p.equipment.offHand.itemId] : null;
          const hasShield = offDef?.category === 'shield';
          const projRed = hasShield && isSkillUnlocked(p, 'shieldmanship') ? 0.35 : 0.45;
          dmg = Math.max(1, Math.round(dmg * projRed));
          p.telemetry.arrowsBlockedOrDodged = (p.telemetry.arrowsBlockedOrDodged ?? 0) + 1;
          tryUnlockNormalDeflection(state, events);
          events.push({ type: 'BLOCK', x: p.x, y: p.y, text: 'БЛОК!', sfx: 'shield_clang' });
        }
        if (hasStatus(p.statuses, 'endurance_invuln')) dmg = 0;

        if (dmg >= p.hp && isSkillUnlocked(p, 'endurance') && p.enduranceCooldown <= 0) {
          p.hp = 1;
          p.enduranceCooldown = SKILLS.endurance!.cooldownTurns;
          addOrRefreshStatus(p.statuses, 'endurance_invuln', 2, 1);
          appendLog(state, 'skill', '[ СТОЙКОСТЬ! ] Смертельный бросок пережит на 1 HP!');
          pr.alive = false;
          break;
        }
        if (dmg >= p.hp && tryThresholdOfDeathRescue(state, events)) {
          pr.alive = false;
          break;
        }

        p.hp = Math.max(0, p.hp - dmg);
        const zone = pr.targetZone ?? rngPick(state.rngState, BODY_ZONES);
        damageBodyZone(p, zone, dmg > 0 ? 14 : 0, dmg >= (isThrownHeavy ? 8 : 5) && !wasBlockedProj ? 3 : 0, dmg > 0 ? 18 : 0);
        if (dmg >= (isThrownHeavy ? 8 : 5) && !wasBlockedProj) addOrRefreshStatus(p.statuses, 'bleeding', 3, 1);
        if (pr.kind === 'arrow_poison') addOrRefreshStatus(p.statuses, 'poison', 5, 1);
        if (pr.kind === 'arrow_paralysis') addOrRefreshStatus(p.statuses, 'paralysis', 2, 1);

        events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmg, sfx: isThrownHeavy ? 'hit_player' : 'arrow_hit' });
        const projSrc =
          pr.kind === 'throwing_axe'
            ? 'Метательный топор'
            : pr.kind === 'javelin'
              ? 'Орочье копьё'
              : pr.owner === 'enemy'
                ? 'Стрела врага'
                : 'Стрела ловушки';
        appendLog(state, 'damage', `${projSrc} поражает (${BODY_ZONE_LABELS[zone]}): ${dmg} урона! (Боль: ${p.pain}%)`);

        // Enduring severe pain in arrow gauntlet triggers Pain Reduction!
        if (p.pain >= 70) {
          p.telemetry.highPainTurnsEndured += 1;
          advanceSkillProgress(state, 'pain_reduction', 1, events);
        }

        pr.alive = false;
        if (p.hp <= 0) {
          killPlayer(
            state,
            pr.kind === 'throwing_axe'
              ? 'Сражён метательным топором вождя'
              : pr.kind === 'javelin'
                ? 'Пронзён орочьим дротиком'
                : pr.owner === 'enemy'
                  ? 'Поражён вражеской стрелой'
                  : 'Пронзён стрелами ловушки',
            events
          );
          return;
        }
        break;
      }

      // Projectile hits monster
      const mon = getMonsterAt(state, pr.x, pr.y);
      if (mon && (pr.owner === 'player' || pr.owner === 'trap')) {
        if (pr.kind === 'fireball') {
          detonateFire(state, pr.x, pr.y, pr.damage, events, 'staff');
        } else if (pr.kind === 'spirit_shard') {
          resolveSpiritHit(state, mon, pr, events);
        } else {
          applyDamageToMonster(state, mon, pr.damage, {
            events,
            isClean: true,
            label: ITEMS[pr.kind === 'arrow_poison' ? 'arrow_poison' : pr.kind === 'arrow_paralysis' ? 'arrow_paralysis' : 'arrow_regular']?.name,
          });
          if (pr.owner === 'player' && mon.alive && (p.weaponPoisonTurns ?? 0) > 0) {
            addOrRefreshStatus(mon.statuses, 'poison', 3, 1);
            appendLog(state, 'combat', `Яд на оружии отравляет ${mon.name}!`);
          }
          if (pr.kind === 'arrow_poison' && mon.alive) {
            if (rngChance(state.rngState, 0.72)) {
              addOrRefreshStatus(mon.statuses, 'poison', 8, 1);
              appendLog(state, 'combat', `${mon.name}: отравление ядом!`);
            }
          }
          if (pr.kind === 'arrow_paralysis' && mon.alive) {
            if (mon.defId === 'lakiratas_servant_awakened') {
              appendLog(state, 'danger', 'Багровая аура Лакиратаса отторгает паралич!');
            } else if (
              mon.isBoss &&
              ((mon.defId === 'giant_rat_boss' && mon.phase === 2) || mon.phase >= 3 || hasStatus(mon.statuses, 'berserk')) &&
              DIFFICULTIES[state.difficulty].bossBerserkImmuneToParalysis
            ) {
              appendLog(state, 'danger', 'Берсерк игнорирует парализующую стрелу!');
            } else {
              addOrRefreshStatus(mon.statuses, 'paralysis', mon.isBoss ? 5 : 4, 1);
              appendLog(state, 'skill', `${mon.name} ${mon.defId.includes('rat') ? 'ПАРАЛИЗОВАНА' : 'ПАРАЛИЗОВАН'}!`);
            }
          }
        }
        pr.alive = false;
        break;
      }

      if (pr.rangeLeft <= 0) pr.alive = false;
    }

    if (pr.alive) {
      events.push({ type: 'PROJECTILE_STEP', x: pr.x, y: pr.y, text: pr.kind });
    } else {
      state.projectiles.splice(i, 1);
    }
  }
}

function resolveSpiritHit(
  state: GameState,
  mon: MonsterEntity,
  pr: ProjectileEntity,
  events: GameEvent[]
): void {
  const p = state.player;
  const eff = pr.spiritEffect ?? 'frost';
  if (eff === 'frost') {
    applyDamageToMonster(state, mon, pr.damage, { events, isFire: true, fireSource: 'staff', label: 'Морозный осколок' });
    if (mon.alive) {
      addOrRefreshStatus(mon.statuses, 'frost_slow', 2, 1);
      appendLog(state, 'skill', `[ Морозный осколок ] ${mon.name} скован инеем (2 х.)!`);
    }
  } else if (eff === 'drain') {
    const before = mon.hp;
    applyDamageToMonster(state, mon, pr.damage, { events, isFire: true, fireSource: 'staff', label: 'Вытягивание души' });
    const dealt = Math.max(1, before - Math.max(0, mon.hp));
    const heal = Math.max(1, Math.round(dealt * 0.5));
    const derived = getPlayerDerived(state);
    p.hp = Math.min(derived.maxHp, p.hp + heal);
    appendLog(state, 'skill', `[ Вытягивание души ] +${heal} HP возвращено из ${mon.name}!`);
    events.push({ type: 'HEAL', x: p.x, y: p.y, amount: heal, text: `+${heal} HP`, sfx: 'spirit_burst' });
  } else if (eff === 'gust') {
    applyDamageToMonster(state, mon, Math.max(4, Math.round(pr.damage * 0.65)), { events, isFire: true, fireSource: 'staff', label: 'Толчок вихрем' });
    if (mon.alive) {
      let pushed = 0;
      let slammed = false;
      for (let k = 0; k < 2; k++) {
        const nx = mon.x + pr.dx;
        const ny = mon.y + pr.dy;
        const nt = getTile(state, nx, ny);
        if (!nt || !nt.walkable || getMonsterAt(state, nx, ny) || (nx === p.x && ny === p.y)) {
          slammed = true;
          break;
        }
        mon.x = nx;
        mon.y = ny;
        pushed++;
        if (nt.kind === 'ember_bed') {
          breakOrcGuard(state, mon, events, 'Тлеющие угли', 3);
          applyDamageToMonster(state, mon, 16, { events, isFire: true, fireSource: 'trap', label: 'Тлеющие угли' });
          if (mon.alive) {
            addOrRefreshStatus(mon.statuses, 'burn', 5, 1);
            addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
          }
          break;
        }
      }
      if (slammed) {
        applyDamageToMonster(state, mon, 6, { events, isClean: true, label: 'Удар вихря о преграду' });
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
      }
      appendLog(state, 'skill', `[ Толчок вихрем ] ${mon.name} отброшен на ${pushed} кл.${slammed ? ' (+6 урона о стену!)' : ''}`);
    }
  } else if (eff === 'sunder') {
    applyDamageToMonster(state, mon, pr.damage, { events, isFire: true, fireSource: 'staff', label: 'Искры пробития' });
    if (mon.alive) {
      addOrRefreshStatus(mon.statuses, 'armor_sunder', 3, 1);
      appendLog(state, 'skill', `[ Искры пробития ] Броня ${mon.name} расколота (-3 ЗАЩ на 3 х.)!`);
    }
  } else {
    mon.telegraph = null;
    applyDamageToMonster(state, mon, Math.max(6, pr.damage - 3), { events, isFire: true, fireSource: 'staff', label: 'Дуга помех' });
    if (mon.alive) {
      addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
      appendLog(state, 'skill', `[ Дуга помех ] Замысел ${mon.name} прерван, цель теряет баланс!`);
    }
  }
}

function damageBarricade(
  state: GameState,
  x: number,
  y: number,
  dmg: number,
  events: GameEvent[]
): boolean {
  const t = getTile(state, x, y);
  if (!t || t.kind !== 'goblin_barricade') return false;
  const nextHp = (t.hp ?? 2) - dmg;
  if (nextHp <= 0) {
    t.kind = 'rubble';
    t.hp = 0;
    t.walkable = true;
    t.transparent = true;
    appendLog(state, 'combat', '[ Баррикада разбита! ]');
    events.push({ type: 'BARRICADE_BREAK', x, y, sfx: 'barricade_break' });
    recomputeFov(state, state.player.x, state.player.y, getPlayerDerived(state).fovRadius);
    return true;
  }
  t.hp = nextHp;
  appendLog(state, 'combat', `Вы бьёте по баррикаде (прочность: ${nextHp}).`);
  events.push({ type: 'ATTACK', x: state.player.x, y: state.player.y, targetX: x, targetY: y, sfx: 'hit_enemy' });
  return false;
}

function maybeOpenFloor5SecretChapel(state: GameState, events: GameEvent[]): void {
  if (state.floor !== 5) return;
  const p = state.player;
  const fp5 = getOrCreateFloorProgress(p, 5);
  if (fp5.secretPuzzleSolved) return;
  const drums = getFloorDef(5)?.landmarks.secretCrackedDrums ?? [];
  if (drums.length === 0) return;
  if (!fp5.secretBannerRead || (fp5.secretDrumsSmashed?.length ?? 0) < drums.length) return;
  fp5.secretPuzzleSolved = true;
  const sb = getFloorDef(5)?.landmarks.secretBrickPos;
  const st = sb ? getTile(state, sb.x, sb.y) : null;
  if (st && st.kind === 'secret_wall') {
    st.kind = 'basalt_floor';
    st.walkable = true;
    st.transparent = true;
    st.discovered = true;
  }
  appendLog(
    state,
    'system',
    '[ КЛЯТВА ОТОЗВАЛАСЬ! ] Оба треснувших барабана умолкли — в северной стене у Преддверия Плато с глухим рокотом отъехала тайная плита Часовни!'
  );
  pushToast(state, '[ ЧАСОВНЯ КЛЯТВОПРИНОСЦА ОТКРЫТА! ]', 'gold');
  events.push({ type: 'SECRET_OPEN', sfx: 'secret_open' });
  recomputeFov(state, p.x, p.y, getPlayerDerived(state).fovRadius);
}

function activateLatranBrazier(state: GameState): void {
  const bp = getFloorDef(5)?.landmarks.bloodBrazierPos;
  if (!bp) return;
  const bt = getTile(state, bp.x, bp.y);
  if (!bt || bt.kind === 'blood_brazier') return;
  bt.kind = 'blood_brazier';
  bt.hp = 30;
  bt.walkable = false;
  bt.transparent = true;
  bt.label = 'Кровавая жаровня';
  if (!state.lights.some((l) => l.x === bp.x && l.y === bp.y)) {
    state.lights.push({ x: bp.x, y: bp.y, radius: 6, color: 'blood_gold' });
  }
  recomputeFov(state, state.player.x, state.player.y, getPlayerDerived(state).fovRadius);
}

function damageTacticalProp(
  state: GameState,
  x: number,
  y: number,
  dmg: number,
  events: GameEvent[]
): boolean {
  const t = getTile(state, x, y);
  if (
    !t ||
    (t.kind !== 'war_banner' && t.kind !== 'dread_totem' && t.kind !== 'war_drum' && t.kind !== 'blood_brazier')
  ) {
    return false;
  }
  const kind = t.kind;
  const isBanner = kind === 'war_banner';
  const isDrum = kind === 'war_drum';
  const isBloodBrazier = kind === 'blood_brazier';
  const nextHp = (t.hp ?? 30) - dmg;
  if (nextHp <= 0) {
    t.kind = 'rubble';
    t.hp = 0;
    t.walkable = true;
    t.transparent = true;
    state.lights = state.lights.filter((l) => !(l.x === x && l.y === y));
    const radius = isDrum || isBloodBrazier ? 6 : 5;
    for (const m of state.monsters) {
      if (!m.alive || m.isDummy || m.isNpcSpar) continue;
      if (manhattan(m.x, m.y, x, y) <= radius || (isBloodBrazier && m.role === 'orc_chief_latran')) {
        addOrRefreshStatus(m.statuses, 'off_balance', 2, 1);
      }
    }
    state.player.mentalFatigue = Math.max(0, state.player.mentalFatigue - 10);
    if (isDrum) {
      appendLog(
        state,
        'system',
        '[ ОСАДНЫЙ БАРАБАН РАСКОЛОТ! ] Гул стихает — ярость отряда падает, враги рядом теряют равновесие (-10% усталости разума).'
      );
      pushToast(state, '[ БАРАБАН РАСКОЛОТ! ]', 'gold');
      events.push({ type: 'BARRICADE_BREAK', x, y, sfx: 'war_drum_boom' });
      if (state.floor === 5) {
        const cracked = getFloorDef(5)?.landmarks.secretCrackedDrums ?? [];
        const key = `${x},${y}`;
        if (cracked.some((d) => d.x === x && d.y === y)) {
          const fp5 = getOrCreateFloorProgress(state.player, 5);
          if (!fp5.secretDrumsSmashed) fp5.secretDrumsSmashed = [];
          if (!fp5.secretDrumsSmashed.includes(key)) {
            fp5.secretDrumsSmashed.push(key);
            appendLog(
              state,
              'system',
              `[ Древняя трещина лопнула (${fp5.secretDrumsSmashed.length}/${cracked.length})… ]`
            );
          }
          maybeOpenFloor5SecretChapel(state, events);
        }
      }
    } else if (isBloodBrazier) {
      if (state.floor === 5) {
        const fp5 = getOrCreateFloorProgress(state.player, 5);
        fp5.latranBrazierCooldown = 8;
      }
      appendLog(
        state,
        'system',
        '[ КРОВАВАЯ ЖАРОВНЯ ПОГАШЕНА! ] Поток жертвенного огня оборван — Латран теряет усиление и равновесие (-10% усталости разума)!'
      );
      pushToast(state, '[ ЖАРОВНЯ ПОГАШЕНА! ]', 'gold');
      events.push({ type: 'BARRICADE_BREAK', x, y, sfx: 'barricade_break' });
    } else {
      appendLog(
        state,
        'system',
        isBanner
          ? '[ БОЕВОЕ ЗНАМЯ СОРВАНО! ] Враги рядом теряют боевой дух и равновесие (-10% усталости разума).'
          : '[ ТОТЕМ УЖАСА РАЗБИТ! ] Тёмный шёпот стихает — враги рядом ошеломлены (-10% усталости разума).'
      );
      pushToast(state, isBanner ? '[ ЗНАМЯ УНИЧТОЖЕНО! ]' : '[ ТОТЕМ РАЗБИТ! ]', 'gold');
      events.push({ type: 'BARRICADE_BREAK', x, y, sfx: 'barricade_break' });
    }
    recomputeFov(state, state.player.x, state.player.y, getPlayerDerived(state).fovRadius);
    return true;
  }
  t.hp = nextHp;
  const label = isDrum
    ? 'осадному барабану'
    : isBloodBrazier
      ? 'кровавой жаровне'
      : isBanner
        ? 'боевому знамени'
        : 'тотему ужаса';
  appendLog(state, 'combat', `Вы бьёте по ${label} (прочность: ${nextHp}/30).`);
  events.push({ type: 'DAMAGE', x, y, amount: dmg, sfx: isDrum ? 'war_drum_boom' : 'hit_enemy' });
  return false;
}

function burstOilBarrel(
  state: GameState,
  x: number,
  y: number,
  ignite: boolean,
  events: GameEvent[]
): boolean {
  const t = getTile(state, x, y);
  if (!t || t.kind !== 'oil_barrel') return false;

  t.kind = 'rubble';
  t.hp = 0;
  t.walkable = true;
  t.transparent = true;

  events.push({ type: 'BARREL_BURST', x, y, sfx: 'barrel_burst' });
  appendLog(state, 'combat', '[ Бочка с маслом разлетается вдребезги! ]');

  let shouldIgnite = ignite;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nt = getTile(state, x + dx, y + dy);
      if (!nt) continue;
      if (nt.fireTurns > 0) shouldIgnite = true;
      if (nt.walkable) nt.oil = true;
    }
  }

  if (shouldIgnite) {
    const chainBarrels: Array<{ x: number; y: number }> = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        const nt = getTile(state, nx, ny);
        if (!nt) continue;
        if (nt.kind === 'goblin_barricade') {
          damageBarricade(state, nx, ny, 2, events);
        } else if (isTacticalProp(nt.kind)) {
          damageTacticalProp(state, nx, ny, 14, events);
        } else if (nt.kind === 'oil_barrel') {
          chainBarrels.push({ x: nx, y: ny });
        }
        if (nt.walkable && nt.oil) {
          nt.oil = false;
          nt.fireTurns = Math.max(nt.fireTurns, 4);
          nt.fireSource = 'oil';
        }
        const mon = getMonsterAt(state, nx, ny);
        if (mon) {
          applyDamageToMonster(state, mon, 14, {
            events,
            isFire: true,
            fireSource: 'oil',
            label: 'Взрыв бочки масла',
          });
          if (mon.alive) {
            addOrRefreshStatus(mon.statuses, 'burn', 8, 1);
            appendLog(state, 'combat', `${mon.name} охвачена пламенем [Ожог]!`);
          }
        }
      }
    }
    events.push({ type: 'FIREBALL', x, y, amount: 14, sfx: 'fire' });
    for (const cb of chainBarrels) {
      burstOilBarrel(state, cb.x, cb.y, true, events);
    }
  }

  recomputeFov(state, state.player.x, state.player.y, getPlayerDerived(state).fovRadius);
  return true;
}

function detonateFire(
  state: GameState,
  cx: number,
  cy: number,
  dmg: number,
  events: GameEvent[],
  fireSource: FireSource = 'bomb'
): void {
  events.push({ type: 'FIREBALL', x: cx, y: cy, amount: dmg, sfx: 'fire' });
  const visited = new Set<string>();
  const hitProps = new Set<string>();
  const q: Array<{ x: number; y: number; r: number }> = [];

  if (fireSource === 'bomb') {
    // Bombs splash real 3x3 AoE fire damage & hit props once each (no double-hit!)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bx = cx + dx;
        const by = cy + dy;
        const bt = getTile(state, bx, by);
        if (!bt) continue;
        const pk = `${bx},${by}`;
        if (bt.kind === 'goblin_barricade') {
          if (!hitProps.has(pk)) {
            hitProps.add(pk);
            damageBarricade(state, bx, by, 2, events);
          }
        } else if (isTacticalProp(bt.kind)) {
          if (!hitProps.has(pk)) {
            hitProps.add(pk);
            damageTacticalProp(state, bx, by, dmg, events);
          }
        } else if (bt.kind === 'oil_barrel') {
          if (!hitProps.has(pk)) {
            hitProps.add(pk);
            burstOilBarrel(state, bx, by, true, events);
          }
        } else if (bt.walkable) {
          q.push({ x: bx, y: by, r: 0 });
        }
      }
    }
  } else {
    q.push({ x: cx, y: cy, r: 1 });
  }

  while (q.length > 0) {
    const cur = q.shift()!;
    const key = `${cur.x},${cur.y}`;
    if (visited.has(key)) continue;
    visited.add(key);

    const t = getTile(state, cur.x, cur.y);
    if (!t) continue;
    if (t.kind === 'goblin_barricade') {
      if (!hitProps.has(key)) {
        hitProps.add(key);
        damageBarricade(state, cur.x, cur.y, 2, events);
      }
      continue;
    }
    if (isTacticalProp(t.kind)) {
      if (!hitProps.has(key)) {
        hitProps.add(key);
        damageTacticalProp(state, cur.x, cur.y, dmg, events);
      }
      continue;
    }
    if (t.kind === 'oil_barrel') {
      if (!hitProps.has(key)) {
        hitProps.add(key);
        burstOilBarrel(state, cur.x, cur.y, true, events);
      }
      continue;
    }
    if (!t.walkable) continue;

    if (t.oil) {
      t.oil = false;
      t.fireTurns = 8;
      t.fireSource = fireSource === 'bomb' ? 'bomb' : 'oil';
      // Chain ignite neighboring oil tiles!
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nt = getTile(state, cur.x + dx!, cur.y + dy!);
        if (nt?.oil) q.push({ x: cur.x + dx!, y: cur.y + dy!, r: 1 });
      }
    } else if (cur.r >= 0) {
      t.fireTurns = Math.max(t.fireTurns, 3);
      if (fireSource === 'bomb' || fireSource === 'oil' || !t.fireSource) {
        t.fireSource = fireSource;
      }
    }

    const mon = getMonsterAt(state, cur.x, cur.y);
    if (mon) {
      applyDamageToMonster(state, mon, dmg, { events, isFire: true, fireSource, label: 'Огонь' });
      if (mon.alive) {
        addOrRefreshStatus(mon.statuses, 'burn', 8, 1);
        appendLog(state, 'combat', `${mon.name} охвачена пламенем [Ожог]!`);
      }
    }
  }
}

function advanceWorldTurn(state: GameState, tuSpent: number, events: GameEvent[]): void {
  const p = state.player;
  const diff = DIFFICULTIES[state.difficulty];
  state.turn += 1;
  state.timeSeconds += Math.max(1, Math.round(tuSpent / 16));

  // Day progression (~120 turns = 1 game day inside the Labyrinth)
  const newDay = 1 + Math.floor(state.turn / 120);
  if (newDay > state.community.day) {
    state.community.day = newDay;
    syncCommunityUnlocks(state);
    appendLog(state, 'system', `[ Наступил день ${newDay} в Лабиринте. ]`);
  }

  // Cooldowns & Trap corridor cooldowns
  tickSkillCooldowns(state);
  if ((p.shoveCooldown ?? 0) > 0) p.shoveCooldown = Math.max(0, (p.shoveCooldown ?? 0) - 1);
  if ((p.weaponPoisonTurns ?? 0) > 0) p.weaponPoisonTurns = Math.max(0, (p.weaponPoisonTurns ?? 0) - 1);
  for (const k of Object.keys(state.trapCorridor.zoneCooldowns)) {
    const z = Number(k);
    if ((state.trapCorridor.zoneCooldowns[z] ?? 0) > 0) {
      state.trapCorridor.zoneCooldowns[z] = Math.max(0, state.trapCorridor.zoneCooldowns[z]! - 1);
    }
  }

  // Hunger & slow natural regeneration
  p.hunger = Math.min(100, p.hunger + 0.16 * diff.hungerRateMult);
  const derived = computeDerivedStats(p);
  const stamRegen = isHeadInjured(p.anatomy) ? 4 : 6;
  p.stamina = Math.min(derived.maxStamina, p.stamina + stamRegen);
  if (state.turn % 10 === 0 && p.mp < derived.maxMp) p.mp = Math.min(derived.maxMp, p.mp + 1);
  if (state.turn % 25 === 0 && p.hp < derived.maxHp && !hasStatus(p.statuses, 'bleeding')) {
    p.hp = Math.min(derived.maxHp, p.hp + 1);
  }
  if (p.pain > 0 && state.turn % 4 === 0) {
    const drop = isSkillUnlocked(p, 'pain_reduction') ? 3 : 1;
    p.pain = Math.max(0, p.pain - drop);
  }

  // Food spoilage!
  const spoiledCount = tickSpoilage(p, 1);
  if (spoiledCount > 0) {
    appendLog(state, 'danger', 'Запах гнили из рюкзака… часть сырого мяса испортилась!');
  }

  // Active status effects on player
  const bleeds = totalBleedingTurns(p.anatomy);
  if (bleeds > 0) {
    p.hp = Math.max(0, p.hp - 1);
    for (const z of BODY_ZONES) {
      if (p.anatomy[z].bleeding > 0) p.anatomy[z].bleeding -= 1;
    }
    if (p.hp <= 0) {
      killPlayer(state, 'Истёк кровью от незалеченной раны', events);
      return;
    }
  }

  if (hasStatus(p.statuses, 'rat_fever')) {
    p.telemetry.activeFeverTurns += 1;
    p.pain = Math.min(100, p.pain + 1);
    if (state.turn % 3 === 0) p.hp = Math.max(1, p.hp - 2);
    if (p.telemetry.activeFeverTurns % 5 === 0) {
      appendLog(state, 'skill', 'Организм борется с крысиной лихорадкой — теперь её можно очистить в Источнике!');
    }
  }

  if (hasStatus(p.statuses, 'spoiled_sickness')) {
    p.hp = Math.max(0, p.hp - 2);
    p.pain = Math.min(100, p.pain + 2);
    if (p.hp <= 0) {
      killPlayer(state, 'Умер от отравления испорченным мясом', events);
      return;
    }
  }

  if (hasStatus(p.statuses, 'poison')) {
    p.hp = Math.max(0, p.hp - 1);
    if (p.hp <= 0) {
      killPlayer(state, 'Погиб от яда', events);
      return;
    }
  }

  if (hasStatus(p.statuses, 'burn')) {
    const burnDmg = p.equipment.wristGuard?.itemId === 'ashen_wrist_guard' ? 1 : 2;
    p.hp = Math.max(0, p.hp - burnDmg);
    p.pain = Math.min(100, p.pain + (p.equipment.wristGuard?.itemId === 'ashen_wrist_guard' ? 1 : 2));
    if (p.hp <= 0) {
      killPlayer(state, 'Сгорел заживо', events);
      return;
    }
  }

  // Sustained Combat active streak (true mode only rewards the skill, safe tracking on all floors)
  const fp = getOrCreateFloorProgress(p, state.floor);
  const inActiveFight = state.monsters.some((m) => m.alive && !m.isDummy && !m.isNpcSpar && m.alerted && manhattan(m.x, m.y, p.x, p.y) <= 7);
  if (inActiveFight) {
    fp.sustainedCombatStreak = (fp.sustainedCombatStreak ?? 0) + 1;
    if (DIFFICULTIES[state.difficulty].allowSupremeSoloRewards && fp.sustainedCombatStreak >= 10) {
      advanceSkillProgress(state, 'sustained_combat', 1, events);
    }
  } else {
    fp.sustainedCombatStreak = 0;
    fp.warlordAmbushGuardUsed = false;
  }

  // Miasma tile hazard (blocked by Breathless!)
  const standingTile = getTile(state, p.x, p.y);
  if (standingTile?.kind === 'miasma_tile') {
    if (isSkillUnlocked(p, 'breathless') || hasStatus(p.statuses, 'breathless')) {
      // Breathless neutralizes miasma fumes cleanly
    } else {
      const resist = isSkillUnlocked(p, 'disease_resistance') ? 0.5 : 1.0;
      const stamDrain = Math.max(2, Math.round(6 * resist));
      p.stamina = Math.max(0, p.stamina - stamDrain);
      addOrRefreshStatus(p.statuses, 'miasma_choke', 2, 1);
      if (state.turn % 3 === 0) {
        addOrRefreshStatus(p.statuses, 'poison', 2, 1);
        appendLog(state, 'danger', 'Ядовитые миазмы обжигают лёгкие! (-СТ, [Яд] на 2 х.)');
      }
    }
  }

  // Floor 4 Choking Ash & Ember Bed tile hazards
  if (standingTile?.kind === 'choking_ash') {
    if (hasStatus(p.statuses, 'breathless')) {
      // Active Breathless grants 100% ash immunity
    } else {
      const hasPassiveBreathless = isSkillUnlocked(p, 'breathless');
      const drain = hasPassiveBreathless ? 4 : 8;
      p.stamina = Math.max(0, p.stamina - drain);
      addOrRefreshStatus(p.statuses, 'ash_choke', 2, 1);
      if (state.turn % 3 === 0) {
        appendLog(
          state,
          'danger',
          hasPassiveBreathless
            ? 'Удушливый пепел сбивает дыхание (-4 СТ, пассив. Задержка дыхания смягчает). Включите [Задержку дыхания] для полной защиты!'
            : 'Удушливый пепел забивает лёгкие (-8 СТ, -2 обзора, -15% точности)! Включите [Задержку дыхания].'
        );
      }
    }
  }
  if (standingTile?.kind === 'ember_bed' && !hasStatus(p.statuses, 'endurance_invuln')) {
    const fireMult = p.equipment.wristGuard?.itemId === 'ashen_wrist_guard' ? 0.5 : 1;
    let rawEmber = Math.max(1, Math.round(6 * fireMult));
    const blockThr = isSkillUnlocked(p, 'block') ? 1 + Math.floor((p.skills.block?.mastery ?? 0) / 35) : 0;
    if (blockThr > 0 && rawEmber <= blockThr) {
      rawEmber = 0;
    }
    if (rawEmber > 0) {
      p.hp = Math.max(0, p.hp - rawEmber);
      addOrRefreshStatus(p.statuses, 'burn', 3, 1);
      appendLog(state, 'danger', `Тлеющие угли обжигают ноги (-${rawEmber} HP, [Ожог] 3 х.)!`);
      if (p.hp <= 0) {
        killPlayer(state, 'Сгорел на тлеющих углях', events);
        return;
      }
    }
  }

  if (standingTile?.kind === 'plague_pool' && !hasStatus(p.statuses, 'endurance_invuln')) {
    const disRes = isSkillUnlocked(p, 'disease_resistance');
    const poolDmg = disRes ? 2 : 4;
    p.hp = Math.max(0, p.hp - poolDmg);
    addOrRefreshStatus(p.statuses, 'poison', disRes ? 2 : 4, 1);
    appendLog(
      state,
      'danger',
      `Кровавая чумная лужа разъедает кожу (-${poolDmg} HP, [Яд]${disRes ? ', смягчено сопротивлением' : ''})!`
    );
    if (p.hp <= 0) {
      killPlayer(state, 'Растворён в кровавой чумной луже', events);
      return;
    }
  }

  // High pain endurance tracking
  if (p.pain >= 70 && !isSafeZoneSector(state.currentSector)) {
    p.telemetry.highPainTurnsEndured += 1;
    if (p.telemetry.highPainTurnsEndured % 2 === 0) {
      advanceSkillProgress(state, 'pain_reduction', 1, events);
    }
  }

  // Fire tile ticking & monster status ticking
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      const t = state.tiles[y]![x]!;
      if (t.fireTurns > 0) {
        t.fireTurns -= 1;
        const src: FireSource = t.fireSource ?? 'oil';
        const mon = getMonsterAt(state, x, y);
        if (mon) {
          applyDamageToMonster(state, mon, mon.isBoss ? 5 : 4, { events, isFire: true, fireSource: src, label: 'Пожар' });
        }
        if (t.fireTurns === 0) t.fireSource = undefined;
        if (p.x === x && p.y === y && !hasStatus(p.statuses, 'endurance_invuln')) {
          const fireDmg = p.equipment.wristGuard?.itemId === 'ashen_wrist_guard' ? 1 : 2;
          p.hp = Math.max(0, p.hp - fireDmg);
          if (p.hp <= 0) {
            killPlayer(state, 'Сгорел в пламени масла', events);
            return;
          }
        }
      }
    }
  }

  tickStatuses(p.statuses);

  // Projectiles step
  if (state.projectiles.length > 0) {
    resolveProjectiles(state, events);
    if (state.isDead) return;
  }

  // Floor 3 dread_totem mental pulse (every 3 turns within 5 tiles outside safe zones)
  const curTileBeforeMon = getTile(state, p.x, p.y);
  if (state.floor >= 3 && state.turn % 3 === 0 && curTileBeforeMon && !isSafeZoneSector(curTileBeforeMon.sector)) {
    let nearTotem = false;
    for (let dy = -5; dy <= 5 && !nearTotem; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > 5) continue;
        const tt = getTile(state, p.x + dx, p.y + dy);
        if (tt && tt.kind === 'dread_totem') {
          nearTotem = true;
          break;
        }
      }
    }
    if (nearTotem) {
      p.mentalFatigue = Math.min(100, p.mentalFatigue + 8);
      performMentalCheck(state, 56, 'Тотем ужаса', events);
    }
  }

  // Stealth reveal checks for goblin_assassin (base range 1 so dist-2 ambush can telegraph!)
  const detectRange = isSkillUnlocked(p, 'discernment') || isSkillUnlocked(p, 'enhanced_sensation') ? 3 : 1;
  let heardHiddenAssassin = false;
  for (const hm of state.monsters) {
    if (!hm.alive || !hm.stealthed || hm.stealthRevealed) continue;
    const dToP = manhattan(hm.x, hm.y, p.x, p.y);
    let nearBrazier = false;
    for (let dy = -3; dy <= 3 && !nearBrazier; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const bt = getTile(state, hm.x + dx, hm.y + dy);
        if (bt && bt.kind === 'brazier_lit') {
          nearBrazier = true;
          break;
        }
      }
    }
    if (dToP <= detectRange || nearBrazier) {
      hm.stealthed = false;
      hm.stealthRevealed = true;
      appendLog(
        state,
        'system',
        nearBrazier
          ? `[ Свет жаровни ] Пламя выхватывает из тени скрытого врага: ${hm.name}!`
          : `[ Интуиция ] Вы замечаете движение в тени — раскрыт ${hm.name}!`
      );
      events.push({ type: 'OBSERVE', x: hm.x, y: hm.y });
    } else if (dToP <= 5 && isSkillUnlocked(p, 'dungeon_hearing')) {
      heardHiddenAssassin = true;
    }
  }
  if (heardHiddenAssassin && state.turn % 3 === 0) {
    appendLog(state, 'info', '[ Слух подземелья ] Поблизости едва слышно скользят лёгкие шаги…');
  }

  // Monsters take turns via Energy/TU Scheduler
  for (const mon of state.monsters) {
    if (!mon.alive || mon.isDummy) continue;
    const def = MONSTERS[mon.defId]!;
    const speedFactor =
      mon.defId === 'lakiratas_servant_awakened' && mon.hp <= mon.maxHp * 0.4
        ? 0.8
        : mon.defId === 'goblin_lord' && mon.phase >= 3
          ? 0.8
          : mon.defId === 'orc_warrior_boss' && mon.phase >= 3
            ? 0.84
            : mon.defId === 'orc_chief_latran' && mon.phase >= 3
              ? state.difficulty === 'true'
                ? 0.82
                : 0.9
              : mon.defId === 'orc_berserker' && mon.bloodFrenzyActive
                ? 0.85
                : mon.defId === 'giant_rat_boss' && (mon.phase === 2 || hasStatus(mon.statuses, 'berserk'))
                  ? 0.78
                  : 1.0;
    mon.energy += tuSpent;

    // Burn / Poison / Bleeding DoTs
    if (hasStatus(mon.statuses, 'burn')) {
      const burnSrc: FireSource =
        (mon.bombHitsTaken ?? 0) > 0 || (mon.bombOilDamageTaken ?? 0) > 0 ? 'oil' : 'staff';
      applyDamageToMonster(state, mon, 2, { events, isFire: true, fireSource: burnSrc, label: 'Ожог' });
      if (!mon.alive) continue;
    }
    if (hasStatus(mon.statuses, 'poison')) {
      applyDamageToMonster(state, mon, 2, { events, isClean: true, label: 'Яд' });
      if (!mon.alive) continue;
    }
    if (hasStatus(mon.statuses, 'bleeding')) {
      applyDamageToMonster(state, mon, 3, { events, isClean: true, label: 'Кровотечение' });
      if (!mon.alive) continue;
    }

    const cost = Math.max(55, Math.round(def.speedTu * speedFactor));
    let guard = 0;
    while (mon.energy >= cost && guard < 3 && mon.alive && !state.isDead) {
      const hadTelegraph = mon.telegraph !== null;
      mon.energy -= cost;
      guard++;
      if (isFloor5OrcRole(mon.role)) {
        pickNextFloor5OrcTarget(state, mon, events, {
          resolveMonsterAttack: (m) => resolveMonsterAttack(state, m, events),
          applyMagicDamage: (rawDmg, label, inCombat) => applyMagicDamageToPlayer(state, rawDmg, label, events, inCombat),
          applyConfusion: (dc, reason, inCombat) => applyConfusionToPlayer(state, dc, reason, events, inCombat),
          pushPlayer: (dx, dy, steps, label) => pushPlayerByEnemy(state, dx, dy, steps, label, events),
          activateLatranBrazier: () => activateLatranBrazier(state),
        });
      } else if (isOrcRole(mon.role)) {
        pickNextOrcTarget(state, mon, events, {
          resolveMonsterAttack: (m) => resolveMonsterAttack(state, m, events),
          applyMagicDamage: (rawDmg, label, inCombat) => applyMagicDamageToPlayer(state, rawDmg, label, events, inCombat),
          applyDisarm: (turns, label) => applyDisarmToPlayer(state, turns, label, events),
          pushPlayer: (dx, dy, steps, label) => pushPlayerByEnemy(state, dx, dy, steps, label, events),
          igniteArenaPhase2: (m) => igniteBalthazarEmbers(state, m),
          spawnAshAt: (cx, cy, radius) => spawnAshAt(state, cx, cy, radius),
        });
      } else if (mon.role) {
        pickNextGoblinTarget(state, mon, events, {
          resolveMonsterAttack: (m) => resolveMonsterAttack(state, m, events),
          applyMagicDamage: (rawDmg, label, inCombat) => applyMagicDamageToPlayer(state, rawDmg, label, events, inCombat),
          applyConfusion: (dc, reason, inCombat) => applyConfusionToPlayer(state, dc, reason, events, inCombat),
        });
      } else {
        pickNextRatTarget(state, mon, events, (m) => resolveMonsterAttack(state, m, events));
      }
      // Guarantee the player always gets a turn to react to a newly queued telegraph!
      if (!hadTelegraph && mon.telegraph !== null) break;
    }
    tickStatuses(mon.statuses);
  }

  // Sparring countdown!
  if (p.sparring.active && !p.sparring.betweenPhases) {
    p.sparring.turnsRemaining -= 1;
    p.mentalFatigue = Math.min(100, p.mentalFatigue + 1.4 * diff.mentalFatigueMult);
    if (p.sparring.turnsRemaining <= 0) {
      if (p.sparring.phase < 3) {
        p.sparring.betweenPhases = true;
        appendLog(
          state,
          'npc',
          `[ Фаза спарринга ${p.sparring.phase}/3 пройдена! ] Переведите дух и нажмите «Продолжить спарринг» для следующей фазы.`
        );
        pushToast(state, `[ СПАРРИНГ: ФАЗА ${p.sparring.phase}/3 ЗАВЕРШЕНА ]`, 'gold');
      } else {
        // Completed 3-phase sparring marathon!
        p.sparring.active = false;
        p.telemetry.ainsharSparCompleted = true;
        state.monsters = state.monsters.filter((m) => !m.isNpcSpar);
        const ainshar = state.npcs.find((n) => n.id === 'ainshar');
        if (ainshar) {
          ainshar.visible = true;
          ainshar.flags.sparDone = true;
        }
        p.hp = derived.maxHp;
        unlockSkill(state, 'sustained_combat', events, 5);
        appendLog(
          state,
          'npc',
          'Айнцхар опускает клинок с восхищением: «Два дня спарринга без передышки! Поистине я умею видеть талант!»'
        );
      }
    }
  }

  // Check sector transitions & special triggers
  const tile = getTile(state, p.x, p.y);
  if (tile) {
    state.currentSector = tile.sector;

    // Floor 1 Boss arena commitment check
    if (state.floor === 1 && !p.bossDefeated) {
      if (tile.sector === 'boss_arena' && !p.bossArenaEntered) {
        p.bossArenaEntered = true;
        appendLog(state, 'danger', 'Вы вошли в зал Гигантской крысы. Если покинете его до победы, полная награда будет снижена.');
      } else if (tile.sector !== 'boss_arena' && p.bossArenaEntered && !p.bossArenaLeft) {
        p.bossArenaLeft = true;
        appendLog(state, 'danger', 'Вы покинули зал Гигантской крысы до победы — полная награда за бой потеряна!');
      }
    }

    // Floor 2 Boss sanctum commitment check
    if (state.floor === 2) {
      const fp2 = getOrCreateFloorProgress(p, 2);
      if (!fp2.bossDefeated) {
        if (tile.sector === 'f2_boss_sanctum' && !fp2.bossArenaEntered) {
          fp2.bossArenaEntered = true;
          appendLog(state, 'danger', 'Вы вошли в святилище Шамана и Охранника. Приготовились к тяжёлой битве!');
        } else if (tile.sector !== 'f2_boss_sanctum' && fp2.bossArenaEntered && !fp2.bossArenaLeft) {
          fp2.bossArenaLeft = true;
          appendLog(state, 'danger', 'Вы отступили из святилища Шамана до победы.');
        }
      }

      // Altar of Lakiratas flee punishment: permanently seals altar & leaves player at strictly 1 HP (99% HP curse)!
      if (
        (fp2.altarState === 'fake' || fp2.altarState === 'awakened') &&
        tile.sector !== 'lakiratas_altar'
      ) {
        fp2.altarState = 'sealed';
        for (const m of state.monsters) {
          if (m.role === 'lakiratas_servant' && m.alive) {
            m.alive = false;
            m.telegraph = null;
          }
        }
        const dmgCurse = Math.max(0, p.hp - 1);
        p.hp = 1;
        p.pain = Math.min(100, p.pain + 55);
        appendLog(
          state,
          'danger',
          `[ ПРОКЛЯТИЕ БЕГСТВА! ] Алтарь Лакиратаса НАВСЕГДА ЗАПЕЧАТАН! Багровая кара отнимает 99% жизней (-${dmgCurse} HP, осталось 1 HP)!`
        );
        pushToast(state, '[ АЛТАРЬ ЗАПЕЧАТАН: 1 HP! ]', 'crimson');
        events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmgCurse, sfx: 'altar_pulse' });
      }

      // Floor 2 dark exploration title
      if (
        (tile.sector === 'miasma_drift' || tile.sector === 'buried_crypt') &&
        !p.titles.includes('shadow_delver') &&
        p.telemetry.braziersLit &&
        p.telemetry.braziersLit >= 2
      ) {
        grantTitle(state, 'shadow_delver', events);
      }

      // Floor 2 exit stairs -> Floor 3 transition (or victory if Floor 3 isn't registered)
      if (tile.sector === 'floor3_stairs' && tile.kind === 'stairs_down' && fp2.bossDefeated && !state.floorCleared) {
        if (hasFloor(3)) {
          enterFloor(state, 3, events);
          return;
        }
        state.floorCleared = true;
        appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 2-й этаж Лабиринта пройден! Лестница на 3-й этаж пока запечатана. ]');
        events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      }
    }

    // Floor 3 Boss throne hall commitment check & sealed exit stairs
    if (state.floor === 3) {
      const fp3 = getOrCreateFloorProgress(p, 3);
      if (!fp3.bossDefeated) {
        if (tile.sector === 'f3_throne_hall' && !fp3.bossArenaEntered) {
          fp3.bossArenaEntered = true;
          appendLog(state, 'danger', 'Вы вошли в Тронный зал Повелителя гоблинов. Обратный путь лишит вас чистой награды.');
        } else if (tile.sector !== 'f3_throne_hall' && fp3.bossArenaEntered && !fp3.bossArenaLeft) {
          fp3.bossArenaLeft = true;
          appendLog(state, 'danger', 'Вы отступили из тронного зала Повелителя гоблинов до победы.');
        }
      }
      if (tile.sector === 'floor4_stairs' && tile.kind === 'stairs_down' && fp3.bossDefeated && !state.floorCleared) {
        if (hasFloor(4)) {
          enterFloor(state, 4, events);
          return;
        }
        state.floorCleared = true;
        appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 3-й этаж Лабиринта пройден! Лестница на 4-й этаж пока запечатана. ]');
        events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      }
    }

    // Floor 4 Boss arena commitment, Balthazar discovery/forfeit & Floor 5 exit stairs
    if (state.floor === 4) {
      const fp4 = getOrCreateFloorProgress(p, 4);
      if (tile.sector === 'f4_balthazar_arena' && !fp4.balthazarDiscoveryClaimed) {
        fp4.balthazarDiscoveryClaimed = true;
        p.baseIntelligence += 1;
        p.mp = Math.min(getPlayerDerived(state).maxMp, p.mp + 2);
        appendLog(
          state,
          'system',
          '[ АЛТАРЬ БАЛЬТАЗАРА ОБНАРУЖЕН! ] Присутствие Бога Победы проясняет разум: ИНТ +1, MP +2 (за открытие святилища).'
        );
        pushToast(state, '[ АЛТАРЬ БАЛЬТАЗАРА: ИНТ +1 ]', 'gold');
        events.push({ type: 'SFX', sfx: 'spring_chime' });
      }
      if (
        (fp4.balthazarState === 'wave1' || fp4.balthazarState === 'wave2' || fp4.balthazarState === 'wave3') &&
        tile.sector !== 'f4_balthazar_arena'
      ) {
        fp4.balthazarState = 'forfeited';
        for (const m of state.monsters) {
          if (m.isBalthazarWave && m.alive) {
            m.alive = false;
            m.telegraph = null;
          }
        }
        appendLog(
          state,
          'danger',
          '[ ИСПЫТАНИЕ БАЛЬТАЗАРА ПРЕРВАНО! ] Вы покинули святилище до конца битвы — Бог Победы отвергает отступившего.'
        );
        pushToast(state, '[ ИСПЫТАНИЕ ПРЕРВАНО ]', 'crimson');
      }
      if (!fp4.bossDefeated) {
        if (tile.sector === 'f4_boss_arena' && !fp4.bossArenaEntered) {
          fp4.bossArenaEntered = true;
          appendLog(state, 'danger', 'Вы ступили на Пепельную арену Орка-Воителя. Отступление лишит вас полной награды.');
        } else if (tile.sector !== 'f4_boss_arena' && fp4.bossArenaEntered && !fp4.bossArenaLeft) {
          fp4.bossArenaLeft = true;
          appendLog(state, 'danger', 'Вы покинули арену Орка-Воителя до победы — полная награда потеряна!');
        }
      }
      if (tile.sector === 'floor5_stairs' && tile.kind === 'stairs_down' && fp4.bossDefeated && !state.floorCleared) {
        if (hasFloor(5)) {
          enterFloor(state, 5, events);
          return;
        }
        state.floorCleared = true;
        appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 4-й этаж Лабиринта пройден! Лестница на 5-й этаж пока запечатана. ]');
        events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      }
    }

    // Floor 5 Blood Plateau commitment & Floor 6 exit stairs
    if (state.floor === 5) {
      const fp5 = getOrCreateFloorProgress(p, 5);
      if (!fp5.bossDefeated) {
        if (tile.sector === 'f5_blood_plateau' && !fp5.bossArenaEntered) {
          fp5.bossArenaEntered = true;
          appendLog(state, 'danger', 'Вы ступили на Кровавое Плато Вождя Латрана. Отступление лишит вас полной награды.');
        } else if (tile.sector !== 'f5_blood_plateau' && fp5.bossArenaEntered && !fp5.bossArenaLeft) {
          fp5.bossArenaLeft = true;
          appendLog(state, 'danger', 'Вы покинули Кровавое Плато до победы — полная награда потеряна!');
        }
      }
      if (tile.sector === 'floor6_stairs' && tile.kind === 'stairs_down' && fp5.bossDefeated && !state.floorCleared) {
        if (hasFloor(6)) {
          enterFloor(state, 6, events);
          return;
        }
        state.floorCleared = true;
        appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 5-й этаж Лабиринта пройден! Лестница на 6-й этаж пока запечатана. ]');
        events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      }
    }

    // Pressure plate trigger! (Floor 2 rune puzzle is strictly floor===2 && trapZone 21..23)
    if (tile.kind === 'pressure_plate' && tile.trapZone && !tile.trapDisarmed) {
      if (state.floor === 2 && tile.trapZone >= 21 && tile.trapZone <= 23) {
        const fp2 = getOrCreateFloorProgress(p, 2);
        if (!fp2.secretPuzzleSolved) {
          if (!fp2.secretPlatesPressed) fp2.secretPlatesPressed = [];
          const key = `${p.x},${p.y}`;
          const lastKey = fp2.secretPlatesPressed[fp2.secretPlatesPressed.length - 1];
          const expectedZone = 21 + fp2.secretPlatesPressed.length;
          if (key === lastKey) {
            // Standing/stepping on the already-lit last plate does not reset.
          } else if (tile.trapZone === expectedZone) {
            fp2.secretPlatesPressed.push(key);
            appendLog(
              state,
              'system',
              `[ Рунная плита вспыхивает бледным светом (${fp2.secretPlatesPressed.length}/3)… ]`
            );
            events.push({ type: 'SFX', sfx: 'arcane_cast' });
            if (fp2.secretPlatesPressed.length >= 3) {
              fp2.secretPuzzleSolved = true;
              pushToast(state, '[ ПЕЧАТЬ ЧЕРТОГА СНЯТА! ]', 'cyan');
              appendLog(state, 'system', '[ Все 3 руны отозвались по пути солнца! Тайный сундук на западе открыт. ]');
            }
          } else if (fp2.secretPlatesPressed.length > 0 || tile.trapZone !== 21) {
            fp2.secretPlatesPressed = [];
            appendLog(
              state,
              'danger',
              '[ Плита глухо скрежещет — порядок нарушен! Руны гаснут (север → центр → юг). ]'
            );
            events.push({ type: 'SFX', sfx: 'trap_click' });
          }
        }
      } else {
        fireArrowWave(state, tile.trapZone, events);
      }
    }

    // Diverse floor traps: spikes, poison vents, flame jets, bear-trap snares!
    const secretCorridorDisabled = state.trapCorridor.disabled && tile.sector === 'secret_corridor';
    if (!secretCorridorDisabled && !tile.trapDisarmed && !hasStatus(p.statuses, 'endurance_invuln')) {
      const hasSense = isSkillUnlocked(p, 'enhanced_sensation') || isSkillUnlocked(p, 'threshold_of_death');
      if (tile.kind === 'spike_trap') {
        tile.trapTriggered = true;
        let dmg = rngInt(state.rngState, state.difficulty === 'true' ? 12 : 8, state.difficulty === 'true' ? 16 : 11);
        if (hasStatus(p.statuses, 'active_block')) dmg = Math.max(2, Math.round(dmg * 0.45));
        dmg = Math.max(1, dmg - Math.round(derived.defense * 0.4));
        p.hp = Math.max(0, p.hp - dmg);
        const legZone = rngChance(state.rngState, 0.5) ? 'leftLeg' : 'rightLeg';
        damageBodyZone(p, legZone, 18, 3, 18);
        addOrRefreshStatus(p.statuses, 'bleeding', 3, 1);
        appendLog(state, 'danger', `Из пола с лязгом вырываются копья! (${BODY_ZONE_LABELS[legZone]}: -${dmg} HP, кровотечение!)`);
        events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmg, sfx: 'arrow_hit' });
        if (p.hp <= 0) {
          killPlayer(state, 'Пронзён напольными копьями', events);
          return;
        }
      } else if (tile.kind === 'poison_vent') {
        const resist = isSkillUnlocked(p, 'disease_resistance') ? 0.35 : 0;
        const dmg = Math.max(1, Math.round((state.difficulty === 'true' ? rngInt(state.rngState, 6, 8) : 5) * (1 - resist)));
        p.hp = Math.max(0, p.hp - dmg);
        addOrRefreshStatus(p.statuses, 'poison', 7, 1);
        if (rngChance(state.rngState, 0.45 * (1 - resist))) {
          addOrRefreshStatus(p.statuses, 'rat_fever', 30, 1);
        }
        appendLog(state, 'danger', `Шипящая струя яда бьёт из решётки! (-${dmg} HP, [Яд] на 7 ход.)`);
        events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmg, sfx: 'splash' });
        if (p.hp <= 0) {
          killPlayer(state, 'Отравлен ядовитым клапаном', events);
          return;
        }
      } else if (tile.kind === 'flame_jet') {
        const dmg = Math.max(
          1,
          Math.round(
            Math.max(2, rngInt(state.rngState, state.difficulty === 'true' ? 11 : 7, state.difficulty === 'true' ? 14 : 10) - (hasSense ? 2 : 0)) *
              (p.equipment.wristGuard?.itemId === 'ashen_wrist_guard' ? 0.5 : 1)
          )
        );
        p.hp = Math.max(0, p.hp - dmg);
        tile.fireTurns = Math.max(tile.fireTurns, 5);
        addOrRefreshStatus(p.statuses, 'burn', 5, 1);
        appendLog(state, 'danger', `Огненное сопло извергает столб пламени! (-${dmg} HP, [Ожог] на 5 ход.)`);
        events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmg, sfx: 'fire' });
        if (p.hp <= 0) {
          killPlayer(state, 'Сгорел в пламени ловушки', events);
          return;
        }
      } else if (tile.kind === 'snare_trap' && !tile.trapTriggered) {
        tile.trapTriggered = true;
        const dmg = Math.max(2, rngInt(state.rngState, state.difficulty === 'true' ? 9 : 6, state.difficulty === 'true' ? 12 : 9) - Math.round(derived.defense * 0.3));
        p.hp = Math.max(0, p.hp - dmg);
        const legZone = rngChance(state.rngState, 0.5) ? 'leftLeg' : 'rightLeg';
        damageBodyZone(p, legZone, 24, 4, 22);
        addOrRefreshStatus(p.statuses, 'bleeding', 4, 1);
        addOrRefreshStatus(p.statuses, 'snared', 2, 1);
        appendLog(state, 'danger', `ЩЁЛК! Железный капкан смыкается на ноге! (-${dmg} HP, [Капкан] — вы обездвижены!)`);
        events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: dmg, sfx: 'trap_click' });
        if (p.hp <= 0) {
          killPlayer(state, 'Истёк кровью в железном капкане', events);
          return;
        }
      }
    }

    // Long Corridor 3-Rat Ambush!
    const amb = getFloorDef(state.floor)?.landmarks.ambushTriggerRect;
    if (
      amb &&
      !p.ambushTriggered &&
      p.x >= amb.x1 &&
      p.x <= amb.x2 &&
      p.y >= amb.y1 &&
      p.y <= amb.y2
    ) {
      p.ambushTriggered = true;
      const count = diff.ambushRatCount;
      const spawnSpots = [
        { x: p.x, y: p.y - 3 },
        { x: p.x - 1, y: p.y + 3 },
        { x: p.x + 1, y: p.y + 3 },
      ];
      for (let i = 0; i < count; i++) {
        const sp = spawnSpots[i]!;
        if (isWalkable(state, sp.x, sp.y) && !getMonsterAt(state, sp.x, sp.y)) {
          state.monsters.push({
            id: `ambush_rat_${i}_${state.nextUid++}`,
            defId: 'big_rat',
            name: 'Большая крыса',
            x: sp.x,
            y: sp.y,
            homeX: sp.x,
            homeY: sp.y,
            patrolPoints: [],
            patrolIndex: 0,
            hp: Math.round(MONSTERS.big_rat!.maxHp * diff.ratHpMult),
            maxHp: Math.round(MONSTERS.big_rat!.maxHp * diff.ratHpMult),
            energy: 0,
            facingX: 0,
            facingY: i === 0 ? 1 : -1,
            alive: true,
            alerted: true,
            inCombat: true,
            patternRead: 0,
            turnsFought: 0,
            hitByFireOrBomb: false,
            cleanHitsTaken: 0,
            sloppyHitsTaken: 0,
            phase: 1,
            statuses: [],
            telegraph: null,
            lastKnownPlayerX: p.x,
            lastKnownPlayerY: p.y,
            spriteKey: 'big_rat',
            sector: 'long_corridor',
            isBoss: false,
            isDummy: false,
            isNpcSpar: false,
          });
        }
      }
      appendLog(
        state,
        'danger',
        `[ ЗАСАДА! ] В узком коридоре раздаётся писк: ${count === 3 ? 'одна крыса впереди, две отрезают путь сзади!' : 'крысы окружают вас!'}`
      );
      pushToast(state, '[ ЗАСАДА В КОРИДОРЕ! ]', 'crimson');
      performMentalCheck(state, 55, 'Засада крыс', events);
      events.push({ type: 'SFX', sfx: 'rat_squeak' });
    }

    // First entry into Dungeon => Pioneer title!
    if (tile.sector === 'outer_corridors' && !p.titles.includes('pioneer')) {
      grantTitle(state, 'pioneer', events);
    }

    // Dwarf flee-trial progression: venturing past the shop entrance counts as returning alive
    if (tile.sector === 'outer_corridors' && p.x >= 24) {
      const dwarf = state.npcs.find((n) => n.id === 'lost_king_dwarf');
      if (dwarf?.flags.trialAsked) {
        p.dwarfInitialReturned = true;
      }
    }

    // Life Spring First Discovery Bonus!
    if (tile.sector === 'life_spring' && !p.lifeSpringDiscovered) {
      p.lifeSpringDiscovered = true;
      p.lifeSpringMarked = true;
      p.baseIntelligence += 1;
      const d = computeDerivedStats(p);
      p.mp = Math.min(d.maxMp + 2, p.mp + 2);
      appendLog(
        state,
        'system',
        '[ Впервые обнаружен Источник жизни! Бонус первооткрывателя: ИНТ +1, макс. MP +2. ]'
      );
      pushToast(state, '[ ИСТОЧНИК ЖИЗНИ НАЙДЕН ]', 'cyan');
      events.push({ type: 'SFX', sfx: 'spring_chime' });

      // Summon Ainshar in True Mode!
      if (diff.ainsharPresent) {
        const ainshar = state.npcs.find((n) => n.id === 'ainshar');
        if (ainshar) {
          ainshar.visible = true;
          p.ainsharArrived = true;
          appendLog(
            state,
            'npc',
            'У кромки воды стоит пожилой рыцарь в золотых доспехах… Он пристально смотрит на вас.'
          );
          syncCommunityUnlocks(state);
        }
      }
    }

    // Floor 1 -> Floor 2 seamless transition on stairs_down after boss victory!
    if (state.floor === 1 && tile.sector === 'floor2_stairs' && p.bossDefeated) {
      if (tile.kind === 'stairs_down' && hasFloor(2)) {
        enterFloor(state, 2, events);
        return;
      }
      if (!p.floor2Reached) {
        p.floor2Reached = true;
        appendLog(state, 'system', 'Путь на 2-й этаж открыт — ступите на лестницу вниз!');
      }
    }
  }

  recomputeFov(state, p.x, p.y, getPlayerDerived(state).fovRadius);
}

function giveItemOrDrop(
  state: GameState,
  itemId: string,
  count: number,
  quality?: number
): { added: number; leftover: number } {
  const res = addItemToInventory(state, itemId, count, quality);
  if (res.leftover > 0) {
    state.lootDrops.push({
      id: `drop_${state.nextUid++}`,
      x: state.player.x,
      y: state.player.y,
      items: [{ uid: `it_${state.nextUid++}`, itemId, count: res.leftover, quality }],
      gold: 0,
    });
    appendLog(state, 'info', `Рюкзак полон — ${ITEMS[itemId]?.name ?? itemId} ×${res.leftover} упало на землю.`);
  }
  return res;
}

function handlePlayerAttackMonster(state: GameState, mon: MonsterEntity, events: GameEvent[]): void {
  const p = state.player;
  const derived = getPlayerDerived(state);
  p.facingX = Math.sign(mon.x - p.x);
  p.facingY = Math.sign(mon.y - p.y);

  const disarmed = hasStatus(p.statuses, 'disarmed');
  const active = disarmed ? null : getActiveWeapon(p);
  const wKind = active ? ITEMS[active.itemId]?.weaponKind ?? 'unarmed' : 'unarmed';
  const sourceKey = mon.isDummy
    ? 'dummy'
    : mon.isBoss || mon.role === 'lakiratas_servant' || mon.defId === 'goblin_guard'
      ? `boss:${mon.defId}`
      : `enemy:${mon.defId}`;
  if (wKind === 'sword' || wKind === 'dagger' || wKind === 'spear') advanceSkillProgress(state, 'swordsmanship', 1, events, sourceKey);
  else if (wKind === 'shield' || p.equipment.offHand?.itemId === 'heavy_tower_shield') advanceSkillProgress(state, 'shieldmanship', 1, events, sourceKey);
  else if (wKind === 'unarmed' && !mon.isDummy) advanceSkillProgress(state, 'unarmed_grit', 1, events, sourceKey);

  // Dark sectors train dark adaptation
  const darkSectors = getFloorDef(state.floor)?.darkSectors ?? [];
  if (!mon.isDummy && darkSectors.includes(state.currentSector)) {
    advanceSkillProgress(state, 'dark_adaptation', 1, events, `sector:${state.currentSector}`);
  }

  // Adaptive level weights
  if (wKind === 'staff') p.telemetry.intActions += 2;
  else if (wKind === 'dagger' || derived.agility > derived.strength) p.telemetry.agiActions += 1;
  else p.telemetry.strActions += 2;

  events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: mon.x, targetY: mon.y });

  const hitRoll = rngInt(state.rngState, 1, 100);
  if (hitRoll > derived.accuracy && !hasStatus(mon.statuses, 'paralysis') && !hasStatus(mon.statuses, 'off_balance')) {
    appendLog(state, 'combat', `Вы промахиваетесь по ${mon.name}!`);
    events.push({ type: 'MISS', x: mon.x, y: mon.y, text: 'ПРОМАХ', sfx: 'whoosh' });
    return;
  }

  const isCrit =
    hasStatus(mon.statuses, 'off_balance') ||
    hasStatus(mon.statuses, 'paralysis') ||
    (mon.patternRead >= 70 && rngChance(state.rngState, 0.35));

  const isTowerShield =
    p.equipment.offHand?.itemId === 'heavy_tower_shield' ||
    p.equipment.offHand?.itemId === 'mine_shield';
  const isClean = isCrit || isTowerShield;
  let dmg = derived.attackPower + (isCrit ? Math.max(2, Math.round(derived.attackPower * 0.4)) : 0);

  // Counter skill bonus combo!
  const wasOffBalance = hasStatus(mon.statuses, 'off_balance');
  if (wasOffBalance && !mon.isDummy) {
    p.telemetry.counterCombos += 1;
    advanceSkillProgress(state, 'counter', 1, events);
  }

  // Orc Iron Guard / Phalanx shield_brace interactions & Mighty Strike progression
  const wepDef = active ? ITEMS[active.itemId] : null;
  const monHadOrcGuard = hasStatus(mon.statuses, 'orc_guard') || hasStatus(mon.statuses, 'shield_brace');
  if ((isOrcRole(mon.role) || isFloor5OrcRole(mon.role)) && !mon.isDummy && (monHadOrcGuard || mon.isBoss)) {
    advanceSkillProgress(state, 'mighty_strike', 1, events, `orc:${mon.defId}`);
  }
  const unarmedBreaks = wKind === 'unarmed' && isSkillUnlocked(p, 'unarmed_grit');
  const breaksOrcGuard = Boolean(wepDef?.guardBreaker || unarmedBreaks);
  if (monHadOrcGuard && breaksOrcGuard) {
    breakOrcGuard(state, mon, events, unarmedBreaks ? 'Упрямство безоружного' : (wepDef?.name ?? 'Тяжёлый удар'), 3);
  }
  if (wKind === 'unarmed' && isSkillUnlocked(p, 'unarmed_grit') && mon.role === 'orc_brawler') {
    dmg = Math.round(dmg * 1.35);
  }

  // Heavy Tower / Mine Shield slam pins non-boss targets!
  if (isTowerShield && !mon.isBoss && !mon.isDummy && !mon.isNpcSpar) {
    if (mon.telegraph?.kind === 'ankle_lunge' || wasOffBalance) {
      addOrRefreshStatus(mon.statuses, 'off_balance', 1, 1);
      dmg += 2;
    }
  }

  applyDamageToMonster(state, mon, dmg, {
    events,
    isClean,
    isCrit,
    breaksGuard: breaksOrcGuard,
  });

  // Orc Iron Guard parry-riposte against plain non-breaking bump attacks
  if (mon.alive && monHadOrcGuard && !breaksOrcGuard && !hasStatus(mon.statuses, 'paralysis') && !hasStatus(p.statuses, 'endurance_invuln')) {
    const blockThr = isSkillUnlocked(p, 'block') ? 1 + Math.floor((p.skills.block?.mastery ?? 0) / 35) : 0;
    const rawRiposte = Math.round((mon.defId === 'orc_warrior_boss' ? 12 : mon.defId === 'orc_elite' ? 10 : 8) * DIFFICULTIES[state.difficulty].ratDmgMult);
    let ripDmg = Math.max(0, rawRiposte - Math.round(derived.defense * 0.4));
    if (blockThr > 0 && ripDmg <= blockThr) ripDmg = 0;
    if (ripDmg > 0) {
      p.hp = Math.max(0, p.hp - ripDmg);
      appendLog(state, 'danger', `${mon.name} парирует ваш удар в Железной стойке и отвечает рипостом (-${ripDmg} HP)!`);
      events.push({ type: 'DAMAGE', entityId: 'player', x: p.x, y: p.y, amount: ripDmg, sfx: 'shield_clang' });
      if (p.hp <= 0) {
        killPlayer(state, `Повержен рипостом (${mon.name})`, events);
        return;
      }
    } else {
      appendLog(state, 'info', `${mon.name} парирует, но ваша защита гасит рипост!`);
    }
  }

  // Cashing in a counter-hit on a Boss or True Awakened Servant ends its brief off_balance window
  if (
    mon.alive &&
    (mon.isBoss || mon.defId === 'lakiratas_servant_awakened') &&
    wasOffBalance &&
    !hasStatus(mon.statuses, 'paralysis')
  ) {
    removeStatus(mon.statuses, 'off_balance');
  }

  if (active?.itemId === 'lakiratas_relic_sword' && !mon.isDummy) {
    if (mon.alive) {
      addOrRefreshStatus(mon.statuses, 'bleeding', 3, 1);
    }
    const heal = 3;
    if (p.hp < derived.maxHp) {
      p.hp = Math.min(derived.maxHp, p.hp + heal);
      events.push({ type: 'HEAL', x: p.x, y: p.y, amount: heal, text: `+${heal}` });
    }
    appendLog(state, 'skill', `[ Багровый клинок ] Кровь ${mon.name} питает клинок (+${heal} HP, [Кровотечение]).`);
  }

  if (mon.alive && !mon.isDummy) {
    if ((p.weaponPoisonTurns ?? 0) > 0) {
      addOrRefreshStatus(mon.statuses, 'poison', 3, 1);
      appendLog(state, 'combat', `Яд на оружии отравляет ${mon.name}!`);
    }
    if (wKind === 'unarmed' && isSkillUnlocked(p, 'unarmed_grit') && rngChance(state.rngState, 0.25)) {
      addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
      appendLog(state, 'skill', `[ Упрямство безоружного ] Жёсткий удар сбивает ${mon.name} с равновесия!`);
    }
  }
}

function handleDialogueAction(state: GameState, npc: NpcEntity, action: string, events: GameEvent[]): void {
  const p = state.player;
  const diff = DIFFICULTIES[state.difficulty];

  switch (action) {
    case 'gatekeeper_calm':
      npc.disposition += 15;
      p.telemetry.intActions += 2;
      break;
    case 'gatekeeper_rude':
      npc.disposition -= 20;
      npc.flags.rudePending = true;
      performMentalCheck(state, 50, 'Давление привратника', events);
      break;
    case 'gatekeeper_beat_player': {
      if (!npc.flags.beatPlayer) {
        npc.flags.rudePending = false;
        npc.flags.introduced = true;
        npc.flags.beatPlayer = true;
        npc.disposition -= 50;
        const dmgDealt = Math.max(0, p.hp - 30);
        p.hp = Math.min(p.hp, 30);
        p.pain = Math.max(p.pain, 80);
        p.anatomy.torso.integrity = Math.min(p.anatomy.torso.integrity, 55);
        p.anatomy.head.integrity = Math.min(p.anatomy.head.integrity, 65);
        appendLog(
          state,
          'danger',
          'Сломанный человек молниеносно избивает вас до полусмерти! (HP: 30, Боль: 80%. Снаряжение не выдано.)'
        );
        pushToast(state, '[ ВАС ИЗБИЛИ ДО ПОЛУСМЕРТИ ]', 'crimson');
        events.push({
          type: 'DAMAGE',
          entityId: 'player',
          x: p.x,
          y: p.y,
          amount: dmgDealt || 70,
          crit: true,
          sfx: 'hit_player',
        });
      }
      break;
    }
    case 'gatekeeper_neutral':
      npc.disposition += 5;
      break;
    case 'gatekeeper_give_gear_calm':
    case 'gatekeeper_give_gear_plain':
    case 'gatekeeper_give_gear_rude': {
      if (!npc.flags.gaveGear) {
        npc.flags.rudePending = false;
        npc.flags.gaveGear = true;
        npc.flags.introduced = true;
        if (p.equipment.armor) giveItemOrDrop(state, p.equipment.armor.itemId, p.equipment.armor.count, p.equipment.armor.quality);
        if (p.equipment.mainHand) giveItemOrDrop(state, p.equipment.mainHand.itemId, p.equipment.mainHand.count, p.equipment.mainHand.quality);
        p.equipment.armor = { uid: `it_${state.nextUid++}`, itemId: 'worn_cloth_armor', count: 1 };
        p.equipment.mainHand = { uid: `it_${state.nextUid++}`, itemId: 'rusty_sword', count: 1 };
        appendLog(state, 'system', '[ Получено: Поношенная тканевая броня (+1 ЗАЩ), Ржавый меч (+1 АТК) ]');
        if (action === 'gatekeeper_give_gear_calm' && diff.livingNpcs && !p.brokenManGiftedWrist) {
          p.brokenManGiftedWrist = true;
          if (p.equipment.wristGuard) giveItemOrDrop(state, p.equipment.wristGuard.itemId, p.equipment.wristGuard.count, p.equipment.wristGuard.quality);
          p.equipment.wristGuard = { uid: `it_${state.nextUid++}`, itemId: 'worn_wrist_guard', count: 1 };
          npc.flags.gaveWrist = true;
          appendLog(
            state,
            'npc',
            'Сломанный человек бросает вам потёртый наруч: «…Возьми и это. За хладнокровие».'
          );
          pushToast(state, '[ Поношенный наруч +1 ЗАЩ ]', 'gold');
        }
        events.push({ type: 'SFX', sfx: 'equip' });
      }
      break;
    }
    case 'dwarf_claim_already_killed': {
      npc.flags.introduced = true;
      npc.flags.trialAsked = true;
      p.dwarfInitialReturned = true;
      const bestHide = findHighestQualityHide(p);
      const nextNode = bestHide >= 75 || p.hasHighQualityHide ? 'return_killed_hq' : 'return_killed_lq';
      state.activeDialogue = { npcId: 'lost_king_dwarf', nodeId: nextNode };
      break;
    }
    case 'dwarf_accept_trial':
      npc.flags.introduced = true;
      npc.flags.trialAsked = true;
      appendLog(state, 'info', 'Выйдите в коридоры к северу от лавки и вернитесь к гному живым.');
      break;
    case 'dwarf_gift_and_shop':
      npc.flags.rewarded = true;
      p.shopUnlocked = true;
      p.shopMarkup = 0.9;
      p.dwarfGiftedShield = true;
      p.lifeSpringMarked = true;
      if (p.equipment.offHand) {
        addItemToInventory(state, p.equipment.offHand.itemId, p.equipment.offHand.count, p.equipment.offHand.quality);
      }
      p.equipment.offHand = { uid: `it_${state.nextUid++}`, itemId: 'heavy_tower_shield', count: 1 };
      state.shopStock = buildDwarfShopStock(state);
      appendLog(state, 'system', '[ Подарок гнома: Тяжёлый башенный щит (+1 АТК, +5 ЗАЩ)! Источник жизни отмечен на миникарте. ]');
      pushToast(state, '[ БАШЕННЫЙ ЩИТ ПОЛУЧЕН ]', 'gold');
      events.push({ type: 'SFX', sfx: 'skill' });
      state.activeDialogue = null;
      state.activeShopNpcId = 'lost_king_dwarf';
      events.push({ type: 'OPEN_SHOP' });
      break;
    case 'dwarf_unlock_normal_shop':
      npc.flags.rewarded = true;
      p.shopUnlocked = true;
      p.shopMarkup = 1.0;
      p.lifeSpringMarked = true;
      state.shopStock = buildDwarfShopStock(state);
      appendLog(state, 'system', '[ Лавка открыта. Источник жизни отмечен на миникарте. ]');
      state.activeDialogue = null;
      state.activeShopNpcId = 'lost_king_dwarf';
      events.push({ type: 'OPEN_SHOP' });
      break;
    case 'dwarf_unlock_fled_shop':
      npc.flags.rewarded = true;
      p.shopUnlocked = true;
      p.shopMarkup = 1.25;
      p.lifeSpringMarked = true;
      state.shopStock = buildDwarfShopStock(state);
      appendLog(state, 'system', '[ Лавка открыта (наценка +25% за бегство). Источник жизни отмечен на миникарте. ]');
      state.activeDialogue = null;
      state.activeShopNpcId = 'lost_king_dwarf';
      events.push({ type: 'OPEN_SHOP' });
      break;
    case 'open_shop':
      state.activeDialogue = null;
      state.activeShopNpcId = 'lost_king_dwarf';
      if (state.shopStock.length === 0) {
        state.shopStock = buildDwarfShopStock(state);
      }
      events.push({ type: 'OPEN_SHOP' });
      break;
    case 'dwarf_sell_all_meat_500': {
      let soldAny = false;
      for (let i = 0; i < INVENTORY_SIZE; i++) {
        const it = p.inventory[i];
        if (it && (it.itemId === 'big_rat_meat' || it.itemId === 'giant_rat_meat')) {
          p.inventory[i] = null;
          soldAny = true;
        }
      }
      if (soldAny) {
        const tier = p.bossScorchTier ?? 'clean';
        const payout = tier === 'charred' ? 50 : tier === 'singed' ? 200 : 500;
        p.gold += payout;
        if (tier === 'charred') {
          appendLog(state, 'npc', 'Потерянный король морщится над чёрной тушей: «Да это же угли, а не мясо! На растопку дам 50G — и хватит.»');
        } else if (tier === 'singed') {
          appendLog(state, 'npc', 'Потерянный король принюхивается: «Края обгорели — за такое плачу только 200G.»');
        }
        appendLog(state, 'system', `[ Вы продали всё крысиное мясо за ${payout}G! ]`);
        events.push({ type: 'SFX', sfx: 'gold' });
      } else {
        appendLog(state, 'info', 'В рюкзаке больше нет крысиного мяса.');
      }
      break;
    }
    case 'dwarf_buy_para_30':
      if (p.gold >= 900) {
        p.gold -= 900;
        addItemToInventory(state, 'arrow_paralysis', 30);
        appendLog(state, 'system', '[ Куплено: 30 Парализующих стрел (900G). ]');
        events.push({ type: 'SFX', sfx: 'gold' });
      } else {
        appendLog(state, 'danger', 'Недостаточно золота (нужно 900G).');
      }
      break;
    case 'dwarf_buy_gloves':
      if (p.gold >= 300) {
        p.gold -= 300;
        addItemToInventory(state, 'brawler_gloves', 1);
        appendLog(state, 'system', '[ Куплено: Перчатки бойца (+1 АТК). ]');
        if (isSkillUnlocked(p, 'iyrak_weapons_technique')) {
          appendLog(state, 'npc', 'Гном ухмыляется: «А, старик всё-таки передал тебе технику Айрак? Тогда эти перчатки тебе пригодятся!»');
        }
        events.push({ type: 'SFX', sfx: 'gold' });
      } else {
        appendLog(state, 'danger', 'Недостаточно золота (нужно 300G).');
      }
      break;
    case 'finish_floor1':
      state.activeDialogue = null;
      if (hasFloor(state.floor + 1)) {
        enterFloor(state, state.floor + 1, events);
      } else {
        state.floorCleared = true;
        appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 1-й этаж Лабиринта пройден! ]');
        events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      }
      break;

    case 'open_blacksmith_craft':
      state.activeDialogue = null;
      state.activeCraftOpen = true;
      events.push({ type: 'SFX', sfx: 'anvil_clang' });
      break;

    case 'lakiratas_trial_normal': {
      const altarPos = getFloorDef(state.floor)?.landmarks.altarPos ?? { x: npc.x, y: npc.y };
      state.activeDialogue = null;
      spawnLakiratasServant(state, altarPos.x, altarPos.y, 'normal', events);
      break;
    }

    case 'lakiratas_trial_awakened': {
      const altarPos = getFloorDef(state.floor)?.landmarks.altarPos ?? { x: npc.x, y: npc.y };
      state.activeDialogue = null;
      spawnLakiratasServant(state, altarPos.x, altarPos.y, 'awakened', events);
      break;
    }

    case 'balthazar_trial_standard':
    case 'balthazar_trial_oath': {
      const fp4 = getOrCreateFloorProgress(p, 4);
      state.activeDialogue = null;
      if (fp4.balthazarState === 'cleared' || fp4.balthazarState === 'forfeited') break;
      const isOath = action === 'balthazar_trial_oath' && state.difficulty === 'true';
      fp4.balthazarNoPotions = isOath;
      fp4.balthazarOathPotionsUsed = false;
      fp4.balthazarState = 'wave1';
      if (isOath) {
        appendLog(state, 'system', '[ КЛЯТВА БЕЗ ЗЕЛИЙ ПРИНЯТА! ] Не пейте зелья здоровья, ярости и очищения до конца 3-й волны.');
      }
      spawnBalthazarWave(state, 1, events);
      break;
    }

    // AINSHAR!
    case 'ainshar_reject': {
      npc.visible = false;
      npc.flags.rejected = true;
      npc.flags.trialDone = true;
      npc.flags.passed = false;
      appendLog(
        state,
        'npc',
        'Айнцхар холодно качает головой и растворяется среди камней. Вы упустили шанс получить его технику.'
      );
      pushToast(state, '[ АЙНЦХАР УШЁЛ ]', 'crimson');
      break;
    }
    case 'ainshar_mental_challenge': {
      const ok = performMentalCheck(state, 65, 'Вызов Айнцхару', events);
      if (ok) {
        p.ainsharTrialActive = true;
        appendLog(
          state,
          'npc',
          'Айнцхар усмехается: «Что ж, дерзкий взгляд! Тогда докажи, что достоин выстоять!» Входящий урон: 35 211 (НЕЛЕТАЛЬНОЕ ИСПЫТАНИЕ)! Нажмите [B] Блок, [F] Наблюдение или [Отклонение]!'
        );
        pushToast(state, '[ ИСПЫТАНИЕ АЙНЦХАРА: 35 211 УРОНА! ]', 'gold');
        events.push({ type: 'BOSS_PHASE', x: npc.x, y: npc.y, text: '35 211!', sfx: 'boss_roar' });
      } else {
        npc.visible = false;
        npc.flags.rejected = true;
        npc.flags.trialDone = true;
        npc.flags.passed = false;
        appendLog(
          state,
          'npc',
          'Ваш голос дрогнул под взглядом паладина. «Пустые слова…» Айнцхар отворачивается и уходит навсегда.'
        );
        pushToast(state, '[ ИСПЫТАНИЕ ПРОВАЛЕНО ]', 'crimson');
      }
      break;
    }
    case 'ainshar_begin_trial': {
      p.ainsharTrialActive = true;
      appendLog(
        state,
        'danger',
        '[ РЕШАЮЩИЙ ХОД ] Айнцхар заносит кулак! Входящий урон: 35 211 (НЕЛЕТАЛЬНОЕ ИСПЫТАНИЕ)! Нажмите [B] Блок, [F] Наблюдение или [Отклонение] — НЕ убегайте!'
      );
      pushToast(state, '[ ИСПЫТАНИЕ АЙНЦХАРА: 35 211 УРОНА! ]', 'gold');
      events.push({ type: 'BOSS_PHASE', x: npc.x, y: npc.y, text: '35 211!', sfx: 'boss_roar' });
      break;
    }
    case 'ainshar_grant_iyrak': {
      if (!npc.flags.gaveTechnique) {
        npc.flags.gaveTechnique = true;
        unlockSkill(state, 'iyrak_weapons_technique', events, 1);
        addItemToInventory(state, 'faded_ring', 1);
        if (!p.equipment.ring1) {
          const idx = p.inventory.findIndex((it) => it?.itemId === 'faded_ring');
          if (idx >= 0) {
            p.equipment.ring1 = consumeItemFromInventory(p, idx, 1);
          }
        }
        appendLog(state, 'system', '[ Получено: Потускневшее кольцо (+1 АТК)! Суммируется с Техникой оружия Айрак. ]');
      }
      break;
    }
    case 'ainshar_start_spar': {
      p.sparring.active = true;
      p.sparring.phase = 1;
      p.sparring.totalTurnsPerPhase = 6;
      p.sparring.turnsRemaining = 6;
      p.sparring.betweenPhases = false;
      npc.visible = false;
      const sx = Math.min(48, Math.max(36, p.x + 1));
      const sy = Math.min(17, Math.max(7, p.y));
      state.monsters.push({
        id: 'ainshar_spar_entity',
        defId: 'ainshar_spar',
        name: 'Айнцхар (спарринг)',
        x: sx,
        y: sy,
        homeX: sx,
        homeY: sy,
        patrolPoints: [],
        patrolIndex: 0,
        hp: 9999,
        maxHp: 9999,
        energy: 0,
        facingX: -1,
        facingY: 0,
        alive: true,
        alerted: true,
        inCombat: true,
        patternRead: 100,
        turnsFought: 0,
        hitByFireOrBomb: false,
        cleanHitsTaken: 0,
        sloppyHitsTaken: 0,
        phase: 1,
        statuses: [],
        telegraph: null,
        lastKnownPlayerX: p.x,
        lastKnownPlayerY: p.y,
        spriteKey: 'ainshar',
        sector: 'life_spring',
        isBoss: false,
        isDummy: false,
        isNpcSpar: true,
      });
      appendLog(state, 'npc', '[ Спарринг начался: Фаза 1/3 ] Продержитесь 6 ходов под натиском Айнцхара!');
      break;
    }
    case 'ainshar_tell_levinenof':
      npc.flags.toldLevinenof = true;
      p.levinenofToldToAinshar = true;
      addItemToInventory(state, 'tarnished_ring', 1);
      if (!p.equipment.ring2) {
        const idx = p.inventory.findIndex((it) => it?.itemId === 'tarnished_ring');
        if (idx >= 0) p.equipment.ring2 = consumeItemFromInventory(p, idx, 1);
      }
      appendLog(state, 'system', '[ Дар Айнцхара: Тусклое кольцо (+20 макс. HP)! ]');
      pushToast(state, '[ ТУСКЛОЕ КОЛЬЦО +20 HP ]', 'gold');
      break;
    case 'ainshar_depart':
    case 'ainshar_depart_happy':
      npc.flags.departed = true;
      npc.visible = false;
      appendLog(
        state,
        'npc',
        action === 'ainshar_depart_happy'
          ? 'Айнцхар со счастливой улыбкой удаляется на юг — готовиться к спуску на 78-й этаж.'
          : 'Айнцхар исчезает во мраке коридоров и больше не вернётся.'
      );
      break;
    case 'herald_boon_str':
    case 'herald_boon_int': {
      const fp5 = getOrCreateFloorProgress(p, 5);
      if (fp5.heraldRewardClaimed) break;
      fp5.heraldRewardClaimed = true;
      const isChosen =
        p.titles.includes('balthazar_chosen') ||
        hasEquippedItem(p, 'fighting_spirit_belt') ||
        countItemInInventory(p, 'fighting_spirit_belt') > 0;
      if (action === 'herald_boon_str') {
        p.baseStrength += isChosen ? 2 : 1;
        if (isChosen) {
          p.bonusMaxHp = (p.bonusMaxHp ?? 0) + 10;
          p.hp = Math.min(getPlayerDerived(state).maxHp, p.hp + 10);
        }
      } else {
        p.baseIntelligence += isChosen ? 2 : 1;
        if (isChosen) {
          p.bonusMaxMp = (p.bonusMaxMp ?? 0) + 2; // +2 INT also adds +2 MP => +4 max MP total
          p.mp = Math.min(getPlayerDerived(state).maxMp, p.mp + 4);
        }
      }
      if (isChosen) {
        if (!isSkillUnlocked(p, 'warlord_instinct')) {
          unlockSkill(state, 'warlord_instinct', events, 12);
        } else {
          addMastery(state, 'warlord_instinct', 15, events);
        }
        appendLog(
          state,
          'system',
          action === 'herald_boon_str'
            ? '[ ДАР ВЕСТНИКА БАЛЬТАЗАРА ] СИЛ +2, макс. HP +10 и «Боевой инстинкт»!'
            : '[ ДАР ВЕСТНИКА БАЛЬТАЗАРА ] ИНТ +2, макс. MP +4 и «Боевой инстинкт»!'
        );
        pushToast(state, '[ БЛАГОСЛОВЕНИЕ ИЗБРАННИКА! ]', 'gold');
      } else {
        advanceSkillProgress(state, 'warlord_instinct', 1, events);
        appendLog(
          state,
          'system',
          action === 'herald_boon_str'
            ? '[ ДАР ВЕСТНИКА ] Закалка стали: СИЛ +1 навсегда!'
            : '[ ДАР ВЕСТНИКА ] Прозрение битвы: ИНТ +1 навсегда!'
        );
        pushToast(state, '[ ДАР ВЕСТНИКА ПОЛУЧЕН ]', 'gold');
      }
      events.push({ type: 'SFX', sfx: 'spring_chime' });
      break;
    }
  }
}

export function resolveAinsharTrialTurn(state: GameState, playerAction: 'block' | 'observe' | 'deflect' | 'flee', events: GameEvent[]): void {
  const p = state.player;
  const ainshar = state.npcs.find((n) => n.id === 'ainshar');
  p.ainsharTrialActive = false;
  if (!ainshar) return;
  ainshar.flags.trialDone = true;

  if (playerAction === 'flee') {
    p.telemetry.ainsharTrialFailed = true;
    ainshar.flags.passed = false;
    state.activeDialogue = { npcId: 'ainshar', nodeId: 'trial_failed' };
    appendLog(state, 'danger', 'Вы попытались бежать от удара Айнцхара… испытание провалено.');
    return;
  }

  // Passed trial!
  p.telemetry.ainsharTrialPassed = true;
  ainshar.flags.passed = true;
  p.baseStrength += 1;
  appendLog(state, 'system', '[ Вы выдержали удар горы (35 211 → нелетально)! СИЛ +1 навсегда! ]');
  unlockSkill(state, 'deflection', events, 24);
  state.activeDialogue = { npcId: 'ainshar', nodeId: 'trial_passed' };
  events.push({ type: 'DEFLECT', x: p.x, y: p.y, text: 'ДОСТОИН!', sfx: 'shield_clang' });
}

export function openNpcDialogue(state: GameState, npc: NpcEntity, events: GameEvent[]): void {
  const p = state.player;
  const diff = DIFFICULTIES[state.difficulty];
  let nodeId = 'start';

  if (npc.id === 'broken_man') {
    if (npc.flags.beatPlayer) nodeId = 'after_beaten';
    else if (npc.flags.gaveGear) nodeId = 'already_given';
    else if (npc.flags.rudePending) nodeId = 'rude';
    else nodeId = 'start';
  } else if (npc.id === 'lost_king_dwarf') {
    if (state.floor >= 5) {
      p.shopUnlocked = true;
      if (state.shopStock.length === 0) state.shopStock = buildDwarfShopStock(state);
      nodeId = 'shop_f5';
    } else if (state.floor >= 4) {
      p.shopUnlocked = true;
      if (state.shopStock.length === 0) state.shopStock = buildDwarfShopStock(state);
      nodeId = 'shop_f4';
    } else if (npc.flags.floor2Merchant || state.floor >= 2) {
      p.shopUnlocked = true;
      if (state.shopStock.length === 0) {
        state.shopStock = buildDwarfShopStock(state);
      }
      nodeId = 'shop_ready';
    } else if (!diff.dwarfRequiresTrial || p.shopUnlocked) {
      if (!p.shopUnlocked) {
        p.shopUnlocked = true;
        p.lifeSpringMarked = true;
        state.shopStock = buildDwarfShopStock(state);
      }
      nodeId = 'shop_ready';
    } else if (!npc.flags.trialAsked) {
      nodeId = 'start_trial';
    } else if (p.dwarfInitialReturned || p.telemetry.ratKills >= 1) {
      p.dwarfInitialReturned = true;
      const bestHide = findHighestQualityHide(p);
      if (p.telemetry.ratKills >= 1 && (bestHide >= 75 || p.hasHighQualityHide)) {
        nodeId = 'return_killed_hq';
      } else if (p.telemetry.ratKills >= 1) {
        nodeId = 'return_killed_lq';
      } else {
        nodeId = 'return_fled';
      }
    } else {
      nodeId = 'start_trial';
    }
  } else if (npc.id === 'ainshar') {
    if (npc.flags.gaveTechnique) nodeId = 'post_iyrak';
    else if (npc.flags.passed) nodeId = 'trial_passed';
    else if (npc.flags.trialDone && !npc.flags.passed) nodeId = 'trial_failed';
    else nodeId = 'start';
  } else if (npc.id === 'ancient_stele') {
    nodeId = 'start';
  } else if (npc.id === 'captive_blacksmith') {
    nodeId = npc.flags.rescued ? 'rescued' : 'start';
  } else if (npc.id === 'balthazar_herald') {
    const fp5 = getOrCreateFloorProgress(p, 5);
    if (!fp5.echoDefeated) {
      nodeId = 'start_wait';
    } else if (fp5.heraldRewardClaimed) {
      nodeId = 'claimed';
    } else if (
      p.titles.includes('balthazar_chosen') ||
      hasEquippedItem(p, 'fighting_spirit_belt') ||
      countItemInInventory(p, 'fighting_spirit_belt') > 0
    ) {
      nodeId = 'start_chosen';
    } else {
      nodeId = 'start_plain';
    }
  }

  state.activeDialogue = { npcId: npc.id, nodeId };
  events.push({ type: 'OPEN_DIALOGUE', npcId: npc.id });
}

export function getDialogueNodeFiltered(state: GameState) {
  if (!state.activeDialogue) return null;
  const npc = state.npcs.find((n) => n.id === state.activeDialogue!.npcId);
  if (!npc) return null;
  const node = DIALOGUES[npc.id]?.[state.activeDialogue.nodeId];
  if (!node) return null;

  const choices = node.choices.filter((c) => {
    if (c.requiresDifficulty && c.requiresDifficulty !== state.difficulty) return false;
    if (c.requiresFlag === 'levinenofClueKnown' && !state.player.levinenofClueKnown) return false;
    if (c.requiresFlag === 'hasRatKill' && state.player.telemetry.ratKills < 1) return false;
    if (c.requiresNotFlag === 'sparDone' && npc.flags.sparDone) return false;
    if (c.requiresNotFlag === 'toldLevinenof' && npc.flags.toldLevinenof) return false;
    return true;
  });

  return { npc, node: { ...node, choices } };
}

function isDisarmableTrap(t: GameState['tiles'][number][number]): boolean {
  if (t.trapDisarmed) return false;
  if (t.kind === 'spike_trap' || t.kind === 'poison_vent' || t.kind === 'flame_jet' || t.kind === 'snare_trap') {
    return true;
  }
  if (t.kind === 'pressure_plate' && !(t.trapZone && t.trapZone >= 21 && t.trapZone <= 23)) {
    return true;
  }
  return false;
}

function disarmTrapAt(state: GameState, tx: number, ty: number, events: GameEvent[]): boolean {
  const t = getTile(state, tx, ty);
  if (!t || !isDisarmableTrap(t)) return false;
  const p = state.player;
  const mastery = isSkillUnlocked(p, 'trap_disarm') ? (p.skills.trap_disarm?.mastery ?? 0) : 0;
  const turnsNeeded = mastery >= 60 ? 1 : mastery >= 25 ? 2 : 3;
  t.trapDisarmed = true;
  t.trapTriggered = false;
  t.inspected = true;
  advanceSkillProgress(state, 'trap_disarm', 1, events, `trap:${t.kind}`);
  let salvageNote = '';
  if (state.floor >= 3) {
    if (rngChance(state.rngState, 0.5)) {
      addItemToInventory(state, 'arrow_regular', 2);
      salvageNote = ' Трофей: стрелы ×2.';
    } else {
      p.gold += 15;
      salvageNote = ' Трофей: +15G.';
    }
  }
  appendLog(
    state,
    'system',
    `[ Ловушка обезврежена! ] Вы потратили ${turnsNeeded} ${turnsNeeded === 1 ? 'ход' : 'хода'} на разбор механизма.${salvageNote}`
  );
  pushToast(state, `[ ЛОВУШКА СНЯТА (${turnsNeeded} х.) ]`, 'cyan');
  events.push({ type: 'TRAP_DISABLE', x: tx, y: ty, sfx: 'trap_disarm' });
  for (let i = 0; i < turnsNeeded; i++) {
    advanceWorldTurn(state, 100, events);
    if (state.isDead) break;
  }
  return true;
}

function spawnLakiratasServant(
  state: GameState,
  tx: number,
  ty: number,
  mode: 'normal' | 'awakened',
  events: GameEvent[]
): void {
  const p = state.player;
  const fp2 = getOrCreateFloorProgress(p, 2);
  if (fp2.altarState === 'sealed' || fp2.altarState === 'cleared' || fp2.altarState === 'fake' || fp2.altarState === 'awakened') {
    return;
  }
  const isAwakened = mode === 'awakened';
  const defId = isAwakened ? 'lakiratas_servant_awakened' : 'lakiratas_servant';
  const def = MONSTERS[defId]!;
  const spawn = [
    { x: tx, y: ty + 1 },
    { x: tx - 1, y: ty },
    { x: tx + 1, y: ty },
    { x: tx, y: ty - 1 },
  ].find((pt) => isWalkable(state, pt.x, pt.y) && !getMonsterAt(state, pt.x, pt.y) && !(pt.x === p.x && pt.y === p.y)) ?? {
    x: tx,
    y: ty + 1,
  };
  const maxHp = Math.max(1, Math.round(def.maxHp * DIFFICULTIES[state.difficulty].bossHpMult));
  state.monsters.push({
    id: `${defId}_${state.nextUid++}`,
    defId,
    name: def.name,
    x: spawn.x,
    y: spawn.y,
    homeX: spawn.x,
    homeY: spawn.y,
    patrolPoints: [],
    patrolIndex: 0,
    hp: maxHp,
    maxHp,
    energy: 0,
    facingX: Math.sign(p.x - spawn.x) || 0,
    facingY: Math.sign(p.y - spawn.y) || 1,
    alive: true,
    alerted: true,
    inCombat: true,
    patternRead: 0,
    turnsFought: 0,
    hitByFireOrBomb: false,
    cleanHitsTaken: 0,
    sloppyHitsTaken: 0,
    phase: isAwakened ? 2 : 1,
    statuses: [],
    telegraph: null,
    lastKnownPlayerX: p.x,
    lastKnownPlayerY: p.y,
    spriteKey: def.spriteKey,
    sector: 'lakiratas_altar',
    isBoss: false,
    isDummy: false,
    isNpcSpar: false,
    role: 'lakiratas_servant',
    awakened: isAwakened,
    bombWardActive: isAwakened,
    activeCombatTurns: 0,
    disarmCooldown: 0,
  });
  fp2.altarState = isAwakened ? 'awakened' : 'fake';
  if (isAwakened) {
    appendLog(
      state,
      'danger',
      '[ ИСТИННОЕ ПРОБУЖДЕНИЕ! ] Багровое пламя взмывает к своду — предстаёт истинный Слуга Лакиратаса (×2 ко всем характеристикам)! Бегство навсегда запечатает алтарь и отнимет 99% жизней!'
    );
    pushToast(state, '[ ИСТИННОЕ ПРОБУЖДЕНИЕ! ]', 'crimson');
    events.push({ type: 'BOSS_PHASE', x: spawn.x, y: spawn.y, text: '×2 ПРОБУЖДЕНИЕ!', sfx: 'altar_pulse' });
  } else {
    appendLog(
      state,
      'danger',
      '[ АЛТАРЬ ПРОБУЖДАЕТСЯ! ] Из багрового камня поднимается Слуга Лакиратаса [Фальшивый]! Бегство из зала навсегда запечатает алтарь и отнимет 99% жизней!'
    );
    pushToast(state, '[ СЛУГА ЛАКИРАТАСА! ]', 'crimson');
    events.push({ type: 'BOSS_PHASE', x: spawn.x, y: spawn.y, text: 'АЛТАРЬ!', sfx: 'altar_pulse' });
  }
}

function inspectTileAt(state: GameState, tx: number, ty: number, events: GameEvent[]): void {
  const t = getTile(state, tx, ty);
  if (!t) return;
  const p = state.player;
  p.telemetry.wallsInspected += 1;
  p.telemetry.intActions += 1;
  advanceSkillProgress(state, 'discernment', 1, events);

  if (t.kind === 'secret_wall') {
    if (state.floor === 4) {
      const fp4 = getOrCreateFloorProgress(p, 4);
      if (!fp4.secretPuzzleSolved && (fp4.secretBraziersLit?.length ?? 0) < 3) {
        appendLog(state, 'info', 'Каменная плита глухо молчит. Кажется, её держит старый механизм трёх очагов.');
        return;
      }
      fp4.secretPuzzleSolved = true;
    } else if (state.floor === 5) {
      const fp5 = getOrCreateFloorProgress(p, 5);
      const needed = getFloorDef(5)?.landmarks.secretCrackedDrums?.length ?? 2;
      if (!fp5.secretPuzzleSolved && (!fp5.secretBannerRead || (fp5.secretDrumsSmashed?.length ?? 0) < needed)) {
        appendLog(state, 'info', 'Холодная каменная кладка не поддаётся. Никаких зазоров или ручек не видно.');
        return;
      }
      fp5.secretPuzzleSolved = true;
    }
    t.inspected = true;
    t.kind =
      state.floor === 5 || state.floor === 3
        ? 'basalt_floor'
        : state.floor === 4
          ? 'ash_floor'
          : 'stone_floor';
    t.walkable = true;
    t.transparent = true;
    t.discovered = true;
    if (state.floor === 1 && !p.secretRoomDiscovered) {
      p.secretRoomDiscovered = true;
      p.baseIntelligence += 3;
      grantTitle(state, 'adventurer', events);
      appendLog(
        state,
        'system',
        '[ ТАЙНИК ОТКРЫТ! ] Кирпич уходит в стену, открывая секретный коридор! Бонус первооткрывателя: ИНТ +3 (+1 от титула Искатель приключений).'
      );
      pushToast(state, '[ СЕКРЕТНАЯ КОМНАТА ОТКРЫТА! ]', 'gold');
    } else if (state.floor === 3) {
      appendLog(state, 'system', '[ ТАЙНИК ОТКРЫТ! ] Плита отъезжает в сторону — за ней скрытый оружейный склеп Бастиона!');
      pushToast(state, '[ ТАЙНЫЙ АРСЕНАЛ ОТКРЫТ! ]', 'gold');
    } else {
      appendLog(state, 'system', '[ ТАЙНИК ОТКРЫТ! ] Потайная стена сдвигается в сторону.');
      pushToast(state, '[ ПОТАЙНОЙ ПРОХОД ]', 'gold');
    }
    events.push({ type: 'SECRET_OPEN', x: tx, y: ty, sfx: 'secret_open' });
    recomputeFov(state, p.x, p.y, computeDerivedStats(p).fovRadius);
    return;
  }

  if (t.kind === 'mural_wall') {
    t.inspected = true;
    p.muralRead = true;
    p.levinenofClueKnown = true;
    appendLog(
      state,
      'system',
      '[ Древняя фреска расшифрована! ] За потёртой позолотой — имя богини Левиненоф и координаты: «78-й этаж, Библиотека Всего, 24-я секретная комната». Об этом стоит рассказать Айнцхару!'
    );
    pushToast(state, '[ ТАЙНА ЛЕВИНЕНОФ НАЙДЕНА ]', 'gold');
    events.push({ type: 'INSPECT', x: tx, y: ty, sfx: 'spring_chime' });
    return;
  }

  if (t.kind === 'pressure_plate') {
    appendLog(state, 'info', 'Нажимная плита ловушки: осторожно, из бойниц в стенах вылетают стрелы!');
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'lever_off' || t.kind === 'lever_on') {
    if (t.leverTarget) {
      if (t.kind === 'lever_off') {
        t.kind = 'lever_on';
        const target = getTile(state, t.leverTarget.x, t.leverTarget.y);
        if (target) {
          if (target.kind === 'door_shortcut') target.kind = 'door_iron';
          target.walkable = true;
          target.transparent = true;
          target.discovered = true;
        }
        appendLog(state, 'system', '[ Рычаг переведён! Где-то неподалёку открылась решётка короткого пути. ]');
        pushToast(state, '[ ПУТЬ ОТКРЫТ ]', 'gold');
        events.push({ type: 'SFX', x: tx, y: ty, sfx: 'lever_pull' });
        recomputeFov(state, p.x, p.y, getPlayerDerived(state).fovRadius);
      } else {
        appendLog(state, 'info', 'Рычаг уже переведён — решётка короткого пути открыта.');
      }
      return;
    }
    state.trapCorridor.disabled = true;
    t.kind = 'lever_on';
    appendLog(
      state,
      'system',
      '[ Ловушка со стрелами в секретном коридоре ОТКЛЮЧЕНА навсегда (механизм заклинен). ]'
    );
    events.push({ type: 'TRAP_DISABLE', x: tx, y: ty, sfx: 'trap_click' });
    return;
  }

  if (t.kind === 'war_banner') {
    const hp = t.hp ?? 30;
    appendLog(state, 'info', `Боевое знамя (${hp}/30 HP): усиливает врагов рядом (+3 урона). Ударьте или сожгите, чтобы сорвать.`);
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'war_drum') {
    const hp = t.hp ?? 30;
    const isCracked =
      state.floor === 5 &&
      (getFloorDef(5)?.landmarks.secretCrackedDrums ?? []).some((d) => d.x === tx && d.y === ty);
    appendLog(
      state,
      'info',
      isCracked
        ? `Треснувший барабан (${hp}/30 HP): от удара внутри звучит пустой древний гул… Ударьте или выстрелите, чтобы расколоть.`
        : `Осадный барабан (${hp}/30 HP): усиливает орков рядом (+3 урона). Ударьте или выстрелите, чтобы разбить.`
    );
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'blood_brazier') {
    const hp = t.hp ?? 30;
    appendLog(state, 'info', `Кровавая жаровня (${hp}/30 HP): питает ярость Вождя (+4 АТК) и давит на разум. Разрушьте, чтобы сорвать обряд!`);
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'dread_totem') {
    const hp = t.hp ?? 30;
    appendLog(state, 'info', `Тотем ужаса (${hp}/30 HP): давит на разум каждые 3 хода. Разбейте, чтобы стих шёпот.`);
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'goblin_barricade') {
    const hp = t.hp ?? 2;
    appendLog(state, 'info', `Баррикада (${hp}/2): можно разбить ударом или сжечь огнём.`);
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'oil_barrel') {
    appendLog(state, 'info', 'Бочка с маслом: ударьте, чтобы разлить масло, или подожгите огнём.');
    events.push({ type: 'INSPECT', x: tx, y: ty });
    return;
  }

  if (t.kind === 'brazier_unlit') {
    t.kind = 'brazier_lit';
    state.lights.push({ x: tx, y: ty, radius: 6, color: 'brazier' });
    p.telemetry.braziersLit = (p.telemetry.braziersLit ?? 0) + 1;
    recomputeFov(state, p.x, p.y, getPlayerDerived(state).fovRadius);
    appendLog(state, 'system', '[ Жаровня зажжена! Тёплый свет разгоняет мрак в радиусе 5 клеток. ]');
    pushToast(state, '[ ЖАРОВНЯ ЗАЖЖЕНА ]', 'gold');
    events.push({ type: 'SFX', sfx: 'brazier_ignite' });
    if (state.floor === 4) {
      const riddle = getFloorDef(4)?.landmarks.secretRiddleBraziers ?? [];
      const key = `${tx},${ty}`;
      if (riddle.some((b) => b.x === tx && b.y === ty)) {
        const fp4 = getOrCreateFloorProgress(p, 4);
        if (!fp4.secretBraziersLit) fp4.secretBraziersLit = [];
        if (!fp4.secretBraziersLit.includes(key)) {
          fp4.secretBraziersLit.push(key);
        }
        if (fp4.secretBraziersLit.length >= riddle.length && !fp4.secretPuzzleSolved) {
          fp4.secretPuzzleSolved = true;
          const sb = getFloorDef(4)?.landmarks.secretBrickPos;
          const st = sb ? getTile(state, sb.x, sb.y) : null;
          if (st && st.kind === 'secret_wall') {
            st.kind = 'ash_floor';
            st.walkable = true;
            st.transparent = true;
            st.discovered = true;
          }
          appendLog(state, 'system', '[ ТРИ ОЧАГА ЗАЖЖЕНЫ! ] Где-то на северо-западе у Врат Воителя с грохотом отъехала тайная каменная плита!');
          pushToast(state, '[ ТАЙНАЯ ОРУЖЕЙНАЯ ОТКРЫТА! ]', 'gold');
          events.push({ type: 'SECRET_OPEN', sfx: 'secret_open' });
          recomputeFov(state, p.x, p.y, getPlayerDerived(state).fovRadius);
        } else if (!fp4.secretPuzzleSolved) {
          appendLog(state, 'system', `[ Очаг воинов отозвался (${fp4.secretBraziersLit.length}/${riddle.length})… ]`);
        }
      }
    }
    return;
  }

  if (t.kind === 'cage_bars') {
    const nearGuards = state.monsters.filter(
      (m) => m.alive && m.defId.startsWith('goblin_') && manhattan(m.x, m.y, tx, ty) <= 4
    );
    if (nearGuards.length > 0) {
      appendLog(
        state,
        'danger',
        `Клетка заперта — сначала разберитесь со стражей гоблинов рядом (осталось: ${nearGuards.length})!`
      );
      pushToast(state, '[ ПОБЕДИТЕ СТРАЖУ КЛЕТКИ ]', 'crimson');
      return;
    }
    t.kind = 'mine_floor';
    t.walkable = true;
    t.transparent = true;
    const fp2 = getOrCreateFloorProgress(p, 2);
    fp2.blacksmithRescued = true;
    const smith = state.npcs.find((n) => n.id === 'captive_blacksmith');
    if (smith) {
      smith.flags.rescued = true;
      const campPos = getFloorDef(state.floor)?.landmarks.blacksmithCampPos;
      if (campPos) {
        smith.x = campPos.x;
        smith.y = campPos.y;
      }
    }
    appendLog(
      state,
      'system',
      '[ КУЗНЕЦ СПАСЁН! ] Решётка открыта! Кузнец отправляется к наковальне в лагере у входа, чтобы ковать для вас снаряжение из трофеев.'
    );
    pushToast(state, '[ КУЗНЕЦ СВОБОДЕН! ]', 'gold');
    events.push({ type: 'SFX', sfx: 'anvil_clang' });
    return;
  }

  if (t.kind === 'anvil') {
    const fp2 = getOrCreateFloorProgress(p, 2);
    const smith = state.npcs.find((n) => n.id === 'captive_blacksmith');
    if (fp2.blacksmithRescued || smith?.flags.rescued) {
      state.activeCraftOpen = true;
      events.push({ type: 'SFX', sfx: 'anvil_clang' });
    } else {
      appendLog(state, 'info', 'Наковальня холодна и пуста. Найдите и освободите пленного Кузнеца в гоблинских штольнях!');
    }
    return;
  }

  if (t.kind === 'altar_balthazar') {
    const fp4 = getOrCreateFloorProgress(p, 4);
    if (!fp4.balthazarDiscoveryClaimed) {
      fp4.balthazarDiscoveryClaimed = true;
      p.baseIntelligence += 1;
      p.mp = Math.min(getPlayerDerived(state).maxMp, p.mp + 2);
      appendLog(state, 'system', '[ АЛТАРЬ БАЛЬТАЗАРА ОБНАРУЖЕН! ] ИНТ +1, MP +2.');
      pushToast(state, '[ АЛТАРЬ БАЛЬТАЗАРА: ИНТ +1 ]', 'gold');
    }
    if (fp4.balthazarState === 'forfeited') {
      appendLog(state, 'danger', 'Алтарь Бальтазара нем — Бог Победы не дарует второй шанс отступившему.');
      return;
    }
    if (fp4.balthazarState === 'cleared') {
      appendLog(state, 'info', 'Алтарь Бальтазара сияет ровным золотом — вы доказали свою победу.');
      return;
    }
    if (fp4.balthazarState === 'wave1' || fp4.balthazarState === 'wave2' || fp4.balthazarState === 'wave3') {
      appendLog(state, 'danger', 'Испытание ещё идёт — сокрушите всех бойцов волны!');
      return;
    }
    let altarNpc = state.npcs.find((n) => n.id === 'balthazar_altar');
    if (!altarNpc) {
      altarNpc = {
        id: 'balthazar_altar',
        name: 'Алтарь Бальтазара',
        title: 'Бог Победы',
        x: tx,
        y: ty,
        spriteKey: 'altar_balthazar',
        visible: false,
        disposition: 0,
        flags: {},
      };
      state.npcs.push(altarNpc);
    }
    state.activeDialogue = { npcId: 'balthazar_altar', nodeId: 'start' };
    events.push({ type: 'OPEN_DIALOGUE', npcId: 'balthazar_altar' });
    return;
  }

  if (t.kind === 'altar_lakiratas') {
    const fp2 = getOrCreateFloorProgress(p, 2);
    if (fp2.altarState === 'sealed') {
      appendLog(state, 'danger', 'Алтарь Лакиратаса навсегда запечатан. Багровая трещина больше не отзывается.');
      return;
    }
    if (fp2.altarState === 'cleared') {
      appendLog(state, 'info', 'Алтарь Лакиратаса утих — испытание пройдено.');
      return;
    }
    if (fp2.altarState === 'fake' || fp2.altarState === 'awakened') {
      appendLog(state, 'danger', 'Слуга Лакиратаса уже стоит перед вами — сражайтесь до конца!');
      return;
    }
    let altarNpc = state.npcs.find((n) => n.id === 'lakiratas_altar');
    if (!altarNpc) {
      altarNpc = {
        id: 'lakiratas_altar',
        name: 'Алтарь Лакиратаса',
        title: 'Бог Борьбы и Смерти',
        x: tx,
        y: ty,
        spriteKey: 'altar_lakiratas',
        visible: false,
        disposition: 0,
        flags: {},
      };
      state.npcs.push(altarNpc);
    }
    state.activeDialogue = { npcId: 'lakiratas_altar', nodeId: 'start' };
    events.push({ type: 'OPEN_DIALOGUE', npcId: 'lakiratas_altar' });
    return;
  }

  if (t.kind === 'stairs_down') {
    if (state.floor === 2) {
      const fp2 = getOrCreateFloorProgress(p, 2);
      if (!fp2.bossDefeated) {
        appendLog(state, 'danger', 'Лестница на 3-й этаж запечатана — сначала повергните Гоблина с посохом!');
        return;
      }
      if (hasFloor(3)) {
        enterFloor(state, 3, events);
        return;
      }
      state.floorCleared = true;
      appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 2-й этаж Лабиринта пройден! Лестница на 3-й этаж пока запечатана. ]');
      events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      return;
    }
    if (state.floor === 3) {
      const fp3 = getOrCreateFloorProgress(p, 3);
      if (!fp3.bossDefeated) {
        appendLog(state, 'danger', 'Лестница на 4-й этаж запечатана — сначала повергните Повелителя гоблинов!');
        return;
      }
      if (hasFloor(4)) {
        enterFloor(state, 4, events);
        return;
      }
      state.floorCleared = true;
      appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 3-й этаж Лабиринта пройден! Лестница на 4-й этаж пока запечатана. ]');
      events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      return;
    }
    if (state.floor === 4) {
      const fp4 = getOrCreateFloorProgress(p, 4);
      if (!fp4.bossDefeated) {
        appendLog(state, 'danger', 'Лестница на 5-й этаж запечатана — сначала повергните Орка-Воителя!');
        return;
      }
      if (hasFloor(5)) {
        enterFloor(state, 5, events);
        return;
      }
      state.floorCleared = true;
      appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 4-й этаж Лабиринта пройден! Лестница на 5-й этаж пока запечатана. ]');
      events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      return;
    }
    if (state.floor === 5) {
      const fp5 = getOrCreateFloorProgress(p, 5);
      if (!fp5.bossDefeated) {
        appendLog(state, 'danger', 'Лестница на 6-й этаж запечатана — сначала повергните Вождя Латрана!');
        return;
      }
      if (hasFloor(6)) {
        enterFloor(state, 6, events);
        return;
      }
      state.floorCleared = true;
      appendLog(state, 'system', '[ ПОЗДРАВЛЯЕМ! 5-й этаж Лабиринта пройден! Лестница на 6-й этаж пока запечатана. ]');
      events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
      return;
    }
    if (p.bossDefeated && hasFloor(state.floor + 1)) {
      enterFloor(state, state.floor + 1, events);
      return;
    }
  }

  if (t.kind === 'chest_closed') {
    if (state.floor === 2 && t.sector === 'f2_secret_vault' && !getOrCreateFloorProgress(p, 2).secretPuzzleSolved) {
      appendLog(
        state,
        'danger',
        '[ Сундук скован рунической печатью! Пройдите по трём плитам в порядке пути солнца: север → центр → юг. ]'
      );
      pushToast(state, '[ ПЕЧАТЬ ЗАПЕРТА ]', 'cyan');
      events.push({ type: 'SFX', x: tx, y: ty, sfx: 'trap_click' });
      return;
    }
    t.kind = 'chest_open';
    const chestDef = getFloorDef(state.floor)?.chestLoot[`${tx},${ty}`];
    if (chestDef) {
      for (const reward of chestDef.items) {
        giveItemOrDrop(state, reward.itemId, reward.count);
      }
      appendLog(state, 'system', chestDef.logText);
      pushToast(state, chestDef.toastText, 'gold');
    } else {
      const g = rngInt(state.rngState, 40, 90);
      p.gold += g;
      giveItemOrDrop(state, 'bandage', 1);
      appendLog(state, 'system', `[ Сундук открыт! Найдено: ${g}G и Бинт. ]`);
      pushToast(state, `[ +${g}G ]`, 'gold');
    }
    events.push({ type: 'SFX', sfx: 'skill' });
    return;
  }

  if (t.kind === 'crate' && !t.containerLooted) {
    t.containerLooted = true;
    t.walkable = true;
    t.kind =
      state.floor === 5 || state.floor === 3
        ? 'basalt_floor'
        : state.floor === 4
          ? 'ash_floor'
          : state.floor === 2
            ? 'mine_floor'
            : 'stone_floor';
    const roll = rngInt(state.rngState, 1, 5);
    if (roll === 1) {
      giveItemOrDrop(state, 'oil_flask', 2);
      appendLog(state, 'info', 'В ящике нашлись: 2 Фляги масла.');
    } else if (roll === 2) {
      giveItemOrDrop(state, 'bandage', 2);
      giveItemOrDrop(state, 'splint', 1);
      appendLog(state, 'info', 'В ящике нашлись: 2 Бинта и 1 Шина.');
    } else if (roll === 3) {
      giveItemOrDrop(state, 'arrow_regular', 8);
      giveItemOrDrop(state, 'fire_bomb', 1);
      appendLog(state, 'info', 'В ящике нашлись: 8 стрел и Огненная бомба.');
    } else if (roll === 4) {
      giveItemOrDrop(state, 'old_dagger', 1);
      giveItemOrDrop(state, 'salve', 1);
      appendLog(state, 'info', 'В ящике нашлись: Сточенный кинжал и Обезболивающая мазь.');
    } else {
      const g = rngInt(state.rngState, 30, 65);
      p.gold += g;
      giveItemOrDrop(state, 'ration', 1);
      appendLog(state, 'info', `В ящике нашлись: ${g}G и Сухой паёк.`);
    }
    if (t.noteText) {
      appendLog(state, 'info', `[ ${t.noteTitle ?? 'Записка'} ] ${t.noteText}`);
      pushToast(state, t.noteTitle ?? 'Найдена записка', 'gold');
    }
    events.push({ type: 'SFX', sfx: 'equip' });
    return;
  }

  if (t.kind === 'door_shortcut') {
    let linkedUnpulled = false;
    for (let y = 0; y < state.height && !linkedUnpulled; y++) {
      for (let x = 0; x < state.width; x++) {
        const lt = state.tiles[y]![x]!;
        if (lt.kind === 'lever_off' && lt.leverTarget && lt.leverTarget.x === tx && lt.leverTarget.y === ty) {
          linkedUnpulled = true;
          break;
        }
      }
    }
    if (linkedUnpulled) {
      appendLog(state, 'info', 'Решётка короткого пути заперта — поищите рычаг поблизости.');
      events.push({ type: 'SFX', x: tx, y: ty, sfx: 'trap_click' });
      return;
    }
    t.kind = 'door_iron';
    t.walkable = true;
    t.transparent = true;
    appendLog(
      state,
      'system',
      state.floor === 1
        ? '[ Железная дверь-срезка открыта! Теперь кладовые связаны с внешними коридорами. ]'
        : '[ Решётка короткого пути открыта! ]'
    );
    events.push({ type: 'SFX', sfx: 'door' });
    return;
  }

  if (t.noteText) {
    t.inspected = true;
    appendLog(state, 'info', `[ ${t.noteTitle ?? 'Записка'} ] ${t.noteText}`);
    pushToast(state, t.noteTitle ?? 'Найдена записка', 'gold');
    if (state.floor === 4 && t.sector === 'f4_secret_sanctum') {
      const fp4 = getOrCreateFloorProgress(p, 4);
      if (!fp4.secretStatBonusClaimed) {
        fp4.secretStatBonusClaimed = true;
        p.baseStrength += 1;
        p.baseAgility += 1;
        appendLog(state, 'system', '[ НАСЛЕДИЕ ТАЙНОЙ ОРУЖЕЙНОЙ! ] СИЛ +1, ЛОВ +1 навсегда!');
        pushToast(state, '[ СИЛ +1 • ЛОВ +1 ]', 'gold');
        events.push({ type: 'SFX', sfx: 'levelup' });
      }
    }
    if (state.floor === 5) {
      const tb = getFloorDef(5)?.landmarks.tornBannerPos;
      if (tb && tb.x === tx && tb.y === ty) {
        const fp5 = getOrCreateFloorProgress(p, 5);
        fp5.secretBannerRead = true;
        maybeOpenFloor5SecretChapel(state, events);
      }
    }
    return;
  }

  const mon = getMonsterAt(state, tx, ty);
  if (mon) {
    if (isMonsterHiddenFromPlayer(mon)) {
      mon.stealthed = false;
      mon.stealthRevealed = true;
      appendLog(state, 'system', `[ Осмотр ] В тени раскрыт скрытый враг: ${mon.name}!`);
    }
    const readBoost = isSkillUnlocked(p, 'warlord_instinct') ? 45 : 35;
    mon.patternRead = Math.min(100, mon.patternRead + readBoost);
    if (isSkillUnlocked(p, 'discernment')) {
      const mDef = MONSTERS[mon.defId];
      const weakness =
        mon.role === 'orc_shieldbearer'
          ? 'пролом стойки, обход с фланга'
          : mon.role === 'orc_javelineer'
            ? 'дымовая завеса, ближний бой'
            : mon.role === 'orc_blood_shaman'
              ? 'сопр. магии, фокус цели'
              : mon.role === 'orc_berserker'
                ? 'блок и контратака, не держит строй'
                : mon.role === 'orc_chief_latran'
                  ? 'блок от жатвы, разрушение жаровни'
                  : hasStatus(mon.statuses, 'orc_guard') || hasStatus(mon.statuses, 'shield_brace')
                    ? 'тяжёлый пролом стойки'
                    : 'потеря равновесия после уклонения';
      appendLog(
        state,
        'info',
        `[ Распознавание ] ${mon.name} — HP ${mon.hp}/${mon.maxHp}, АТК ${mDef?.attack ?? 0}, ЗАЩ ${mDef?.defense ?? 0}, темп ${mDef?.speedTu ?? 100} TU${mon.isBoss ? `, фаза ${mon.phase}` : ''}, паттерн ${mon.patternRead}%. Слабость: ${weakness}.`
      );
    } else {
      appendLog(
        state,
        'info',
        `Осмотр: ${mon.name} — HP ${mon.hp}/${mon.maxHp}, понимание паттерна ${mon.patternRead}%${mon.isBoss ? ` (фаза ${mon.phase})` : ''}.`
      );
    }
    events.push({ type: 'OBSERVE', x: tx, y: ty });
    return;
  }

  // Helpful sensory cue if standing near unopened secret wall (NEVER on Floors 3, 4, or 5!)
  const secretBrick =
    state.floor !== 3 && state.floor !== 4 && state.floor !== 5
      ? getFloorDef(state.floor)?.landmarks.secretBrickPos
      : undefined;
  const secretTile = secretBrick ? getTile(state, secretBrick.x, secretBrick.y) : null;
  if (secretBrick && secretTile?.kind === 'secret_wall' && manhattan(tx, ty, secretBrick.x, secretBrick.y) <= 2) {
    appendLog(state, 'info', 'От кладки тянет сухим пыльным воздухом, мох здесь пожух… осмотрите стену вплотную!');
  } else {
    appendLog(state, 'info', 'Ничего необычного.');
  }
}

export function dispatch(state: GameState, cmd: PlayerCommand): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  if (state.isDead && cmd.type !== 'DISMISS_TOAST') {
    return { state, events };
  }

  const p = state.player;
  const isActionCmd =
    cmd.type === 'MOVE_OR_ATTACK' ||
    cmd.type === 'OBSERVE' ||
    cmd.type === 'BLOCK' ||
    cmd.type === 'USE_SKILL' ||
    cmd.type === 'USE_WEAPON_SKILL' ||
    cmd.type === 'USE_ITEM' ||
    cmd.type === 'INTERACT' ||
    cmd.type === 'DISARM_TRAP';
  if (isActionCmd && hasStatus(p.statuses, 'paralysis')) {
    appendLog(state, 'danger', '[ ПАРАЛИЧ! ] Вы не можете пошевелиться и теряете ход.');
    advanceWorldTurn(state, 100, events);
    return { state, events };
  }
  const derived = getPlayerDerived(state);

  switch (cmd.type) {
    case 'DISMISS_TOAST': {
      state.pendingToasts = state.pendingToasts.filter((t) => t.id !== cmd.id);
      return { state, events };
    }

    case 'CLOSE_DIALOGUE':
      state.activeDialogue = null;
      return { state, events };

    case 'CLOSE_SHOP':
      state.activeShopNpcId = null;
      return { state, events };

    case 'CLOSE_CRAFT':
      state.activeCraftOpen = false;
      return { state, events };

    case 'MARK_COMMUNITY_READ':
      state.community.seenPostIds = getVisibleCommunityPosts(state).map((po) => po.id);
      state.community.unreadCount = 0;
      return { state, events };

    case 'SEND_CHAT': {
      const clean = cmd.text.trim().slice(0, 220);
      if (!clean) return { state, events };
      if (!state.community.chatMessages) state.community.chatMessages = [];
      state.community.chatMessages.push({
        id: state.nextUid++,
        author: p.name,
        text: clean,
        turn: state.turn,
        day: state.community.day,
      });
      if (state.community.chatMessages.length > 80) {
        state.community.chatMessages = state.community.chatMessages.slice(-80);
      }
      events.push({ type: 'SFX', sfx: 'chat_send' });
      return { state, events };
    }

    case 'PUBLISH_GUIDE': {
      const g = COMMUNITY_GUIDES.find((x) => x.id === cmd.guideId);
      if (g && !state.community.publishedGuideIds.includes(g.id)) {
        state.community.publishedGuideIds.push(g.id);
        state.community.survivalRate = Math.min(95, state.community.survivalRate + g.survivalBoost);
        syncCommunityUnlocks(state);
        appendLog(state, 'system', `[ Опубликован гайд «${g.title}». Выживаемость в Сообществе: ${state.community.survivalRate}%! ]`);
        pushToast(state, '[ ГАЙД ОПУБЛИКОВАН В СООБЩЕСТВЕ ]', 'cyan');
        events.push({ type: 'SFX', sfx: 'system' });
      }
      return { state, events };
    }

    case 'DIALOGUE_CHOICE': {
      const current = getDialogueNodeFiltered(state);
      if (!current) return { state, events };
      const choice = current.node.choices.find((c) => c.id === cmd.choiceId);
      if (!choice) return { state, events };
      if (choice.action) handleDialogueAction(state, current.npc, choice.action, events);
      if (choice.close) {
        state.activeDialogue = null;
      } else if (choice.nextNodeId && state.activeDialogue) {
        state.activeDialogue = { npcId: current.npc.id, nodeId: choice.nextNodeId };
      }
      return { state, events };
    }

    case 'SHOP_BUY': {
      const entry = state.shopStock.find((s) => s.itemId === cmd.itemId);
      if (!entry || entry.count < cmd.count || cmd.count <= 0) return { state, events };
      const total = entry.price * cmd.count;
      if (p.gold < total) {
        appendLog(state, 'danger', `Недостаточно золота (нужно ${total}G).`);
        return { state, events };
      }
      const res = addItemToInventory(state, cmd.itemId, cmd.count);
      if (res.added === 0) {
        appendLog(state, 'danger', 'Инвентарь полон (20 слотов).');
        return { state, events };
      }
      p.gold -= res.added * entry.price;
      entry.count -= res.added;
      appendLog(state, 'info', `Куплено: ${ITEMS[cmd.itemId]?.name} ×${res.added} за ${res.added * entry.price}G.`);
      events.push({ type: 'SFX', sfx: 'gold' });
      return { state, events };
    }

    case 'SHOP_SELL': {
      const slot = p.inventory[cmd.slotIndex];
      if (!slot) return { state, events };
      const def = ITEMS[slot.itemId];
      if (!def || def.sellPrice <= 0) return { state, events };
      const cnt = Math.min(slot.count, cmd.count ?? slot.count);
      const gain = computeItemSellPrice(slot, cnt);
      consumeItemFromInventory(p, cmd.slotIndex, cnt);
      syncStaffSkill(state);
      p.gold += gain;
      appendLog(state, 'info', `Продано: ${def.name} ×${cnt} за ${gain}G.`);
      events.push({ type: 'SFX', sfx: 'gold' });
      return { state, events };
    }

    case 'SPAR_CONTINUE': {
      if (p.sparring.active && p.sparring.betweenPhases) {
        p.sparring.phase = (p.sparring.phase + 1) as 1 | 2 | 3;
        p.sparring.totalTurnsPerPhase = p.sparring.phase === 2 ? 7 : 8;
        p.sparring.turnsRemaining = p.sparring.totalTurnsPerPhase;
        p.sparring.betweenPhases = false;
        p.hp = derived.maxHp;
        p.stamina = derived.maxStamina;
        appendLog(state, 'npc', `[ Фаза спарринга ${p.sparring.phase}/3! ] Держите оборону ${p.sparring.turnsRemaining} ходов.`);
      }
      return { state, events };
    }

    case 'DIVE_ACTION': {
      const tile = getTile(state, p.x, p.y);
      const diff = DIFFICULTIES[state.difficulty];
      if (cmd.action === 'start') {
        if (!tile || tile.kind !== 'water_deep') {
          appendLog(state, 'info', 'Погружение возможно только в глубокой воде центра Источника жизни.');
          return { state, events };
        }
        p.dive.active = true;
        p.dive.maxOxygen = isSkillUnlocked(p, 'breathless') ? 10 : 6;
        p.dive.oxygen = p.dive.maxOxygen;
        p.dive.lastBreathDepthReached = false;
        appendLog(state, 'info', 'Вы глубоко вдыхаете и погружаетесь в бирюзовую глубину Источника.');
        events.push({ type: 'DIVE', x: p.x, y: p.y, sfx: 'splash' });
        return { state, events };
      }

      if (!p.dive.active) return { state, events };

      if (cmd.action === 'endure') {
        p.dive.oxygen -= 2;
        p.mentalFatigue = Math.min(100, p.mentalFatigue + 5 * diff.mentalFatigueMult);
        appendLog(state, 'info', `Вы удерживаете дыхание под водой (кислород: ${Math.max(0, p.dive.oxygen)}/${p.dive.maxOxygen}).`);
        if (p.dive.oxygen <= 1 && p.dive.oxygen >= 0) p.dive.lastBreathDepthReached = true;
        if (p.dive.oxygen < 0) {
          if (diff.drowningIsLethal) {
            killPlayer(state, 'Утонул в Источнике жизни, не рассчитав предел дыхания', events);
          } else {
            p.dive.active = false;
            p.hp = Math.max(1, p.hp - 15);
            appendLog(state, 'danger', 'Вы захлебнулись — течение выбросило вас на песок! (-15 HP)');
          }
        }
        return { state, events };
      }

      if (cmd.action === 'strike') {
        p.dive.oxygen -= 3;
        p.dive.strikeCycles += 1;
        p.telemetry.underwaterStrikes += 1;
        p.mentalFatigue = Math.min(100, p.mentalFatigue + 7 * diff.mentalFatigueMult);
        advanceSkillProgress(state, 'breathless_attack', 1, events);
        appendLog(state, 'skill', 'Вы отрабатываете серию резких ударов под толщей воды без дыхания!');
        if (p.dive.oxygen <= 1 && p.dive.oxygen >= 0) p.dive.lastBreathDepthReached = true;
        if (p.dive.oxygen < 0) {
          if (diff.drowningIsLethal) {
            killPlayer(state, 'Потерял сознание от удушья, отрабатывая удары под водой', events);
          } else {
            p.dive.active = false;
            p.hp = Math.max(1, p.hp - 18);
            appendLog(state, 'danger', 'Кислород кончился — вас выбросило на песок! (-18 HP)');
          }
        }
        return { state, events };
      }

      if (cmd.action === 'surface') {
        p.dive.active = false;
        events.push({ type: 'SFX', sfx: 'splash' });
        if (p.dive.lastBreathDepthReached || p.dive.oxygen <= 2) {
          p.telemetry.lastBreathDives += 1;
          advanceSkillProgress(state, 'breathless', 1, events);
          advanceSkillProgress(state, 'threshold_of_death', 1, events);
          appendLog(state, 'skill', 'Вы выныриваете на самом краю удушья — сердце бешено колотится!');
        } else {
          appendLog(state, 'info', 'Вы спокойно выныриваете из Источника.');
        }
        p.dive.lastBreathDepthReached = false;
        return { state, events };
      }
      return { state, events };
    }

    case 'DRINK_SPRING': {
      const t = getTile(state, p.x, p.y);
      if (!t || t.sector !== 'life_spring') {
        appendLog(state, 'info', 'Источник жизни не здесь.');
        return { state, events };
      }
      const hadFever = hasStatus(p.statuses, 'rat_fever');
      const longEnough = p.telemetry.activeFeverTurns >= 5;
      p.hp = derived.maxHp;
      p.mp = derived.maxMp;
      p.stamina = derived.maxStamina;
      fullyRestoreBody(p);
      appendLog(
        state,
        'system',
        '[ Источник жизни ] Тело полностью восстановлено, раны и болезни сняты. (Ментальная усталость остаётся прежней!)'
      );
      events.push({ type: 'HEAL', x: p.x, y: p.y, text: 'ПОЛНОЕ ИСЦЕЛЕНИЕ', sfx: 'spring_chime' });

      if (hadFever && longEnough) {
        p.telemetry.rawMeatFeverCycles += 1;
        p.telemetry.activeFeverTurns = 0;
        advanceSkillProgress(state, 'disease_resistance', 1, events);
      } else if (hadFever) {
        appendLog(state, 'info', 'Болезнь снята слишком быстро — тело не успело выработать иммунитет.');
      }
      return { state, events };
    }

    case 'REST': {
      if (!isSafeZoneSector(state.currentSector)) {
        appendLog(state, 'danger', 'Отдыхать можно только в безопасной зоне (Деревня, Лавка, Источник жизни, Лестница).');
        return { state, events };
      }
      const diff = DIFFICULTIES[state.difficulty];
      p.mentalFatigue = 0;
      p.hunger = Math.min(100, p.hunger + 16 * diff.hungerRateMult);
      p.stamina = derived.maxStamina;
      p.pain = Math.max(0, p.pain - 25);
      // Resting advances time so Community evolves!
      state.turn += 40;
      state.community.day = 1 + Math.floor(state.turn / 120);
      syncCommunityUnlocks(state);
      appendLog(state, 'system', '[ Полноценный отдых ] Ментальная усталость сброшена до 0%. Прошло время (День ' + state.community.day + ').');
      pushToast(state, '[ РАЗУМ ОТДОХНУЛ ]', 'cyan');
      events.push({ type: 'HEAL', x: p.x, y: p.y, text: 'ОТДЫХ', sfx: 'spring_chime' });
      return { state, events };
    }

    case 'SWAP_WEAPON': {
      if (!p.equipment.beltQuick) {
        appendLog(state, 'info', 'В запасном слоте нет оружия.');
        return { state, events };
      }
      p.activeWeaponSet = p.activeWeaponSet === 'main' ? 'belt' : 'main';
      const active = getActiveWeapon(p);
      appendLog(state, 'info', `Активное оружие: ${active ? ITEMS[active.itemId]?.name : 'Кулаки'}.`);
      syncStaffSkill(state);
      events.push({ type: 'SFX', sfx: 'equip' });
      // With Iyrak Weapons Technique weapon swap is FREE (0 TU)!
      if (!isSkillUnlocked(p, 'iyrak_weapons_technique')) {
        advanceWorldTurn(state, 100, events);
      }
      return { state, events };
    }

    case 'EQUIP_ITEM': {
      const slot = p.inventory[cmd.slotIndex];
      if (!slot) return { state, events };
      const def = ITEMS[slot.itemId];
      if (!def || !def.slot) {
        appendLog(state, 'info', 'Этот предмет нельзя экипировать.');
        return { state, events };
      }
      let targetSlot: EquipmentSlot = cmd.targetSlot ?? def.slot;
      if (def.category === 'ring') {
        if (!cmd.targetSlot) {
          if (targetSlot === 'ring1' && p.equipment.ring1 && !p.equipment.ring2) targetSlot = 'ring2';
          else if (targetSlot === 'ring2' && p.equipment.ring2 && !p.equipment.ring1) targetSlot = 'ring1';
        }
      }
      if (!cmd.targetSlot && def.category === 'bow') {
        targetSlot = p.equipment.beltQuick && !p.equipment.mainHand ? 'mainHand' : 'beltQuick';
      }
      const prev = p.equipment[targetSlot];
      p.equipment[targetSlot] = consumeItemFromInventory(p, cmd.slotIndex, 1);
      if (prev) addItemToInventory(state, prev.itemId, prev.count, prev.quality);
      syncStaffSkill(state);
      appendLog(state, 'info', `Экипировано: ${def.name}.`);
      events.push({ type: 'SFX', sfx: 'equip' });
      return { state, events };
    }

    case 'UNEQUIP_ITEM': {
      const eq = p.equipment[cmd.slot];
      if (!eq) return { state, events };
      const res = addItemToInventory(state, eq.itemId, eq.count, eq.quality);
      if (res.added === 0) {
        appendLog(state, 'danger', 'Нет свободного места в рюкзаке (20 слотов).');
        return { state, events };
      }
      p.equipment[cmd.slot] = null;
      syncStaffSkill(state);
      events.push({ type: 'SFX', sfx: 'equip' });
      return { state, events };
    }

    case 'DESTROY_ITEM': {
      const slot = p.inventory[cmd.slotIndex];
      if (!slot) return { state, events };
      const name = ITEMS[slot.itemId]?.name ?? slot.itemId;
      consumeItemFromInventory(p, cmd.slotIndex, slot.count);
      syncStaffSkill(state);
      appendLog(state, 'info', `[ Предмет уничтожен: ${name} ×${slot.count}. ]`);
      events.push({ type: 'SFX', sfx: 'item_destroy' });
      return { state, events };
    }

    case 'DISARM_TRAP': {
      disarmTrapAt(state, cmd.x, cmd.y, events);
      return { state, events };
    }

    case 'DROP_ITEM': {
      const slot = p.inventory[cmd.slotIndex];
      if (!slot) return { state, events };
      consumeItemFromInventory(p, cmd.slotIndex, slot.count);
      state.lootDrops.push({
        id: `drop_${state.nextUid++}`,
        x: p.x,
        y: p.y,
        items: [slot],
        gold: 0,
      });
      appendLog(state, 'info', `Выброшено: ${ITEMS[slot.itemId]?.name}.`);
      return { state, events };
    }

    case 'PICKUP': {
      const dropIdx = state.lootDrops.findIndex((d) => d.x === p.x && d.y === p.y);
      if (dropIdx === -1) return { state, events };
      const drop = state.lootDrops[dropIdx]!;
      p.gold += drop.gold;
      drop.gold = 0;
      drop.items = drop.items.filter((it) => {
        const res = addItemToInventory(state, it.itemId, it.count, it.quality);
        if (res.added > 0) appendLog(state, 'info', `Подобрано: ${ITEMS[it.itemId]?.name} ×${res.added}.`);
        return res.leftover > 0;
      });
      if (drop.items.length === 0) state.lootDrops.splice(dropIdx, 1);
      events.push({ type: 'SFX', sfx: 'equip' });
      return { state, events };
    }

    case 'USE_ITEM': {
      const slot = p.inventory[cmd.slotIndex];
      if (!slot) return { state, events };
      const def = ITEMS[slot.itemId];
      if (!def) return { state, events };

      // Medical & consumables
      if (def.category === 'medical') {
        const targetZone: BodyZone =
          cmd.targetZone ??
          BODY_ZONES.reduce((worst, z) => (p.anatomy[z].integrity < p.anatomy[worst].integrity ? z : worst), 'torso' as BodyZone);
        const zs = p.anatomy[targetZone];
        if (def.stopsBleed) {
          zs.bleeding = 0;
          if (totalBleedingTurns(p.anatomy) === 0) removeStatus(p.statuses, 'bleeding');
        }
        if (def.curesDisease) {
          removeStatus(p.statuses, 'poison');
          removeStatus(p.statuses, 'rat_fever');
          removeStatus(p.statuses, 'miasma_choke');
          removeStatus(p.statuses, 'blood_curse');
          removeStatus(p.statuses, 'ash_choke');
        }
        if (def.curesBurn) {
          removeStatus(p.statuses, 'burn');
        }
        if (def.healHp) {
          p.hp = Math.min(derived.maxHp, p.hp + def.healHp);
        }
        if (def.healZone) zs.integrity = Math.min(100, zs.integrity + def.healZone);
        if (def.curesSevere) zs.splinted = true;
        if (def.painRelief) p.pain = Math.max(0, p.pain - def.painRelief);
        if (def.mentalRelief) {
          p.mentalFatigue = Math.max(0, p.mentalFatigue - def.mentalRelief);
          removeStatus(p.statuses, 'confusion');
        }
        consumeItemFromInventory(p, cmd.slotIndex, 1);
        appendLog(state, 'info', `Применён ${def.name} (${BODY_ZONE_LABELS[targetZone]}: ${zs.integrity}%).`);
        events.push({ type: 'HEAL', x: p.x, y: p.y, text: def.name, sfx: 'heal' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      if (def.category === 'food') {
        p.hunger = Math.max(0, p.hunger - (def.hungerRestore ?? 20));
        if (slot.spoiled) {
          addOrRefreshStatus(p.statuses, 'spoiled_sickness', 18, 2);
          appendLog(state, 'danger', 'Мясо оказалось ИСПОРЧЕННЫМ! Тяжёлое отравление (Сопротивление болезням бессильно)!');
        } else if (def.isRawMeat) {
          const resist = isSkillUnlocked(p, 'disease_resistance') ? 0.1 + (p.skills.disease_resistance?.mastery ?? 0) * 0.006 : 0;
          const feverChance = Math.max(0.15, (0.72 - ((slot.quality ?? 70) - 50) * 0.004) * (1 - resist));
          if (rngChance(state.rngState, feverChance)) {
            addOrRefreshStatus(p.statuses, 'rat_fever', 35, 1);
            appendLog(state, 'danger', 'Сырое мясо вызывает [Крысиную лихорадку]! Выносите её перед лечением в Источнике.');
          } else {
            appendLog(state, 'info', 'Вы съедаете жёсткое сырое мясо — на этот раз обошлось.');
          }
        } else {
          appendLog(state, 'info', `Вы съедаете ${def.name}.`);
        }
        consumeItemFromInventory(p, cmd.slotIndex, 1);
        events.push({ type: 'SFX', sfx: 'eat' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      if (def.category === 'consumable') {
        const fp4Oath = state.floor === 4 ? getOrCreateFloorProgress(p, 4) : null;
        if (
          fp4Oath &&
          fp4Oath.balthazarNoPotions &&
          !fp4Oath.balthazarOathPotionsUsed &&
          (fp4Oath.balthazarState === 'wave1' || fp4Oath.balthazarState === 'wave2' || fp4Oath.balthazarState === 'wave3') &&
          (def.id === 'hp_potion' || def.id === 'rage_potion' || def.id === 'disease_cure_potion')
        ) {
          fp4Oath.balthazarOathPotionsUsed = true;
          appendLog(
            state,
            'danger',
            '[ КЛЯТВА НАРУШЕНА ] Вы выпили зелье во время испытания Бальтазара — титул «Избранник Бальтазара» недоступен, но Пояс боевого духа всё ещё можно заслужить.'
          );
          pushToast(state, '[ КЛЯТВА БЕЗ ЗЕЛИЙ НАРУШЕНА ]', 'crimson');
        }
        if (def.id === 'hp_potion') {
          const heal = Math.round(derived.maxHp * (def.healHpPct ?? 0.5));
          p.hp = Math.min(derived.maxHp, p.hp + heal);
          appendLog(state, 'info', `Зелье здоровья восстанавливает +${heal} HP.`);
          events.push({ type: 'HEAL', x: p.x, y: p.y, amount: heal, sfx: 'heal' });
        } else if (def.id === 'disease_cure_potion') {
          removeStatus(p.statuses, 'rat_fever');
          removeStatus(p.statuses, 'poison');
          removeStatus(p.statuses, 'spoiled_sickness');
          appendLog(state, 'info', 'Зелье очищает организм от болезней и яда.');
          events.push({ type: 'HEAL', x: p.x, y: p.y, text: 'ОЧИЩЕНО', sfx: 'heal' });
        } else if (def.id === 'random_stat_potion') {
          const choice = rngPick(state.rngState, ['str', 'int', 'agi'] as const);
          if (choice === 'str') p.baseStrength += 1;
          else if (choice === 'int') p.baseIntelligence += 1;
          else p.baseAgility += 1;
          appendLog(state, 'system', `[ Навсегда повышена характеристика: ${choice === 'str' ? 'СИЛ' : choice === 'int' ? 'ИНТ' : 'ЛОВ'} +1! ]`);
          events.push({ type: 'SFX', sfx: 'skill' });
        } else if (def.id === 'designated_stat_potion') {
          // Boost player's lowest stat (Strength priority like canonical Taesan!)
          if (p.baseStrength <= p.baseAgility) {
            p.baseStrength += 1;
            appendLog(state, 'system', '[ Зелье направленной характеристики: СИЛ +1 навсегда! ]');
          } else {
            p.baseAgility += 1;
            appendLog(state, 'system', '[ Зелье направленной характеристики: ЛОВ +1 навсегда! ]');
          }
          events.push({ type: 'SFX', sfx: 'skill' });
        } else if (def.id === 'sharpening_stone') {
          p.baseStrength += 1;
          appendLog(state, 'system', '[ Древний точильный камень закаляет ваш хват: СИЛ +1! ]');
          events.push({ type: 'SFX', sfx: 'skill' });
        } else if (def.id === 'plague_gland') {
          p.weaponPoisonTurns = 9;
          appendLog(state, 'system', '[ Оружие смазано ядовитой железой (8 ходов). Ваши атаки отравляют врагов! ]');
          pushToast(state, 'Оружие отравлено (8 х.)', 'gold');
          events.push({ type: 'SFX', sfx: 'equip' });
        } else if (def.id === 'rage_potion') {
          addOrRefreshStatus(p.statuses, 'rage', 8, 1);
          appendLog(state, 'skill', '[ Зелье ярости ] Кровь кипит: +4 АТК на 8 ходов (получаемая боль повышена).');
          pushToast(state, '[ ЯРОСТЬ: +4 АТК ]', 'gold');
          events.push({ type: 'SFX', sfx: 'skill' });
        } else if (def.id === 'chitin_plate') {
          const curFort = p.armorFortifyBonus ?? 0;
          if (curFort >= 2) {
            appendLog(state, 'info', 'Броня уже максимально укреплена хитином (+2 ЗАЩ).');
            return { state, events };
          }
          p.armorFortifyBonus = curFort + 1;
          appendLog(state, 'system', `[ Хитиновая пластина укрепляет броню: +1 ЗАЩ (всего +${p.armorFortifyBonus})! ]`);
          pushToast(state, `Броня укреплена (+${p.armorFortifyBonus} ЗАЩ)`, 'gold');
          events.push({ type: 'SFX', sfx: 'equip' });
        }
        consumeItemFromInventory(p, cmd.slotIndex, 1);
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      if (def.category === 'throwable') {
        const tx = cmd.targetX ?? p.x + p.facingX * 2;
        const ty = cmd.targetY ?? p.y + p.facingY * 2;
        const maxRange = def.range ?? 5;
        if (!inBounds(state, tx, ty)) {
          appendLog(state, 'info', 'Нельзя бросить за пределы карты.');
          return { state, events };
        }
        if (manhattan(p.x, p.y, tx, ty) > maxRange) {
          appendLog(state, 'info', `Слишком далеко для броска (макс. ${maxRange} кл.).`);
          return { state, events };
        }
        const tt = getTile(state, tx, ty);
        if (!tt || tt.fog !== 2 || !hasLineOfSight(state, p.x, p.y, tx, ty, maxRange + 1)) {
          appendLog(state, 'info', 'Нет прямой видимости для броска.');
          return { state, events };
        }
        consumeItemFromInventory(p, cmd.slotIndex, 1);
        if (def.id === 'oil_flask') {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const t = getTile(state, tx + dx, ty + dy);
              if (t && t.walkable) t.oil = true;
            }
          }
          appendLog(state, 'combat', 'Фляга разбивается — пол залит чёрным маслом! Подожгите его.');
          events.push({ type: 'SFX', sfx: 'splash' });
        } else if (def.id === 'fire_bomb') {
          detonateFire(state, tx, ty, 18, events, 'bomb');
          appendLog(state, 'combat', 'Огненная бомба взрывается, охватывая всё вокруг пламенем!');
        }
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      return { state, events };
    }

    case 'USE_SKILL': {
      const sk = p.skills[cmd.skillId];
      const def = SKILLS[cmd.skillId];
      if (!sk || !def || sk.status !== 'unlocked') {
        appendLog(state, 'info', 'Этот навык ещё не открыт.');
        return { state, events };
      }
      if (sk.cooldown > 0) {
        appendLog(state, 'info', `Навык «${def.name}» перезаряжается (${sk.cooldown} ход.).`);
        return { state, events };
      }
      if (p.mp < def.manaCost) {
        appendLog(state, 'danger', `Недостаточно MP (нужно ${def.manaCost} MP).`);
        return { state, events };
      }
      const effStaminaCost = getStaminaCost(p, def.staminaCost);
      if (effStaminaCost > 0 && p.stamina < effStaminaCost) {
        appendLog(state, 'danger', `Недостаточно выносливости (нужно ${effStaminaCost} СТ).`);
        return { state, events };
      }

      if (cmd.skillId === 'fireball') {
        const hasStaff =
          p.equipment.mainHand?.itemId === 'staff_of_flame' ||
          p.equipment.beltQuick?.itemId === 'staff_of_flame' ||
          p.equipment.offHand?.itemId === 'staff_of_flame';
        if (!hasStaff) {
          appendLog(state, 'danger', 'Чтобы сотворить «Огненный шар», экипируйте Посох пламени.');
          return { state, events };
        }
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        const tx = cmd.targetX ?? p.x + p.facingX * 5;
        const ty = cmd.targetY ?? p.y + p.facingY * 5;
        const dir = normalizeDir(tx - p.x, ty - p.y);
        if (dir.dx !== 0 || dir.dy !== 0) {
          p.facingX = dir.dx;
          p.facingY = dir.dy;
        }
        state.projectiles.push({
          id: `pr_${state.nextUid++}`,
          kind: 'fireball',
          x: p.x,
          y: p.y,
          dx: dir.dx,
          dy: dir.dy,
          owner: 'player',
          damage: 14 + Math.round((derived.intelligence - 10) * 1.4),
          stepsPerTurn: 4,
          rangeLeft: 7,
          alive: true,
        });
        p.telemetry.intActions += 2;
        addMastery(state, 'fireball', 4, events);
        appendLog(state, 'skill', '[ Огненный шар ] Сгусток пламени срывается с посоха!');
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: tx, targetY: ty, text: 'cast' });
        events.push({ type: 'SFX', sfx: 'fire' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      if (cmd.skillId === 'breathless') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        addOrRefreshStatus(p.statuses, 'breathless', 5, 1);
        appendLog(state, 'skill', '[ Задержка дыхания ] Дыхание замерло — фокус обострён!');
        events.push({ type: 'SFX', sfx: 'skill' });
        advanceWorldTurn(state, 50, events);
        return { state, events };
      }

      if (cmd.skillId === 'breathless_attack') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        addOrRefreshStatus(p.statuses, 'breathless_attack', 3, 1);
        appendLog(state, 'skill', '[ Атака без дыхания ] 3 хода сокрушительных выпадов без паузы!');
        events.push({ type: 'SFX', sfx: 'skill' });
        return { state, events };
      }

      if (cmd.skillId === 'deflection') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        addOrRefreshStatus(p.statuses, 'deflection_ready', 2, 1);
        if (p.ainsharTrialActive) {
          resolveAinsharTrialTurn(state, 'deflect', events);
          return { state, events };
        }
        appendLog(state, 'skill', '[ Отклонение ] Вы готовы увести следующий удар в сторону.');
        events.push({ type: 'SFX', sfx: 'shield_clang' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      if (cmd.skillId === 'unyielding_will') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        addOrRefreshStatus(p.statuses, 'unyielding_will', 5, 1);
        appendLog(state, 'skill', '[ Несгибаемая воля ] Боль и увечья больше не властны над вами (5 ходов)!');
        events.push({ type: 'SFX', sfx: 'skill' });
        return { state, events };
      }

      if (cmd.skillId === 'counter') {
        if (hasStatus(p.statuses, 'disarmed')) {
          appendLog(state, 'danger', 'Вы обезоружены и не можете провести Контрудар!');
          return { state, events };
        }
        const adj =
          state.monsters.find(
            (m) => m.alive && !isMonsterHiddenFromPlayer(m) && manhattan(m.x, m.y, p.x, p.y) === 1 && m.telegraph !== null
          ) ??
          state.monsters.find(
            (m) => m.alive && !isMonsterHiddenFromPlayer(m) && manhattan(m.x, m.y, p.x, p.y) === 1
          );
        if (!adj) {
          appendLog(state, 'info', 'Рядом нет врага для Контрудара.');
          return { state, events };
        }
        p.mp -= def.manaCost;
        if (effStaminaCost > 0) p.stamina -= effStaminaCost;
        sk.cooldown = def.cooldownTurns;
        p.facingX = Math.sign(adj.x - p.x);
        p.facingY = Math.sign(adj.y - p.y);
        const isUnstoppableBoss =
          adj.isBoss && adj.phase >= 3 && DIFFICULTIES[state.difficulty].bossBerserkImmuneToParalysis;
        if (adj.telegraph && adj.telegraph.kind !== 'horn_call' && adj.telegraph.kind !== 'lord_warcry') {
          if (isUnstoppableBoss && (adj.telegraph.kind === 'orc_berserk_rend' || adj.telegraph.kind === 'orc_rush')) {
            // Berserk Warlord cannot be cleanly stopped or initiative-locked — player still dodges damage!
            addOrRefreshStatus(p.statuses, 'deflection_ready', 1, 1);
          } else {
            adj.telegraph = null;
            adj.energy = adj.isBoss ? 0 : -50;
            addOrRefreshStatus(adj.statuses, 'off_balance', 2, 1);
          }
        }
        const dmg = Math.round(derived.attackPower * (adj.isBoss ? 2.0 : 2.5));
        appendLog(state, 'skill', `[ Контрудар! ] Вы резко отвечаете ударом в ${adj.name}!`);
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: adj.x, targetY: adj.y, crit: true });
        events.push({ type: 'COUNTER', x: adj.x, y: adj.y, amount: dmg, sfx: 'shield_clang' });
        applyDamageToMonster(state, adj, dmg, { events, isClean: true, isCrit: true, label: 'Контрудар' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      if (cmd.skillId === 'mighty_strike') {
        if (hasStatus(p.statuses, 'disarmed')) {
          appendLog(state, 'danger', 'Вы обезоружены и не можете провести «Сокрушительный удар»!');
          return { state, events };
        }
        const reach = (getActiveWeapon(p) && ITEMS[getActiveWeapon(p)!.itemId]?.range) || 1;
        const targetMon = state.monsters
          .filter(
            (m) =>
              m.alive &&
              !isMonsterHiddenFromPlayer(m) &&
              chebyshev(m.x, m.y, p.x, p.y) <= Math.max(1, reach) &&
              (reach <= 1 || hasLineOfSight(state, p.x, p.y, m.x, m.y))
          )
          .sort((a, b) => manhattan(a.x, a.y, p.x, p.y) - manhattan(b.x, b.y, p.x, p.y))[0];
        if (!targetMon) {
          appendLog(state, 'info', 'В радиусе удара нет врага для «Сокрушительного удара».');
          return { state, events };
        }
        p.mp -= def.manaCost;
        if (effStaminaCost > 0) p.stamina -= effStaminaCost;
        sk.cooldown = def.cooldownTurns;
        const ddx = Math.sign(targetMon.x - p.x);
        const ddy = Math.sign(targetMon.y - p.y);
        p.facingX = ddx;
        p.facingY = ddy;
        const mastery = sk.mastery ?? 1;
        const mult = 1.55 + Math.min(0.25, mastery * 0.0025);
        const rawDmg = Math.round(derived.attackPower * mult);
        const broke = breakOrcGuard(state, targetMon, events, 'Сокрушительный удар', 4);
        if (!broke && targetMon.telegraph && !hasStatus(targetMon.statuses, 'berserk') && !(targetMon.isBoss && targetMon.phase >= 2)) {
          targetMon.telegraph = null;
          appendLog(state, 'skill', `[ Сокрушительный удар ] Замах ${targetMon.name} сорван!`);
        }
        applyDamageToMonster(state, targetMon, rawDmg, {
          events,
          isClean: true,
          isCrit: true,
          breaksGuard: true,
          extraArmorPierce: 4,
          label: 'Сокрушительный удар',
        });
        if (targetMon.alive) {
          knockbackMonster(state, targetMon, ddx, ddy, events, 'Сокрушительный удар');
        }
        addMastery(state, 'mighty_strike', 5, events);
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: targetMon.x, targetY: targetMon.y, crit: true, sfx: 'stomp_slam' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      // Hybrid active abilities
      if (cmd.skillId === 'block') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        p.stamina = Math.min(derived.maxStamina, p.stamina + 10);
        addOrRefreshStatus(p.statuses, 'active_block', 2, 1);
        appendLog(state, 'skill', '[ Блок (акт.) ] Мгновенная усиленная стойка блока (+10 СТ)!');
        events.push({ type: 'SFX', sfx: 'shield_clang' });
        return { state, events };
      }

      if (cmd.skillId === 'field_of_vision') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        let trapsFound = 0;
        for (let y = 0; y < state.height; y++) {
          for (let x = 0; x < state.width; x++) {
            const t = state.tiles[y]![x]!;
            if (t.fog === 2 && (t.kind === 'pressure_plate' || t.kind === 'spike_trap' || t.kind === 'poison_vent' || t.kind === 'flame_jet' || t.kind === 'snare_trap')) {
              t.inspected = true;
              trapsFound++;
            }
          }
        }
        const seen = state.monsters.filter(
          (m) => m.alive && !isMonsterHiddenFromPlayer(m) && state.tiles[m.y]?.[m.x]?.fog === 2
        );
        for (const m of seen) {
          m.patternRead = Math.min(100, m.patternRead + 45);
        }
        appendLog(state, 'skill', `[ Орлиный взор ] Вскрыто ловушек: ${trapsFound}, изучено врагов: ${seen.length} (+45%)!`);
        events.push({ type: 'OBSERVE', x: p.x, y: p.y, sfx: 'skill' });
        return { state, events };
      }

      if (cmd.skillId === 'tactical_step') {
        let destX: number | null = null;
        let destY: number | null = null;
        const canDashTo = (cx: number, cy: number): boolean => {
          if (!inBounds(state, cx, cy) || chebyshev(p.x, p.y, cx, cy) !== 1) return false;
          const dt = getTile(state, cx, cy);
          if (!dt || !dt.walkable) return false;
          if (getSealedStairMessage(state, dt.sector)) return false;
          if (getMonsterAt(state, cx, cy) || getNpcAt(state, cx, cy)) return false;
          return true;
        };
        if (cmd.targetX !== undefined && cmd.targetY !== undefined) {
          if (!canDashTo(cmd.targetX, cmd.targetY)) {
            appendLog(state, 'info', 'Выберите свободную соседнюю клетку для «Тактического шага».');
            return { state, events };
          }
          destX = cmd.targetX;
          destY = cmd.targetY;
        } else {
          const candidates = [
            { x: p.x + p.facingX, y: p.y + p.facingY },
            { x: p.x, y: p.y - 1 },
            { x: p.x + 1, y: p.y },
            { x: p.x, y: p.y + 1 },
            { x: p.x - 1, y: p.y },
          ];
          const hit = candidates.find((c) => canDashTo(c.x, c.y));
          if (!hit) {
            appendLog(state, 'info', 'Нет свободной соседней клетки для «Тактического шага».');
            return { state, events };
          }
          destX = hit.x;
          destY = hit.y;
        }
        p.mp -= def.manaCost;
        if (effStaminaCost > 0) p.stamina -= effStaminaCost;
        sk.cooldown = def.cooldownTurns;
        const wasSnared = hasStatus(p.statuses, 'snared');
        if (wasSnared) removeStatus(p.statuses, 'snared');
        p.facingX = Math.sign(destX - p.x);
        p.facingY = Math.sign(destY - p.y);
        p.x = destX;
        p.y = destY;
        addMastery(state, 'tactical_step', 6, events);
        appendLog(
          state,
          'skill',
          wasSnared
            ? '[ Тактический шаг! ] Вы рывком сбрасываете капкан и смещаетесь на соседнюю клетку (50 TU)!'
            : '[ Тактический шаг ] Короткий рывок за полхода (50 TU)!'
        );
        events.push({ type: 'MOVE', x: destX, y: destY, sfx: 'dash_step' });
        applyPostStepEffects(state, destX, destY, events);
        advanceWorldTurn(state, 50, events);
        return { state, events };
      }

      if (cmd.skillId === 'pain_reduction') {
        p.mp -= def.manaCost;
        sk.cooldown = def.cooldownTurns;
        p.pain = Math.max(0, p.pain - 35);
        appendLog(state, 'skill', `[ Стиснуть зубы ] Боль отступает (-35 ед., осталось: ${Math.round(p.pain)}%).`);
        events.push({ type: 'HEAL', x: p.x, y: p.y, text: '-35 БОЛЬ', sfx: 'skill' });
        return { state, events };
      }

      return { state, events };
    }

    case 'SET_ACTIVE_SKILL_SLOT': {
      if (!p.equippedActiveSkills) p.equippedActiveSkills = [null, null, null];
      const idx = cmd.slotIndex;
      if (idx < 0 || idx > 2) return { state, events };
      if (cmd.skillId === null) {
        p.equippedActiveSkills[idx] = null;
        events.push({ type: 'SFX', sfx: 'ui_click' });
        return { state, events };
      }
      const def = SKILLS[cmd.skillId];
      const prog = p.skills[cmd.skillId];
      if (cmd.skillId === 'random_spirit_attack' || cmd.skillId === 'crimson_cleave' || cmd.skillId === 'heavy_sweep') {
        appendLog(state, 'info', 'Этот навык привязан к оружию и применяется кнопкой [R].');
        return { state, events };
      }
      if (!def || def.skillMode === 'passive' || prog?.status !== 'unlocked') {
        appendLog(state, 'info', 'Этот навык нельзя назначить в активный слот.');
        return { state, events };
      }
      // Deduplicate across the 3 slots
      for (let i = 0; i < 3; i++) {
        if (p.equippedActiveSkills[i] === cmd.skillId) p.equippedActiveSkills[i] = null;
      }
      p.equippedActiveSkills[idx] = cmd.skillId;
      events.push({ type: 'SFX', sfx: 'ui_click' });
      return { state, events };
    }

    case 'OBSERVE': {
      if (p.ainsharTrialActive) {
        resolveAinsharTrialTurn(state, 'observe', events);
        return { state, events };
      }
      addOrRefreshStatus(p.statuses, 'observe_stance', 2, 1);
      p.telemetry.ratObserveTurns += 1;
      p.telemetry.intActions += 2;
      advanceSkillProgress(state, 'field_of_vision', 1, events);
      advanceSkillProgress(state, 'discernment', 1, events);

      // Listening near closed doors or hollow secret walls trains dungeon_hearing
      let nearWallOrDoor = false;
      const hearRadius = isSkillUnlocked(p, 'dungeon_hearing') ? 5 : 2;
      let heardCount = 0;
      for (const hm of state.monsters) {
        if (!hm.alive || hm.isDummy || hm.isNpcSpar) continue;
        if (manhattan(p.x, p.y, hm.x, hm.y) <= hearRadius && state.tiles[hm.y]?.[hm.x]?.fog !== 2) {
          heardCount++;
        }
      }
      for (let dy = -2; dy <= 2 && !nearWallOrDoor; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nt = getTile(state, p.x + dx, p.y + dy);
          if (!nt) continue;
          if (nt.kind === 'secret_wall' || (!nt.walkable && (nt.kind === 'door_iron' || nt.kind === 'door_wood' || nt.kind === 'door_shortcut'))) {
            nearWallOrDoor = true;
            break;
          }
        }
      }
      if (nearWallOrDoor) {
        advanceSkillProgress(state, 'dungeon_hearing', 1, events);
      }

      // Reveal patterns of visible enemies & hidden assassins within radius 5!
      let revealedHidden = 0;
      for (const hm of state.monsters) {
        if (hm.alive && hm.stealthed && !hm.stealthRevealed && manhattan(p.x, p.y, hm.x, hm.y) <= 5) {
          hm.stealthed = false;
          hm.stealthRevealed = true;
          revealedHidden++;
          appendLog(state, 'system', `[ Наблюдение ] В тени обнаружен ${hm.name}!`);
        }
      }
      const readBoost = isSkillUnlocked(p, 'warlord_instinct') ? 45 : 35;
      const seen = state.monsters.filter((m) => m.alive && state.tiles[m.y]?.[m.x]?.fog === 2);
      for (const m of seen) {
        m.patternRead = Math.min(100, m.patternRead + readBoost);
        if (m.patternRead >= 70) {
          p.telemetry.ratWeakpointsFound += 1;
        }
      }
      const hearNote =
        isSkillUnlocked(p, 'dungeon_hearing') && heardCount > 0
          ? ` За стенами слышны шаги (${heardCount}).`
          : '';
      const revNote = revealedHidden > 0 ? ` Раскрыто затаившихся врагов: ${revealedHidden}.` : '';
      appendLog(
        state,
        'info',
        (seen.length > 0
          ? `[ Наблюдение ] Вы читаете движения врагов (${seen[0]!.name}: ${seen[0]!.patternRead}%).`
          : '[ Наблюдение ] Вы внимательно вслушиваетесь в коридоры.') + hearNote + revNote
      );
      events.push({ type: 'OBSERVE', x: p.x, y: p.y });
      advanceWorldTurn(state, 100, events);
      return { state, events };
    }

    case 'BLOCK': {
      if (p.ainsharTrialActive) {
        resolveAinsharTrialTurn(state, 'block', events);
        return { state, events };
      }
      const blkStam = getStaminaCost(p, 8);
      if (p.stamina < blkStam) {
        appendLog(state, 'danger', 'Недостаточно выносливости для стойки Блока!');
        return { state, events };
      }
      p.stamina -= blkStam;
      p.telemetry.strActions += 1;
      addOrRefreshStatus(p.statuses, 'active_block', 2, 1);
      appendLog(state, 'info', '[ Активный блок ] Щит поднят — вы готовы встретить выпад.');
      events.push({ type: 'SFX', sfx: 'shield_clang' });
      advanceWorldTurn(state, 100, events);
      return { state, events };
    }

    case 'SHOVE': {
      // Shove mechanic removed per playtest balance feedback.
      appendLog(state, 'info', 'Толчок отключён.');
      return { state, events };
    }

    case 'INSPECT': {
      inspectTileAt(state, cmd.x, cmd.y, events);
      advanceWorldTurn(state, 100, events);
      return { state, events };
    }

    case 'INTERACT': {
      const tx = cmd.x ?? p.x + p.facingX;
      const ty = cmd.y ?? p.y + p.facingY;
      // Check NPC adjacent (including diagonals for smooth Stoneshard interaction)
      const npc = getNpcAt(state, tx, ty) ?? state.npcs.find((n) => n.visible && chebyshev(n.x, n.y, p.x, p.y) <= 1);
      if (npc) {
        openNpcDialogue(state, npc, events);
        return { state, events };
      }
      const here = getTile(state, p.x, p.y);
      if (here?.kind === 'water_deep') {
        return dispatch(state, { type: 'DIVE_ACTION', action: 'start' });
      }
      if (here?.sector === 'life_spring') {
        return dispatch(state, { type: 'DRINK_SPRING' });
      }
      // Pick up loot if standing on it
      if (state.lootDrops.some((d) => d.x === p.x && d.y === p.y)) {
        return dispatch(state, { type: 'PICKUP' });
      }
      // Disarm adjacent trap (or trap under player) via [E]
      const trapCheckTile = getTile(state, tx, ty);
      if (trapCheckTile && isDisarmableTrap(trapCheckTile)) {
        disarmTrapAt(state, tx, ty, events);
        return { state, events };
      }
      if (here && isDisarmableTrap(here)) {
        disarmTrapAt(state, p.x, p.y, events);
        return { state, events };
      }
      // Close or open adjacent iron/wood door!
      const doorTile = getTile(state, tx, ty);
      if (
        doorTile &&
        (doorTile.kind === 'door_iron' || doorTile.kind === 'door_wood') &&
        !getMonsterAt(state, tx, ty) &&
        !getNpcAt(state, tx, ty) &&
        !(p.x === tx && p.y === ty)
      ) {
        doorTile.walkable = !doorTile.walkable;
        doorTile.transparent = doorTile.walkable;
        appendLog(state, 'info', doorTile.walkable ? 'Вы открыли дверь.' : 'Вы закрыли дверь.');
        events.push({ type: 'SFX', sfx: 'door' });
        advanceWorldTurn(state, 50, events);
        return { state, events };
      }
      // Re-read note if standing on one
      if (here?.noteText) {
        here.inspected = true;
        appendLog(state, 'info', `[ ${here.noteTitle ?? 'Записка'} ] ${here.noteText}`);
        pushToast(state, here.noteTitle ?? 'Записка', 'gold');
        return { state, events };
      }
      // Otherwise inspect adjacent tile
      inspectTileAt(state, tx, ty, events);
      advanceWorldTurn(state, 100, events);
      return { state, events };
    }

    case 'WAIT': {
      if (p.ainsharTrialActive) {
        resolveAinsharTrialTurn(state, 'observe', events);
        return { state, events };
      }
      advanceWorldTurn(state, 100, events);
      return { state, events };
    }

    case 'MOVE_OR_ATTACK': {
      if (p.dive.active) {
        appendLog(state, 'info', 'Вы под водой! Выберите действие погружения.');
        return { state, events };
      }

      if (p.ainsharTrialActive) {
        resolveAinsharTrialTurn(state, 'flee', events);
        return { state, events };
      }

      const dx = Math.sign(cmd.dx);
      const dy = Math.sign(cmd.dy);
      if (dx === 0 && dy === 0) return { state, events };
      const nx = p.x + dx;
      const ny = p.y + dy;
      p.facingX = dx;
      p.facingY = dy;

      if (!inBounds(state, nx, ny)) return { state, events };

      // NPC interaction on bump
      const npc = getNpcAt(state, nx, ny);
      if (npc) {
        openNpcDialogue(state, npc, events);
        return { state, events };
      }

      // Monster bump attack (or ranged bow shot check)
      const mon = getMonsterAt(state, nx, ny);
      if (mon) {
        handlePlayerAttackMonster(state, mon, events);
        advanceWorldTurn(state, derived.moveCostTu, events);
        return { state, events };
      }

      // Check bow auto-shoot if moving with bow active toward visible line? Better via click/ranged command!
      const t = state.tiles[ny]![nx]!;
      if (t.kind === 'board_post') {
        appendLog(state, 'info', 'Нажмите [N], чтобы открыть общий чат.');
        return { state, events };
      }
      if (t.kind === 'goblin_barricade') {
        damageBarricade(state, nx, ny, 1, events);
        advanceWorldTurn(state, derived.moveCostTu, events);
        return { state, events };
      }
      if (isTacticalProp(t.kind)) {
        const hitDmg = Math.max(8, derived.attackPower);
        damageTacticalProp(state, nx, ny, hitDmg, events);
        advanceWorldTurn(state, derived.moveCostTu, events);
        return { state, events };
      }
      if (t.kind === 'oil_barrel') {
        burstOilBarrel(state, nx, ny, false, events);
        advanceWorldTurn(state, derived.moveCostTu, events);
        return { state, events };
      }
      if (
        t.kind === 'secret_wall' ||
        t.kind === 'mural_wall' ||
        t.kind === 'chest_closed' ||
        t.kind === 'lever_off' ||
        t.kind === 'lever_on' ||
        t.kind === 'crate' ||
        t.kind === 'door_shortcut' ||
        t.kind === 'brazier_unlit' ||
        t.kind === 'cage_bars' ||
        t.kind === 'anvil' ||
        t.kind === 'stele' ||
        t.kind === 'altar_lakiratas' ||
        t.kind === 'altar_balthazar'
      ) {
        inspectTileAt(state, nx, ny, events);
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      const sealMsg = getSealedStairMessage(state, t.sector);
      if (sealMsg) {
        appendLog(state, 'danger', sealMsg);
        return { state, events };
      }

      if (!t.walkable && (t.kind === 'door_iron' || t.kind === 'door_wood')) {
        t.walkable = true;
        t.transparent = true;
        appendLog(state, 'info', 'Вы открыли дверь.');
        events.push({ type: 'SFX', sfx: 'door' });
        advanceWorldTurn(state, 50, events);
        return { state, events };
      }

      if (!t.walkable) return { state, events };

      // Snared in bear-trap: spend a turn wrenching free instead of moving!
      if (hasStatus(p.statuses, 'snared')) {
        removeStatus(p.statuses, 'snared');
        advanceSkillProgress(state, 'tactical_step', 1, events);
        appendLog(state, 'combat', 'Вы с усилием разжимаете зубья капкана и освобождаете ногу!');
        events.push({ type: 'SFX', sfx: 'equip' });
        advanceWorldTurn(state, 100, events);
        return { state, events };
      }

      // Opportunity hit if backing away from an alerted, non-telegraphing adjacent enemy!
      const adjRat = state.monsters.find(
        (m) =>
          m.alive &&
          !m.isDummy &&
          !m.isNpcSpar &&
          m.alerted &&
          !isMonsterHiddenFromPlayer(m) &&
          !m.telegraph &&
          manhattan(m.x, m.y, p.x, p.y) === 1
      );
      if (adjRat && manhattan(adjRat.x, adjRat.y, nx, ny) > 1 && !hasStatus(adjRat.statuses, 'paralysis') && !hasStatus(adjRat.statuses, 'off_balance')) {
        const oppVerb = adjRat.defId.includes('rat') ? 'кусает' : 'бьёт';
        const diff = DIFFICULTIES[state.difficulty];
        const oppMult = adjRat.isBoss ? diff.bossDmgMult : diff.ratDmgMult;
        appendLog(state, 'danger', `${adjRat.name} ${oppVerb} вас вдогонку!`);
        adjRat.telegraph = {
          kind: 'back_bite',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: Math.max(3, Math.round(MONSTERS[adjRat.defId]!.attack * oppMult * 0.7)),
          targetZone: 'leftLeg',
        };
        resolveMonsterAttack(state, adjRat, events);
        adjRat.telegraph = null;
        if (state.isDead) return { state, events };
      }

      // Advance tactical_step progress when dodging out of an active enemy telegraph!
      const dodgedTelegraph = state.monsters.some(
        (m) =>
          m.alive &&
          m.telegraph &&
          m.telegraph.targetX === p.x &&
          m.telegraph.targetY === p.y &&
          !(m.telegraph.targetX === nx && m.telegraph.targetY === ny)
      );
      if (dodgedTelegraph) {
        advanceSkillProgress(state, 'tactical_step', 1, events, `dodge:${state.turn}`);
      }

      // Move!
      p.x = nx;
      p.y = ny;
      p.telemetry.agiActions += 0.25;
      const isSand = t.kind === 'sand';
      events.push({ type: 'MOVE', x: nx, y: ny, sfx: isSand ? 'step_sand' : 'step_stone' });

      applyPostStepEffects(state, nx, ny, events);

      // Contextual micro-hint when standing adjacent to an armed disarmable trap
      outerTrapHint: for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const adj = getTile(state, nx + dx, ny + dy);
          if (adj && isDisarmableTrap(adj)) {
            showOnceHint(state, 'hint_trap_disarm', 'Рядом ловушка — нажмите [E], чтобы обезвредить');
            break outerTrapHint;
          }
        }
      }

      // Auto fire bow helper if player wants? No, shoot via dedicated command below!
      advanceWorldTurn(state, derived.moveCostTu, events);
      return { state, events };
    }

    case 'USE_WEAPON_SKILL': {
      if (hasStatus(p.statuses, 'paralysis')) {
    appendLog(state, 'danger', '[ ПАРАЛИЧ! ] Вы не можете стрелять и теряете ход.');
    advanceWorldTurn(state, 100, events);
    return { state, events };
  }
  if (hasStatus(p.statuses, 'disarmed')) {
        appendLog(state, 'danger', 'Вы обезоружены и не можете применить навык оружия!');
        return { state, events };
      }
      if (p.dive.active) {
        appendLog(state, 'info', 'Вы под водой! Выберите действие погружения.');
        return { state, events };
      }
      if (p.ainsharTrialActive) {
        resolveAinsharTrialTurn(state, 'block', events);
        return { state, events };
      }
      const wSkillId = getActiveWeaponSkillId(p);
      if (!wSkillId) {
        appendLog(state, 'info', 'У текущего оружия нет встроенного навыка.');
        return { state, events };
      }
      const wSkill = SKILLS[wSkillId];
      if (!wSkill) return { state, events };
      if (!p.skills[wSkillId]) {
        p.skills[wSkillId] = { status: 'unlocked', progress: wSkill.unlockGoal, mastery: 1, cooldown: 0 };
      }
      const sk = p.skills[wSkillId]!;
      if (sk.cooldown > 0) {
        appendLog(state, 'info', `Навык оружия «${wSkill.name}» перезаряжается (${sk.cooldown} х.).`);
        return { state, events };
      }
      if (p.mp < wSkill.manaCost) {
        appendLog(state, 'danger', `Недостаточно маны для «${wSkill.name}» (нужно ${wSkill.manaCost} MP).`);
        return { state, events };
      }
      const wStamCost = getStaminaCost(p, wSkill.staminaCost);
      if (wStamCost > 0 && p.stamina < wStamCost) {
        appendLog(state, 'danger', `Недостаточно выносливости для «${wSkill.name}» (нужно ${wStamCost} СТ).`);
        return { state, events };
      }
      const tx = cmd.targetX ?? p.x + p.facingX * 4;
      const ty = cmd.targetY ?? p.y + p.facingY * 4;
      const dir = normalizeDir(tx - p.x, ty - p.y);
      if (dir.dx === 0 && dir.dy === 0) return { state, events };
      p.facingX = dir.dx;
      p.facingY = dir.dy;
      p.mp -= wSkill.manaCost;
      if (wStamCost > 0) p.stamina -= wStamCost;
      sk.cooldown = wSkill.cooldownTurns;
      if (wSkillId === 'crimson_cleave' || wSkillId === 'heavy_sweep') p.telemetry.strActions += 2;
      else p.telemetry.intActions += 2;

      if (wSkillId === 'fireball') {
        state.projectiles.push({
          id: `pr_${state.nextUid++}`,
          kind: 'fireball',
          x: p.x,
          y: p.y,
          dx: dir.dx,
          dy: dir.dy,
          owner: 'player',
          damage: 14 + Math.round((derived.intelligence - 10) * 1.4),
          stepsPerTurn: 4,
          rangeLeft: 7,
          alive: true,
        });
        addMastery(state, 'fireball', 4, events);
        appendLog(state, 'skill', '[ Огненный шар ] Сгусток пламени срывается с посоха!');
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: tx, targetY: ty, text: 'cast' });
        events.push({ type: 'SFX', sfx: 'fire' });
      } else if (wSkillId === 'random_spirit_attack') {
        const effects: Array<NonNullable<ProjectileEntity['spiritEffect']>> = ['frost', 'drain', 'gust', 'sunder', 'disrupt'];
        const chosen = effects[rngInt(state.rngState, 0, effects.length - 1)]!;
        const intBonus = Math.max(0, derived.intelligence - 10);
        const dmg =
          chosen === 'frost'
            ? 11 + Math.round(intBonus * 0.8)
            : chosen === 'drain'
              ? 9 + Math.round(intBonus * 0.7)
              : chosen === 'sunder'
                ? 10 + Math.round(intBonus * 0.7)
                : chosen === 'gust'
                  ? 8 + Math.round(intBonus * 0.5)
                  : 9 + Math.round(intBonus * 0.5);
        state.projectiles.push({
          id: `pr_${state.nextUid++}`,
          kind: 'spirit_shard',
          x: p.x,
          y: p.y,
          dx: dir.dx,
          dy: dir.dy,
          owner: 'player',
          damage: dmg,
          stepsPerTurn: 5,
          rangeLeft: 7,
          alive: true,
          spiritEffect: chosen,
        });
        const effNames: Record<typeof chosen, string> = {
          frost: 'Морозный осколок',
          drain: 'Вытягивание души',
          gust: 'Толчок вихрем',
          sunder: 'Искры пробития',
          disrupt: 'Дуга помех',
        };
        appendLog(state, 'skill', `[ Жезл духов ] Вырывается «${effNames[chosen]}»!`);
        pushToast(state, `[ ${effNames[chosen].toUpperCase()} ]`, 'cyan');
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: tx, targetY: ty, text: 'cast' });
        events.push({ type: 'SFX', sfx: 'spirit_burst' });
      } else if (wSkillId === 'crimson_cleave') {
        const px = -dir.dy;
        const py = dir.dx;
        const arcCells = [
          { x: p.x + dir.dx, y: p.y + dir.dy },
          { x: p.x + dir.dx * 2, y: p.y + dir.dy * 2 },
          { x: p.x + dir.dx + px, y: p.y + dir.dy + py },
          { x: p.x + dir.dx - px, y: p.y + dir.dy - py },
        ];
        const uniqueCells = arcCells.filter(
          (pt, idx, arr) =>
            !(pt.x === p.x && pt.y === p.y) &&
            arr.findIndex((o) => o.x === pt.x && o.y === pt.y) === idx
        );
        const cleaveDmg = Math.round(derived.attackPower * 1.8);
        let hits = 0;
        let totalDealt = 0;
        for (const cell of uniqueCells) {
          const mon = getMonsterAt(state, cell.x, cell.y);
          if (!mon || !mon.alive) continue;
          const hpBefore = mon.hp;
          applyDamageToMonster(state, mon, cleaveDmg, {
            events,
            isClean: true,
            isCrit: true,
            label: 'Багровое рассечение',
          });
          totalDealt += Math.max(0, hpBefore - Math.max(0, mon.hp));
          if (mon.alive) {
            addOrRefreshStatus(mon.statuses, 'bleeding', 4, 1);
            addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
          }
          hits++;
        }
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: p.x + dir.dx * 2, targetY: p.y + dir.dy * 2, text: 'cleave' });
        events.push({ type: 'SFX', sfx: 'altar_pulse' });
        if (hits > 0) {
          const heal = Math.max(3, Math.round(totalDealt * 0.15));
          p.hp = Math.min(derived.maxHp, p.hp + heal);
          events.push({ type: 'HEAL', x: p.x, y: p.y, amount: heal, text: `+${heal} HP` });
          appendLog(
            state,
            'skill',
            `[ Багровое рассечение ] Задето целей: ${hits}, урон ${totalDealt}, похищено крови: +${heal} HP ([Кровотечение], [Потеря равновесия])!`
          );
          pushToast(state, `[ БАГРОВОЕ РАССЕЧЕНИЕ: +${heal} HP ]`, 'crimson');
        } else {
          appendLog(state, 'skill', '[ Багровое рассечение ] Багровая дуга рассекает воздух — рядом никого нет.');
        }
      } else if (wSkillId === 'heavy_sweep') {
        const px = -dir.dy;
        const py = dir.dx;
        const sweepCells = [
          { x: p.x + dir.dx, y: p.y + dir.dy },
          { x: p.x + dir.dx + px, y: p.y + dir.dy + py },
          { x: p.x + dir.dx - px, y: p.y + dir.dy - py },
        ];
        const uniqueCells = sweepCells.filter(
          (pt, idx, arr) =>
            !(pt.x === p.x && pt.y === p.y) &&
            arr.findIndex((o) => o.x === pt.x && o.y === pt.y) === idx
        );
        const sweepDmg = Math.round(derived.attackPower * 1.5);
        let hits = 0;
        for (const cell of uniqueCells) {
          const mon = getMonsterAt(state, cell.x, cell.y);
          if (!mon || !mon.alive) continue;
          breakOrcGuard(state, mon, events, 'Тяжёлый размах', 3);
          applyDamageToMonster(state, mon, sweepDmg, {
            events,
            isClean: true,
            isCrit: true,
            breaksGuard: true,
            extraArmorPierce: 5,
            label: 'Тяжёлый размах',
          });
          if (mon.alive) {
            knockbackMonster(state, mon, dir.dx, dir.dy, events, 'Тяжёлый размах');
          }
          hits++;
        }
        events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX: p.x + dir.dx, targetY: p.y + dir.dy, text: 'cleave' });
        events.push({ type: 'SFX', sfx: 'stomp_slam' });
        if (hits > 0) {
          appendLog(state, 'skill', `[ Тяжёлый размах ] Двуручный клинок сметает ${hits} ${hits === 1 ? 'цель' : 'цели'} с пробитием брони и отбрасыванием!`);
          pushToast(state, `[ ТЯЖЁЛЫЙ РАЗМАХ: ${hits} ЦЕЛИ ]`, 'gold');
        } else {
          appendLog(state, 'skill', '[ Тяжёлый размах ] Тяжёлый клинок рассекает пепельный воздух.');
        }
      }
      advanceWorldTurn(state, 100, events);
      return { state, events };
    }

    case 'CRAFT_RECIPE': {
      const recipe = BLACKSMITH_RECIPES.find((r) => r.id === cmd.recipeId);
      if (!recipe) return { state, events };
      const smith = state.npcs.find((n) => n.id === 'captive_blacksmith');
      const smithRescued = Boolean(smith?.flags.rescued || getOrCreateFloorProgress(p, 2).blacksmithRescued);
      const nearSmithOrAnvil =
        (smith && smith.visible && manhattan(p.x, p.y, smith.x, smith.y) <= 3) ||
        Boolean(getFloorDef(state.floor)?.landmarks.anvilPos && manhattan(p.x, p.y, getFloorDef(state.floor)!.landmarks.anvilPos!.x, getFloorDef(state.floor)!.landmarks.anvilPos!.y) <= 3);
      if (!smithRescued || !nearSmithOrAnvil) {
        appendLog(state, 'info', 'Сначала освободите Кузнеца и подойдите к наковальне.');
        return { state, events };
      }
      if (p.gold < recipe.goldCost) {
        appendLog(state, 'danger', `Недостаточно золота (нужно ${recipe.goldCost}G).`);
        return { state, events };
      }
      const hasPrimary = recipe.ingredients.every((ing) => countItemInInventory(p, ing.itemId) >= ing.count);
      const hasAlt = Boolean(
        recipe.altIngredients &&
          recipe.altIngredients.length > 0 &&
          recipe.altIngredients.every((ing) => countItemInInventory(p, ing.itemId) >= ing.count)
      );
      if (!hasPrimary && !hasAlt) {
        appendLog(state, 'danger', 'Не хватает трофеев для ковки этого предмета.');
        return { state, events };
      }
      const usedIngs = hasPrimary ? recipe.ingredients : recipe.altIngredients!;
      const outDef = ITEMS[recipe.outputItemId];
      const hasFreeSlot =
        p.inventory.some((s) => s === null) ||
        Boolean(outDef?.stackable && p.inventory.some((s) => s && s.itemId === recipe.outputItemId && s.count < outDef.maxStack));
      p.gold -= recipe.goldCost;
      for (const ing of usedIngs) {
        consumeItemById(p, ing.itemId, ing.count);
      }
      if (hasFreeSlot) addItemToInventory(state, recipe.outputItemId, recipe.outputCount);
      else giveItemOrDrop(state, recipe.outputItemId, recipe.outputCount);
      const outName = ITEMS[recipe.outputItemId]?.name ?? recipe.outputItemId;
      appendLog(state, 'system', `[ Выковано: ${outName} ×${recipe.outputCount} (${recipe.goldCost}G). ]`);
      pushToast(state, `[ ВЫКОВАНО: ${outName} ]`, 'gold');
      events.push({ type: 'SFX', sfx: 'anvil_clang' });
      return { state, events };
    }
  }
}

export function fireBowAt(state: GameState, targetX: number, targetY: number): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  if (state.isDead) return { state, events };
  const p = state.player;
  if (p.dive.active) {
    appendLog(state, 'info', 'Вы под водой — стрелять нельзя.');
    return { state, events };
  }
  if (p.ainsharTrialActive) {
    resolveAinsharTrialTurn(state, 'block', events);
    return { state, events };
  }
  if (hasStatus(p.statuses, 'paralysis')) {
    appendLog(state, 'danger', '[ ПАРАЛИЧ! ] Вы не можете стрелять и теряете ход.');
    advanceWorldTurn(state, 100, events);
    return { state, events };
  }
  if (hasStatus(p.statuses, 'disarmed')) {
    appendLog(state, 'danger', 'Вы обезоружены и не можете стрелять!');
    return { state, events };
  }
  const active = getActiveWeapon(p);
  if (!active || ITEMS[active.itemId]?.weaponKind !== 'bow') {
    appendLog(state, 'info', 'Возьмите лук в активный слот, чтобы выстрелить.');
    return { state, events };
  }
  const arrowSlot = findArrowSlot(p);
  if (!arrowSlot) {
    appendLog(state, 'danger', 'Нет стрел в инвентаре!');
    return { state, events };
  }

  const line = traceLine(p.x, p.y, targetX, targetY);
  if (line.length < 2) return { state, events };
  const dir = normalizeDir(targetX - p.x, targetY - p.y);
  if (dir.dx !== 0 || dir.dy !== 0) {
    p.facingX = dir.dx;
    p.facingY = dir.dy;
  }
  const arrowItem = ITEMS[arrowSlot.item.itemId]!;
  consumeItemFromInventory(p, arrowSlot.index, 1);
  advanceSkillProgress(state, 'archery', 1, events);
  p.telemetry.agiActions += 2;

  const kind: ProjectileEntity['kind'] =
    arrowItem.arrowType === 'poison'
      ? 'arrow_poison'
      : arrowItem.arrowType === 'paralysis'
        ? 'arrow_paralysis'
        : 'arrow_regular';

  const archeryBonus = isSkillUnlocked(p, 'archery') ? 2 + Math.floor((p.skills.archery?.mastery ?? 0) / 35) : 0;
  state.projectiles.push({
    id: `pr_${state.nextUid++}`,
    kind,
    x: p.x,
    y: p.y,
    dx: dir.dx,
    dy: dir.dy,
    owner: 'player',
    damage: Math.max(4, getPlayerDerived(state).attackPower + arrowItem.attackBonus + archeryBonus),
    stepsPerTurn: 4,
    rangeLeft: 8,
    alive: true,
  });
  appendLog(state, 'combat', `Вы выпускаете ${arrowItem.name}!`);
  events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX, targetY, text: 'bow' });
  events.push({ type: 'SFX', sfx: 'bow_twang' });
  advanceWorldTurn(state, 100, events);
  return { state, events };
}

export function fireBowSpecificArrow(
  state: GameState,
  arrowItemId: 'arrow_regular' | 'arrow_poison' | 'arrow_paralysis',
  targetX: number,
  targetY: number
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const p = state.player;
  if (countItemInInventory(p, arrowItemId) <= 0) {
    appendLog(state, 'danger', `Нет стрел: ${ITEMS[arrowItemId]?.name}.`);
    return { state, events };
  }
  consumeItemById(p, arrowItemId, 1);
  const dir = normalizeDir(targetX - p.x, targetY - p.y);
  if (dir.dx !== 0 || dir.dy !== 0) {
    p.facingX = dir.dx;
    p.facingY = dir.dy;
  }
  advanceSkillProgress(state, 'archery', 1, events);
  const kind: ProjectileEntity['kind'] =
    arrowItemId === 'arrow_poison'
      ? 'arrow_poison'
      : arrowItemId === 'arrow_paralysis'
        ? 'arrow_paralysis'
        : 'arrow_regular';
  state.projectiles.push({
    id: `pr_${state.nextUid++}`,
    kind,
    x: p.x,
    y: p.y,
    dx: dir.dx,
    dy: dir.dy,
    owner: 'player',
    damage: Math.max(5, computeDerivedStats(p).attackPower + (ITEMS[arrowItemId]?.attackBonus ?? 1)),
    stepsPerTurn: 4,
    rangeLeft: 8,
    alive: true,
  });
  events.push({ type: 'ATTACK', x: p.x, y: p.y, targetX, targetY, text: 'bow' });
  events.push({ type: 'SFX', sfx: 'bow_twang' });
  advanceWorldTurn(state, 100, events);
  return { state, events };
}
