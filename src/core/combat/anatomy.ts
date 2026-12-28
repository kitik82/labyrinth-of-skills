import type {
  AnatomyState,
  BodyZone,
  InjurySeverity,
  PlayerState,
} from '../types/index.ts';

export const BODY_ZONES: readonly BodyZone[] = [
  'head',
  'torso',
  'leftArm',
  'rightArm',
  'leftLeg',
  'rightLeg',
] as const;

export const BODY_ZONE_LABELS: Record<BodyZone, string> = {
  head: 'Голова',
  torso: 'Торс',
  leftArm: 'Левая рука',
  rightArm: 'Правая рука',
  leftLeg: 'Левая нога',
  rightLeg: 'Правая нога',
};

export function createHealthyAnatomy(): AnatomyState {
  return {
    head: { integrity: 100, bleeding: 0, splinted: false },
    torso: { integrity: 100, bleeding: 0, splinted: false },
    leftArm: { integrity: 100, bleeding: 0, splinted: false },
    rightArm: { integrity: 100, bleeding: 0, splinted: false },
    leftLeg: { integrity: 100, bleeding: 0, splinted: false },
    rightLeg: { integrity: 100, bleeding: 0, splinted: false },
  };
}

export function getZoneSeverity(integrity: number): InjurySeverity {
  if (integrity < 20) return 'severe';
  if (integrity < 45) return 'moderate';
  if (integrity < 70) return 'mild';
  return 'none';
}

export function hasAnyCrippledZone(anatomy: AnatomyState): boolean {
  return BODY_ZONES.some((z) => getZoneSeverity(anatomy[z].integrity) === 'severe');
}

export function hasAnyInjury(anatomy: AnatomyState): boolean {
  return BODY_ZONES.some((z) => getZoneSeverity(anatomy[z].integrity) !== 'none');
}

export function isLegInjured(anatomy: AnatomyState): boolean {
  return (
    getZoneSeverity(anatomy.leftLeg.integrity) === 'severe' ||
    getZoneSeverity(anatomy.rightLeg.integrity) === 'severe'
  );
}

export function isArmInjured(anatomy: AnatomyState): boolean {
  return (
    getZoneSeverity(anatomy.leftArm.integrity) === 'severe' ||
    getZoneSeverity(anatomy.rightArm.integrity) === 'severe'
  );
}

export function isHeadInjured(anatomy: AnatomyState): boolean {
  return getZoneSeverity(anatomy.head.integrity) !== 'none';
}

export function totalBleedingTurns(anatomy: AnatomyState): number {
  return BODY_ZONES.reduce((sum, z) => sum + anatomy[z].bleeding, 0);
}

export function damageBodyZone(
  player: PlayerState,
  zone: BodyZone,
  integrityLoss: number,
  causeBleedTurns = 0,
  painAdd = 0
): InjurySeverity {
  const z = player.anatomy[zone];
  z.integrity = Math.max(0, Math.min(100, z.integrity - integrityLoss));
  if (causeBleedTurns > 0) {
    z.bleeding = Math.max(z.bleeding, causeBleedTurns);
  }
  const painRedMastery = player.skills.pain_reduction?.status === 'unlocked' ? player.skills.pain_reduction.mastery : 0;
  const painScale = 1 - Math.min(0.65, 0.25 + painRedMastery * 0.004) * (player.skills.pain_reduction?.status === 'unlocked' ? 1 : 0);
  player.pain = Math.max(0, Math.min(100, player.pain + Math.round(painAdd * painScale)));
  return getZoneSeverity(z.integrity);
}

export function fullyRestoreBody(player: PlayerState): void {
  player.anatomy = createHealthyAnatomy();
  player.pain = 0;
  // Remove physical ailments (NOT mentalFatigue!)
  player.statuses = player.statuses.filter(
    (s) =>
      s.id !== 'bleeding' &&
      s.id !== 'poison' &&
      s.id !== 'burn' &&
      s.id !== 'paralysis' &&
      s.id !== 'rat_fever' &&
      s.id !== 'spoiled_sickness'
  );
}
