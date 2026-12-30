import { DIFFICULTIES } from '../../content/difficulty.ts';
import { MONSTERS } from '../../content/monsters.ts';
import type { GameEvent, GameState, MonsterEntity } from '../types/index.ts';
import { rngInt, rngChance } from '../engine/rng.ts';
import { getMonsterAt, getNpcAt, isSafeZoneSector, isWalkable, manhattan } from '../world/grid.ts';
import { hasLineOfSight } from '../world/fov.ts';
import { findPath } from '../world/pathfinding.ts';
import { addOrRefreshStatus, hasStatus, removeStatus } from '../combat/statuses.ts';
import { appendLog, pushToast } from '../progression/skillEngine.ts';

export function pickNextRatTarget(
  state: GameState,
  mon: MonsterEntity,
  events: GameEvent[],
  resolveMonsterAttack: (m: MonsterEntity) => void
): void {
  const diff = DIFFICULTIES[state.difficulty];
  const p = state.player;
  const dist = manhattan(mon.x, mon.y, p.x, p.y);
  const def = MONSTERS[mon.defId]!;

  if (mon.isDummy) return;

  // Check if player entered safe zone — rats stalk right to boundary and stop
  const playerTile = state.tiles[p.y]?.[p.x];
  const playerInSafe = playerTile ? isSafeZoneSector(playerTile.sector) : false;

  // Boss Phase 2 Berserk trigger (<20% HP, drops at <5% HP dying state) — runs BEFORE paralysis so boss breaks free!
  if (mon.isBoss) {
    const pct = mon.hp / mon.maxHp;
    if (pct <= 0.05) {
      if (hasStatus(mon.statuses, 'berserk')) {
        removeStatus(mon.statuses, 'berserk');
        addOrRefreshStatus(mon.statuses, 'dying', 99, 1);
        appendLog(state, 'combat', 'Гигантская крыса тяжело дышит — ярость Берсерка спала!');
      }
    } else if (pct < 0.2 && mon.phase === 1) {
      mon.phase = 2;
      addOrRefreshStatus(mon.statuses, 'berserk', 999, 1);
      removeStatus(mon.statuses, 'paralysis');
      appendLog(
        state,
        'danger',
        '[ ФАЗА 2: БЕРСЕРК ] Гигантская крыса впадает в безумие! Скорость растёт, паралич больше не действует!'
      );
      pushToast(state, '[ БЕРСЕРК! ]', 'crimson');
      events.push({ type: 'BOSS_PHASE', x: mon.x, y: mon.y, text: 'БЕРСЕРК', sfx: 'boss_roar' });
    } else if (pct < 0.5 && !state.monsters.some((m) => m.id.startsWith('boss_add_'))) {
      // Mid-fight cave-in: spawns 2 rubble tiles + 1 rat add inside the arena (fires once!)
      const caveSpots = [
        { x: 74, y: 18 },
        { x: 84, y: 19 },
        { x: 78, y: 11 },
        { x: 78, y: 26 },
      ];
      let dropped = 0;
      for (const cs of caveSpots) {
        const ct = state.tiles[cs.y]?.[cs.x];
        if (
          ct &&
          ct.kind === 'stone_floor' &&
          !(cs.x === p.x && cs.y === p.y) &&
          !(cs.x === mon.x && cs.y === mon.y) &&
          dropped < 2
        ) {
          ct.kind = 'rubble';
          ct.walkable = false;
          ct.transparent = true;
          dropped++;
        }
      }
      const addPos = [
        { x: 70, y: 14 },
        { x: 85, y: 25 },
        { x: 70, y: 25 },
      ].find((sp) => isWalkable(state, sp.x, sp.y) && !getMonsterAt(state, sp.x, sp.y) && !(sp.x === p.x && sp.y === p.y));
      if (addPos) {
        const ratDef = MONSTERS.big_rat!;
        state.monsters.push({
          id: `boss_add_${state.nextUid++}`,
          defId: 'big_rat',
          name: ratDef.name,
          x: addPos.x,
          y: addPos.y,
          homeX: addPos.x,
          homeY: addPos.y,
          patrolPoints: [],
          patrolIndex: 0,
          hp: Math.round(ratDef.maxHp * diff.ratHpMult),
          maxHp: Math.round(ratDef.maxHp * diff.ratHpMult),
          energy: 0,
          facingX: Math.sign(p.x - addPos.x),
          facingY: Math.sign(p.y - addPos.y),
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
          spriteKey: ratDef.spriteKey,
          sector: 'boss_arena',
          isBoss: false,
          isDummy: false,
          isNpcSpar: false,
        });
      }
      appendLog(state, 'danger', '[ ОБВАЛ! ] От ударов Гигантской крысы рушатся камни свода, и из трещины вылезает крыса!');
      pushToast(state, '[ ОБВАЛ В ЗАЛЕ БОССА! ]', 'crimson');
      events.push({ type: 'PILLAR_STUN', x: mon.x, y: mon.y, text: 'ОБВАЛ', sfx: 'boss_roar' });
    }
  }

  // Paralysis check (Giant Rat Berserk ignores paralysis on True Mode!)
  if (hasStatus(mon.statuses, 'paralysis')) {
    if (mon.isBoss && mon.phase === 2 && diff.bossBerserkImmuneToParalysis) {
      removeStatus(mon.statuses, 'paralysis');
    } else {
      mon.telegraph = null;
      return;
    }
  }

  // Off-balance recovery (gives player a crisp punish window!)
  if (hasStatus(mon.statuses, 'off_balance')) {
    mon.telegraph = null;
    return;
  }

  // Special Ainshar sparring AI
  if (mon.isNpcSpar) {
    if (p.sparring.betweenPhases) {
      mon.telegraph = null;
      return;
    }
    if (mon.telegraph && mon.telegraph.kind === 'ainshar_strike') {
      resolveMonsterAttack(mon);
      mon.telegraph = null;
      return;
    }
    if (dist <= 1) {
      const dmg = 11 + p.sparring.phase * 4;
      mon.telegraph = {
        kind: 'ainshar_strike',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: dmg,
        targetZone: rngChance(state.rngState, 0.5) ? 'torso' : 'rightArm',
        nonLethal: true,
      };
      appendLog(state, 'npc', `Айнцхар заносит учебный клинок (удар ~${dmg})!`);
      return;
    }
    const path = findPath(state, mon.x, mon.y, p.x, p.y, { allowSafeZone: true, ignoreMonsterId: mon.id });
    if (path[0] && !(path[0].x === p.x && path[0].y === p.y)) {
      mon.x = path[0].x;
      mon.y = path[0].y;
    }
    return;
  }

  // Execute queued telegraph first if still valid
  if (mon.telegraph) {
    const tg = mon.telegraph;
    // Boss Charge rushes straight along axis and crashes into stone pillars for a stun!
    if (mon.isBoss && tg.kind === 'boss_charge') {
      const cdx = Math.sign(tg.targetX - mon.x);
      const cdy = Math.sign(tg.targetY - mon.y);
      let hitPillar = false;
      let hitPlayer = false;
      for (let step = 0; step < 3; step++) {
        const nx = mon.x + cdx;
        const ny = mon.y + cdy;
        const nt = state.tiles[ny]?.[nx];
        if (!nt || nt.sector !== 'boss_arena') break;
        if (nt.kind === 'pillar') {
          hitPillar = true;
          mon.hp = Math.max(1, mon.hp - 14);
          addOrRefreshStatus(mon.statuses, 'paralysis', 3, 1);
          addOrRefreshStatus(mon.statuses, 'off_balance', 3, 1);
          appendLog(state, 'skill', `[ ОГЛУШЕНИЕ! ] ${mon.name} со всего разбега врезается в колонну (-14 HP, оглушена)!`);
          pushToast(state, '[ БОСС ОГЛУШЁН О КОЛОННУ! ]', 'gold');
          events.push({ type: 'PILLAR_STUN', x: mon.x, y: mon.y, text: 'ОГЛУШЕНИЕ!', sfx: 'shield_clang' });
          break;
        }
        if (nx === p.x && ny === p.y && !playerInSafe) {
          hitPlayer = true;
          resolveMonsterAttack(mon);
          break;
        }
        if (nt.walkable && !getMonsterAt(state, nx, ny) && !getNpcAt(state, nx, ny)) {
          mon.x = nx;
          mon.y = ny;
        } else {
          break;
        }
      }
      if (!hitPillar && !hitPlayer) {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} проносится мимо и теряет ритм!`);
      }
      mon.telegraph = null;
      return;
    }

    if (tg.targetX === p.x && tg.targetY === p.y && !playerInSafe && dist <= (mon.isBoss ? 2 : 1)) {
      resolveMonsterAttack(mon);
      // Big Rat mandatory bounce-back straight 1 tile behind it!
      if (!mon.isBoss && tg.kind === 'ankle_lunge') {
        const bdx = mon.x - p.x;
        const bdy = mon.y - p.y;
        const bx = mon.x + Math.sign(bdx);
        const by = mon.y + Math.sign(bdy);
        if (
          isWalkable(state, bx, by) &&
          !getMonsterAt(state, bx, by) &&
          !getNpcAt(state, bx, by) &&
          !isSafeZoneSector(state.tiles[by]![bx]!.sector)
        ) {
          mon.x = bx;
          mon.y = by;
        } else {
          // Cornered against a wall — loses balance!
          addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
          appendLog(state, 'combat', `${mon.name} некуда отскочить — она теряет равновесие!`);
        }
      }
      mon.telegraph = null;
      return;
    } else {
      // Player sidestepped the telegraph!
      if (tg.kind === 'ankle_lunge' || tg.kind === 'boss_charge' || tg.kind === 'boss_cleave') {
        addOrRefreshStatus(mon.statuses, 'off_balance', 2, 1);
        appendLog(state, 'combat', `${mon.name} промахивается мимо пустой клетки и теряет ритм!`);
      }
      mon.telegraph = null;
    }
  }

  // Vision check (rats ignore player safely inside village/shop/spring)
  const canSee = !playerInSafe && hasLineOfSight(state, mon.x, mon.y, p.x, p.y, def.visionRange);
  if (mon.isBoss) {
    const bossArena = playerTile?.sector === 'boss_arena';
    if (bossArena) {
      mon.alerted = true;
      mon.inCombat = true;
      mon.lastKnownPlayerX = p.x;
      mon.lastKnownPlayerY = p.y;
    } else {
      mon.alerted = false;
      mon.inCombat = false;
      return;
    }
  } else if (canSee) {
    if (!mon.alerted) {
      mon.alerted = true;
      mon.inCombat = true;
      events.push({ type: 'SFX', sfx: mon.defId === 'alpha_rat' ? 'boss_roar' : 'rat_squeak', x: mon.x, y: mon.y });
      // Alpha Rat Pack-Leader howl alerts all nearby rats within 7 tiles!
      if (mon.defId === 'alpha_rat') {
        let rallied = 0;
        for (const ally of state.monsters) {
          if (!ally.alive || ally.id === mon.id || ally.isDummy || ally.isNpcSpar || ally.isBoss) continue;
          if (manhattan(ally.x, ally.y, mon.x, mon.y) <= 7) {
            if (!ally.alerted) rallied++;
            ally.alerted = true;
            ally.inCombat = true;
            ally.lastKnownPlayerX = p.x;
            ally.lastKnownPlayerY = p.y;
          }
        }
        appendLog(
          state,
          'danger',
          rallied > 0
            ? `${mon.name} издаёт пронзительный вой — стая (${rallied} крыс) бросается к вам!`
            : `${mon.name} скалит зубы и готовится к схватке!`
        );
      }
    }
    mon.lastKnownPlayerX = p.x;
    mon.lastKnownPlayerY = p.y;
  } else if (playerInSafe) {
    mon.inCombat = false;
    mon.alerted = false;
  }

  if (mon.alerted && mon.lastKnownPlayerX !== null && mon.lastKnownPlayerY !== null) {
    mon.turnsFought += 1;
    // Adjacent => telegraph lunge / swipe!
    if (dist === 1 && !playerInSafe) {
      mon.facingX = p.x - mon.x;
      mon.facingY = p.y - mon.y;
      if (mon.isBoss) {
        const dmg = Math.round(def.attack * diff.bossDmgMult * (mon.phase === 2 ? 1.2 : 1.0));
        const isCleave = mon.phase === 2 && rngChance(state.rngState, 0.45);
        mon.telegraph = {
          kind: isCleave ? 'boss_cleave' : 'claw_swipe',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: isCleave ? Math.round(dmg * 1.15) : dmg,
          targetZone: rngChance(state.rngState, 0.35) ? 'torso' : rngChance(state.rngState, 0.5) ? 'leftArm' : 'rightLeg',
        };
        appendLog(
          state,
          'danger',
          `${mon.name} ${isCleave ? 'замахивается широким ударом когтей!' : 'приседает перед ударом когтей!'}`
        );
      } else if (mon.defId === 'armored_rat') {
        // Armored Rat stands its ground and delivers a heavy torso/arm claw swipe
        const dmg = Math.round(def.attack * diff.ratDmgMult * 1.25);
        mon.telegraph = {
          kind: 'claw_swipe',
          targetX: p.x,
          targetY: p.y,
          expectedDamage: dmg,
          targetZone: rngChance(state.rngState, 0.55) ? 'torso' : 'leftArm',
        };
        appendLog(state, 'danger', `${mon.name} упирается лапами и готовит тяжёлый таран когтями!`);
      } else {
        const dmg = Math.round(def.attack * diff.ratDmgMult);
        const legZone = rngChance(state.rngState, 0.5) ? 'leftLeg' : 'rightLeg';
        const bx = mon.x + Math.sign(mon.x - p.x);
        const by = mon.y + Math.sign(mon.y - p.y);
        mon.telegraph = {
          kind: 'ankle_lunge',
          targetX: p.x,
          targetY: p.y,
          bounceX: bx,
          bounceY: by,
          expectedDamage: dmg,
          targetZone: legZone,
        };
        appendLog(state, 'combat', `${mon.name} напрягает задние лапы — готовит выпад в лодыжку!`);
      }
      return;
    }

    // Boss straight-line charge telegraph (2..4 tiles away on same row/col — lure into pillar!)
    if (
      mon.isBoss &&
      !playerInSafe &&
      dist >= 2 &&
      dist <= 4 &&
      (mon.x === p.x || mon.y === p.y) &&
      rngChance(state.rngState, 0.4)
    ) {
      const dmg = Math.round(def.attack * diff.bossDmgMult * 1.25);
      mon.facingX = Math.sign(p.x - mon.x);
      mon.facingY = Math.sign(p.y - mon.y);
      mon.telegraph = {
        kind: 'boss_charge',
        targetX: p.x,
        targetY: p.y,
        expectedDamage: dmg,
        targetZone: 'torso',
      };
      appendLog(state, 'danger', `${mon.name} бьёт лапами о плиты и готовит РАЗБЕГ по прямой! (Можно заманить в колонну.)`);
      return;
    }

    // Move closer to target
    const path = findPath(state, mon.x, mon.y, mon.lastKnownPlayerX, mon.lastKnownPlayerY, {
      ignoreMonsterId: mon.id,
      allowSafeZone: false,
    });
    if (path.length > 0) {
      const step = path[0]!;
      // Boss cannot leave boss arena!
      if (mon.isBoss && state.tiles[step.y]![step.x]!.sector !== 'boss_arena') return;
      if (!(step.x === p.x && step.y === p.y) && !getMonsterAt(state, step.x, step.y) && !getNpcAt(state, step.x, step.y)) {
        mon.facingX = step.x - mon.x;
        mon.facingY = step.y - mon.y;
        mon.x = step.x;
        mon.y = step.y;
      }
    } else {
      // Reached last known spot — drop alert
      if (mon.x === mon.lastKnownPlayerX && mon.y === mon.lastKnownPlayerY) {
        mon.alerted = false;
      }
    }
    return;
  }

  // Alive patrolling behavior on fixed handcrafted map!
  if (mon.patrolPoints.length > 0 && rngChance(state.rngState, 0.55)) {
    const wp = mon.patrolPoints[mon.patrolIndex]!;
    if (mon.x === wp.x && mon.y === wp.y) {
      mon.patrolIndex = (mon.patrolIndex + 1) % mon.patrolPoints.length;
    } else {
      const path = findPath(state, mon.x, mon.y, wp.x, wp.y, {
        ignoreMonsterId: mon.id,
        maxSteps: 40,
      });
      const step = path[0];
      if (step && !(step.x === p.x && step.y === p.y) && !getMonsterAt(state, step.x, step.y) && !getNpcAt(state, step.x, step.y)) {
        mon.facingX = step.x - mon.x;
        mon.facingY = step.y - mon.y;
        mon.x = step.x;
        mon.y = step.y;
      } else if (rngChance(state.rngState, 0.35)) {
        mon.patrolIndex = (mon.patrolIndex + 1) % mon.patrolPoints.length;
      }
    }
  } else if (rngChance(state.rngState, 0.25)) {
    // Small idle shuffle near home
    const dx = rngInt(state.rngState, -1, 1);
    const dy = dx === 0 ? rngInt(state.rngState, -1, 1) : 0;
    const nx = mon.x + dx;
    const ny = mon.y + dy;
    if (
      manhattan(nx, ny, mon.homeX, mon.homeY) <= 3 &&
      isWalkable(state, nx, ny) &&
      !isSafeZoneSector(state.tiles[ny]![nx]!.sector) &&
      !getMonsterAt(state, nx, ny) &&
      !getNpcAt(state, nx, ny) &&
      !(nx === p.x && ny === p.y)
    ) {
      mon.x = nx;
      mon.y = ny;
    }
  }
}
