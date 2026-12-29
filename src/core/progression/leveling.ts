import { DIFFICULTIES } from '../../content/difficulty.ts';
import type { GameEvent, GameState } from '../types/index.ts';
import { computeDerivedStats, isSkillUnlocked } from '../combat/stats.ts';
import { rngNext } from '../engine/rng.ts';
import { addOrRefreshStatus, hasStatus } from '../combat/statuses.ts';
import { appendLog, advanceSkillProgress, pushToast } from './skillEngine.ts';

export function grantExp(state: GameState, amount: number, events: GameEvent[]): void {
  const p = state.player;
  p.exp += amount;
  while (p.exp >= p.expToNext) {
    p.exp -= p.expToNext;
    p.level += 1;
    p.expToNext = Math.round(p.expToNext * 1.45 + 30);

    // Adaptive stat growth based on actual actions performed during this level
    const t = p.telemetry;
    const total = Math.max(1, t.strActions + t.agiActions + t.intActions);
    const strShare = t.strActions / total;
    const agiShare = t.agiActions / total;
    const intShare = t.intActions / total;

    const gained: string[] = [];
    const statBudget = state.difficulty === 'true' ? 3 : 2;
    for (let i = 0; i < statBudget; i++) {
      if (i === 0) {
        if (agiShare >= strShare && agiShare >= intShare) {
          p.baseAgility += 1;
          gained.push('ЛОВ +1');
        } else if (strShare >= intShare) {
          p.baseStrength += 1;
          gained.push('СИЛ +1');
        } else {
          p.baseIntelligence += 1;
          gained.push('ИНТ +1');
        }
      } else if (i === 1) {
        if (agiShare > 0.45 && state.difficulty === 'true') {
          p.baseAgility += 1;
          gained.push('ЛОВ +1');
        } else if (strShare >= 0.3) {
          p.baseStrength += 1;
          gained.push('СИЛ +1');
        } else if (intShare >= 0.25) {
          p.baseIntelligence += 1;
          gained.push('ИНТ +1');
        } else {
          p.baseAgility += 1;
          gained.push('ЛОВ +1');
        }
      } else {
        if (p.baseStrength <= p.baseAgility && p.baseStrength <= p.baseIntelligence) {
          p.baseStrength += 1;
          gained.push('СИЛ +1');
        } else if (p.baseAgility <= p.baseIntelligence) {
          p.baseAgility += 1;
          gained.push('ЛОВ +1');
        } else {
          p.baseIntelligence += 1;
          gained.push('ИНТ +1');
        }
      }
    }

    // Reset level weights slightly so next level adapts to new playstyle
    t.strActions = Math.floor(t.strActions * 0.25);
    t.agiActions = Math.floor(t.agiActions * 0.25);
    t.intActions = Math.floor(t.intActions * 0.25);

    const derived = computeDerivedStats(p);
    p.hp = derived.maxHp;
    p.mp = derived.maxMp;
    p.stamina = derived.maxStamina;

    const msg = `[ Уровень повышен: ${p.level}! (${gained.join(', ')}) ]`;
    appendLog(state, 'system', msg);
    pushToast(state, msg, 'gold');
    events.push({ type: 'LEVEL_UP', amount: p.level, text: msg, sfx: 'levelup' });
  }
}

export function performMentalCheck(
  state: GameState,
  difficultyDc: number,
  reason: string,
  events: GameEvent[]
): boolean {
  const p = state.player;
  const diff = DIFFICULTIES[state.difficulty];
  const bonus =
    (isSkillUnlocked(p, 'composure') ? 25 + (p.skills.composure?.mastery ?? 0) * 0.25 : 0) +
    (isSkillUnlocked(p, 'mental_resistance') ? 35 + (p.skills.mental_resistance?.mastery ?? 0) * 0.3 : 0) +
    (p.baseIntelligence - 10) * 4 +
    (p.mentalFatigue >= 60 ? -15 : 0);
  const roll = Math.round(rngNext(state.rngState) * 100) + bonus;
  const passed = roll >= difficultyDc;
  p.telemetry.mentalChecksEndured = (p.telemetry.mentalChecksEndured ?? 0) + 1;

  if (passed) {
    p.telemetry.mentalChecksPassed += 1;
    appendLog(state, 'system', `[ Проверка разума (${reason}): Успех! ]`);
    advanceSkillProgress(state, 'composure', 1, events);
    events.push({ type: 'MENTAL_CHECK', text: 'success' });
  } else {
    p.mentalFatigue = Math.min(100, p.mentalFatigue + Math.round(10 * diff.mentalFatigueMult));
    addOrRefreshStatus(p.statuses, hasStatus(p.statuses, 'fear') ? 'confusion' : 'fear', 4, 1);
    appendLog(state, 'danger', `[ Проверка разума (${reason}): Провал! На вас накатывает паника. ]`);
    events.push({ type: 'MENTAL_CHECK', text: 'fail', sfx: 'danger' });
  }
  return passed;
}
