import { describe, expect, it } from 'vitest';
import { FLOOR1_LANDMARKS } from '../src/content/floors/floor01.ts';
import { addItemToInventory } from '../src/core/combat/inventory.ts';
import { isSkillUnlocked } from '../src/core/combat/stats.ts';
import {
  createEmptyInput,
  createRealtimeGame,
  getRealtimeHudSkills,
  moveCircleSlide,
  restoreRealtimeFromCore,
  rtApplyCoreCommand,
  serializeRealtimeSnapshot,
  stepRealtime,
} from '../src/core/realtime/index.ts';
import type { RealtimeState, RtEvent } from '../src/core/realtime/index.ts';

function stepFor(rt: RealtimeState, seconds: number, inputFn?: (t: number) => ReturnType<typeof createEmptyInput>, dt = 1 / 60): RtEvent[] {
  const all: RtEvent[] = [];
  const steps = Math.max(1, Math.ceil(seconds / dt));
  for (let i = 0; i < steps; i++) {
    const inp = inputFn ? inputFn(i * dt) : createEmptyInput();
    if (!inputFn) {
      inp.aimWorldX = rt.player.x + 2;
      inp.aimWorldY = rt.player.y;
    }
    all.push(...stepRealtime(rt, inp, dt));
  }
  return all;
}

describe('Real-Time Action Core (Floor 1 — Ravenswatch style)', () => {
  it('moves smoothly with WASD and slides along walls without getting stuck', () => {
    const rt = createRealtimeGame('true', 501);
    const sx = rt.player.x;
    const sy = rt.player.y;

    stepFor(rt, 0.35, () => {
      const i = createEmptyInput();
      i.moveX = 1;
      i.aimWorldX = rt.player.x + 3;
      i.aimWorldY = rt.player.y;
      return i;
    });

    expect(rt.player.x).toBeGreaterThan(sx + 0.8);
    expect(Math.abs(rt.player.y - sy)).toBeLessThan(0.15);

    // Wall-slide check on a solid wall corner
    const wallX = 10;
    const wallY = 10;
    rt.core.tiles[wallY]![wallX]!.walkable = false;
    const res = moveCircleSlide(rt.core, wallX - 0.5, wallY + 0.5, 0.9, 0.8, 0.32);
    expect(res.hitX).toBe(true);
    expect(res.y).toBeGreaterThan(wallY + 0.9); // slid cleanly downward along the wall!
  });

  it('dashes with Space, consumes charge, spawns ghost trail, breaks snare, and grants i-frames / perfect dodge', () => {
    const rt = createRealtimeGame('true', 502);
    for (const e of rt.enemies) if (!e.isDummy) e.alive = false;
    rt.player.snareTimer = 1.5;

    const sx = rt.player.x;
    const inp = createEmptyInput();
    inp.moveX = 1;
    inp.dashPressed = true;
    inp.aimWorldX = sx + 5;
    inp.aimWorldY = rt.player.y;
    const evs = stepRealtime(rt, inp, 1 / 60);

    expect(rt.player.dashCharges).toBe(1);
    expect(rt.player.iFrames).toBeGreaterThan(0.2);
    expect(rt.player.snareTimer).toBe(0);
    expect(evs.some((e) => e.sfx === 'dash_whoosh')).toBe(true);

    // Continue dash flight
    stepFor(rt, 0.25);
    expect(rt.player.x).toBeGreaterThan(sx + 1.5);
    expect(rt.ghosts.length).toBeGreaterThan(0);

    // Perfect Dodge when an enemy telegraph resolves during active i-frames (outside safe zone)
    const rat = rt.enemies.find((e) => e.defId === 'big_rat')!;
    rat.alive = true;
    rat.x = 32.5;
    rat.y = 50.5;
    rt.player.x = 31.5;
    rt.player.y = 50.5;
    const hpBefore = rt.core.player.hp;
    rt.player.iFrames = 0.25;
    rt.player.hurtIFrames = 0;
    rt.telegraphs.push({
      id: 'tg_dodge',
      sourceId: rat.id,
      owner: 'enemy',
      shape: 'cone',
      x: rat.x,
      y: rat.y,
      angle: Math.PI,
      radius: 2.2,
      arcRad: 1.6,
      elapsed: 0.99,
      duration: 1.0,
      damage: 14,
      color: 'crimson',
      resolved: false,
      effectTag: 'bite',
    });
    const dEvs = stepRealtime(rt, createEmptyInput(), 0.05);
    expect(rt.core.player.hp).toBe(hpBefore);
    expect(rt.totalDodges).toBeGreaterThanOrEqual(1);
    expect(dEvs.some((e) => e.sfx === 'perfect_dodge')).toBe(true);

    // Wait for charge regen
    stepFor(rt, 1.6);
    expect(rt.player.dashCharges).toBe(2);
  });

  it('chains 3-hit LMB melee combo on training dummy with slash arcs and cooldowns', () => {
    const rt = createRealtimeGame('true', 503);
    const dummy = rt.enemies.find((e) => e.isDummy)!;
    rt.player.x = dummy.x - 1.0;
    rt.player.y = dummy.y;

    let damageEvents = 0;
    const seenCombos = new Set<string>();
    for (let swing = 0; swing < 3; swing++) {
      // Wait for swing cooldown
      stepFor(rt, 0.42, () => {
        const i = createEmptyInput();
        i.aimWorldX = dummy.x;
        i.aimWorldY = dummy.y;
        return i;
      });
      const inp = createEmptyInput();
      inp.attackPressed = true;
      inp.aimWorldX = dummy.x;
      inp.aimWorldY = dummy.y;
      const evs = stepRealtime(rt, inp, 1 / 60);
      for (const ev of evs) {
        if (ev.sfx && ev.sfx.startsWith('combo_')) seenCombos.add(ev.sfx);
        if (ev.type === 'DAMAGE' && ev.entityId === dummy.id) damageEvents++;
      }
    }

    expect(seenCombos.size).toBeGreaterThanOrEqual(2);
    expect(damageEvents).toBe(3);
    expect(dummy.hp).toBe(dummy.maxHp); // immortal practice dummy
  });

  it('breaks armored_rat frontal shell with RMB heavy attack (guardBreaker)', () => {
    const rt = createRealtimeGame('true', 504);
    for (const e of rt.enemies) e.alive = false;
    const arm = rt.enemies.find((e) => e.defId === 'armored_rat')!;
    arm.alive = true;
    // Place in dungeon outer_corridors so safe zone does not block AI/combat
    rt.player.x = 32.5;
    rt.player.y = 50.5;
    arm.x = 33.6;
    arm.y = 50.5;
    arm.facingAngle = Math.PI; // facing straight at player!
    arm.facingRight = false;
    arm.hp = 60;
    arm.maxHp = 60;
    arm.armorBrokenTimer = 0;
    rt.core.player.equipment.mainHand = { uid: 'test_sw', itemId: 'rusty_sword', count: 1 };
    rt.core.player.stamina = 60;
    for (let dx = -1; dx <= 3; dx++) {
      rt.core.tiles[50]![32 + dx]!.kind = 'stone_floor';
      rt.core.tiles[50]![32 + dx]!.walkable = true;
    }

    // Light attack from front is mitigated while shell intact
    const light = createEmptyInput();
    light.attackPressed = true;
    light.aimWorldX = arm.x;
    light.aimWorldY = arm.y;
    stepRealtime(rt, light, 1 / 60);
    const dmgLight = 60 - arm.hp;
    expect(dmgLight).toBeGreaterThan(0);

    // Wait cooldown, re-align face-to-face, & strike with RMB power attack -> breaks armor shell
    arm.hp = 60;
    arm.x = 33.6;
    arm.y = 50.5;
    arm.facingAngle = Math.PI;
    arm.facingRight = false;
    rt.player.x = 32.5;
    rt.player.y = 50.5;
    rt.player.attackCooldown = 0;
    rt.player.heavyCooldown = 0;
    rt.player.swingTimer = 0;
    const heavy = createEmptyInput();
    heavy.heavyPressed = true;
    heavy.aimWorldX = arm.x;
    heavy.aimWorldY = arm.y;
    const hEvs = stepRealtime(rt, heavy, 1 / 60);
    const dmgHeavy = 60 - arm.hp;
    expect(dmgHeavy).toBeGreaterThan(dmgLight);
    expect(arm.armorBrokenTimer).toBeGreaterThan(0);
    expect(hEvs.some((e) => e.sfx === 'heavy_slam' || e.sfx === 'guard_break' || e.sfx === 'parry_clang')).toBe(true);
  });

  it('performs Perfect Parry on Shift timing, negates damage, stuns attacker, and reflects projectiles', () => {
    const rt = createRealtimeGame('true', 505);
    for (const e of rt.enemies) e.alive = false;
    const rat = rt.enemies.find((e) => e.defId === 'big_rat')!;
    rat.alive = true;
    rt.player.x = 32.5;
    rt.player.y = 50.5;
    rat.x = 33.5;
    rat.y = 50.5;
    rat.hp = 40;
    for (let dx = -1; dx <= 3; dx++) {
      rt.core.tiles[50]![32 + dx]!.kind = 'stone_floor';
      rt.core.tiles[50]![32 + dx]!.walkable = true;
    }
    const hpBefore = rt.core.player.hp;

    // Trigger Shift parry window
    const sInp = createEmptyInput();
    sInp.blockPressed = true;
    sInp.blockHeld = true;
    sInp.aimWorldX = rat.x;
    sInp.aimWorldY = rat.y;
    stepRealtime(rt, sInp, 1 / 60);
    expect(rt.player.parryWindow).toBeGreaterThan(0.15);

    // Melee telegraph resolves during parry window -> zero damage + attacker stunned!
    rt.telegraphs.push({
      id: 'tg_parry',
      sourceId: rat.id,
      owner: 'enemy',
      shape: 'cone',
      x: rat.x,
      y: rat.y,
      angle: Math.PI,
      radius: 2.0,
      arcRad: 1.5,
      elapsed: 0.99,
      duration: 1.0,
      damage: 18,
      color: 'crimson',
      resolved: false,
      effectTag: 'bite',
    });
    const pEvs = stepRealtime(rt, sInp, 0.05);
    expect(rt.core.player.hp).toBe(hpBefore);
    expect(rt.totalParries).toBeGreaterThanOrEqual(1);
    expect(rat.stunTimer).toBeGreaterThan(0.5);
    expect(pEvs.some((e) => e.sfx === 'parry_clang')).toBe(true);

    // Projectile reflect (after melee parry hitstop clears)!
    rt.hitstopTimer = 0;
    rt.player.parryWindow = 0.25;
    rt.projectiles.push({
      id: 'proj_enemy',
      kind: 'arrow_regular',
      owner: 'trap',
      x: rt.player.x + 0.2,
      y: rt.player.y,
      vx: -8,
      vy: 0,
      angle: Math.PI,
      radius: 0.16,
      damage: 12,
      life: 2,
      maxLife: 2,
      pierce: 0,
      hitIds: [],
      color: '#ff9060',
      knockback: 2,
    });
    const rEvs = stepRealtime(rt, createEmptyInput(), 1 / 60);
    const reflected = rt.projectiles.find((pr) => pr.id === 'proj_enemy');
    expect(reflected?.owner).toBe('player');
    expect(reflected?.vx).toBeGreaterThan(0);
    expect(rEvs.some((e) => e.sfx === 'parry_clang')).toBe(true);
  });

  it('stuns Giant Rat Boss when charge slams into a pillar, triggers <50% cave-in, and clears adds on kill', () => {
    const rt = createRealtimeGame('true', 506);
    const boss = rt.enemies.find((e) => e.isBoss)!;
    // Place boss charging right into a stone pillar in boss_arena
    const px = 76;
    const py = 18;
    rt.core.tiles[py]![px]!.kind = 'pillar';
    rt.core.tiles[py]![px]!.walkable = false;
    rt.core.tiles[py]![px]!.transparent = false;
    for (let x = px - 4; x < px; x++) {
      rt.core.tiles[py]![x]!.kind = 'stone_floor';
      rt.core.tiles[py]![x]!.walkable = true;
    }
    rt.player.x = 70.5;
    rt.player.y = 22.5;
    boss.x = px - 1.5;
    boss.y = py + 0.5;
    boss.alerted = true;
    boss.state = 'charge';
    boss.stateTimer = 1.0;
    boss.chargeDirX = 1;
    boss.chargeDirY = 0;
    boss.chargeSpeed = 10.5;
    boss.chargeDamage = 20;
    const bossHp0 = boss.hp;

    const cEvs = stepFor(rt, 0.35);
    expect(boss.stunTimer).toBeGreaterThan(1.5);
    expect(boss.hp).toBeLessThan(bossHp0);
    expect(cEvs.some((e) => e.sfx === 'pillar_crash')).toBe(true);

    // Drop below 50% -> Phase 2 cave-in + boss_add rats
    boss.stunTimer = 0;
    boss.state = 'chase';
    boss.hp = Math.floor(boss.maxHp * 0.45);
    rt.core.currentSector = 'boss_arena';
    const p2Evs = stepFor(rt, 0.15);
    expect(boss.phase).toBeGreaterThanOrEqual(2);
    expect(boss.caveInTriggered).toBe(true);
    expect(p2Evs.some((e) => e.sfx === 'boss_roar')).toBe(true);
    expect(rt.enemies.some((e) => e.isBossAdd && e.alive)).toBe(true);

    // Kill boss -> surviving boss adds are cleared & Floor 1 stairs unlock victory (NOT Floor 2!)
    boss.hp = 1;
    boss.stunTimer = 2;
    rt.player.x = boss.x - 1.2;
    rt.player.y = boss.y;
    const killInp = createEmptyInput();
    killInp.attackPressed = true;
    killInp.aimWorldX = boss.x;
    killInp.aimWorldY = boss.y;
    stepRealtime(rt, killInp, 1 / 60);
    expect(boss.alive).toBe(false);
    expect(rt.core.player.bossDefeated).toBe(true);
    expect(rt.enemies.every((e) => !e.isBossAdd || !e.alive)).toBe(true);

    // Stepping onto stairs_down clears Floor 1 ONLY (wait past boss-kill hitstop)
    rt.hitstopTimer = 0;
    rt.player.x = FLOOR1_LANDMARKS.stairsDownPos.x + 0.5;
    rt.player.y = FLOOR1_LANDMARKS.stairsDownPos.y + 0.5;
    const stEvs = stepFor(rt, 0.1);
    expect(rt.core.floor).toBe(1);
    expect(rt.core.floorCleared).toBe(true);
    expect(stEvs.some((e) => e.type === 'FLOOR_CLEAR')).toBe(true);
  });

  it('bursts oil_barrel with staff_of_flame fireball and flips shortcut lever via [E]', () => {
    const rt = createRealtimeGame('true', 507);
    for (const e of rt.enemies) e.alive = false;
    const bx = 30;
    const by = 50;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        rt.core.tiles[by + dy]![bx + dx]!.kind = 'stone_floor';
        rt.core.tiles[by + dy]![bx + dx]!.walkable = true;
        rt.core.tiles[by + dy]![bx + dx]!.transparent = true;
        rt.core.tiles[by + dy]![bx + dx]!.oil = false;
        rt.core.tiles[by + dy]![bx + dx]!.fireTurns = 0;
      }
    }
    rt.core.tiles[by]![bx]!.kind = 'oil_barrel';
    rt.core.tiles[by]![bx]!.walkable = false;
    rt.core.player.equipment.mainHand = { uid: 'stf', itemId: 'staff_of_flame', count: 1 };
    rt.core.player.mp = 30;
    rt.player.x = bx - 2.0;
    rt.player.y = by + 0.5;

    const fbInp = createEmptyInput();
    fbInp.weaponSkillPressed = true;
    fbInp.aimWorldX = bx + 0.5;
    fbInp.aimWorldY = by + 0.5;
    stepRealtime(rt, fbInp, 1 / 60);
    const fEvs = stepFor(rt, 0.5);
    expect(rt.core.tiles[by]![bx]!.kind).toBe('rubble');
    expect(fEvs.some((e) => e.type === 'BARREL_BURST' || e.sfx === 'barrel_burst')).toBe(true);

    // Flip a real Floor 1 shortcut lever with [E]
    let leverX = -1;
    let leverY = -1;
    for (let y = 0; y < rt.core.height && leverX < 0; y++) {
      for (let x = 0; x < rt.core.width && leverX < 0; x++) {
        const t = rt.core.tiles[y]![x]!;
        if (t.kind === 'lever_off' && t.leverTarget) {
          leverX = x;
          leverY = y;
        }
      }
    }
    expect(leverX).toBeGreaterThanOrEqual(0);
    const target = rt.core.tiles[leverY]![leverX]!.leverTarget!;
    expect(rt.core.tiles[target.y]![target.x]!.walkable).toBe(false);
    rt.player.x = leverX + 0.5;
    rt.player.y = leverY + 1.2;
    stepRealtime(rt, createEmptyInput(), 1 / 60); // update nearestInteract
    const eInp = createEmptyInput();
    eInp.interactPressed = true;
    eInp.interactHeld = true;
    stepRealtime(rt, eInp, 1 / 60);
    expect(rt.core.tiles[leverY]![leverX]!.kind).toBe('lever_on');
    expect(rt.core.tiles[target.y]![target.x]!.walkable).toBe(true);
  });

  it('disarms traps via holding [E], freezes simulation when paused, and round-trips snapshots', () => {
    const rt = createRealtimeGame('true', 508);
    for (const e of rt.enemies) e.alive = false;
    const tx = 30;
    const ty = 50;
    rt.core.tiles[ty]![tx]!.kind = 'spike_trap';
    rt.core.tiles[ty]![tx]!.walkable = true;
    rt.core.tiles[ty]![tx]!.trapDisarmed = false;
    rt.traps[`${tx},${ty}`] = {
      key: `${tx},${ty}`,
      tx,
      ty,
      kind: 'spike_trap',
      phase: 'idle',
      timer: 0,
      cycleOffset: 0,
      firedForStep: false,
    };
    rt.player.x = tx - 0.8;
    rt.player.y = ty + 0.5;

    stepFor(rt, 2.0, () => {
      const i = createEmptyInput();
      i.interactHeld = true;
      i.aimWorldX = tx + 0.5;
      i.aimWorldY = ty + 0.5;
      return i;
    });
    expect(rt.core.tiles[ty]![tx]!.trapDisarmed).toBe(true);
    expect(getRealtimeHudSkills(rt).length).toBe(3);

    // Pause freezes simulation completely
    rt.paused = true;
    const pxBefore = rt.player.x;
    const tBefore = rt.elapsed;
    const moveInp = createEmptyInput();
    moveInp.moveX = 1;
    expect(stepRealtime(rt, moveInp, 0.05)).toEqual([]);
    expect(rt.player.x).toBe(pxBefore);
    expect(rt.elapsed).toBe(tBefore);

    // Snapshot round-trip
    rt.paused = false;
    addItemToInventory(rt.core, 'hp_potion', 2);
    const snap = serializeRealtimeSnapshot(rt);
    const restored = restoreRealtimeFromCore(snap);
    expect(restored.core.floor).toBe(1);
    expect(Math.floor(restored.player.x)).toBe(snap.player.x);
    expect(restored.core.player.inventory.some((it) => it?.itemId === 'hp_potion')).toBe(true);
  });

  it('triggers Ainshar dramatic beam via dialogue and passes trial on Shift block', () => {
    const rt = createRealtimeGame('true', 509);
    const ainshar = rt.core.npcs.find((n) => n.id === 'ainshar')!;
    ainshar.visible = true;
    rt.player.x = ainshar.x + 0.5;
    rt.player.y = ainshar.y + 1.2;
    rt.core.activeDialogue = { npcId: 'ainshar', nodeId: 'philosophy_q2' };

    rtApplyCoreCommand(rt, { type: 'DIALOGUE_CHOICE', choiceId: 'stand_firm' });
    expect(rt.ainsharTrialActive).toBe(true);
    expect(rt.telegraphs.some((t) => t.shape === 'ainshar_beam')).toBe(true);

    // Block before beam lands -> trial passed!
    stepFor(rt, 2.1, () => {
      const i = createEmptyInput();
      i.blockHeld = true;
      i.aimWorldX = ainshar.x + 0.5;
      i.aimWorldY = ainshar.y + 0.5;
      return i;
    });
    expect(rt.core.isDead).toBe(false);
    expect(rt.core.activeDialogue?.npcId).toBe('ainshar');
    expect(rt.core.activeDialogue?.nodeId).toBe('trial_passed');

    rtApplyCoreCommand(rt, { type: 'DIALOGUE_CHOICE', choiceId: 'learn_iyrak' });
    expect(isSkillUnlocked(rt.core.player, 'iyrak_weapons_technique')).toBe(true);
  });

  it('scales Floor 1 real-time enemies 3x, round-trips scaled HP cleanly, and restrains combo 3 slash', () => {
    const rt = createRealtimeGame('true', 510);
    const rat = rt.enemies.find((e) => e.defId === 'big_rat')!;
    const boss = rt.enemies.find((e) => e.isBoss)!;
    const dummy = rt.enemies.find((e) => e.isDummy)!;

    expect(rat.maxHp).toBeGreaterThanOrEqual(66);
    expect(rat.attack).toBeGreaterThanOrEqual(21);
    expect(boss.maxHp).toBeGreaterThanOrEqual(444);
    expect(boss.attack).toBeGreaterThanOrEqual(63);
    expect(dummy.maxHp).toBe(999);
    expect(dummy.attack).toBe(0);

    // Snapshot round-trip preserves 3x HP without inflating or shrinking
    rat.hp = Math.floor(rat.maxHp * 0.5);
    const hpBefore = rat.hp;
    const snap = serializeRealtimeSnapshot(rt);
    const restored = restoreRealtimeFromCore(snap);
    const ratRestored = restored.enemies.find((e) => e.id === rat.id)!;
    expect(ratRestored.maxHp).toBe(rat.maxHp);
    expect(Math.abs(ratRestored.hp - hpBefore)).toBeLessThanOrEqual(3);

    // Repeated rtApplyCoreCommand calls must never divide live 3x enemy/boss HP by hpScale!
    const bossHpStart = boss.hp;
    const ratHpStart = rat.hp;
    for (let i = 0; i < 4; i++) {
      rtApplyCoreCommand(rt, { type: 'REST' });
    }
    expect(rt.enemies.find((e) => e.id === rat.id)!.hp).toBe(ratHpStart);
    expect(rt.enemies.find((e) => e.isBoss)!.hp).toBe(bossHpStart);

    // Combo 3 is a modest slash follow-up (no auto-crit nuke / slam arc)
    rt.core.player.equipment.mainHand = { uid: 'sw_c', itemId: 'rusty_sword', count: 1 };
    rt.player.comboStep = 2;
    rt.player.attackCooldown = 0;
    rt.player.swingTimer = 0;
    rt.player.x = dummy.x - 1.2;
    rt.player.y = dummy.y;
    rt.core.player.stamina = 60;
    const inp = createEmptyInput();
    inp.attackPressed = true;
    inp.aimWorldX = dummy.x;
    inp.aimWorldY = dummy.y;
    const evs = stepRealtime(rt, inp, 1 / 60);
    const hit = evs.find((ev) => ev.type === 'DAMAGE' && ev.entityId === dummy.id);
    const arc = rt.slashArcs[rt.slashArcs.length - 1]!;
    expect(arc.style).toBe('slash');
    expect(arc.arcRad).toBeLessThanOrEqual(2.0);
    expect(hit?.crit).toBe(false);
    expect(hit?.amount ?? 99).toBeLessThanOrEqual(8);
  });
});
