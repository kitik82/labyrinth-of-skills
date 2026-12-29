import { z } from 'zod';

export const ItemDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  category: z.string(),
  attackBonus: z.number(),
  defenseBonus: z.number(),
  hpBonus: z.number(),
  mpBonus: z.number(),
  accuracyBonus: z.number(),
  price: z.number().nonnegative(),
  sellPrice: z.number().nonnegative(),
  stackable: z.boolean(),
  maxStack: z.number().int().min(1).max(20),
  spriteKey: z.string().min(1),
  tags: z.array(z.string()),
});

export const SkillDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(['basic', 'supreme', 'passive', 'active', 'magic']),
  description: z.string(),
  buddingHint: z.string(),
  buddingLabel: z.string(),
  dormantForDeeperFloors: z.boolean(),
  manaCost: z.number().nonnegative(),
  staminaCost: z.number().nonnegative(),
  cooldownTurns: z.number().int().nonnegative(),
  unlockGoal: z.number().positive(),
  budThreshold: z.number().positive(),
});

export const MonsterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  spriteKey: z.string().min(1),
  maxHp: z.number().positive(),
  attack: z.number().nonnegative(),
  defense: z.number().nonnegative(),
  speedTu: z.number().positive(),
  visionRange: z.number().nonnegative(),
  goldMin: z.number().nonnegative(),
  goldMax: z.number().nonnegative(),
  expReward: z.number().nonnegative(),
  hpOnKill: z.number().nonnegative(),
  size: z.enum(['small', 'normal', 'large']),
});

export const DifficultyProfileSchema = z.object({
  id: z.enum(['normal', 'true']),
  name: z.string().min(1),
  subtitle: z.string(),
  description: z.string(),
  ratHpMult: z.number().positive(),
  ratDmgMult: z.number().positive(),
  bossHpMult: z.number().positive(),
  bossDmgMult: z.number().positive(),
  ambushRatCount: z.number().int().min(1).max(4),
  mentalFatigueMult: z.number().positive(),
  hungerRateMult: z.number().positive(),
  livingNpcs: z.boolean(),
  ainsharPresent: z.boolean(),
  dwarfRequiresTrial: z.boolean(),
  drowningIsLethal: z.boolean(),
  bossBerserkImmuneToParalysis: z.boolean(),
  allowSupremeSoloRewards: z.boolean(),
  skillTriggerEase: z.number().positive(),
});

export const ChroniclesSchema = z.object({
  totalAttempts: z.number().int().nonnegative(),
  totalDeaths: z.number().int().nonnegative(),
  totalClears: z.number().int().nonnegative(),
  maxFloorReached: z.number().int().nonnegative(),
  bestFloor1Turns: z.number().int().positive().nullable(),
  bestFloor1Difficulty: z.enum(['normal', 'true']).nullable(),
  bestFloorTurns: z
    .record(
      z.string(),
      z.object({
        turns: z.number().int().positive(),
        difficulty: z.enum(['normal', 'true']),
      })
    )
    .optional(),
  discoveredSkillIds: z.array(z.string()),
  discoveredTitleIds: z.array(z.string()),
  deathLog: z.array(
    z.object({
      attempt: z.number().int().positive(),
      difficulty: z.enum(['normal', 'true']),
      floor: z.number().int().positive(),
      sector: z.string(),
      turn: z.number().int().nonnegative(),
      cause: z.string(),
      skillsFound: z.number().int().nonnegative(),
      timestamp: z.string(),
    })
  ),
  lastDeathPos: z
    .object({
      floor: z.number().int().positive(),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      cause: z.string(),
      attempt: z.number().int().positive(),
    })
    .nullable()
    .optional(),
});
