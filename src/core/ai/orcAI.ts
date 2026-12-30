import { DIFFICULTIES } from '../../content/difficulty.ts';
import { MONSTERS } from '../../content/monsters.ts';
import type {
  BodyZone,
  GameEvent,
  GameState,
  MonsterDef,
  MonsterEntity,
  MonsterRole,
  SectorId,
} from '../types/index.ts';
import { rngChance, rngInt, rngPick } from '../engine/rng.ts';
import {
  chebyshev,
  getMonsterAt,
  getNpcAt,
  inBounds,
  isSafeZoneSector,
  isTransparent,
  isWalkable,
  manhattan,
} from '../world/grid.ts';
import { hasLineOfSight } from '../world/fov.ts';
import { findPath } from '../world/pathfinding.ts';
import { addOrRefreshStatus, hasStatus, removeStatus } from '../combat/statuses.ts';
import { appendLog, pushToast } from '../progression/skillEngine.ts';

export interface OrcAICallbacks {
  resolveMonsterAttack: (m: MonsterEntity) => void;
  applyMagicDamage: (rawDmg: number, sourceLabel: string, inActiveCombat?: boolean) => number;
  applyDisarm: (turns: number, sourceLabel: string) => void;
  pushPlayer: (dx: number, dy: number, steps: number, sourceLabel: string) => void;
  igniteArenaPhase2?: (mon: MonsterEntity) => void;
  spawnAshAt?: (cx: number, cy: number, radius: number) => void;
}

const ORC_ROLES: ReadonlySet<MonsterRole> = new Set([
  'orc_swordsman',
  'orc_spearman',
  'orc_brawler',
  'orc_elite',
  'orc_warrior_boss',
]);

const CARDINAL_DIRS: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

const LIMB_ZONES: ReadonlyArray<BodyZone> = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

export function isOrcRole(role?: MonsterRole): boolean {
  return role !== undefined && ORC_ROLES.has(role);
}

function calcDamage(state: GameState, mon: MonsterEntity, def: MonsterDef, mult: number): number {
  const diff = DIFFICULTIES[state.difficulty];
  return Math.max(1, Math.round(def.attack * (mon.isBoss ? diff.bossDmgMult : diff.ratDmgMult) * mult));
}

function pickTorsoOrArm(state: GameState): BodyZone {
  const roll = rngInt(state.rngState, 0, 3);
  if (roll <= 1) return 'torso';
  return roll === 2 ? 'leftArm' : 'rightArm';
}

function pickArmOrLeg(state: GameState): BodyZone {
  return rngPick(state.rngState, LIMB_ZONES);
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
  options: { maxSteps?: number; allowedSector?: SectorId } = {}
): boolean {
  const path = findPath(state, mon.x, mon.y, tx, ty, {
    ignoreMonsterId: mon.id,
    allowSafeZone: false,
    maxSteps: options.maxSteps ?? 80,
  });
  const step = path[0];
  if (!step) return false;
  return tryMoveTo(state, mon, step.x, step.y, { allowSafeZone: false, allowedSector: options.allowedSector });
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
    if (!canStepInto(state, nx, ny, { allowSafeZone: false, allowedSector: options.allowedSector })) continue;
    const nd = manhattan(nx, ny, fx, fy);
    if (nd > bestDist) {
      bestDist = nd;
      bestX = nx;
      bestY = ny;
    }
  }

  if (bestX !== mon.x || bestY !== mon.y) {
    return tryMoveTo(state, mon, bestX, bestY, { allowSafeZone: false, allowedSector: options.allowedSector });
  }
  return false;
}

function isStraightLine(ox: number, oy: number, tx: number, ty: number): boolean {
  const dx = tx - ox;
  const dy = ty - oy;
  if (dx === 0 && dy === 0) return false;
  return dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
}

function hasClearRayTiles(state: GameState, ox: number, oy: number, tx: number, ty: number): boolean {
  if (!isStraightLine(ox, oy, tx, ty)) return false;
  const sx = Math.sign(tx - ox);
  const sy = Math.sign(ty - oy);
  const steps = Math.max(Math.abs(tx - ox), Math.abs(ty - oy));
  for (let i = 1; i < steps; i++) {
    const cx = ox + sx * i;
    const cy = oy + sy * i;
    if (!inBounds(state, cx, cy) || !isTransparent(state, cx, cy)) {
      return false;
    }
  }
  return true;
}

function isAlongImpaleRay(
  state: GameState,
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  px: number,
  py: number
): boolean {
  if (!isStraightLine(ox, oy, tx, ty)) return px === tx && py === ty;
  const sx = Math.sign(tx - ox);
  const sy = Math.sign(ty - oy);
  for (let step = 1; step <= 2; step++) {
    const cx = ox + sx * step;
    const cy = oy + sy * step;
    if (!inBounds(state, cx, cy)) break;
    if (cx === px && cy === py) return true;
    if (!isTransparent(state, cx, cy)) break;
  }
  return false;
}

function isSolidBarrier(state: GameState, x: number, y: number): boolean {
  if (!inBounds(state, x, y)) return true;
  const tile = state.tiles[y]?.[x];
  if (!tile) return true;
  return (
    tile.kind === 'pillar' ||
    tile.kind === 'wall' ||
    tile.kind === 'secret_wall' ||
    tile.kind === 'mural_wall' ||
    tile.kind === 'arrow_slit_wall' ||
    tile.kind === 'house_wall' ||
    tile.kind === 'door_boss'
  );
}

function patrolOrIdle(state: GameState, mon: MonsterEntity, allowedSector?: SectorId): void {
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
      tryMoveTo(state, mon, nx, ny, { allowSafeZone: false, allowedSector });
    }
  }
}

function tryEnterIronGuard(state: GameState, mon: MonsterEntity, cooldown: number): void {
  addOrRefreshStatus(mon.statuses, 'orc_guard', 2, 1);
  mon.guardCooldown = cooldown;
  appendLog(state, 'combat', `${mon.name} поднимает тяжёлый клинок в Железную стойку!`);
}

function queueRushTelegraph(state: GameState, mon: MonsterEntity, def: MonsterDef): void {
  const p = state.player;
  removeStatus(mon.statuses, 'orc_guard');
  mon.rushCooldown = 5;
  mon.facingX = Math.sign(p.x - mon.x);
  mon.facingY = Math.sign(p.y - mon.y);
  mon.telegraph = {
    kind: 'orc_rush',
    targetX: p.x,
    targetY: p.y,
    expectedDamage: calcDamage(state, mon, def, 1.15),
    targetZone: 'torso',
  };
  appendLog(
    state,
    'danger',
    `[ НАТИСК ] ${mon.name} пригибает плечо для таранного рывка — уйдите с линии или подставьте колонну!`
  );
}

function stepToSpearLine(
  state: GameState,
  mon: MonsterEntity,
  px: number,
  py: number,
  allowedSector?: SectorId
): boolean {
  const curDist = manhattan(mon.x, mon.y, px, py);
  const candidates = [...CARDINAL_DIRS]
    .map((d) => ({ nx: mon.x + d.dx, ny: mon.y + d.dy }))
    .filter((c) => canStepInto(state, c.nx, c.ny, { allowSafeZone: false, allowedSector }))
    .sort((a, b) => Math.abs(manhattan(a.nx, a.ny, px, py) - 2) - Math.abs(manhattan(b.nx, b.ny, px, py) - 2));
  for (const c of candidates) {
    if (
      manhattan(c.nx, c.ny, px, py) <= curDist &&
      chebyshev(c.nx, c.ny, px, py) === 2 &&
      isStraightLine(c.nx, c.ny, px, py) &&
      hasClearRayTiles(state, c.nx, c.ny, px, py)
    ) {
      return tryMoveTo(state, mon, c.nx, c.ny, { allowSafeZone: false, allowedSector });
    }
  }
  return stepToward(state, mon, px, py, { allowedSector });
}

function executeTelegraph(
  state: GameState,
  mon: MonsterEntity,
  playerInSafe: boolean,
  events: GameEvent[],
  cb: OrcAICallbacks,
  allowedSector?: SectorId
): void {
  const tg = mon.telegraph;
  if (!tg) return;
  const p = state.player;
  const cheb = chebyshev(mon.x, mon.y, p.x, p.y);

  switch (tg.kind) {
    case 'orc_heavy_slash': {
      if (!playerInSafe && manhattan(tg.targetX, tg.targetY, p.x, p.y) === 0) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} рассекает пустой камень и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_impale': {
      if (!playerInSafe && isAlongImpaleRay(state, mon.x, mon.y, tg.targetX, tg.targetY, p.x, p.y)) {
        const hpBefore = p.hp;
        cb.resolveMonsterAttack(mon);
        if (p.hp < hpBefore && !state.isDead && !hasStatus(p.statuses, 'active_block')) {
          addOrRefreshStatus(p.statuses, 'bleeding', 3, 1);
          appendLog(state, 'danger', `${mon.name} оставляет глубокую рваную рану — начинается кровотечение!`);
        }
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} промахивается выпадом копья и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_weapon_lock':
    case 'orc_pommel_smash': {
      if (!playerInSafe && manhattan(tg.targetX, tg.targetY, p.x, p.y) === 0) {
        const hpBefore = p.hp;
        cb.resolveMonsterAttack(mon);
        if (p.hp < hpBefore && !state.isDead) {
          cb.applyDisarm(2, mon.name);
        }
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(
          state,
          'combat',
          tg.kind === 'orc_pommel_smash'
            ? `${mon.name} промахивается ударом навершия и открывается для контрудара!`
            : `${mon.name} хватает пустоту мимо вашего оружия и теряет равновесие!`
        );
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_limb_breaker': {
      if (!playerInSafe && manhattan(tg.targetX, tg.targetY, p.x, p.y) === 0) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} промахивается сокрушительным замахом и открывается для контрудара!`);
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_ash_stomp': {
      cb.spawnAshAt?.(mon.x, mon.y, 1);
      appendLog(state, 'danger', `${mon.name} с грохотом бьёт сапогом о плиты — вокруг вздымается облако едкого пепла!`);
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'stomp_slam' });
      if (!playerInSafe && cheb <= 1) {
        const hpBefore = p.hp;
        const pxBefore = p.x;
        const pyBefore = p.y;
        cb.resolveMonsterAttack(mon);
        if (!state.isDead && p.hp < hpBefore && p.x === pxBefore && p.y === pyBefore) {
          cb.pushPlayer(Math.sign(p.x - mon.x), Math.sign(p.y - mon.y), 1, mon.name);
        }
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_wide_cleave': {
      const canHit = !playerInSafe && cheb <= 2 && manhattan(p.x, p.y, tg.targetX, tg.targetY) <= 1 && hasLineOfSight(state, mon.x, mon.y, p.x, p.y);
      if (canHit) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `Вы выходите из дуги широкого удара (${mon.name}) — враг теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_berserk_rend': {
      const canHit = !playerInSafe && cheb <= 2 && manhattan(p.x, p.y, tg.targetX, tg.targetY) <= 1 && hasLineOfSight(state, mon.x, mon.y, p.x, p.y);
      if (canHit) {
        cb.resolveMonsterAttack(mon);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} в слепой ярости рубит пустой камень и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    case 'orc_rush': {
      const dx = Math.sign(tg.targetX - mon.x);
      const dy = Math.sign(tg.targetY - mon.y);
      if (dx === 0 && dy === 0) {
        mon.telegraph = null;
        return;
      }

      mon.facingX = dx;
      mon.facingY = dy;
      const immuneToStun =
        mon.isBoss && mon.phase >= 3 && DIFFICULTIES[state.difficulty].bossBerserkImmuneToParalysis;

      for (let step = 1; step <= 3; step++) {
        const nx = mon.x + dx;
        const ny = mon.y + dy;

        if (isSolidBarrier(state, nx, ny)) {
          mon.hp = Math.max(1, mon.hp - 22);
          removeStatus(mon.statuses, 'orc_guard');
          if (!immuneToStun) addOrRefreshStatus(mon.statuses, 'paralysis', 2, 1);
          addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
          appendLog(
            state,
            'skill',
            immuneToStun
              ? '[ СТОЛКНОВЕНИЕ! ] Орк-Воитель врезается в преграду (-22 HP), но ярость Берсерка не даёт его оглушить — лишь потеря равновесия!'
              : '[ СТОЛКНОВЕНИЕ! ] Орк-Воитель врезается в преграду и оглушён!'
          );
          events.push({
            type: 'PILLAR_STUN',
            x: mon.x,
            y: mon.y,
            amount: 22,
            text: immuneToStun ? 'ШАТКО!' : 'СТОЛКНОВЕНИЕ!',
            sfx: 'pillar_slam',
          });
          mon.telegraph = null;
          return;
        }

        if (nx === p.x && ny === p.y) {
          if (!playerInSafe) {
            const hpBefore = p.hp;
            cb.resolveMonsterAttack(mon);
            if (!state.isDead && p.hp < hpBefore) {
              cb.pushPlayer(dx, dy, 2, mon.name);
              if (canStepInto(state, nx, ny, { allowSafeZone: false, allowedSector })) {
                mon.x = nx;
                mon.y = ny;
              }
            }
          }
          mon.telegraph = null;
          return;
        }

        if (!canStepInto(state, nx, ny, { allowSafeZone: false, allowedSector })) {
          addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
          appendLog(state, 'combat', `${mon.name} обрывает натиск у преграды и теряет равновесие!`);
          mon.telegraph = null;
          return;
        }

        mon.x = nx;
        mon.y = ny;
      }

      addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
      appendLog(state, 'combat', `${mon.name} проносится мимо вас и теряет равновесие!`);
      mon.telegraph = null;
      return;
    }

    default: {
      if (!playerInSafe && cheb <= 1 && p.x === tg.targetX && p.y === tg.targetY) {
        cb.resolveMonsterAttack(mon);
      }
      mon.telegraph = null;
      return;
    }
  }
}

export function pickNextOrcTarget(
  state: GameState,
  mon: MonsterEntity,
  events: GameEvent[],
  cb: OrcAICallbacks
): void {
  const diff = DIFFICULTIES[state.difficulty];
  const def = MONSTERS[mon.defId];
  if (!def || !mon.alive || mon.isDummy) return;

  // Decrement role cooldowns each AI turn
  if ((mon.guardCooldown ?? 0) > 0) mon.guardCooldown = (mon.guardCooldown ?? 1) - 1;
  if ((mon.ashStompCooldown ?? 0) > 0) mon.ashStompCooldown = (mon.ashStompCooldown ?? 1) - 1;
  if ((mon.rushCooldown ?? 0) > 0) mon.rushCooldown = (mon.rushCooldown ?? 1) - 1;
  if ((mon.pommelCooldown ?? 0) > 0) mon.pommelCooldown = (mon.pommelCooldown ?? 1) - 1;
  if ((mon.weaponLockCooldown ?? 0) > 0) mon.weaponLockCooldown = (mon.weaponLockCooldown ?? 1) - 1;
  if ((mon.hopCooldown ?? 0) > 0) mon.hopCooldown = (mon.hopCooldown ?? 1) - 1;

  const p = state.player;
  const dist = manhattan(mon.x, mon.y, p.x, p.y);
  const cheb = chebyshev(mon.x, mon.y, p.x, p.y);
  const role = mon.role ?? def.role;
  const isBoss = role === 'orc_warrior_boss' || mon.isBoss;
  const playerTile = state.tiles[p.y]?.[p.x];
  const playerInSafe = playerTile ? isSafeZoneSector(playerTile.sector) : false;
  const allowedSector: SectorId | undefined =
    isBoss && mon.sector === 'f4_boss_arena' ? 'f4_boss_arena' : undefined;

  // Boss arena tracking & phase triggers run before paralysis so Phase 3 breaks free on true difficulty
  if (isBoss) {
    if (mon.sector === 'f4_boss_arena' && playerTile?.sector !== 'f4_boss_arena') {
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

    if (mon.hp <= mon.maxHp * 0.65 && !mon.phase2Triggered) {
      mon.phase = 2;
      mon.phase2Triggered = true;
      cb.igniteArenaPhase2?.(mon);
      pushToast(state, '[ ФАЗА II: ПЕПЕЛЬНОЕ ПЛАМЯ! ]', 'crimson');
      appendLog(
        state,
        'danger',
        '[ ФАЗА II: ПЕПЕЛЬНОЕ ПЛАМЯ! ] Орк-Воитель бьёт клинком о плиты — кольцо углей вспыхивает, и центр зала заволакивает пепел!'
      );
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'ФАЗА II', sfx: 'boss_roar' });
    }

    if (mon.hp <= mon.maxHp * 0.3 && mon.phase < 3) {
      mon.phase = 3;
      removeStatus(mon.statuses, 'orc_guard');
      addOrRefreshStatus(mon.statuses, 'berserk', 99, 1);
      if (diff.bossBerserkImmuneToParalysis) {
        removeStatus(mon.statuses, 'paralysis');
      }
      appendLog(state, 'danger', '[ БЕРСЕРК! ] Орк-Воитель сбрасывает щит и обрушивает всю ярость!');
      pushToast(state, '[ БЕРСЕРК! ]', 'crimson');
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'БЕРСЕРК', sfx: 'boss_roar' });
    }
  }

  // Paralysis / stun check
  if (hasStatus(mon.statuses, 'paralysis')) {
    if (isBoss && mon.phase >= 3 && diff.bossBerserkImmuneToParalysis) {
      removeStatus(mon.statuses, 'paralysis');
    } else {
      if (!isBoss) {
        mon.telegraph = null;
      }
      appendLog(state, 'combat', `${mon.name} оглушён и пропускает ход!`);
      return;
    }
  }

  // Execute queued telegraph first (never queue and execute in the same turn)
  if (mon.telegraph) {
    executeTelegraph(state, mon, playerInSafe, events, cb, allowedSector);
    return;
  }

  // Safe zone boundary respect
  if (playerInSafe) {
    mon.alerted = false;
    mon.inCombat = false;
    if (!mon.isBalthazarWave && !isBoss) {
      patrolOrIdle(state, mon, allowedSector);
    }
    return;
  }

  // Vision & alerting (Balthazar wave monsters stay alerted and never leash back)
  const canSee = hasLineOfSight(state, mon.x, mon.y, p.x, p.y, def.visionRange);
  if (mon.isBalthazarWave) {
    mon.alerted = true;
    mon.inCombat = true;
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  } else if (canSee && !isBoss) {
    if (!mon.alerted) {
      mon.alerted = true;
      mon.inCombat = true;
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'orc_grunt' });
    }
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  }

  if (!mon.alerted || mon.lastKnownPlayerX === null || mon.lastKnownPlayerY === null) {
    patrolOrIdle(state, mon, allowedSector);
    return;
  }

  mon.turnsFought += 1;

  // 1. Orc Warrior Boss (Honorable 3-Phase Duelist, zero adds)
  if (role === 'orc_warrior_boss') {
    if (mon.phase >= 3) {
      if ((dist <= 2 || cheb <= 1) && canSee) {
        removeStatus(mon.statuses, 'orc_guard');
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'orc_berserk_rend',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.52),
          targetZone: pickArmOrLeg(state),
        };
        appendLog(state, 'danger', `[ БЕРСЕРК ] ${mon.name} с рёвом заносит клинок для сокрушительного разрыва!`);
        return;
      }
      if (cheb === 3 && isStraightLine(mon.x, mon.y, p.x, p.y) && canSee && (mon.rushCooldown ?? 0) <= 0) {
        queueRushTelegraph(state, mon, def);
        return;
      }
      stepToward(state, mon, p.x, p.y, { allowedSector });
      return;
    }

    if (mon.phase === 2) {
      if (
        dist <= 3 &&
        !hasStatus(mon.statuses, 'orc_guard') &&
        (mon.guardCooldown ?? 0) <= 0 &&
        rngChance(state.rngState, 0.2)
      ) {
        tryEnterIronGuard(state, mon, 6);
        return;
      }
      if (
        dist === 1 &&
        (mon.pommelCooldown ?? 0) <= 0 &&
        !hasStatus(p.statuses, 'disarmed') &&
        rngChance(state.rngState, 0.4)
      ) {
        removeStatus(mon.statuses, 'orc_guard');
        mon.pommelCooldown = 6;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'orc_pommel_smash',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 0.85),
          targetZone: 'rightArm',
        };
        appendLog(state, 'danger', `${mon.name} разворачивает рукоять меча для удара навершием в правую руку!`);
        return;
      }
      if (
        cheb >= 2 &&
        cheb <= 3 &&
        isStraightLine(mon.x, mon.y, p.x, p.y) &&
        canSee &&
        (mon.rushCooldown ?? 0) <= 0 &&
        rngChance(state.rngState, 0.45)
      ) {
        queueRushTelegraph(state, mon, def);
        return;
      }
      if (dist <= 2 && canSee) {
        removeStatus(mon.statuses, 'orc_guard');
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'orc_wide_cleave',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.35),
          targetZone: 'torso',
        };
        appendLog(state, 'danger', `${mon.name} закручивает клинок для широкого рассечения!`);
        return;
      }
      stepToward(state, mon, p.x, p.y, { allowedSector });
      return;
    }

    // Phase 1: Disciplined Duelist
    if (
      dist <= 3 &&
      !hasStatus(mon.statuses, 'orc_guard') &&
      (mon.guardCooldown ?? 0) <= 0 &&
      rngChance(state.rngState, 0.35)
    ) {
      tryEnterIronGuard(state, mon, 5);
      return;
    }
    if (cheb >= 2 && cheb <= 3 && isStraightLine(mon.x, mon.y, p.x, p.y) && canSee && (mon.rushCooldown ?? 0) <= 0) {
      queueRushTelegraph(state, mon, def);
      return;
    }
    if (dist === 1) {
      removeStatus(mon.statuses, 'orc_guard');
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.25),
        targetZone: pickTorsoOrArm(state),
      };
      appendLog(state, 'danger', `${mon.name} выверяет стойку и заносит тяжёлый клинок!`);
      return;
    }
    stepToward(state, mon, p.x, p.y, { allowedSector });
    return;
  }

  // 2. Orc Swordsman (Iron Guard Duelist)
  if (role === 'orc_swordsman') {
    if (
      dist <= 3 &&
      !hasStatus(mon.statuses, 'orc_guard') &&
      (mon.guardCooldown ?? 0) <= 0 &&
      rngChance(state.rngState, 0.45)
    ) {
      tryEnterIronGuard(state, mon, 5);
      return;
    }
    if (dist === 1) {
      removeStatus(mon.statuses, 'orc_guard');
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.3),
        targetZone: pickTorsoOrArm(state),
      };
      appendLog(state, 'danger', `${mon.name} заносит тяжёлый клинок для рубящего удара!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  // 3. Orc Spearman (2-Tile Reach Keeper with backstep cooldown!)
  if (role === 'orc_spearman') {
    if (dist === 1) {
      if ((mon.hopCooldown ?? 0) <= 0 && stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) {
        mon.hopCooldown = 4;
        appendLog(state, 'combat', `${mon.name} отступает на шаг, удерживая дистанцию копья!`);
        return;
      }
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 0.85),
        targetZone: 'torso',
      };
      appendLog(state, 'combat', `${mon.name} готовит короткий укол древком!`);
      return;
    }
    if ((dist === 2 || cheb === 2) && canSee && isStraightLine(mon.x, mon.y, p.x, p.y) && hasClearRayTiles(state, mon.x, mon.y, p.x, p.y)) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_impale',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.25),
        targetZone: pickTorsoOrArm(state),
      };
      appendLog(state, 'danger', `${mon.name} отводит копьё для пронзающего выпада — сойдите с линии!`);
      return;
    }
    if (cheb === 2) {
      stepToSpearLine(state, mon, p.x, p.y, allowedSector);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  // 4. Orc Brawler (Limb-Breaker & Disarmer — never guards)
  if (role === 'orc_brawler') {
    if (dist === 1) {
      if (
        (mon.weaponLockCooldown ?? 0) <= 0 &&
        !hasStatus(p.statuses, 'disarmed') &&
        rngChance(state.rngState, 0.35)
      ) {
        mon.weaponLockCooldown = 5;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'orc_weapon_lock',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 0.8),
          targetZone: 'rightArm',
        };
        appendLog(state, 'danger', `${mon.name} тянется к вашему оружию, готовя перехват и обезоруживание!`);
        return;
      }
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_limb_breaker',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.3),
        targetZone: pickArmOrLeg(state),
      };
      appendLog(state, 'danger', `${mon.name} целится тяжёлой рукавицей прямо в конечность!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  // 5. Orc Elite (Champion of the Ash Halls)
  if (role === 'orc_elite') {
    if (
      dist <= 3 &&
      !hasStatus(mon.statuses, 'orc_guard') &&
      (mon.guardCooldown ?? 0) <= 0 &&
      rngChance(state.rngState, 0.4)
    ) {
      tryEnterIronGuard(state, mon, 5);
      return;
    }
    if (dist <= 2 && (mon.ashStompCooldown ?? 0) <= 0 && rngChance(state.rngState, 0.3)) {
      mon.ashStompCooldown = 6;
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_ash_stomp',
        targetX: mon.x,
        targetY: mon.y,
        expectedDamage: calcDamage(state, mon, def, 0.9),
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} высоко поднимает кованый сапог — сейчас рванёт пепельный топот!`);
      return;
    }
    if (dist <= 2 && canSee) {
      removeStatus(mon.statuses, 'orc_guard');
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_wide_cleave',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.4),
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} замахивается для широкого рассекающего удара!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  // Fallback melee/approach
  if (dist === 1) {
    mon.facingX = Math.sign(p.x - mon.x);
    mon.facingY = Math.sign(p.y - mon.y);
    mon.telegraph = {
      kind: 'orc_heavy_slash',
      targetX: p.x,
      targetY: p.y,
      expectedDamage: calcDamage(state, mon, def, 1.0),
      targetZone: pickTorsoOrArm(state),
    };
    appendLog(state, 'combat', `${mon.name} готовится к удару!`);
  } else if (!stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector })) {
    if (mon.x === mon.lastKnownPlayerX && mon.y === mon.lastKnownPlayerY) {
      mon.alerted = false;
    }
  }
}
