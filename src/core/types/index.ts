export type DifficultyId = 'normal' | 'true';

export type SectorId =
  | 'village'
  | 'outer_corridors'
  | 'shop'
  | 'storerooms'
  | 'secret_corridor'
  | 'long_corridor'
  | 'life_spring'
  | 'deep_warrens'
  | 'boss_antechamber'
  | 'boss_arena'
  | 'floor2_stairs'
  | 'f2_entry_camp'
  | 'goblin_mines'
  | 'goblin_warrens'
  | 'miasma_drift'
  | 'lakiratas_altar'
  | 'buried_crypt'
  | 'f2_secret_vault'
  | 'f2_boss_sanctum'
  | 'floor3_stairs'
  | 'f3_entry_camp'
  | 'f3_barbican'
  | 'f3_trap_gauntlet'
  | 'f3_barracks'
  | 'f3_mid_camp'
  | 'f3_slag_forge'
  | 'f3_secret_armory'
  | 'f3_throne_hall'
  | 'floor4_stairs'
  | 'f4_entry_camp'
  | 'f4_ash_gallery'
  | 'f4_guard_hall'
  | 'f4_ember_hearth'
  | 'f4_balthazar_arena'
  | 'f4_secret_sanctum'
  | 'f4_mid_camp'
  | 'f4_warlord_gate'
  | 'f4_boss_arena'
  | 'floor5_stairs'
  | 'f5_entry_camp'
  | 'f5_outer_palisade'
  | 'f5_drum_courtyard'
  | 'f5_blood_sanctum'
  | 'f5_mid_camp'
  | 'f5_war_bastion'
  | 'f5_secret_chapel'
  | 'f5_plateau_gate'
  | 'f5_blood_plateau'
  | 'floor6_stairs';

export type BodyZone = 'head' | 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export type InjurySeverity = 'none' | 'mild' | 'moderate' | 'severe';

export interface ZoneState {
  integrity: number; // 0..100
  bleeding: number; // turns remaining (0 = none)
  splinted: boolean;
}

export type AnatomyState = Record<BodyZone, ZoneState>;

export type EquipmentSlot =
  | 'mainHand'
  | 'offHand'
  | 'beltQuick'
  | 'belt'
  | 'armor'
  | 'wristGuard'
  | 'gloves'
  | 'ring1'
  | 'ring2';

export type ItemCategory =
  | 'weapon'
  | 'shield'
  | 'bow'
  | 'staff'
  | 'armor'
  | 'wrist'
  | 'gloves'
  | 'belt'
  | 'ring'
  | 'arrow'
  | 'consumable'
  | 'medical'
  | 'throwable'
  | 'food'
  | 'loot';

export type WeaponKind = 'sword' | 'shield' | 'bow' | 'staff' | 'dagger' | 'spear' | 'unarmed';

export interface ItemDef {
  id: string;
  name: string;
  description: string;
  category: ItemCategory;
  weaponKind?: WeaponKind;
  slot?: EquipmentSlot;
  attackBonus: number;
  defenseBonus: number;
  hpBonus: number;
  mpBonus: number;
  accuracyBonus: number;
  price: number;
  sellPrice: number;
  stackable: boolean;
  maxStack: number; // max 20
  spriteKey: string;
  range?: number;
  armorPierce?: number;
  magicResistPct?: number;
  arrowType?: 'regular' | 'poison' | 'paralysis';
  healHp?: number;
  healHpPct?: number;
  healZone?: number;
  stopsBleed?: boolean;
  curesSevere?: boolean;
  curesDisease?: boolean;
  mentalRelief?: number;
  painRelief?: number;
  hungerRestore?: number;
  spoilsAfterTurns?: number;
  isRawMeat?: boolean;
  grantsSkill?: string;
  grantsWeaponSkill?: string;
  curesBurn?: boolean;
  twoHandedBonusAtk?: number;
  guardBreaker?: boolean;
  tags: string[];
}

export interface ItemInstance {
  uid: string;
  itemId: string;
  count: number;
  quality?: number; // 1..100 for loot/meat
  ageTurns?: number; // for spoiling meat
  spoiled?: boolean;
}

export interface AttackBreakdownPart {
  source: string;
  bonus: number;
}

export interface DerivedStats {
  level: number;
  maxHp: number;
  maxMp: number;
  maxStamina: number;
  strength: number;
  intelligence: number;
  agility: number;
  attackPower: number;
  defense: number;
  accuracy: number;
  evasion: number;
  fovRadius: number;
  moveCostTu: number;
  iyrakActive: boolean;
  attackBreakdown: AttackBreakdownPart[];
}

export type SkillCategory = 'basic' | 'supreme' | 'passive' | 'active' | 'magic';
export type SkillMode = 'passive' | 'active' | 'hybrid';

export interface SkillDef {
  id: string;
  name: string;
  category: SkillCategory;
  skillMode: SkillMode;
  activeDescription?: string;
  description: string;
  buddingHint: string; // shown when state === 'budding' as "Зачаток: ???"
  buddingLabel: string;
  dormantForDeeperFloors: boolean;
  deeperFloorNote?: string;
  manaCost: number;
  staminaCost: number;
  cooldownTurns: number;
  soloOnly?: boolean;
  unlockGoal: number; // used for telemetry budding/unlock progress
  budThreshold: number;
  absorbedBy?: string; // e.g., iyrak_weapons_technique
}

export type SkillStatus = 'locked' | 'budding' | 'unlocked' | 'absorbed';

export interface SkillProgress {
  status: SkillStatus;
  progress: number; // toward unlock
  mastery: number; // 0..100 once unlocked
  cooldown: number;
  masterySources?: Record<string, number>; // per-source contribution cap (%)
}

export interface TitleDef {
  id: string;
  name: string;
  description: string;
  npcDispositionBonus: number;
  intBonus: number;
  atkBonus?: number;
  defBonus?: number;
  hpBonus?: number;
  accBonus?: number;
  bossDamageBonus?: number;
  masteryGainMult: number;
}

export type TileKind =
  | 'void'
  | 'stone_floor'
  | 'moss_floor'
  | 'wall'
  | 'secret_wall'
  | 'mural_wall'
  | 'arrow_slit_wall'
  | 'door_wood'
  | 'door_iron'
  | 'door_shortcut'
  | 'door_boss'
  | 'stairs_down'
  | 'grass'
  | 'cobble'
  | 'dirt_path'
  | 'house_wall'
  | 'tree'
  | 'bush'
  | 'fence'
  | 'lantern'
  | 'well'
  | 'cave_mouth'
  | 'sand'
  | 'water_shallow'
  | 'water_deep'
  | 'warren_floor'
  | 'pressure_plate'
  | 'spike_trap'
  | 'poison_vent'
  | 'flame_jet'
  | 'snare_trap'
  | 'lever_off'
  | 'lever_on'
  | 'chest_closed'
  | 'chest_open'
  | 'crate'
  | 'pillar'
  | 'rubble'
  | 'stele'
  | 'board_post'
  | 'mine_floor'
  | 'ash_floor'
  | 'crypt_floor'
  | 'obsidian_floor'
  | 'miasma_tile'
  | 'goblin_barricade'
  | 'brazier_unlit'
  | 'brazier_lit'
  | 'altar_lakiratas'
  | 'arcane_rune_floor'
  | 'anvil'
  | 'cage_bars'
  | 'oil_barrel'
  | 'basalt_floor'
  | 'iron_grate_floor'
  | 'carpet_crimson'
  | 'war_banner'
  | 'dread_totem'
  | 'choking_ash'
  | 'ember_bed'
  | 'altar_balthazar'
  | 'war_drum'
  | 'blood_brazier'
  | 'smoke_cloud'
  | 'plague_pool';

export type FogState = 0 | 1 | 2; // 0 unexplored, 1 explored, 2 visible

export interface MapLight {
  x: number;
  y: number;
  radius: number;
  color:
    | 'torch'
    | 'spring'
    | 'boss'
    | 'village'
    | 'mural'
    | 'crimson_altar'
    | 'arcane'
    | 'miasma'
    | 'brazier'
    | 'forge'
    | 'banner'
    | 'ember'
    | 'balthazar'
    | 'blood_gold';
}

export type TileDecorKind =
  | 'bones'
  | 'rubble_small'
  | 'moss_patch'
  | 'flowers'
  | 'barrel'
  | 'ore_vein'
  | 'mine_rail'
  | 'tombstone'
  | 'candles'
  | 'cracks';

export interface FloorTile {
  kind: TileKind;
  variant: number;
  sector: SectorId;
  walkable: boolean;
  transparent: boolean;
  fog: FogState;
  blood: number; // 0..3
  oil: boolean;
  fireTurns: number;
  fireSource?: 'bomb' | 'oil' | 'staff' | 'trap';
  inspected: boolean;
  discovered: boolean;
  trapZone?: number; // 1..4 in secret arrow corridor
  trapTriggered?: boolean;
  trapDisarmed?: boolean;
  decor?: TileDecorKind;
  lootSeed?: number;
  containerLooted?: boolean;
  label?: string;
  noteTitle?: string;
  noteText?: string;
  hp?: number;
  leverTarget?: { x: number; y: number };
}

export interface TrapCorridorState {
  disabled: boolean;
  arrowCountFired: number;
  zoneCooldowns: Record<number, number>;
}

export interface ProjectileEntity {
  id: string;
  kind:
    | 'arrow_regular'
    | 'arrow_poison'
    | 'arrow_paralysis'
    | 'fireball'
    | 'arcane_bolt'
    | 'spirit_shard'
    | 'javelin'
    | 'throwing_axe'
    | 'blood_bolt';
  x: number;
  y: number;
  dx: number;
  dy: number;
  owner: 'trap' | 'player' | 'enemy';
  damage: number;
  stepsPerTurn: number;
  rangeLeft: number;
  alive: boolean;
  targetZone?: BodyZone;
  spiritEffect?: 'frost' | 'drain' | 'gust' | 'sunder' | 'disrupt';
}

export interface DroppedLoot {
  id: string;
  x: number;
  y: number;
  items: ItemInstance[];
  gold: number;
}

export type StatusEffectId =
  | 'bleeding'
  | 'poison'
  | 'burn'
  | 'paralysis'
  | 'rat_fever'
  | 'spoiled_sickness'
  | 'berserk'
  | 'off_balance'
  | 'breathless'
  | 'breathless_attack'
  | 'unyielding_will'
  | 'deflection_ready'
  | 'active_block'
  | 'observe_stance'
  | 'endurance_invuln'
  | 'fear'
  | 'confusion'
  | 'snared'
  | 'dying'
  | 'disarmed'
  | 'magic_ward'
  | 'miasma_choke'
  | 'frost_slow'
  | 'armor_sunder'
  | 'shield_brace'
  | 'rage'
  | 'orc_guard'
  | 'ash_choke'
  | 'phalanx_aura'
  | 'blood_curse';

export interface ActiveStatus {
  id: StatusEffectId;
  turns: number;
  intensity: number;
}

export interface MonsterTelegraph {
  kind:
    | 'ankle_lunge'
    | 'back_bite'
    | 'claw_swipe'
    | 'boss_charge'
    | 'boss_cleave'
    | 'ainshar_trial'
    | 'ainshar_strike'
    | 'horn_call'
    | 'arcane_cast'
    | 'rune_blast'
    | 'spear_lunge'
    | 'disarm_sweep'
    | 'crimson_cleave'
    | 'shield_brace'
    | 'bow_aim'
    | 'crusher_slam'
    | 'assassin_ambush'
    | 'lord_execution'
    | 'lord_warcry'
    | 'orc_heavy_slash'
    | 'orc_impale'
    | 'orc_limb_breaker'
    | 'orc_weapon_lock'
    | 'orc_wide_cleave'
    | 'orc_ash_stomp'
    | 'orc_rush'
    | 'orc_pommel_smash'
    | 'orc_berserk_rend'
    | 'javelin_throw'
    | 'blood_hex'
    | 'war_curse'
    | 'shield_bash'
    | 'axe_throw'
    | 'siege_leap'
    | 'blood_pact_bolt'
    | 'echo_cleave';
  targetX: number;
  targetY: number;
  bounceX?: number;
  bounceY?: number;
  expectedDamage: number;
  targetZone?: BodyZone;
  nonLethal?: boolean;
}

export type MonsterRole =
  | 'skirmisher'
  | 'shield'
  | 'spear'
  | 'archer'
  | 'drummer'
  | 'shaman'
  | 'guard'
  | 'lakiratas_servant'
  | 'hobgoblin_crusher'
  | 'goblin_assassin'
  | 'goblin_mage'
  | 'goblin_lord'
  | 'orc_swordsman'
  | 'orc_spearman'
  | 'orc_brawler'
  | 'orc_elite'
  | 'orc_warrior_boss'
  | 'orc_shieldbearer'
  | 'orc_javelineer'
  | 'orc_blood_shaman'
  | 'orc_berserker'
  | 'orc_honor_guard'
  | 'orc_echo_bearer'
  | 'orc_chief_latran';

export interface MonsterDef {
  id: string;
  name: string;
  spriteKey: string;
  isBoss?: boolean;
  isDummy?: boolean;
  isNpcSpar?: boolean;
  role?: MonsterRole;
  maxHp: number;
  attack: number;
  defense: number;
  speedTu: number;
  visionRange: number;
  goldMin: number;
  goldMax: number;
  expReward: number;
  hpOnKill: number;
  drops: Array<{ itemId: string; chance: number; minCount: number; maxCount: number; usesQuality?: boolean }>;
  size: 'small' | 'normal' | 'large';
}

export interface MonsterEntity {
  id: string;
  defId: string;
  name: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  patrolPoints: Array<{ x: number; y: number }>;
  patrolIndex: number;
  hp: number;
  maxHp: number;
  energy: number;
  facingX: number;
  facingY: number;
  alive: boolean;
  alerted: boolean;
  inCombat: boolean;
  patternRead: number; // 0..100 (Observe stance)
  turnsFought: number;
  hitByFireOrBomb: boolean;
  bombHitsTaken?: number;
  bombOilDamageTaken?: number;
  staffFireDamageTaken?: number;
  cleanHitsTaken: number;
  sloppyHitsTaken: number;
  phase: 1 | 2 | 3;
  statuses: ActiveStatus[];
  telegraph: MonsterTelegraph | null;
  lastKnownPlayerX: number | null;
  lastKnownPlayerY: number | null;
  spriteKey: string;
  sector: SectorId;
  isBoss: boolean;
  isDummy: boolean;
  isNpcSpar: boolean;
  role?: MonsterRole;
  awakened?: boolean;
  activeCombatTurns?: number;
  bombWardActive?: boolean;
  disarmCooldown?: number;
  hornUsed?: boolean;
  hopCooldown?: number;
  stealthed?: boolean;
  stealthRevealed?: boolean;
  summonedPhase2?: boolean;
  isBalthazarWave?: boolean;
  guardCooldown?: number;
  ashStompCooldown?: number;
  rushCooldown?: number;
  pommelCooldown?: number;
  weaponLockCooldown?: number;
  phase2Triggered?: boolean;
  javelinCooldown?: number;
  hexCooldown?: number;
  curseCooldown?: number;
  leapCooldown?: number;
  axeThrowCooldown?: number;
  hornPulseCooldown?: number;
  bloodFrenzyActive?: boolean;
  isEchoMiniBoss?: boolean;
}

export interface NpcEntity {
  id:
    | 'broken_man'
    | 'lost_king_dwarf'
    | 'ainshar'
    | 'ancient_stele'
    | 'captive_blacksmith'
    | 'lakiratas_altar'
    | 'balthazar_altar'
    | 'balthazar_herald';
  name: string;
  title: string;
  x: number;
  y: number;
  spriteKey: string;
  visible: boolean;
  disposition: number; // -100..100
  flags: Record<string, boolean | number | string>;
}

export interface FloorProgressState {
  bossDefeated: boolean;
  bossArenaEntered: boolean;
  bossArenaLeft: boolean;
  bossScorchTier?: 'clean' | 'singed' | 'charred';
  altarState?: 'idle' | 'fake' | 'awakened' | 'cleared' | 'sealed';
  balthazarState?: 'idle' | 'wave1' | 'wave2' | 'wave3' | 'cleared' | 'forfeited';
  balthazarNoPotions?: boolean;
  balthazarOathPotionsUsed?: boolean;
  balthazarDiscoveryClaimed?: boolean;
  balthazarWaveAnnounced?: boolean;
  secretBraziersLit?: string[];
  secretStatBonusClaimed?: boolean;
  mightyStrikeHints?: number;
  secretBannerRead?: boolean;
  secretDrumsSmashed?: string[];
  echoDefeated?: boolean;
  heraldRewardClaimed?: boolean;
  shamansDefeated?: number;
  latranBrazierCooldown?: number;
  warlordAmbushGuardUsed?: boolean;
  blacksmithRescued?: boolean;
  secretPuzzleSolved?: boolean;
  secretPlatesPressed?: string[];
  sustainedCombatStreak?: number;
  thresholdRescueUsed?: boolean;
}

export interface DiveState {
  active: boolean;
  oxygen: number;
  maxOxygen: number;
  strikeCycles: number;
  lastBreathDepthReached: boolean;
}

export interface SparringState {
  active: boolean;
  phase: 1 | 2 | 3;
  turnsRemaining: number;
  totalTurnsPerPhase: number;
  betweenPhases: boolean;
}

export interface ActionTelemetry {
  ratObserveTurns: number;
  ratWeakpointsFound: number;
  ratKills: number;
  cleanKills: number;
  blocksSucceeded: number;
  lethalBlocksSurvived: number;
  rawMeatFeverCycles: number;
  activeFeverTurns: number;
  lastBreathDives: number;
  underwaterStrikes: number;
  breathlessKills: number;
  arrowsCaughtOrDodged: number;
  highPainTurnsEndured: number;
  crippledWins: number;
  counterCombos: number;
  wallsInspected: number;
  bossDeflected: boolean;
  ainsharTrialPassed: boolean;
  ainsharTrialFailed: boolean;
  ainsharSparCompleted: boolean;
  mentalChecksPassed: number;
  // Adaptive level-up action weights
  strActions: number;
  agiActions: number;
  intActions: number;
  // Floor 2+ counters (optional for backwards compatibility with older saves)
  arrowsBlockedOrDodged?: number;
  heavyHitsBlocked?: number;
  magicHitsEndured?: number;
  mentalChecksEndured?: number;
  goblinsKilled?: number;
  braziersLit?: number;
}

export type OutfitId = 'wanderer' | 'mercenary' | 'ranger' | 'acolyte';
export type HairStyleId = 'hood' | 'short' | 'long' | 'braid' | 'shaved' | 'scar';
export type FacialFeatureId = 'none' | 'stubble' | 'beard' | 'scar' | 'war_paint' | 'eyepatch';

export interface CharacterAppearance {
  name: string;
  gender: 'male' | 'female';
  outfit: OutfitId;
  hairColor: string;
  cloakColor: string;
  skinTone: string;
  // Legacy optional fields tolerated on older saved profiles:
  hairStyle?: HairStyleId;
  eyeColor?: string;
  tunicColor?: string;
  facialFeature?: FacialFeatureId;
}

export interface PlayerState {
  name: string;
  appearance: CharacterAppearance;
  x: number;
  y: number;
  facingX: number;
  facingY: number;
  level: number;
  exp: number;
  expToNext: number;
  hp: number;
  mp: number;
  stamina: number;
  baseStrength: number;
  baseIntelligence: number;
  baseAgility: number;
  gold: number;
  energy: number;
  pain: number; // 0..100
  hunger: number; // 0..100
  mentalFatigue: number; // 0..100
  anatomy: AnatomyState;
  statuses: ActiveStatus[];
  inventory: Array<ItemInstance | null>; // exact length 20
  equipment: Record<EquipmentSlot, ItemInstance | null>;
  activeWeaponSet: 'main' | 'belt';
  skills: Record<string, SkillProgress>;
  equippedActiveSkills: Array<string | null>; // max 3 quick-bar active/hybrid slots
  titles: string[];
  telemetry: ActionTelemetry;
  dive: DiveState;
  sparring: SparringState;
  enduranceCooldown: number;
  bonusMaxHp?: number;
  bonusMaxMp?: number;
  weaponPoisonTurns?: number;
  armorFortifyBonus?: number;
  shoveCooldown?: number;
  hasSeenTutorialRat: boolean;
  lifeSpringDiscovered: boolean;
  lifeSpringMarked: boolean;
  secretRoomDiscovered: boolean;
  muralRead: boolean;
  levinenofClueKnown: boolean;
  levinenofToldToAinshar: boolean;
  ambushTriggered: boolean;
  ainsharArrived: boolean;
  ainsharTrialActive: boolean;
  bossDefeated: boolean;
  bossScorchTier?: 'clean' | 'singed' | 'charred';
  bossArenaEntered?: boolean;
  bossArenaLeft?: boolean;
  floorProgress?: Record<number, FloorProgressState>;
  floor2Reached: boolean;
  dwarfFinalMet: boolean;
  dwarfInitialReturned: boolean;
  dwarfGiftedShield: boolean;
  brokenManGiftedWrist: boolean;
  shopUnlocked: boolean;
  shopMarkup: number;
  hasHighQualityHide: boolean;
  seenHints?: Record<string, boolean>;
}

export interface CommunityPostDef {
  id: string;
  author: string;
  modeTag: 'Соло' | 'Обычн.' | 'Норм.' | 'Сложный';
  dayMin: number;
  title: string;
  body: string;
  requiresGuideId?: string;
  requiresFlag?: string;
  unlocksLevinenofHint?: boolean;
  unlocksOilTip?: boolean;
}

export interface CommunityGuideDef {
  id: string;
  title: string;
  summary: string;
  survivalBoost: number;
  requiredFlag: string;
}

export interface ChatMessage {
  id: number;
  author: string;
  text: string;
  turn: number;
  day: number;
  createdAt?: number;
}

export interface CommunityState {
  day: number;
  survivalRate: number; // % of Solo players alive
  publishedGuideIds: string[];
  unreadCount: number;
  seenPostIds: string[];
  oilTipUnlocked: boolean;
  levinenofHintUnlocked: boolean;
  chatMessages: ChatMessage[];
}

export interface LogEntry {
  id: number;
  turn: number;
  kind: 'info' | 'combat' | 'damage' | 'system' | 'skill' | 'npc' | 'danger';
  text: string;
}

export interface SystemToast {
  id: number;
  text: string;
  accent: 'cyan' | 'gold' | 'crimson';
}

export interface GameEvent {
  type:
    | 'MOVE'
    | 'ATTACK'
    | 'DAMAGE'
    | 'MISS'
    | 'BLOCK'
    | 'BLOCK_IMPACT'
    | 'SHOVE_IMPACT'
    | 'PILLAR_STUN'
    | 'DEFLECT'
    | 'COUNTER'
    | 'ENDURANCE'
    | 'PROJECTILE_STEP'
    | 'ARROW_CAUGHT'
    | 'FIREBALL'
    | 'HEAL'
    | 'STATUS_ADD'
    | 'STATUS_REMOVE'
    | 'SKILL_BUD'
    | 'SKILL_UNLOCK'
    | 'SKILL_MASTERY'
    | 'TITLE_GAINED'
    | 'LEVEL_UP'
    | 'TRAP_FIRE'
    | 'TRAP_DISABLE'
    | 'BARRICADE_BREAK'
    | 'BARREL_BURST'
    | 'SECRET_OPEN'
    | 'INSPECT'
    | 'OBSERVE'
    | 'DIVE'
    | 'SFX'
    | 'BOSS_PHASE'
    | 'MENTAL_CHECK'
    | 'SYSTEM_TOAST'
    | 'PLAYER_DEATH'
    | 'FLOOR_CLEAR'
    | 'OPEN_DIALOGUE'
    | 'OPEN_SHOP';
  x?: number;
  y?: number;
  targetX?: number;
  targetY?: number;
  amount?: number;
  text?: string;
  sfx?: string;
  npcId?: string;
  crit?: boolean;
  entityId?: string;
}

export interface DialogueChoice {
  id: string;
  text: string;
  nextNodeId?: string;
  action?: string;
  close?: boolean;
  requiresFlag?: string;
  requiresNotFlag?: string;
  requiresItem?: string;
  requiresMinQuality?: number;
  requiresDifficulty?: DifficultyId;
  requiresNoClue?: boolean;
}

export interface DialogueNode {
  id: string;
  speaker: string;
  text: string;
  choices: DialogueChoice[];
}

export interface ActiveDialogue {
  npcId: NpcEntity['id'];
  nodeId: string;
}

export interface GameState {
  version: number;
  difficulty: DifficultyId;
  seed: number;
  rngState: [number, number, number, number];
  floor: number;
  width: number;
  height: number;
  tiles: FloorTile[][];
  lights: MapLight[];
  player: PlayerState;
  monsters: MonsterEntity[];
  npcs: NpcEntity[];
  projectiles: ProjectileEntity[];
  lootDrops: DroppedLoot[];
  trapCorridor: TrapCorridorState;
  community: CommunityState;
  turn: number;
  timeSeconds: number; // simulated elapsed seconds for records
  log: LogEntry[];
  nextLogId: number;
  nextUid: number;
  activeDialogue: ActiveDialogue | null;
  activeShopNpcId: 'lost_king_dwarf' | null;
  activeCraftOpen?: boolean;
  shopStock: Array<{ itemId: string; count: number; price: number }>;
  isDead: boolean;
  deathCause: string | null;
  floorCleared: boolean;
  runAttemptNumber: number;
  runFinishedRecorded: boolean;
  leaderboardRecorded?: boolean;
  currentSector: SectorId;
  nextToastId: number;
  pendingToasts: SystemToast[];
}

export type PlayerCommand =
  | { type: 'MOVE_OR_ATTACK'; dx: number; dy: number }
  | { type: 'WAIT' }
  | { type: 'OBSERVE' }
  | { type: 'BLOCK' }
  | { type: 'SHOVE'; dx?: number; dy?: number }
  | { type: 'INSPECT'; x: number; y: number }
  | { type: 'INTERACT'; x?: number; y?: number }
  | { type: 'SWAP_WEAPON' }
  | { type: 'USE_SKILL'; skillId: string; targetX?: number; targetY?: number }
  | { type: 'USE_WEAPON_SKILL'; targetX?: number; targetY?: number }
  | { type: 'CRAFT_RECIPE'; recipeId: string }
  | { type: 'CLOSE_CRAFT' }
  | { type: 'SET_ACTIVE_SKILL_SLOT'; slotIndex: 0 | 1 | 2; skillId: string | null }
  | { type: 'USE_ITEM'; slotIndex: number; targetZone?: BodyZone; targetX?: number; targetY?: number }
  | { type: 'EQUIP_ITEM'; slotIndex: number; targetSlot?: EquipmentSlot }
  | { type: 'UNEQUIP_ITEM'; slot: EquipmentSlot }
  | { type: 'DROP_ITEM'; slotIndex: number }
  | { type: 'DESTROY_ITEM'; slotIndex: number }
  | { type: 'DISARM_TRAP'; x: number; y: number }
  | { type: 'PICKUP' }
  | { type: 'DIVE_ACTION'; action: 'start' | 'endure' | 'strike' | 'surface' }
  | { type: 'REST' }
  | { type: 'DRINK_SPRING' }
  | { type: 'DIALOGUE_CHOICE'; choiceId: string }
  | { type: 'CLOSE_DIALOGUE' }
  | { type: 'SHOP_BUY'; itemId: string; count: number }
  | { type: 'SHOP_SELL'; slotIndex: number; count?: number }
  | { type: 'CLOSE_SHOP' }
  | { type: 'PUBLISH_GUIDE'; guideId: string }
  | { type: 'MARK_COMMUNITY_READ' }
  | { type: 'SEND_CHAT'; text: string }
  | { type: 'SPAR_CONTINUE' }
  | { type: 'DISMISS_TOAST'; id: number };

export interface DeathRecord {
  attempt: number;
  difficulty: DifficultyId;
  floor: number;
  sector: SectorId;
  turn: number;
  cause: string;
  skillsFound: number;
  timestamp: string;
}

export interface LeaderboardEntry {
  name: string;
  maxFloor: number;
  updatedAt: number;
}

export interface ChroniclesStats {
  totalAttempts: number;
  totalDeaths: number;
  totalClears: number;
  maxFloorReached: number;
  bestFloor1Turns: number | null;
  bestFloor1Difficulty: DifficultyId | null;
  bestFloorTurns?: Record<string, { turns: number; difficulty: DifficultyId }>;
  discoveredSkillIds: string[];
  discoveredTitleIds: string[];
  deathLog: DeathRecord[];
  lastDeathPos?: { floor: number; x: number; y: number; cause: string; attempt: number } | null;
}

export interface DifficultyProfile {
  id: DifficultyId;
  name: string;
  subtitle: string;
  description: string;
  ratHpMult: number;
  ratDmgMult: number;
  bossHpMult: number;
  bossDmgMult: number;
  ambushRatCount: number;
  mentalFatigueMult: number;
  hungerRateMult: number;
  livingNpcs: boolean;
  ainsharPresent: boolean;
  dwarfRequiresTrial: boolean;
  drowningIsLethal: boolean;
  bossBerserkImmuneToParalysis: boolean;
  allowSupremeSoloRewards: boolean;
  skillTriggerEase: number; // <1 easier, 1 canonical
}
