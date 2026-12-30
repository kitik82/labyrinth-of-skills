import { DIFFICULTIES } from '../../content/difficulty.ts';
import { SKILLS, TITLES } from '../../content/skills.ts';
import type { GameEvent, GameState, SkillProgress } from '../types/index.ts';
import { getTitleMasteryMult } from '../combat/stats.ts';

export function createInitialSkills(): Record<string, SkillProgress> {
  const rec: Record<string, SkillProgress> = {};
  for (const id of Object.keys(SKILLS)) {
    rec[id] = { status: 'locked', progress: 0, mastery: 0, cooldown: 0 };
  }
  return rec;
}

export function appendLog(
  state: GameState,
  kind: GameState['log'][number]['kind'],
  text: string
): void {
  state.log.push({
    id: state.nextLogId++,
    turn: state.turn,
    kind,
    text,
  });
  if (state.log.length > 140) state.log.splice(0, state.log.length - 140);
}

export function pushToast(
  state: GameState,
  text: string,
  accent: 'cyan' | 'gold' | 'crimson' = 'cyan'
): void {
  state.pendingToasts.push({
    id: state.nextToastId++,
    text,
    accent,
  });
  if (state.pendingToasts.length > 5) state.pendingToasts.shift();
}

export function showOnceHint(state: GameState, key: string, text: string): boolean {
  if (!state.player.seenHints) {
    state.player.seenHints = {};
  }
  if (state.player.seenHints[key]) return false;
  state.player.seenHints[key] = true;
  appendLog(state, 'info', text);
  pushToast(state, text, 'cyan');
  return true;
}

export function grantTitle(state: GameState, titleId: string, events: GameEvent[]): boolean {
  if (state.player.titles.includes(titleId)) return false;
  const def = TITLES[titleId];
  if (!def) return false;
  state.player.titles.push(titleId);
  const msg = `[ Получен титул: «${def.name}» ]`;
  appendLog(state, 'system', msg);
  pushToast(state, msg, 'gold');
  events.push({ type: 'TITLE_GAINED', text: def.name, sfx: 'system' });
  return true;
}

export function autoSlotActiveSkill(state: GameState, skillId: string): void {
  const def = SKILLS[skillId];
  if (!def || def.skillMode === 'passive' || skillId === 'random_spirit_attack' || skillId === 'crimson_cleave' || skillId === 'heavy_sweep') return;
  if (!state.player.equippedActiveSkills) {
    state.player.equippedActiveSkills = [null, null, null];
  }
  const slots = state.player.equippedActiveSkills;
  if (slots.includes(skillId)) return;
  const emptyIdx = slots.findIndex((s) => !s);
  if (emptyIdx >= 0 && emptyIdx < 3) {
    slots[emptyIdx] = skillId;
  }
}

const FATIGUE_EXEMPT_SKILLS = new Set<string>([
  'fireball',
  'random_spirit_attack',
  'magic_resistance',
  'mental_resistance',
  'composure',
  'deflection',
  'endurance',
  'pain_reduction',
  'threshold_of_death',
]);

export function unlockSkill(
  state: GameState,
  skillId: string,
  events: GameEvent[],
  startMastery = 1
): boolean {
  const def = SKILLS[skillId];
  if (!def) return false;
  const diff = DIFFICULTIES[state.difficulty];
  if (def.soloOnly && !diff.allowSupremeSoloRewards) return false;

  // Mental Fatigue > 85 blocks learning non-survival skills!
  if (state.player.mentalFatigue > 85 && !FATIGUE_EXEMPT_SKILLS.has(skillId)) {
    appendLog(
      state,
      'danger',
      'Разум истощён ментальной усталостью — новое умение не может закрепиться! Отдохните в безопасной зоне.'
    );
    return false;
  }

  let prog = state.player.skills[skillId];
  if (!prog) {
    prog = { status: 'locked', progress: 0, mastery: 0, cooldown: 0 };
    state.player.skills[skillId] = prog;
  }

  if (prog.status === 'unlocked' || prog.status === 'absorbed') return false;

  // If basic skill and Iyrak is already unlocked, absorb immediately
  if (def.absorbedBy && state.player.skills[def.absorbedBy]?.status === 'unlocked') {
    prog.status = 'absorbed';
    appendLog(state, 'system', `[ Навык «${def.name}» поглощён техникой «Айрак» ]`);
    return true;
  }

  prog.status = 'unlocked';
  prog.progress = def.unlockGoal;
  prog.mastery = Math.max(prog.mastery, startMastery);

  const msg = `[ Приобретён навык: «${def.name}» ]`;
  appendLog(state, 'skill', msg);
  pushToast(state, msg, def.category === 'supreme' ? 'gold' : 'cyan');
  events.push({ type: 'SKILL_UNLOCK', text: def.name, sfx: 'skill' });

  // Auto-slot newly unlocked active/hybrid skills into first empty quick slot (max 3)
  autoSlotActiveSkill(state, skillId);

  // When unlocking Iyrak Weapons Technique, absorb basic weapon skills!
  if (skillId === 'iyrak_weapons_technique') {
    for (const basicId of ['swordsmanship', 'shieldmanship', 'archery']) {
      const b = state.player.skills[basicId];
      if (b && b.status === 'unlocked') {
        b.status = 'absorbed';
        appendLog(state, 'system', `[ Базовый навык «${SKILLS[basicId]?.name}» интегрирован в Технику оружия Айрак ]`);
      }
    }
  }

  // Title check: 10+ unlocked skills => Skill Player
  const unlockedCount = Object.values(state.player.skills).filter(
    (s) => s.status === 'unlocked' || s.status === 'absorbed'
  ).length;
  if (unlockedCount >= 10) {
    grantTitle(state, 'skill_player', events);
  }

  return true;
}

export function getSourceCap(sourceKey: string): number {
  if (sourceKey === 'dummy') return 10;
  if (sourceKey.startsWith('enemy:')) return 8;
  if (sourceKey.startsWith('boss:')) return 15;
  if (sourceKey.startsWith('trap:')) return 12;
  if (
    sourceKey.startsWith('trial:') ||
    sourceKey === 'dive' ||
    sourceKey === 'spar' ||
    sourceKey.startsWith('sector:')
  ) {
    return 12;
  }
  return 10;
}

export function advanceSkillProgress(
  state: GameState,
  skillId: string,
  amount: number,
  events: GameEvent[],
  sourceKey = 'general'
): void {
  const def = SKILLS[skillId];
  if (!def) return;
  const diff = DIFFICULTIES[state.difficulty];
  if (def.soloOnly && !diff.allowSupremeSoloRewards) return;

  let prog = state.player.skills[skillId];
  if (!prog) {
    prog = { status: 'locked', progress: 0, mastery: 0, cooldown: 0 };
    state.player.skills[skillId] = prog;
  }

  if (prog.status === 'absorbed') {
    if (def.absorbedBy) addMastery(state, def.absorbedBy, 1, events, sourceKey);
    return;
  }

  if (prog.status === 'unlocked') {
    addMastery(state, skillId, amount, events, sourceKey);
    return;
  }

  const effectiveGoal = Math.max(1, Math.ceil(def.unlockGoal * diff.skillTriggerEase));
  const effectiveBud = Math.max(1, Math.ceil(def.budThreshold * diff.skillTriggerEase));
  prog.progress += amount;

  if (prog.progress >= effectiveGoal) {
    unlockSkill(state, skillId, events, 1);
  } else if (prog.status === 'locked' && prog.progress >= effectiveBud) {
    prog.status = 'budding';
    appendLog(state, 'skill', `✦ ${def.buddingLabel}: ${def.buddingHint}`);
    pushToast(state, `[ Зачаток навыка: ??? ]`, 'cyan');
    events.push({ type: 'SKILL_BUD', text: def.buddingLabel });
  }
}

export function addMastery(
  state: GameState,
  skillId: string,
  rawGain: number,
  events: GameEvent[],
  sourceKey = 'general'
): void {
  const prog = state.player.skills[skillId];
  const def = SKILLS[skillId];
  if (!prog || !def || prog.status !== 'unlocked') return;
  if (prog.mastery >= 100) return;

  if (!prog.masterySources) {
    prog.masterySources = {};
  }
  const used = prog.masterySources[sourceKey] ?? 0;
  const cap = getSourceCap(sourceKey);

  if (used >= cap) {
    if (sourceKey === 'dummy' && !prog.masterySources['__dummy_warned']) {
      prog.masterySources['__dummy_warned'] = 1;
      appendLog(state, 'info', 'Манекен больше не даёт нового опыта — нужен живой противник.');
    } else if (
      (sourceKey.startsWith('enemy:') || sourceKey.startsWith('trap:')) &&
      !prog.masterySources[`__warned:${sourceKey}`]
    ) {
      prog.masterySources[`__warned:${sourceKey}`] = 1;
      appendLog(
        state,
        'info',
        `Этот источник больше не даёт опыта для «${def.name}» — нужны другие враги или ловушки.`
      );
    }
    return;
  }

  const titleMult = sourceKey === 'dummy' ? 1 : Math.min(2, getTitleMasteryMult(state.player));
  const step =
    sourceKey.startsWith('boss:') || sourceKey.startsWith('trap:')
      ? Math.min(2, Math.max(1, Math.round(rawGain * titleMult)))
      : sourceKey === 'dummy'
        ? 1
        : Math.min(2, Math.max(1, Math.round(titleMult)));

  const allowed = Math.min(cap - used, 100 - prog.mastery, step);
  if (allowed <= 0) return;

  const before = prog.mastery;
  prog.masterySources[sourceKey] = used + allowed;
  prog.mastery += allowed;

  if (Math.floor(before / 10) < Math.floor(prog.mastery / 10)) {
    appendLog(state, 'skill', `[ Мастерство «${def.name}» выросло до ${prog.mastery}% ]`);
    events.push({ type: 'SKILL_MASTERY', text: `${def.name} ${prog.mastery}%` });
  }
}

export function tickSkillCooldowns(state: GameState): void {
  for (const prog of Object.values(state.player.skills)) {
    if (prog.cooldown > 0) prog.cooldown -= 1;
  }
  if (state.player.enduranceCooldown > 0) state.player.enduranceCooldown -= 1;
}

export function syncStaffSkill(state: GameState): void {
  const slots = [
    state.player.equipment.mainHand,
    state.player.equipment.beltQuick,
    state.player.equipment.offHand,
  ];
  const hasItem = (id: string) => slots.some((s) => s?.itemId === id);

  // Sync fireball (staff_of_flame): lock/remove from active slot if unequipped
  const hasStaff = hasItem('staff_of_flame');
  if (hasStaff && state.player.skills.fireball?.status !== 'unlocked') {
    state.player.skills.fireball = { status: 'unlocked', progress: 1, mastery: 1, cooldown: 0 };
    autoSlotActiveSkill(state, 'fireball');
  } else if (!hasStaff && state.player.skills.fireball?.status === 'unlocked') {
    state.player.skills.fireball.status = 'locked';
    for (let i = 0; i < 3; i++) {
      if (state.player.equippedActiveSkills[i] === 'fireball') {
        state.player.equippedActiveSkills[i] = null;
      }
    }
  }

  // Sync relic weapon skills (available strictly via [R] when equipped)
  for (const [itemId, skillId] of [
    ['wand_of_random_spirits', 'random_spirit_attack'],
    ['lakiratas_relic_sword', 'crimson_cleave'],
    ['heavy_greatsword', 'heavy_sweep'],
  ] as const) {
    const equipped = hasItem(itemId);
    const prog = state.player.skills[skillId];
    if (equipped && (!prog || prog.status !== 'unlocked')) {
      state.player.skills[skillId] = {
        status: 'unlocked',
        progress: prog?.progress ?? 1,
        mastery: Math.max(1, prog?.mastery ?? 1),
        cooldown: prog?.cooldown ?? 0,
      };
    } else if (!equipped && prog?.status === 'unlocked') {
      prog.status = 'locked';
    }
    // Never keep weapon-bound relic skills inside [1]-[3] active slots
    for (let i = 0; i < 3; i++) {
      if (state.player.equippedActiveSkills[i] === skillId) {
        state.player.equippedActiveSkills[i] = null;
      }
    }
  }
}
