import { DIFFICULTIES } from '../../content/difficulty.ts';
import { getFloorDef } from '../../content/floors/index.ts';
import { ITEMS } from '../../content/items.ts';
import { MONSTERS } from '../../content/monsters.ts';
import { SKILLS } from '../../content/skills.ts';
import type {
  BodyZone,
  CharacterAppearance,
  DifficultyId,
  GameEvent,
  GameState,
  NpcEntity,
  PlayerCommand,
} from '../types/index.ts';
import { BODY_ZONES, damageBodyZone, fullyRestoreBody, isLegInjured, totalBleedingTurns } from '../combat/anatomy.ts';
import { addItemToInventory, consumeItemFromInventory, findArrowSlot } from '../combat/inventory.ts';
import {
  computeDerivedStats,
  getActiveWeapon,
  getActiveWeaponSkillId,
  getTitleBossDamageBonus,
  isSkillUnlocked,
} from '../combat/stats.ts';
import { addOrRefreshStatus, hasStatus, removeStatus } from '../combat/statuses.ts';
import { createNewGame, dispatch, getOrCreateFloorProgress, openNpcDialogue, resolveAinsharTrialTurn } from '../engine/engine.ts';
import { rngChance, rngInt } from '../engine/rng.ts';
import { syncCommunityUnlocks } from '../narrative/community.ts';
import { grantExp } from '../progression/leveling.ts';
import { advanceSkillProgress, appendLog, grantTitle, pushToast, syncStaffSkill } from '../progression/skillEngine.ts';
import { recomputeFov } from '../world/fov.ts';
import { isSafeZoneSector } from '../world/grid.ts';
import {
  createRtEnemyFromCore,
  RT_BOSS_HP_MULT,
  RT_ENEMY_HP_MULT,
  spawnCoreAndRtRat,
  spawnEnemiesFromCore,
  stepEnemies,
  stepTelegraphs,
  type RtAiCallbacks,
} from './ai.ts';
import {
  angleDiff,
  circleInCone,
  clamp,
  dist,
  isTileSolid,
  isWorldTileSafe,
  moveCircleSlide,
  snapToWalkable,
} from './collision.ts';
import {
  createRtId,
  getWeaponAnimStyle,
  RT_FIXED_DT_MAX,
  type RealtimeInput,
  type RealtimeState,
  type RtEnemy,
  type RtEvent,
  type RtHudSkillSlot,
  type RtInteractPrompt,
  type RtPlayer,
  type RtProjectile,
  type RtProjectileKind,
  type RtSlashArc,
  type RtTrapRuntime,
} from './types.ts';

function createInitialRtPlayer(core: GameState): RtPlayer {
  const start = snapToWalkable(core, core.player.x + 0.5, core.player.y + 0.5, 0.34);
  return {
    x: start.x,
    y: start.y,
    vx: 0,
    vy: 0,
    knockVx: 0,
    knockVy: 0,
    radius: 0.32,
    aimAngle: 0,
    facingRight: true,
    walkPhase: 0,
    walking: false,

    comboStep: 0,
    comboResetTimer: 0,
    attackCooldown: 0,
    attackCooldownMax: 0.3,
    swingTimer: 0,
    swingDuration: 0.22,
    swingAngle: 0,
    swingStyle: 'unarmed',
    swingFlip: false,

    heavyCooldown: 0,
    heavyCooldownMax: 2.6,
    weaponSkillCooldown: 0,
    weaponSkillCooldownMax: 3.5,
    observeCooldown: 0,
    observeCooldownMax: 4.0,
    observeActiveTimer: 0,

    dashCharges: 2,
    dashMaxCharges: 2,
    dashRegenTimer: 0,
    dashRegenDuration: 1.45,
    dashTimer: 0,
    dashDuration: 0.19,
    dashDirX: 1,
    dashDirY: 0,
    dashCooldown: 0,
    iFrames: 0,

    blockHeld: false,
    parryWindow: 0,
    parryCooldown: 0,
    staggerTimer: 0,
    hitFlash: 0,
    hurtIFrames: 0,
    snareTimer: 0,
    slowTimer: 0,
    buffBreathlessTimer: 0,
    buffDeflectTimer: 0,
    buffUnyieldingTimer: 0,
    buffCounterTimer: 0,
    buffPowerTimer: 0,

    disarmTargetKey: null,
    disarmProgress: 0,
    disarmDuration: 1.6,

    skillCooldowns: {},
    skillCooldownMax: {},

    outOfCombatTimer: 5,
    lastStepSfxTimer: 0,
    stepSide: 1,
    springHealTimer: 0,
    hungerTimer: 0,
    bleedTimer: 0,
    burnTimer: 0,
    poisonTimer: 0,
    fovRefreshTimer: 0,
    staminaRegenDelay: 0,

    bufferAttack: 0,
    bufferHeavy: 0,
    bufferDash: 0,
    bufferBlock: 0,
  };
}

function initTrapsFromCore(rt: RealtimeState): void {
  const traps: Record<string, RtTrapRuntime> = {};
  for (let ty = 0; ty < rt.core.height; ty++) {
    for (let tx = 0; tx < rt.core.width; tx++) {
      const t = rt.core.tiles[ty]?.[tx];
      if (!t || t.trapDisarmed) continue;
      if (
        t.kind === 'spike_trap' ||
        t.kind === 'poison_vent' ||
        t.kind === 'flame_jet' ||
        t.kind === 'snare_trap' ||
        t.kind === 'pressure_plate'
      ) {
        const key = `${tx},${ty}`;
        traps[key] = {
          key,
          tx,
          ty,
          kind: t.kind,
          phase: 'idle',
          timer: 0,
          cycleOffset: ((tx * 37 + ty * 19) % 30) / 10,
          firedForStep: false,
        };
      }
    }
  }
  rt.traps = traps;
}

function getDerived(rt: RealtimeState) {
  return computeDerivedStats(rt.core.player);
}

function syncCachedStats(rt: RealtimeState): void {
  const d = getDerived(rt);
  rt.playerMaxHpCached = d.maxHp;
  rt.playerMaxMpCached = d.maxMp;
  rt.playerMaxStCached = d.maxStamina;
  rt.core.player.hp = clamp(rt.core.player.hp, 0, d.maxHp);
  rt.core.player.mp = clamp(rt.core.player.mp, 0, d.maxMp);
  rt.core.player.stamina = clamp(rt.core.player.stamina, 0, d.maxStamina);
}

function addFloatingText(rt: RealtimeState, x: number, y: number, text: string, color: string, scale = 1): void {
  rt.floatingTexts.push({
    x,
    y,
    vy: -1.45,
    text,
    color,
    life: 0.9,
    maxLife: 0.9,
    scale,
  });
  if (rt.floatingTexts.length > 48) rt.floatingTexts.shift();
}

function addParticles(
  rt: RealtimeState,
  x: number,
  y: number,
  color: string,
  count: number,
  speed = 2.6,
  gravity = 0
): void {
  for (let i = 0; i < count; i++) {
    const a = rngInt(rt.core.rngState, 0, 359) * (Math.PI / 180);
    const spd = speed * (0.35 + rngInt(rt.core.rngState, 0, 100) / 120);
    const life = 0.24 + rngInt(rt.core.rngState, 0, 32) / 100;
    rt.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      color,
      size: 2 + rngInt(rt.core.rngState, 0, 2),
      life,
      maxLife: life,
      gravity,
    });
  }
  if (rt.particles.length > 160) rt.particles.splice(0, rt.particles.length - 160);
}

function addSlashArc(rt: RealtimeState, arc: Omit<RtSlashArc, 'id'>): void {
  rt.slashArcs.push({ ...arc, id: createRtId(rt, 'arc') });
  if (rt.slashArcs.length > 24) rt.slashArcs.shift();
}

function addCallout(rt: RealtimeState, text: string, color: string, ttl = 1.4): void {
  rt.recentCallouts.push({ id: rt.nextRtId++, text, color, ttl });
  if (rt.recentCallouts.length > 4) rt.recentCallouts.shift();
}

function addShake(rt: RealtimeState, intensity: number, duration: number): void {
  if (intensity >= rt.shakeIntensity || duration > rt.shakeTime) {
    rt.shakeIntensity = Math.max(rt.shakeIntensity, intensity);
    rt.shakeTime = Math.max(rt.shakeTime, duration);
  }
}

function addHitstop(rt: RealtimeState, duration: number): void {
  rt.hitstopTimer = Math.max(rt.hitstopTimer, duration);
}

function setScreenFlash(rt: RealtimeState, color: string, alpha: number): void {
  rt.screenFlashColor = color;
  rt.screenFlashAlpha = Math.max(rt.screenFlashAlpha, alpha);
}

function pushCoreToRt(rt: RealtimeState, coreEvents: GameEvent[]): RtEvent[] {
  return coreEvents.map((ev) => ({ ...ev }));
}

function syncAinsharTrial(rt: RealtimeState, events: RtEvent[]): void {
  if (rt.core.player.ainsharTrialActive && !rt.ainsharTrialActive) {
    rt.ainsharTrialActive = true;
    rt.ainsharTrialTimer = 1.8;
    const p = rt.player;
    rt.telegraphs.push({
      id: createRtId(rt, 'tg_ainshar'),
      sourceId: 'ainshar',
      owner: 'ainshar',
      shape: 'ainshar_beam',
      x: p.x,
      y: p.y,
      angle: 0,
      radius: 2.35,
      elapsed: 0,
      duration: 1.8,
      damage: 35211,
      label: '35 211!',
      color: 'gold',
      resolved: false,
      effectTag: 'ainshar_trial',
    });
    addCallout(rt, 'ПАРИРУЙ [SHIFT] ИЛИ [F]!', '#ffd866', 1.8);
    addShake(rt, 6, 0.35);
    events.push({ type: 'BOSS_PHASE', x: Math.floor(p.x), y: Math.floor(p.y), text: '35 211!', sfx: 'boss_roar' });
  } else if (!rt.core.player.ainsharTrialActive && rt.ainsharTrialActive) {
    rt.ainsharTrialActive = false;
    rt.ainsharTrialTimer = 0;
    for (let i = rt.telegraphs.length - 1; i >= 0; i--) {
      if (rt.telegraphs[i]!.effectTag === 'ainshar_trial') rt.telegraphs.splice(i, 1);
    }
  }
}

function resolveRealtimeAinsharTrial(rt: RealtimeState, events: RtEvent[]): void {
  if (!rt.ainsharTrialActive && !rt.core.player.ainsharTrialActive) return;
  const p = rt.player;
  const cp = rt.core.player;
  rt.ainsharTrialActive = false;
  rt.ainsharTrialTimer = 0;

  const passedDeflect = p.buffDeflectTimer > 0 || hasStatus(cp.statuses, 'deflection_ready');
  const passedBlock = p.blockHeld || p.parryWindow > 0 || hasStatus(cp.statuses, 'active_block');
  const passedObserve = p.observeActiveTimer > 0;

  const action: 'block' | 'observe' | 'deflect' | 'flee' = passedDeflect
    ? 'deflect'
    : passedBlock
      ? 'block'
      : passedObserve
        ? 'observe'
        : 'flee';

  const coreEvents: GameEvent[] = [];
  resolveAinsharTrialTurn(rt.core, action, coreEvents);
  events.push(...pushCoreToRt(rt, coreEvents));

  if (action !== 'flee') {
    setScreenFlash(rt, '#ffd966', 0.42);
    addShake(rt, 9, 0.4);
    addHitstop(rt, 0.08);
    addCallout(rt, 'ДОСТОИН!', '#ffe066', 2.2);
    addFloatingText(rt, p.x, p.y - 1.0, '35 211 → 0!', '#ffe066', 1.35);
    addParticles(rt, p.x, p.y, '#ffd15c', 26, 4.8);
    rt.totalParries += 1;
    events.push({ type: 'DEFLECT', worldX: p.x, worldY: p.y, text: 'ДОСТОИН!', sfx: 'parry_clang' });
  } else {
    setScreenFlash(rt, '#ff3b4a', 0.3);
    addShake(rt, 6, 0.3);
    addCallout(rt, 'ИСПЫТАНИЕ ПРОВАЛЕНО', '#ff6470', 2.0);
    addFloatingText(rt, p.x, p.y - 1.0, 'НЕ УСТОЯЛ', '#ff6470', 1.2);
  }
  syncCachedStats(rt);
}

function killPlayerRt(rt: RealtimeState, cause: string, events: RtEvent[]): void {
  rt.core.player.hp = 0;
  rt.core.isDead = true;
  rt.core.deathCause = cause;
  rt.core.activeDialogue = null;
  rt.core.activeShopNpcId = null;
  setScreenFlash(rt, '#a81220', 0.55);
  addShake(rt, 10, 0.45);
  appendLog(rt.core, 'danger', `[ ВЫ ПОГИБЛИ: ${cause} ] Прогресс забега утрачен навсегда.`);
  pushToast(rt.core, '[ ПОРАЖЕНИЕ ]', 'crimson');
  events.push({ type: 'PLAYER_DEATH', text: cause, sfx: 'death', worldX: rt.player.x, worldY: rt.player.y });
}

function triggerPerfectDodge(rt: RealtimeState, events: RtEvent[]): void {
  const p = rt.player;
  if (p.hurtIFrames > 0) return; // gate per swing/volley so one wave grants 1 clean reward
  p.hurtIFrames = 0.25;
  const maxSt = rt.playerMaxStCached || 90;
  rt.core.player.stamina = Math.min(maxSt, rt.core.player.stamina + 8);
  rt.core.player.telemetry.arrowsCaughtOrDodged += 1;
  rt.totalDodges += 1;
  addFloatingText(rt, p.x, p.y - 0.9, '+8 СТ', '#59e8ff', 0.95);
  addCallout(rt, 'УКЛОНЕНИЕ!', '#59e8ff', 1.15);
  addParticles(rt, p.x, p.y, '#59e8ff', 10, 3.0);
  setScreenFlash(rt, '#59e8ff', 0.14);
  advanceSkillProgress(rt.core, 'enhanced_sensation', 1, events, 'rt_dodge');
  advanceSkillProgress(rt.core, 'tactical_step', 1, events, 'rt_dodge');
  events.push({ type: 'SFX', sfx: 'perfect_dodge', worldX: p.x, worldY: p.y });
}

function damagePlayerRt(
  rt: RealtimeState,
  rawDmg: number,
  sourceLabel: string,
  opts: {
    events: RtEvent[];
    knockX?: number;
    knockY?: number;
    attacker?: RtEnemy;
    canParry?: boolean;
    guardBreak?: boolean;
    poisonChance?: number;
    feverChance?: number;
    bleedChance?: number;
    zoneHint?: BodyZone;
    nonLethal?: boolean;
  }
): void {
  const p = rt.player;
  const cp = rt.core.player;
  if (rt.core.isDead || rawDmg <= 0) return;

  // Dash i-frames -> Perfect Dodge!
  if (p.iFrames > 0) {
    triggerPerfectDodge(rt, opts.events);
    return;
  }

  // Brief post-hit invulnerability
  if (p.hurtIFrames > 0) return;

  // Deflection active aura!
  if (p.buffDeflectTimer > 0 && opts.canParry !== false) {
    p.buffDeflectTimer = 0;
    rt.totalParries += 1;
    setScreenFlash(rt, '#ffe066', 0.25);
    addHitstop(rt, 0.058);
    addShake(rt, 5.5, 0.2);
    addCallout(rt, 'ОТКЛОНЕНИЕ!', '#ffe066', 1.25);
    addParticles(rt, p.x, p.y, '#ffe066', 14, 3.5);
    if (opts.attacker && opts.attacker.alive && !opts.attacker.isDummy) {
      opts.attacker.stunTimer = Math.max(opts.attacker.stunTimer, 1.5);
      opts.attacker.offBalanceTimer = 2.6;
    }
    advanceSkillProgress(rt.core, 'deflection', 1, opts.events, opts.attacker ? `enemy:${opts.attacker.defId}` : 'general');
    opts.events.push({ type: 'DEFLECT', worldX: p.x, worldY: p.y, text: 'ОТКЛОНЕНО', sfx: 'parry_clang' });
    return;
  }

  // Shift Perfect Parry!
  if (opts.canParry !== false && p.parryWindow > 0) {
    p.parryWindow = 0;
    p.hurtIFrames = 0.22;
    rt.totalParries += 1;
    cp.telemetry.blocksSucceeded += 1;
    cp.telemetry.counterCombos += 1;
    setScreenFlash(rt, '#ffd966', 0.3);
    addHitstop(rt, 0.058);
    addShake(rt, 6.0, 0.22);
    addCallout(rt, 'ПАРИРОВАНИЕ!', '#ffd966', 1.35);
    addFloatingText(rt, p.x, p.y - 0.9, 'ПАРИРОВАНИЕ!', '#ffd966', 1.15);
    addParticles(rt, p.x, p.y, '#ffe680', 16, 4.0);
    addSlashArc(rt, {
      x: p.x,
      y: p.y,
      angle: p.aimAngle,
      arcRad: 2.2,
      radius: 1.05,
      life: 0.22,
      maxLife: 0.22,
      color: '#ffd966',
      coreColor: '#ffffff',
      style: 'parry',
      flip: false,
      comboStep: 2,
    });
    if (opts.attacker && opts.attacker.alive && !opts.attacker.isDummy) {
      opts.attacker.stunTimer = Math.max(opts.attacker.stunTimer, 1.8);
      opts.attacker.offBalanceTimer = 3.0;
      const ka = Math.atan2(opts.attacker.y - p.y, opts.attacker.x - p.x);
      opts.attacker.knockVx += Math.cos(ka) * 5.0;
      opts.attacker.knockVy += Math.sin(ka) * 5.0;
      addFloatingText(rt, opts.attacker.x, opts.attacker.y - 0.85, 'ОГЛУШЁН!', '#ffe066', 0.95);
    }
    const skSrc = opts.attacker ? (opts.attacker.isBoss ? `boss:${opts.attacker.defId}` : `enemy:${opts.attacker.defId}`) : 'general';
    advanceSkillProgress(rt.core, 'block', 1, opts.events, skSrc);
    advanceSkillProgress(rt.core, 'counter', 1, opts.events, skSrc);
    advanceSkillProgress(rt.core, 'deflection', 1, opts.events, skSrc);
    opts.events.push({ type: 'BLOCK', worldX: p.x, worldY: p.y, text: 'ПАРИРОВАНИЕ!', sfx: 'parry_clang' });
    return;
  }

  const derived = getDerived(rt);
  let dmg = rawDmg;

  // Endurance invuln
  if (hasStatus(cp.statuses, 'endurance_invuln')) {
    addFloatingText(rt, p.x, p.y - 0.8, '0', '#70f2ff', 1.0);
    return;
  }

  // Active Block reduces damage by 60%
  if (p.blockHeld && opts.canParry !== false) {
    dmg = Math.max(1, Math.round(dmg * 0.4));
    cp.stamina = Math.max(0, cp.stamina - 8);
    p.staminaRegenDelay = 0.5;
    cp.telemetry.blocksSucceeded += 1;
    addFloatingText(rt, p.x, p.y - 0.75, 'БЛОК', '#7fd4ff', 0.9);
    const skSrc = opts.attacker ? `enemy:${opts.attacker.defId}` : 'general';
    advanceSkillProgress(rt.core, 'block', 1, opts.events, skSrc);
    opts.events.push({ type: 'BLOCK_IMPACT', worldX: p.x, worldY: p.y, sfx: 'shield_clang' });
  }

  // Armor defense mitigation
  dmg = Math.max(1, dmg - Math.round(derived.defense * 0.45));

  // Endurance death rescue
  if (dmg >= cp.hp && !opts.nonLethal && isSkillUnlocked(cp, 'endurance') && cp.enduranceCooldown <= 0) {
    cp.hp = 1;
    cp.enduranceCooldown = SKILLS.endurance!.cooldownTurns;
    addOrRefreshStatus(cp.statuses, 'endurance_invuln', 2, 1);
    p.hurtIFrames = 1.0;
    addCallout(rt, 'СТОЙКОСТЬ!', '#ffd966', 1.8);
    addFloatingText(rt, p.x, p.y - 0.95, '1 HP!', '#ffd966', 1.3);
    appendLog(rt.core, 'skill', '[ СТОЙКОСТЬ! ] Смертельный удар оставляет вас на 1 HP!');
    opts.events.push({ type: 'ENDURANCE', worldX: p.x, worldY: p.y, sfx: 'skill' });
    return;
  }

  // Threshold of death rescue (1x per floor)
  const fp1 = getOrCreateFloorProgress(cp, 1);
  if (dmg >= cp.hp && !opts.nonLethal && isSkillUnlocked(cp, 'threshold_of_death') && !fp1.thresholdRescueUsed) {
    fp1.thresholdRescueUsed = true;
    cp.hp = 1;
    p.hurtIFrames = 1.0;
    addCallout(rt, 'ПОРОГ СМЕРТИ!', '#ffd966', 1.8);
    appendLog(rt.core, 'skill', '[ НА ПОРОГЕ СМЕРТИ! ] Вы выживаете на 1 HP!');
    opts.events.push({ type: 'ENDURANCE', worldX: p.x, worldY: p.y, sfx: 'skill' });
    return;
  }

  // Apply damage
  cp.hp = opts.nonLethal ? Math.max(1, cp.hp - dmg) : Math.max(0, cp.hp - dmg);
  p.hitFlash = 0.2;
  p.hurtIFrames = 0.34;
  p.outOfCombatTimer = 0;

  if (opts.knockX) p.knockVx += opts.knockX;
  if (opts.knockY) p.knockVy += opts.knockY;

  // Pain & body zone injury
  const painMult = p.buffUnyieldingTimer > 0 ? 0.25 : 1.0;
  cp.pain = Math.min(100, cp.pain + Math.round(dmg * 0.45 * painMult));
  const zone: BodyZone = opts.zoneHint ?? BODY_ZONES[rngInt(rt.core.rngState, 0, BODY_ZONES.length - 1)]!;
  const bleedTurns = opts.bleedChance && rngChance(rt.core.rngState, opts.bleedChance) ? 3 : 0;
  damageBodyZone(cp, zone, Math.max(3, Math.round(dmg * 0.65)), bleedTurns, Math.round(dmg * 0.35));

  if (opts.poisonChance && rngChance(rt.core.rngState, opts.poisonChance)) {
    const disRes = isSkillUnlocked(cp, 'disease_resistance');
    addOrRefreshStatus(cp.statuses, 'poison', disRes ? 3 : 6, 1);
    p.poisonTimer = Math.max(p.poisonTimer, disRes ? 3.5 : 6.0);
  }
  if (opts.feverChance && rngChance(rt.core.rngState, opts.feverChance)) {
    addOrRefreshStatus(cp.statuses, 'rat_fever', 24, 1);
  }
  if (bleedTurns > 0) {
    p.bleedTimer = Math.max(p.bleedTimer, 4.5);
  }

  setScreenFlash(rt, '#ff2e3d', 0.28);
  addShake(rt, Math.min(8, 2.5 + dmg * 0.22), 0.22);
  addHitstop(rt, Math.min(0.055, 0.025 + dmg * 0.001));
  addFloatingText(rt, p.x, p.y - 0.72, `-${dmg}`, '#ff5c6c', dmg >= 14 ? 1.2 : 1.0);
  addParticles(rt, p.x, p.y, '#c92434', 8, 2.8, 2.0);
  appendLog(rt.core, 'damage', `${sourceLabel} наносит вам ${dmg} урона!`);
  opts.events.push({
    type: 'DAMAGE',
    entityId: 'player',
    worldX: p.x,
    worldY: p.y,
    amount: dmg,
    sfx: 'hit_player',
  });

  if (cp.hp <= 0 && !opts.nonLethal) {
    killPlayerRt(rt, `Сражён: ${sourceLabel}`, opts.events);
  }
}

function handleEnemyKilled(rt: RealtimeState, enemy: RtEnemy, events: RtEvent[]): void {
  if (!enemy.alive) return;
  enemy.alive = false;
  enemy.hp = 0;
  enemy.activeTelegraphId = null;
  for (let i = rt.telegraphs.length - 1; i >= 0; i--) {
    if (rt.telegraphs[i]!.sourceId === enemy.id) rt.telegraphs.splice(i, 1);
  }

  const coreMon = rt.core.monsters.find((m) => m.id === enemy.id);
  if (coreMon) {
    coreMon.alive = false;
    coreMon.hp = 0;
    coreMon.telegraph = null;
  }

  rt.totalKills += 1;
  const cp = rt.core.player;
  const def = MONSTERS[enemy.defId];
  addParticles(rt, enemy.x, enemy.y, enemy.isBoss ? '#ffd060' : '#a81e2c', enemy.isBoss ? 36 : 14, enemy.isBoss ? 5.2 : 3.2, 2.5);
  addShake(rt, enemy.isBoss ? 11 : 3.5, enemy.isBoss ? 0.5 : 0.14);
  addHitstop(rt, enemy.isBoss ? 0.09 : 0.032);
  events.push({
    type: 'SFX',
    sfx: enemy.isBoss ? 'boss_roar' : 'rat_death',
    worldX: enemy.x,
    worldY: enemy.y,
  });

  if (!def) return;

  // Gold & EXP
  let gold = rngInt(rt.core.rngState, def.goldMin, def.goldMax);
  let exp = def.expReward;
  const scorched = enemy.bombHitsTaken > 0 || enemy.lastDamagedByFire;
  const fledArena = Boolean(cp.bossArenaLeft);

  if (enemy.isBoss) {
    const tier: 'clean' | 'singed' | 'charred' =
      enemy.bombHitsTaken >= 2 ? 'charred' : scorched ? 'singed' : 'clean';
    if (tier === 'charred') {
      gold = Math.round(gold * 0.35);
      exp = Math.round(exp * 0.45);
    } else if (tier === 'singed' || fledArena) {
      gold = Math.round(gold * 0.65);
      exp = Math.round(exp * 0.7);
    }
    cp.bossDefeated = true;
    cp.bossScorchTier = tier;
    const fp1 = getOrCreateFloorProgress(cp, 1);
    fp1.bossDefeated = true;
    fp1.bossScorchTier = tier;

    if (tier === 'clean' && !fledArena) {
      addItemToInventory(rt.core, 'random_stat_potion', 1);
      const diff = DIFFICULTIES[rt.core.difficulty];
      if (diff.allowSupremeSoloRewards || cp.secretRoomDiscovered) {
        addItemToInventory(rt.core, 'designated_stat_potion', diff.allowSupremeSoloRewards ? 2 : 1);
      }
      grantTitle(rt.core, 'clean_hunter', events);
      appendLog(rt.core, 'system', '[ ПОБЕДА! ] Гигантская крыса повержена чисто! Путь к лестнице справа открыт.');
      pushToast(rt.core, '[ ЧИСТАЯ ПОБЕДА НАД БОССОМ! ]', 'gold');
      addCallout(rt, 'ЧИСТАЯ ПОБЕДА!', '#ffd966', 2.8);
    } else {
      if (!fledArena) addItemToInventory(rt.core, 'random_stat_potion', 1);
      appendLog(rt.core, 'system', '[ БОСС ПОВЕРЖЕН ] Лестница на спуск теперь открыта.');
      pushToast(rt.core, '[ БОСС ПОВЕРЖЕН! ]', 'gold');
      addCallout(rt, 'БОСС ПОВЕРЖЕН!', '#ffb866', 2.6);
    }

    // Surviving boss adds flee/die cleanly
    for (const add of rt.enemies) {
      if (add.alive && add.isBossAdd) {
        add.alive = false;
        const cAdd = rt.core.monsters.find((m) => m.id === add.id);
        if (cAdd) cAdd.alive = false;
        addParticles(rt, add.x, add.y, '#998877', 8, 2.2);
      }
    }
    syncCommunityUnlocks(rt.core);
    rt.activeBossId = null;
  }

  cp.gold += gold;
  if (gold > 0) addFloatingText(rt, enemy.x, enemy.y - 0.55, `+${gold}G`, '#ffd966', 0.92);

  // Heal small HP on kill
  if (def.hpOnKill > 0) {
    cp.hp = Math.min(rt.playerMaxHpCached, cp.hp + def.hpOnKill);
  }

  // Telemetry & skill tracking
  if (enemy.isRat) {
    cp.telemetry.ratKills += 1;
    if (!scorched) cp.telemetry.cleanKills += 1;
  }

  // Drops straight into inventory (or floor lootDrop if full!)
  const quality = enemy.isBoss
    ? scorched
      ? rngInt(rt.core.rngState, 25, 48)
      : rngInt(rt.core.rngState, 80, 96)
    : scorched
      ? rngInt(rt.core.rngState, 20, 45)
      : rngInt(rt.core.rngState, 60, 92);

  for (const dropDef of def.drops) {
    if (!rngChance(rt.core.rngState, dropDef.chance)) continue;
    const count = rngInt(rt.core.rngState, dropDef.minCount, dropDef.maxCount);
    const res = addItemToInventory(rt.core, dropDef.itemId, count, dropDef.usesQuality ? quality : undefined);
    if (res.leftover > 0) {
      rt.core.lootDrops.push({
        id: `drop_${rt.core.nextUid++}`,
        x: Math.floor(enemy.x),
        y: Math.floor(enemy.y),
        items: [
          {
            uid: `it_${rt.core.nextUid++}`,
            itemId: dropDef.itemId,
            count: res.leftover,
            quality: dropDef.usesQuality ? quality : undefined,
          },
        ],
        gold: 0,
      });
    }
    if (dropDef.itemId === 'big_rat_hide' && quality >= 75) {
      cp.hasHighQualityHide = true;
    }
  }

  // EXP & adaptive level-up
  const coreEvents: GameEvent[] = [];
  grantExp(rt.core, exp, coreEvents);
  events.push(...pushCoreToRt(rt, coreEvents));
  syncCachedStats(rt);
  appendLog(rt.core, 'combat', `${enemy.name} повержена (+${gold}G, +${exp} опыта).`);
}

function damageEnemyRt(
  rt: RealtimeState,
  enemy: RtEnemy,
  rawDmg: number,
  opts: {
    events: RtEvent[];
    srcX: number;
    srcY: number;
    knockback?: number;
    crit?: boolean;
    guardBreaker?: boolean;
    isFire?: boolean;
    isBomb?: boolean;
    isStaffFire?: boolean;
    poison?: boolean;
    bleed?: boolean;
    stun?: number;
    labelColor?: string;
  }
): number {
  if (!enemy.alive) return 0;

  let dmg = rawDmg;
  if (enemy.offBalanceTimer > 0) dmg = Math.round(dmg * 1.25);
  if (enemy.isBoss) {
    const bonus = getTitleBossDamageBonus(rt.core.player);
    if (bonus > 0) dmg = Math.round(dmg * (1 + bonus));
  }

  // Armored Rat directional frontal shell!
  if (enemy.defId === 'armored_rat' && enemy.armorBrokenTimer <= 0) {
    const hitFromAngle = Math.atan2(opts.srcY - enemy.y, opts.srcX - enemy.x);
    const frontHit = angleDiff(hitFromAngle, enemy.facingAngle) <= Math.PI / 3; // 120° frontal cone
    if (frontHit) {
      if (opts.guardBreaker) {
        enemy.armorBrokenTimer = 4.5;
        enemy.staggerTimer = Math.max(enemy.staggerTimer, 0.7);
        enemy.offBalanceTimer = Math.max(enemy.offBalanceTimer, 4.5);
        addShake(rt, 7.5, 0.28);
        addHitstop(rt, 0.055);
        setScreenFlash(rt, '#ffd15c', 0.18);
        addCallout(rt, 'ПАНЦИРЬ СЛОМАН!', '#ffd15c', 1.6);
        addFloatingText(rt, enemy.x, enemy.y - enemy.radius - 0.75, 'ПРОЛОМ!', '#ffe066', 1.28);
        addParticles(rt, enemy.x, enemy.y, '#ffd86b', 20, 4.2, 1.6);
        opts.events.push({ type: 'SFX', sfx: 'guard_break', worldX: enemy.x, worldY: enemy.y });
      } else {
        dmg = Math.max(1, Math.round(dmg * 0.45));
        addFloatingText(rt, enemy.x, enemy.y - enemy.radius - 0.55, 'ПАНЦИРЬ', '#b7c4d0', 0.85);
        opts.events.push({ type: 'SFX', sfx: 'shield_clang', worldX: enemy.x, worldY: enemy.y });
      }
    }
  }

  // Defense reduction (ignored slightly on crit/guardBreaker)
  const defRed = opts.guardBreaker ? Math.floor(enemy.defense * 0.35) : enemy.defense;
  dmg = Math.max(1, dmg - defRed);
  if (opts.crit) dmg = Math.round(dmg * 1.45);

  if (enemy.isDummy) {
    enemy.hitFlash = 0.14;
    addFloatingText(rt, enemy.x, enemy.y - 0.8, `${dmg}`, opts.crit ? '#ffd966' : '#f0ece1', opts.crit ? 1.15 : 0.95);
    addParticles(rt, enemy.x, enemy.y, '#d6b47a', 5, 2.2);
    opts.events.push({ type: 'DAMAGE', entityId: enemy.id, worldX: enemy.x, worldY: enemy.y, amount: dmg, crit: opts.crit, sfx: 'hit_enemy' });
    return dmg;
  }

  enemy.hp = Math.max(0, enemy.hp - dmg);
  enemy.hitFlash = 0.14;
  enemy.alerted = true;
  if (enemy.state === 'idle' || enemy.state === 'patrol') enemy.state = 'chase';
  if (opts.isFire) enemy.lastDamagedByFire = true;
  if (opts.isBomb) enemy.bombHitsTaken += 1;
  if (opts.isStaffFire) enemy.staffFireDamage += dmg;

  if (opts.isFire) enemy.burnTimer = Math.max(enemy.burnTimer, 3.2);
  if (opts.poison) enemy.poisonTimer = Math.max(enemy.poisonTimer, 5.0);
  if (opts.bleed) enemy.bleedTimer = Math.max(enemy.bleedTimer, 4.0);
  if (opts.stun && opts.stun > 0) {
    const immune = enemy.isBoss && enemy.phase >= 3 && DIFFICULTIES[rt.core.difficulty].bossBerserkImmuneToParalysis;
    if (!immune) enemy.stunTimer = Math.max(enemy.stunTimer, opts.stun);
  } else if (!enemy.isBoss && enemy.state !== 'windup') {
    enemy.staggerTimer = Math.max(enemy.staggerTimer, 0.06);
  }

  if (opts.knockback && opts.knockback > 0) {
    const ka = Math.atan2(enemy.y - opts.srcY, enemy.x - opts.srcX);
    const kbScale = enemy.isBoss ? 0.35 : enemy.defId === 'armored_rat' ? 0.55 : 1.0;
    enemy.knockVx += Math.cos(ka) * opts.knockback * kbScale;
    enemy.knockVy += Math.sin(ka) * opts.knockback * kbScale;
  }

  rt.totalDamageDealt += dmg;
  rt.player.outOfCombatTimer = 0;

  const txtColor = opts.labelColor ?? (opts.crit ? '#ffd966' : opts.isFire ? '#ff9442' : '#ffffff');
  addFloatingText(
    rt,
    enemy.x + (rngInt(rt.core.rngState, -2, 2) * 0.08),
    enemy.y - enemy.radius - 0.3,
    opts.crit ? `${dmg}!` : `${dmg}`,
    txtColor,
    opts.crit ? 1.25 : 1.0
  );
  addParticles(rt, enemy.x, enemy.y, opts.isFire ? '#ff7d30' : '#c92a38', opts.crit ? 11 : 6, opts.crit ? 3.5 : 2.3, 2.0);
  opts.events.push({
    type: 'DAMAGE',
    entityId: enemy.id,
    worldX: enemy.x,
    worldY: enemy.y,
    amount: dmg,
    crit: opts.crit,
    sfx: opts.crit ? 'heavy_slam' : 'hit_enemy',
  });

  if (enemy.hp <= 0) {
    handleEnemyKilled(rt, enemy, opts.events);
  }
  return dmg;
}

function burstOilBarrelRt(rt: RealtimeState, tx: number, ty: number, ignite: boolean, events: RtEvent[]): void {
  const tile = rt.core.tiles[ty]?.[tx];
  if (!tile || tile.kind !== 'oil_barrel') return;
  tile.kind = 'rubble';
  tile.hp = 0;
  tile.walkable = true;
  tile.transparent = true;
  events.push({ type: 'BARREL_BURST', x: tx, y: ty, worldX: tx + 0.5, worldY: ty + 0.5, sfx: 'barrel_burst' });
  addParticles(rt, tx + 0.5, ty + 0.5, ignite ? '#ff7726' : '#3a2b1c', 18, 4.0);
  addShake(rt, ignite ? 7.0 : 3.0, ignite ? 0.3 : 0.16);

  let shouldIgnite = ignite;
  for (const pool of rt.pools) {
    if (pool.kind === 'fire' && dist(pool.x, pool.y, tx + 0.5, ty + 0.5) <= pool.radius + 1.4) {
      shouldIgnite = true;
      break;
    }
  }
  if (!shouldIgnite) {
    rt.pools.push({
      id: createRtId(rt, 'oil'),
      kind: 'oil',
      x: tx + 0.5,
      y: ty + 0.5,
      radius: 1.65,
      life: 24,
      maxLife: 24,
      tickTimer: 1,
      source: 'barrel',
    });
    appendLog(rt.core, 'combat', '[ Бочка с маслом разбита — масло разлилось на пол! ]');
    return;
  }

  // Chain explosion!
  rt.pools.push({
    id: createRtId(rt, 'fire'),
    kind: 'fire',
    x: tx + 0.5,
    y: ty + 0.5,
    radius: 2.1,
    life: 6.0,
    maxLife: 6.0,
    tickTimer: 0.45,
    source: 'barrel',
  });
  for (const e of rt.enemies) {
    if (!e.alive || e.isDummy) continue;
    if (dist(e.x, e.y, tx + 0.5, ty + 0.5) <= 2.25 + e.radius) {
      damageEnemyRt(rt, e, 16, {
        events,
        srcX: tx + 0.5,
        srcY: ty + 0.5,
        knockback: 5.5,
        isFire: true,
        isBomb: true,
        labelColor: '#ff9642',
      });
    }
  }
  if (dist(rt.player.x, rt.player.y, tx + 0.5, ty + 0.5) <= 2.0) {
    damagePlayerRt(rt, 12, 'Взрыв бочки с маслом', { events, canParry: false });
  }
  // Chain detonate nearby barrels
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (rt.core.tiles[ty + dy]?.[tx + dx]?.kind === 'oil_barrel') {
        burstOilBarrelRt(rt, tx + dx, ty + dy, true, events);
      }
    }
  }
  appendLog(rt.core, 'combat', '[ ВЗРЫВ! ] Бочка с маслом взлетает на воздух!');
}

function explodeFireball(rt: RealtimeState, x: number, y: number, baseDmg: number, isStaffFire: boolean, events: RtEvent[]): void {
  const radius = 2.3;
  addShake(rt, 7.5, 0.28);
  addHitstop(rt, 0.045);
  addParticles(rt, x, y, '#ff8026', 26, 4.8, -0.8);
  addSlashArc(rt, {
    x,
    y,
    angle: 0,
    arcRad: Math.PI * 2,
    radius,
    life: 0.28,
    maxLife: 0.28,
    color: '#ff7020',
    coreColor: '#fff6cc',
    style: 'slam',
    flip: false,
    comboStep: 2,
  });
  events.push({ type: 'FIREBALL', worldX: x, worldY: y, sfx: 'fire' });

  // Ignite oil pools & barrels
  for (const pool of rt.pools) {
    if (pool.kind === 'oil' && dist(pool.x, pool.y, x, y) <= pool.radius + radius * 0.7) {
      pool.kind = 'fire';
      pool.life = Math.max(pool.life, 6.0);
      pool.maxLife = pool.life;
      pool.tickTimer = 0.2;
    }
  }
  const minTx = Math.floor(x - radius);
  const maxTx = Math.floor(x + radius);
  const minTy = Math.floor(y - radius);
  const maxTy = Math.floor(y + radius);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (rt.core.tiles[ty]?.[tx]?.kind === 'oil_barrel') {
        burstOilBarrelRt(rt, tx, ty, true, events);
      }
    }
  }

  for (const e of rt.enemies) {
    if (!e.alive) continue;
    if (dist(e.x, e.y, x, y) <= radius + e.radius) {
      damageEnemyRt(rt, e, baseDmg, {
        events,
        srcX: x,
        srcY: y,
        knockback: 4.5,
        isFire: true,
        isStaffFire,
        labelColor: '#ff9642',
      });
    }
  }
}

function spawnProjectile(rt: RealtimeState, pr: Omit<RtProjectile, 'id' | 'hitIds'>): void {
  rt.projectiles.push({
    ...pr,
    id: createRtId(rt, 'pr'),
    hitIds: [],
  });
}

function makeAiCallbacks(): RtAiCallbacks {
  return {
    damagePlayer: damagePlayerRt,
    onEnemyKilled: handleEnemyKilled,
    onAinsharTrialResolve: resolveRealtimeAinsharTrial,
    addFloatingText,
    addParticles,
    addSlashArc,
    addCallout,
    addShake,
    addHitstop,
    setScreenFlash,
  };
}

function triggerPrimaryAttack(rt: RealtimeState, events: RtEvent[]): void {
  const p = rt.player;
  const cp = rt.core.player;
  const derived = getDerived(rt);
  const active = getActiveWeapon(cp);
  const def = active ? ITEMS[active.itemId] : null;
  const style = active ? getWeaponAnimStyle(def) : 'unarmed';

  p.swingStyle = style;
  p.swingAngle = p.aimAngle;
  p.outOfCombatTimer = 0;

  if (style === 'bow') {
    const arrow = findArrowSlot(cp);
    if (!arrow) {
      p.attackCooldown = 0.4;
      p.attackCooldownMax = 0.4;
      addCallout(rt, 'НЕТ СТРЕЛ!', '#ffb347', 0.9);
      return;
    }
    const kind: RtProjectileKind =
      arrow.item.itemId === 'arrow_poison'
        ? 'arrow_poison'
        : arrow.item.itemId === 'arrow_paralysis'
          ? 'arrow_paralysis'
          : 'arrow_regular';
    consumeItemFromInventory(cp, arrow.index, 1);
    const dmg = Math.max(4, derived.attackPower + (ITEMS[arrow.item.itemId]?.attackBonus ?? 1));
    spawnProjectile(rt, {
      kind,
      owner: 'player',
      x: p.x + Math.cos(p.aimAngle) * 0.45,
      y: p.y + Math.sin(p.aimAngle) * 0.45,
      vx: Math.cos(p.aimAngle) * 17.0,
      vy: Math.sin(p.aimAngle) * 17.0,
      angle: p.aimAngle,
      radius: 0.2,
      damage: dmg,
      life: 0.95,
      maxLife: 0.95,
      pierce: 0,
      color: kind === 'arrow_poison' ? '#62e368' : kind === 'arrow_paralysis' ? '#63d8ff' : '#f0e2c0',
      knockback: 2.2,
    });
    p.attackCooldown = 0.36;
    p.attackCooldownMax = 0.36;
    p.swingTimer = 0.16;
    p.swingDuration = 0.16;
    cp.telemetry.agiActions += 1;
    advanceSkillProgress(rt.core, 'archery', 1, events, 'rt_bow');
    events.push({ type: 'SFX', sfx: 'bow_twang', worldX: p.x, worldY: p.y });
    return;
  }

  if (style === 'staff') {
    const isFlame = active?.itemId === 'staff_of_flame';
    const dmg = Math.max(5, derived.attackPower + 2);
    spawnProjectile(rt, {
      kind: isFlame ? 'fireball' : 'arcane_bolt',
      owner: 'player',
      x: p.x + Math.cos(p.aimAngle) * 0.5,
      y: p.y + Math.sin(p.aimAngle) * 0.5,
      vx: Math.cos(p.aimAngle) * 12.5,
      vy: Math.sin(p.aimAngle) * 12.5,
      angle: p.aimAngle,
      radius: 0.24,
      damage: dmg,
      life: 0.9,
      maxLife: 0.9,
      pierce: 0,
      color: isFlame ? '#ff8030' : '#80c8ff',
      knockback: 2.0,
      isStaffFire: isFlame,
    });
    p.attackCooldown = 0.42;
    p.attackCooldownMax = 0.42;
    p.swingTimer = 0.18;
    p.swingDuration = 0.18;
    cp.telemetry.intActions += 1;
    events.push({ type: 'SFX', sfx: 'fire', worldX: p.x, worldY: p.y });
    return;
  }

  // Melee 3-Hit Combo!
  const step = p.comboStep;
  const isFinisher = step === 2;
  const baseRange =
    style === 'spear'
      ? 2.45
      : style === 'dagger'
        ? 1.55
        : style === 'shield'
          ? 1.5
          : style === 'unarmed'
            ? 1.45
            : 1.95;
  const range = isFinisher ? (style === 'unarmed' ? 1.55 : baseRange + 0.12) : baseRange;
  const arcRad =
    style === 'spear'
      ? 0.72
      : style === 'unarmed'
        ? isFinisher
          ? 1.35
          : 0.95
        : isFinisher
          ? 1.95
          : style === 'dagger'
            ? 1.4
            : 1.85;
  const dmgMult =
    (isFinisher ? 1.22 : step === 1 ? 1.08 : 1.0) *
    (p.buffBreathlessTimer > 0 ? 1.35 : 1.0) *
    (p.buffPowerTimer > 0 ? 1.25 : 1.0) *
    (p.buffCounterTimer > 0 ? 1.4 : 1.0);
  const dmg = Math.max(3, Math.round(derived.attackPower * dmgMult));

  p.swingFlip = step === 1;
  p.swingDuration =
    style === 'dagger' ? 0.14 : style === 'unarmed' ? (isFinisher ? 0.2 : 0.14) : isFinisher ? 0.21 : 0.18;
  p.swingTimer = p.swingDuration;
  p.attackCooldown =
    style === 'dagger' ? 0.21 : style === 'unarmed' ? (isFinisher ? 0.3 : 0.22) : isFinisher ? 0.33 : 0.26;
  p.attackCooldownMax = p.attackCooldown;
  p.comboResetTimer = 1.1;
  p.comboStep = step === 0 ? 1 : step === 1 ? 2 : 0;
  p.staminaRegenDelay = 0.38;
  cp.stamina = Math.max(0, cp.stamina - (isFinisher ? 5 : 4));

  // Forward micro-lunge (restrained so enemies stay engaged in melee range)
  const lunge = isFinisher ? 2.2 : 1.7;
  p.knockVx += Math.cos(p.aimAngle) * lunge;
  p.knockVy += Math.sin(p.aimAngle) * lunge;

  addSlashArc(rt, {
    x: p.x,
    y: p.y,
    angle: p.aimAngle,
    arcRad,
    radius: range,
    life: p.swingDuration,
    maxLife: p.swingDuration,
    color: isFinisher
      ? '#f0d8a8'
      : style === 'unarmed'
        ? '#f5efe2'
        : style === 'dagger'
          ? '#9be8ff'
          : '#dce8ff',
    coreColor: '#ffffff',
    style: style === 'spear' ? 'thrust' : 'slash',
    flip: p.swingFlip,
    comboStep: step,
  });

  const sfx = step === 0 ? 'combo_1' : step === 1 ? 'combo_2' : 'combo_3';
  events.push({ type: 'ATTACK', worldX: p.x, worldY: p.y, sfx });

  // Hit enemies in cone
  let hitAny = false;
  for (const e of rt.enemies) {
    if (!e.alive) continue;
    if (circleInCone(p.x, p.y, p.aimAngle, range, arcRad, e.x, e.y, e.radius)) {
      hitAny = true;
      const poison = (cp.weaponPoisonTurns ?? 0) > 0;
      const crit = p.buffCounterTimer > 0;
      damageEnemyRt(rt, e, dmg, {
        events,
        srcX: p.x,
        srcY: p.y,
        knockback: isFinisher ? 2.2 : 1.3,
        crit,
        guardBreaker: Boolean(def?.guardBreaker),
        poison,
      });
      if (p.buffCounterTimer > 0) {
        addHitstop(rt, 0.045);
        addShake(rt, 4.6, 0.17);
      } else if (isFinisher) {
        addHitstop(rt, 0.02);
        addShake(rt, 2.6, 0.12);
      }
      if (e.isDummy) {
        advanceSkillProgress(rt.core, style === 'unarmed' ? 'unarmed_grit' : style === 'shield' ? 'shieldmanship' : 'swordsmanship', 1, events, 'dummy');
      } else {
        const srcKey = e.isBoss ? `boss:${e.defId}` : `enemy:${e.defId}`;
        if (style === 'unarmed') advanceSkillProgress(rt.core, 'unarmed_grit', 1, events, srcKey);
        else if (style === 'shield') advanceSkillProgress(rt.core, 'shieldmanship', 1, events, srcKey);
        else advanceSkillProgress(rt.core, 'swordsmanship', 1, events, srcKey);
        if (isSkillUnlocked(cp, 'iyrak_weapons_technique')) {
          advanceSkillProgress(rt.core, 'iyrak_weapons_technique', 1, events, srcKey);
        }
      }
    }
  }
  if (hitAny && p.buffCounterTimer > 0) {
    p.buffCounterTimer = 0;
  }
  cp.telemetry.strActions += 1;

  // Burst oil barrels in swing cone
  const minTx = Math.floor(p.x - range - 0.5);
  const maxTx = Math.floor(p.x + range + 0.5);
  const minTy = Math.floor(p.y - range - 0.5);
  const maxTy = Math.floor(p.y + range + 0.5);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (rt.core.tiles[ty]?.[tx]?.kind === 'oil_barrel') {
        if (circleInCone(p.x, p.y, p.aimAngle, range, arcRad, tx + 0.5, ty + 0.5, 0.45)) {
          burstOilBarrelRt(rt, tx, ty, false, events);
        }
      }
    }
  }
}

function triggerHeavyAttack(rt: RealtimeState, events: RtEvent[]): void {
  const p = rt.player;
  const cp = rt.core.player;
  if (p.heavyCooldown > 0 || cp.stamina < 10) return;

  const derived = getDerived(rt);
  const active = getActiveWeapon(cp);
  const def = active ? ITEMS[active.itemId] : null;
  const style = active ? getWeaponAnimStyle(def) : 'unarmed';

  cp.stamina = Math.max(0, cp.stamina - 16);
  p.staminaRegenDelay = 0.55;
  p.heavyCooldownMax = 2.6;
  p.heavyCooldown = 2.6;
  p.attackCooldown = 0.35;
  p.swingStyle = style;
  p.swingAngle = p.aimAngle;
  p.swingDuration = 0.3;
  p.swingTimer = 0.3;
  p.outOfCombatTimer = 0;

  if (style === 'bow') {
    const arrow = findArrowSlot(cp);
    if (!arrow) {
      addCallout(rt, 'НЕТ СТРЕЛ!', '#ffb347', 0.9);
      return;
    }
    consumeItemFromInventory(cp, arrow.index, 1);
    const dmg = Math.max(6, Math.round(derived.attackPower * 1.4));
    for (const offset of [-0.13, 0, 0.13]) {
      const a = p.aimAngle + offset;
      spawnProjectile(rt, {
        kind: 'arrow_heavy',
        owner: 'player',
        x: p.x + Math.cos(a) * 0.45,
        y: p.y + Math.sin(a) * 0.45,
        vx: Math.cos(a) * 19.0,
        vy: Math.sin(a) * 19.0,
        angle: a,
        radius: 0.24,
        damage: dmg,
        life: 1.0,
        maxLife: 1.0,
        pierce: 2,
        color: '#ffd15c',
        knockback: 4.5,
        guardBreaker: true,
      });
    }
    events.push({ type: 'SFX', sfx: 'bow_twang', worldX: p.x, worldY: p.y });
    addCallout(rt, 'ЗАЛП!', '#ffd15c', 0.8);
    return;
  }

  if (style === 'staff') {
    for (const offset of [-0.28, -0.14, 0, 0.14, 0.28]) {
      const a = p.aimAngle + offset;
      spawnProjectile(rt, {
        kind: 'flame_wave',
        owner: 'player',
        x: p.x + Math.cos(a) * 0.55,
        y: p.y + Math.sin(a) * 0.55,
        vx: Math.cos(a) * 10.5,
        vy: Math.sin(a) * 10.5,
        angle: a,
        radius: 0.32,
        damage: Math.max(8, Math.round(derived.attackPower * 1.55)),
        life: 0.55,
        maxLife: 0.55,
        pierce: 3,
        color: '#ff8a30',
        knockback: 3.5,
        isStaffFire: true,
      });
    }
    events.push({ type: 'SFX', sfx: 'fire', worldX: p.x, worldY: p.y });
    addShake(rt, 4.5, 0.2);
    return;
  }

  if (style === 'dagger') {
    p.knockVx += Math.cos(p.aimAngle) * 7.5;
    p.knockVy += Math.sin(p.aimAngle) * 7.5;
  }

  const range = style === 'spear' ? 3.1 : style === 'sword' ? 2.4 : style === 'unarmed' ? 1.95 : 2.1;
  const arcRad = style === 'spear' ? 0.85 : style === 'sword' ? 3.49 : style === 'dagger' ? 1.25 : Math.PI * 2;
  const mult = style === 'dagger' ? 2.1 : style === 'sword' ? 2.0 : 1.9;
  const dmg = Math.max(8, Math.round(derived.attackPower * mult));

  addSlashArc(rt, {
    x: p.x,
    y: p.y,
    angle: p.aimAngle,
    arcRad,
    radius: range,
    life: 0.3,
    maxLife: 0.3,
    color: style === 'unarmed' ? '#ffd15c' : '#ffb84d',
    coreColor: '#fff8d6',
    style: style === 'spear' ? 'thrust' : 'slam',
    flip: false,
    comboStep: 2,
  });
  addShake(rt, 5.8, 0.22);
  events.push({ type: 'SFX', sfx: 'heavy_slam', worldX: p.x, worldY: p.y });

  for (const e of rt.enemies) {
    if (!e.alive) continue;
    const hit =
      style === 'shield' || style === 'unarmed'
        ? dist(p.x, p.y, e.x, e.y) <= range + e.radius
        : circleInCone(p.x, p.y, p.aimAngle, range, arcRad, e.x, e.y, e.radius);
    if (hit) {
      damageEnemyRt(rt, e, dmg, {
        events,
        srcX: p.x,
        srcY: p.y,
        knockback: 3.4,
        crit: true,
        guardBreaker: true,
        stun: style === 'shield' || style === 'unarmed' ? 1.3 : 0.45,
        labelColor: '#ffd15c',
      });
      addHitstop(rt, 0.045);
    }
  }
  const minTx = Math.floor(p.x - range - 0.5);
  const maxTx = Math.floor(p.x + range + 0.5);
  const minTy = Math.floor(p.y - range - 0.5);
  const maxTy = Math.floor(p.y + range + 0.5);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (rt.core.tiles[ty]?.[tx]?.kind === 'oil_barrel') {
        burstOilBarrelRt(rt, tx, ty, false, events);
      }
    }
  }
}

function triggerWeaponSkill(rt: RealtimeState, events: RtEvent[]): void {
  const p = rt.player;
  const cp = rt.core.player;
  if (p.weaponSkillCooldown > 0) return;

  const skillId = getActiveWeaponSkillId(cp);
  const hasFlameStaff =
    skillId === 'fireball' ||
    cp.equipment.mainHand?.itemId === 'staff_of_flame' ||
    cp.equipment.beltQuick?.itemId === 'staff_of_flame';

  if (hasFlameStaff) {
    if (cp.mp < 8) {
      addCallout(rt, 'МАЛО MP (8)!', '#68b4ff', 1.0);
      return;
    }
    cp.mp -= 8;
    p.weaponSkillCooldownMax = 3.5;
    p.weaponSkillCooldown = 3.5;
    spawnProjectile(rt, {
      kind: 'fireball',
      owner: 'player',
      x: p.x + Math.cos(p.aimAngle) * 0.55,
      y: p.y + Math.sin(p.aimAngle) * 0.55,
      vx: Math.cos(p.aimAngle) * 11.0,
      vy: Math.sin(p.aimAngle) * 11.0,
      angle: p.aimAngle,
      radius: 0.36,
      damage: 22 + Math.max(0, cp.baseIntelligence - 10) * 2,
      life: 1.05,
      maxLife: 1.05,
      pierce: 0,
      color: '#ff6e20',
      knockback: 5.5,
      isStaffFire: true,
    });
    events.push({ type: 'SFX', sfx: 'fire', worldX: p.x, worldY: p.y });
    addCallout(rt, 'ОГНЕННЫЙ ШАР!', '#ff8836', 1.0);
  }
}

function castActiveSkill(rt: RealtimeState, skillId: string, events: RtEvent[]): void {
  const p = rt.player;
  const cp = rt.core.player;
  const def = SKILLS[skillId];
  if (!def || !isSkillUnlocked(cp, skillId)) return;
  if ((p.skillCooldowns[skillId] ?? 0) > 0) return;

  const mpCost = def.manaCost;
  const stCost = def.staminaCost;
  if (cp.mp < mpCost || cp.stamina < stCost) {
    addCallout(rt, cp.mp < mpCost ? `МАЛО MP (${mpCost})!` : `МАЛО СТ (${stCost})!`, '#68b4ff', 0.9);
    return;
  }

  cp.mp -= mpCost;
  cp.stamina -= stCost;
  const cd = Math.max(2.5, def.cooldownTurns * 1.15);
  p.skillCooldowns[skillId] = cd;
  p.skillCooldownMax[skillId] = cd;

  switch (skillId) {
    case 'fireball': {
      spawnProjectile(rt, {
        kind: 'fireball',
        owner: 'player',
        x: p.x + Math.cos(p.aimAngle) * 0.55,
        y: p.y + Math.sin(p.aimAngle) * 0.55,
        vx: Math.cos(p.aimAngle) * 11.0,
        vy: Math.sin(p.aimAngle) * 11.0,
        angle: p.aimAngle,
        radius: 0.34,
        damage: 20 + Math.max(0, cp.baseIntelligence - 10) * 2,
        life: 1.05,
        maxLife: 1.05,
        pierce: 0,
        color: '#ff6e20',
        knockback: 5.0,
        isStaffFire: true,
      });
      events.push({ type: 'SFX', sfx: 'fire', worldX: p.x, worldY: p.y });
      break;
    }
    case 'breathless':
      p.buffBreathlessTimer = 6.0;
      addOrRefreshStatus(cp.statuses, 'breathless', 6, 1);
      addCallout(rt, 'ЗАДЕРЖКА ДЫХАНИЯ', '#59e8ff', 1.3);
      events.push({ type: 'SFX', sfx: 'skill', worldX: p.x, worldY: p.y });
      break;
    case 'breathless_attack': {
      p.buffBreathlessTimer = 3.5;
      p.knockVx += Math.cos(p.aimAngle) * 9.5;
      p.knockVy += Math.sin(p.aimAngle) * 9.5;
      const dmg = Math.max(10, Math.round(getDerived(rt).attackPower * 1.85));
      for (const e of rt.enemies) {
        if (!e.alive) continue;
        if (circleInCone(p.x, p.y, p.aimAngle, 2.7, 1.8, e.x, e.y, e.radius)) {
          damageEnemyRt(rt, e, dmg, { events, srcX: p.x, srcY: p.y, crit: true, knockback: 5.5, guardBreaker: true });
        }
      }
      addCallout(rt, 'АТАКА БЕЗ ДЫХАНИЯ!', '#59e8ff', 1.3);
      events.push({ type: 'SFX', sfx: 'heavy_slam', worldX: p.x, worldY: p.y });
      break;
    }
    case 'deflection':
      p.buffDeflectTimer = 1.8;
      addOrRefreshStatus(cp.statuses, 'deflection_ready', 2, 1);
      addCallout(rt, 'ОТКЛОНЕНИЕ!', '#ffe066', 1.4);
      setScreenFlash(rt, '#ffe066', 0.14);
      events.push({ type: 'SFX', sfx: 'parry_clang', worldX: p.x, worldY: p.y });
      break;
    case 'unyielding_will':
      p.buffUnyieldingTimer = 5.0;
      p.buffPowerTimer = 5.0;
      addOrRefreshStatus(cp.statuses, 'unyielding_will', 5, 1);
      addCallout(rt, 'НЕСГИБАЕМАЯ ВОЛЯ!', '#ffd15c', 1.4);
      events.push({ type: 'SFX', sfx: 'skill', worldX: p.x, worldY: p.y });
      break;
    case 'counter':
      p.parryWindow = 0.45;
      p.buffCounterTimer = 3.0;
      addCallout(rt, 'КОНТРАТАКА!', '#ffe066', 1.2);
      events.push({ type: 'SFX', sfx: 'parry_clang', worldX: p.x, worldY: p.y });
      break;
    case 'tactical_step': {
      p.dashDirX = Math.cos(p.aimAngle);
      p.dashDirY = Math.sin(p.aimAngle);
      p.dashTimer = 0.16;
      p.dashDuration = 0.16;
      p.iFrames = Math.max(p.iFrames, 0.28);
      p.snareTimer = 0;
      addCallout(rt, 'ТАКТИЧЕСКИЙ ШАГ!', '#59e8ff', 1.0);
      events.push({ type: 'SFX', sfx: 'dash_whoosh', worldX: p.x, worldY: p.y });
      break;
    }
    case 'block':
      p.parryWindow = 0.35;
      cp.stamina = Math.min(rt.playerMaxStCached, cp.stamina + 10);
      addCallout(rt, 'УСИЛЕННЫЙ БЛОК', '#7fd4ff', 1.1);
      events.push({ type: 'SFX', sfx: 'shield_clang', worldX: p.x, worldY: p.y });
      break;
    case 'field_of_vision':
      triggerObserve(rt, events, true);
      break;
    case 'pain_reduction':
      cp.pain = Math.max(0, cp.pain - 35);
      addCallout(rt, 'БОЛЬ УТИХЛА', '#7ef089', 1.1);
      events.push({ type: 'SFX', sfx: 'skill', worldX: p.x, worldY: p.y });
      break;
    default:
      addCallout(rt, def.name.toUpperCase(), '#7fd4ff', 1.0);
      events.push({ type: 'SFX', sfx: 'skill', worldX: p.x, worldY: p.y });
      break;
  }
}

function triggerObserve(rt: RealtimeState, events: RtEvent[], free = false): void {
  const p = rt.player;
  if (!free && p.observeCooldown > 0) return;
  if (!free) {
    p.observeCooldownMax = 4.0;
    p.observeCooldown = 4.0;
  }
  p.observeActiveTimer = 1.8;
  rt.core.player.telemetry.ratObserveTurns += 1;
  rt.core.player.telemetry.intActions += 1;
  advanceSkillProgress(rt.core, 'field_of_vision', 1, events, 'rt_observe');
  advanceSkillProgress(rt.core, 'discernment', 1, events, 'rt_observe');

  let spotted = 0;
  for (const e of rt.enemies) {
    if (!e.alive || e.isDummy) continue;
    if (dist(p.x, p.y, e.x, e.y) <= 8.5) {
      e.patternRead = Math.min(100, e.patternRead + 35);
      spotted++;
    }
  }
  // Secret wall sensory hint!
  const sb = getFloorDef(1)?.landmarks.secretBrickPos;
  if (sb && rt.core.tiles[sb.y]?.[sb.x]?.kind === 'secret_wall' && dist(p.x, p.y, sb.x + 0.5, sb.y + 0.5) <= 5.5) {
    addFloatingText(rt, sb.x + 0.5, sb.y - 0.1, 'ПУСТОТА!', '#ffd15c', 1.05);
    appendLog(rt.core, 'info', '[ Проницательность ] От восточной кладки тянет холодным воздухом…');
  }
  addCallout(rt, spotted > 0 ? `ОСМОТР (${spotted})` : 'ОСМОТР', '#7fd4ff', 1.1);
  addParticles(rt, p.x, p.y, '#7fd4ff', 12, 3.6);
  events.push({ type: 'OBSERVE', worldX: p.x, worldY: p.y, sfx: 'spring_chime' });
}

function stepProjectiles(rt: RealtimeState, dt: number, events: RtEvent[]): void {
  const p = rt.player;

  for (let i = rt.projectiles.length - 1; i >= 0; i--) {
    const pr = rt.projectiles[i]!;
    pr.life -= dt;
    if (pr.life <= 0) {
      if (pr.kind === 'fireball' && pr.owner === 'player') {
        explodeFireball(rt, pr.x, pr.y, pr.damage, Boolean(pr.isStaffFire), events);
      }
      rt.projectiles.splice(i, 1);
      continue;
    }

    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;

    const tx = Math.floor(pr.x);
    const ty = Math.floor(pr.y);
    const tile = rt.core.tiles[ty]?.[tx];

    // Oil barrel hit!
    if (tile?.kind === 'oil_barrel') {
      const fire = pr.kind === 'fireball' || pr.kind === 'flame_wave';
      burstOilBarrelRt(rt, tx, ty, fire, events);
      if (pr.kind === 'fireball' && pr.owner === 'player') {
        explodeFireball(rt, pr.x, pr.y, pr.damage, Boolean(pr.isStaffFire), events);
      }
      rt.projectiles.splice(i, 1);
      continue;
    }

    // Wall hit
    if (!tile || isTileSolid(rt.core, tx, ty)) {
      if (pr.kind === 'fireball' && pr.owner === 'player') {
        explodeFireball(rt, pr.x - pr.vx * dt, pr.y - pr.vy * dt, pr.damage, Boolean(pr.isStaffFire), events);
      } else {
        addParticles(rt, pr.x, pr.y, pr.color, 4, 1.8);
      }
      rt.projectiles.splice(i, 1);
      continue;
    }

    // Hit oil pool with fire projectile
    if (pr.kind === 'fireball' || pr.kind === 'flame_wave') {
      for (const pool of rt.pools) {
        if (pool.kind === 'oil' && dist(pool.x, pool.y, pr.x, pr.y) <= pool.radius) {
          pool.kind = 'fire';
          pool.life = Math.max(pool.life, 6.0);
          pool.maxLife = pool.life;
          pool.tickTimer = 0.25;
        }
      }
    }

    if (pr.owner === 'player') {
      let destroyed = false;
      for (const e of rt.enemies) {
        if (!e.alive || pr.hitIds.includes(e.id)) continue;
        if (dist(pr.x, pr.y, e.x, e.y) <= pr.radius + e.radius) {
          pr.hitIds.push(e.id);
          if (pr.kind === 'fireball') {
            explodeFireball(rt, pr.x, pr.y, pr.damage, Boolean(pr.isStaffFire), events);
            destroyed = true;
            break;
          }
          damageEnemyRt(rt, e, pr.damage, {
            events,
            srcX: pr.x - pr.vx * 0.1,
            srcY: pr.y - pr.vy * 0.1,
            knockback: pr.knockback,
            guardBreaker: pr.guardBreaker,
            isFire: pr.kind === 'flame_wave',
            isStaffFire: pr.isStaffFire,
            poison: pr.kind === 'arrow_poison',
            stun: pr.kind === 'arrow_paralysis' ? 2.5 : undefined,
          });
          if (pr.pierce > 0) {
            pr.pierce -= 1;
          } else {
            destroyed = true;
            break;
          }
        }
      }
      if (destroyed) {
        rt.projectiles.splice(i, 1);
      }
    } else {
      // Enemy or trap projectile hitting player
      if (dist(pr.x, pr.y, p.x, p.y) <= pr.radius + p.radius) {
        if (p.iFrames > 0) {
          triggerPerfectDodge(rt, events);
          continue; // keep flying cleanly past!
        }
        // Parry / Deflect REFLECTS projectile back at 1.4x damage!
        if (p.parryWindow > 0 || p.buffDeflectTimer > 0) {
          pr.owner = 'player';
          pr.vx = -pr.vx * 1.15;
          pr.vy = -pr.vy * 1.15;
          pr.angle = Math.atan2(pr.vy, pr.vx);
          pr.damage = Math.round(pr.damage * 1.4);
          pr.life = Math.max(pr.life, 0.9);
          pr.color = '#ffe066';
          rt.totalParries += 1;
          setScreenFlash(rt, '#ffe066', 0.2);
          addHitstop(rt, 0.045);
          addCallout(rt, 'ОТРАЖЕНИЕ!', '#ffe066', 1.2);
          addParticles(rt, p.x, p.y, '#ffe066', 10, 3.2);
          advanceSkillProgress(rt.core, 'deflection', 1, events, 'trap:arrow');
          events.push({ type: 'DEFLECT', worldX: p.x, worldY: p.y, sfx: 'parry_clang' });
          continue;
        }
        damagePlayerRt(rt, pr.damage, pr.owner === 'trap' ? 'Стрела ловушки' : 'Снаряд врага', {
          events,
          knockX: Math.cos(pr.angle) * 3.0,
          knockY: Math.sin(pr.angle) * 3.0,
          canParry: true,
          poisonChance: pr.kind === 'arrow_poison' || pr.kind === 'poison_spit' ? 0.75 : 0,
        });
        rt.projectiles.splice(i, 1);
      }
    }
  }
}

function stepPools(rt: RealtimeState, dt: number, events: RtEvent[]): void {
  const p = rt.player;

  for (let i = rt.pools.length - 1; i >= 0; i--) {
    const pool = rt.pools[i]!;
    pool.life -= dt;
    if (pool.life <= 0) {
      rt.pools.splice(i, 1);
      continue;
    }
    pool.tickTimer -= dt;
    if (pool.tickTimer > 0) continue;

    if (pool.kind === 'fire') {
      pool.tickTimer = 0.65;
      addParticles(rt, pool.x, pool.y, '#ff8026', 3, 1.5, -1.8);
      for (const e of rt.enemies) {
        if (!e.alive || e.isDummy) continue;
        if (dist(e.x, e.y, pool.x, pool.y) <= pool.radius + e.radius * 0.6) {
          damageEnemyRt(rt, e, 6, {
            events,
            srcX: pool.x,
            srcY: pool.y,
            isFire: true,
            isBomb: pool.source === 'barrel',
            labelColor: '#ff9442',
          });
        }
      }
      if (dist(p.x, p.y, pool.x, pool.y) <= pool.radius) {
        damagePlayerRt(rt, 4, 'Пламя', { events, canParry: false });
      }
      // Spread to adjacent oil pools
      for (const other of rt.pools) {
        if (other.kind === 'oil' && dist(other.x, other.y, pool.x, pool.y) <= pool.radius + other.radius) {
          other.kind = 'fire';
          other.life = Math.max(other.life, 6.0);
          other.maxLife = other.life;
          other.tickTimer = 0.3;
        }
      }
    } else if (pool.kind === 'poison') {
      pool.tickTimer = 0.75;
      if (dist(p.x, p.y, pool.x, pool.y) <= pool.radius) {
        const disRes = isSkillUnlocked(rt.core.player, 'disease_resistance');
        damagePlayerRt(rt, disRes ? 2 : 3, 'Ядовитая лужа', {
          events,
          canParry: false,
          poisonChance: 0.6,
        });
      }
    } else {
      pool.tickTimer = 1.0;
    }
  }
}

function fireRealtimeArrowWave(rt: RealtimeState, zone: number, tx: number, ty: number, events: RtEvent[]): void {
  if (rt.core.trapCorridor.disabled) return;
  const cd = rt.trapArrowCooldowns[zone] ?? 0;
  if (cd > 0) return;
  rt.trapArrowCooldowns[zone] = zone <= 4 ? 2.6 : 2.1;

  // Canonical progressive arrow waves: 1 -> 5 -> 9 -> 15!
  const counts: Record<number, number> = { 1: 1, 2: 5, 3: 9, 4: 15, 96: 2, 97: 4, 98: 2, 99: 2 };
  const total = counts[zone] ?? 2;
  rt.core.trapCorridor.arrowCountFired += total;
  events.push({ type: 'TRAP_FIRE', x: tx, y: ty, amount: total, sfx: 'trap_click' });

  const baseDmg = rt.core.difficulty === 'true' ? (zone <= 4 ? 10 : 8) : 6;
  if (zone <= 4) {
    const py = zone === 1 ? 51 : zone === 2 ? 48 : zone === 3 ? 45 : 42;
    for (let i = 0; i < total; i++) {
      const fromLeft = i % 2 === 0;
      const laneOffset = total === 1 ? 0 : ((i % 3) - 1) * 0.45;
      const speed = 9.5;
      const sx = fromLeft ? 79.15 : 81.85;
      const sy = py + 0.5 + laneOffset;
      const dir = fromLeft ? 1 : -1;
      const kind: RtProjectileKind =
        i > 0 && i % 7 === 0 ? 'arrow_paralysis' : i > 0 && i % 5 === 0 ? 'arrow_poison' : 'arrow_regular';
      spawnProjectile(rt, {
        kind,
        owner: 'trap',
        x: sx,
        y: sy,
        vx: dir * speed,
        vy: 0,
        angle: fromLeft ? 0 : Math.PI,
        radius: 0.18,
        damage: baseDmg,
        life: 0.6,
        maxLife: 0.6,
        pierce: 0,
        color: kind === 'arrow_poison' ? '#62e368' : kind === 'arrow_paralysis' ? '#63d8ff' : '#ffd8b0',
        knockback: 2.0,
      });
    }
    return;
  }

  // Wing dart traps: shoot from walkable tile adjacent to nearby arrow_slit_wall toward plate
  const dirs: Array<[number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const slits: Array<{ sx: number; sy: number; dx: number; dy: number }> = [];
  for (const [ox, oy] of dirs) {
    for (let d = 1; d <= 6; d++) {
      const t = rt.core.tiles[ty + oy * d]?.[tx + ox * d];
      if (!t) break;
      if (t.kind === 'arrow_slit_wall') {
        slits.push({
          sx: tx + ox * (d - 1) + 0.5 + ox * 0.3,
          sy: ty + oy * (d - 1) + 0.5 + oy * 0.3,
          dx: -ox,
          dy: -oy,
        });
        break;
      }
      if (!t.walkable) break;
    }
  }
  const kind: RtProjectileKind = zone === 96 || zone === 98 ? 'arrow_poison' : 'arrow_regular';
  if (slits.length > 0) {
    for (let i = 0; i < total; i++) {
      const sl = slits[i % slits.length]!;
      spawnProjectile(rt, {
        kind,
        owner: 'trap',
        x: sl.sx,
        y: sl.sy,
        vx: sl.dx * 9.5,
        vy: sl.dy * 9.5,
        angle: Math.atan2(sl.dy, sl.dx),
        radius: 0.18,
        damage: baseDmg,
        life: 0.85,
        maxLife: 0.85,
        pierce: 0,
        color: kind === 'arrow_poison' ? '#62e368' : '#ffd8b0',
        knockback: 1.5,
      });
    }
  }
}

function stepTraps(rt: RealtimeState, dt: number, events: RtEvent[]): void {
  const p = rt.player;
  const ptx = Math.floor(p.x);
  const pty = Math.floor(p.y);

  for (const [key, val] of Object.entries(rt.trapArrowCooldowns)) {
    const numKey = Number(key);
    if (val > 0) rt.trapArrowCooldowns[numKey] = Math.max(0, val - dt);
  }

  for (const trap of Object.values(rt.traps)) {
    const tile = rt.core.tiles[trap.ty]?.[trap.tx];
    if (!tile || tile.trapDisarmed) continue;
    if (rt.core.trapCorridor.disabled && tile.sector === 'secret_corridor') continue;

    const playerOn = ptx === trap.tx && pty === trap.ty;
    const playerNear = dist(p.x, p.y, trap.tx + 0.5, trap.ty + 0.5) <= 10.5;
    if (!playerNear && trap.phase === 'idle') continue;

    if (trap.kind === 'pressure_plate') {
      if (playerOn && !trap.firedForStep && tile.trapZone) {
        trap.firedForStep = true;
        fireRealtimeArrowWave(rt, tile.trapZone, trap.tx, trap.ty, events);
      } else if (!playerOn) {
        trap.firedForStep = false;
      }
      continue;
    }

    if (trap.kind === 'spike_trap') {
      if (trap.phase === 'idle') {
        if (playerOn) {
          trap.phase = 'warning';
          trap.timer = 0.55;
          events.push({ type: 'SFX', sfx: 'trap_click', worldX: trap.tx + 0.5, worldY: trap.ty + 0.5 });
        }
      } else if (trap.phase === 'warning') {
        trap.timer -= dt;
        if (trap.timer <= 0) {
          trap.phase = 'active';
          trap.timer = 0.6;
          tile.trapTriggered = true;
          addParticles(rt, trap.tx + 0.5, trap.ty + 0.5, '#d9dfe6', 8, 2.2);
          if (playerOn) {
            damagePlayerRt(rt, rt.core.difficulty === 'true' ? 14 : 9, 'Напольные шипы', {
              events,
              canParry: false,
              bleedChance: 0.55,
              zoneHint: 'leftLeg',
            });
          }
        }
      } else if (trap.phase === 'active') {
        trap.timer -= dt;
        if (trap.timer <= 0) {
          trap.phase = 'cooldown';
          trap.timer = 1.4;
          tile.trapTriggered = false;
        }
      } else {
        trap.timer -= dt;
        if (trap.timer <= 0) trap.phase = 'idle';
      }
      continue;
    }

    if (trap.kind === 'snare_trap') {
      if (playerOn && !trap.firedForStep && p.iFrames <= 0) {
        trap.firedForStep = true;
        p.snareTimer = 1.8;
        addCallout(rt, 'КАПКАН! [SPACE]', '#ff9442', 1.4);
        damagePlayerRt(rt, rt.core.difficulty === 'true' ? 8 : 5, 'Медвежий капкан', {
          events,
          canParry: false,
          bleedChance: 0.6,
          zoneHint: 'rightLeg',
        });
      } else if (!playerOn) {
        trap.firedForStep = false;
      }
      continue;
    }

    if (trap.kind === 'poison_vent' || trap.kind === 'flame_jet') {
      const idleDur = trap.kind === 'poison_vent' ? 3.2 : 3.8;
      const warnDur = 0.9;
      const activeDur = trap.kind === 'poison_vent' ? 1.4 : 1.0;

      if (trap.phase === 'idle') {
        trap.timer += dt;
        if (trap.timer + trap.cycleOffset >= idleDur) {
          trap.timer = 0;
          trap.cycleOffset = 0;
          trap.phase = 'warning';
        }
      } else if (trap.phase === 'warning') {
        trap.timer += dt;
        if (trap.timer >= warnDur) {
          trap.timer = 0;
          trap.phase = 'active';
          if (trap.kind === 'poison_vent') {
            rt.pools.push({
              id: createRtId(rt, 'vent_p'),
              kind: 'poison',
              x: trap.tx + 0.5,
              y: trap.ty + 0.5,
              radius: 1.05,
              life: activeDur + 0.6,
              maxLife: activeDur + 0.6,
              tickTimer: 0.15,
              source: 'trap',
            });
            events.push({ type: 'SFX', sfx: 'splash', worldX: trap.tx + 0.5, worldY: trap.ty + 0.5 });
          } else {
            rt.pools.push({
              id: createRtId(rt, 'vent_f'),
              kind: 'fire',
              x: trap.tx + 0.5,
              y: trap.ty + 0.5,
              radius: 1.05,
              life: activeDur + 0.4,
              maxLife: activeDur + 0.4,
              tickTimer: 0.15,
              source: 'trap',
            });
            events.push({ type: 'SFX', sfx: 'fire', worldX: trap.tx + 0.5, worldY: trap.ty + 0.5 });
          }
        }
      } else {
        trap.timer += dt;
        if (trap.timer >= activeDur) {
          trap.timer = 0;
          trap.phase = 'idle';
        }
      }
    }
  }
}

function getTrapDisarmDuration(rt: RealtimeState): number {
  const cp = rt.core.player;
  const mastery = isSkillUnlocked(cp, 'trap_disarm') ? (cp.skills.trap_disarm?.mastery ?? 0) : 0;
  return mastery >= 60 ? 0.65 : mastery >= 25 ? 1.1 : 1.6;
}

function computeNearestInteract(rt: RealtimeState): RtInteractPrompt | null {
  const p = rt.player;
  const range = 1.85;
  let best: RtInteractPrompt | null = null;
  let bestDist = range;

  // NPCs
  for (const npc of rt.core.npcs) {
    if (!npc.visible) continue;
    const d = dist(p.x, p.y, npc.x + 0.5, npc.y + 0.5);
    if (d < bestDist) {
      bestDist = d;
      best = {
        kind: npc.id === 'ancient_stele' ? 'stele' : 'npc',
        x: npc.x + 0.5,
        y: npc.y + 0.5,
        label: npc.name,
        sublabel: 'Поговорить',
        entityId: npc.id,
      };
    }
  }

  // Loot drops
  for (const drop of rt.core.lootDrops) {
    const d = dist(p.x, p.y, drop.x + 0.5, drop.y + 0.5);
    if (d < bestDist) {
      bestDist = d;
      best = {
        kind: 'loot',
        x: drop.x + 0.5,
        y: drop.y + 0.5,
        label: drop.gold > 0 ? `${drop.gold}G` : ITEMS[drop.items[0]?.itemId ?? '']?.name ?? 'Добыча',
        sublabel: 'Подобрать',
        entityId: drop.id,
      };
    }
  }

  // Interactive tiles around player
  const minTx = Math.max(0, Math.floor(p.x - 2));
  const maxTx = Math.min(rt.core.width - 1, Math.floor(p.x + 2));
  const minTy = Math.max(0, Math.floor(p.y - 2));
  const maxTy = Math.min(rt.core.height - 1, Math.floor(p.y + 2));

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const t = rt.core.tiles[ty]?.[tx];
      if (!t) continue;
      const d = dist(p.x, p.y, tx + 0.5, ty + 0.5);
      if (d >= bestDist) continue;

      if (t.kind === 'stairs_down' && rt.core.player.bossDefeated) {
        bestDist = d;
        best = { kind: 'stairs', x: tx + 0.5, y: ty + 0.5, label: 'Лестница вниз', sublabel: 'Завершить этаж', entityId: `${tx},${ty}` };
      } else if (t.kind === 'chest_closed') {
        bestDist = d;
        best = { kind: 'chest', x: tx + 0.5, y: ty + 0.5, label: t.label ?? 'Сундук', sublabel: 'Открыть', entityId: `${tx},${ty}` };
      } else if (t.kind === 'secret_wall') {
        bestDist = d;
        best = { kind: 'secret_wall', x: tx + 0.5, y: ty + 0.5, label: 'Странная кладка', sublabel: 'Осмотреть', entityId: `${tx},${ty}` };
      } else if (t.kind === 'mural_wall') {
        bestDist = d;
        best = { kind: 'mural', x: tx + 0.5, y: ty + 0.5, label: 'Древняя фреска', sublabel: 'Расшифровать', entityId: `${tx},${ty}` };
      } else if (t.kind === 'board_post') {
        bestDist = d;
        best = { kind: 'board', x: tx + 0.5, y: ty + 0.5, label: 'Доска Сообщества', sublabel: 'Открыть [N]', entityId: `${tx},${ty}` };
      } else if (t.kind === 'lever_off') {
        bestDist = d;
        best = { kind: 'lever', x: tx + 0.5, y: ty + 0.5, label: t.label ?? 'Рычаг', sublabel: 'Потянуть', entityId: `${tx},${ty}` };
      } else if (!t.walkable && (t.kind === 'door_wood' || t.kind === 'door_iron' || t.kind === 'door_boss')) {
        bestDist = d;
        best = {
          kind: 'door',
          x: tx + 0.5,
          y: ty + 0.5,
          label: t.label ?? 'Дверь',
          sublabel: 'Открыть',
          entityId: `${tx},${ty}`,
        };
      } else if (t.kind === 'crate' && !t.containerLooted) {
        bestDist = d;
        best = { kind: 'chest', x: tx + 0.5, y: ty + 0.5, label: t.label ?? 'Ящик', sublabel: 'Обыскать', entityId: `${tx},${ty}` };
      } else if (t.kind === 'water_shallow' || t.kind === 'water_deep') {
        bestDist = d;
        best = { kind: 'spring', x: tx + 0.5, y: ty + 0.5, label: 'Источник жизни', sublabel: 'Испить / Нырнуть', entityId: `${tx},${ty}` };
      } else if (t.noteText && !t.inspected) {
        bestDist = d;
        best = { kind: 'note', x: tx + 0.5, y: ty + 0.5, label: t.noteTitle ?? 'Записка', sublabel: 'Прочесть', entityId: `${tx},${ty}` };
      } else if (
        !t.trapDisarmed &&
        (t.kind === 'spike_trap' ||
          t.kind === 'poison_vent' ||
          t.kind === 'flame_jet' ||
          t.kind === 'snare_trap' ||
          t.kind === 'pressure_plate')
      ) {
        const key = `${tx},${ty}`;
        const progress = p.disarmTargetKey === key ? p.disarmProgress : 0;
        bestDist = d;
        best = {
          kind: 'trap',
          x: tx + 0.5,
          y: ty + 0.5,
          label: t.label ?? 'Ловушка',
          sublabel: 'Удерж. [E] обезвредить',
          entityId: key,
          progress,
        };
      }
    }
  }

  return best;
}

function handleInteract(rt: RealtimeState, prompt: RtInteractPrompt, events: RtEvent[]): void {
  const cp = rt.core.player;
  const p = rt.player;

  if (prompt.kind === 'npc' || prompt.kind === 'stele') {
    const npc: NpcEntity | undefined = rt.core.npcs.find((n) => n.id === prompt.entityId);
    if (!npc) return;
    const coreEvents: GameEvent[] = [];
    openNpcDialogue(rt.core, npc, coreEvents);
    events.push(...pushCoreToRt(rt, coreEvents));
    events.push({ type: 'OPEN_DIALOGUE', npcId: npc.id });
    return;
  }

  if (prompt.kind === 'board') {
    appendLog(rt.core, 'info', 'Нажмите [N], чтобы открыть Доску Сообщества.');
    pushToast(rt.core, 'Нажмите [N] — Доска Сообщества', 'cyan');
    return;
  }

  if (prompt.kind === 'loot') {
    const idx = rt.core.lootDrops.findIndex((d) => d.id === prompt.entityId);
    if (idx >= 0) pickupDropAt(rt, idx, events);
    return;
  }

  if (!prompt.entityId) return;
  const [txStr, tyStr] = prompt.entityId.split(',');
  const tx = Number(txStr);
  const ty = Number(tyStr);
  const tile = rt.core.tiles[ty]?.[tx];
  if (!tile) return;

  if (prompt.kind === 'stairs') {
    if (cp.bossDefeated) {
      rt.core.floorCleared = true;
      appendLog(rt.core, 'system', '[ ПОЗДРАВЛЯЕМ! 1-й этаж Лабиринта пройден! ]');
      pushToast(rt.core, '[ ЭТАЖ 1 ПРОЙДЕН! ]', 'gold');
      events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
    }
    return;
  }

  if (prompt.kind === 'door') {
    if (tile.kind === 'door_boss') {
      const doorCoords = getFloorDef(1)?.landmarks.bossDoorPos ?? [{ x: tx, y: ty }];
      for (const dc of doorCoords) {
        const dt = rt.core.tiles[dc.y]?.[dc.x];
        if (dt) {
          dt.walkable = true;
          dt.transparent = true;
        }
      }
      addShake(rt, 6.0, 0.3);
      appendLog(rt.core, 'danger', '[ Врата зала Гигантской крысы открываются со скрипом! ]');
      events.push({ type: 'SFX', sfx: 'door', worldX: tx + 0.5, worldY: ty + 0.5 });
    } else {
      tile.walkable = true;
      tile.transparent = true;
      events.push({ type: 'SFX', sfx: 'door', worldX: tx + 0.5, worldY: ty + 0.5 });
    }
    recomputeFov(rt.core, Math.floor(p.x), Math.floor(p.y), getDerived(rt).fovRadius);
    return;
  }

  if (prompt.kind === 'secret_wall') {
    tile.inspected = true;
    tile.kind = 'stone_floor';
    tile.walkable = true;
    tile.transparent = true;
    tile.discovered = true;
    if (!cp.secretRoomDiscovered) {
      cp.secretRoomDiscovered = true;
      cp.baseIntelligence += 3;
      grantTitle(rt.core, 'adventurer', events);
      syncCachedStats(rt);
      appendLog(rt.core, 'system', '[ ТАЙНИК ОТКРЫТ! ] Кирпич уходит в стену! Бонус: ИНТ +3.');
      pushToast(rt.core, '[ СЕКРЕТНАЯ КОМНАТА ОТКРЫТА! ]', 'gold');
      addCallout(rt, 'ТАЙНИК ОТКРЫТ!', '#ffd966', 2.0);
    }
    events.push({ type: 'SECRET_OPEN', x: tx, y: ty, sfx: 'secret_open' });
    recomputeFov(rt.core, Math.floor(p.x), Math.floor(p.y), getDerived(rt).fovRadius);
    return;
  }

  if (prompt.kind === 'mural') {
    tile.inspected = true;
    cp.muralRead = true;
    cp.levinenofClueKnown = true;
    appendLog(rt.core, 'system', '[ Древняя фреска расшифрована! ] Упомянута богиня Левиненоф — расскажите Айнцхару!');
    pushToast(rt.core, '[ ТАЙНА ЛЕВИНЕНОФ НАЙДЕНА ]', 'gold');
    events.push({ type: 'INSPECT', x: tx, y: ty, sfx: 'spring_chime' });
    return;
  }

  if (prompt.kind === 'lever') {
    tile.kind = 'lever_on';
    if (tile.leverTarget) {
      const target = rt.core.tiles[tile.leverTarget.y]?.[tile.leverTarget.x];
      if (target) {
        if (target.kind === 'door_shortcut') target.kind = 'door_iron';
        target.walkable = true;
        target.transparent = true;
        target.discovered = true;
      }
      appendLog(rt.core, 'system', '[ Рычаг переведён! Короткий путь открыт. ]');
      pushToast(rt.core, '[ ПУТЬ ОТКРЫТ ]', 'gold');
      events.push({ type: 'SFX', x: tx, y: ty, sfx: 'lever_pull' });
    } else {
      rt.core.trapCorridor.disabled = true;
      appendLog(rt.core, 'system', '[ Ловушки секретного коридора ОТКЛЮЧЕНЫ навсегда! ]');
      pushToast(rt.core, '[ ЛОВУШКИ ОТКЛЮЧЕНЫ ]', 'gold');
      events.push({ type: 'TRAP_DISABLE', x: tx, y: ty, sfx: 'trap_click' });
    }
    recomputeFov(rt.core, Math.floor(p.x), Math.floor(p.y), getDerived(rt).fovRadius);
    return;
  }

  if (prompt.kind === 'chest' && tile.kind === 'chest_closed') {
    tile.kind = 'chest_open';
    const chestDef = getFloorDef(1)?.chestLoot[`${tx},${ty}`];
    if (chestDef) {
      for (const reward of chestDef.items) {
        addItemToInventory(rt.core, reward.itemId, reward.count);
      }
      appendLog(rt.core, 'system', chestDef.logText);
      pushToast(rt.core, chestDef.toastText, 'gold');
      addCallout(rt, chestDef.toastText, '#ffd966', 2.0);
    } else {
      const g = rngInt(rt.core.rngState, 40, 90);
      cp.gold += g;
      addItemToInventory(rt.core, 'bandage', 1);
      addFloatingText(rt, tx + 0.5, ty, `+${g}G`, '#ffd966', 1.0);
    }
    events.push({ type: 'SFX', sfx: 'skill', worldX: tx + 0.5, worldY: ty + 0.5 });
    return;
  }

  if (prompt.kind === 'chest' && tile.kind === 'crate' && !tile.containerLooted) {
    tile.containerLooted = true;
    tile.walkable = true;
    tile.kind = 'stone_floor';
    const roll = rngInt(rt.core.rngState, 1, 5);
    if (roll === 1) {
      addItemToInventory(rt.core, 'oil_flask', 2);
      addFloatingText(rt, tx + 0.5, ty, '+2 Масла', '#ffd15c', 0.9);
    } else if (roll === 2) {
      addItemToInventory(rt.core, 'bandage', 2);
      addItemToInventory(rt.core, 'splint', 1);
      addFloatingText(rt, tx + 0.5, ty, 'Аптечка', '#7ef089', 0.9);
    } else if (roll === 3) {
      addItemToInventory(rt.core, 'arrow_regular', 8);
      addItemToInventory(rt.core, 'fire_bomb', 1);
      addFloatingText(rt, tx + 0.5, ty, '+8 Стрел', '#ffd15c', 0.9);
    } else if (roll === 4) {
      addItemToInventory(rt.core, 'old_dagger', 1);
      addItemToInventory(rt.core, 'salve', 1);
      addFloatingText(rt, tx + 0.5, ty, 'Кинжал', '#dce8ff', 0.9);
    } else {
      const g = rngInt(rt.core.rngState, 30, 65);
      cp.gold += g;
      addItemToInventory(rt.core, 'ration', 1);
      addFloatingText(rt, tx + 0.5, ty, `+${g}G`, '#ffd966', 0.9);
    }
    events.push({ type: 'SFX', sfx: 'equip', worldX: tx + 0.5, worldY: ty + 0.5 });
    return;
  }

  if (prompt.kind === 'spring') {
    const hadFever = hasStatus(cp.statuses, 'rat_fever');
    const longEnough = cp.telemetry.activeFeverTurns >= 5;
    cp.hp = rt.playerMaxHpCached;
    cp.mp = rt.playerMaxMpCached;
    cp.stamina = rt.playerMaxStCached;
    fullyRestoreBody(cp);
    removeStatus(cp.statuses, 'poison');
    removeStatus(cp.statuses, 'burn');
    removeStatus(cp.statuses, 'bleeding');
    removeStatus(cp.statuses, 'rat_fever');
    p.bleedTimer = 0;
    p.poisonTimer = 0;
    p.burnTimer = 0;
    if (hadFever && longEnough) {
      cp.telemetry.rawMeatFeverCycles += 1;
      cp.telemetry.activeFeverTurns = 0;
      advanceSkillProgress(rt.core, 'disease_resistance', 1, events, 'spring');
    }
    if (tile.kind === 'water_deep') {
      advanceSkillProgress(rt.core, 'breathless', 1, events, 'dive');
      advanceSkillProgress(rt.core, 'threshold_of_death', 1, events, 'dive');
      addCallout(rt, 'ГЛУБОКИЙ НЫРОК', '#59e8ff', 1.4);
    } else {
      addCallout(rt, 'ИСЦЕЛЕНИЕ', '#59e8ff', 1.3);
    }
    addParticles(rt, p.x, p.y, '#59e8ff', 18, 3.2);
    events.push({ type: 'HEAL', worldX: p.x, worldY: p.y, sfx: 'spring_chime' });
    return;
  }

  if (prompt.kind === 'note' && tile.noteText) {
    tile.inspected = true;
    appendLog(rt.core, 'info', `[ ${tile.noteTitle ?? 'Записка'} ] ${tile.noteText}`);
    pushToast(rt.core, tile.noteTitle ?? 'Найдена записка', 'gold');
    events.push({ type: 'INSPECT', x: tx, y: ty, sfx: 'equip' });
  }
}

function pickupDropAt(rt: RealtimeState, idx: number, events: RtEvent[]): void {
  const drop = rt.core.lootDrops[idx];
  if (!drop) return;
  const cp = rt.core.player;
  if (drop.gold > 0) {
    cp.gold += drop.gold;
    addFloatingText(rt, drop.x + 0.5, drop.y + 0.2, `+${drop.gold}G`, '#ffd966', 0.95);
    drop.gold = 0;
  }
  drop.items = drop.items.filter((it) => {
    const res = addItemToInventory(rt.core, it.itemId, it.count, it.quality);
    if (res.added > 0) {
      addFloatingText(rt, drop.x + 0.5, drop.y, `+${ITEMS[it.itemId]?.name ?? it.itemId}`, '#ffffff', 0.82);
    }
    return res.leftover > 0;
  });
  if (drop.items.length === 0) {
    rt.core.lootDrops.splice(idx, 1);
  }
  events.push({ type: 'SFX', sfx: 'equip', worldX: rt.player.x, worldY: rt.player.y });
}

function updateSectorAndTriggers(rt: RealtimeState, dt: number, events: RtEvent[]): void {
  const p = rt.player;
  const cp = rt.core.player;
  const diff = DIFFICULTIES[rt.core.difficulty];
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const tile = rt.core.tiles[ty]?.[tx];
  if (!tile) return;

  rt.core.currentSector = tile.sector;

  // Boss arena commitment check
  if (!cp.bossDefeated) {
    if (tile.sector === 'boss_arena' && !cp.bossArenaEntered) {
      cp.bossArenaEntered = true;
      appendLog(rt.core, 'danger', 'Вы вошли в зал Гигантской крысы!');
    } else if (tile.sector !== 'boss_arena' && cp.bossArenaEntered && !cp.bossArenaLeft) {
      cp.bossArenaLeft = true;
      appendLog(rt.core, 'danger', 'Вы покинули зал Гигантской крысы — чистая награда снижена.');
    }
  }

  // Long corridor ambush!
  const amb = getFloorDef(1)?.landmarks.ambushTriggerRect;
  if (amb && !cp.ambushTriggered && tx >= amb.x1 && tx <= amb.x2 && ty >= amb.y1 && ty <= amb.y2) {
    cp.ambushTriggered = true;
    const spots = [
      { x: tx, y: ty - 3 },
      { x: tx - 2, y: ty + 3 },
      { x: tx + 2, y: ty + 3 },
    ];
    for (let i = 0; i < diff.ambushRatCount; i++) {
      const sp = spots[i]!;
      if (rt.core.tiles[sp.y]?.[sp.x]?.walkable) {
        spawnCoreAndRtRat(rt, `ambush_rat_${i}_${rt.core.nextUid++}`, 'big_rat', sp.x, sp.y, 'long_corridor', true);
      }
    }
    appendLog(rt.core, 'danger', '[ ЗАСАДА! ] Крысы вырываются из темноты коридора!');
    pushToast(rt.core, '[ ЗАСАДА В КОРИДОРЕ! ]', 'crimson');
    addCallout(rt, 'ЗАСАДА!', '#ff5c6c', 1.8);
    events.push({ type: 'SFX', sfx: 'rat_squeak', worldX: p.x, worldY: p.y });
  }

  // Dwarf trial return flag
  if (tile.sector === 'outer_corridors' && tx >= 24) {
    const dwarf = rt.core.npcs.find((n) => n.id === 'lost_king_dwarf');
    if (dwarf?.flags.trialAsked) cp.dwarfInitialReturned = true;
  }

  // Life Spring discovery & Ainshar summoning!
  if (tile.sector === 'life_spring' && !cp.lifeSpringDiscovered) {
    cp.lifeSpringDiscovered = true;
    cp.lifeSpringMarked = true;
    cp.baseIntelligence += 1;
    syncCachedStats(rt);
    cp.mp = Math.min(rt.playerMaxMpCached, cp.mp + 2);
    appendLog(rt.core, 'system', '[ Источник жизни открыт! ] ИНТ +1, макс. MP +2.');
    pushToast(rt.core, '[ ИСТОЧНИК ЖИЗНИ НАЙДЕН ]', 'cyan');
    addCallout(rt, 'ИСТОЧНИК ЖИЗНИ!', '#59e8ff', 2.0);
    events.push({ type: 'SFX', sfx: 'spring_chime', worldX: p.x, worldY: p.y });
    if (diff.ainsharPresent) {
      const ainshar = rt.core.npcs.find((n) => n.id === 'ainshar');
      if (ainshar) {
        ainshar.visible = true;
        cp.ainsharArrived = true;
        appendLog(rt.core, 'npc', 'У кромки воды стоит рыцарь в золотых доспехах…');
        syncCommunityUnlocks(rt.core);
      }
    }
  }

  // Gentle Life Spring water heal
  if (tile.kind === 'water_shallow' || tile.kind === 'water_deep') {
    p.springHealTimer += dt;
    if (p.springHealTimer >= 0.45) {
      p.springHealTimer = 0;
      if (cp.hp < rt.playerMaxHpCached) {
        cp.hp = Math.min(rt.playerMaxHpCached, cp.hp + 7);
        addFloatingText(rt, p.x, p.y - 0.65, '+7', '#59e8ff', 0.85);
      }
      cp.mp = Math.min(rt.playerMaxMpCached, cp.mp + 1);
      if (hasStatus(cp.statuses, 'poison') || hasStatus(cp.statuses, 'bleeding') || hasStatus(cp.statuses, 'burn')) {
        fullyRestoreBody(cp);
        removeStatus(cp.statuses, 'poison');
        removeStatus(cp.statuses, 'bleeding');
        removeStatus(cp.statuses, 'burn');
        p.poisonTimer = 0;
        p.bleedTimer = 0;
        p.burnTimer = 0;
      }
    }
  } else {
    p.springHealTimer = 0;
  }

  // Walking onto stairs_down after Giant Rat Boss clears Floor 1 (NO Floor 2 transition!)
  if (tile.kind === 'stairs_down' && cp.bossDefeated && !rt.core.floorCleared) {
    rt.core.floorCleared = true;
    appendLog(rt.core, 'system', '[ ПОЗДРАВЛЯЕМ! 1-й этаж Лабиринта пройден! ]');
    pushToast(rt.core, '[ ЭТАЖ 1 ПРОЙДЕН! ]', 'gold');
    events.push({ type: 'FLOOR_CLEAR', sfx: 'levelup' });
  }
}

export function createRealtimeGame(
  _difficulty: DifficultyId = 'true',
  seed = 20200101,
  appearance?: CharacterAppearance,
  attemptNumber = 1
): RealtimeState {
  // Single-mode lock: real-time play always runs in «Настоящая» ('true').
  const core = createNewGame('true', seed, attemptNumber, appearance);
  const rt: RealtimeState = {
    core,
    player: createInitialRtPlayer(core),
    enemies: [],
    telegraphs: [],
    projectiles: [],
    slashArcs: [],
    ghosts: [],
    floatingTexts: [],
    particles: [],
    pools: [],
    traps: {},
    nearestInteract: null,

    elapsed: 0,
    hitstopTimer: 0,
    shakeTime: 0,
    shakeIntensity: 0,
    screenFlashColor: '#ffffff',
    screenFlashAlpha: 0,
    nextRtId: 1,
    paused: false,
    ainsharTrialTimer: 0,
    ainsharTrialActive: false,
    trapArrowCooldowns: {},

    playerMaxHpCached: 100,
    playerMaxMpCached: 10,
    playerMaxStCached: 90,
    activeBossId: null,
    recentCallouts: [],
    totalDamageDealt: 0,
    totalParries: 0,
    totalDodges: 0,
    totalKills: 0,
  };
  initTrapsFromCore(rt);
  spawnEnemiesFromCore(rt);
  syncCachedStats(rt);
  const startActive = getActiveWeapon(rt.core.player);
  rt.player.swingStyle = startActive ? getWeaponAnimStyle(ITEMS[startActive.itemId]) : 'unarmed';
  rt.nearestInteract = computeNearestInteract(rt);
  return rt;
}

export function restoreRealtimeFromCore(core: GameState): RealtimeState {
  // Single-mode lock: enforce «Настоящая» ('true') on restored real-time runs.
  core.difficulty = 'true';
  if (core.player.lifeSpringDiscovered) {
    const ainshar = core.npcs.find((n) => n.id === 'ainshar');
    if (ainshar && !ainshar.visible && !ainshar.flags.rejected && !ainshar.flags.departed) {
      ainshar.visible = true;
      core.player.ainsharArrived = true;
    }
  }
  const rt: RealtimeState = {
    core,
    player: createInitialRtPlayer(core),
    enemies: [],
    telegraphs: [],
    projectiles: [],
    slashArcs: [],
    ghosts: [],
    floatingTexts: [],
    particles: [],
    pools: [],
    traps: {},
    nearestInteract: null,

    elapsed: core.timeSeconds || 0,
    hitstopTimer: 0,
    shakeTime: 0,
    shakeIntensity: 0,
    screenFlashColor: '#ffffff',
    screenFlashAlpha: 0,
    nextRtId: 1,
    paused: false,
    ainsharTrialTimer: 0,
    ainsharTrialActive: false,
    trapArrowCooldowns: {},

    playerMaxHpCached: 100,
    playerMaxMpCached: 10,
    playerMaxStCached: 90,
    activeBossId: null,
    recentCallouts: [],
    totalDamageDealt: 0,
    totalParries: 0,
    totalDodges: 0,
    totalKills: core.player.telemetry.ratKills,
  };
  initTrapsFromCore(rt);
  spawnEnemiesFromCore(rt);
  syncCachedStats(rt);
  const restoredActive = getActiveWeapon(rt.core.player);
  rt.player.swingStyle = restoredActive ? getWeaponAnimStyle(ITEMS[restoredActive.itemId]) : 'unarmed';
  rt.nearestInteract = computeNearestInteract(rt);
  return rt;
}

export function serializeRealtimeSnapshot(rt: RealtimeState): GameState {
  rt.core.player.x = clamp(Math.floor(rt.player.x), 0, rt.core.width - 1);
  rt.core.player.y = clamp(Math.floor(rt.player.y), 0, rt.core.height - 1);
  rt.core.timeSeconds = rt.elapsed;

  for (const e of rt.enemies) {
    const coreMon = rt.core.monsters.find((m) => m.id === e.id);
    if (!coreMon) continue;
    coreMon.alive = e.alive;
    if (e.isDummy) {
      coreMon.hp = Math.round(e.hp);
    } else if (!e.alive || e.hp <= 0) {
      coreMon.hp = 0;
    } else {
      const hpScale = e.isBoss ? RT_BOSS_HP_MULT : RT_ENEMY_HP_MULT;
      coreMon.hp = Math.max(1, Math.min(coreMon.maxHp, Math.round(e.hp / hpScale)));
    }
    coreMon.x = clamp(Math.floor(e.x), 0, rt.core.width - 1);
    coreMon.y = clamp(Math.floor(e.y), 0, rt.core.height - 1);
    coreMon.alerted = e.alerted;
    coreMon.phase = e.phase;
    coreMon.patternRead = e.patternRead;
    coreMon.hitByFireOrBomb = e.lastDamagedByFire;
    coreMon.bombHitsTaken = e.bombHitsTaken;
    coreMon.staffFireDamageTaken = e.staffFireDamage;
  }
  return rt.core;
}

export function syncRealtimeFromCore(rt: RealtimeState): void {
  syncCachedStats(rt);
  syncStaffSkill(rt.core);

  // Sync player position if core jumped far (e.g., teleport/reset)
  if (dist(rt.player.x, rt.player.y, rt.core.player.x + 0.5, rt.core.player.y + 0.5) > 1.8) {
    const snapped = snapToWalkable(rt.core, rt.core.player.x + 0.5, rt.core.player.y + 0.5, rt.player.radius);
    rt.player.x = snapped.x;
    rt.player.y = snapped.y;
  }

  // Keep enemy list aligned with core.monsters
  const rtById = new Map(rt.enemies.map((e) => [e.id, e]));
  for (const m of rt.core.monsters) {
    if (m.isNpcSpar) continue;
    const existing = rtById.get(m.id);
    if (!existing && m.alive) {
      rt.enemies.push(createRtEnemyFromCore(rt.core, m));
    } else if (existing) {
      if (!m.alive && existing.alive) {
        existing.alive = false;
        existing.hp = 0;
      } else if (existing.alive) {
        const hpScale = existing.isDummy ? 1 : existing.isBoss ? RT_BOSS_HP_MULT : RT_ENEMY_HP_MULT;
        if (Math.abs(Math.round(existing.hp / hpScale) - m.hp) > 0) {
          existing.hp = Math.max(1, Math.min(existing.maxHp, Math.round(m.hp * hpScale)));
        }
      }
    }
  }

  // Sync trap disarmed state
  for (const trap of Object.values(rt.traps)) {
    if (rt.core.tiles[trap.ty]?.[trap.tx]?.trapDisarmed) {
      trap.phase = 'idle';
    }
  }
  if (rt.player.swingTimer <= 0) {
    const curActive = getActiveWeapon(rt.core.player);
    rt.player.swingStyle = curActive ? getWeaponAnimStyle(ITEMS[curActive.itemId]) : 'unarmed';
  }
  rt.nearestInteract = computeNearestInteract(rt);
}

export function rtApplyCoreCommand(rt: RealtimeState, cmd: PlayerCommand): RtEvent[] {
  serializeRealtimeSnapshot(rt);
  const { events } = dispatch(rt.core, cmd);
  const rtEvents = pushCoreToRt(rt, events);
  syncRealtimeFromCore(rt);
  syncAinsharTrial(rt, rtEvents);
  return rtEvents;
}

export function getRealtimeHudSkills(rt: RealtimeState): RtHudSkillSlot[] {
  const cp = rt.core.player;
  const slots: RtHudSkillSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const slotIdx = i as 0 | 1 | 2;
    const skillId = cp.equippedActiveSkills[i] ?? null;
    if (!skillId) {
      slots.push({
        slotIndex: slotIdx,
        skillId: null,
        name: 'Пусто',
        cooldown: 0,
        cooldownMax: 0,
        mpCost: 0,
        stCost: 0,
        ready: false,
      });
      continue;
    }
    const def = SKILLS[skillId];
    const cd = rt.player.skillCooldowns[skillId] ?? 0;
    const cdMax = rt.player.skillCooldownMax[skillId] ?? Math.max(2.5, (def?.cooldownTurns ?? 4) * 1.15);
    const mpCost = def?.manaCost ?? 0;
    const stCost = def?.staminaCost ?? 0;
    slots.push({
      slotIndex: slotIdx,
      skillId,
      name: def?.name ?? skillId,
      cooldown: cd,
      cooldownMax: cdMax,
      mpCost,
      stCost,
      ready: cd <= 0 && cp.mp >= mpCost && cp.stamina >= stCost,
    });
  }
  return slots;
}

function decayJuice(rt: RealtimeState, dt: number): void {
  if (rt.shakeTime > 0) {
    rt.shakeTime = Math.max(0, rt.shakeTime - dt);
    if (rt.shakeTime === 0) rt.shakeIntensity = 0;
  }
  if (rt.screenFlashAlpha > 0) {
    rt.screenFlashAlpha = Math.max(0, rt.screenFlashAlpha - dt * 1.9);
  }
  for (let i = rt.ghosts.length - 1; i >= 0; i--) {
    const g = rt.ghosts[i]!;
    g.life -= dt;
    if (g.life <= 0) rt.ghosts.splice(i, 1);
  }
  for (let i = rt.slashArcs.length - 1; i >= 0; i--) {
    const a = rt.slashArcs[i]!;
    a.life -= dt;
    if (a.life <= 0) rt.slashArcs.splice(i, 1);
  }
  for (let i = rt.floatingTexts.length - 1; i >= 0; i--) {
    const ft = rt.floatingTexts[i]!;
    ft.life -= dt;
    ft.y += ft.vy * dt;
    ft.vy *= Math.exp(-2.8 * dt);
    if (ft.life <= 0) rt.floatingTexts.splice(i, 1);
  }
  for (let i = rt.particles.length - 1; i >= 0; i--) {
    const pt = rt.particles[i]!;
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    if (pt.gravity) pt.vy += pt.gravity * dt;
    pt.vx *= Math.exp(-3.0 * dt);
    if (pt.life <= 0) rt.particles.splice(i, 1);
  }
  for (let i = rt.recentCallouts.length - 1; i >= 0; i--) {
    const c = rt.recentCallouts[i]!;
    c.ttl -= dt;
    if (c.ttl <= 0) rt.recentCallouts.splice(i, 1);
  }
}

const RT_INPUT_BUFFER_WINDOW = 0.15;

export function stepRealtime(rt: RealtimeState, input: RealtimeInput, rawDt: number): RtEvent[] {
  const dt = Math.min(RT_FIXED_DT_MAX, Math.max(0, rawDt));
  const events: RtEvent[] = [];

  if (rt.paused || rt.core.isDead || rt.core.floorCleared) {
    return events;
  }

  const p = rt.player;

  // Juice timers tick lightly even during hitstop; latch combat input edges during hitstop so presses never drop!
  decayJuice(rt, dt);
  if (rt.hitstopTimer > 0) {
    if (input.attackPressed) p.bufferAttack = RT_INPUT_BUFFER_WINDOW;
    if (input.heavyPressed) p.bufferHeavy = RT_INPUT_BUFFER_WINDOW;
    if (input.dashPressed) p.bufferDash = RT_INPUT_BUFFER_WINDOW;
    if (input.blockPressed) p.bufferBlock = RT_INPUT_BUFFER_WINDOW;
    rt.hitstopTimer = Math.max(0, rt.hitstopTimer - dt);
    return events;
  }

  rt.elapsed += dt;
  rt.core.timeSeconds = rt.elapsed;

  const cp = rt.core.player;
  const derived = getDerived(rt);
  syncCachedStats(rt);

  // Sync aim angle toward world cursor
  if (Number.isFinite(input.aimWorldX) && Number.isFinite(input.aimWorldY)) {
    const adx = input.aimWorldX - p.x;
    const ady = input.aimWorldY - p.y;
    if (adx * adx + ady * ady > 0.0025) {
      p.aimAngle = Math.atan2(ady, adx);
      p.facingRight = Math.cos(p.aimAngle) >= -0.05;
      cp.facingX = Math.cos(p.aimAngle);
      cp.facingY = Math.sin(p.aimAngle);
    }
  }

  // Decay input buffers first, then latch any fresh edges with the full 0.15s window
  p.bufferAttack = Math.max(0, (p.bufferAttack ?? 0) - dt);
  p.bufferHeavy = Math.max(0, (p.bufferHeavy ?? 0) - dt);
  p.bufferDash = Math.max(0, (p.bufferDash ?? 0) - dt);
  p.bufferBlock = Math.max(0, (p.bufferBlock ?? 0) - dt);
  if (input.attackPressed) p.bufferAttack = RT_INPUT_BUFFER_WINDOW;
  if (input.heavyPressed) p.bufferHeavy = RT_INPUT_BUFFER_WINDOW;
  if (input.dashPressed) p.bufferDash = RT_INPUT_BUFFER_WINDOW;
  if (input.blockPressed) p.bufferBlock = RT_INPUT_BUFFER_WINDOW;

  // Decay player combat & buff timers
  p.attackCooldown = Math.max(0, p.attackCooldown - dt);
  p.heavyCooldown = Math.max(0, p.heavyCooldown - dt);
  p.weaponSkillCooldown = Math.max(0, p.weaponSkillCooldown - dt);
  p.observeCooldown = Math.max(0, p.observeCooldown - dt);
  p.observeActiveTimer = Math.max(0, p.observeActiveTimer - dt);
  p.swingTimer = Math.max(0, p.swingTimer - dt);
  p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  p.iFrames = Math.max(0, p.iFrames - dt);
  p.parryWindow = Math.max(0, p.parryWindow - dt);
  p.parryCooldown = Math.max(0, p.parryCooldown - dt);
  p.staggerTimer = Math.max(0, p.staggerTimer - dt);
  p.hitFlash = Math.max(0, p.hitFlash - dt);
  p.hurtIFrames = Math.max(0, p.hurtIFrames - dt);
  p.snareTimer = Math.max(0, p.snareTimer - dt);
  p.slowTimer = Math.max(0, p.slowTimer - dt);
  p.buffBreathlessTimer = Math.max(0, p.buffBreathlessTimer - dt);
  p.buffDeflectTimer = Math.max(0, p.buffDeflectTimer - dt);
  p.buffUnyieldingTimer = Math.max(0, p.buffUnyieldingTimer - dt);
  p.buffCounterTimer = Math.max(0, p.buffCounterTimer - dt);
  p.buffPowerTimer = Math.max(0, p.buffPowerTimer - dt);
  p.staminaRegenDelay = Math.max(0, p.staminaRegenDelay - dt);
  p.outOfCombatTimer += dt;
  p.fovRefreshTimer = Math.max(0, p.fovRefreshTimer - dt);

  if (p.comboResetTimer > 0) {
    p.comboResetTimer = Math.max(0, p.comboResetTimer - dt);
    if (p.comboResetTimer === 0) p.comboStep = 0;
  }
  for (const skId of Object.keys(p.skillCooldowns)) {
    const v = p.skillCooldowns[skId] ?? 0;
    if (v > 0) p.skillCooldowns[skId] = Math.max(0, v - dt);
  }

  // Player status DoTs (poison / burn / bleed)
  if (p.poisonTimer > 0) {
    const prevSec = Math.floor(p.poisonTimer);
    p.poisonTimer = Math.max(0, p.poisonTimer - dt);
    if (Math.floor(p.poisonTimer) < prevSec) {
      damagePlayerRt(rt, isSkillUnlocked(cp, 'disease_resistance') ? 1 : 2, 'Яд', { events, canParry: false });
    }
  }
  if (p.bleedTimer > 0) {
    const prevSec = Math.floor(p.bleedTimer);
    p.bleedTimer = Math.max(0, p.bleedTimer - dt);
    if (Math.floor(p.bleedTimer) < prevSec) {
      damagePlayerRt(rt, 2, 'Кровотечение', { events, canParry: false });
      for (const z of BODY_ZONES) {
        if (cp.anatomy[z].bleeding > 0) cp.anatomy[z].bleeding = Math.max(0, cp.anatomy[z].bleeding - 1);
      }
    }
  } else if (totalBleedingTurns(cp.anatomy) > 0) {
    p.bleedTimer = 1.5;
  }
  if (p.burnTimer > 0) {
    const prevSec = Math.floor(p.burnTimer);
    p.burnTimer = Math.max(0, p.burnTimer - dt);
    if (Math.floor(p.burnTimer) < prevSec) {
      damagePlayerRt(rt, 2, 'Ожог', { events, canParry: false });
    }
  }
  if (rt.core.isDead) return events;

  // Dash charge regeneration
  if (p.dashCharges < p.dashMaxCharges) {
    p.dashRegenTimer += dt;
    if (p.dashRegenTimer >= p.dashRegenDuration) {
      p.dashRegenTimer -= p.dashRegenDuration;
      p.dashCharges += 1;
    }
  } else {
    p.dashRegenTimer = 0;
  }

  // Swap weapon (Q / Tab)
  if (input.swapPressed && cp.equipment.beltQuick) {
    cp.activeWeaponSet = cp.activeWeaponSet === 'main' ? 'belt' : 'main';
    syncStaffSkill(rt.core);
    const nextActive = getActiveWeapon(cp);
    p.swingStyle = nextActive ? getWeaponAnimStyle(ITEMS[nextActive.itemId]) : 'unarmed';
    events.push({ type: 'SFX', sfx: 'equip', worldX: p.x, worldY: p.y });
    addCallout(rt, cp.activeWeaponSet === 'main' ? 'ОСНОВНОЕ ОРУЖИЕ' : 'ЗАПАСНОЕ ОРУЖИЕ', '#dce8ff', 0.85);
  }

  // Normalize WASD move vector
  let ix = input.moveX;
  let iy = input.moveY;
  const iLen = Math.hypot(ix, iy);
  if (iLen > 1) {
    ix /= iLen;
    iy /= iLen;
  }

  // Space Dash! (Buffered + cancels recovery of any melee/bow/staff swing instantly)
  const wantDash = (p.bufferDash ?? 0) > 0 || input.dashPressed;
  if (wantDash && p.dashCharges > 0 && p.dashCooldown <= 0 && p.dashTimer <= 0 && p.staggerTimer <= 0) {
    p.bufferDash = 0;
    p.dashCharges -= 1;
    p.dashTimer = p.dashDuration;
    p.dashCooldown = 0.24;
    p.iFrames = 0.27;
    p.snareTimer = 0; // Dash immediately breaks snare!
    p.swingTimer = 0; // Cancel melee/bow/staff swing recovery instantly
    p.attackCooldown = Math.min(p.attackCooldown, 0.04);
    p.blockHeld = false;
    p.disarmTargetKey = null;
    p.disarmProgress = 0;
    if (iLen > 0.1) {
      p.dashDirX = ix / iLen;
      p.dashDirY = iy / iLen;
    } else {
      p.dashDirX = Math.cos(p.aimAngle);
      p.dashDirY = Math.sin(p.aimAngle);
    }
    rt.ghosts.push({
      x: p.x,
      y: p.y,
      facingRight: p.facingRight,
      walkPhase: p.walkPhase,
      life: 0.24,
      maxLife: 0.24,
      tint: 'cyan',
    });
    addParticles(rt, p.x, p.y + 0.18, '#b8d4e8', 7, 2.2);
    events.push({ type: 'SFX', sfx: 'dash_whoosh', worldX: p.x, worldY: p.y });
  }

  // Block & Perfect Parry (Shift) — buffered + cancels recovery of any melee/bow/staff swing instantly
  const wasBlocking = p.blockHeld;
  const wantBlock = (p.bufferBlock ?? 0) > 0 || input.blockPressed;
  if (wantBlock && p.parryCooldown <= 0 && p.dashTimer <= 0 && p.staggerTimer <= 0) {
    p.bufferBlock = 0;
    p.parryWindow = 0.28;
    if (p.swingTimer > 0) {
      p.swingTimer = 0;
      p.attackCooldown = Math.min(p.attackCooldown, 0.04);
    }
  }
  p.blockHeld = input.blockHeld && p.dashTimer <= 0 && p.staggerTimer <= 0 && cp.stamina > 0;
  if (p.blockHeld) {
    cp.stamina = Math.max(0, cp.stamina - 4.5 * dt);
    if (cp.stamina <= 0) {
      p.blockHeld = false;
      p.staggerTimer = 0.35;
      addCallout(rt, 'БЛОК СОРВАН!', '#ff7766', 0.9);
    }
  } else if (wasBlocking) {
    p.parryCooldown = 0.35;
  }

  // Stamina & MP regeneration
  const inSafe = isWorldTileSafe(rt.core, p.x, p.y);
  if (p.staminaRegenDelay <= 0 && !p.blockHeld && p.dashTimer <= 0) {
    const stRegen = (inSafe ? 38 : 19) * (p.buffBreathlessTimer > 0 ? 1.5 : 1.0);
    cp.stamina = Math.min(rt.playerMaxStCached, cp.stamina + stRegen * dt);
  }
  cp.mp = Math.min(rt.playerMaxMpCached, cp.mp + (inSafe ? 1.8 : 0.35) * dt);

  // Continuous movement with ultra-crisp accel/decel (zero ice skating)
  const prevTileX = Math.floor(p.x);
  const prevTileY = Math.floor(p.y);

  if (p.dashTimer > 0) {
    const prevTick = Math.floor(p.dashTimer / 0.04);
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    const dashSpeed = 16.5;
    const moved = moveCircleSlide(rt.core, p.x, p.y, p.dashDirX * dashSpeed * dt, p.dashDirY * dashSpeed * dt, p.radius);
    p.x = moved.x;
    p.y = moved.y;
    p.vx = p.dashDirX * dashSpeed;
    p.vy = p.dashDirY * dashSpeed;
    if (Math.floor(p.dashTimer / 0.04) !== prevTick) {
      rt.ghosts.push({
        x: p.x,
        y: p.y,
        facingRight: p.facingRight,
        walkPhase: p.walkPhase,
        life: 0.2,
        maxLife: 0.2,
        tint: 'cyan',
      });
    }
  } else {
    const canVoluntaryMove = p.staggerTimer <= 0 && p.snareTimer <= 0;
    const legMult = isLegInjured(cp.anatomy) && p.buffUnyieldingTimer <= 0 ? 0.78 : 1.0;
    const maxSpeed =
      (5.1 + Math.max(0, derived.agility - 10) * 0.08) *
      (p.blockHeld ? 0.48 : 1.0) *
      legMult *
      (p.slowTimer > 0 ? 0.65 : 1.0) *
      (p.buffBreathlessTimer > 0 ? 1.25 : 1.0);

    const targetVx = canVoluntaryMove ? ix * maxSpeed : 0;
    const targetVy = canVoluntaryMove ? iy * maxSpeed : 0;
    const rate = iLen > 0.05 && canVoluntaryMove ? 38 : 42;
    const lerp = 1 - Math.exp(-rate * dt);
    p.vx += (targetVx - p.vx) * lerp;
    p.vy += (targetVy - p.vy) * lerp;

    const totalDx = (p.vx + p.knockVx) * dt;
    const totalDy = (p.vy + p.knockVy) * dt;
    if (Math.abs(totalDx) > 0.0001 || Math.abs(totalDy) > 0.0001) {
      const moved = moveCircleSlide(rt.core, p.x, p.y, totalDx, totalDy, p.radius);
      p.x = moved.x;
      p.y = moved.y;
    }

    const kbDamp = Math.exp(-12 * dt);
    p.knockVx *= kbDamp;
    p.knockVy *= kbDamp;
    if (Math.abs(p.knockVx) < 0.04) p.knockVx = 0;
    if (Math.abs(p.knockVy) < 0.04) p.knockVy = 0;

    const spd = Math.hypot(p.vx, p.vy);
    p.walking = spd > 0.35 && canVoluntaryMove;
    if (p.walking) {
      p.walkPhase = (p.walkPhase + dt * (1.7 + spd * 0.34)) % 1;
      p.lastStepSfxTimer -= dt;
      if (p.lastStepSfxTimer <= 0) {
        p.lastStepSfxTimer = 0.28;
        p.stepSide = -p.stepSide;
        events.push({ type: 'SFX', sfx: 'step', worldX: p.x, worldY: p.y });
      }
    }
  }

  const curTileX = Math.floor(p.x);
  const curTileY = Math.floor(p.y);
  cp.x = curTileX;
  cp.y = curTileY;

  // Combat inputs (when not dashing or staggered)
  if (p.dashTimer <= 0 && p.staggerTimer <= 0) {
    if (input.observePressed) {
      triggerObserve(rt, events);
    }
    if (input.weaponSkillPressed) {
      triggerWeaponSkill(rt, events);
    }
    for (let s = 0; s < 3; s++) {
      if (input.skillPressed[s]) {
        const sid = cp.equippedActiveSkills[s];
        if (sid) castActiveSkill(rt, sid, events);
      }
    }
    const wantHeavy = (p.bufferHeavy ?? 0) > 0 || input.heavyPressed;
    const wantAttack = (p.bufferAttack ?? 0) > 0 || input.attackPressed || input.attackHeld;
    if (wantHeavy && p.heavyCooldown <= 0 && p.attackCooldown <= 0 && cp.stamina >= 10) {
      p.bufferHeavy = 0;
      p.bufferAttack = 0;
      triggerHeavyAttack(rt, events);
    } else if (wantAttack && p.attackCooldown <= 0) {
      p.bufferAttack = 0;
      triggerPrimaryAttack(rt, events);
    }
  }

  // Auto-pickup small floor loot when walking right over it
  for (let i = rt.core.lootDrops.length - 1; i >= 0; i--) {
    const drop = rt.core.lootDrops[i]!;
    if (dist(p.x, p.y, drop.x + 0.5, drop.y + 0.5) < 0.65) {
      pickupDropAt(rt, i, events);
    }
  }

  // Nearest interactable prompt & trap disarm hold
  rt.nearestInteract = computeNearestInteract(rt);
  if (rt.nearestInteract?.kind === 'trap' && (input.interactHeld || input.interactPressed) && rt.nearestInteract.entityId) {
    const key = rt.nearestInteract.entityId;
    if (p.disarmTargetKey !== key) {
      p.disarmTargetKey = key;
      p.disarmProgress = 0;
      p.disarmDuration = getTrapDisarmDuration(rt);
    }
    p.disarmProgress = Math.min(1, p.disarmProgress + dt / Math.max(0.25, p.disarmDuration));
    rt.nearestInteract.progress = p.disarmProgress;
    if (p.disarmProgress >= 1) {
      const [txStr, tyStr] = key.split(',');
      const ttx = Number(txStr);
      const tty = Number(tyStr);
      const tt = rt.core.tiles[tty]?.[ttx];
      if (tt && !tt.trapDisarmed) {
        tt.trapDisarmed = true;
        tt.trapTriggered = false;
        if (rt.traps[key]) rt.traps[key]!.phase = 'idle';
        advanceSkillProgress(rt.core, 'trap_disarm', 1, events, `trap:${tt.kind}`);
        addCallout(rt, 'ОБЕЗВРЕЖЕНО!', '#59e8ff', 1.2);
        addFloatingText(rt, ttx + 0.5, tty + 0.1, 'СНЯТА', '#59e8ff', 0.9);
        events.push({ type: 'TRAP_DISABLE', x: ttx, y: tty, sfx: 'trap_disarm' });
      }
      p.disarmTargetKey = null;
      p.disarmProgress = 0;
      rt.nearestInteract = computeNearestInteract(rt);
    }
  } else {
    p.disarmTargetKey = null;
    p.disarmProgress = 0;
    if (input.interactPressed && rt.nearestInteract && rt.nearestInteract.kind !== 'trap') {
      handleInteract(rt, rt.nearestInteract, events);
    }
  }

  // Update sector transitions, boss arena commitment, ambush, Life Spring, stairs clear
  updateSectorAndTriggers(rt, dt, events);
  if (rt.core.floorCleared) return events;

  // Step traps, pools, projectiles, enemies, telegraphs
  const aiCb = makeAiCallbacks();
  stepTraps(rt, dt, events);
  stepPools(rt, dt, events);
  stepProjectiles(rt, dt, events);
  stepEnemies(rt, dt, events, aiCb);
  stepTelegraphs(rt, dt, events, aiCb);

  // Sync Ainshar timer if active
  if (rt.ainsharTrialActive) {
    rt.ainsharTrialTimer = Math.max(0, rt.ainsharTrialTimer - dt);
  }

  // Throttled FOV recompute when crossing tiles
  if ((curTileX !== prevTileX || curTileY !== prevTileY) && p.fovRefreshTimer <= 0) {
    p.fovRefreshTimer = 0.12;
    recomputeFov(rt.core, curTileX, curTileY, derived.fovRadius);
  }

  // Check if Ainshar or dialogue changed core state
  syncAinsharTrial(rt, events);

  return events;
}
