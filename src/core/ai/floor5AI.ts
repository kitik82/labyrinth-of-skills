import { DIFFICULTIES } from '../../content/difficulty.ts';
import { MONSTERS } from '../../content/monsters.ts';
import type {
  BodyZone,
  FloorProgressState,
  GameEvent,
  GameState,
  MonsterDef,
  MonsterEntity,
  MonsterRole,
  ProjectileEntity,
  SectorId,
  TileKind,
} from '../types/index.ts';
import { rngChance, rngInt, rngPick } from '../engine/rng.ts';
import {
  chebyshev,
  getMonsterAt,
  getNpcAt,
  inBounds,
  isSafeZoneSector,
  isWalkable,
  manhattan,
} from '../world/grid.ts';
import { hasLineOfSight } from '../world/fov.ts';
import { findPath } from '../world/pathfinding.ts';
import { addOrRefreshStatus, hasStatus, removeStatus } from '../combat/statuses.ts';
import { appendLog, pushToast } from '../progression/skillEngine.ts';

export interface Floor5AICallbacks {
  resolveMonsterAttack: (m: MonsterEntity) => void;
  applyMagicDamage: (rawDmg: number, sourceLabel: string, inActiveCombat?: boolean) => number;
  applyConfusion: (dc: number, reason: string, inActiveCombat?: boolean) => boolean;
  pushPlayer: (dx: number, dy: number, steps: number, sourceLabel: string) => void;
  activateLatranBrazier?: (mon: MonsterEntity) => void;
}

const FLOOR5_ORC_ROLES: ReadonlySet<MonsterRole> = new Set([
  'orc_shieldbearer',
  'orc_javelineer',
  'orc_blood_shaman',
  'orc_berserker',
  'orc_honor_guard',
  'orc_echo_bearer',
  'orc_chief_latran',
]);

const CARDINAL_DIRS: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

const ALL_DIRS_8: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: -1 },
];

const TARGET_ZONES: ReadonlyArray<BodyZone> = [
  'head',
  'torso',
  'leftArm',
  'rightArm',
  'leftLeg',
  'rightLeg',
];

const PLAGUE_ELIGIBLE_FLOORS: ReadonlySet<TileKind> = new Set([
  'stone_floor',
  'moss_floor',
  'warren_floor',
  'mine_floor',
  'ash_floor',
  'crypt_floor',
  'obsidian_floor',
  'basalt_floor',
  'iron_grate_floor',
  'carpet_crimson',
  'dirt_path',
  'cobble',
  'grass',
  'sand',
]);

export function isFloor5OrcRole(role?: MonsterRole): boolean {
  return role !== undefined && FLOOR5_ORC_ROLES.has(role);
}

function isOrcAlly(m: MonsterEntity): boolean {
  if (!m.alive || m.isDummy || m.isNpcSpar) return false;
  return Boolean(m.role?.startsWith('orc_')) || m.defId.startsWith('orc_');
}

function getFloor5Progress(state: GameState): FloorProgressState {
  const p = state.player;
  if (!p.floorProgress) p.floorProgress = {};
  if (!p.floorProgress[5]) {
    p.floorProgress[5] = {
      bossDefeated: false,
      bossArenaEntered: false,
      bossArenaLeft: false,
    };
  }
  return p.floorProgress[5];
}

function hasNearbyWarDrum(state: GameState, x: number, y: number, radius = 6): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > radius) continue;
      const t = state.tiles[y + dy]?.[x + dx];
      if (t && t.kind === 'war_drum') return true;
    }
  }
  return false;
}

function hasBloodBrazierInSector(state: GameState, sector: SectorId): boolean {
  for (let y = 0; y < state.height; y++) {
    const row = state.tiles[y];
    if (!row) continue;
    for (let x = 0; x < state.width; x++) {
      const t = row[x];
      if (t && t.sector === sector && t.kind === 'blood_brazier') return true;
    }
  }
  return false;
}

function calcDamage(
  state: GameState,
  mon: MonsterEntity,
  def: MonsterDef,
  mult: number,
  flatBonus = 0
): number {
  const diff = DIFFICULTIES[state.difficulty];
  const dmgMult = mon.isBoss ? diff.bossDmgMult : diff.ratDmgMult;
  const frenzyMult = mon.bloodFrenzyActive ? 1.25 : 1.0;
  return Math.max(1, Math.round((def.attack + flatBonus) * dmgMult * mult * frenzyMult));
}

function pickTorsoOrArm(state: GameState): BodyZone {
  const roll = rngInt(state.rngState, 0, 3);
  if (roll <= 1) return 'torso';
  return roll === 2 ? 'leftArm' : 'rightArm';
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
  if (tile.kind === 'door_boss') return false;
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
  return tryMoveTo(state, mon, step.x, step.y, {
    allowSafeZone: false,
    allowedSector: options.allowedSector,
  });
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
    if (!canStepInto(state, nx, ny, { allowSafeZone: false, allowedSector: options.allowedSector })) {
      continue;
    }
    const nd = manhattan(nx, ny, fx, fy);
    if (nd > bestDist) {
      bestDist = nd;
      bestX = nx;
      bestY = ny;
    }
  }

  if (bestX !== mon.x || bestY !== mon.y) {
    return tryMoveTo(state, mon, bestX, bestY, {
      allowSafeZone: false,
      allowedSector: options.allowedSector,
    });
  }
  return false;
}

function findLeapLandingTile(
  state: GameState,
  targetX: number,
  targetY: number,
  allowedSector?: SectorId
): { x: number; y: number } | null {
  if (canStepInto(state, targetX, targetY, { allowSafeZone: false, allowedSector })) {
    return { x: targetX, y: targetY };
  }
  const candidates: Array<{ x: number; y: number; dist: number }> = [];
  for (const d of ALL_DIRS_8) {
    const nx = targetX + d.dx;
    const ny = targetY + d.dy;
    if (!canStepInto(state, nx, ny, { allowSafeZone: false, allowedSector })) continue;
    candidates.push({ x: nx, y: ny, dist: Math.abs(d.dx) + Math.abs(d.dy) });
  }
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0] ? { x: candidates[0].x, y: candidates[0].y } : null;
}

function fireProjectile(
  state: GameState,
  mon: MonsterEntity,
  kind: ProjectileEntity['kind'],
  targetX: number,
  targetY: number,
  damage: number,
  stepsPerTurn: number,
  rangeLeft: number,
  targetZone?: BodyZone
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
    targetZone: kind === 'blood_bolt' ? undefined : (targetZone ?? rngPick(state.rngState, TARGET_ZONES)),
  });
  return true;
}

function trySpawnPlaguePool(state: GameState, cx: number, cy: number): boolean {
  const candidates: Array<{ x: number; y: number }> = [{ x: cx, y: cy }];
  for (const d of ALL_DIRS_8) {
    candidates.push({ x: cx + d.dx, y: cy + d.dy });
  }

  for (const c of candidates) {
    if (!inBounds(state, c.x, c.y)) continue;
    const t = state.tiles[c.y]?.[c.x];
    if (!t || !t.walkable || isSafeZoneSector(t.sector) || t.noteText) continue;
    if (!PLAGUE_ELIGIBLE_FLOORS.has(t.kind)) continue;
    t.kind = 'plague_pool';
    t.walkable = true;
    t.transparent = true;
    return true;
  }
  return false;
}

function applyShieldbearerPhalanx(state: GameState, mon: MonsterEntity): void {
  if (!mon.alive) return;
  if (
    hasStatus(mon.statuses, 'off_balance') ||
    hasStatus(mon.statuses, 'armor_sunder') ||
    hasStatus(mon.statuses, 'paralysis')
  ) {
    removeStatus(mon.statuses, 'phalanx_aura');
    return;
  }

  const adjAllies = state.monsters.filter(
    (ally) =>
      ally.id !== mon.id &&
      isOrcAlly(ally) &&
      chebyshev(ally.x, ally.y, mon.x, mon.y) <= 1
  );
  removeStatus(mon.statuses, 'phalanx_aura');
  if (adjAllies.length === 0) return;

  for (const ally of adjAllies) {
    removeStatus(ally.statuses, 'phalanx_aura');
    addOrRefreshStatus(ally.statuses, 'shield_brace', 2, 1);
  }
  addOrRefreshStatus(mon.statuses, 'shield_brace', 2, 1);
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

function resolveTrackedAttack(
  state: GameState,
  mon: MonsterEntity,
  cb: Floor5AICallbacks
): { unblockedHit: boolean; hpLost: number } {
  const p = state.player;
  const wasBlocking = hasStatus(p.statuses, 'active_block');
  const wasDeflecting = hasStatus(p.statuses, 'deflection_ready');
  const wasEnduring = hasStatus(p.statuses, 'endurance_invuln');
  const rescueBefore = Boolean(p.floorProgress?.[state.floor]?.thresholdRescueUsed);
  const hpBefore = p.hp;
  cb.resolveMonsterAttack(mon);
  const enduringAfter = hasStatus(p.statuses, 'endurance_invuln');
  const rescuedAfter = !rescueBefore && Boolean(p.floorProgress?.[state.floor]?.thresholdRescueUsed);
  const hpLost = Math.max(0, hpBefore - p.hp);
  return {
    unblockedHit:
      !wasBlocking &&
      !wasDeflecting &&
      !wasEnduring &&
      !enduringAfter &&
      !rescuedAfter &&
      hpLost > 0 &&
      !state.isDead,
    hpLost,
  };
}

function tryLatranBloodHarvest(state: GameState, mon: MonsterEntity, unblockedHit: boolean): void {
  if (mon.role !== 'orc_chief_latran' || mon.phase < 3 || !unblockedHit || !mon.alive || state.isDead) {
    return;
  }
  const heal = Math.round(10 * DIFFICULTIES[state.difficulty].bossHpMult);
  mon.hp = Math.min(mon.maxHp, mon.hp + heal);
  appendLog(state, 'danger', `[ Кровавая жатва ] Латран пьёт вашу кровь (+${heal} HP)!`);
}

function executeTelegraph(
  state: GameState,
  mon: MonsterEntity,
  playerInSafe: boolean,
  events: GameEvent[],
  cb: Floor5AICallbacks,
  allowedSector?: SectorId
): void {
  const tg = mon.telegraph;
  if (!tg) return;
  const p = state.player;
  const cheb = chebyshev(mon.x, mon.y, p.x, p.y);
  const isLatran = mon.role === 'orc_chief_latran';
  const isEcho = mon.role === 'orc_echo_bearer';

  switch (tg.kind) {
    case 'shield_bash': {
      if (!playerInSafe && p.x === tg.targetX && p.y === tg.targetY && cheb <= 1) {
        const pxBefore = p.x;
        const pyBefore = p.y;
        const hit = resolveTrackedAttack(state, mon, cb);
        if (hit.unblockedHit && p.x === pxBefore && p.y === pyBefore) {
          cb.pushPlayer(Math.sign(p.x - mon.x), Math.sign(p.y - mon.y), 1, mon.name);
        }
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} бьёт щитом по пустоте и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }

    case 'javelin_throw': {
      mon.telegraph = null;
      if (playerInSafe) return;
      if (!hasLineOfSight(state, mon.x, mon.y, tg.targetX, tg.targetY, 7)) {
        appendLog(state, 'combat', `Густая завеса дыма или преграда скрывает линию броска — дротик (${mon.name}) уходит мимо!`);
        return;
      }
      const fired = fireProjectile(
        state,
        mon,
        'javelin',
        tg.targetX,
        tg.targetY,
        tg.expectedDamage,
        4,
        7,
        tg.targetZone
      );
      if (fired) {
        appendLog(state, 'danger', `${mon.name} с размаху метает тяжёлый дротик!`);
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'whoosh' });
      }
      return;
    }

    case 'axe_throw': {
      mon.telegraph = null;
      if (playerInSafe) return;
      if (!hasLineOfSight(state, mon.x, mon.y, tg.targetX, tg.targetY, 7)) {
        appendLog(state, 'combat', `Завеса дыма ломает прицел — метательный топор (${mon.name}) врезается мимо цели!`);
        return;
      }
      const fired = fireProjectile(
        state,
        mon,
        'throwing_axe',
        tg.targetX,
        tg.targetY,
        tg.expectedDamage,
        4,
        7,
        tg.targetZone
      );
      if (fired) {
        appendLog(state, 'danger', `${mon.name} запускает вращающийся боевой топор!`);
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'whoosh' });
      }
      return;
    }

    case 'war_curse': {
      mon.telegraph = null;
      if (playerInSafe) return;
      if (!hasLineOfSight(state, mon.x, mon.y, p.x, p.y, 7)) {
        appendLog(state, 'combat', `Завеса дыма глушит шёпот — кровавое проклятие (${mon.name}) рассеивается!`);
        return;
      }
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'arcane_cast' });
      cb.applyConfusion(62, 'Кровавое проклятие шамана', true);
      if (!state.isDead) {
        addOrRefreshStatus(p.statuses, 'blood_curse', 3, 1);
        appendLog(
          state,
          'danger',
          `${mon.name} накладывает «Кровавую порчу» (3 хода) — туман давит на глаза и сбивает меткость!`
        );
      }
      return;
    }

    case 'blood_hex': {
      mon.telegraph = null;
      if (playerInSafe) return;
      if (!hasLineOfSight(state, mon.x, mon.y, tg.targetX, tg.targetY, 7)) {
        appendLog(state, 'combat', `Дым прерывает тёмную нить — кровавый сгусток (${mon.name}) гаснет в воздухе!`);
        return;
      }
      const fired = fireProjectile(
        state,
        mon,
        'blood_bolt',
        tg.targetX,
        tg.targetY,
        tg.expectedDamage,
        3,
        7
      );
      if (fired) {
        appendLog(state, 'danger', `${mon.name} выплёскивает кровавый разряд прямо сквозь броню!`);
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'arcane_cast' });
      }
      if (rngChance(state.rngState, 0.3) && trySpawnPlaguePool(state, tg.targetX, tg.targetY)) {
        appendLog(state, 'danger', 'Капли чёрной крови разъедают плиты — под ногами расплывается гнилая лужа!');
      }
      return;
    }

    case 'blood_pact_bolt': {
      mon.telegraph = null;
      if (playerInSafe) return;
      if (!hasLineOfSight(state, mon.x, mon.y, p.x, p.y, 6)) {
        appendLog(state, 'combat', `Завеса дыма закрывает путь — луч кровавого договора (${mon.name}) гаснет!`);
        return;
      }
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'arcane_cast' });
      cb.applyMagicDamage(tg.expectedDamage, 'Кровавый пакт Латрана', true);
      return;
    }

    case 'orc_wide_cleave':
    case 'echo_cleave': {
      const canHit =
        !playerInSafe &&
        cheb <= 2 &&
        manhattan(p.x, p.y, tg.targetX, tg.targetY) <= 1 &&
        hasLineOfSight(state, mon.x, mon.y, p.x, p.y);
      if (canHit) {
        const hit = resolveTrackedAttack(state, mon, cb);
        if (isLatran) tryLatranBloodHarvest(state, mon, hit.unblockedHit);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(
          state,
          'combat',
          tg.kind === 'echo_cleave'
            ? `Вы ускользаете от эхо-рассечения (${mon.name}) — дуэлянт открывается!`
            : `Вы выходите из дуги широкого удара (${mon.name}) — враг теряет равновесие!`
        );
      }
      mon.telegraph = null;
      return;
    }

    case 'siege_leap': {
      mon.telegraph = null;
      if (playerInSafe) return;

      const landing = findLeapLandingTile(state, tg.targetX, tg.targetY, allowedSector);
      if (landing) {
        mon.x = landing.x;
        mon.y = landing.y;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
      }
      events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'stomp_slam' });

      const hitCheb = chebyshev(mon.x, mon.y, p.x, p.y);
      const isHit = isEcho
        ? hitCheb <= 1
        : p.x === tg.targetX && p.y === tg.targetY && hitCheb <= 1;

      if (isHit) {
        const pxBefore = p.x;
        const pyBefore = p.y;
        appendLog(
          state,
          'danger',
          isEcho
            ? `${mon.name} обрушивается на плиты — ударная волна расходится вокруг!`
            : `${mon.name} с грохотом приземляется рядом и сметает всё на своём пути!`
        );
        const hit = resolveTrackedAttack(state, mon, cb);
        if (isLatran) tryLatranBloodHarvest(state, mon, hit.unblockedHit);
        if (hit.unblockedHit && p.x === pxBefore && p.y === pyBefore) {
          cb.pushPlayer(Math.sign(p.x - mon.x), Math.sign(p.y - mon.y), 1, mon.name);
        }
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(
          state,
          'combat',
          isEcho
            ? `Вы выпрыгиваете за пределы ударной волны (${mon.name}) — враг вязнет в приземлении!`
            : `Вы отшагиваете в сторону — ${mon.name} проламывает пустой камень и теряет равновесие!`
        );
      }
      return;
    }

    case 'orc_heavy_slash':
    default: {
      if (!playerInSafe && p.x === tg.targetX && p.y === tg.targetY && cheb <= 1) {
        const hit = resolveTrackedAttack(state, mon, cb);
        if (isLatran) tryLatranBloodHarvest(state, mon, hit.unblockedHit);
      } else {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} рассекает пустой воздух и теряет равновесие!`);
      }
      mon.telegraph = null;
      return;
    }
  }
}

export function pickNextFloor5OrcTarget(
  state: GameState,
  mon: MonsterEntity,
  events: GameEvent[],
  cb: Floor5AICallbacks
): void {
  const diff = DIFFICULTIES[state.difficulty];
  const def = MONSTERS[mon.defId];
  if (!def || !mon.alive || mon.isDummy) return;

  // Decrement non-boss cooldowns each AI turn
  if ((mon.hopCooldown ?? 0) > 0) mon.hopCooldown = (mon.hopCooldown ?? 1) - 1;
  if ((mon.guardCooldown ?? 0) > 0) mon.guardCooldown = (mon.guardCooldown ?? 1) - 1;
  if ((mon.javelinCooldown ?? 0) > 0) mon.javelinCooldown = (mon.javelinCooldown ?? 1) - 1;
  if ((mon.hexCooldown ?? 0) > 0) mon.hexCooldown = (mon.hexCooldown ?? 1) - 1;
  if ((mon.curseCooldown ?? 0) > 0) mon.curseCooldown = (mon.curseCooldown ?? 1) - 1;
  if ((mon.leapCooldown ?? 0) > 0) mon.leapCooldown = (mon.leapCooldown ?? 1) - 1;
  if ((mon.axeThrowCooldown ?? 0) > 0) mon.axeThrowCooldown = (mon.axeThrowCooldown ?? 1) - 1;

  const p = state.player;
  const dist = manhattan(mon.x, mon.y, p.x, p.y);
  const cheb = chebyshev(mon.x, mon.y, p.x, p.y);
  const role = mon.role ?? def.role;
  const isLatran = role === 'orc_chief_latran';
  const isEcho = role === 'orc_echo_bearer';
  const isShieldbearer = role === 'orc_shieldbearer';
  const isJavelineer = role === 'orc_javelineer';
  const isBloodShaman = role === 'orc_blood_shaman';
  const isBerserker = role === 'orc_berserker';
  const isHonorGuard = role === 'orc_honor_guard';
  const playerTile = state.tiles[p.y]?.[p.x];
  const playerInSafe = playerTile ? isSafeZoneSector(playerTile.sector) : false;
  const drumBonus = hasNearbyWarDrum(state, mon.x, mon.y, 6) ? 3 : 0;

  const allowedSector: SectorId | undefined = isLatran
    ? 'f5_blood_plateau'
    : isEcho
      ? 'f5_secret_chapel'
      : undefined;

  // Phalanx shield wall passive refresh when active or player is out of safe zone
  if (isShieldbearer && (mon.alerted || !playerInSafe)) {
    applyShieldbearerPhalanx(state, mon);
  }

  // Secret Chapel 1v1 mini-boss arena lock
  if (isEcho) {
    if (playerTile?.sector !== 'f5_secret_chapel') {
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

  // Latran 3-Stance Boss arena lock & transitions (strictly 1v1, zero adds)
  let brazierBonus = 0;
  let hasLatranBrazier = false;
  if (isLatran) {
    if (playerTile?.sector !== 'f5_blood_plateau') {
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

    if (mon.hornPulseCooldown === undefined) {
      mon.hornPulseCooldown = 6;
    } else if (mon.hornPulseCooldown > 0) {
      mon.hornPulseCooldown -= 1;
    }

    const f5 = getFloor5Progress(state);

    // Stance II transition (65%)
    if (mon.hp <= mon.maxHp * 0.65 && mon.phase < 2) {
      mon.phase = 2;
      mon.phase2Triggered = true;
      removeStatus(mon.statuses, 'paralysis');
      cb.activateLatranBrazier?.(mon);
      f5.latranBrazierCooldown = 8;
      appendLog(
        state,
        'danger',
        '[ СТОЙКА II: КРОВАВОЕ ПЛАТО ] Латран срывает покой камня — жаровня крови вспыхивает над ареной, и вождь готовит осаду!'
      );
      pushToast(state, '[ ЛАТРАН: СТОЙКА II ]', 'crimson');
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'СТОЙКА II', sfx: 'boss_roar' });
    }

    // Stance III transition (30%)
    if (mon.hp <= mon.maxHp * 0.3 && mon.phase < 3) {
      mon.phase = 3;
      removeStatus(mon.statuses, 'orc_guard');
      removeStatus(mon.statuses, 'shield_brace');
      addOrRefreshStatus(mon.statuses, 'berserk', 99, 1);
      if (diff.bossBerserkImmuneToParalysis) {
        removeStatus(mon.statuses, 'paralysis');
      }
      appendLog(
        state,
        'danger',
        '[ СТОЙКА III: КРОВАВЫЙ ДОГОВОР ] Латран отбрасывает щит и открывает жилы — сталь и кровь сливаются в единый приговор!'
      );
      pushToast(state, '[ КРОВАВЫЙ ДОГОВОР! ]', 'crimson');
      events.push({
        type: 'BOSS_PHASE',
        x: mon.x,
        y: mon.y,
        text: 'КРОВАВЫЙ ДОГОВОР',
        sfx: 'boss_roar',
      });
    }

    hasLatranBrazier = hasBloodBrazierInSector(state, 'f5_blood_plateau');
    brazierBonus = hasLatranBrazier ? Math.round(4 * DIFFICULTIES[state.difficulty].bossDmgMult) : 0;

    // Stance II brazier re-activation if destroyed
    if (mon.phase === 2 && !hasLatranBrazier) {
      const cd = (f5.latranBrazierCooldown ?? 8) - 1;
      if (cd <= 0) {
        cb.activateLatranBrazier?.(mon);
        f5.latranBrazierCooldown = 8;
        hasLatranBrazier = hasBloodBrazierInSector(state, 'f5_blood_plateau');
        brazierBonus = hasLatranBrazier ? Math.round(4 * DIFFICULTIES[state.difficulty].bossDmgMult) : 0;
        appendLog(state, 'danger', '[ ЖАРОВНЯ КРОВИ ] Латран вновь разжигает жертвенный огонь над плато!');
        events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'brazier_ignite' });
      } else {
        f5.latranBrazierCooldown = cd;
      }
    } else if (mon.phase === 2 && hasLatranBrazier) {
      f5.latranBrazierCooldown = 8;
    }
  }

  // Paralysis / stun check
  if (hasStatus(mon.statuses, 'paralysis')) {
    if (isLatran && mon.phase >= 3 && diff.bossBerserkImmuneToParalysis) {
      removeStatus(mon.statuses, 'paralysis');
    } else {
      if (!isLatran && !isEcho) {
        mon.telegraph = null;
      }
      appendLog(state, 'combat', `${mon.name} оглушён и пропускает ход!`);
      return;
    }
  }

  // Blood brazier mental roar pulse every 6 active turns while lit
  if (isLatran && hasLatranBrazier && !playerInSafe && (mon.hornPulseCooldown ?? 0) <= 0) {
    mon.hornPulseCooldown = 6;
    events.push({ type: 'SFX', x: mon.x, y: mon.y, sfx: 'war_horn' });
    cb.applyConfusion(62, 'Багровый зов жаровни Латрана', true);
  }

  // Berserker blood frenzy activation and self-bleed
  if (isBerserker) {
    if (mon.hp <= mon.maxHp * 0.5 && !mon.bloodFrenzyActive) {
      mon.bloodFrenzyActive = true;
      addOrRefreshStatus(mon.statuses, 'berserk', 99, 1);
      appendLog(
        state,
        'danger',
        `[ КРОВАВОЕ БЕЗУМИЕ ] ${mon.name} захлёбывается яростью (+25% к урону, -4 HP за ход)!`
      );
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'БЕЗУМИЕ', sfx: 'boss_roar' });
    }
    if (mon.bloodFrenzyActive) {
      mon.hp = Math.max(1, mon.hp - 4);
    }
  }

  // Execute active telegraph first (never queue and execute on the same turn)
  if (mon.telegraph) {
    executeTelegraph(state, mon, playerInSafe, events, cb, allowedSector);
    return;
  }

  // Safe zone boundary respect
  if (playerInSafe) {
    mon.alerted = false;
    mon.inCombat = false;
    patrolOrIdle(state, mon, allowedSector);
    return;
  }

  // Vision & alerting
  const canSee = hasLineOfSight(state, mon.x, mon.y, p.x, p.y, def.visionRange);
  if (canSee && !isLatran && !isEcho) {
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

  // 8. Orc Chief Latran (3-Stance Milestone Boss, strictly 1v1)
  if (isLatran) {
    const meleeFlat = drumBonus + brazierBonus;
    if (mon.phase >= 3) {
      if (dist >= 1 && dist <= 5 && canSee && (mon.hexCooldown ?? 0) <= 0) {
        mon.hexCooldown = 3;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'blood_pact_bolt',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.15, brazierBonus),
        };
        appendLog(
          state,
          'danger',
          '[ КРОВАВЫЙ ДОГОВОР ] Латран сжимает клинок и копит багровый разряд, пронзающий обычную броню!'
        );
        return;
      }
      if (dist >= 2 && dist <= 4 && canSee && (mon.leapCooldown ?? 0) <= 0) {
        mon.leapCooldown = 5;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'siege_leap',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.4, meleeFlat),
          targetZone: 'torso',
        };
        appendLog(state, 'danger', `${mon.name} припадает к камню — сейчас обрушится осадным прыжком!`);
        return;
      }
      if (cheb <= 2 && canSee) {
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'orc_wide_cleave',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.42, meleeFlat),
          targetZone: pickTorsoOrArm(state),
        };
        appendLog(state, 'danger', `${mon.name} в кровавой ярости заносит секиру для жатвы!`);
        return;
      }
      stepToward(state, mon, p.x, p.y, { allowedSector });
      return;
    }

    if (mon.phase === 2) {
      if (dist >= 2 && dist <= 4 && canSee && (mon.leapCooldown ?? 0) <= 0) {
        mon.leapCooldown = 6;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'siege_leap',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.35, meleeFlat),
          targetZone: 'torso',
        };
        appendLog(state, 'danger', `${mon.name} готовит осадный прыжок — уйдите с отмеченной плиты!`);
        return;
      }
      if (dist >= 2 && dist <= 6 && hasLineOfSight(state, mon.x, mon.y, p.x, p.y, 6) && (mon.axeThrowCooldown ?? 0) <= 0) {
        mon.axeThrowCooldown = 4;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'axe_throw',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.15, brazierBonus),
          targetZone: rngPick(state.rngState, TARGET_ZONES),
        };
        appendLog(state, 'danger', `${mon.name} отводит плечо для броска боевого топора!`);
        return;
      }
      if (cheb <= 2 && canSee) {
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'orc_wide_cleave',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.35, meleeFlat),
          targetZone: pickTorsoOrArm(state),
        };
        appendLog(state, 'danger', `${mon.name} раскручивает тяжёлое оружие в широкой дуге!`);
        return;
      }
      stepToward(state, mon, p.x, p.y, { allowedSector });
      return;
    }

    // Stance I (100%–65%)
    if (
      dist <= 3 &&
      !hasStatus(mon.statuses, 'shield_brace') &&
      (mon.guardCooldown ?? 0) <= 0 &&
      rngChance(state.rngState, 0.3)
    ) {
      addOrRefreshStatus(mon.statuses, 'shield_brace', 2, 1);
      mon.guardCooldown = 6;
      appendLog(state, 'combat', `${mon.name} смыкает щит, выжидая ваш первый шаг!`);
      return;
    }
    if (dist >= 2 && dist <= 6 && hasLineOfSight(state, mon.x, mon.y, p.x, p.y, 6) && (mon.axeThrowCooldown ?? 0) <= 0) {
      mon.axeThrowCooldown = 4;
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'axe_throw',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.15, brazierBonus),
        targetZone: rngPick(state.rngState, TARGET_ZONES),
      };
      appendLog(state, 'danger', `${mon.name} замахивается метательным топором — уйдите с линии или прикройтесь щитом!`);
      return;
    }
    if (cheb === 1) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.3, meleeFlat),
        targetZone: pickTorsoOrArm(state),
      };
      appendLog(state, 'danger', `${mon.name} выверяет дистанцию и заносит тяжёлый удар!`);
      return;
    }
    stepToward(state, mon, p.x, p.y, { allowedSector });
    return;
  }

  // 7. Orc Echo Bearer (Secret Chapel 1v1 mini-boss)
  if (isEcho) {
    if (
      dist <= 3 &&
      !hasStatus(mon.statuses, 'orc_guard') &&
      (mon.guardCooldown ?? 0) <= 0 &&
      rngChance(state.rngState, 0.35)
    ) {
      addOrRefreshStatus(mon.statuses, 'orc_guard', 2, 1);
      mon.guardCooldown = 6;
      appendLog(state, 'combat', `${mon.name} встаёт в нерушимую стойку клятвы!`);
      return;
    }
    if (dist >= 2 && dist <= 4 && canSee && (mon.leapCooldown ?? 0) <= 0) {
      removeStatus(mon.statuses, 'orc_guard');
      mon.leapCooldown = 6;
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'siege_leap',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.3, drumBonus),
        targetZone: 'torso',
      };
      appendLog(
        state,
        'danger',
        `${mon.name} отталкивается от алтарных плит — над головой взмывает тень осадного прыжка!`
      );
      return;
    }
    if (cheb <= 2 && canSee) {
      removeStatus(mon.statuses, 'orc_guard');
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'echo_cleave',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.3, drumBonus),
        targetZone: pickTorsoOrArm(state),
      };
      appendLog(state, 'danger', `${mon.name} чертит дугу эхо-рассечения через своды часовни!`);
      return;
    }
    stepToward(state, mon, p.x, p.y, { allowedSector });
    return;
  }

  // 2. Orc Shieldbearer (Frontline phalanx anchor & shield basher)
  if (isShieldbearer) {
    if (cheb === 1) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'shield_bash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.0, drumBonus),
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} упирает плечо в щит, готовя тяжёлый таранный толчок!`);
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  // 3. Orc Javelineer (Mid-range skirmisher with smoke-blocked LOS)
  if (isJavelineer) {
    if (dist === 1) {
      if ((mon.hopCooldown ?? 0) <= 0 && stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) {
        mon.hopCooldown = 4;
        appendLog(state, 'combat', `${mon.name} резко отступает на шаг, открывая пространство для броска!`);
        return;
      }
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 0.8, drumBonus),
        targetZone: 'torso',
      };
      appendLog(state, 'combat', `${mon.name} коротко тычет древком дротика!`);
      return;
    }
    if (
      dist >= 2 &&
      dist <= 6 &&
      hasLineOfSight(state, mon.x, mon.y, p.x, p.y, 6) &&
      (mon.javelinCooldown ?? 0) <= 0
    ) {
      mon.javelinCooldown = 3;
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'javelin_throw',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.0),
        targetZone: rngPick(state.rngState, TARGET_ZONES),
      };
      appendLog(
        state,
        'danger',
        `${mon.name} перехватывает дротик для прицельного броска — уйдите с линии или скройте обзор дымом!`
      );
      return;
    }
    if (dist > 6 || !canSee) {
      stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
      return;
    }
    if (dist < 4) {
      stepAwayFrom(state, mon, p.x, p.y, { allowedSector });
    }
    return;
  }

  // 4. Orc Blood Shaman (Curse & armor-piercing blood bolts)
  if (isBloodShaman) {
    if (dist === 1 && (mon.hopCooldown ?? 0) <= 0 && stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) {
      mon.hopCooldown = 4;
      appendLog(state, 'combat', `${mon.name} отскакивает от клинка, бормоча обрывки заговора!`);
      return;
    }
    if (dist <= 6 && canSee) {
      if ((mon.curseCooldown ?? 0) <= 0) {
        mon.curseCooldown = 5;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'war_curse',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: 0,
        };
        appendLog(
          state,
          'danger',
          `${mon.name} воздевает костяной тотем — сгущается боевое проклятие!`
        );
        return;
      }
      if ((mon.hexCooldown ?? 0) <= 0) {
        mon.hexCooldown = 3;
        mon.facingX = Math.sign(p.x - mon.x);
        mon.facingY = Math.sign(p.y - mon.y);
        mon.telegraph = {
          kind: 'blood_hex',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: calcDamage(state, mon, def, 1.0),
        };
        appendLog(state, 'danger', `${mon.name} стягивает тёмную кровь в ладони для магического разряда!`);
        return;
      }
    }
    if (dist < 3) {
      if (stepAwayFrom(state, mon, p.x, p.y, { allowedSector })) return;
    } else if (dist > 5 || !canSee) {
      stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
      return;
    }
    if (cheb === 1) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 0.7, drumBonus),
        targetZone: 'torso',
      };
      appendLog(state, 'combat', `${mon.name} отчаянно отмахивается костяным жезлом!`);
    }
    return;
  }

  // 5. Orc Berserker (Never guards, blood frenzy at <= 50% HP)
  if (isBerserker) {
    if (cheb === 1) {
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_heavy_slash',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.0, drumBonus),
        targetZone: pickTorsoOrArm(state),
      };
      appendLog(
        state,
        'danger',
        mon.bloodFrenzyActive
          ? `${mon.name} в кровавом безумии заносит секиру для неистового удара!`
          : `${mon.name} без оглядки замахивается тяжёлым топором!`
      );
      return;
    }
    stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector });
    return;
  }

  // 6. Orc Honor Guard (Elite captain, 2-tile wide cleave & Iron Guard)
  if (isHonorGuard) {
    if (
      dist <= 3 &&
      !hasStatus(mon.statuses, 'orc_guard') &&
      (mon.guardCooldown ?? 0) <= 0 &&
      rngChance(state.rngState, 0.4)
    ) {
      addOrRefreshStatus(mon.statuses, 'orc_guard', 3, 1);
      mon.guardCooldown = 7;
      appendLog(state, 'combat', `${mon.name} запирает строй тяжёлой Железной стойкой!`);
      return;
    }
    if (cheb <= 2 && canSee) {
      removeStatus(mon.statuses, 'orc_guard');
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'orc_wide_cleave',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: calcDamage(state, mon, def, 1.35, drumBonus),
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} закручивает клинок для широкого гвардейского рассечения!`);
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
      expectedDamage: calcDamage(state, mon, def, 1.0, drumBonus),
      targetZone: pickTorsoOrArm(state),
    };
    appendLog(state, 'combat', `${mon.name} готовится к удару!`);
  } else if (!stepToward(state, mon, mon.lastKnownPlayerX, mon.lastKnownPlayerY, { allowedSector })) {
    if (mon.x === mon.lastKnownPlayerX && mon.y === mon.lastKnownPlayerY) {
      mon.alerted = false;
    }
  }
}
