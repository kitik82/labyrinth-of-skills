import { createNewGame, dispatch, enterFloor, fireBowSpecificArrow } from '../src/core/engine/engine.ts';
import { addItemToInventory } from '../src/core/combat/inventory.ts';
import { computeDerivedStats, isSkillUnlocked } from '../src/core/combat/stats.ts';
import { unlockSkill } from '../src/core/progression/skillEngine.ts';
import { findPath } from '../src/core/world/pathfinding.ts';
import { recomputeFov } from '../src/core/world/fov.ts';
import type { DifficultyId } from '../src/core/types/index.ts';

interface SimResult {
  build: string;
  difficulty: DifficultyId;
  wins: number;
  trials: number;
  avgTurns: number;
  avgHpLeft: number;
}

function runBossSim(
  difficulty: DifficultyId,
  build: 'rookie_sword' | 'tower_shield' | 'status_tactician' | 'oil_bomber' | 'iyrak_hybrid',
  trials = 40
): SimResult {
  let wins = 0;
  let totalTurns = 0;
  let totalHp = 0;

  for (let t = 0; t < trials; t++) {
    const s = createNewGame(difficulty, 1000 + t * 31, 1);
    const boss = s.monsters.find((m) => m.isBoss)!;
    // Place player right inside boss arena near boss
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.currentSector = 'boss_arena';

    // Equip build loadout
    s.player.equipment.armor = { uid: 'eq1', itemId: 'worn_cloth_armor', count: 1 };
    s.player.equipment.mainHand = { uid: 'eq2', itemId: 'rusty_sword', count: 1 };

    if (build === 'tower_shield' || build === 'status_tactician' || build === 'iyrak_hybrid') {
      s.player.level = 3;
      s.player.baseStrength = 12;
      s.player.baseAgility = 15;
      s.player.baseIntelligence = 12;
      s.player.equipment.wristGuard = { uid: 'eq3', itemId: 'worn_wrist_guard', count: 1 };
      s.player.equipment.offHand = { uid: 'eq4', itemId: 'heavy_tower_shield', count: 1 };
      unlockSkill(s, 'block', []);
      unlockSkill(s, 'endurance', []);
    }

    if (build === 'status_tactician' || build === 'iyrak_hybrid') {
      addItemToInventory(s, 'arrow_poison', 5);
      addItemToInventory(s, 'arrow_paralysis', 8);
      s.player.equipment.beltQuick = { uid: 'eq5', itemId: 'staff_of_flame', count: 1 };
      unlockSkill(s, 'fireball', []);
    }

    if (build === 'iyrak_hybrid') {
      s.player.level = 4;
      s.player.baseStrength = 14;
      s.player.baseAgility = 18;
      s.player.baseIntelligence = 14;
      s.player.equipment.gloves = { uid: 'eq6', itemId: 'brawler_gloves', count: 1 };
      s.player.equipment.ring1 = { uid: 'eq7', itemId: 'faded_ring', count: 1 };
      s.player.equipment.ring2 = { uid: 'eq8', itemId: 'tarnished_ring', count: 1 };
      unlockSkill(s, 'iyrak_weapons_technique', []);
      unlockSkill(s, 'deflection', []);
      unlockSkill(s, 'counter', []);
      unlockSkill(s, 'breathless_attack', []);
    }

    if (build === 'oil_bomber') {
      s.player.level = 2;
      s.player.equipment.offHand = { uid: 'eq4', itemId: 'wooden_shield', count: 1 };
      addItemToInventory(s, 'oil_flask', 2);
      addItemToInventory(s, 'fire_bomb', 4);
      addItemToInventory(s, 'hp_potion', 2);
    }

    const d = computeDerivedStats(s.player);
    recomputeFov(s, s.player.x, s.player.y, d.fovRadius);
    s.player.hp = d.maxHp;
    s.player.mp = d.maxMp;
    s.player.stamina = d.maxStamina;

    let oilThrown = false;
    let bombsLeft = build === 'oil_bomber' ? 4 : 0;
    let poisonShot = false;
    let fireballShot = false;

    for (let step = 0; step < 120 && !s.isDead && boss.alive; step++) {
      // Tactical decision per build
      const hpSlot = s.player.inventory.findIndex((it) => it?.itemId === 'hp_potion');
      if (s.player.hp < d.maxHp * 0.45 && hpSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: hpSlot });
        continue;
      }
      if (build === 'oil_bomber' && !oilThrown) {
        const idx = s.player.inventory.findIndex((it) => it?.itemId === 'oil_flask');
        if (idx >= 0) {
          dispatch(s, { type: 'USE_ITEM', slotIndex: idx, targetX: boss.x, targetY: boss.y });
          oilThrown = true;
          continue;
        }
      }
      if (build === 'oil_bomber' && bombsLeft > 0) {
        const idx = s.player.inventory.findIndex((it) => it?.itemId === 'fire_bomb');
        if (idx >= 0) {
          dispatch(s, { type: 'USE_ITEM', slotIndex: idx, targetX: boss.x, targetY: boss.y });
          bombsLeft--;
          continue;
        }
      }
      if ((build === 'status_tactician' || build === 'iyrak_hybrid') && !fireballShot && s.player.mp >= 3) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'fireball', targetX: boss.x, targetY: boss.y });
        fireballShot = true;
        continue;
      }
      if ((build === 'status_tactician' || build === 'iyrak_hybrid') && !poisonShot) {
        fireBowSpecificArrow(s, 'arrow_poison', boss.x, boss.y);
        poisonShot = true;
        continue;
      }
      if (
        (build === 'status_tactician' || build === 'iyrak_hybrid') &&
        boss.phase === 1 &&
        boss.telegraph &&
        s.player.inventory.some((it) => it?.itemId === 'arrow_paralysis')
      ) {
        fireBowSpecificArrow(s, 'arrow_paralysis', boss.x, boss.y);
        continue;
      }
      if (boss.telegraph && (build === 'tower_shield' || build === 'status_tactician' || build === 'iyrak_hybrid')) {
        if (build === 'iyrak_hybrid' && s.player.skills.counter?.cooldown === 0 && s.player.mp >= 5) {
          dispatch(s, { type: 'USE_SKILL', skillId: 'counter' });
          continue;
        }
        dispatch(s, { type: 'BLOCK' });
        continue;
      }

      const dx = Math.sign(boss.x - s.player.x);
      const dy = Math.sign(boss.y - s.player.y);
      dispatch(s, { type: 'MOVE_OR_ATTACK', dx: dx || 0, dy: dx ? 0 : dy });
    }

    if (!boss.alive) {
      wins++;
      totalTurns += s.turn;
      totalHp += s.player.hp;
    }
  }

  return {
    build,
    difficulty,
    wins,
    trials,
    avgTurns: wins ? Math.round(totalTurns / wins) : 0,
    avgHpLeft: wins ? Math.round(totalHp / wins) : 0,
  };
}

console.log('=== HEADLESS MONTE-CARLO BOSS BALANCE SIMULATIONS ===');
const builds = ['rookie_sword', 'tower_shield', 'oil_bomber', 'status_tactician', 'iyrak_hybrid'] as const;
for (const diff of ['normal', 'true'] as DifficultyId[]) {
  console.log(`\n--- Difficulty: ${diff.toUpperCase()} ---`);
  for (const b of builds) {
    if (diff === 'normal' && b === 'iyrak_hybrid') continue;
    const r = runBossSim(diff, b, 30);
    console.log(
      `${r.build.padEnd(18)} | Wins: ${String(r.wins).padStart(2)}/${r.trials} (${Math.round((r.wins / r.trials) * 100)}%) | AvgTurns: ${r.avgTurns} | AvgHP: ${r.avgHpLeft}`
    );
  }
}

function runFloor2EncounterSim(
  difficulty: DifficultyId,
  encounter: 'goblin_squad' | 'shaman_duo' | 'lakiratas_servant' | 'lakiratas_awakened',
  trials = 25
) {
  let wins = 0;
  let deaths = 0;
  let timeouts = 0;
  let totalTurns = 0;
  let totalHp = 0;
  let avgDef = 0;
  const isAwk = encounter === 'lakiratas_awakened';
  for (let t = 0; t < trials; t++) {
    const s = createNewGame(difficulty, 5000 + t * 41, 1);
    enterFloor(s, 2, []);
    s.player.level = isAwk ? 6 : 5;
    s.player.baseStrength = isAwk ? 16 : 14;
    s.player.baseAgility = isAwk ? 17 : 15;
    s.player.baseIntelligence = isAwk ? 14 : 13;
    s.player.equipment.mainHand = { uid: 'f2w', itemId: 'clawed_spear', count: 1 };
    s.player.equipment.offHand = { uid: 'f2s', itemId: 'mine_shield', count: 1 };
    s.player.equipment.armor = { uid: 'f2a', itemId: 'rat_hide_brigandine', count: 1 };
    s.player.equipment.gloves = { uid: 'f2g', itemId: 'claw_gauntlets', count: 1 };
    if (isAwk) {
      s.player.equipment.ring1 = { uid: 'f2r1', itemId: 'alpha_fang', count: 1 };
      if (difficulty === 'true') {
        s.player.equipment.ring2 = { uid: 'f2r2', itemId: 'tarnished_ring', count: 1 };
      }
    }
    addItemToInventory(s, 'hp_potion', isAwk ? 3 : encounter === 'lakiratas_servant' ? 1 : 2);
    if (isAwk) addItemToInventory(s, 'rage_potion', 1);
    unlockSkill(s, 'block', []);
    unlockSkill(s, 'shieldmanship', []);
    unlockSkill(s, 'deflection', []);
    if (isAwk) {
      unlockSkill(s, 'endurance', []);
      unlockSkill(s, 'unarmed_grit', []);
      unlockSkill(s, 'pain_reduction', []);
      if (difficulty === 'true') {
        unlockSkill(s, 'iyrak_weapons_technique', []);
      }
    }
    if (encounter === 'shaman_duo') {
      unlockSkill(s, 'magic_resistance', []);
      unlockSkill(s, 'mental_resistance', []);
    }
    const d = computeDerivedStats(s.player);
    avgDef = d.defense;
    s.player.hp = d.maxHp;
    s.player.mp = d.maxMp;
    s.player.stamina = d.maxStamina;

    if (encounter === 'lakiratas_servant' || isAwk) {
      s.player.x = 92;
      s.player.y = 69;
      s.currentSector = 'lakiratas_altar';
      dispatch(s, { type: 'INTERACT', x: 92, y: 68 });
      dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: isAwk ? 'trial_awakened' : 'trial_normal' });
    } else if (encounter === 'shaman_duo') {
      const shaman = s.monsters.find((m) => m.defId === 'goblin_shaman')!;
      s.player.x = shaman.x - 2;
      s.player.y = shaman.y;
      s.currentSector = 'f2_boss_sanctum';
    } else {
      const sk = s.monsters.find((m) => m.defId === 'goblin_shield')!;
      s.player.x = sk.x - 1;
      s.player.y = sk.y;
    }

    const squadIds =
      encounter === 'goblin_squad'
        ? new Set(
            s.monsters
              .filter(
                (m) =>
                  m.alive &&
                  m.defId.startsWith('goblin_') &&
                  m.sector === s.tiles[s.player.y]?.[s.player.x]?.sector &&
                  Math.abs(m.x - s.player.x) + Math.abs(m.y - s.player.y) <= 7
              )
              .map((m) => m.id)
          )
        : null;

    const targets =
      isAwk
        ? () => s.monsters.filter((m) => m.alive && m.defId === 'lakiratas_servant_awakened')
        : encounter === 'lakiratas_servant'
          ? () => s.monsters.filter((m) => m.alive && m.defId === 'lakiratas_servant')
          : encounter === 'shaman_duo'
            ? () => s.monsters.filter((m) => m.alive && (m.defId === 'goblin_shaman' || m.defId === 'goblin_guard'))
            : () => s.monsters.filter((m) => m.alive && squadIds!.has(m.id));

    let finished = false;
    const maxSteps = isAwk ? 180 : 90;
    for (let step = 0; step < maxSteps && !s.isDead; step++) {
      const rem = targets();
      if (rem.length === 0) {
        wins++;
        totalTurns += s.turn;
        totalHp += s.player.hp;
        finished = true;
        break;
      }
      const rageSlot = isAwk ? s.player.inventory.findIndex((it) => it?.itemId === 'rage_potion') : -1;
      if (step === 0 && rageSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: rageSlot });
        continue;
      }
      const hpSlot = s.player.inventory.findIndex((it) => it?.itemId === 'hp_potion');
      if (s.player.hp < d.maxHp * (isAwk ? 0.55 : 0.4) && hpSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: hpSlot });
        continue;
      }
      const closest = rem.sort(
        (a, b) => Math.abs(a.x - s.player.x) + Math.abs(a.y - s.player.y) - (Math.abs(b.x - s.player.x) + Math.abs(b.y - s.player.y))
      )[0]!;
      const dist = Math.abs(closest.x - s.player.x) + Math.abs(closest.y - s.player.y);
      if (isAwk && closest.telegraph && s.player.mp >= 5 && (s.player.skills.deflection?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'deflection' });
      } else if (closest.telegraph && s.player.stamina >= 10 && (isAwk || step % 2 === 0)) {
        dispatch(s, { type: 'BLOCK' });
      } else if (dist === 1) {
        dispatch(s, { type: 'MOVE_OR_ATTACK', dx: closest.x - s.player.x, dy: closest.y - s.player.y });
      } else {
        const path = findPath(s, s.player.x, s.player.y, closest.x, closest.y, { maxSteps: 40, allowSafeZone: true });
        if (path.length > 0) {
          const nxt = path[0]!;
          dispatch(s, { type: 'MOVE_OR_ATTACK', dx: nxt.x - s.player.x, dy: nxt.y - s.player.y });
        } else {
          dispatch(s, { type: 'WAIT' });
        }
      }
    }
    if (s.isDead) deaths++;
    else if (!finished) timeouts++;
  }
  return { wins, deaths, timeouts, trials, avgDef, avgHp: wins ? Math.round(totalHp / wins) : 0, avgTurns: wins ? Math.round(totalTurns / wins) : 0 };
}

console.log('\n=== FLOOR 2 ENCOUNTER BALANCE SIMULATIONS ===');
for (const diff of ['normal', 'true'] as DifficultyId[]) {
  console.log(`\n--- Floor 2 (${diff.toUpperCase()}) ---`);
  for (const enc of ['goblin_squad', 'shaman_duo', 'lakiratas_servant', 'lakiratas_awakened'] as const) {
    const trials = enc === 'lakiratas_awakened' ? 100 : 25;
    const r = runFloor2EncounterSim(diff, enc, trials);
    console.log(
      `${enc.padEnd(18)} | Wins: ${String(r.wins).padStart(2)}/${r.trials} (${Math.round((r.wins / r.trials) * 100)}%) | Deaths: ${r.deaths} | TO: ${r.timeouts} | AvgTurns: ${r.avgTurns} | AvgHP: ${r.avgHp} | DEF: ${r.avgDef}`
    );
  }
}

function runFloor3EncounterSim(
  difficulty: DifficultyId,
  encounter: 'hobgoblin_squad' | 'goblin_lord' | 'goblin_lord_relic',
  trials = 25
) {
  let wins = 0;
  let deaths = 0;
  let timeouts = 0;
  let totalTurns = 0;
  let totalHp = 0;
  let avgDef = 0;
  const isRelic = encounter === 'goblin_lord_relic';
  const isLord = encounter === 'goblin_lord' || isRelic;
  for (let t = 0; t < trials; t++) {
    const s = createNewGame(difficulty, 9000 + t * 47, 1);
    enterFloor(s, 3, []);
    s.player.level = difficulty === 'true' ? 8 : 7;
    s.player.baseStrength = difficulty === 'true' ? 19 : 16;
    s.player.baseAgility = difficulty === 'true' ? 18 : 16;
    s.player.baseIntelligence = difficulty === 'true' ? 15 : 14;
    s.player.equipment.mainHand = {
      uid: 'f3w',
      itemId: isRelic ? 'lakiratas_relic_sword' : 'lakiratas_sword',
      count: 1,
    };
    s.player.equipment.offHand = { uid: 'f3s', itemId: 'mine_shield', count: 1 };
    s.player.equipment.armor = { uid: 'f3a', itemId: 'rat_hide_brigandine', count: 1 };
    s.player.equipment.gloves = { uid: 'f3g', itemId: 'claw_gauntlets', count: 1 };
    s.player.equipment.ring1 = { uid: 'f3r1', itemId: 'alpha_fang', count: 1 };
    s.player.equipment.ring2 = { uid: 'f3r2', itemId: 'shaman_amulet', count: 1 };
    addItemToInventory(s, 'hp_potion', isLord ? 3 : 2);
    addItemToInventory(s, 'calming_tonic', 1);
    unlockSkill(s, 'block', []);
    unlockSkill(s, 'shieldmanship', []);
    unlockSkill(s, 'deflection', []);
    unlockSkill(s, 'magic_resistance', []);
    unlockSkill(s, 'mental_resistance', []);
    unlockSkill(s, 'pain_reduction', []);
    if (difficulty === 'true') {
      unlockSkill(s, 'endurance', []);
    }
    const d = computeDerivedStats(s.player);
    avgDef = d.defense;
    s.player.hp = d.maxHp;
    s.player.mp = d.maxMp;
    s.player.stamina = d.maxStamina;

    if (isLord) {
      const lord = s.monsters.find((m) => m.defId === 'goblin_lord')!;
      s.player.x = lord.x - 2;
      s.player.y = lord.y;
      s.currentSector = 'f3_throne_hall';
    } else {
      const cr = s.monsters.find((m) => m.id === 'f3_barb_crusher_1')!;
      s.player.x = cr.x - 1;
      s.player.y = cr.y;
      s.currentSector = 'f3_barbican';
    }

    const squadIds =
      encounter === 'hobgoblin_squad'
        ? new Set(
            s.monsters
              .filter(
                (m) =>
                  m.alive &&
                  m.sector === 'f3_barbican' &&
                  Math.abs(m.x - s.player.x) + Math.abs(m.y - s.player.y) <= 8
              )
              .map((m) => m.id)
          )
        : null;

    const targets = isLord
      ? () => s.monsters.filter((m) => m.alive && (m.defId === 'goblin_lord' || m.id.startsWith('boss_add_f3_')))
      : () => s.monsters.filter((m) => m.alive && squadIds!.has(m.id));

    let finished = false;
    const maxSteps = isLord ? 140 : 100;
    for (let step = 0; step < maxSteps && !s.isDead; step++) {
      const rem = targets();
      if (rem.length === 0) {
        wins++;
        totalTurns += s.turn;
        totalHp += s.player.hp;
        finished = true;
        break;
      }
      const hpSlot = s.player.inventory.findIndex((it) => it?.itemId === 'hp_potion');
      if (s.player.hp < d.maxHp * 0.45 && hpSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: hpSlot });
        continue;
      }
      const closest = rem.sort(
        (a, b) => Math.abs(a.x - s.player.x) + Math.abs(a.y - s.player.y) - (Math.abs(b.x - s.player.x) + Math.abs(b.y - s.player.y))
      )[0]!;
      const dist = Math.abs(closest.x - s.player.x) + Math.abs(closest.y - s.player.y);
      if (closest.telegraph && s.player.stamina >= 10 && (closest.telegraph.kind === 'lord_execution' || closest.telegraph.kind === 'crusher_slam' || step % 2 === 0)) {
        dispatch(s, { type: 'BLOCK' });
      } else if (dist === 1) {
        dispatch(s, { type: 'MOVE_OR_ATTACK', dx: closest.x - s.player.x, dy: closest.y - s.player.y });
      } else {
        const path = findPath(s, s.player.x, s.player.y, closest.x, closest.y, { maxSteps: 40, allowSafeZone: true });
        if (path.length > 0) {
          const nxt = path[0]!;
          dispatch(s, { type: 'MOVE_OR_ATTACK', dx: nxt.x - s.player.x, dy: nxt.y - s.player.y });
        } else {
          dispatch(s, { type: 'WAIT' });
        }
      }
    }
    if (s.isDead) deaths++;
    else if (!finished) timeouts++;
  }
  return { wins, deaths, timeouts, trials, avgDef, avgHp: wins ? Math.round(totalHp / wins) : 0, avgTurns: wins ? Math.round(totalTurns / wins) : 0 };
}

console.log('\n=== FLOOR 3 ENCOUNTER BALANCE SIMULATIONS ===');
for (const diff of ['normal', 'true'] as DifficultyId[]) {
  console.log(`\n--- Floor 3 (${diff.toUpperCase()}) ---`);
  for (const enc of ['hobgoblin_squad', 'goblin_lord', 'goblin_lord_relic'] as const) {
    const r = runFloor3EncounterSim(diff, enc, 25);
    console.log(
      `${enc.padEnd(18)} | Wins: ${String(r.wins).padStart(2)}/${r.trials} (${Math.round((r.wins / r.trials) * 100)}%) | Deaths: ${r.deaths} | TO: ${r.timeouts} | AvgTurns: ${r.avgTurns} | AvgHP: ${r.avgHp} | DEF: ${r.avgDef}`
    );
  }
}

function runFloor4EncounterSim(
  difficulty: DifficultyId,
  profile: 'orc_squad' | 'boss_normal_kit' | 'boss_true_apex' | 'boss_greatsword',
  trials = 25
) {
  let wins = 0;
  let deaths = 0;
  let timeouts = 0;
  let totalTurns = 0;
  let totalHp = 0;
  let avgDef = 0;
  let avgAtk = 0;

  const isBoss = profile !== 'orc_squad';
  for (let t = 0; t < trials; t++) {
    const s = createNewGame(difficulty, 14000 + t * 53, 1);
    enterFloor(s, 4, []);
    const isApex = profile === 'boss_true_apex' && difficulty === 'true';
    s.player.level = difficulty === 'true' ? (isApex ? 10 : 9) : 9;
    s.player.expToNext = Math.round(80 * Math.pow(1.4, s.player.level - 1));
    s.player.baseStrength = difficulty === 'true' ? (isApex ? 25 : 22) : 20;
    s.player.baseAgility = difficulty === 'true' ? (isApex ? 22 : 20) : 18;
    s.player.baseIntelligence = difficulty === 'true' ? (isApex ? 19 : 17) : 16;
    if (profile === 'boss_greatsword') {
      s.player.equipment.mainHand = { uid: 'f4w', itemId: 'heavy_greatsword', count: 1 };
      s.player.equipment.offHand = null;
    } else if (isApex) {
      s.player.equipment.mainHand = { uid: 'f4w', itemId: 'lakiratas_relic_sword', count: 1 };
      s.player.equipment.offHand = { uid: 'f4s', itemId: 'mine_shield', count: 1 };
    } else {
      s.player.equipment.mainHand = { uid: 'f4w', itemId: 'goblin_lord_glaive', count: 1 };
      s.player.equipment.offHand = { uid: 'f4s', itemId: 'mine_shield', count: 1 };
    }
    s.player.equipment.armor = { uid: 'f4a', itemId: 'citadel_plate_vest', count: 1 };
    s.player.equipment.gloves = { uid: 'f4g', itemId: 'claw_gauntlets', count: 1 };
    s.player.equipment.belt = { uid: 'f4b', itemId: 'fighting_spirit_belt', count: 1 };
    s.player.equipment.ring1 = { uid: 'f4r1', itemId: difficulty === 'true' ? 'faded_ring' : 'alpha_fang', count: 1 };
    s.player.equipment.ring2 = { uid: 'f4r2', itemId: difficulty === 'true' ? 'tarnished_ring' : 'warden_talisman', count: 1 };
    if (difficulty === 'true') {
      s.player.equipment.wristGuard = { uid: 'f4wr', itemId: 'worn_wrist_guard', count: 1 };
      unlockSkill(s, 'iyrak_weapons_technique', []);
      unlockSkill(s, 'endurance', []);
      unlockSkill(s, 'sustained_combat', []);
      s.player.titles.push('lakiratas_champion');
    }
    s.player.titles.push('king_slayer');
    unlockSkill(s, 'block', []);
    unlockSkill(s, 'shieldmanship', []);
    unlockSkill(s, 'deflection', []);
    unlockSkill(s, 'counter', []);
    unlockSkill(s, 'mighty_strike', []);
    unlockSkill(s, 'pain_reduction', []);
    unlockSkill(s, 'unyielding_will', []);
    unlockSkill(s, 'breathless', []);
    s.player.equippedActiveSkills = ['mighty_strike', 'deflection', 'counter'];
    addItemToInventory(s, 'hp_potion', isBoss ? 4 : 2);
    addItemToInventory(s, 'ashen_salve', 2);

    const d = computeDerivedStats(s.player);
    avgDef = d.defense;
    avgAtk = d.attackPower;
    s.player.hp = d.maxHp;
    s.player.mp = d.maxMp;
    s.player.stamina = d.maxStamina;

    if (isBoss) {
      const boss = s.monsters.find((m) => m.defId === 'orc_warrior_boss')!;
      s.player.x = boss.x - 2;
      s.player.y = boss.y;
      s.currentSector = 'f4_boss_arena';
    } else {
      const sw = s.monsters.find((m) => m.sector === 'f4_guard_hall' && m.defId === 'orc_swordsman')!;
      s.player.x = sw.x - 1;
      s.player.y = sw.y;
      s.currentSector = 'f4_guard_hall';
    }

    const targets = isBoss
      ? () => s.monsters.filter((m) => m.alive && m.defId === 'orc_warrior_boss')
      : () =>
          s.monsters.filter(
            (m) => m.alive && m.sector === 'f4_guard_hall' && Math.abs(m.x - s.player.x) + Math.abs(m.y - s.player.y) <= 7
          );

    let finished = false;
    for (let step = 0; step < (isBoss ? 140 : 100) && !s.isDead; step++) {
      const rem = targets();
      if (rem.length === 0) {
        wins++;
        totalTurns += s.turn;
        totalHp += s.player.hp;
        finished = true;
        break;
      }
      const curD = computeDerivedStats(s.player);
      const hpSlot = s.player.inventory.findIndex((it) => it?.itemId === 'hp_potion');
      if (s.player.hp < curD.maxHp * 0.48 && hpSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: hpSlot });
        continue;
      }
      const closest = rem.sort(
        (a, b) =>
          Math.abs(a.x - s.player.x) + Math.abs(a.y - s.player.y) -
          (Math.abs(b.x - s.player.x) + Math.abs(b.y - s.player.y))
      )[0]!;
      const dist = Math.abs(closest.x - s.player.x) + Math.abs(closest.y - s.player.y);
      const hasGuard = closest.statuses.some((st) => st.id === 'orc_guard');
      const wepReach = (s.player.equipment.mainHand && s.player.equipment.mainHand.itemId === 'goblin_lord_glaive') ? 2 : 1;
      const msStam = isSkillUnlocked(s.player, 'sustained_combat') ? 10 : 16;
      const ctrStam = isSkillUnlocked(s.player, 'sustained_combat') ? 7 : 10;
      const onAsh = s.tiles[s.player.y]?.[s.player.x]?.kind === 'choking_ash';
      if (onAsh && !s.player.statuses.some((st) => st.id === 'breathless') && s.player.mp >= 1 && (s.player.skills.breathless?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'breathless' });
      } else if (profile === 'boss_greatsword' && dist <= 2 && s.player.mp >= 3 && s.player.stamina >= (isSkillUnlocked(s.player, 'sustained_combat') ? 9 : 14) && (s.player.skills.heavy_sweep?.cooldown ?? 0) === 0 && !closest.telegraph) {
        dispatch(s, { type: 'USE_WEAPON_SKILL', targetX: closest.x, targetY: closest.y });
      } else if (closest.telegraph && s.player.mp >= 5 && s.player.stamina >= 8 && (s.player.skills.deflection?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'deflection' });
      } else if (dist === 1 && closest.telegraph && s.player.mp >= 5 && s.player.stamina >= ctrStam && (s.player.skills.counter?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'counter' });
      } else if ((hasGuard || closest.telegraph) && dist <= wepReach && s.player.mp >= 2 && s.player.stamina >= msStam && (s.player.skills.mighty_strike?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'mighty_strike' });
      } else if (closest.telegraph && s.player.stamina >= 10) {
        dispatch(s, { type: 'BLOCK' });
      } else if (dist === 1) {
        dispatch(s, { type: 'MOVE_OR_ATTACK', dx: closest.x - s.player.x, dy: closest.y - s.player.y });
      } else {
        const path = findPath(s, s.player.x, s.player.y, closest.x, closest.y, { maxSteps: 40, allowSafeZone: true });
        if (path.length > 0) {
          dispatch(s, { type: 'MOVE_OR_ATTACK', dx: path[0]!.x - s.player.x, dy: path[0]!.y - s.player.y });
        } else {
          dispatch(s, { type: 'WAIT' });
        }
      }
    }
    if (s.isDead) deaths++;
    else if (!finished) timeouts++;
  }
  return { wins, deaths, timeouts, trials, avgDef, avgAtk, avgHp: wins ? Math.round(totalHp / wins) : 0, avgTurns: wins ? Math.round(totalTurns / wins) : 0 };
}

console.log('\n=== FLOOR 4 ENCOUNTER BALANCE SIMULATIONS ===');
for (const diff of ['normal', 'true'] as DifficultyId[]) {
  console.log(`\n--- Floor 4 (${diff.toUpperCase()}) ---`);
  for (const enc of ['orc_squad', 'boss_normal_kit', 'boss_true_apex', 'boss_greatsword'] as const) {
    if (diff === 'normal' && enc === 'boss_true_apex') continue;
    const r = runFloor4EncounterSim(diff, enc, 25);
    console.log(
      `${enc.padEnd(18)} | Wins: ${String(r.wins).padStart(2)}/${r.trials} (${Math.round((r.wins / r.trials) * 100)}%) | Deaths: ${r.deaths} | TO: ${r.timeouts} | AvgTurns: ${r.avgTurns} | AvgHP: ${r.avgHp} | ATK:${r.avgAtk} DEF:${r.avgDef}`
    );
  }
}

function runFloor5EncounterSim(
  difficulty: DifficultyId,
  profile: 'f5_squad' | 'echo_duel' | 'boss_latran_normal' | 'boss_latran_true_std' | 'boss_latran_true_apex',
  trials = 25
): { wins: number; deaths: number; timeouts: number; trials: number; avgDef: number; avgAtk: number; avgHp: number; avgTurns: number } {
  let wins = 0;
  let deaths = 0;
  let timeouts = 0;
  let totalTurns = 0;
  let totalHp = 0;
  let avgDef = 0;
  let avgAtk = 0;

  const isBoss = profile.startsWith('boss_latran');
  const isEcho = profile === 'echo_duel';

  for (let t = 0; t < trials; t++) {
    const s = createNewGame(difficulty, 25000 + t * 59, 1);
    enterFloor(s, 5, []);
    const isApex = profile === 'boss_latran_true_apex' && difficulty === 'true';
    s.player.level = difficulty === 'true' ? (isApex ? 12 : 11) : 10;
    s.player.expToNext = Math.round(80 * Math.pow(1.4, s.player.level - 1));
    s.player.baseStrength = difficulty === 'true' ? (isApex ? 28 : 25) : 22;
    s.player.baseAgility = difficulty === 'true' ? (isApex ? 24 : 21) : 19;
    s.player.baseIntelligence = difficulty === 'true' ? (isApex ? 21 : 19) : 17;

    if (isApex) {
      s.player.equipment.mainHand = { uid: 'f5w', itemId: 'lakiratas_relic_sword', count: 1 };
      s.player.equipment.offHand = { uid: 'f5s', itemId: 'phalanx_war_shield', count: 1 };
      s.player.equipment.gloves = { uid: 'f5g', itemId: 'orc_iron_gauntlets', count: 1 };
      s.player.equipment.ring1 = { uid: 'f5r1', itemId: 'faded_ring', count: 1 };
      s.player.equipment.ring2 = { uid: 'f5r2', itemId: 'blood_oath_band', count: 1 };
      s.player.titles.push('lakiratas_champion', 'balthazar_chosen');
      unlockSkill(s, 'iyrak_weapons_technique', []);
      unlockSkill(s, 'endurance', []);
      unlockSkill(s, 'sustained_combat', []);
      unlockSkill(s, 'warlord_instinct', []);
    } else if (difficulty === 'true') {
      s.player.equipment.mainHand = { uid: 'f5w', itemId: 'orc_war_spear', count: 1 };
      s.player.equipment.offHand = { uid: 'f5s', itemId: 'mine_shield', count: 1 };
      s.player.equipment.gloves = { uid: 'f5g', itemId: 'claw_gauntlets', count: 1 };
      s.player.equipment.ring1 = { uid: 'f5r1', itemId: 'faded_ring', count: 1 };
      s.player.equipment.ring2 = { uid: 'f5r2', itemId: 'tarnished_ring', count: 1 };
      unlockSkill(s, 'iyrak_weapons_technique', []);
      unlockSkill(s, 'endurance', []);
      unlockSkill(s, 'sustained_combat', []);
    } else {
      s.player.equipment.mainHand = { uid: 'f5w', itemId: 'orc_war_spear', count: 1 };
      s.player.equipment.offHand = { uid: 'f5s', itemId: 'mine_shield', count: 1 };
      s.player.equipment.gloves = { uid: 'f5g', itemId: 'claw_gauntlets', count: 1 };
      s.player.equipment.ring1 = { uid: 'f5r1', itemId: 'alpha_fang', count: 1 };
      s.player.equipment.ring2 = { uid: 'f5r2', itemId: 'warden_talisman', count: 1 };
    }
    s.player.equipment.armor = { uid: 'f5a', itemId: 'orc_battle_mail', count: 1 };
    s.player.equipment.belt = { uid: 'f5b', itemId: 'fighting_spirit_belt', count: 1 };
    s.player.equipment.wristGuard = { uid: 'f5wr', itemId: 'ashen_wrist_guard', count: 1 };
    s.player.titles.push('king_slayer', 'ash_conqueror');

    unlockSkill(s, 'block', []);
    unlockSkill(s, 'shieldmanship', []);
    unlockSkill(s, 'deflection', []);
    unlockSkill(s, 'counter', []);
    unlockSkill(s, 'mighty_strike', []);
    unlockSkill(s, 'pain_reduction', []);
    unlockSkill(s, 'unyielding_will', []);
    unlockSkill(s, 'breathless', []);
    unlockSkill(s, 'magic_resistance', []);
    unlockSkill(s, 'disease_resistance', []);
    unlockSkill(s, 'tactical_step', []);
    s.player.equippedActiveSkills = ['mighty_strike', 'deflection', 'counter'];
    addItemToInventory(s, 'hp_potion', isBoss ? 5 : 3);
    addItemToInventory(s, 'plague_ward_tonic', 2);

    const d = computeDerivedStats(s.player);
    avgDef = d.defense;
    avgAtk = d.attackPower;
    s.player.hp = d.maxHp;
    s.player.mp = d.maxMp;
    s.player.stamina = d.maxStamina;

    if (isBoss) {
      const boss = s.monsters.find((m) => m.defId === 'orc_chief_latran')!;
      s.player.x = boss.x - 2;
      s.player.y = boss.y;
      s.currentSector = 'f5_blood_plateau';
    } else if (isEcho) {
      const echo = s.monsters.find((m) => m.defId === 'orc_echo_bearer')!;
      s.player.x = echo.x - 2;
      s.player.y = echo.y;
      s.currentSector = 'f5_secret_chapel';
    } else {
      const shield = s.monsters.find((m) => m.sector === 'f5_outer_palisade' && m.defId === 'orc_shieldbearer')!;
      s.player.x = shield.x - 1;
      s.player.y = shield.y;
      s.currentSector = 'f5_outer_palisade';
    }

    const targets = isBoss
      ? () => s.monsters.filter((m) => m.alive && m.defId === 'orc_chief_latran')
      : isEcho
        ? () => s.monsters.filter((m) => m.alive && m.defId === 'orc_echo_bearer')
        : () =>
            s.monsters.filter(
              (m) => m.alive && m.sector === 'f5_outer_palisade' && Math.abs(m.x - s.player.x) + Math.abs(m.y - s.player.y) <= 10
            );

    let finished = false;
    for (let step = 0; step < (isBoss ? 180 : 120) && !s.isDead; step++) {
      const rem = targets();
      if (rem.length === 0) {
        wins++;
        totalTurns += s.turn;
        totalHp += s.player.hp;
        finished = true;
        break;
      }
      const curD = computeDerivedStats(s.player);
      const hpSlot = s.player.inventory.findIndex((it) => it?.itemId === 'hp_potion');
      if (s.player.hp < curD.maxHp * 0.48 && hpSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: hpSlot });
        continue;
      }
      const cureSlot = s.player.inventory.findIndex((it) => it?.itemId === 'plague_ward_tonic');
      if (s.player.statuses.some((st) => st.id === 'blood_curse') && cureSlot >= 0) {
        dispatch(s, { type: 'USE_ITEM', slotIndex: cureSlot });
        continue;
      }
      const closest = rem.sort(
        (a, b) =>
          Math.abs(a.x - s.player.x) + Math.abs(a.y - s.player.y) -
          (Math.abs(b.x - s.player.x) + Math.abs(b.y - s.player.y))
      )[0]!;
      const dist = Math.abs(closest.x - s.player.x) + Math.abs(closest.y - s.player.y);
      const hasGuard = closest.statuses.some((st) => st.id === 'orc_guard' || st.id === 'shield_brace');
      const wepReach = s.player.equipment.mainHand?.itemId === 'orc_war_spear' ? 2 : 1;
      const msStam = isSkillUnlocked(s.player, 'sustained_combat') ? 10 : 16;
      const ctrStam = isSkillUnlocked(s.player, 'sustained_combat') ? 7 : 10;

      if (closest.telegraph && s.player.mp >= 5 && s.player.stamina >= 8 && (s.player.skills.deflection?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'deflection' });
      } else if (dist === 1 && closest.telegraph && s.player.mp >= 5 && s.player.stamina >= ctrStam && (s.player.skills.counter?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'counter' });
      } else if ((hasGuard || closest.telegraph) && dist <= wepReach && s.player.mp >= 2 && s.player.stamina >= msStam && (s.player.skills.mighty_strike?.cooldown ?? 0) === 0) {
        dispatch(s, { type: 'USE_SKILL', skillId: 'mighty_strike' });
      } else if (closest.telegraph && s.player.stamina >= 10) {
        dispatch(s, { type: 'BLOCK' });
      } else if (dist === 1) {
        dispatch(s, { type: 'MOVE_OR_ATTACK', dx: closest.x - s.player.x, dy: closest.y - s.player.y });
      } else {
        const path = findPath(s, s.player.x, s.player.y, closest.x, closest.y, { maxSteps: 40, allowSafeZone: true });
        if (path.length > 0) {
          dispatch(s, { type: 'MOVE_OR_ATTACK', dx: path[0]!.x - s.player.x, dy: path[0]!.y - s.player.y });
        } else {
          dispatch(s, { type: 'WAIT' });
        }
      }
    }
    if (s.isDead) deaths++;
    else if (!finished) timeouts++;
  }
  return { wins, deaths, timeouts, trials, avgDef, avgAtk, avgHp: wins ? Math.round(totalHp / wins) : 0, avgTurns: wins ? Math.round(totalTurns / wins) : 0 };
}

console.log('\n=== FLOOR 5 ENCOUNTER BALANCE SIMULATIONS ===');
for (const diff of ['normal', 'true'] as DifficultyId[]) {
  console.log(`\n--- Floor 5 (${diff.toUpperCase()}) ---`);
  const profiles =
    diff === 'normal'
      ? (['f5_squad', 'echo_duel', 'boss_latran_normal'] as const)
      : (['f5_squad', 'echo_duel', 'boss_latran_true_std', 'boss_latran_true_apex'] as const);
  for (const enc of profiles) {
    const r = runFloor5EncounterSim(diff, enc, 25);
    console.log(
      `${enc.padEnd(22)} | Wins: ${String(r.wins).padStart(2)}/${r.trials} (${Math.round((r.wins / r.trials) * 100)}%) | Deaths: ${r.deaths} | TO: ${r.timeouts} | AvgTurns: ${r.avgTurns} | AvgHP: ${r.avgHp} | ATK:${r.avgAtk} DEF:${r.avgDef}`
    );
  }
}
