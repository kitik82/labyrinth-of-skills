import { DIFFICULTIES } from '../../content/difficulty.ts';
import { MONSTERS } from '../../content/monsters.ts';
import type { BodyZone, GameState, MonsterEntity, SectorId } from '../types/index.ts';
import { rngChance, rngInt } from '../engine/rng.ts';
import { appendLog, pushToast } from '../progression/skillEngine.ts';
import { isSafeZoneSector } from '../world/grid.ts';
import {
  circleInCone,
  dist,
  hasContinuousLOS,
  isTileSolid,
  isWorldTileSafe,
  moveCircleSlide,
  snapToWalkable,
} from './collision.ts';
import {
  createRtId,
  type RealtimeState,
  type RtEnemy,
  type RtEvent,
  type RtSlashArc,
  type RtTelegraph,
} from './types.ts';

export interface RtAiCallbacks {
  damagePlayer: (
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
  ) => void;
  onEnemyKilled: (rt: RealtimeState, enemy: RtEnemy, events: RtEvent[]) => void;
  onAinsharTrialResolve: (rt: RealtimeState, events: RtEvent[]) => void;
  addFloatingText: (rt: RealtimeState, x: number, y: number, text: string, color: string, scale?: number) => void;
  addParticles: (
    rt: RealtimeState,
    x: number,
    y: number,
    color: string,
    count: number,
    speed?: number,
    gravity?: number
  ) => void;
  addSlashArc: (rt: RealtimeState, arc: Omit<RtSlashArc, 'id'>) => void;
  addCallout: (rt: RealtimeState, text: string, color: string, ttl?: number) => void;
  addShake: (rt: RealtimeState, intensity: number, duration: number) => void;
  addHitstop: (rt: RealtimeState, duration: number) => void;
  setScreenFlash: (rt: RealtimeState, color: string, alpha: number) => void;
}

export function getEnemyRadius(defId: string): number {
  switch (defId) {
    case 'big_rat':
      return 0.32;
    case 'mature_rat':
    case 'plague_rat':
    case 'armored_rat':
      return 0.36;
    case 'alpha_rat':
      return 0.42;
    case 'giant_rat_boss':
      return 0.72;
    case 'training_dummy':
      return 0.38;
    default:
      return 0.34;
  }
}

/** Real-time action-RPG scaling: Floor 1 enemies are 3× tougher and 3× deadlier than legacy turn-based baseline. */
export const RT_ENEMY_HP_MULT = 3.0;
export const RT_ENEMY_DMG_MULT = 3.0;
export const RT_BOSS_HP_MULT = 3.0;
export const RT_BOSS_DMG_MULT = 3.0;

export function getEnemyMoveSpeed(defId: string, phase: 1 | 2 | 3 = 1): number {
  switch (defId) {
    case 'big_rat':
      return 3.6;
    case 'mature_rat':
      return 3.25;
    case 'plague_rat':
      return 2.75;
    case 'armored_rat':
      return 2.5;
    case 'alpha_rat':
      return 3.85;
    case 'giant_rat_boss':
      return phase >= 3 ? 4.2 : 3.1;
    case 'training_dummy':
      return 0;
    default:
      return 3.1;
  }
}

export function createRtEnemyFromCore(core: GameState, m: MonsterEntity): RtEnemy {
  const def = MONSTERS[m.defId];
  const diff = DIFFICULTIES[core.difficulty];
  const dmgMult = m.isBoss
    ? diff.bossDmgMult * RT_BOSS_DMG_MULT
    : m.isDummy
      ? 0
      : diff.ratDmgMult * RT_ENEMY_DMG_MULT;
  const hpScale = m.isDummy ? 1 : m.isBoss ? RT_BOSS_HP_MULT : RT_ENEMY_HP_MULT;
  const radius = getEnemyRadius(m.defId);
  const snapped = snapToWalkable(core, m.x + 0.5, m.y + 0.5, radius);
  const phase: 1 | 2 | 3 = m.phase >= 3 ? 3 : m.phase === 2 ? 2 : 1;
  const attack = Math.max(m.isDummy ? 0 : 1, Math.round((def?.attack ?? 6) * dmgMult));
  const scaledMaxHp = Math.max(1, Math.round(m.maxHp * hpScale));
  const scaledHp = m.isDummy ? m.hp : m.alive ? Math.max(1, Math.min(scaledMaxHp, Math.round(m.hp * hpScale))) : 0;

  return {
    id: m.id,
    defId: m.defId,
    name: m.name,
    spriteKey: m.spriteKey,
    sector: m.sector,
    x: snapped.x,
    y: snapped.y,
    vx: 0,
    vy: 0,
    knockVx: 0,
    knockVy: 0,
    homeX: m.homeX + 0.5,
    homeY: m.homeY + 0.5,
    patrolPoints: m.patrolPoints.map((pt) => ({ x: pt.x + 0.5, y: pt.y + 0.5 })),
    patrolIndex: m.patrolIndex,
    radius,
    facingAngle: Math.atan2(m.facingY || 0, m.facingX || -1),
    facingRight: (m.facingX ?? -1) >= 0,
    walkPhase: 0,
    hp: scaledHp,
    maxHp: scaledMaxHp,
    attack,
    defense: def?.defense ?? 0,
    moveSpeed: getEnemyMoveSpeed(m.defId, phase),
    alive: m.alive,
    isBoss: m.isBoss,
    isDummy: m.isDummy,
    isRat: m.defId.includes('rat'),
    alerted: m.alerted,
    state: m.patrolPoints.length > 0 ? 'patrol' : 'idle',
    stateTimer: 0,
    attackCooldown: 0.4,
    hitFlash: 0,
    staggerTimer: 0,
    stunTimer: 0,
    armorBrokenTimer: 0,
    poisonTimer: 0,
    poisonTickTimer: 0.85,
    burnTimer: 0,
    burnTickTimer: 0.75,
    bleedTimer: 0,
    bleedTickTimer: 0.9,
    offBalanceTimer: 0,
    speedBuffTimer: 0,
    patternRead: m.patternRead,
    phase,
    caveInTriggered: m.isBoss && m.hp < m.maxHp * 0.5,
    berserkTriggered: m.isBoss && (phase >= 3 || m.hp < m.maxHp * 0.2),
    chargeDirX: 0,
    chargeDirY: 0,
    chargeSpeed: 10.5,
    chargeDamage: Math.round(attack * 1.25),
    activeTelegraphId: null,
    lastDamagedByFire: m.hitByFireOrBomb,
    bombHitsTaken: m.bombHitsTaken ?? 0,
    staffFireDamage: m.staffFireDamageTaken ?? 0,
    warcryCooldown: 2.2,
    spitCooldown: 1.4,
    chargeCooldown: 3.0,
    slamCooldown: 4.5,
    lungeHitsLeft: 0,
    isBossAdd: m.id.startsWith('boss_add_'),
    attackKind: 'none',
    hasHitCurrentSwing: false,
  };
}

export function spawnEnemiesFromCore(rt: RealtimeState): void {
  rt.enemies = [];
  rt.activeBossId = null;
  for (const m of rt.core.monsters) {
    if (!m.alive || m.isNpcSpar) continue;
    const rtMon = createRtEnemyFromCore(rt.core, m);
    rt.enemies.push(rtMon);
    if (rtMon.isBoss) {
      rt.activeBossId = rtMon.id;
    }
  }
}

export function spawnCoreAndRtRat(
  rt: RealtimeState,
  id: string,
  defId: string,
  tileX: number,
  tileY: number,
  sector: SectorId,
  alerted = true
): RtEnemy {
  const def = MONSTERS[defId] ?? MONSTERS.big_rat!;
  const diff = DIFFICULTIES[rt.core.difficulty];
  const maxHp = Math.max(1, Math.round(def.maxHp * diff.ratHpMult));
  const coreMon: MonsterEntity = {
    id,
    defId: def.id,
    name: def.name,
    x: tileX,
    y: tileY,
    homeX: tileX,
    homeY: tileY,
    patrolPoints: [],
    patrolIndex: 0,
    hp: maxHp,
    maxHp,
    energy: 0,
    facingX: Math.sign(rt.player.x - (tileX + 0.5)),
    facingY: Math.sign(rt.player.y - (tileY + 0.5)),
    alive: true,
    alerted,
    inCombat: alerted,
    patternRead: 0,
    turnsFought: 0,
    hitByFireOrBomb: false,
    cleanHitsTaken: 0,
    sloppyHitsTaken: 0,
    phase: 1,
    statuses: [],
    telegraph: null,
    lastKnownPlayerX: Math.floor(rt.player.x),
    lastKnownPlayerY: Math.floor(rt.player.y),
    spriteKey: def.spriteKey,
    sector,
    isBoss: false,
    isDummy: false,
    isNpcSpar: false,
  };
  rt.core.monsters.push(coreMon);
  const rtMon = createRtEnemyFromCore(rt.core, coreMon);
  rt.enemies.push(rtMon);
  return rtMon;
}

function cancelEnemyTelegraph(rt: RealtimeState, enemy: RtEnemy): void {
  if (!enemy.activeTelegraphId) return;
  const tid = enemy.activeTelegraphId;
  enemy.activeTelegraphId = null;
  for (let i = rt.telegraphs.length - 1; i >= 0; i--) {
    if (rt.telegraphs[i]!.id === tid) {
      rt.telegraphs.splice(i, 1);
    }
  }
}

function pushTelegraph(rt: RealtimeState, enemy: RtEnemy | null, tg: Omit<RtTelegraph, 'id' | 'elapsed' | 'resolved'>): RtTelegraph {
  const full: RtTelegraph = {
    ...tg,
    id: createRtId(rt, 'tg'),
    elapsed: 0,
    resolved: false,
  };
  rt.telegraphs.push(full);
  if (enemy) {
    enemy.activeTelegraphId = full.id;
  }
  return full;
}

function queueConeAttack(
  rt: RealtimeState,
  enemy: RtEnemy,
  kind: RtEnemy['attackKind'],
  angle: number,
  duration: number,
  range: number,
  arcRad: number,
  damage: number,
  color: RtTelegraph['color'],
  effectTag: 'bite' | 'sweep'
): void {
  enemy.facingAngle = angle;
  enemy.facingRight = Math.cos(angle) >= -0.05;
  enemy.state = 'windup';
  enemy.stateTimer = duration;
  enemy.attackKind = kind;
  enemy.hasHitCurrentSwing = false;
  pushTelegraph(rt, enemy, {
    sourceId: enemy.id,
    owner: 'enemy',
    shape: 'cone',
    x: enemy.x,
    y: enemy.y,
    angle,
    radius: range,
    arcRad,
    duration,
    damage,
    color,
    effectTag,
  });
}

function makeEnemyExtraBlock(rt: RealtimeState, enemy: RtEnemy): (tx: number, ty: number) => boolean {
  return (tx: number, ty: number) => {
    const t = rt.core.tiles[ty]?.[tx];
    if (!t) return true;
    if (isSafeZoneSector(t.sector)) return true;
    if (enemy.isBoss && t.sector !== 'boss_arena') return true;
    return false;
  };
}

function decayEnemyDots(rt: RealtimeState, enemy: RtEnemy, dt: number, events: RtEvent[], cb: RtAiCallbacks): boolean {
  if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);

  // Poison DoT
  if (enemy.poisonTimer > 0) {
    enemy.poisonTimer = Math.max(0, enemy.poisonTimer - dt);
    enemy.poisonTickTimer -= dt;
    if (enemy.poisonTickTimer <= 0 && !enemy.isDummy) {
      enemy.poisonTickTimer = 0.9;
      const dmg = enemy.isBoss ? 3 : 2;
      enemy.hp = Math.max(0, enemy.hp - dmg);
      rt.totalDamageDealt += dmg;
      enemy.hitFlash = 0.08;
      cb.addFloatingText(rt, enemy.x, enemy.y - enemy.radius - 0.3, `-${dmg}`, '#7ef089', 0.9);
      cb.addParticles(rt, enemy.x, enemy.y, '#5ad66f', 4, 1.4);
      if (enemy.hp <= 0) {
        cb.onEnemyKilled(rt, enemy, events);
        return true;
      }
    }
  } else {
    enemy.poisonTickTimer = 0.85;
  }

  // Burn DoT
  if (enemy.burnTimer > 0) {
    enemy.burnTimer = Math.max(0, enemy.burnTimer - dt);
    enemy.burnTickTimer -= dt;
    if (enemy.burnTickTimer <= 0 && !enemy.isDummy) {
      enemy.burnTickTimer = 0.75;
      const dmg = enemy.isBoss ? 4 : 3;
      enemy.hp = Math.max(0, enemy.hp - dmg);
      rt.totalDamageDealt += dmg;
      enemy.lastDamagedByFire = true;
      enemy.hitFlash = 0.09;
      cb.addFloatingText(rt, enemy.x, enemy.y - enemy.radius - 0.45, `-${dmg}`, '#ff9442', 0.95);
      cb.addParticles(rt, enemy.x, enemy.y, '#ff7726', 5, 1.8, -0.6);
      if (enemy.hp <= 0) {
        cb.onEnemyKilled(rt, enemy, events);
        return true;
      }
    }
  } else {
    enemy.burnTickTimer = 0.75;
  }

  // Bleed DoT
  if (enemy.bleedTimer > 0) {
    enemy.bleedTimer = Math.max(0, enemy.bleedTimer - dt);
    enemy.bleedTickTimer -= dt;
    if (enemy.bleedTickTimer <= 0 && !enemy.isDummy) {
      enemy.bleedTickTimer = 0.88;
      const dmg = enemy.isBoss ? 4 : 3;
      enemy.hp = Math.max(0, enemy.hp - dmg);
      rt.totalDamageDealt += dmg;
      enemy.hitFlash = 0.08;
      cb.addFloatingText(rt, enemy.x, enemy.y - enemy.radius - 0.35, `-${dmg}`, '#ff5c6c', 0.9);
      cb.addParticles(rt, enemy.x, enemy.y, '#c82032', 4, 1.5, 2.2);
      if (enemy.hp <= 0) {
        cb.onEnemyKilled(rt, enemy, events);
        return true;
      }
    }
  } else {
    enemy.bleedTickTimer = 0.9;
  }

  return false;
}

function checkBossPhaseTransitions(rt: RealtimeState, boss: RtEnemy, events: RtEvent[], cb: RtAiCallbacks): void {
  const pct = boss.hp / Math.max(1, boss.maxHp);
  const diff = DIFFICULTIES[rt.core.difficulty];

  // Phase 2 (<50% HP): Cave-in roar + falling rocks + 2 boss_add big_rats
  if (pct < 0.5 && !boss.caveInTriggered) {
    boss.caveInTriggered = true;
    boss.phase = 2;
    cb.addShake(rt, 8.5, 0.4);
    cb.addHitstop(rt, 0.055);
    cb.setScreenFlash(rt, '#ff4030', 0.22);
    cb.addCallout(rt, 'ОБВАЛ В ЗАЛЕ!', '#ff9666', 2.2);
    cb.addFloatingText(rt, boss.x, boss.y - 1.15, 'ОБВАЛ!', '#ffaa66', 1.25);
    appendLog(rt.core, 'danger', '[ ОБВАЛ! ] От рёва Гигантской крысы рушатся камни свода, и из трещин вылезают крысы!');
    pushToast(rt.core, '[ ОБВАЛ В ЗАЛЕ БОССА! ]', 'crimson');
    events.push({ type: 'BOSS_PHASE', x: Math.floor(boss.x), y: Math.floor(boss.y), worldX: boss.x, worldY: boss.y, text: 'ОБВАЛ', sfx: 'boss_roar' });

    // Pick 5 rock impact spots inside boss arena (1 near player, 4 spread around)
    const rockSpots: Array<{ x: number; y: number }> = [
      { x: rt.player.x, y: rt.player.y },
    ];
    for (let i = 0; i < 4; i++) {
      let rx = 70 + rngInt(rt.core.rngState, 0, 16);
      let ry = 9 + rngInt(rt.core.rngState, 0, 17);
      const t = rt.core.tiles[ry]?.[rx];
      if (!t || !t.walkable || t.sector !== 'boss_arena') {
        rx = 74 + (i % 2) * 8;
        ry = 12 + Math.floor(i / 2) * 10;
      }
      rockSpots.push({ x: rx + 0.5, y: ry + 0.5 });
    }
    for (const sp of rockSpots) {
      pushTelegraph(rt, null, {
        sourceId: 'boss_cavein',
        owner: 'hazard',
        shape: 'circle',
        x: sp.x,
        y: sp.y,
        angle: 0,
        radius: 1.45,
        duration: 1.05,
        damage: Math.max(8, Math.round(boss.attack * 0.9)),
        color: 'crimson',
        effectTag: 'cave_in',
      });
    }

    // Spawn 2 boss_add_* big_rats
    const candidateSpawns = [
      { x: 70, y: 14 },
      { x: 85, y: 25 },
      { x: 70, y: 25 },
      { x: 85, y: 13 },
    ];
    let spawned = 0;
    for (const sp of candidateSpawns) {
      if (spawned >= 2) break;
      const t = rt.core.tiles[sp.y]?.[sp.x];
      if (!t || !t.walkable) continue;
      if (dist(sp.x + 0.5, sp.y + 0.5, rt.player.x, rt.player.y) < 2.2) continue;
      spawnCoreAndRtRat(rt, `boss_add_${rt.core.nextUid++}`, 'big_rat', sp.x, sp.y, 'boss_arena', true);
      cb.addParticles(rt, sp.x + 0.5, sp.y + 0.5, '#a89070', 10, 2.5);
      spawned++;
    }
  }

  // Phase 3 (<20% HP): Berserk!
  if (pct < 0.2 && !boss.berserkTriggered) {
    boss.berserkTriggered = true;
    boss.phase = 3;
    boss.moveSpeed = getEnemyMoveSpeed('giant_rat_boss', 3);
    if (diff.bossBerserkImmuneToParalysis) {
      boss.stunTimer = 0;
      boss.staggerTimer = 0;
    }
    cb.addShake(rt, 10, 0.45);
    cb.addHitstop(rt, 0.06);
    cb.setScreenFlash(rt, '#ff2030', 0.3);
    cb.addCallout(rt, 'БЕРСЕРК!', '#ff4d60', 2.4);
    cb.addFloatingText(rt, boss.x, boss.y - 1.2, 'БЕРСЕРК!', '#ff4d60', 1.35);
    cb.addParticles(rt, boss.x, boss.y, '#ff2b40', 22, 4.2);
    appendLog(
      rt.core,
      'danger',
      diff.bossBerserkImmuneToParalysis
        ? '[ ФАЗА 3: БЕРСЕРК! ] Гигантская крыса впадает в безумие! Скорость резко растёт, оглушение больше не действует!'
        : '[ ФАЗА 3: БЕРСЕРК! ] Гигантская крыса впадает в ярость! Скорость и темп атак резко выросли!'
    );
    pushToast(rt.core, '[ БЕРСЕРК! ]', 'crimson');
    events.push({ type: 'BOSS_PHASE', x: Math.floor(boss.x), y: Math.floor(boss.y), worldX: boss.x, worldY: boss.y, text: 'БЕРСЕРК', sfx: 'boss_roar' });
  }
}

export function stepEnemies(rt: RealtimeState, dt: number, events: RtEvent[], cb: RtAiCallbacks): void {
  const diff = DIFFICULTIES[rt.core.difficulty];
  const p = rt.player;
  const playerTile = rt.core.tiles[Math.floor(p.y)]?.[Math.floor(p.x)];
  const playerInSafe = isWorldTileSafe(rt.core, p.x, p.y);
  const playerInBossArena = playerTile?.sector === 'boss_arena';

  let foundBossId: string | null = null;
  const count = rt.enemies.length;

  for (let i = 0; i < count; i++) {
    const e = rt.enemies[i]!;
    if (!e.alive) continue;

    // Decay status timers & DoTs (even for dummy)
    const diedFromDot = decayEnemyDots(rt, e, dt, events, cb);
    if (diedFromDot) continue;

    if (e.isDummy) continue;

    if (e.armorBrokenTimer > 0) e.armorBrokenTimer = Math.max(0, e.armorBrokenTimer - dt);
    if (e.offBalanceTimer > 0) e.offBalanceTimer = Math.max(0, e.offBalanceTimer - dt);
    if (e.speedBuffTimer > 0) e.speedBuffTimer = Math.max(0, e.speedBuffTimer - dt);
    if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
    if (e.warcryCooldown > 0) e.warcryCooldown = Math.max(0, e.warcryCooldown - dt);
    if (e.spitCooldown > 0) e.spitCooldown = Math.max(0, e.spitCooldown - dt);
    if (e.chargeCooldown > 0) e.chargeCooldown = Math.max(0, e.chargeCooldown - dt);
    if (e.slamCooldown > 0) e.slamCooldown = Math.max(0, e.slamCooldown - dt);

    // Boss phase transitions run before stun so Phase 3 can break stun on True Mode!
    if (e.isBoss && e.alerted) {
      checkBossPhaseTransitions(rt, e, events, cb);
      // Intense crimson berserk aura pulse during Phase 3 (deterministic, does not perturb rngState)
      if (e.phase >= 3 && Math.floor((rt.elapsed - dt) * 9) !== Math.floor(rt.elapsed * 9)) {
        const ang = (rt.elapsed * 5.7) % (Math.PI * 2);
        const rx = e.x + Math.cos(ang) * (e.radius * 0.85);
        const ry = e.y + Math.sin(ang) * (e.radius * 0.85);
        rt.particles.push({
          x: rx,
          y: ry,
          vx: Math.cos(ang) * 0.9,
          vy: Math.sin(ang) * 0.9 - 1.4,
          color: Math.floor(rt.elapsed * 18) % 2 === 0 ? '#ff2b40' : '#ff8c3a',
          size: 3,
          life: 0.34,
          maxLife: 0.34,
          gravity: -1.6,
        });
        if (rt.particles.length > 160) rt.particles.splice(0, rt.particles.length - 160);
      }
    }

    const extraBlock = makeEnemyExtraBlock(rt, e);

    // Apply knockback smoothly even when staggered/stunned
    if (Math.abs(e.knockVx) > 0.05 || Math.abs(e.knockVy) > 0.05) {
      const moved = moveCircleSlide(rt.core, e.x, e.y, e.knockVx * dt, e.knockVy * dt, e.radius, extraBlock);
      e.x = moved.x;
      e.y = moved.y;
      const damp = Math.exp(-11 * dt);
      e.knockVx *= damp;
      e.knockVy *= damp;
    } else {
      e.knockVx = 0;
      e.knockVy = 0;
    }

    // Stun / stagger pause
    const immuneToStun = e.isBoss && e.phase >= 3 && diff.bossBerserkImmuneToParalysis;
    if (immuneToStun) {
      e.stunTimer = 0;
    }
    if (e.stunTimer > 0 || e.staggerTimer > 0) {
      e.stunTimer = Math.max(0, e.stunTimer - dt);
      e.staggerTimer = Math.max(0, e.staggerTimer - dt);
      if (e.activeTelegraphId && e.state !== 'charge') {
        cancelEnemyTelegraph(rt, e);
      } else if (e.state === 'charge') {
        cancelEnemyTelegraph(rt, e);
      }
      e.state = 'stagger';
      e.vx = 0;
      e.vy = 0;
      if (e.isBoss && e.alerted) foundBossId = e.id;
      continue;
    } else if (e.state === 'stagger') {
      e.state = e.alerted ? 'chase' : 'idle';
    }

    const d = dist(e.x, e.y, p.x, p.y);
    const angleToPlayer = Math.atan2(p.y - e.y, p.x - e.x);

    // Boss activation strictly when player enters boss_arena (or boss was already attacked!)
    if (e.isBoss) {
      if (playerInBossArena) {
        if (!e.alerted) {
          e.alerted = true;
          e.state = 'chase';
          events.push({ type: 'SFX', sfx: 'boss_roar', x: Math.floor(e.x), y: Math.floor(e.y), worldX: e.x, worldY: e.y });
          cb.addShake(rt, 6, 0.35);
          cb.addCallout(rt, 'ГИГАНТСКАЯ КРЫСА!', '#ff5c6c', 2.0);
        }
        foundBossId = e.id;
      } else if (e.alerted) {
        foundBossId = e.id;
      } else {
        continue;
      }
    } else {
      const def = MONSTERS[e.defId];
      const vision = (def?.visionRange ?? 7) + 0.5;
      if (playerInSafe) {
        if (e.alerted) {
          e.alerted = false;
          cancelEnemyTelegraph(rt, e);
          e.state = e.patrolPoints.length > 0 ? 'patrol' : 'idle';
        }
      } else if (!e.alerted) {
        if (d <= vision && hasContinuousLOS(rt.core, e.x, e.y, p.x, p.y)) {
          e.alerted = true;
          e.state = 'chase';
          events.push({
            type: 'SFX',
            sfx: e.defId === 'alpha_rat' ? 'boss_roar' : 'rat_squeak',
            x: Math.floor(e.x),
            y: Math.floor(e.y),
            worldX: e.x,
            worldY: e.y,
          });
          if (e.defId === 'alpha_rat') {
            alertPack(rt, e, 7.5);
          }
        }
      } else if (d > 16) {
        e.alerted = false;
        e.state = e.patrolPoints.length > 0 ? 'patrol' : 'idle';
      }
    }

    // Active charging boss!
    if (e.state === 'charge') {
      e.stateTimer -= dt;
      const moveX = e.chargeDirX * e.chargeSpeed * dt;
      const moveY = e.chargeDirY * e.chargeSpeed * dt;
      const moved = moveCircleSlide(rt.core, e.x, e.y, moveX, moveY, e.radius, extraBlock);
      e.x = moved.x;
      e.y = moved.y;
      e.walkPhase = (e.walkPhase + dt * 5.2) % 1;
      cb.addParticles(rt, e.x, e.y + 0.2, '#b09d82', 2, 1.8);

      // Check player hit once during charge
      if (!e.hasHitCurrentSwing && !playerInSafe && dist(e.x, e.y, p.x, p.y) <= e.radius + p.radius + 0.14) {
        e.hasHitCurrentSwing = true;
        const kx = e.chargeDirX * 8.5;
        const ky = e.chargeDirY * 8.5;
        cb.damagePlayer(rt, e.chargeDamage, `${e.name} (разбег)`, {
          events,
          knockX: kx,
          knockY: ky,
          attacker: e,
          canParry: true,
          guardBreak: true,
          bleedChance: 0.35,
        });
      }

      // Check if boss slammed into a PILLAR tile!
      const probeX = e.x + e.chargeDirX * (e.radius + 0.32);
      const probeY = e.y + e.chargeDirY * (e.radius + 0.32);
      const probeTx = Math.floor(probeX);
      const probeTy = Math.floor(probeY);
      const hitPillarTile =
        (moved.hitTile && rt.core.tiles[moved.hitTile.y]?.[moved.hitTile.x]?.kind === 'pillar') ||
        rt.core.tiles[probeTy]?.[probeTx]?.kind === 'pillar';

      if (hitPillarTile) {
        cancelEnemyTelegraph(rt, e);
        e.hp = Math.max(1, e.hp - 18);
        if (immuneToStun) {
          e.staggerTimer = Math.max(e.staggerTimer, 0.9);
        } else {
          e.stunTimer = 3.2;
        }
        e.offBalanceTimer = 4.0;
        e.state = 'stagger';
        e.stateTimer = 0;
        e.knockVx = -e.chargeDirX * 2.5;
        e.knockVy = -e.chargeDirY * 2.5;
        cb.addShake(rt, 9.5, 0.38);
        cb.addHitstop(rt, 0.085);
        cb.setScreenFlash(rt, '#f5c542', 0.2);
        cb.addCallout(rt, 'ОГЛУШЕНИЕ!', '#ffd15c', 2.0);
        cb.addFloatingText(rt, e.x, e.y - 1.1, '-18', '#ffd15c', 1.25);
        cb.addFloatingText(rt, e.x, e.y - 1.55, 'ОГЛУШЕНИЕ!', '#ffe680', 1.1);
        cb.addParticles(rt, probeTx + 0.5, probeTy + 0.5, '#c9bfa8', 18, 4.5, 3.0);
        appendLog(
          rt.core,
          'skill',
          `[ ОГЛУШЕНИЕ! ] ${e.name} со всего разбега врезается в колонну (-18 HP, ${
            immuneToStun ? 'ошеломлена на 0.9 сек!' : 'оглушена на 3.2 сек!'
          })`
        );
        pushToast(rt.core, '[ БОСС ОГЛУШЁН О КОЛОННУ! ]', 'gold');
        events.push({
          type: 'PILLAR_STUN',
          x: Math.floor(e.x),
          y: Math.floor(e.y),
          worldX: e.x,
          worldY: e.y,
          text: 'ОГЛУШЕНИЕ!',
          sfx: 'pillar_crash',
          shakeIntensity: 9,
          shakeDuration: 0.35,
          hitstop: 0.085,
        });
        continue;
      }

      if (moved.hitX || moved.hitY || e.stateTimer <= 0) {
        cancelEnemyTelegraph(rt, e);
        e.state = 'recover';
        e.stateTimer = 0.65;
        e.offBalanceTimer = 1.6;
        cb.addShake(rt, 4.0, 0.2);
      }
      continue;
    }

    // Windup holds enemy in place (keeping telegraph anchored to enemy for cones!)
    if (e.state === 'windup') {
      e.vx = 0;
      e.vy = 0;
      e.stateTimer -= dt;
      if (e.activeTelegraphId) {
        const tg = rt.telegraphs.find((t) => t.id === e.activeTelegraphId);
        if (tg && tg.shape === 'cone') {
          tg.x = e.x;
          tg.y = e.y;
        }
      }
      // Fallback recovery if telegraph was externally removed
      if (e.stateTimer <= -0.15 && !e.activeTelegraphId) {
        e.state = 'chase';
      }
      continue;
    }

    if (e.state === 'attack' || e.state === 'recover') {
      e.vx = 0;
      e.vy = 0;
      e.stateTimer -= dt;
      if (e.stateTimer <= 0) {
        e.state = e.alerted ? 'chase' : e.patrolPoints.length > 0 ? 'patrol' : 'idle';
      }
      continue;
    }

    // Alerted chase + archetype attack selection
    if (e.alerted) {
      e.facingAngle = angleToPlayer;
      e.facingRight = Math.cos(angleToPlayer) >= -0.05;

      const hasLos = hasContinuousLOS(rt.core, e.x, e.y, p.x, p.y, true);
      const cdScale = e.isBoss && e.phase >= 3 ? 0.65 : 1.0;

      if (!playerInSafe && e.attackCooldown <= 0 && hasLos) {
        if (e.isBoss) {
          if (e.chargeCooldown <= 0 && d >= 2.8 && d <= 8.2) {
            e.chargeCooldown = 6.2 * cdScale;
            e.attackCooldown = 1.6 * cdScale;
            e.state = 'windup';
            e.stateTimer = 0.92;
            e.attackKind = 'charge';
            e.hasHitCurrentSwing = false;
            e.chargeDirX = Math.cos(angleToPlayer);
            e.chargeDirY = Math.sin(angleToPlayer);
            e.chargeDamage = Math.round(e.attack * (e.phase >= 3 ? 1.35 : 1.25));
            pushTelegraph(rt, e, {
              sourceId: e.id,
              owner: 'enemy',
              shape: 'line',
              x: e.x,
              y: e.y,
              angle: angleToPlayer,
              radius: 8.5,
              width: 1.6,
              duration: 0.92,
              damage: e.chargeDamage,
              color: 'crimson',
              label: 'РАЗБЕГ',
            });
            events.push({ type: 'SFX', sfx: 'boss_charge_warn', worldX: e.x, worldY: e.y });
            cb.addCallout(rt, 'РАЗБЕГ!', '#ff6270', 1.0);
            continue;
          }
          if (e.slamCooldown <= 0 && d <= 3.1) {
            e.slamCooldown = 5.2 * cdScale;
            e.attackCooldown = 1.45 * cdScale;
            e.state = 'windup';
            e.stateTimer = 0.88;
            e.attackKind = 'tail_slam';
            pushTelegraph(rt, e, {
              sourceId: e.id,
              owner: 'enemy',
              shape: 'circle',
              x: e.x,
              y: e.y,
              angle: 0,
              radius: 3.1,
              duration: 0.88,
              damage: Math.round(e.attack * (e.phase >= 3 ? 1.3 : 1.15)),
              color: 'crimson',
              effectTag: 'tail_slam',
            });
            events.push({ type: 'SFX', sfx: 'boss_roar', worldX: e.x, worldY: e.y });
            continue;
          }
          if (d <= 2.45) {
            e.attackCooldown = 1.2 * cdScale;
            queueConeAttack(
              rt,
              e,
              'bite',
              angleToPlayer,
              0.7 * cdScale,
              2.7,
              1.8,
              Math.round(e.attack * (e.phase >= 3 ? 1.2 : 1.0)),
              'crimson',
              'bite'
            );
            continue;
          }
        } else if (e.defId === 'alpha_rat') {
          if (e.warcryCooldown <= 0 && d <= 6.5) {
            e.warcryCooldown = 7.5;
            e.attackCooldown = 1.2;
            e.state = 'windup';
            e.stateTimer = 0.68;
            e.attackKind = 'warcry';
            pushTelegraph(rt, e, {
              sourceId: e.id,
              owner: 'enemy',
              shape: 'circle',
              x: e.x,
              y: e.y,
              angle: 0,
              radius: 5.0,
              duration: 0.68,
              damage: 0,
              color: 'amber',
              label: 'ВОЙ СТАИ',
            });
            events.push({ type: 'SFX', sfx: 'boss_roar', worldX: e.x, worldY: e.y });
            continue;
          }
          if (d <= 1.65) {
            e.attackCooldown = 1.45;
            e.lungeHitsLeft = 1;
            queueConeAttack(rt, e, 'double_lunge', angleToPlayer, 0.68, 1.85, 1.35, e.attack, 'crimson', 'bite');
            continue;
          }
        } else if (e.defId === 'plague_rat') {
          if (e.spitCooldown <= 0 && d >= 1.8 && d <= 6.2) {
            e.spitCooldown = 3.6;
            e.attackCooldown = 1.25;
            e.state = 'windup';
            e.stateTimer = 0.72;
            e.attackKind = 'spit';
            pushTelegraph(rt, e, {
              sourceId: e.id,
              owner: 'enemy',
              shape: 'circle',
              x: p.x,
              y: p.y,
              angle: 0,
              radius: 1.25,
              duration: 0.72,
              damage: Math.max(4, Math.round(e.attack * 0.85)),
              color: 'poison',
              effectTag: 'spit',
            });
            events.push({ type: 'SFX', sfx: 'rat_squeak', worldX: e.x, worldY: e.y });
            continue;
          }
          if (d <= 1.35) {
            e.attackCooldown = 1.25;
            queueConeAttack(rt, e, 'bite', angleToPlayer, 0.62, 1.55, 1.2, e.attack, 'poison', 'bite');
            continue;
          }
        } else if (e.defId === 'armored_rat') {
          if (d <= 1.5) {
            e.attackCooldown = 1.45;
            queueConeAttack(
              rt,
              e,
              'bite',
              angleToPlayer,
              0.75,
              1.75,
              1.35,
              Math.round(e.attack * 1.25),
              'amber',
              'bite'
            );
            continue;
          }
        } else if (e.defId === 'mature_rat') {
          if (d <= 1.55) {
            e.attackCooldown = 1.2;
            queueConeAttack(rt, e, 'sweep', angleToPlayer, 0.65, 1.8, 1.65, e.attack, 'crimson', 'sweep');
            continue;
          }
        } else {
          // big_rat
          if (d <= 1.35) {
            e.attackCooldown = 1.1;
            queueConeAttack(rt, e, 'bite', angleToPlayer, 0.58, 1.55, 1.2, e.attack, 'crimson', 'bite');
            continue;
          }
        }
      }

      // Compute steering vector with archetype spacing (plague_rat kites!)
      let dirX = Math.cos(angleToPlayer);
      let dirY = Math.sin(angleToPlayer);
      if (e.defId === 'plague_rat') {
        if (d < 2.6) {
          dirX = -dirX * 0.85;
          dirY = -dirY * 0.85;
        } else if (d <= 4.7) {
          // Subtle strafe
          dirX = -Math.sin(angleToPlayer) * 0.55;
          dirY = Math.cos(angleToPlayer) * 0.55;
        }
      } else if (d < e.radius + p.radius + 0.15) {
        dirX = 0;
        dirY = 0;
      }

      // Soft separation between living enemies so rat packs surround naturally!
      let sepX = 0;
      let sepY = 0;
      for (let j = 0; j < rt.enemies.length; j++) {
        if (i === j) continue;
        const other = rt.enemies[j]!;
        if (!other.alive || other.isDummy) continue;
        const minSep = e.radius + other.radius + 0.25;
        const dx = e.x - other.x;
        const dy = e.y - other.y;
        const dd = Math.hypot(dx, dy);
        if (dd > 0.001 && dd < minSep) {
          const push = ((minSep - dd) / minSep) * 1.4;
          sepX += (dx / dd) * push;
          sepY += (dy / dd) * push;
        }
      }

      let mx = dirX + sepX;
      let my = dirY + sepY;
      const mLen = Math.hypot(mx, my);
      if (mLen > 0.01) {
        mx /= mLen;
        my /= mLen;
        const speed = e.moveSpeed * (e.speedBuffTimer > 0 ? 1.32 : 1.0);
        const moved = moveCircleSlide(rt.core, e.x, e.y, mx * speed * dt, my * speed * dt, e.radius, extraBlock);
        e.vx = (moved.x - e.x) / Math.max(dt, 0.0001);
        e.vy = (moved.y - e.y) / Math.max(dt, 0.0001);
        e.x = moved.x;
        e.y = moved.y;
        e.walkPhase = (e.walkPhase + dt * (1.8 + speed * 0.45)) % 1;
      } else {
        e.vx = 0;
        e.vy = 0;
      }
      continue;
    }

    // Patrol calmly between waypoints
    if (e.patrolPoints.length > 0) {
      const wp = e.patrolPoints[e.patrolIndex % e.patrolPoints.length]!;
      const wd = dist(e.x, e.y, wp.x, wp.y);
      if (wd <= 0.25) {
        e.patrolIndex = (e.patrolIndex + 1) % e.patrolPoints.length;
        e.vx = 0;
        e.vy = 0;
      } else {
        const wa = Math.atan2(wp.y - e.y, wp.x - e.x);
        const speed = e.moveSpeed * 0.55;
        const moved = moveCircleSlide(
          rt.core,
          e.x,
          e.y,
          Math.cos(wa) * speed * dt,
          Math.sin(wa) * speed * dt,
          e.radius,
          extraBlock
        );
        e.x = moved.x;
        e.y = moved.y;
        e.facingAngle = wa;
        e.facingRight = Math.cos(wa) >= -0.05;
        e.walkPhase = (e.walkPhase + dt * 1.9) % 1;
        if (moved.hitX && moved.hitY) {
          e.patrolIndex = (e.patrolIndex + 1) % e.patrolPoints.length;
        }
      }
    }
  }

  rt.activeBossId = foundBossId;
}

function alertPack(rt: RealtimeState, alpha: RtEnemy, radius: number): void {
  let rallied = 0;
  for (const ally of rt.enemies) {
    if (!ally.alive || ally.id === alpha.id || ally.isDummy || ally.isBoss) continue;
    if (dist(ally.x, ally.y, alpha.x, alpha.y) <= radius) {
      if (!ally.alerted) rallied++;
      ally.alerted = true;
      ally.state = 'chase';
    }
  }
  if (rallied > 0) {
    appendLog(rt.core, 'danger', `${alpha.name} издаёт пронзительный вой — стая (${rallied} крыс) бросается к вам!`);
  }
}

export function stepTelegraphs(rt: RealtimeState, dt: number, events: RtEvent[], cb: RtAiCallbacks): void {
  const p = rt.player;

  for (let i = rt.telegraphs.length - 1; i >= 0; i--) {
    const tg = rt.telegraphs[i]!;
    if (tg.resolved) {
      rt.telegraphs.splice(i, 1);
      continue;
    }

    tg.elapsed += dt;
    if (tg.elapsed < tg.duration) continue;
    tg.resolved = true;

    // Ainshar dramatic trial judgment beam
    if (tg.effectTag === 'ainshar_trial' || tg.shape === 'ainshar_beam') {
      cb.onAinsharTrialResolve(rt, events);
      rt.telegraphs.splice(i, 1);
      continue;
    }

    // Cave-in falling rocks (Boss Phase 2)
    if (tg.effectTag === 'cave_in') {
      cb.addParticles(rt, tg.x, tg.y, '#9c9282', 16, 4.0, 4.5);
      cb.addShake(rt, 5.0, 0.2);
      events.push({ type: 'SFX', sfx: 'pillar_crash', worldX: tg.x, worldY: tg.y });
      if (dist(p.x, p.y, tg.x, tg.y) <= tg.radius + p.radius) {
        cb.damagePlayer(rt, tg.damage, 'Обвал камней', {
          events,
          knockX: (p.x - tg.x) * 3,
          knockY: (p.y - tg.y) * 3,
          canParry: false,
          zoneHint: 'head',
        });
      }
      // Optionally leave subtle rubble crater if plain unoccupied stone tile
      const rtx = Math.floor(tg.x);
      const rty = Math.floor(tg.y);
      const ct = rt.core.tiles[rty]?.[rtx];
      if (ct && ct.kind === 'stone_floor' && ct.sector === 'boss_arena' && !ct.decor) {
        ct.decor = 'rubble_small';
      }
      rt.telegraphs.splice(i, 1);
      continue;
    }

    // Plague Rat toxic spit pool
    if (tg.effectTag === 'spit') {
      rt.pools.push({
        id: createRtId(rt, 'pool'),
        kind: 'poison',
        x: tg.x,
        y: tg.y,
        radius: tg.radius,
        life: 5.5,
        maxLife: 5.5,
        tickTimer: 0.45,
        source: 'enemy',
      });
      cb.addParticles(rt, tg.x, tg.y, '#6bd968', 14, 3.0);
      events.push({ type: 'SFX', sfx: 'splash', worldX: tg.x, worldY: tg.y });
      if (dist(p.x, p.y, tg.x, tg.y) <= tg.radius + p.radius) {
        cb.damagePlayer(rt, tg.damage, 'Чумной плевок', {
          events,
          canParry: false,
          poisonChance: 0.85,
          feverChance: 0.25,
        });
      }
      const src = rt.enemies.find((m) => m.id === tg.sourceId);
      if (src) {
        if (src.activeTelegraphId === tg.id) src.activeTelegraphId = null;
        src.state = 'recover';
        src.stateTimer = 0.45;
      }
      rt.telegraphs.splice(i, 1);
      continue;
    }

    // Enemy sourced telegraphs
    const src = rt.enemies.find((m) => m.id === tg.sourceId);
    if (!src || !src.alive || src.stunTimer > 0) {
      rt.telegraphs.splice(i, 1);
      continue;
    }
    if (src.activeTelegraphId === tg.id) src.activeTelegraphId = null;

    // Alpha Rat warcry buff pulse
    if (src.attackKind === 'warcry' && tg.shape === 'circle' && tg.damage === 0) {
      cb.addParticles(rt, src.x, src.y, '#ffc94d', 18, 4.5);
      cb.addCallout(rt, 'ВОЙ СТАИ!', '#ffd15c', 1.4);
      alertPack(rt, src, 8.0);
      for (const ally of rt.enemies) {
        if (!ally.alive || ally.isDummy || ally.isBoss) continue;
        if (dist(ally.x, ally.y, src.x, src.y) <= tg.radius) {
          ally.speedBuffTimer = 5.0;
          ally.alerted = true;
          if (ally.state === 'idle' || ally.state === 'patrol') ally.state = 'chase';
          cb.addFloatingText(rt, ally.x, ally.y - 0.6, 'УСКОРЕНИЕ', '#ffd15c', 0.78);
        }
      }
      src.state = 'recover';
      src.stateTimer = 0.42;
      rt.telegraphs.splice(i, 1);
      continue;
    }

    // Boss Charge transition: windup -> high-speed line rush!
    if (tg.shape === 'line' && src.isBoss) {
      src.state = 'charge';
      src.stateTimer = 0.92;
      src.chargeDirX = Math.cos(tg.angle);
      src.chargeDirY = Math.sin(tg.angle);
      src.chargeSpeed = src.phase >= 3 ? 11.8 : 10.5;
      src.chargeDamage = tg.damage;
      src.hasHitCurrentSwing = false;
      src.activeTelegraphId = null;
      events.push({ type: 'SFX', sfx: 'dash_whoosh', worldX: src.x, worldY: src.y });
      cb.addParticles(rt, src.x, src.y + 0.3, '#cbb89e', 10, 3.0);
      rt.telegraphs.splice(i, 1);
      continue;
    }

    // Boss Tail Slam AoE circle
    if (tg.effectTag === 'tail_slam') {
      cb.addShake(rt, 7.5, 0.32);
      cb.addParticles(rt, src.x, src.y, '#ff684a', 22, 5.2, 1.5);
      cb.addSlashArc(rt, {
        x: src.x,
        y: src.y,
        angle: src.facingAngle,
        arcRad: Math.PI * 2,
        radius: tg.radius,
        life: 0.28,
        maxLife: 0.28,
        color: '#ff6644',
        coreColor: '#fff2cc',
        style: 'slam',
        flip: false,
        comboStep: 2,
      });
      events.push({ type: 'SFX', sfx: 'heavy_slam', worldX: src.x, worldY: src.y });
      if (!isWorldTileSafe(rt.core, p.x, p.y) && dist(p.x, p.y, src.x, src.y) <= tg.radius + p.radius) {
        const ka = Math.atan2(p.y - src.y, p.x - src.x);
        cb.damagePlayer(rt, tg.damage, `${src.name} (удар хвостом)`, {
          events,
          knockX: Math.cos(ka) * 9.5,
          knockY: Math.sin(ka) * 9.5,
          attacker: src,
          canParry: true,
          guardBreak: true,
        });
      }
      src.state = 'recover';
      src.stateTimer = src.phase >= 3 ? 0.45 : 0.7;
      rt.telegraphs.splice(i, 1);
      continue;
    }

    // Standard melee bite / sweep cone
    const lungeAmt = src.isBoss ? 0.35 : 0.55;
    const extraBlock = makeEnemyExtraBlock(rt, src);
    const lunged = moveCircleSlide(
      rt.core,
      src.x,
      src.y,
      Math.cos(tg.angle) * lungeAmt,
      Math.sin(tg.angle) * lungeAmt,
      src.radius,
      extraBlock
    );
    src.x = lunged.x;
    src.y = lunged.y;

    cb.addSlashArc(rt, {
      x: src.x,
      y: src.y,
      angle: tg.angle,
      arcRad: tg.arcRad ?? 1.2,
      radius: tg.radius,
      life: 0.18,
      maxLife: 0.18,
      color: tg.color === 'poison' ? '#62e368' : tg.color === 'amber' ? '#ffb347' : '#ff4d5c',
      coreColor: '#ffffff',
      style: tg.effectTag === 'sweep' ? 'slash' : 'bite',
      flip: src.lungeHitsLeft > 0,
      comboStep: src.isBoss ? 2 : 0,
    });
    events.push({ type: 'SFX', sfx: 'rat_squeak', worldX: src.x, worldY: src.y });

    if (
      !isWorldTileSafe(rt.core, p.x, p.y) &&
      circleInCone(src.x, src.y, tg.angle, tg.radius, tg.arcRad ?? 1.2, p.x, p.y, p.radius)
    ) {
      cb.damagePlayer(rt, tg.damage, src.name, {
        events,
        knockX: Math.cos(tg.angle) * (src.isBoss ? 6.5 : 3.8),
        knockY: Math.sin(tg.angle) * (src.isBoss ? 6.5 : 3.8),
        attacker: src,
        canParry: true,
        guardBreak: src.defId === 'armored_rat',
        poisonChance: src.defId === 'plague_rat' ? 0.5 : 0,
        feverChance: rngChance(rt.core.rngState, 0.08) ? 1 : 0,
        bleedChance: src.isBoss ? 0.3 : src.defId === 'alpha_rat' ? 0.25 : 0.1,
      });
    }

    // Alpha Rat double lunge follow-up!
    if (src.defId === 'alpha_rat' && src.lungeHitsLeft > 0 && src.alive && src.stunTimer <= 0) {
      src.lungeHitsLeft -= 1;
      const followAngle = Math.atan2(p.y - src.y, p.x - src.x);
      queueConeAttack(rt, src, 'double_lunge', followAngle, 0.38, 1.9, 1.45, Math.round(src.attack * 1.1), 'crimson', 'bite');
    } else {
      src.state = 'recover';
      src.stateTimer = src.isBoss && src.phase >= 3 ? 0.32 : 0.48;
      src.attackKind = 'none';
    }

    rt.telegraphs.splice(i, 1);
  }
}

export function isTileSolidForProjectile(rt: RealtimeState, tx: number, ty: number): boolean {
  return isTileSolid(rt.core, tx, ty);
}
