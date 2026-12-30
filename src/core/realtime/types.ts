import type { DifficultyId, GameEvent, GameState, ItemDef, SectorId } from '../types/index.ts';

export const RT_TILE_SIZE = 32;
export const RT_FIXED_DT_MAX = 0.05;

export interface Vec2 {
  x: number;
  y: number;
}

/** Real-time continuous input state polled every frame (no DOM dependencies). */
export interface RealtimeInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimWorldX: number; // world tile coordinates (float)
  aimWorldY: number;
  attackHeld: boolean; // LMB held
  attackPressed: boolean; // LMB edge
  heavyPressed: boolean; // RMB edge
  dashPressed: boolean; // Space edge
  blockHeld: boolean; // Shift held
  blockPressed: boolean; // Shift edge
  interactPressed: boolean; // E edge
  interactHeld: boolean; // E held (for trap disarm hold/progress)
  observePressed: boolean; // F edge
  weaponSkillPressed: boolean; // R edge
  swapPressed: boolean; // Q / Tab edge
  skillPressed: [boolean, boolean, boolean]; // 1 / 2 / 3 edge
}

export function createEmptyInput(): RealtimeInput {
  return {
    moveX: 0,
    moveY: 0,
    aimWorldX: 0,
    aimWorldY: 0,
    attackHeld: false,
    attackPressed: false,
    heavyPressed: false,
    dashPressed: false,
    blockHeld: false,
    blockPressed: false,
    interactPressed: false,
    interactHeld: false,
    observePressed: false,
    weaponSkillPressed: false,
    swapPressed: false,
    skillPressed: [false, false, false],
  };
}

export type WeaponAnimStyle = 'sword' | 'dagger' | 'spear' | 'bow' | 'staff' | 'shield' | 'unarmed';

export interface RtPlayer {
  /** Continuous world tile coordinates (tile center is integer + 0.5). */
  x: number;
  y: number;
  vx: number;
  vy: number;
  knockVx: number;
  knockVy: number;
  radius: number;
  aimAngle: number; // radians, 0 = right (+x)
  facingRight: boolean;
  walkPhase: number; // 0..1 repeating stride cycle
  walking: boolean;

  // Combat state
  comboStep: 0 | 1 | 2;
  comboResetTimer: number;
  attackCooldown: number;
  attackCooldownMax: number;
  swingTimer: number;
  swingDuration: number;
  swingAngle: number;
  swingStyle: WeaponAnimStyle;
  swingFlip: boolean;

  heavyCooldown: number;
  heavyCooldownMax: number;
  weaponSkillCooldown: number;
  weaponSkillCooldownMax: number;
  observeCooldown: number;
  observeCooldownMax: number;
  observeActiveTimer: number;

  // Dash (Space) with charges + i-frames
  dashCharges: number;
  dashMaxCharges: number;
  dashRegenTimer: number;
  dashRegenDuration: number;
  dashTimer: number;
  dashDuration: number;
  dashDirX: number;
  dashDirY: number;
  dashCooldown: number; // brief lock between consecutive dashes
  iFrames: number;

  // Defense / Parry (Shift)
  blockHeld: boolean;
  parryWindow: number; // >0 = perfect parry timing window
  parryCooldown: number;
  staggerTimer: number;
  hitFlash: number;
  hurtIFrames: number; // brief anti-multi-hit protection
  snareTimer: number;
  slowTimer: number;
  buffBreathlessTimer: number;
  buffDeflectTimer: number;
  buffUnyieldingTimer: number;
  buffCounterTimer: number;
  buffPowerTimer: number;

  // Trap disarm progress when holding/pressing E near trap
  disarmTargetKey: string | null;
  disarmProgress: number; // 0..1
  disarmDuration: number;

  // Active skill cooldowns (seconds)
  skillCooldowns: Record<string, number>;
  skillCooldownMax: Record<string, number>;

  // Combat timers
  outOfCombatTimer: number;
  lastStepSfxTimer: number;
  stepSide: number;
  springHealTimer: number;
  hungerTimer: number;
  bleedTimer: number;
  burnTimer: number;
  poisonTimer: number;
  fovRefreshTimer: number;
  staminaRegenDelay: number;

  // Input buffers (0.15s grace window so rapid inputs never feel dropped)
  bufferAttack?: number;
  bufferHeavy?: number;
  bufferDash?: number;
  bufferBlock?: number;
}

export type RtEnemyState = 'idle' | 'patrol' | 'chase' | 'windup' | 'attack' | 'charge' | 'recover' | 'stagger';

export interface RtEnemy {
  id: string;
  defId: string;
  name: string;
  spriteKey: string;
  sector: SectorId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  knockVx: number;
  knockVy: number;
  homeX: number;
  homeY: number;
  patrolPoints: Vec2[];
  patrolIndex: number;
  radius: number;
  facingAngle: number;
  facingRight: boolean;
  walkPhase: number;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  moveSpeed: number;
  alive: boolean;
  isBoss: boolean;
  isDummy: boolean;
  isRat: boolean;
  alerted: boolean;
  state: RtEnemyState;
  stateTimer: number;
  attackCooldown: number;
  hitFlash: number;
  staggerTimer: number;
  stunTimer: number;
  armorBrokenTimer: number;
  poisonTimer: number;
  poisonTickTimer: number;
  burnTimer: number;
  burnTickTimer: number;
  bleedTimer: number;
  bleedTickTimer: number;
  offBalanceTimer: number;
  speedBuffTimer: number;
  patternRead: number; // 0..100 for discernment/observe
  phase: 1 | 2 | 3;
  caveInTriggered: boolean;
  berserkTriggered: boolean;
  chargeDirX: number;
  chargeDirY: number;
  chargeSpeed: number;
  chargeDamage: number;
  activeTelegraphId: string | null;
  lastDamagedByFire: boolean;
  bombHitsTaken: number;
  staffFireDamage: number;
  warcryCooldown: number;
  spitCooldown: number;
  chargeCooldown: number;
  slamCooldown: number;
  lungeHitsLeft: number;
  isBossAdd: boolean;
  attackKind: 'bite' | 'sweep' | 'spit' | 'warcry' | 'charge' | 'tail_slam' | 'double_lunge' | 'none';
  hasHitCurrentSwing: boolean;
}

export type TelegraphShape = 'cone' | 'circle' | 'line' | 'ring' | 'ainshar_beam';

export interface RtTelegraph {
  id: string;
  sourceId: string; // enemy id, 'trap', 'boss_cavein', 'ainshar'
  owner: 'enemy' | 'player' | 'hazard' | 'ainshar';
  shape: TelegraphShape;
  x: number;
  y: number;
  angle: number; // direction radians (cone / line)
  radius: number; // cone length / circle radius / ring outer radius
  innerRadius?: number; // for ring
  width?: number; // for line
  arcRad?: number; // for cone full angle
  elapsed: number;
  duration: number;
  damage: number;
  label?: string;
  color: 'crimson' | 'amber' | 'poison' | 'gold';
  resolved: boolean;
  /** Optional custom effect tag when resolved. */
  effectTag?: 'bite' | 'sweep' | 'spit' | 'tail_slam' | 'cave_in' | 'ainshar_trial' | 'spikes' | 'flame' | 'poison_vent';
}

export type RtProjectileKind =
  | 'arrow_regular'
  | 'arrow_poison'
  | 'arrow_paralysis'
  | 'arrow_heavy'
  | 'fireball'
  | 'flame_wave'
  | 'poison_spit'
  | 'arcane_bolt';

export interface RtProjectile {
  id: string;
  kind: RtProjectileKind;
  owner: 'player' | 'enemy' | 'trap';
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  damage: number;
  life: number;
  maxLife: number;
  pierce: number;
  hitIds: string[];
  color: string;
  knockback: number;
  guardBreaker?: boolean;
  isStaffFire?: boolean;
  isBomb?: boolean;
}

export interface RtSlashArc {
  id: string;
  x: number;
  y: number;
  angle: number;
  arcRad: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
  coreColor: string;
  style: 'slash' | 'thrust' | 'slam' | 'bite' | 'parry';
  flip: boolean;
  comboStep: number;
}

export interface RtGhost {
  x: number;
  y: number;
  facingRight: boolean;
  walkPhase: number;
  life: number;
  maxLife: number;
  tint: 'cyan' | 'gold' | 'crimson';
}

export interface RtFloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface RtParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  gravity?: number;
}

export interface RtHazardPool {
  id: string;
  kind: 'poison' | 'fire' | 'oil';
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  tickTimer: number;
  source: 'trap' | 'enemy' | 'player' | 'barrel';
}

export interface RtTrapRuntime {
  key: string; // `${tx},${ty}`
  tx: number;
  ty: number;
  kind: 'spike_trap' | 'poison_vent' | 'flame_jet' | 'snare_trap' | 'pressure_plate';
  phase: 'idle' | 'warning' | 'active' | 'cooldown';
  timer: number;
  cycleOffset: number;
  firedForStep: boolean;
}

export interface RtInteractPrompt {
  kind: 'npc' | 'chest' | 'door' | 'lever' | 'trap' | 'note' | 'secret_wall' | 'spring' | 'stairs' | 'loot' | 'mural' | 'board' | 'stele';
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  entityId?: string;
  progress?: number; // 0..1 for disarm
}

export interface RtEvent extends GameEvent {
  worldX?: number;
  worldY?: number;
  callout?: string;
  flashColor?: string;
  flashAlpha?: number;
  shakeIntensity?: number;
  shakeDuration?: number;
  hitstop?: number;
}

export interface RtHudSkillSlot {
  slotIndex: 0 | 1 | 2;
  skillId: string | null;
  name: string;
  cooldown: number;
  cooldownMax: number;
  mpCost: number;
  stCost: number;
  ready: boolean;
}

export interface RealtimeState {
  core: GameState;
  player: RtPlayer;
  enemies: RtEnemy[];
  telegraphs: RtTelegraph[];
  projectiles: RtProjectile[];
  slashArcs: RtSlashArc[];
  ghosts: RtGhost[];
  floatingTexts: RtFloatingText[];
  particles: RtParticle[];
  pools: RtHazardPool[];
  traps: Record<string, RtTrapRuntime>;
  nearestInteract: RtInteractPrompt | null;

  // Juice / timing
  elapsed: number;
  hitstopTimer: number;
  shakeTime: number;
  shakeIntensity: number;
  screenFlashColor: string;
  screenFlashAlpha: number;
  nextRtId: number;
  paused: boolean;
  ainsharTrialTimer: number;
  ainsharTrialActive: boolean;
  trapArrowCooldowns: Record<number, number>;

  // Cached combat stats for HUD/perf
  playerMaxHpCached: number;
  playerMaxMpCached: number;
  playerMaxStCached: number;
  activeBossId: string | null;
  recentCallouts: Array<{ id: number; text: string; color: string; ttl: number }>;
  totalDamageDealt: number;
  totalParries: number;
  totalDodges: number;
  totalKills: number;
}

export function getWeaponAnimStyle(def: ItemDef | null | undefined): WeaponAnimStyle {
  if (!def) return 'unarmed';
  if (def.weaponKind === 'bow' || def.category === 'bow') return 'bow';
  if (def.weaponKind === 'staff' || def.category === 'staff') return 'staff';
  if (def.weaponKind === 'dagger') return 'dagger';
  if (def.weaponKind === 'spear') return 'spear';
  if (def.weaponKind === 'shield' || def.category === 'shield') return 'shield';
  if (def.weaponKind === 'sword' || def.category === 'weapon') return 'sword';
  return 'unarmed';
}

export function createRtId(rt: RealtimeState, prefix: string): string {
  return `${prefix}_${rt.nextRtId++}`;
}

export function difficultyFromCore(core: GameState): DifficultyId {
  return core.difficulty;
}
