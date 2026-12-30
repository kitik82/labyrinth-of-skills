import { DIFFICULTIES } from '../../content/difficulty.ts';
import { MONSTERS } from '../../content/monsters.ts';
import type {
  BodyZone,
  GameEvent,
  GameState,
  MonsterEntity,
  ProjectileEntity,
  SectorId,
} from '../types/index.ts';
import { rngChance, rngInt, rngPick } from '../engine/rng.ts';
import {
  chebyshev,
  getMonsterAt,
  getNpcAt,
  inBounds,
  isMonsterHiddenFromPlayer,
  isSafeZoneSector,
  isWalkable,
  manhattan,
} from '../world/grid.ts';
import { hasLineOfSight } from '../world/fov.ts';
import { findPath } from '../world/pathfinding.ts';
import { addOrRefreshStatus, hasStatus, removeStatus } from '../combat/statuses.ts';
import { appendLog, pushToast, showOnceHint } from '../progression/skillEngine.ts';

export interface GoblinAICallbacks {
  resolveMonsterAttack: (m: MonsterEntity) => void;
  applyMagicDamage: (rawDmg: number, sourceLabel: string, inActiveCombat?: boolean) => number;
  applyConfusion: (dc: number, reason: string, inActiveCombat?: boolean) => boolean;
}

const TARGET_ZONES: ReadonlyArray<BodyZone> = [
  'head',
  'torso',
  'leftArm',
  'rightArm',
  'leftLeg',
  'rightLeg',
];

const CARDINAL_DIRS: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

function isGoblinAlly(m: MonsterEntity): boolean {
  if (!m.alive || m.isDummy || m.isNpcSpar) return false;
  if (m.role?.startsWith('orc_') || m.defId.startsWith('orc_')) return false;
  return m.defId.startsWith('goblin_') || m.defId.startsWith('hobgoblin_') || (m.role !== undefined && m.role !== 'lakiratas_servant');
}

function hasNearbyWarBanner(state: GameState, x: number, y: number, radius = 5): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > radius) continue;
      const t = state.tiles[y + dy]?.[x + dx];
      if (t && t.kind === 'war_banner') return true;
    }
  }
  return false;
}

function spawnGoblinLordAdds(state: GameState, mon: MonsterEntity, events: GameEvent[]): number {
  const diff = DIFFICULTIES[state.difficulty];
  const def = MONSTERS.goblin_assassin;
  if (!def) return 0;

  // Prefer iron_grate_floor tiles inside f3_throne_hall
  const candidates: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      const t = state.tiles[y]?.[x];
      if (!t || t.sector !== 'f3_throne_hall' || t.kind !== 'iron_grate_floor') continue;
      if (x === state.player.x && y === state.player.y) continue;
      if (getMonsterAt(state, x, y)) continue;
      candidates.push({ x, y });
    }
  }
  // Fallback: adjacent walkable floor tiles inside throne hall
  if (candidates.length < 2) {
    for (const d of CARDINAL_DIRS) {
      const nx = mon.x + d.dx * 2;
      const ny = mon.y + d.dy * 2;
      if (canStepInto(state, nx, ny, { allowedSector: 'f3_throne_hall' })) {
        candidates.push({ x: nx, y: ny });
      }
    }
  }

  let spawned = 0;
  for (const sp of candidates) {
    if (spawned >= 2) break;
    const maxHp = Math.max(1, Math.round(def.maxHp * diff.ratHpMult));
    state.monsters.push({
      id: `boss_add_f3_${spawned}_${state.nextUid++}`,
      defId: 'goblin_assassin',
      name: def.name,
      x: sp.x,
      y: sp.y,
      homeX: sp.x,
      homeY: sp.y,
      patrolPoints: [],
      patrolIndex: 0,
      hp: maxHp,
      maxHp,
      energy: 0,
      facingX: Math.sign(state.player.x - sp.x),
      facingY: Math.sign(state.player.y - sp.y),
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
      sector: 'f3_throne_hall',
      isBoss: false,
      isDummy: false,
      isNpcSpar: false,
      role: 'goblin_assassin',
      stealthed: true,
      stealthRevealed: false,
      summonedPhase2: true,
    });
    spawned += 1;
  }
  if (spawned > 0) {
    events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'war_horn' });
  }
  return spawned;
}

function canStepInto(
  state: GameState,
  nx: number,
  ny: number,
  options: { allowSafeZone?: boolean; allowedSector?: SectorId } = {}
): boolean {
  if (!inBounds(state, nx, ny)) return false;
  if (!isWalkable(state, nx, ny)) return false;
  const tile = state.tiles[ny]?.[nx];
  if (!tile) return false;
  if (!options.allowSafeZone && isSafeZoneSector(tile.sector)) return false;
  if (options.allowedSector && tile.sector !== options.allowedSector) return false;
  if (state.player.x === nx && state.player.y === ny) return false;
  if (getMonsterAt(state, nx, ny)) return false;
  if (getNpcAt(state, nx, ny)) return false;
  return true;
}

function tryMoveTo(
  state: GameState,
  mon: MonsterEntity,
  nx: number,
  ny: number,
  options: { allowSafeZone?: boolean; allowedSector?: SectorId } = {}
): boolean {
  if (!canStepInto(state, nx, ny, options)) return false;
  mon.facingX = Math.sign(nx - mon.x);
  mon.facingY = Math.sign(ny - mon.y);
  mon.x = nx;
  mon.y = ny;
  return true;
}

function stepToward(
  state: GameState,
  mon: MonsterEntity,
  tx: number,
  ty: number,
  options: { maxSteps?: number; allowSafeZone?: boolean; allowedSector?: SectorId } = {}
): boolean {
  const path = findPath(state, mon.x, mon.y, tx, ty, {
    ignoreMonsterId: mon.id,
    allowSafeZone: options.allowSafeZone ?? false,
    maxSteps: options.maxSteps ?? 80,
  });
  const step = path[0];
  if (!step) return false;
  return tryMoveTo(state, mon, step.x, step.y, options);
}

function stepAwayFrom(
  state: GameState,
  mon: MonsterEntity,
  fx: number,
  fy: number,
  options: { allowedSector?: SectorId } = {}
): boolean {
  const curDist = manhattan(mon.x, mon.y, fx, fy);
  let bestX = mon.x;
  let bestY = mon.y;
  let bestDist = curDist;

  for (const d of CARDINAL_DIRS) {
    const nx = mon.x + d.dx;
    const ny = mon.y + d.dy;
    if (!canStepInto(state, nx, ny, { allowedSector: options.allowedSector })) continue;
    const nd = manhattan(nx, ny, fx, fy);
    if (nd > bestDist) {
      bestDist = nd;
      bestX = nx;
      bestY = ny;
    }
  }

  if (bestX !== mon.x || bestY !== mon.y) {
    return tryMoveTo(state, mon, bestX, bestY, { allowedSector: options.allowedSector });
  }
  return false;
}

function fireProjectile(
  state: GameState,
  mon: MonsterEntity,
  kind: ProjectileEntity['kind'],
  targetX: number,
  targetY: number,
  damage: number,
  stepsPerTurn: number,
  rangeLeft: number
): boolean {
  const dx = Math.sign(targetX - mon.x);
  const dy = Math.sign(targetY - mon.y);
  if (dx === 0 && dy === 0) return false;

  mon.facingX = dx;
  mon.facingY = dy;
  state.projectiles.push({
    id: `pr_${state.nextUid++}`,
    kind,
    x: mon.x,
    y: mon.y,
    dx,
    dy,
    owner: 'enemy',
    damage,
    stepsPerTurn,
    rangeLeft,
    alive: true,
    targetZone: kind === 'arcane_bolt' ? undefined : rngPick(state.rngState, TARGET_ZONES),
  });
  return true;
}

function isAlongLungeLine(
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  px: number,
  py: number
): boolean {
  if (px === tx && py === ty) return true;
  const dirX = Math.sign(tx - ox);
  const dirY = Math.sign(ty - oy);
  if (dirX === 0 && dirY === 0) return false;

  for (let step = 1; step <= 2; step++) {
    if (ox + dirX * step === px && oy + dirY * step === py) {
      return true;
    }
  }
  return false;
}

function queueMeleeTelegraph(
  state: GameState,
  mon: MonsterEntity,
  damage: number,
  logText: string,
  danger = false
): void {
  const p = state.player;
  mon.facingX = Math.sign(p.x - mon.x);
  mon.facingY = Math.sign(p.y - mon.y);
  const roll = rngInt(state.rngState, 0, 2);
  const targetZone: BodyZone = roll === 0 ? 'torso' : roll === 1 ? 'leftArm' : 'rightLeg';
  mon.telegraph = {
    kind: 'claw_swipe',
    targetX: p.x,
    targetY: p.y,
    expectedDamage: damage,
    targetZone,
  };
  appendLog(state, danger ? 'danger' : 'combat', logText);
}

function patrolOrIdle(
  state: GameState,
  mon: MonsterEntity,
  allowedSector?: SectorId
): void {
  if (mon.patrolPoints.length > 0 && rngChance(state.rngState, 0.55)) {
    const wp = mon.patrolPoints[mon.patrolIndex];
    if (!wp) return;
    if (mon.x === wp.x && mon.y === wp.y) {
      mon.patrolIndex = (mon.patrolIndex + 1) % mon.patrolPoints.length;
      return;
    }
    const moved = stepToward(state, mon, wp.x, wp.y, { maxSteps: 40, allowedSector });
    if (!moved && rngChance(state.rngState, 0.35)) {
      mon.patrolIndex = (mon.patrolIndex + 1) % mon.patrolPoints.length;
    }
    return;
  }

  if (rngChance(state.rngState, 0.25)) {
    const dx = rngInt(state.rngState, -1, 1);
    const dy = dx === 0 ? rngInt(state.rngState, -1, 1) : 0;
    const nx = mon.x + dx;
    const ny = mon.y + dy;
    if (manhattan(nx, ny, mon.homeX, mon.homeY) <= 3) {
      tryMoveTo(state, mon, nx, ny, { allowedSector });
    }
  }
}

export function pickNextGoblinTarget(
  state: GameState,
  mon: MonsterEntity,
  events: GameEvent[],
  cb: GoblinAICallbacks
): void {
  const diff = DIFFICULTIES[state.difficulty];
  const def = MONSTERS[mon.defId];
  if (!def || mon.isDummy) return;

  const p = state.player;
  const dist = manhattan(mon.x, mon.y, p.x, p.y);
  const cheb = chebyshev(mon.x, mon.y, p.x, p.y);
  const role = mon.role ?? def.role;
  const playerTile = state.tiles[p.y]?.[p.x];
  const playerInSafe = playerTile ? isSafeZoneSector(playerTile.sector) : false;
  const isServant = role === 'lakiratas_servant';
  const isShaman = role === 'shaman';
  const isLord = role === 'goblin_lord';
  const isCrusher = role === 'hobgoblin_crusher';
  const isAssassin = role === 'goblin_assassin';
  const isMage = role === 'goblin_mage';
  const bannerBonus = !isServant && hasNearbyWarBanner(state, mon.x, mon.y, 5) ? 3 : 0;
  const allowedSector: SectorId | undefined = isServant
    ? 'lakiratas_altar'
    : isLord
      ? 'f3_throne_hall'
      : mon.isBoss || isShaman
        ? 'f2_boss_sanctum'
        : undefined;

  if ((mon.hopCooldown ?? 0) > 0) {
    mon.hopCooldown = (mon.hopCooldown ?? 1) - 1;
  }
  if ((mon.disarmCooldown ?? 0) > 0) {
    mon.disarmCooldown = (mon.disarmCooldown ?? 1) - 1;
  }

  if (isShaman || isLord) {
    mon.bombWardActive = true;
  }

  // Lakiratas Servant stays inside the altar room and can awaken mid-fight
  if (isServant) {
    const playerInAltar = playerTile?.sector === 'lakiratas_altar';
    if (!playerInAltar) {
      mon.alerted = false;
      mon.inCombat = false;
      mon.telegraph = null;
      if (mon.x !== mon.homeX || mon.y !== mon.homeY) {
        stepToward(state, mon, mon.homeX, mon.homeY, { allowedSector: 'lakiratas_altar' });
      }
      return;
    }

    mon.activeCombatTurns = (mon.activeCombatTurns ?? 0) + 1;
    if (!mon.awakened && (mon.hp <= mon.maxHp * 0.5 || mon.activeCombatTurns >= 6)) {
      mon.awakened = true;
      mon.phase = 2;
      mon.name = 'Слуга Лакиратаса [Пробуждённый]';
      const awkHp = Math.max(1, Math.round(210 * diff.bossHpMult));
      mon.maxHp = awkHp;
      mon.hp = awkHp;
      removeStatus(mon.statuses, 'paralysis');
      if (!p.floorProgress) p.floorProgress = {};
      if (!p.floorProgress[2]) {
        p.floorProgress[2] = { bossDefeated: false, bossArenaEntered: false, bossArenaLeft: false };
      }
      p.floorProgress[2].altarState = 'awakened';
      appendLog(
        state,
        'danger',
        '[ ПРОБУЖДЕНИЕ! ] Багровый огонь охватывает алтарь — ложная оболочка рассыпается, и Слуга Лакиратаса предстаёт в истинной силе!'
      );
      pushToast(state, '[ СЛУГА ЛАКИРАТАСА ПРОБУДИЛСЯ! ]', 'crimson');
      events.push({
        type: 'BOSS_PHASE',
        x: mon.x,
        y: mon.y,
        text: 'ПРОБУЖДЕНИЕ',
        sfx: 'altar_pulse',
      });
    }
  }

  // Shaman boss tracks active turns only when player is inside the sanctum
  if (isShaman) {
    const playerInSanctum = playerTile?.sector === 'f2_boss_sanctum';
    if (!playerInSanctum) {
      mon.alerted = false;
      mon.inCombat = false;
      mon.telegraph = null;
      return;
    }
    mon.activeCombatTurns = (mon.activeCombatTurns ?? 0) + 1;
    mon.alerted = true;
    mon.inCombat = true;
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  }

  // Goblin Lord tracks active turns & phase transitions inside the throne hall
  if (isLord) {
    const playerInThrone = playerTile?.sector === 'f3_throne_hall';
    if (!playerInThrone) {
      mon.alerted = false;
      mon.inCombat = false;
      mon.telegraph = null;
      return;
    }
    mon.activeCombatTurns = (mon.activeCombatTurns ?? 0) + 1;
    mon.alerted = true;
    mon.inCombat = true;
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;

    if (!mon.summonedPhase2 && mon.hp <= mon.maxHp * 0.65 && mon.telegraph?.kind !== 'lord_warcry') {
      if (mon.phase < 2) mon.phase = 2;
      mon.telegraph = {
        kind: 'lord_warcry',
        targetX: mon.x,
        targetY: mon.y,
        expectedDamage: 0,
      };
      appendLog(
        state,
        'danger',
        `[ ФАЗА II ] ${mon.name} вздымает глефу и готовит боевой клич, скрежеща цепями у решёток!`
      );
      pushToast(state, '[ ПОВЕЛИТЕЛЬ ГОБЛИНОВ: ФАЗА II ]', 'crimson');
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'ФАЗА II', sfx: 'war_horn' });
      return;
    }
    if (mon.summonedPhase2 && mon.phase < 3 && mon.hp <= mon.maxHp * 0.3 && mon.telegraph?.kind !== 'lord_warcry') {
      mon.phase = 3;
      mon.telegraph = null;
      appendLog(
        state,
        'danger',
        `[ ФАЗА III: ЯРОСТЬ ] ${mon.name} захлёбывается боевым безумием — удары ускоряются, глефа ищет голову!`
      );
      pushToast(state, '[ ЯРОСТЬ ПОВЕЛИТЕЛЯ! ]', 'crimson');
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'ФАЗА III', sfx: 'war_horn' });
    }
  }

  // Status checks
  if (hasStatus(mon.statuses, 'paralysis')) {
    mon.telegraph = null;
    return;
  }

  if (hasStatus(mon.statuses, 'off_balance')) {
    mon.telegraph = null;
    return;
  }

  const isTrueAwakened = mon.defId === 'lakiratas_servant_awakened';
  if (!isTrueAwakened && hasStatus(mon.statuses, 'frost_slow') && state.turn % 2 === 0) {
    return;
  }

  // Execute active telegraph first
  if (mon.telegraph) {
    const tg = mon.telegraph;

    if (tg.kind === 'horn_call') {
      let rallied = 0;
      for (const ally of state.monsters) {
        if (ally.id === mon.id || !isGoblinAlly(ally)) continue;
        if (manhattan(ally.x, ally.y, mon.x, mon.y) <= 8) {
          if (!ally.alerted) rallied += 1;
          ally.alerted = true;
          ally.inCombat = true;
          ally.lastKnownPlayerX = p.x;
          ally.lastKnownPlayerY = p.y;
        }
      }
      mon.hornUsed = true;
      mon.telegraph = null;
      appendLog(
        state,
        'danger',
        rallied > 0
          ? `${mon.name} трубит в боевой рог — тревога поднимает ${rallied} гоблинов поблизости!`
          : `${mon.name} протяжно трубит в боевой рог, созывая подмогу!`
      );
      pushToast(state, '[ БОЕВОЙ РОГ ГОБЛИНОВ! ]', 'crimson');
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'РОГ ТРЕВОГИ', sfx: 'war_horn' });
      return;
    }

    if (tg.kind === 'bow_aim') {
      const arrowDmg = Math.round(def.attack * diff.ratDmgMult);
      const fired = fireProjectile(
        state,
        mon,
        'arrow_regular',
        tg.targetX,
        tg.targetY,
        arrowDmg,
        2,
        8
      );
      mon.telegraph = null;
      if (fired) {
        appendLog(state, 'combat', `${mon.name} спускает тетиву и выпускает стрелу!`);
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'bow_twang' });
      }
      return;
    }

    if (tg.kind === 'arcane_cast') {
      const boltDmg = tg.expectedDamage > 0 ? tg.expectedDamage : Math.round((mon.defId === 'goblin_shaman' ? 22 : 16) * diff.ratDmgMult);
      const fired = fireProjectile(state, mon, 'arcane_bolt', tg.targetX, tg.targetY, boltDmg, 2, 8);
      mon.telegraph = null;
      if (fired) {
        appendLog(state, 'danger', `${mon.name} выпускает сгусток тёмной магии!`);
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'arcane_cast' });
      }
      return;
    }

    if (tg.kind === 'rune_blast') {
      mon.telegraph = null;
      if (!playerInSafe && p.x === tg.targetX && p.y === tg.targetY) {
        const blastDmg = tg.expectedDamage > 0 ? tg.expectedDamage : Math.round(24 * diff.ratDmgMult);
        cb.applyMagicDamage(blastDmg, `Рунный взрыв (${mon.name})`, true);
        if (!state.isDead) {
          cb.applyConfusion(58, `Шёпот рун (${mon.name})`, true);
        }
      } else {
        appendLog(state, 'combat', 'Вы успеваете сойти с рунного круга — взрыв бьёт по пустому камню!');
      }
      return;
    }

    if (tg.kind === 'spear_lunge') {
      if (!playerInSafe && isAlongLungeLine(mon.x, mon.y, tg.targetX, tg.targetY, p.x, p.y)) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} промахивается копьём мимо цели и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    if (tg.kind === 'crimson_cleave') {
      const inHitZone =
        !playerInSafe &&
        ((p.x === tg.targetX && p.y === tg.targetY) ||
          cheb <= 1 ||
          (dist <= 2 && manhattan(tg.targetX, tg.targetY, p.x, p.y) <= 1));
      if (inHitZone) {
        const hpBefore = p.hp;
        cb.resolveMonsterAttack(mon);
        if (mon.defId === 'lakiratas_servant_awakened' && p.hp < hpBefore && mon.alive) {
          const heal = 9;
          mon.hp = Math.min(mon.maxHp, mon.hp + heal);
          appendLog(state, 'danger', `${mon.name} похищает кровь и восстанавливает +${heal} HP!`);
        }
      } else {
        appendLog(state, 'combat', `Вы ускользаете от багрового рассечения (${mon.name})!`);
      }
      mon.telegraph = null;
      return;
    }

    if (tg.kind === 'disarm_sweep') {
      const inHitZone = !playerInSafe && ((p.x === tg.targetX && p.y === tg.targetY) || cheb <= 1);
      if (inHitZone) {
        const hpBefore = p.hp;
        cb.resolveMonsterAttack(mon);
        if (mon.defId === 'lakiratas_servant_awakened' && p.hp < hpBefore && mon.alive) {
          const heal = 9;
          mon.hp = Math.min(mon.maxHp, mon.hp + heal);
          appendLog(state, 'danger', `${mon.name} похищает кровь и восстанавливает +${heal} HP!`);
        }
        if (!state.isDead) {
          addOrRefreshStatus(p.statuses, 'disarmed', 2, 1);
          appendLog(
            state,
            'danger',
            `${mon.name} выбивает оружие из ваших рук! Вы обезоружены на 2 хода — в такой миг выручает «Упрямство безоружного»!`
          );
          events.push({ type: 'SFX', x: p.x, y: p.y, sfx: 'disarm_clang' });
        }
      } else {
        appendLog(state, 'combat', `Вы уводите оружие от подсечки (${mon.name})!`);
      }
      mon.telegraph = null;
      return;
    }

    if (tg.kind === 'shield_brace') {
      addOrRefreshStatus(mon.statuses, 'shield_brace', 2, 1);
      mon.telegraph = null;
      appendLog(state, 'combat', `${mon.name} смыкает щит, прикрывая проход!`);
      return;
    }

    if (tg.kind === 'lord_warcry') {
      mon.telegraph = null;
      mon.summonedPhase2 = true;
      const spawned = spawnGoblinLordAdds(state, mon, events);
      if (!playerInSafe) {
        cb.applyConfusion(60, 'Боевой клич Повелителя гоблинов', true);
      }
      appendLog(
        state,
        'danger',
        spawned > 0
          ? `${mon.name} оглушительно ревёт — из боковых решёток выскальзывают ${spawned} лазутчика-убийцы!`
          : `${mon.name} оглушительно ревёт, сотрясая своды зала!`
      );
      return;
    }

    if (tg.kind === 'crusher_slam') {
      if (!playerInSafe && ((p.x === tg.targetX && p.y === tg.targetY) || cheb <= 1)) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} с грохотом крушит пустой камень и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    if (tg.kind === 'assassin_ambush') {
      mon.stealthed = false;
      mon.stealthRevealed = true;
      if (!playerInSafe && cheb <= 2) {
        if (cheb > 1) {
          stepToward(state, mon, p.x, p.y, { maxSteps: 3, allowedSector });
        }
        if (chebyshev(mon.x, mon.y, p.x, p.y) <= 1) {
          cb.resolveMonsterAttack(mon);
        } else {
          appendLog(state, 'combat', `${mon.name} выскакивает из тени, но вы успеваете отпрянуть!`);
        }
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 1, 1);
        appendLog(state, 'combat', `Вы выводите ${mon.name} на пустое место — удар из тени сорван!`);
      }
      mon.telegraph = null;
      return;
    }

    if (tg.kind === 'lord_execution') {
      const inHitZone =
        !playerInSafe &&
        ((p.x === tg.targetX && p.y === tg.targetY) ||
          cheb <= 1 ||
          (dist <= 2 && manhattan(tg.targetX, tg.targetY, p.x, p.y) <= 1));
      if (inHitZone) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(
          state,
          'combat',
          `Вы уходите от казни глефой — ${mon.name} пролетает мимо и открывается для контрудара!`
        );
      }
      mon.telegraph = null;
      return;
    }

    // Default melee telegraph (claw_swipe, etc.)
    if (!playerInSafe && p.x === tg.targetX && p.y === tg.targetY && cheb <= 1) {
      cb.resolveMonsterAttack(mon);
      if (role === 'skirmisher' && !state.isDead && (mon.hopCooldown ?? 0) <= 0) {
        const hopped = stepAwayFrom(state, mon, p.x, p.y, { allowedSector });
        if (hopped) {
          mon.hopCooldown = 3;
          appendLog(state, 'combat', `${mon.name} резко отскакивает назад после укола!`);
        }
      }
    } else if (role === 'skirmisher' || role === 'guard') {
      addOrRefreshStatus(mon.statuses, 'off_balance', 1, 1);
      appendLog(state, 'combat', `${mon.name} рассекает пустой воздух и теряет темп!`);
    }
    mon.telegraph = null;
    return;
  }

  // Non-boss safe zone respect: stop at boundary and patrol/hold
  if (playerInSafe && !mon.isBoss && !isServant) {
    mon.alerted = false;
    mon.inCombat = false;
    patrolOrIdle(state, mon, allowedSector);
    return;
  }

  // Vision & alerting
  const canSee = !playerInSafe && hasLineOfSight(state, mon.x, mon.y, p.x, p.y, def.visionRange);
  if (isServant) {
    mon.alerted = true;
    mon.inCombat = true;
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  } else if (isShaman) {
    // Already alerted inside sanctum above
  } else if (role === 'guard' && playerTile?.sector === 'f2_boss_sanctum') {
    mon.alerted = true;
    mon.inCombat = true;
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  } else if (canSee) {
    if (!mon.alerted) {
      mon.alerted = true;
      mon.inCombat = true;
      if (!isMonsterHiddenFromPlayer(mon)) {
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'rat_squeak' });
      }
    }
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  }

  if (!mon.alerted || mon.lastKnownPlayerX === null || mon.lastKnownPlayerY === null) {
    patrolOrIdle(state, mon, allowedSector);
    return;
  }

  mon.turnsFought += 1;

  // Role-specific tactical decisions
  if (role === 'drummer') {
    if (!mon.hornUsed && dist <= 7 && canSee) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'horn_call',
        targetX: mon.x,
        targetY: mon.y,
        expectedDamage: 0,
      };
      appendLog(state, 'danger', `${mon.name} подносит боевой рог к губам — можно успеть прервать!`);
      return;
    }
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} отмахивается колотушкой!`);
      return;
    }
    if (dist < 3) {
      if (stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) return;
    } else if (dist > 5) {
      stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
      return;
    }
    return;
  }

  if (role === 'archer') {
    if (dist <= 7 && canSee && dist >= 2) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'bow_aim',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round((def.attack + bannerBonus) * diff.ratDmgMult),
      };
      appendLog(
        state,
        'danger',
        `${mon.name} натягивает тетиву — уйдите с линии выстрела или прикройтесь щитом!`
      );
      showOnceHint(state, 'hint_bow_aim', 'Лучник целится — уйдите с красной линии или нажмите [B] Блок');
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'bow_draw' });
      return;
    }
    if (dist === 1) {
      if (stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) return;
      const pokeDmg = Math.round((def.attack * 0.75 + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, pokeDmg, `${mon.name} в панике тычет древком лука!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (role === 'shield') {
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} замахивается из-за щита!`);
      return;
    }
    if (dist <= 3 && !hasStatus(mon.statuses, 'shield_brace')) {
      addOrRefreshStatus(mon.statuses, 'shield_brace', 2, 1);
      appendLog(state, 'combat', `${mon.name} поднимает щит в защитную стойку!`);
      stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (role === 'spear') {
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} готовит короткий укол копьём!`);
      return;
    }
    const aligned = mon.x === p.x || mon.y === p.y || (Math.abs(mon.x - p.x) === 1 && Math.abs(mon.y - p.y) === 1);
    if (dist === 2 && aligned && canSee) {
      const dmg = Math.round((def.attack * 1.15 + bannerBonus) * diff.ratDmgMult);
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'spear_lunge',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: dmg,
        targetZone: rngChance(state.rngState, 0.5) ? 'torso' : 'leftArm',
      };
      appendLog(state, 'danger', `${mon.name} отводит копьё назад — готовит выпад на 2 клетки!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (role === 'skirmisher') {
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} метит кинжалом в незащищённое место!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (role === 'guard') {
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.bossDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} обрушивает тяжёлый удар охраны!`, true);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (isShaman) {
    const guardAlive = state.monsters.some((m) => m.alive && m.role === 'guard');
    if (dist === 1 && guardAlive) {
      if (stepAwayFrom(state, mon, p.x, p.y, { allowedSector: 'f2_boss_sanctum' })) {
        return;
      }
    }

    const cycle = (mon.activeCombatTurns ?? 1) % 3;
    if (cycle === 0) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'rune_blast',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round(24 * diff.ratDmgMult),
      };
      appendLog(state, 'danger', `${mon.name} чертит горящую руну прямо под вашими ногами!`);
      return;
    }

    if (cycle === 2 && canSee) {
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'arcane_cast' });
      cb.applyConfusion(56, 'Шёпот рун шамана', true);
      return;
    }

    if (canSee) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'arcane_cast',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round(22 * diff.ratDmgMult),
      };
      appendLog(state, 'danger', `${mon.name} поднимает посох — готовит чародейский разряд!`);
      return;
    }

    stepToward(state, mon, p.x, p.y, { allowedSector: 'f2_boss_sanctum' });
    return;
  }

  if (isServant) {
    const enragedMult = isTrueAwakened && mon.hp <= mon.maxHp * 0.4 ? 1.22 : 1.0;
    const disarmDmg = Math.round((isTrueAwakened ? 52 : mon.awakened ? 30 : 20) * enragedMult);
    const cleaveDmg = Math.round((isTrueAwakened ? 70 : mon.awakened ? 42 : 28) * enragedMult);
    if (
      dist <= 1 &&
      (mon.disarmCooldown ?? 0) <= 0 &&
      (mon.awakened || rngChance(state.rngState, 0.35))
    ) {
      mon.disarmCooldown = isTrueAwakened ? 3 : 4;
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'disarm_sweep',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round(disarmDmg * diff.bossDmgMult),
        targetZone: 'rightArm',
      };
      appendLog(state, 'danger', `${mon.name} закручивает клинок, метя прямо в вашу кисть (Обезоруживание)!`);
      return;
    }

    if (dist <= 2) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'crimson_cleave',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round(cleaveDmg * diff.bossDmgMult),
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} заносит багровый меч для широкого рассечения!`);
      return;
    }

    stepToward(state, mon, p.x, p.y, { allowedSector: 'lakiratas_altar' });
    return;
  }

  if (isAssassin) {
    if (dist <= 2 && canSee && mon.stealthed && !mon.stealthRevealed) {
      const dmg = Math.round((def.attack * 1.35 + bannerBonus) * diff.ratDmgMult);
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'assassin_ambush',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: dmg,
        targetZone: rngChance(state.rngState, 0.5) ? 'leftArm' : 'rightLeg',
      };
      appendLog(state, 'danger', 'Воздух сгущается рядом с вами — скрытый силуэт заносит клинок!');
      return;
    }
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} метит стилетом в щель брони!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (isCrusher) {
    if (dist === 1 && (mon.disarmCooldown ?? 0) <= 0) {
      mon.disarmCooldown = 3;
      const dmg = Math.round((def.attack * 1.35 + bannerBonus) * diff.ratDmgMult);
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'crusher_slam',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: dmg,
        targetZone: rngChance(state.rngState, 0.5) ? 'head' : 'torso',
      };
      appendLog(state, 'danger', `${mon.name} высоко поднимает молот — отойдите, удар дробит кости!`);
      return;
    }
    if (dist === 1) {
      const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
      queueMeleeTelegraph(state, mon, dmg, `${mon.name} замахивается тяжёлым молотом!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (isMage) {
    const allyAlive = state.monsters.some((m) => m.alive && m.id !== mon.id && isGoblinAlly(m) && manhattan(m.x, m.y, mon.x, mon.y) <= 7);
    if (dist === 1 && allyAlive) {
      if (stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) return;
    }
    const cycle = mon.turnsFought % 2;
    if (cycle === 0 && canSee && dist <= 7) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'rune_blast',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round((20 + bannerBonus) * diff.ratDmgMult),
      };
      appendLog(state, 'danger', `${mon.name} зажигает руну под вашими ногами!`);
      return;
    }
    if (canSee && dist <= 8) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'arcane_cast',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round((16 + bannerBonus) * diff.ratDmgMult),
      };
      appendLog(state, 'danger', `${mon.name} собирает в ладонях тёмный разряд!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  if (isLord) {
    const p3Mult = mon.phase >= 3 ? 1.18 : 1.0;
    const baseDmg = (def.attack + bannerBonus) * p3Mult;
    if (mon.phase >= 3 && dist <= 2 && (mon.activeCombatTurns ?? 1) % 2 === 0) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'lord_execution',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round(baseDmg * 1.45 * diff.bossDmgMult),
        targetZone: 'head',
      };
      appendLog(state, 'danger', `${mon.name} раскручивает глефу для казнящего рассечения!`);
      return;
    }
    const aligned = mon.x === p.x || mon.y === p.y || (Math.abs(mon.x - p.x) === 1 && Math.abs(mon.y - p.y) === 1);
    if (dist === 2 && aligned && canSee) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'spear_lunge',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: Math.round(baseDmg * 1.2 * diff.bossDmgMult),
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} готовит стремительный выпад глефой на 2 клетки!`);
      return;
    }
    if (dist === 1) {
      queueMeleeTelegraph(
        state,
        mon,
        Math.round(baseDmg * diff.bossDmgMult),
        `${mon.name} обрушивает тяжёлую глефу!`,
        true
      );
      return;
    }
    stepToward(state, mon, p.x, p.y, { allowedSector: 'f3_throne_hall' });
    return;
  }

  // Fallback melee/approach
  if (dist === 1) {
    const dmg = Math.round((def.attack + bannerBonus) * diff.ratDmgMult);
    queueMeleeTelegraph(state, mon, dmg, `${mon.name} готовится к удару!`);
  } else if (!stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector })) {
    if (mon.x === mon.lastKnownPlayerX && mon.y === mon.lastKnownPlayerY) {
      mon.alerted = false;
    }
  }
}
