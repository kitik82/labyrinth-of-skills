import type { ActiveStatus, StatusEffectId } from '../types/index.ts';

export function hasStatus(statuses: ActiveStatus[], id: StatusEffectId): boolean {
  return statuses.some((s) => s.id === id && s.turns > 0);
}

export function getStatus(statuses: ActiveStatus[], id: StatusEffectId): ActiveStatus | undefined {
  return statuses.find((s) => s.id === id && s.turns > 0);
}

export function addOrRefreshStatus(
  statuses: ActiveStatus[],
  id: StatusEffectId,
  turns: number,
  intensity = 1
): void {
  const existing = statuses.find((s) => s.id === id);
  if (existing) {
    existing.turns = Math.max(existing.turns, turns);
    existing.intensity = Math.max(existing.intensity, intensity);
  } else {
    statuses.push({ id, turns, intensity });
  }
}

export function removeStatus(statuses: ActiveStatus[], id: StatusEffectId): void {
  const idx = statuses.findIndex((s) => s.id === id);
  if (idx >= 0) statuses.splice(idx, 1);
}

export function tickStatuses(statuses: ActiveStatus[]): ActiveStatus[] {
  const expired: ActiveStatus[] = [];
  for (let i = statuses.length - 1; i >= 0; i--) {
    const s = statuses[i]!;
    s.turns -= 1;
    if (s.turns <= 0) {
      expired.push(s);
      statuses.splice(i, 1);
    }
  }
  return expired;
}

export const STATUS_LABELS: Record<StatusEffectId, { name: string; color: string; good?: boolean }> = {
  bleeding: { name: 'Кровотечение', color: '#eb3b49' },
  poison: { name: 'Яд', color: '#5d9e3e' },
  burn: { name: 'Ожог', color: '#f5cc53' },
  paralysis: { name: 'Паралич', color: '#f5cc53' },
  rat_fever: { name: 'Лихорадка', color: '#994429' },
  spoiled_sickness: { name: 'Отравление', color: '#5d9e3e' },
  berserk: { name: 'БЕРСЕРК', color: '#eb3b49' },
  off_balance: { name: 'Потеря баланса', color: '#7cf0e4' },
  breathless: { name: 'Без дыхания', color: '#32b5b8', good: true },
  breathless_attack: { name: 'Атака без дыхания', color: '#7cf0e4', good: true },
  unyielding_will: { name: 'Несгибаемая воля', color: '#f5cc53', good: true },
  deflection_ready: { name: 'Отклонение', color: '#7cf0e4', good: true },
  active_block: { name: 'Активный блок', color: '#a8b0bd', good: true },
  observe_stance: { name: 'Наблюдение', color: '#32b5b8', good: true },
  endurance_invuln: { name: 'Стойкость!', color: '#fff2b2', good: true },
  fear: { name: 'Страх', color: '#5e4b8a' },
  confusion: { name: 'Замешательство', color: '#5e4b8a' },
  snared: { name: 'Капкан', color: '#e07b47' },
  dying: { name: 'Предсмертие', color: '#eb3b49' },
  disarmed: { name: 'Обезоружен', color: '#eb3b49' },
  magic_ward: { name: 'Маг. барьер', color: '#8f7de0', good: true },
  miasma_choke: { name: 'Удушье миазмов', color: '#7fa846' },
  frost_slow: { name: 'Обледенение', color: '#7cf0e4' },
  armor_sunder: { name: 'Расколотая броня', color: '#e07b47' },
  shield_brace: { name: 'Стена щитов', color: '#a8b0bd', good: true },
  rage: { name: 'Ярость', color: '#ff6b52', good: true },
  orc_guard: { name: 'Железная стойка', color: '#c4cdd9', good: true },
  ash_choke: { name: 'Пепельная гарь', color: '#9e9589' },
  phalanx_aura: { name: 'Фаланга', color: '#a8c2d8', good: true },
  blood_curse: { name: 'Кровавая порча', color: '#d4425c' },
};
