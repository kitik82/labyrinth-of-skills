import { ITEMS } from '../content/items.ts';
import { getActiveWeapon } from '../core/combat/stats.ts';
import {
  RT_TILE_SIZE,
  type RealtimeState,
  type RtEnemy,
  type RtEvent,
  type RtHazardPool,
  type RtInteractPrompt,
  type RtProjectile,
  type RtSlashArc,
  type RtTelegraph,
  type RtTrapRuntime,
  type WeaponAnimStyle,
} from '../core/realtime/types.ts';
import type { GameState, ItemDef, MapLight, SectorId, TileKind } from '../core/types/index.ts';
import { assets } from './assets.ts';
import { drawEnemyAnimatedSprite, getEnemyAnimAnchors } from './enemySprites.ts';
import { drawHeroMapSprite } from './heroSprite.ts';
import { TownLifeSystem } from './townLife.ts';

interface AmbientParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  kind: 'ember' | 'firefly' | 'sparkle' | 'smoke' | 'poison_wisp' | 'ash';
  phase: number;
}

interface EventRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

interface LocalSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface FloorDecal {
  x: number;
  y: number;
  kind: 'blood' | 'scorch';
  radius: number;
  seed: number;
  alpha: number;
}

interface DustRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

interface DyingCorpse {
  spriteKey: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingRight: boolean;
  sizeMult: number;
  isBoss: boolean;
  life: number;
  maxLife: number;
  spinDir: number;
  scorched: boolean;
}

type WeaponKindClass = 'dagger' | 'sword' | 'heavy' | 'spear' | 'bow' | 'staff' | 'shield';

interface WeaponSpriteSpec {
  key: string;
  gripX: number;
  gripY: number;
  /** Intrinsic sprite pointing angle in radians (0 = right, -PI/4 = up-right). */
  spriteAngle: number;
  weaponClass: WeaponKindClass;
  isStaff?: boolean;
  isSpiritWand?: boolean;
  isBow?: boolean;
  isShield?: boolean;
  tipX?: number;
  tipY?: number;
}

interface ShieldSpriteSpec {
  key: string;
  gripX: number;
  gripY: number;
}

const TELEGRAPH_PALETTE: Record<
  RtTelegraph['color'],
  { border: string; bright: string; fillRgb: string; coreRgb: string }
> = {
  crimson: {
    border: '#eb3b49',
    bright: '#ff9aa2',
    fillRgb: '235, 59, 73',
    coreRgb: '255, 118, 128',
  },
  amber: {
    border: '#f5a623',
    bright: '#ffe491',
    fillRgb: '245, 166, 35',
    coreRgb: '255, 208, 92',
  },
  poison: {
    border: '#58cf85',
    bright: '#c2ffcf',
    fillRgb: '88, 207, 133',
    coreRgb: '142, 240, 152',
  },
  gold: {
    border: '#f7d469',
    bright: '#fff6c7',
    fillRgb: '247, 212, 105',
    coreRgb: '255, 232, 152',
  },
};

const AMBIENT_BY_SECTOR: Partial<Record<SectorId, string>> = {
  village: 'rgb(214, 198, 176)',
  life_spring: 'rgb(108, 154, 148)',
  deep_warrens: 'rgb(88, 78, 88)',
  boss_arena: 'rgb(108, 74, 86)',
  boss_antechamber: 'rgb(102, 76, 86)',
  shop: 'rgb(164, 146, 128)',
  f2_entry_camp: 'rgb(112, 102, 92)',
  goblin_mines: 'rgb(88, 82, 94)',
  goblin_warrens: 'rgb(88, 82, 94)',
  miasma_drift: 'rgb(82, 98, 76)',
  lakiratas_altar: 'rgb(96, 68, 80)',
  f2_boss_sanctum: 'rgb(96, 68, 80)',
  buried_crypt: 'rgb(84, 82, 114)',
  f2_secret_vault: 'rgb(84, 82, 114)',
  floor3_stairs: 'rgb(82, 84, 106)',
  f3_entry_camp: 'rgb(118, 104, 90)',
  f3_mid_camp: 'rgb(118, 104, 90)',
  f3_barbican: 'rgb(92, 86, 98)',
  f3_barracks: 'rgb(92, 86, 98)',
  f3_trap_gauntlet: 'rgb(80, 80, 96)',
  f3_slag_forge: 'rgb(122, 82, 66)',
  f3_secret_armory: 'rgb(88, 92, 116)',
  f3_throne_hall: 'rgb(108, 70, 78)',
  floor4_stairs: 'rgb(82, 84, 106)',
  f4_entry_camp: 'rgb(122, 102, 88)',
  f4_mid_camp: 'rgb(122, 102, 88)',
  f4_ash_gallery: 'rgb(94, 88, 88)',
  f4_guard_hall: 'rgb(94, 88, 88)',
  f4_ember_hearth: 'rgb(128, 78, 58)',
  f4_balthazar_arena: 'rgb(134, 100, 76)',
  f4_secret_sanctum: 'rgb(90, 92, 116)',
  f4_warlord_gate: 'rgb(114, 82, 74)',
  f4_boss_arena: 'rgb(122, 68, 66)',
  floor5_stairs: 'rgb(102, 94, 92)',
  f5_entry_camp: 'rgb(122, 102, 88)',
  f5_mid_camp: 'rgb(122, 102, 88)',
  f5_outer_palisade: 'rgb(102, 88, 84)',
  f5_drum_courtyard: 'rgb(102, 88, 84)',
  f5_blood_sanctum: 'rgb(108, 70, 76)',
  f5_plateau_gate: 'rgb(108, 70, 76)',
  f5_war_bastion: 'rgb(92, 84, 94)',
  f5_secret_chapel: 'rgb(124, 108, 88)',
  f5_blood_plateau: 'rgb(118, 64, 68)',
  floor6_stairs: 'rgb(120, 108, 98)',
};

const TALL_PROP_KINDS: ReadonlySet<TileKind> = new Set([
  'tree',
  'lantern',
  'fence',
  'war_banner',
  'dread_totem',
]);

const TRAP_TILE_KINDS: ReadonlySet<TileKind> = new Set([
  'spike_trap',
  'pressure_plate',
  'poison_vent',
  'flame_jet',
  'snare_trap',
]);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function easeOutCubic(t: number): number {
  const k = 1 - clamp(t, 0, 1);
  return 1 - k * k * k;
}

function easeOutBack(t: number): number {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeOutExpo(t: number): number {
  const x = clamp(t, 0, 1);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function easeInOutQuad(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/** 3-phase combat swing envelope: anticipation (0..0.18) -> smear strike (0.18..0.52) -> settle (0.52..1.0). */
function evalThreePhaseSwing(t: number): { phase: 'windup' | 'strike' | 'settle'; u: number } {
  const x = clamp(t, 0, 1);
  if (x < 0.18) return { phase: 'windup', u: easeInOutQuad(x / 0.18) };
  if (x < 0.52) return { phase: 'strike', u: easeOutExpo((x - 0.18) / 0.34) };
  return { phase: 'settle', u: easeInOutQuad((x - 0.52) / 0.48) };
}

function drawHexagonPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rot = 0): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * Math.PI) / 3;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function isDungeonWall(kind: TileKind): boolean {
  return kind === 'wall' || kind === 'secret_wall' || kind === 'mural_wall' || kind === 'arrow_slit_wall';
}

function isWallLike(kind: TileKind): boolean {
  return isDungeonWall(kind) || kind === 'house_wall';
}

function isPathOrStone(kind: TileKind): boolean {
  return kind === 'cobble' || kind === 'dirt_path';
}

function isGrassLikeTile(tile: { kind: TileKind; sector: SectorId } | undefined): boolean {
  if (!tile) return false;
  return (
    tile.kind === 'grass' ||
    (tile.sector === 'village' && (tile.kind === 'tree' || tile.kind === 'bush' || tile.kind === 'fence'))
  );
}

function tileHash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function parseColorRgb(color: string): string {
  const trimmed = color.trim();
  if (/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(trimmed)) return trimmed;
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      if (Number.isFinite(r + g + b)) return `${r}, ${g}, ${b}`;
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r + g + b)) return `${r}, ${g}, ${b}`;
    }
  }
  const m = trimmed.match(/rgba?\(([^)]+)\)/i);
  if (m && m[1]) {
    const parts = m[1].split(',').slice(0, 3).map((s) => s.trim());
    if (parts.length === 3) return parts.join(', ');
  }
  return '235, 59, 73';
}

function getSectorBaseFloorKey(sector: SectorId, variant: number): string | null {
  if (sector === 'f2_boss_sanctum' || sector === 'lakiratas_altar') return `obsidian_floor_${variant % 2}`;
  if (sector === 'buried_crypt' || sector === 'f2_secret_vault' || sector === 'floor3_stairs') {
    return `crypt_floor_${variant % 4}`;
  }
  if (
    sector === 'f2_entry_camp' ||
    sector === 'goblin_mines' ||
    sector === 'goblin_warrens' ||
    sector === 'miasma_drift'
  ) {
    return `mine_floor_${variant % 4}`;
  }
  if (sector.startsWith('f3_') || sector === 'floor4_stairs') return `basalt_floor_${variant % 4}`;
  if (sector === 'f4_balthazar_arena' || sector === 'f4_boss_arena') return `obsidian_floor_${variant % 2}`;
  if (sector.startsWith('f4_') || sector === 'floor5_stairs') return `ash_floor_${variant % 4}`;
  if (sector === 'f5_blood_plateau' || sector === 'f5_blood_sanctum' || sector === 'f5_secret_chapel') {
    return `obsidian_floor_${variant % 2}`;
  }
  if (sector.startsWith('f5_') || sector === 'floor6_stairs') return `basalt_floor_${variant % 4}`;
  return null;
}

function resolveWeaponSpriteSpec(itemId: string | null, def: ItemDef | null): WeaponSpriteSpec | null {
  if (!itemId || !def) return null;
  if (itemId === 'goblin_lord_glaive') {
    return { key: 'weapon_lord_glaive', gripX: 14, gripY: 21, spriteAngle: -Math.PI / 4, weaponClass: 'spear' };
  }
  if (itemId === 'lakiratas_sword' || itemId === 'lakiratas_relic_sword') {
    return { key: 'weapon_lakiratas_sword', gripX: 6.5, gripY: 25.5, spriteAngle: -Math.PI / 4, weaponClass: 'sword' };
  }
  if (itemId === 'heavy_greatsword') {
    return { key: 'weapon_heavy_greatsword', gripX: 7, gripY: 25, spriteAngle: -Math.PI / 4, weaponClass: 'heavy' };
  }
  if (itemId === 'orc_cleaver') {
    return { key: 'weapon_orc_cleaver', gripX: 5.5, gripY: 23, spriteAngle: -Math.PI / 4, weaponClass: 'heavy' };
  }
  if (itemId === 'orc_war_spear') {
    return { key: 'weapon_orc_war_spear', gripX: 14, gripY: 23, spriteAngle: -Math.PI / 4, weaponClass: 'spear' };
  }
  if (itemId === 'wand_of_random_spirits') {
    return {
      key: 'weapon_wand_spirits',
      gripX: 11.5,
      gripY: 21,
      spriteAngle: -1.32,
      weaponClass: 'staff',
      isStaff: true,
      isSpiritWand: true,
      tipX: 17,
      tipY: 6,
    };
  }
  if (def.weaponKind === 'bow' || def.category === 'bow') {
    return { key: 'weapon_bow', gripX: 16, gripY: 14, spriteAngle: 0, weaponClass: 'bow', isBow: true };
  }
  if (def.weaponKind === 'staff' || def.category === 'staff') {
    return {
      key: 'weapon_staff',
      gripX: 12.5,
      gripY: 21,
      spriteAngle: -1.28,
      weaponClass: 'staff',
      isStaff: true,
      tipX: 18,
      tipY: 6,
    };
  }
  if (def.weaponKind === 'spear' || itemId === 'iron_spear') {
    return { key: 'weapon_spear', gripX: 15, gripY: 21, spriteAngle: -Math.PI / 4, weaponClass: 'spear' };
  }
  if (def.weaponKind === 'dagger') {
    return { key: 'weapon_dagger', gripX: 6, gripY: 18, spriteAngle: -Math.PI / 4, weaponClass: 'dagger' };
  }
  if (def.weaponKind === 'shield' || def.category === 'shield') {
    if (itemId === 'phalanx_war_shield') {
      return { key: 'weapon_phalanx_shield', gripX: 12, gripY: 14, spriteAngle: 0, weaponClass: 'shield', isShield: true };
    }
    if (itemId === 'heavy_tower_shield' || itemId === 'mine_shield') {
      return { key: 'weapon_shield_tower', gripX: 12, gripY: 14, spriteAngle: 0, weaponClass: 'shield', isShield: true };
    }
    return { key: 'weapon_shield_wood', gripX: 11, gripY: 11, spriteAngle: 0, weaponClass: 'shield', isShield: true };
  }
  return { key: 'weapon_sword', gripX: 6.5, gripY: 22, spriteAngle: -Math.PI / 4, weaponClass: 'sword' };
}

function getOffhandShieldSpec(offHandId: string | null | undefined): ShieldSpriteSpec | null {
  if (!offHandId) return null;
  const def = ITEMS[offHandId];
  if (def?.category !== 'shield') return null;
  if (offHandId === 'phalanx_war_shield') {
    return { key: 'weapon_phalanx_shield', gripX: 12, gripY: 14 };
  }
  if (offHandId === 'heavy_tower_shield' || offHandId === 'mine_shield') {
    return { key: 'weapon_shield_tower', gripX: 12, gripY: 14 };
  }
  return { key: 'weapon_shield_wood', gripX: 11, gripY: 11 };
}

function drawRoundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export class RealtimeRenderer {
  private camX = 0;
  private camY = 0;
  private camInit = false;
  private lastFloor = -1;

  private lastOriginX = 0;
  private lastOriginY = 0;
  private lastPxPerTile = 48;

  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D | null;
  private tintCanvas: HTMLCanvasElement;
  private tintCtx: CanvasRenderingContext2D | null;

  private ambient: AmbientParticle[] = [];
  private townLife = new TownLifeSystem();
  private ripples: EventRipple[] = [];
  private sparks: LocalSpark[] = [];
  private decals: FloorDecal[] = [];
  private dustRings: DustRing[] = [];
  private dyingCorpses: DyingCorpse[] = [];
  private enemyStepTimers = new Map<string, number>();
  private enemyTrailHp = new Map<string, number>();
  private enemyTrailHold = new Map<string, number>();
  private dummyWobble = new Map<string, { vel: number; angle: number }>();
  private prevEnemyFlash = new Map<string, number>();
  private prevPlayerFootStep = -1;
  private prevAliveEnemies = new Map<
    string,
    { x: number; y: number; vx: number; vy: number; spriteKey: string; facingRight: boolean; sizeMult: number; isBoss: boolean; scorched: boolean }
  >();

  private extraShakeTime = 0;
  private extraShakeIntensity = 0;
  private recoilX = 0;
  private recoilY = 0;
  private lastAimAngle = 0;
  private prevPlayerDashing = false;
  private lastPlayerDashX = 1;
  private lastPlayerDashY = 0;
  private lastSwingBurstKey = '';
  private extraFlashColor = '235, 59, 73';
  private extraFlashAlpha = 0;
  private reticlePulse = 0;
  private animTime = 0;

  constructor() {
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = 480;
    this.lightCanvas.height = 270;
    this.lightCtx = this.lightCanvas.getContext('2d');

    this.tintCanvas = document.createElement('canvas');
    this.tintCanvas.width = 160;
    this.tintCanvas.height = 160;
    this.tintCtx = this.tintCanvas.getContext('2d');

    for (let i = 0; i < 64; i++) {
      this.ambient.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        kind: 'firefly',
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public reset(): void {
    this.camX = 0;
    this.camY = 0;
    this.camInit = false;
    this.lastFloor = -1;
    this.lastOriginX = 0;
    this.lastOriginY = 0;
    this.lastPxPerTile = 48;
    this.ripples.length = 0;
    this.sparks.length = 0;
    this.decals.length = 0;
    this.dustRings.length = 0;
    this.dyingCorpses.length = 0;
    this.enemyStepTimers.clear();
    this.enemyTrailHp.clear();
    this.enemyTrailHold.clear();
    this.dummyWobble.clear();
    this.prevEnemyFlash.clear();
    this.prevPlayerFootStep = -1;
    this.prevAliveEnemies.clear();
    this.townLife.reset();
    this.extraShakeTime = 0;
    this.extraShakeIntensity = 0;
    this.recoilX = 0;
    this.recoilY = 0;
    this.prevPlayerDashing = false;
    this.lastSwingBurstKey = '';
    this.extraFlashAlpha = 0;
    this.reticlePulse = 0;
    for (const p of this.ambient) p.active = false;
  }

  private addRecoil(angle: number, strength: number): void {
    this.recoilX = clamp(this.recoilX + Math.cos(angle) * strength, -5.5, 5.5);
    this.recoilY = clamp(this.recoilY + Math.sin(angle) * strength, -5.5, 5.5);
  }

  private stampDecal(wx: number, wy: number, kind: 'blood' | 'scorch', isBoss = false): void {
    const baseR = kind === 'scorch' ? (isBoss ? 1.15 : 0.72) : isBoss ? 1.1 : 0.42 + Math.random() * 0.16;
    this.decals.push({
      x: wx,
      y: wy,
      kind,
      radius: baseR,
      seed: Math.random() * 1000,
      alpha: kind === 'scorch' ? 0.56 : 0.52,
    });
    if (this.decals.length > 80) {
      this.decals.shift();
    }
  }

  private spawnDustRing(wx: number, wy: number, maxRadius: number, color = 'rgba(222, 212, 192, 0.75)'): void {
    this.dustRings.push({
      x: wx,
      y: wy,
      radius: 0.14,
      maxRadius,
      life: 0.28,
      maxLife: 0.28,
      color,
    });
  }

  public consumeEvents(events: RtEvent[]): void {
    for (const ev of events) {
      if (ev.shakeDuration && ev.shakeIntensity) {
        this.extraShakeTime = Math.max(this.extraShakeTime, ev.shakeDuration);
        this.extraShakeIntensity = Math.max(this.extraShakeIntensity, ev.shakeIntensity);
      }
      if (ev.flashColor && ev.flashAlpha) {
        const a = clamp(ev.flashAlpha, 0, 0.36);
        if (a >= this.extraFlashAlpha) {
          this.extraFlashColor = parseColorRgb(ev.flashColor);
          this.extraFlashAlpha = a;
        }
      }

      const wx = ev.worldX ?? (ev.x !== undefined ? ev.x + 0.5 : undefined);
      const wy = ev.worldY ?? (ev.y !== undefined ? ev.y + 0.5 : undefined);

      if (ev.type === 'ATTACK') {
        this.reticlePulse = 1;
        this.addRecoil(this.lastAimAngle, 1.35);
      } else if (ev.type === 'DAMAGE' && ev.crit) {
        this.addRecoil(this.lastAimAngle + Math.PI, 2.2);
      } else if (ev.type === 'DEFLECT' && wx !== undefined && wy !== undefined) {
        this.addRecoil(this.lastAimAngle + Math.PI, 3.2);
        this.ripples.push({
          x: wx,
          y: wy,
          radius: 0.2,
          maxRadius: 1.9,
          color: '#ffe484',
          life: 0.32,
          maxLife: 0.32,
          lineWidth: 3.5,
        });
        this.spawnSparkBurst(wx, wy, 12, '#fff4be', '#f5a623', 2.8);
      } else if (ev.type === 'BLOCK' || ev.type === 'BLOCK_IMPACT') {
        this.addRecoil(this.lastAimAngle + Math.PI, 1.8);
        if (wx !== undefined && wy !== undefined) {
          this.ripples.push({
            x: wx,
            y: wy,
            radius: 0.18,
            maxRadius: 1.15,
            color: '#9fd4f5',
            life: 0.22,
            maxLife: 0.22,
            lineWidth: 2.2,
          });
          this.spawnSparkBurst(wx, wy, 7, '#dceeff', '#f7d469', 2.0);
        }
      } else if (ev.type === 'PILLAR_STUN' && wx !== undefined && wy !== undefined) {
        this.addRecoil(this.lastAimAngle + Math.PI, 2.8);
        this.ripples.push({
          x: wx,
          y: wy,
          radius: 0.3,
          maxRadius: 2.4,
          color: '#f7d469',
          life: 0.42,
          maxLife: 0.42,
          lineWidth: 3.5,
        });
        this.spawnSparkBurst(wx, wy, 14, '#e6dcc8', '#f5a623', 3.0);
      } else if (ev.type === 'BARREL_BURST' && wx !== undefined && wy !== undefined) {
        this.stampDecal(wx, wy, 'scorch', false);
        this.addRecoil(this.lastAimAngle + Math.PI, 3.4);
        this.ripples.push({
          x: wx,
          y: wy,
          radius: 0.25,
          maxRadius: 2.8,
          color: '#ff9638',
          life: 0.38,
          maxLife: 0.38,
          lineWidth: 4,
        });
        this.spawnSparkBurst(wx, wy, 20, '#fff2b2', '#eb3b49', 3.8);
      } else if (ev.type === 'OBSERVE' && wx !== undefined && wy !== undefined) {
        this.ripples.push({
          x: wx,
          y: wy,
          radius: 0.3,
          maxRadius: 4.5,
          color: '#7cf0e4',
          life: 0.55,
          maxLife: 0.55,
          lineWidth: 2,
        });
      } else if (ev.type === 'SECRET_OPEN' && wx !== undefined && wy !== undefined) {
        this.ripples.push({
          x: wx,
          y: wy,
          radius: 0.2,
          maxRadius: 2.1,
          color: '#c4b8ff',
          life: 0.5,
          maxLife: 0.5,
          lineWidth: 2.5,
        });
        this.spawnSparkBurst(wx, wy, 12, '#e2dcff', '#7cf0e4', 2.2);
      } else if (ev.type === 'LEVEL_UP' && wx !== undefined && wy !== undefined) {
        this.ripples.push({
          x: wx,
          y: wy,
          radius: 0.2,
          maxRadius: 3.0,
          color: '#f7d469',
          life: 0.65,
          maxLife: 0.65,
          lineWidth: 3.5,
        });
        this.spawnSparkBurst(wx, wy, 18, '#fff6c7', '#7cf0e4', 2.6);
      }
    }
  }

  public screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const scale = Math.max(1, this.lastPxPerTile);
    return {
      x: (sx - this.lastOriginX) / scale,
      y: (sy - this.lastOriginY) / scale,
    };
  }

  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: wx * this.lastPxPerTile + this.lastOriginX,
      y: wy * this.lastPxPerTile + this.lastOriginY,
    };
  }

  private spawnSparkBurst(wx: number, wy: number, count: number, c1: string, c2: string, speed: number): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.45 + Math.random() * 0.75);
      const maxLife = 0.22 + Math.random() * 0.24;
      this.sparks.push({
        x: wx,
        y: wy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.35,
        color: i % 2 === 0 ? c1 : c2,
        size: i % 3 === 0 ? 3 : 2,
        life: maxLife,
        maxLife,
      });
    }
  }

  private drawTintedSprite(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    tintColor: string,
    alpha: number,
    flipX = false
  ): void {
    const tw = Math.max(1, Math.min(256, Math.round(dw)));
    const th = Math.max(1, Math.min(256, Math.round(dh)));
    if (this.tintCanvas.width < tw || this.tintCanvas.height < th) {
      this.tintCanvas.width = Math.max(this.tintCanvas.width, tw);
      this.tintCanvas.height = Math.max(this.tintCanvas.height, th);
    }
    const tc = this.tintCtx;
    if (!tc) {
      ctx.drawImage(img, dx, dy, dw, dh);
      return;
    }
    tc.clearRect(0, 0, tw, th);
    tc.save();
    tc.imageSmoothingEnabled = false;
    tc.globalCompositeOperation = 'source-over';
    if (flipX) {
      tc.translate(tw, 0);
      tc.scale(-1, 1);
    }
    tc.drawImage(img, 0, 0, tw, th);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = tintColor;
    tc.fillRect(0, 0, tw, th);
    tc.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.tintCanvas, 0, 0, tw, th, dx, dy, dw, dh);
    ctx.restore();
  }

  private updateLocalEffects(dt: number): void {
    const effDt = clamp(dt, 0, 0.1);
    this.animTime += effDt;

    if (this.extraShakeTime > 0) this.extraShakeTime = Math.max(0, this.extraShakeTime - effDt);
    if (this.extraFlashAlpha > 0) this.extraFlashAlpha = Math.max(0, this.extraFlashAlpha - effDt * 1.45);
    if (this.reticlePulse > 0) this.reticlePulse = Math.max(0, this.reticlePulse - effDt * 4.5);
    const recoilDecay = Math.exp(-16 * effDt);
    this.recoilX *= recoilDecay;
    this.recoilY *= recoilDecay;
    if (Math.abs(this.recoilX) < 0.04) this.recoilX = 0;
    if (Math.abs(this.recoilY) < 0.04) this.recoilY = 0;

    for (let i = this.dustRings.length - 1; i >= 0; i--) {
      const dr = this.dustRings[i]!;
      dr.life -= effDt;
      if (dr.life <= 0) {
        this.dustRings.splice(i, 1);
        continue;
      }
      const p = 1 - dr.life / dr.maxLife;
      dr.radius = 0.12 + dr.maxRadius * easeOutCubic(p);
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]!;
      r.life -= effDt;
      if (r.life <= 0) {
        this.ripples.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      r.radius = r.maxRadius * easeOutCubic(p);
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i]!;
      sp.life -= effDt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.x += sp.vx * effDt;
      sp.y += sp.vy * effDt;
      sp.vx *= Math.max(0, 1 - effDt * 2.5);
      sp.vy += 2.6 * effDt;
    }

    for (let i = this.dyingCorpses.length - 1; i >= 0; i--) {
      const c = this.dyingCorpses[i]!;
      c.life -= effDt;
      if (c.life <= 0) {
        this.dyingCorpses.splice(i, 1);
        continue;
      }
      c.x += c.vx * effDt;
      c.y += c.vy * effDt;
      const damp = Math.exp(-8.5 * effDt);
      c.vx *= damp;
      c.vy *= damp;
    }

    for (const [id, wob] of this.dummyWobble) {
      wob.vel += -wob.angle * 160 * effDt;
      wob.vel *= Math.exp(-6.2 * effDt);
      wob.angle += wob.vel * effDt;
      if (Math.abs(wob.angle) < 0.002 && Math.abs(wob.vel) < 0.01) {
        this.dummyWobble.delete(id);
      }
    }
  }

  private updateAmbientParticles(
    core: GameState,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    dt: number
  ): void {
    const effDt = clamp(dt, 0, 0.08);
    for (const p of this.ambient) {
      if (p.active) {
        p.life -= effDt;
        p.x += p.vx * effDt;
        p.y += p.vy * effDt;
        if (p.kind === 'firefly') {
          p.x += Math.sin(this.animTime * 1.5 + p.phase) * 0.24 * effDt;
          p.y += Math.cos(this.animTime * 1.1 + p.phase) * 0.16 * effDt;
        } else if (p.kind === 'ember' || p.kind === 'smoke' || p.kind === 'poison_wisp' || p.kind === 'ash') {
          p.x += Math.sin(this.animTime * 2.9 + p.phase) * 0.22 * effDt;
        }
        if (p.life <= 0) p.active = false;
        continue;
      }

      if (Math.random() > effDt * 5.2) continue;
      const sx = minX + Math.floor(Math.random() * Math.max(1, maxX - minX + 1));
      const sy = minY + Math.floor(Math.random() * Math.max(1, maxY - minY + 1));
      const t = core.tiles[sy]?.[sx];
      if (!t || t.fog !== 2) continue;

      if (t.fireTurns > 0 || t.kind === 'brazier_lit' || t.kind === 'flame_jet') {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.25 + Math.random() * 0.5;
        p.y = sy + (t.kind === 'brazier_lit' ? 0.3 : 0.45);
        p.vx = (Math.random() - 0.5) * 0.22;
        p.vy = -0.55 - Math.random() * 0.45;
        p.life = p.maxLife = 0.7 + Math.random() * 0.6;
      } else if (t.kind === 'ember_bed') {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.15 + Math.random() * 0.7;
        p.y = sy + 0.2 + Math.random() * 0.5;
        p.vx = (Math.random() - 0.5) * 0.24;
        p.vy = -0.45 - Math.random() * 0.35;
        p.life = p.maxLife = 0.6 + Math.random() * 0.55;
      } else if ((t.kind === 'poison_vent' && !t.trapDisarmed) || t.kind === 'miasma_tile' || t.kind === 'plague_pool') {
        p.active = true;
        p.kind = 'poison_wisp';
        p.x = sx + 0.25 + Math.random() * 0.5;
        p.y = sy + 0.52;
        p.vx = (Math.random() - 0.5) * 0.12;
        p.vy = -0.32 - Math.random() * 0.24;
        p.life = p.maxLife = 0.9 + Math.random() * 0.65;
      } else if (t.kind === 'water_shallow' || t.kind === 'water_deep') {
        p.active = true;
        p.kind = 'sparkle';
        p.x = sx + Math.random();
        p.y = sy + Math.random();
        p.vx = 0;
        p.vy = -0.22 - Math.random() * 0.18;
        p.life = p.maxLife = 0.85 + Math.random() * 0.7;
      } else if (t.kind === 'choking_ash' || t.kind === 'smoke_cloud') {
        p.active = true;
        p.kind = t.kind === 'choking_ash' ? 'ash' : 'smoke';
        p.x = sx + Math.random();
        p.y = sy + 0.55;
        p.vx = (Math.random() - 0.5) * 0.25;
        p.vy = -0.24 - Math.random() * 0.2;
        p.life = p.maxLife = 1.1 + Math.random() * 0.8;
      } else if (t.kind === 'grass') {
        p.active = true;
        p.kind = 'firefly';
        p.x = sx + Math.random();
        p.y = sy + Math.random();
        p.vx = (Math.random() - 0.5) * 0.15;
        p.vy = -0.05;
        p.life = p.maxLife = 1.8 + Math.random() * 1.8;
      } else if (t.kind === 'lantern') {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.4 + (Math.random() - 0.5) * 0.2;
        p.y = sy - 0.15;
        p.vx = (Math.random() - 0.5) * 0.16;
        p.vy = -0.35;
        p.life = p.maxLife = 0.7 + Math.random() * 0.6;
      } else if (t.kind === 'house_wall' && core.tiles[sy + 1]?.[sx]?.kind === 'house_wall' && Math.random() < 0.25) {
        p.active = true;
        p.kind = 'smoke';
        p.x = sx + 0.5;
        p.y = sy + 0.15;
        p.vx = 0.16;
        p.vy = -0.32;
        p.life = p.maxLife = 1.7 + Math.random() * 1.1;
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    aimScreenX: number,
    aimScreenY: number,
    dt: number
  ): void {
    const core = rt.core;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    if (w <= 0 || h <= 0) return;

    this.updateLocalEffects(rt.paused ? 0 : dt);
    this.lastAimAngle = rt.player.aimAngle;

    const isDashingNow = rt.player.dashTimer > 0;
    if (isDashingNow) {
      this.lastPlayerDashX = rt.player.dashDirX;
      this.lastPlayerDashY = rt.player.dashDirY;
      if (!this.prevPlayerDashing) {
        this.spawnDustRing(rt.player.x, rt.player.y + 0.28, 0.72, 'rgba(182, 232, 226, 0.72)');
        this.spawnSparkBurst(rt.player.x, rt.player.y + 0.26, 6, '#e2d8c2', '#7cf0e4', 1.8);
      }
    } else if (this.prevPlayerDashing) {
      this.spawnDustRing(rt.player.x, rt.player.y + 0.28, 0.65, 'rgba(218, 206, 184, 0.78)');
      this.addRecoil(Math.atan2(-this.lastPlayerDashY, -this.lastPlayerDashX), 1.4);
    }
    this.prevPlayerDashing = isDashingNow;

    const zoom = w >= 1100 ? 2.0 : w >= 700 ? 1.55 : 1.3;
    const pxPerTile = Math.round(RT_TILE_SIZE * zoom);
    const s = pxPerTile / RT_TILE_SIZE;

    // Camera target = hero center + gentle cursor look-ahead (±0.85 tiles)
    const halfViewW = w / (2 * pxPerTile);
    const halfViewH = h / (2 * pxPerTile);
    let lookX = 0;
    let lookY = 0;
    if (!rt.paused && Number.isFinite(aimScreenX) && Number.isFinite(aimScreenY) && (aimScreenX !== 0 || aimScreenY !== 0)) {
      lookX = clamp((aimScreenX - w * 0.5) / Math.max(1, w * 0.5), -1, 1) * 0.85;
      lookY = clamp((aimScreenY - h * 0.5) / Math.max(1, h * 0.5), -1, 1) * 0.85;
    }

    let targetCamX = rt.player.x + lookX;
    let targetCamY = rt.player.y + lookY;

    // Snap cleanly on init, floor switch, or large teleport
    if (
      !this.camInit ||
      this.lastFloor !== core.floor ||
      Math.hypot(rt.player.x - this.camX, rt.player.y - this.camY) > 6.5
    ) {
      if (this.lastFloor !== core.floor) {
        this.decals.length = 0;
        this.dustRings.length = 0;
        this.dyingCorpses.length = 0;
        this.enemyStepTimers.clear();
        this.prevAliveEnemies.clear();
    this.townLife.reset();
        this.enemyTrailHp.clear();
        this.enemyTrailHold.clear();
        this.dummyWobble.clear();
        this.prevEnemyFlash.clear();
      }
      this.camX = rt.player.x;
      this.camY = rt.player.y;
      this.camInit = true;
      this.lastFloor = core.floor;
    } else {
      const k = 1 - Math.exp(-8.5 * clamp(dt, 0, 0.1));
      this.camX += (targetCamX - this.camX) * k;
      this.camY += (targetCamY - this.camY) * k;
    }

    // Clamp camera neatly inside map bounds when viewport < map size
    if (core.width > halfViewW * 2) {
      this.camX = clamp(this.camX, halfViewW, core.width - halfViewW);
    } else {
      this.camX = core.width * 0.5;
    }
    if (core.height > halfViewH * 2) {
      this.camY = clamp(this.camY, halfViewH, core.height - halfViewH);
    } else {
      this.camY = core.height * 0.5;
    }

    // Base unshaken world origin (cached for rock-steady screenToWorld/worldToScreen)
    const baseOriginX = Math.round(w * 0.5 - this.camX * pxPerTile);
    const baseOriginY = Math.round(h * 0.5 - this.camY * pxPerTile);
    this.lastOriginX = baseOriginX;
    this.lastOriginY = baseOriginY;
    this.lastPxPerTile = pxPerTile;

    // Directional camera shake combining state + event impulses + punchy directional micro-recoil
    const shakeStrength = Math.max(
      rt.shakeTime > 0 ? rt.shakeIntensity : 0,
      this.extraShakeTime > 0 ? this.extraShakeIntensity : 0
    );
    let shakeX = 0;
    let shakeY = 0;
    if (shakeStrength > 0.01 && !rt.paused) {
      const angle = this.animTime * 47.3 + Math.sin(this.animTime * 19.7) * 2.4;
      const jitter = 0.6 + Math.random() * 0.4;
      shakeX = Math.round(Math.cos(angle) * shakeStrength * jitter * s * 1.15);
      shakeY = Math.round(Math.sin(angle * 1.3) * shakeStrength * jitter * s * 1.15);
    }
    const offX = baseOriginX + shakeX + Math.round(this.recoilX * s);
    const offY = baseOriginY + shakeY + Math.round(this.recoilY * s);

    const minX = Math.max(0, Math.floor(-offX / pxPerTile) - 1);
    const maxX = Math.min(core.width - 1, Math.ceil((w - offX) / pxPerTile) + 1);
    const minY = Math.max(0, Math.floor(-offY / pxPerTile) - 1);
    const maxY = Math.min(core.height - 1, Math.ceil((h - offY) / pxPerTile) + 1);

    if (!rt.paused) {
      this.updateAmbientParticles(core, minX, maxX, minY, maxY, dt);
      this.townLife.update(dt, rt.elapsed, core.floor);
    }

    const tAnim = rt.elapsed;
    const waterFrame = Math.floor(tAnim * 2.6) % 3;
    const torchFrame = Math.floor(tAnim * 5.4) % 2;
    const breathe = Math.sin(tAnim * 2.6) > 0 ? Math.max(1, Math.round(s)) : 0;
    const sway = Math.round(Math.sin(tAnim * 1.4) * s * 0.8);
    const senseActive = rt.player.observeActiveTimer > 0;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0c0b10';
    ctx.fillRect(0, 0, w, h);

    // -------------------------------------------------------------------------
    // PASS 1: World Floor, Walls, Decor, Traps, Pools, Oil/Fire, Loot Bags
    // -------------------------------------------------------------------------
    const glowingWindows: Array<{ wx: number; wy: number }> = [];

    for (let y = minY; y <= maxY; y++) {
      const row = core.tiles[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const t = row[x];
        if (!t || (t.fog === 0 && !(core.currentSector === 'village' && t.sector === 'village'))) continue;

        const px = x * pxPerTile + offX;
        const py = y * pxPerTile + offY;
        const north = core.tiles[y - 1]?.[x];
        const south = core.tiles[y + 1]?.[x];
        const west = core.tiles[y]?.[x - 1];
        const east = core.tiles[y]?.[x + 1];

        if (isDungeonWall(t.kind)) {
          const southOpen = !south || !isDungeonWall(south.kind);
          if (southOpen) {
            const hideSecretWall =
              (core.floor === 3 || core.floor === 4 || core.floor === 5) &&
              t.kind === 'secret_wall' &&
              !t.inspected &&
              !senseActive;
            const key =
              t.kind === 'wall' || hideSecretWall ? `wall_face_${t.variant % 4}` : `${t.kind}_face`;
            const img = assets.get(key) ?? assets.get('wall_face');
            ctx.imageSmoothingEnabled = false;
            if (img) ctx.drawImage(img, px, py, pxPerTile, pxPerTile);

            // Crisp stone cornice linking adjacent south-facing walls with capped exposed corners
            const westWall = west && isDungeonWall(west.kind);
            const eastWall = east && isDungeonWall(east.kind);
            const cap = Math.max(1, Math.round(s));
            ctx.fillStyle = '#53586b';
            ctx.fillRect(px, py - Math.round(4 * s), pxPerTile, Math.max(2, Math.round(2 * s)));
            ctx.fillStyle = '#1b1b24';
            ctx.fillRect(px, py - Math.round(6 * s), pxPerTile, Math.max(2, Math.round(2 * s)));
            if (!westWall) {
              ctx.fillStyle = '#62687e';
              ctx.fillRect(px, py, cap, pxPerTile);
            }
            if (!eastWall) {
              ctx.fillStyle = '#191a24';
              ctx.fillRect(px + pxPerTile - cap, py, cap, pxPerTile);
            }
          } else {
            const topImg = assets.get('wall_top_solid');
            ctx.imageSmoothingEnabled = false;
            if (topImg) ctx.drawImage(topImg, px, py, pxPerTile, pxPerTile);
            else {
              ctx.fillStyle = '#13121a';
              ctx.fillRect(px, py, pxPerTile, pxPerTile);
            }
            const rim = Math.max(2, Math.round(2 * s));
            if (north && north.fog > 0 && !isDungeonWall(north.kind)) {
              ctx.fillStyle = '#484c5a';
              ctx.fillRect(px, py, pxPerTile, rim);
            }
            if (west && west.fog > 0 && !isDungeonWall(west.kind)) {
              ctx.fillStyle = '#3c404e';
              ctx.fillRect(px, py, rim, pxPerTile);
            }
            if (east && east.fog > 0 && !isDungeonWall(east.kind)) {
              ctx.fillStyle = '#2a2d36';
              ctx.fillRect(px + pxPerTile - rim, py, rim, pxPerTile);
            }
          }

          // Observe/Sense highlights hidden secret walls!
          if (t.kind === 'secret_wall' && (senseActive || t.inspected)) {
            const sp = 0.45 + Math.sin(tAnim * 6 + x + y) * 0.25;
            ctx.save();
            ctx.strokeStyle = `rgba(124, 240, 228, ${sp.toFixed(2)})`;
            ctx.lineWidth = Math.max(2, Math.round(1.6 * s));
            ctx.setLineDash([Math.round(4 * s), Math.round(3 * s)]);
            ctx.strokeRect(px + 2, py + 2, pxPerTile - 4, pxPerTile - 4);
            ctx.setLineDash([]);
            ctx.restore();
          }
          continue;
        }

        if (t.kind === 'house_wall') {
          const southIsHouse = south?.kind === 'house_wall';
          const northIsHouse = north?.kind === 'house_wall';
          const westIsHouse = west?.kind === 'house_wall';
          const eastIsHouse = east?.kind === 'house_wall';
          ctx.imageSmoothingEnabled = false;
          if (southIsHouse) {
            const rImg = assets.get(`house_roof_${(x + y) % 3}`) ?? assets.get('house_roof_0');
            if (rImg) ctx.drawImage(rImg, px, py, pxPerTile, pxPerTile);
            if (!northIsHouse) {
              // Warm timber roof ridge highlight & dark seam
              ctx.fillStyle = '#b47856';
              ctx.fillRect(px, py, pxPerTile, Math.max(2, Math.round(2 * s)));
              ctx.fillStyle = '#311914';
              ctx.fillRect(px, py + Math.max(2, Math.round(2 * s)), pxPerTile, Math.max(1, Math.round(s)));
            }
            const trimW = Math.max(2, Math.round(2.5 * s));
            if (!westIsHouse) {
              ctx.fillStyle = '#2a1a14';
              ctx.fillRect(px, py, trimW, pxPerTile);
              ctx.fillStyle = '#5c3824';
              ctx.fillRect(px + Math.round(s), py, Math.max(1, Math.round(s)), pxPerTile);
            }
            if (!eastIsHouse) {
              ctx.fillStyle = '#221410';
              ctx.fillRect(px + pxPerTile - trimW, py, trimW, pxPerTile);
              ctx.fillStyle = '#472a1c';
              ctx.fillRect(px + pxPerTile - trimW, py, Math.max(1, Math.round(s)), pxPerTile);
            }
          } else {
            let leftX = x;
            while (core.tiles[y]?.[leftX - 1]?.kind === 'house_wall') leftX--;
            let rightX = x;
            while (core.tiles[y]?.[rightX + 1]?.kind === 'house_wall') rightX++;
            const span = rightX - leftX + 1;
            const localIdx = x - leftX;
            let facadeKey = 'house_wall_plaster';
            if (span >= 4) {
              const mid = Math.floor(span / 2);
              if (localIdx === mid) facadeKey = 'house_wall_door';
              else if (localIdx === 1 || localIdx === span - 2) facadeKey = 'house_wall_window';
            } else if (span === 3) {
              if (localIdx === 1) facadeKey = 'house_wall_door';
              else if (localIdx === 2) facadeKey = 'house_wall_window';
            } else if (localIdx === 0) {
              facadeKey = 'house_wall_window';
            }
            const fImg = assets.get(facadeKey) ?? assets.get('house_wall_plaster');
            if (fImg) ctx.drawImage(fImg, px, py, pxPerTile, pxPerTile);
            if (facadeKey === 'house_wall_window') {
              glowingWindows.push({ wx: x + 0.5, wy: y + 0.44 });
            } else if (facadeKey === 'house_wall_door') {
              glowingWindows.push({ wx: x + 0.8, wy: y + 0.46 });
            }
            // Timber corner posts grounding cottage edges
            const postW = Math.max(2, Math.round(2.5 * s));
            if (!westIsHouse) {
              ctx.fillStyle = '#2d1e16';
              ctx.fillRect(px, py, postW, pxPerTile);
            }
            if (!eastIsHouse) {
              ctx.fillStyle = '#231712';
              ctx.fillRect(px + pxPerTile - postW, py, postW, pxPerTile);
            }
            // Soft overhanging roof-eave drop shadow onto plaster facade
            ctx.fillStyle = 'rgba(16, 11, 10, 0.42)';
            ctx.fillRect(px, py, pxPerTile, Math.round(6 * s));
            ctx.fillStyle = 'rgba(16, 11, 10, 0.18)';
            ctx.fillRect(px, py + Math.round(6 * s), pxPerTile, Math.round(3 * s));
            // Stone foundation lip grounded flush against meadow/cobble
            ctx.fillStyle = 'rgba(18, 15, 16, 0.52)';
            ctx.fillRect(px, py + pxPerTile - Math.max(1, Math.round(1.5 * s)), pxPerTile, Math.max(1, Math.round(1.5 * s)));
          }
          continue;
        }

        // Base ground texture selection
        let key = `stone_${t.variant % 4}`;
        let propKey: string | null = null;

        if (t.kind === 'stone_floor') key = `stone_${t.variant % 4}`;
        else if (t.kind === 'moss_floor') key = `moss_${t.variant % 4}`;
        else if (t.kind === 'warren_floor') key = `warren_${t.variant % 4}`;
        else if (t.kind === 'mine_floor') key = `mine_floor_${t.variant % 4}`;
        else if (t.kind === 'ash_floor') key = `ash_floor_${t.variant % 4}`;
        else if (t.kind === 'crypt_floor') key = `crypt_floor_${t.variant % 4}`;
        else if (t.kind === 'obsidian_floor') key = `obsidian_floor_${t.variant % 2}`;
        else if (t.kind === 'basalt_floor') key = `basalt_floor_${t.variant % 4}`;
        else if (t.kind === 'iron_grate_floor') key = `iron_grate_floor_${t.variant % 2}`;
        else if (t.kind === 'carpet_crimson') key = 'carpet_crimson';
        else if (t.kind === 'miasma_tile') {
          key = `mine_floor_${t.variant % 4}`;
          propKey = 'miasma_tile';
        } else if (t.kind === 'choking_ash') {
          key = `ash_floor_${t.variant % 4}`;
          propKey = 'choking_ash';
        } else if (t.kind === 'ember_bed') {
          key = 'ember_bed';
        } else if (t.kind === 'smoke_cloud') {
          key = `basalt_floor_${t.variant % 4}`;
          propKey = 'smoke_cloud';
        } else if (t.kind === 'plague_pool') {
          key = `obsidian_floor_${t.variant % 2}`;
          propKey = 'plague_pool';
        } else if (t.kind === 'arcane_rune_floor') {
          key =
            t.sector === 'f2_boss_sanctum' || t.sector === 'lakiratas_altar' || t.sector === 'f2_secret_vault'
              ? `obsidian_floor_${t.variant % 2}`
              : `crypt_floor_${t.variant % 4}`;
          propKey = 'arcane_rune_floor';
        } else if (t.kind === 'grass') key = `grass_${(x * 3 + y * 5 + t.variant) % 4}`;
        else if (t.kind === 'cobble') key = `cobble_${(x * 5 + y * 3 + t.variant) % 4}`;
        else if (t.kind === 'dirt_path') key = `dirt_path_${(x * 7 + y * 11 + t.variant) % 4}`;
        else if (t.kind === 'sand') key = `sand_${t.variant % 2}`;
        else if (t.kind === 'water_shallow') key = `water_shallow_${waterFrame}`;
        else if (t.kind === 'water_deep') key = `water_deep_${waterFrame}`;
        else {
          const deeperBase = getSectorBaseFloorKey(t.sector, t.variant);
          if (t.sector === 'village') {
            if (t.kind === 'tree' || t.kind === 'bush' || t.kind === 'fence') {
              key = `grass_${(x + y) % 4}`;
            } else if (t.kind === 'cave_mouth') {
              key = `dirt_path_${t.variant % 4}`;
            } else if (t.kind === 'lantern' || t.kind === 'board_post' || t.kind === 'well') {
              const nbs = [north, south, west, east];
              const dirtCount = nbs.filter((n) => n?.kind === 'dirt_path').length;
              const cobbleCount = nbs.filter((n) => n?.kind === 'cobble').length;
              const grassCount = nbs.filter((n) => n?.kind === 'grass' || n?.kind === 'tree' || n?.kind === 'bush').length;
              if (cobbleCount >= dirtCount && cobbleCount >= grassCount) key = `cobble_${t.variant % 4}`;
              else if (dirtCount >= grassCount) key = `dirt_path_${t.variant % 4}`;
              else key = `grass_${t.variant % 4}`;
            } else {
              key = `cobble_${t.variant % 4}`;
            }
          } else if (t.sector === 'deep_warrens') {
            key = `warren_${t.variant % 4}`;
          } else if (deeperBase) {
            key = deeperBase;
          } else {
            key = `stone_${t.variant % 4}`;
          }

          if (!TALL_PROP_KINDS.has(t.kind)) {
            if (t.kind === 'bush') propKey = `bush_${t.variant % 2}`;
            else if (t.kind === 'spike_trap') {
              const trapRt = rt.traps[`${x},${y}`];
              propKey = t.trapTriggered || trapRt?.phase === 'active' ? 'spike_trap_armed' : 'spike_trap';
            } else {
              propKey = t.kind;
            }
          }
        }

        const floorImg = assets.get(key);
        ctx.imageSmoothingEnabled = false;
        if (floorImg) ctx.drawImage(floorImg, px, py, pxPerTile, pxPerTile);

        // Organic ground edge blending (grass tufts, curved blades & stone/soil dust bevels)
        const isCobbleTile = t.kind === 'cobble' || (t.sector === 'village' && key.startsWith('cobble'));
        const isDirtTile = t.kind === 'dirt_path' || (t.sector === 'village' && key.startsWith('dirt_path'));
        if (isPathOrStone(t.kind) || isCobbleTile || isDirtTile) {
          this.drawGroundEdgeBlending(ctx, x, y, px, py, pxPerTile, s, isCobbleTile, isDirtTile, north, south, west, east);
        }

        if (t.kind === 'water_shallow' || t.kind === 'water_deep') {
          const isWaterNb = (nb: typeof north) => nb?.kind === 'water_shallow' || nb?.kind === 'water_deep';
          const nLand = !isWaterNb(north);
          const sLand = !isWaterNb(south);
          const wLand = !isWaterNb(west);
          const eLand = !isWaterNb(east);
          const isGrassEdge = (nb: typeof north) => nb?.kind === 'grass' || nb?.kind === 'bush' || nb?.kind === 'tree';

          if (t.kind === 'water_shallow' && (nLand || sLand || wLand || eLand)) {
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            const bank = 6 * s;
            const wave = Math.sin(tAnim * 2.8 + x * 1.1 + y * 0.9) * 1.2 * s;
            const grassTone = (nb: typeof north) => (isGrassEdge(nb) ? '#2f4929' : '#52493d');
            const soilTone = 'rgba(26, 28, 22, 0.56)';
            const foamTone = `rgba(178, 255, 245, ${(0.38 + Math.sin(tAnim * 3.1 + x + y) * 0.14).toFixed(2)})`;

            const drawOrganicEdge = (
              side: 'n' | 's' | 'w' | 'e',
              nb: typeof north
            ) => {
              const gCol = grassTone(nb);
              if (side === 'n') {
                ctx.fillStyle = gCol;
                ctx.fillRect(px, py, pxPerTile, bank * 0.65);
                for (let i = 0; i < 4; i++) {
                  const rx = px + (i + 0.5) * (pxPerTile / 4);
                  const ry = py + bank * 0.58 + ((x * 7 + i * 5) % 3) * 0.9 * s;
                  ctx.beginPath();
                  ctx.ellipse(rx, ry, 5.2 * s, 2.8 * s, 0, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.fillStyle = soilTone;
                ctx.fillRect(px, py + bank * 0.55, pxPerTile, 2.2 * s);
                ctx.strokeStyle = foamTone;
                ctx.lineWidth = Math.max(1.2, 1.3 * s);
                ctx.beginPath();
                ctx.moveTo(px, py + bank + 1.5 * s + wave);
                ctx.quadraticCurveTo(px + pxPerTile * 0.5, py + bank + 3.4 * s - wave, px + pxPerTile, py + bank + 1.5 * s + wave);
                ctx.stroke();
              } else if (side === 's') {
                ctx.fillStyle = gCol;
                ctx.fillRect(px, py + pxPerTile - bank * 0.65, pxPerTile, bank * 0.65);
                for (let i = 0; i < 4; i++) {
                  const rx = px + (i + 0.5) * (pxPerTile / 4);
                  const ry = py + pxPerTile - bank * 0.58 - ((x * 5 + i * 7) % 3) * 0.8 * s;
                  ctx.beginPath();
                  ctx.ellipse(rx, ry, 5.0 * s, 2.6 * s, 0, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.fillStyle = soilTone;
                ctx.fillRect(px, py + pxPerTile - bank * 0.55 - 2.2 * s, pxPerTile, 2.2 * s);
                ctx.strokeStyle = foamTone;
                ctx.lineWidth = Math.max(1.2, 1.2 * s);
                ctx.beginPath();
                ctx.moveTo(px, py + pxPerTile - bank - wave);
                ctx.quadraticCurveTo(
                  px + pxPerTile * 0.5,
                  py + pxPerTile - bank - 2.2 * s + wave,
                  px + pxPerTile,
                  py + pxPerTile - bank - wave
                );
                ctx.stroke();
              } else if (side === 'w') {
                ctx.fillStyle = gCol;
                ctx.fillRect(px, py, bank * 0.65, pxPerTile);
                for (let i = 0; i < 4; i++) {
                  const rx = px + bank * 0.58 + ((y * 5 + i * 3) % 3) * 0.9 * s;
                  const ry = py + (i + 0.5) * (pxPerTile / 4);
                  ctx.beginPath();
                  ctx.ellipse(rx, ry, 2.8 * s, 5.0 * s, 0, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.fillStyle = soilTone;
                ctx.fillRect(px + bank * 0.55, py, 2.2 * s, pxPerTile);
                ctx.strokeStyle = foamTone;
                ctx.lineWidth = Math.max(1.2, 1.2 * s);
                ctx.beginPath();
                ctx.moveTo(px + bank + 1.2 * s + wave, py);
                ctx.quadraticCurveTo(px + bank + 3 * s - wave, py + pxPerTile * 0.5, px + bank + 1.2 * s + wave, py + pxPerTile);
                ctx.stroke();
              } else {
                ctx.fillStyle = gCol;
                ctx.fillRect(px + pxPerTile - bank * 0.65, py, bank * 0.65, pxPerTile);
                for (let i = 0; i < 4; i++) {
                  const rx = px + pxPerTile - bank * 0.58 - ((y * 7 + i * 3) % 3) * 0.9 * s;
                  const ry = py + (i + 0.5) * (pxPerTile / 4);
                  ctx.beginPath();
                  ctx.ellipse(rx, ry, 2.8 * s, 5.0 * s, 0, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.fillStyle = soilTone;
                ctx.fillRect(px + pxPerTile - bank * 0.55 - 2.2 * s, py, 2.2 * s, pxPerTile);
                ctx.strokeStyle = foamTone;
                ctx.lineWidth = Math.max(1.2, 1.2 * s);
                ctx.beginPath();
                ctx.moveTo(px + pxPerTile - bank - wave, py);
                ctx.quadraticCurveTo(
                  px + pxPerTile - bank - 2.4 * s + wave,
                  py + pxPerTile * 0.5,
                  px + pxPerTile - bank - wave,
                  py + pxPerTile
                );
                ctx.stroke();
              }
            };

            if (nLand) drawOrganicEdge('n', north);
            if (sLand) drawOrganicEdge('s', south);
            if (wLand) drawOrganicEdge('w', west);
            if (eLand) drawOrganicEdge('e', east);

            // Soft mossy rounded corner patches to break harsh rectangular pond corners
            const cR = 7.5 * s;
            if (nLand && wLand) {
              ctx.fillStyle = grassTone(north);
              ctx.beginPath();
              ctx.arc(px + 2 * s, py + 2 * s, cR, 0, Math.PI * 2);
              ctx.fill();
            }
            if (nLand && eLand) {
              ctx.fillStyle = grassTone(north);
              ctx.beginPath();
              ctx.arc(px + pxPerTile - 2 * s, py + 2 * s, cR, 0, Math.PI * 2);
              ctx.fill();
            }
            if (sLand && wLand) {
              ctx.fillStyle = grassTone(south);
              ctx.beginPath();
              ctx.arc(px + 2 * s, py + pxPerTile - 2 * s, cR, 0, Math.PI * 2);
              ctx.fill();
            }
            if (sLand && eLand) {
              ctx.fillStyle = grassTone(south);
              ctx.beginPath();
              ctx.arc(px + pxPerTile - 2 * s, py + pxPerTile - 2 * s, cR, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          } else if (t.kind === 'water_deep') {
            // Soft depth halo & gentle concentric shimmering dive ripple
            const cx = px + pxPerTile * 0.5;
            const cy = py + pxPerTile * 0.5;
            const ph = (tAnim * 0.6 + x * 0.25) % 1;
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            const dGrad = ctx.createRadialGradient(cx, cy, 2 * s, cx, cy, pxPerTile * 0.72);
            dGrad.addColorStop(0, 'rgba(10, 42, 62, 0.34)');
            dGrad.addColorStop(1, 'rgba(10, 42, 62, 0)');
            ctx.fillStyle = dGrad;
            ctx.fillRect(px, py, pxPerTile, pxPerTile);
            ctx.strokeStyle = `rgba(148, 255, 246, ${(Math.sin(ph * Math.PI) * 0.45).toFixed(2)})`;
            ctx.lineWidth = Math.max(1.2, 1.1 * s);
            ctx.beginPath();
            ctx.ellipse(cx, cy, (4 + ph * 11) * s, (2.6 + ph * 6.8) * s, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Grounded AO cast shadows from north/west/east walls & cottages
        if (north && isWallLike(north.kind)) {
          ctx.fillStyle = 'rgba(10, 9, 16, 0.36)';
          ctx.fillRect(px, py, pxPerTile, Math.round(6 * s));
          ctx.fillStyle = 'rgba(10, 9, 16, 0.14)';
          ctx.fillRect(px, py + Math.round(6 * s), pxPerTile, Math.round(4 * s));
        }
        if (west && isWallLike(west.kind)) {
          ctx.fillStyle = 'rgba(10, 9, 16, 0.20)';
          ctx.fillRect(px, py, Math.round(4.5 * s), pxPerTile);
        }
        if (east && east.kind === 'house_wall') {
          ctx.fillStyle = 'rgba(10, 9, 16, 0.14)';
          ctx.fillRect(px + pxPerTile - Math.round(3 * s), py, Math.round(3 * s), pxPerTile);
        }

        if (t.decor) {
          if (t.decor === 'barrel') {
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.fillStyle = 'rgba(10, 9, 14, 0.44)';
            ctx.beginPath();
            ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile - 4 * s, 8.5 * s, 3.2 * s, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          const dImg = assets.get(`decor_${t.decor}`);
          ctx.imageSmoothingEnabled = false;
          if (dImg) ctx.drawImage(dImg, px, py, pxPerTile, pxPerTile);
        }

        const isTrap = TRAP_TILE_KINDS.has(t.kind);
        const trapRt: RtTrapRuntime | undefined = isTrap ? rt.traps[`${x},${y}`] : undefined;

        if (propKey) {
          // Grounded contact shadow beneath Floor 1 solid & floor props
          if (
            propKey === 'pillar' ||
            propKey === 'well' ||
            propKey === 'crate' ||
            propKey === 'oil_barrel' ||
            propKey === 'chest_closed' ||
            propKey === 'chest_open' ||
            propKey === 'lever_off' ||
            propKey === 'lever_on' ||
            propKey === 'board_post' ||
            propKey === 'rubble' ||
            propKey === 'goblin_barricade' ||
            propKey === 'anvil' ||
            propKey === 'brazier_lit' ||
            propKey === 'brazier_unlit' ||
            propKey === 'altar_lakiratas' ||
            propKey === 'altar_balthazar' ||
            propKey.startsWith('bush_')
          ) {
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            const shW =
              propKey === 'well'
                ? 13.0
                : propKey.startsWith('bush_')
                  ? 12.5
                  : propKey === 'rubble'
                    ? 11.5
                    : propKey === 'board_post'
                      ? 9.5
                      : propKey.startsWith('lever_')
                        ? 6.5
                        : 10.5;
            const shH = propKey === 'well' ? 4.4 : propKey.startsWith('bush_') ? 4.4 : propKey === 'board_post' ? 3.2 : 3.6;
            const shOffY = propKey === 'well' ? 2.6 : propKey === 'board_post' ? 2.2 : 3.6;
            ctx.fillStyle = 'rgba(10, 9, 14, 0.48)';
            ctx.beginPath();
            ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile - shOffY * s, shW * s, shH * s, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          const isDoor =
            propKey === 'door_wood' ||
            propKey === 'door_iron' ||
            propKey === 'door_shortcut' ||
            propKey === 'door_boss';

          if (isDoor && t.walkable) {
            // Open door: weathered archway threshold + swung-open leaf tucked cleanly on left/top jamb
            const isBossDoor = propKey === 'door_boss';
            const frameCol = isBossDoor ? '#542126' : propKey === 'door_wood' ? '#523826' : '#3a404c';
            const leafCol = isBossDoor ? '#7a252d' : propKey === 'door_wood' ? '#6d472c' : '#4a5260';
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.fillStyle = 'rgba(10, 9, 14, 0.32)';
            ctx.fillRect(px, py, pxPerTile, 3 * s);
            ctx.fillStyle = frameCol;
            ctx.fillRect(px, py, 3 * s, pxPerTile);
            ctx.fillRect(px + pxPerTile - 3 * s, py, 3 * s, pxPerTile);
            ctx.fillStyle = '#18141c';
            ctx.fillRect(px + 3 * s, py, pxPerTile - 6 * s, 2 * s);
            // Swung-open door leaf pinned snugly along the left jamb
            ctx.fillStyle = leafCol;
            ctx.fillRect(px + 2 * s, py + 2 * s, 4.5 * s, pxPerTile - 6 * s);
            ctx.fillStyle = isBossDoor ? '#f7d469' : '#8b8478';
            ctx.fillRect(px + 5 * s, py + pxPerTile * 0.45, 1.5 * s, 2.5 * s);
            ctx.restore();
          } else {
            const pImg = assets.get(propKey);
            if (pImg) {
              ctx.imageSmoothingEnabled = false;
              if (isTrap && t.trapDisarmed) {
                ctx.save();
                ctx.globalAlpha = 0.42;
                ctx.drawImage(pImg, px, py, pxPerTile, pxPerTile);
                ctx.restore();
              } else if (propKey.startsWith('bush_')) {
                const bushSway = Math.sin(tAnim * 1.9 + x * 1.3 + y * 0.7) * 0.045;
                ctx.save();
                ctx.translate(px + pxPerTile * 0.5, py + pxPerTile - 2 * s);
                ctx.transform(1, 0, bushSway, 1, 0, 0);
                ctx.drawImage(pImg, -pxPerTile * 0.5, -pxPerTile + 2 * s, pxPerTile, pxPerTile);
                ctx.restore();
              } else {
                ctx.drawImage(pImg, px, py, pxPerTile, pxPerTile);
              }
            }
            if (isDoor && propKey === 'door_boss') {
              const bp = 0.16 + Math.sin(tAnim * 3.6 + y) * 0.08;
              ctx.save();
              ctx.imageSmoothingEnabled = true;
              ctx.fillStyle = `rgba(235, 59, 73, ${bp.toFixed(2)})`;
              ctx.fillRect(px, py, pxPerTile, pxPerTile);
              ctx.strokeStyle = `rgba(255, 130, 120, ${(bp * 2.1).toFixed(2)})`;
              ctx.lineWidth = Math.max(1.5, 1.2 * s);
              ctx.strokeRect(px + 2, py + 2, pxPerTile - 4, pxPerTile - 4);
              ctx.restore();
            } else if (propKey === 'cave_mouth') {
              ctx.save();
              ctx.imageSmoothingEnabled = true;
              const cg = ctx.createRadialGradient(
                px + pxPerTile * 0.5,
                py + pxPerTile * 0.55,
                2 * s,
                px + pxPerTile * 0.5,
                py + pxPerTile * 0.55,
                pxPerTile * 0.62
              );
              cg.addColorStop(0, 'rgba(6, 5, 12, 0.45)');
              cg.addColorStop(1, 'rgba(6, 5, 12, 0)');
              ctx.fillStyle = cg;
              ctx.fillRect(px, py, pxPerTile, pxPerTile);
              ctx.restore();
            } else if (propKey === 'stairs_down') {
              const sp = 0.16 + Math.sin(tAnim * 2.9) * 0.08;
              ctx.save();
              ctx.imageSmoothingEnabled = true;
              const sg = ctx.createRadialGradient(
                px + pxPerTile * 0.5,
                py + pxPerTile * 0.5,
                2 * s,
                px + pxPerTile * 0.5,
                py + pxPerTile * 0.5,
                pxPerTile * 0.65
              );
              sg.addColorStop(0, `rgba(124, 240, 228, ${(sp * 1.4).toFixed(2)})`);
              sg.addColorStop(1, 'rgba(124, 240, 228, 0)');
              ctx.fillStyle = sg;
              ctx.fillRect(px, py, pxPerTile, pxPerTile);
              ctx.restore();
            }
          }
        }

        // Special animated tile overlays
        this.drawAnimatedTileOverlay(ctx, t.kind, x, y, px, py, pxPerTile, s, tAnim, t.hp);

        // Trap runtime feedback (disarmed check / warning flash / active burst / sense outline)
        if (isTrap) {
          this.drawTrapOverlay(ctx, t.kind, !!t.trapDisarmed, !!t.inspected, trapRt, px, py, pxPerTile, s, tAnim, senseActive);
        }

        // Oil slick overlay (dark iridescent oil)
        if (t.oil) {
          const shimmer = 0.25 + Math.sin(tAnim * 2.8 + x * 1.1 + y * 0.7) * 0.12;
          ctx.fillStyle = 'rgba(10, 9, 15, 0.78)';
          ctx.beginPath();
          ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile * 0.52, pxPerTile * 0.44, pxPerTile * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(116, 86, 178, ${shimmer.toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(
            px + pxPerTile * (0.4 + Math.sin(tAnim * 1.5 + x) * 0.04),
            py + pxPerTile * 0.45,
            pxPerTile * 0.22,
            pxPerTile * 0.1,
            -0.35,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.fillStyle = `rgba(62, 168, 172, ${(shimmer * 0.65).toFixed(3)})`;
          ctx.fillRect(px + Math.round(16 * s), py + Math.round(19 * s), Math.round(6 * s), Math.round(2 * s));
        }

        // Fire tile overlay (flickering orange-gold fire)
        if (t.fireTurns > 0) {
          const flick = Math.sin(tAnim * 14 + x * 2.3 + y * 1.7);
          const pad = Math.round(4 * s);
          const fh = Math.round((16 + flick * 4) * s);
          ctx.fillStyle = 'rgba(235, 68, 36, 0.62)';
          ctx.fillRect(px + pad, py + pxPerTile - pad - fh, pxPerTile - pad * 2, fh);
          ctx.fillStyle = 'rgba(255, 198, 72, 0.78)';
          ctx.fillRect(
            px + Math.round(9 * s),
            py + pxPerTile - pad - Math.round((10 - flick * 3) * s),
            pxPerTile - Math.round(18 * s),
            Math.round((10 - flick * 3) * s)
          );
        }

        // Blood decals
        if (t.blood > 0) {
          const bImg = assets.get(`blood_${Math.min(3, t.blood)}`);
          if (bImg) ctx.drawImage(bImg, px, py, pxPerTile, pxPerTile);
        }

        // Pressure plate arrow line-of-fire hint when inspected or Observe active
        if (t.kind === 'pressure_plate' && (t.inspected || senseActive) && t.fog === 2 && !core.trapCorridor.disabled) {
          ctx.save();
          ctx.strokeStyle = 'rgba(235, 59, 73, 0.58)';
          ctx.lineWidth = Math.max(1.5, s);
          ctx.setLineDash([Math.round(4 * s), Math.round(4 * s)]);
          ctx.beginPath();
          ctx.moveTo(px - pxPerTile, py + pxPerTile * 0.5);
          ctx.lineTo(px + pxPerTile * 2, py + pxPerTile * 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Explored note / epitaph floor glint
        if (t.noteText) {
          const isEpitaph = t.noteTitle === 'След прошлой попытки';
          const pulse = 0.65 + Math.sin(tAnim * 3.2 + x + y) * 0.25;
          const cx = px + pxPerTile * 0.5;
          const cy = py + pxPerTile * 0.5;
          ctx.save();
          ctx.globalAlpha = t.fog === 2 ? pulse : pulse * 0.45;
          if (isEpitaph) {
            ctx.fillStyle = '#c9444c';
            ctx.fillRect(cx - 2 * s, cy - 4 * s, 1.8 * s, 7.5 * s);
            ctx.fillRect(cx - 4.2 * s, cy + 0.8 * s, 6.2 * s, 1.8 * s);
          } else {
            ctx.fillStyle = '#e8d7ad';
            ctx.fillRect(cx - 3.8 * s, cy - 2.6 * s, 7.6 * s, 5.2 * s);
            ctx.fillStyle = '#8b6f42';
            ctx.fillRect(cx - 2.6 * s, cy - 1 * s, 5.2 * s, 1.1 * s);
            ctx.fillRect(cx - 2.6 * s, cy + 0.8 * s, 4 * s, 1.1 * s);
          }
          ctx.restore();
        }
      }
    }

    // Dynamic hazard pools (rt.pools: oil, fire, toxic poison spit!)
    for (const pool of rt.pools) {
      const ptx = Math.floor(pool.x);
      const pty = Math.floor(pool.y);
      const tile = core.tiles[pty]?.[ptx];
      if (!tile || tile.fog === 0) continue;
      this.drawHazardPool(ctx, pool, offX, offY, pxPerTile, s, tAnim);
    }

    // Dropped loot bags with gentle bob + soft gold/cyan shimmer ring
    for (const drop of core.lootDrops) {
      const dtile = core.tiles[drop.y]?.[drop.x];
      if (!dtile || dtile.fog === 0) continue;
      const cx = (drop.x + 0.5) * pxPerTile + offX;
      const cy = (drop.y + 0.56) * pxPerTile + offY;
      const isVisible = dtile.fog === 2;
      const bob = Math.sin(tAnim * 4.2 + drop.x * 1.7 + drop.y) * 2.2 * s;
      const hasRare = drop.items.length > 0;

      ctx.save();
      ctx.globalAlpha = isVisible ? 1 : 0.45;
      // Soft gold/cyan shimmer ring
      const ringPulse = 0.5 + Math.sin(tAnim * 5.2 + drop.x) * 0.25;
      ctx.strokeStyle = hasRare
        ? `rgba(247, 212, 105, ${(ringPulse * 0.8).toFixed(2)})`
        : `rgba(124, 240, 228, ${(ringPulse * 0.72).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.2 * s);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 5 * s, (10 + ringPulse * 3) * s, (4.5 + ringPulse) * s, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Contact shadow
      ctx.fillStyle = 'rgba(10, 9, 14, 0.52)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 5 * s, 7 * s, 3 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crisp pixel-styled leather satchel + gold clasp
      const bx = cx - 6 * s;
      const by = cy - 6 * s + bob;
      ctx.fillStyle = '#14121a';
      ctx.fillRect(bx - s, by - s, 14 * s, 12 * s);
      ctx.fillStyle = '#7a4e2a';
      ctx.fillRect(bx, by + 2 * s, 12 * s, 8 * s);
      ctx.fillStyle = '#9e6838';
      ctx.fillRect(bx + s, by + 2 * s, 10 * s, 4 * s);
      ctx.fillStyle = '#5c381c';
      ctx.fillRect(bx + 3 * s, by, 6 * s, 3 * s);
      ctx.fillStyle = hasRare ? '#f7d469' : '#7cf0e4';
      ctx.fillRect(bx + 4.5 * s, by + 4.5 * s, 3 * s, 3 * s);
      ctx.restore();
    }

    // Permanent subtle floor blood / scorch decals (enemy kills & barrel bursts)
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (const d of this.decals) {
      const dtile = core.tiles[Math.floor(d.y)]?.[Math.floor(d.x)];
      if (!dtile || dtile.fog === 0) continue;
      const dx = d.x * pxPerTile + offX;
      const dy = d.y * pxPerTile + offY;
      const rad = d.radius * pxPerTile;
      const vis = dtile.fog === 2 ? d.alpha : d.alpha * 0.48;
      if (d.kind === 'scorch') {
        const sg = ctx.createRadialGradient(dx, dy, rad * 0.12, dx, dy, rad);
        sg.addColorStop(0, `rgba(14, 11, 12, ${(vis * 0.92).toFixed(2)})`);
        sg.addColorStop(0.55, `rgba(42, 26, 20, ${(vis * 0.56).toFixed(2)})`);
        sg.addColorStop(1, 'rgba(14, 11, 12, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.ellipse(dx, dy, rad, rad * 0.78, (d.seed % 3.14), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(92, 18, 28, ${(vis * 0.78).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(dx, dy + 2 * s, rad * 0.86, rad * 0.56, ((d.seed * 1.7) % Math.PI), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(138, 24, 34, ${(vis * 0.52).toFixed(2)})`;
        for (let i = 0; i < 4; i++) {
          const ang = d.seed + i * 1.62;
          const dist = rad * (0.45 + ((Math.sin(d.seed + i * 3.1) + 1) * 0.28));
          ctx.beginPath();
          ctx.ellipse(
            dx + Math.cos(ang) * dist,
            dy + 2 * s + Math.sin(ang) * dist * 0.72,
            Math.max(1.8, (2.2 + (i % 2) * 1.3) * s),
            Math.max(1.3, (1.5 + (i % 2) * 0.8) * s),
            ang,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
    }
    ctx.restore();

    // Expanding dash takeoff / landing dust rings
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (const dr of this.dustRings) {
      const p = 1 - dr.life / Math.max(0.01, dr.maxLife);
      const rx = dr.x * pxPerTile + offX;
      const ry = dr.y * pxPerTile + offY;
      ctx.globalAlpha = Math.max(0, (1 - p) * 0.82);
      ctx.strokeStyle = dr.color;
      ctx.lineWidth = Math.max(1.4, (3.2 - p * 2.2) * s);
      ctx.beginPath();
      ctx.ellipse(rx, ry, dr.radius * pxPerTile, dr.radius * pxPerTile * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // -------------------------------------------------------------------------
    // PASS 2: Ravenswatch Ground Telegraphs (UNDER entities!)
    // -------------------------------------------------------------------------
    ctx.imageSmoothingEnabled = true;
    const sortedTelegraphs = rt.telegraphs
      .filter((tg) => !tg.resolved)
      .slice()
      .sort((a, b) => a.elapsed / Math.max(0.01, a.duration) - b.elapsed / Math.max(0.01, b.duration));

    for (const tg of sortedTelegraphs) {
      const tx = Math.floor(tg.x);
      const ty = Math.floor(tg.y);
      const tgTile = core.tiles[ty]?.[tx];
      const alwaysShow = tg.owner === 'ainshar' || tg.effectTag === 'cave_in';
      if (!alwaysShow && tgTile && tgTile.fog === 0) continue;
      this.drawTelegraph(ctx, tg, offX, offY, pxPerTile, s, tAnim);
    }

    // Local expanding ring ripples (parry, block, pillar stun, observe, barrel burst)
    for (const r of this.ripples) {
      const p = 1 - r.life / r.maxLife;
      const rx = r.x * pxPerTile + offX;
      const ry = r.y * pxPerTile + offY;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - p) * 0.9);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.lineWidth * (1 - p * 0.5) * s * 0.85);
      ctx.beginPath();
      ctx.arc(rx, ry, r.radius * pxPerTile, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Soft memory fog overlay on fog === 1 tiles (before entities/lighting so dim rooms look moody!)
    for (let y = minY; y <= maxY; y++) {
      const row = core.tiles[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const t = row[x];
        if (!t || (t.fog === 0 && !(core.currentSector === 'village' && t.sector === 'village'))) continue;
        const px = x * pxPerTile + offX;
        const py = y * pxPerTile + offY;
        if (t.fog === 1 && !(core.currentSector === 'village' && t.sector === 'village')) {
          ctx.fillStyle = 'rgba(11, 12, 20, 0.60)';
          ctx.fillRect(px, py, pxPerTile, pxPerTile);
        }
        if (core.currentSector === 'village' && t.sector === 'village') continue;
        const edge = Math.round(6 * s);
        if (core.tiles[y - 1]?.[x]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.45)';
          ctx.fillRect(px, py, pxPerTile, edge);
        }
        if (core.tiles[y + 1]?.[x]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.45)';
          ctx.fillRect(px, py + pxPerTile - edge, pxPerTile, edge);
        }
        if (core.tiles[y]?.[x - 1]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.45)';
          ctx.fillRect(px, py, edge, pxPerTile);
        }
        if (core.tiles[y]?.[x + 1]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.45)';
          ctx.fillRect(px + pxPerTile - edge, py, edge, pxPerTile);
        }
      }
    }

    // -------------------------------------------------------------------------
    // PASS 3: Y-Sorted Entities (Tall Props, Torches, NPCs, Enemies, Ghosts, Hero)
    // -------------------------------------------------------------------------
    type DrawItem = { sortY: number; draw: () => void };
    const items: DrawItem[] = [];

    // Tall world props & eaves
    for (let y = minY; y <= maxY; y++) {
      const row = core.tiles[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const t = row[x];
        if (!t || (t.fog === 0 && !(core.currentSector === 'village' && t.sector === 'village'))) continue;
        const px = x * pxPerTile + offX;
        const py = y * pxPerTile + offY;
        const dim = t.fog === 1 && !(core.currentSector === 'village' && t.sector === 'village');

        if (t.kind === 'house_wall' && core.tiles[y + 1]?.[x]?.kind !== 'house_wall') {
          const eave = assets.get('house_roof_eave');
          if (eave) {
            items.push({
              sortY: y - 0.1,
              draw: () => {
                ctx.save();
                ctx.imageSmoothingEnabled = false;
                if (dim) ctx.globalAlpha = 0.55;
                ctx.drawImage(eave, px, py - Math.round(12 * s), pxPerTile, Math.round(16 * s));
                ctx.restore();
              },
            });
          }
        } else if (t.kind === 'tree') {
          items.push({
            sortY: y + 0.65,
            draw: () => {
              ctx.save();
              if (dim) ctx.globalAlpha = 0.55;
              ctx.imageSmoothingEnabled = true;
              ctx.fillStyle = 'rgba(10, 12, 10, 0.36)';
              ctx.beginPath();
              ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile - 4 * s, 17 * s, 7 * s, 0, 0, Math.PI * 2);
              ctx.fill();
              // Tighter trunk-contact shadow so solid obstacle tile bounds read clearly
              ctx.fillStyle = 'rgba(8, 10, 8, 0.52)';
              ctx.beginPath();
              ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile - 4.2 * s, 10.5 * s, 3.8 * s, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.imageSmoothingEnabled = false;
              const tImg = assets.get(`tree_${t.variant % 2}`);
              const dw = Math.round(48 * s);
              const dh = Math.round(64 * s);
              if (tImg) {
                const treeShear = Math.sin(tAnim * 1.35 + x * 0.9 + y * 0.6) * 0.032;
                ctx.save();
                ctx.translate(px + pxPerTile * 0.5, py + pxPerTile - 3 * s);
                ctx.transform(1, 0, treeShear, 1, 0, 0);
                ctx.drawImage(tImg, -dw * 0.5, -dh + 3 * s, dw, dh);
                ctx.restore();
              }
              ctx.restore();
            },
          });
        } else if (t.kind === 'lantern') {
          items.push({
            sortY: y + 0.45,
            draw: () => {
              ctx.save();
              if (dim) ctx.globalAlpha = 0.55;
              ctx.imageSmoothingEnabled = true;
              // Centered strictly under iron pedestal foot (x ≈ 11..20 of 32px sprite)
              ctx.fillStyle = 'rgba(10, 9, 14, 0.48)';
              ctx.beginPath();
              ctx.ellipse(px + 15.5 * s, py + pxPerTile - 2.5 * s, 7.0 * s, 2.7 * s, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.imageSmoothingEnabled = false;
              const lImg = assets.get(`lantern_${torchFrame}`);
              if (lImg) ctx.drawImage(lImg, px, py + pxPerTile - Math.round(48 * s), pxPerTile, Math.round(48 * s));
              ctx.restore();
            },
          });
        } else if (t.kind === 'fence') {
          items.push({
            sortY: y + 0.4,
            draw: () => {
              ctx.save();
              if (dim) ctx.globalAlpha = 0.55;
              const isFenceJoin = (k: TileKind | undefined) => k === 'fence' || k === 'house_wall' || k === 'wall';
              const connW = isFenceJoin(core.tiles[y]?.[x - 1]?.kind);
              const connE = isFenceJoin(core.tiles[y]?.[x + 1]?.kind);
              const connN = isFenceJoin(core.tiles[y - 1]?.[x]?.kind);
              const connS = isFenceJoin(core.tiles[y + 1]?.[x]?.kind);
              const adjH = connW || connE;
              const adjV = connN || connS;

              // Grounded contact shadow beneath rails & post
              ctx.imageSmoothingEnabled = true;
              ctx.fillStyle = 'rgba(10, 12, 10, 0.34)';
              if (adjH) {
                const sx = connW ? px : px + pxPerTile * 0.35;
                const sw = (connW && connE ? 1 : 0.65) * pxPerTile;
                ctx.fillRect(sx, py + pxPerTile - 6 * s, sw, 4 * s);
              }
              if (adjV) {
                const sy = connN ? py : py + pxPerTile * 0.4;
                const sh = (connN && connS ? 1 : 0.6) * pxPerTile;
                ctx.fillRect(px + pxPerTile * 0.34, sy, pxPerTile * 0.32, sh);
              }
              ctx.beginPath();
              ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile - 4 * s, 6.5 * s, 2.5 * s, 0, 0, Math.PI * 2);
              ctx.fill();

              ctx.imageSmoothingEnabled = false;
              const half = pxPerTile * 0.5;
              const fH = assets.get('fence_h');
              const fV = assets.get('fence_v');
              const fP = assets.get('fence_post');

              if (adjH && adjV) {
                // True seamless corner / T-junction: clip half-rails ONLY toward connected neighbors!
                if (fH) {
                  if (connW) {
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(px, py, half + 1, pxPerTile);
                    ctx.clip();
                    ctx.drawImage(fH, px, py, pxPerTile, pxPerTile);
                    ctx.restore();
                  }
                  if (connE) {
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(px + half - 1, py, half + 1, pxPerTile);
                    ctx.clip();
                    ctx.drawImage(fH, px, py, pxPerTile, pxPerTile);
                    ctx.restore();
                  }
                }
                if (fV) {
                  if (connN) {
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(px, py, pxPerTile, half + 1);
                    ctx.clip();
                    ctx.drawImage(fV, px, py, pxPerTile, pxPerTile);
                    ctx.restore();
                  }
                  if (connS) {
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(px, py + half - 1, pxPerTile, half + 1);
                    ctx.clip();
                    ctx.drawImage(fV, px, py, pxPerTile, pxPerTile);
                    ctx.restore();
                  }
                }
                if (fP) ctx.drawImage(fP, px, py, pxPerTile, pxPerTile);
              } else if (adjH) {
                if (fH) ctx.drawImage(fH, px, py, pxPerTile, pxPerTile);
                if (fP && (!connW || !connE)) ctx.drawImage(fP, px, py, pxPerTile, pxPerTile);
              } else if (adjV) {
                if (fV) ctx.drawImage(fV, px, py, pxPerTile, pxPerTile);
                if (fP && (!connN || !connS)) ctx.drawImage(fP, px, py, pxPerTile, pxPerTile);
              } else if (fP) {
                ctx.drawImage(fP, px, py, pxPerTile, pxPerTile);
              }
              ctx.restore();
            },
          });
        } else if (t.kind === 'war_banner' || t.kind === 'dread_totem') {
          items.push({
            sortY: y + 0.55,
            draw: () => {
              ctx.save();
              if (dim) ctx.globalAlpha = 0.55;
              ctx.imageSmoothingEnabled = true;
              ctx.fillStyle = 'rgba(10, 9, 14, 0.42)';
              ctx.beginPath();
              ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile - 3.5 * s, 9 * s, 3.2 * s, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.imageSmoothingEnabled = false;
              const img = assets.get(t.kind);
              if (img) ctx.drawImage(img, px, py - Math.round(10 * s), pxPerTile, pxPerTile + Math.round(10 * s));
              ctx.restore();
            },
          });
        }
      }
    }

    // Wall torches
    for (const l of core.lights) {
      if (l.color === 'torch' && core.tiles[l.y]?.[l.x]?.fog === 2) {
        if (l.x < minX - 1 || l.x > maxX + 1 || l.y < minY - 1 || l.y > maxY + 1) continue;
        items.push({
          sortY: l.y + 0.14,
          draw: () => {
            const tImg = assets.get(`torch_${torchFrame}`);
            if (tImg) {
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(tImg, l.x * pxPerTile + offX, l.y * pxPerTile + offY - Math.round(8 * s), pxPerTile, pxPerTile);
            }
          },
        });
      }
    }

    // NPCs (broken_man, dwarf_king, ainshar, etc.)
    for (const npc of core.npcs) {
      if (!npc.visible) continue;
      if (core.tiles[npc.y]?.[npc.x]?.fog !== 2) continue;
      items.push({
        sortY: npc.y + 0.52,
        draw: () => {
          const px = npc.x * pxPerTile + offX;
          const py = npc.y * pxPerTile + offY;
          const cx = px + pxPerTile * 0.5;
          const isStele = npc.spriteKey === 'stele';

          // Grounded contact shadow
          ctx.fillStyle = 'rgba(11, 10, 14, 0.54)';
          ctx.beginPath();
          ctx.ellipse(cx, py + pxPerTile - 4 * s, 10 * s, 4 * s, 0, 0, Math.PI * 2);
          ctx.fill();

          const img = assets.get(npc.spriteKey);
          const dh = isStele ? pxPerTile : Math.round(48 * s);
          if (img) {
            ctx.imageSmoothingEnabled = false;
            if (isStele) {
              ctx.drawImage(img, px, py + pxPerTile - dh, pxPerTile, dh);
            } else {
              const npcBreath = Math.sin(tAnim * 2.2 + npc.x * 1.7 + npc.y * 0.9);
              const npcScaleY = 1 + npcBreath * 0.022;
              const npcScaleX = 1 - npcBreath * 0.012;
              ctx.save();
              ctx.translate(cx, py + pxPerTile - 2 * s);
              ctx.scale(npcScaleX, npcScaleY);
              ctx.drawImage(img, -pxPerTile * 0.5, -dh + 2 * s, pxPerTile, dh);
              ctx.restore();
            }
          }

          // Suppress floating nameplate and overlapping '!' while the [E] prompt targets this NPC
          const interactFocused =
            !rt.paused &&
            (rt.nearestInteract?.kind === 'npc' || rt.nearestInteract?.kind === 'stele') &&
            (rt.nearestInteract.entityId === npc.id ||
              Math.hypot(rt.nearestInteract.x - (npc.x + 0.5), rt.nearestInteract.y - (npc.y + 0.5)) < 0.8);

          // Quest / interaction indicator
          if (
            !interactFocused &&
            (npc.id === 'ainshar' ||
              (npc.id === 'broken_man' && !npc.flags.gaveGear && !npc.flags.beatPlayer) ||
              (npc.id === 'lost_king_dwarf' && core.floor === 1 && (!core.player.shopUnlocked || core.player.bossDefeated)) ||
              (npc.id === 'captive_blacksmith' && !npc.flags.rescued))
          ) {
            const bob = Math.sin(tAnim * 4.2) * 3 * s;
            ctx.save();
            ctx.font = `700 ${Math.round(8.5 * s)}px "Inter", "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(2.5, 2.2 * s);
            ctx.strokeStyle = '#121018';
            ctx.strokeText('!', cx, py - Math.round(18 * s) + bob);
            ctx.fillStyle = '#f7d469';
            ctx.fillText('!', cx, py - Math.round(18 * s) + bob);
            ctx.restore();
          }

          // Floating name tag when player is nearby (hidden when [E] prompt is active for zero overlap)
          const dist = Math.hypot(npc.x + 0.5 - rt.player.x, npc.y + 0.5 - rt.player.y);
          if (!interactFocused && dist <= 3.8) {
            this.drawNameTag(ctx, cx, py + pxPerTile - dh - Math.round(8 * s), npc.name, s);
          }
        },
      });
    }

    // Hero footstep dust puffs / water ripples synced to stride phase
    if (!rt.paused && rt.player.walking && rt.player.dashTimer <= 0) {
      const footStep = Math.floor(((rt.player.walkPhase % 1) + 1) % 1 * 2);
      if (footStep !== this.prevPlayerFootStep) {
        this.prevPlayerFootStep = footStep;
        const ptx = Math.floor(rt.player.x);
        const pty = Math.floor(rt.player.y);
        const footTile = core.tiles[pty]?.[ptx];
        const side = footStep === 0 ? -0.1 : 0.1;
        if (footTile && (footTile.kind === 'water_shallow' || footTile.kind === 'water_deep')) {
          this.ripples.push({
            x: rt.player.x + side,
            y: rt.player.y + 0.28,
            radius: 0.08,
            maxRadius: 0.52,
            color: 'rgba(176, 250, 240, 0.72)',
            life: 0.36,
            maxLife: 0.36,
            lineWidth: 1.5,
          });
        } else {
          const dustCol =
            footTile?.kind === 'grass' || footTile?.kind === 'moss_floor'
              ? 'rgba(146, 168, 120, 0.55)'
              : 'rgba(196, 182, 162, 0.52)';
          this.sparks.push({
            x: rt.player.x + side,
            y: rt.player.y + 0.3,
            vx: -rt.player.vx * 0.14 + (Math.random() - 0.5) * 0.35,
            vy: -0.25 - Math.random() * 0.2,
            color: dustCol,
            size: 2.6,
            life: 0.26,
            maxLife: 0.26,
          });
        }
      }
    } else if (!rt.player.walking) {
      this.prevPlayerFootStep = -1;
    }

    // Track enemy deaths for tumble collapse animations & permanent floor decals
    const liveIds = new Set<string>();
    const currentAlive = new Map<
      string,
      { x: number; y: number; vx: number; vy: number; spriteKey: string; facingRight: boolean; sizeMult: number; isBoss: boolean; scorched: boolean }
    >();
    for (const e of rt.enemies) {
      if (!e.alive) continue;
      liveIds.add(e.id);
      const sizeMult = e.isBoss
        ? 1.98
        : e.defId === 'alpha_rat'
          ? 1.28
          : e.defId === 'armored_rat'
            ? 1.16
            : e.defId === 'plague_rat' || e.defId === 'mature_rat'
              ? 1.08
              : e.defId === 'big_rat'
                ? 0.96
                : 1.0;

      // Detect fresh hit flash -> wobble training dummy or scatter fur/spark dust on rats
      const prevF = this.prevEnemyFlash.get(e.id) ?? 0;
      if (e.hitFlash > prevF + 0.03 && !rt.paused) {
        if (e.isDummy) {
          const hitDir = e.x >= rt.player.x ? 1 : -1;
          const wob = this.dummyWobble.get(e.id) ?? { vel: 0, angle: 0 };
          wob.vel = hitDir * 7.2;
          this.dummyWobble.set(e.id, wob);
        } else {
          this.spawnSparkBurst(e.x, e.y - 0.1, e.isBoss ? 8 : 4, '#6e5c52', '#c83440', e.isBoss ? 2.6 : 1.9);
        }
      }
      this.prevEnemyFlash.set(e.id, e.hitFlash);

      // Rat / Boss scamper dust puffs & heavy boss stride shock ring
      if (!rt.paused && !e.isDummy && Math.hypot(e.vx, e.vy) > 0.35 && core.tiles[Math.floor(e.y)]?.[Math.floor(e.x)]?.fog === 2) {
        const nextStep = (this.enemyStepTimers.get(e.id) ?? 0) - clamp(dt, 0, 0.1);
        if (nextStep <= 0) {
          this.enemyStepTimers.set(e.id, e.isBoss ? 0.24 : 0.19 + Math.random() * 0.08);
          if (e.isBoss) {
            this.spawnDustRing(e.x, e.y + 0.42, 0.78, 'rgba(182, 166, 146, 0.48)');
          }
          this.sparks.push({
            x: e.x + (Math.random() - 0.5) * 0.24,
            y: e.y + (e.isBoss ? 0.46 : 0.28),
            vx: -e.vx * 0.18 + (Math.random() - 0.5) * 0.4,
            vy: -0.35 - Math.random() * 0.25,
            color: e.defId === 'plague_rat' ? 'rgba(116, 214, 96, 0.52)' : 'rgba(176, 164, 148, 0.48)',
            size: e.isBoss ? 3.2 : 2.1,
            life: 0.28,
            maxLife: 0.28,
          });
        } else {
          this.enemyStepTimers.set(e.id, nextStep);
        }
      }

      if (!e.isDummy) {
        currentAlive.set(e.id, {
          x: e.x,
          y: e.y,
          vx: e.knockVx || e.vx * 0.65,
          vy: e.knockVy || e.vy * 0.65,
          spriteKey: e.spriteKey,
          facingRight: e.facingRight,
          sizeMult,
          isBoss: e.isBoss,
          scorched: e.bombHitsTaken > 0 || e.lastDamagedByFire,
        });
      }
      const etx = Math.floor(e.x);
      const ety = Math.floor(e.y);
      const etile = core.tiles[ety]?.[etx];
      const inFog = !etile || etile.fog !== 2;

      // Hidden enemies ping subtly during Observe/Sense if within ~7 tiles
      if (inFog) {
        if (senseActive && Math.hypot(e.x - rt.player.x, e.y - rt.player.y) <= 7.5 && !e.isDummy) {
          const ringT = (tAnim * 1.4 + e.x * 0.3) % 1;
          items.push({
            sortY: e.y,
            draw: () => {
              const ex = e.x * pxPerTile + offX;
              const ey = e.y * pxPerTile + offY;
              ctx.save();
              ctx.strokeStyle = `rgba(235, 92, 102, ${((1 - ringT) * 0.72).toFixed(2)})`;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(ex, ey, (0.2 + ringT * 0.75) * pxPerTile, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            },
          });
        }
        continue;
      }

      // Update smooth trailing HP ghost bar with brief chunky hold timer
      const prevTrail = this.enemyTrailHp.get(e.id);
      if (prevTrail === undefined || e.hp >= prevTrail) {
        this.enemyTrailHp.set(e.id, e.hp);
        this.enemyTrailHold.delete(e.id);
      } else if (!rt.paused) {
        if (e.hitFlash > 0.08) {
          this.enemyTrailHold.set(e.id, 0.16);
        }
        const hold = Math.max(0, (this.enemyTrailHold.get(e.id) ?? 0) - clamp(dt, 0, 0.1));
        this.enemyTrailHold.set(e.id, hold);
        if (hold <= 0) {
          this.enemyTrailHp.set(e.id, Math.max(e.hp, prevTrail - e.maxHp * Math.min(1, clamp(dt, 0, 0.1) * 1.65)));
        }
      }

      items.push({
        sortY: e.y + 0.05,
        draw: () => this.drawEnemy(ctx, e, offX, offY, pxPerTile, s, tAnim, senseActive),
      });
    }
    // Stamp permanent decals & spawn dramatic tumble/collapse corpse animations on enemy death!
    for (const [id, info] of this.prevAliveEnemies) {
      if (!currentAlive.has(id)) {
        this.stampDecal(info.x, info.y, info.scorched ? 'scorch' : 'blood', info.isBoss);
        if (info.isBoss) {
          this.stampDecal(info.x + 0.45, info.y - 0.25, 'blood', false);
          this.stampDecal(info.x - 0.4, info.y + 0.3, 'blood', false);
          this.spawnDustRing(info.x, info.y + 0.25, 2.2, 'rgba(235, 92, 74, 0.72)');
          this.spawnSparkBurst(info.x, info.y, 20, '#ff7a56', '#7a3438', 4.0);
        } else {
          this.spawnDustRing(info.x, info.y + 0.2, 0.85, 'rgba(210, 194, 174, 0.56)');
          this.spawnSparkBurst(info.x, info.y, 10, '#826e62', '#d94854', 2.4);
        }
        const pushSpeed = Math.hypot(info.vx, info.vy);
        const dirX = pushSpeed > 0.2 ? info.vx / pushSpeed : info.facingRight ? -1 : 1;
        const dirY = pushSpeed > 0.2 ? info.vy / pushSpeed : -0.15;
        this.dyingCorpses.push({
          spriteKey: info.spriteKey,
          x: info.x,
          y: info.y,
          vx: dirX * (info.isBoss ? 1.8 : 2.6),
          vy: dirY * (info.isBoss ? 1.0 : 1.5),
          facingRight: info.facingRight,
          sizeMult: info.sizeMult,
          isBoss: info.isBoss,
          life: info.isBoss ? 0.95 : 0.44,
          maxLife: info.isBoss ? 0.95 : 0.44,
          spinDir: dirX >= 0 ? 1 : -1,
          scorched: info.scorched,
        });
        if (this.dyingCorpses.length > 24) this.dyingCorpses.shift();
        this.enemyStepTimers.delete(id);
        this.prevEnemyFlash.delete(id);
      }
    }
    this.prevAliveEnemies = currentAlive;

    // Render collapsing / fading corpses sorted under living units
    for (const c of this.dyingCorpses) {
      items.push({
        sortY: c.y - 0.12,
        draw: () => this.drawDyingCorpse(ctx, c, offX, offY, pxPerTile, s),
      });
    }
    if (this.enemyTrailHp.size > liveIds.size + 12) {
      for (const id of this.enemyTrailHp.keys()) {
        if (!liveIds.has(id)) {
          this.enemyTrailHp.delete(id);
          this.enemyTrailHold.delete(id);
        }
      }
    }

    // Dash Ghost Afterimages
    for (const g of rt.ghosts) {
      items.push({
        sortY: g.y - 0.04,
        draw: () => {
          const gx = g.x * pxPerTile + offX;
          const gy = g.y * pxPerTile + offY;
          const p = clamp(g.life / Math.max(0.01, g.maxLife), 0, 1);
          const tint = g.tint === 'gold' ? '#f7d469' : g.tint === 'crimson' ? '#eb3b49' : '#7cf0e4';
          const dw = Math.round(pxPerTile * 1.0);
          const dh = Math.round(pxPerTile * 1.5);
          const footY = gy + Math.round(0.36 * pxPerTile);

          // Render hero silhouette to tint canvas, then composite with fade
          const tw = Math.max(1, dw);
          const th = Math.max(1, dh);
          if (this.tintCanvas.width < tw || this.tintCanvas.height < th) {
            this.tintCanvas.width = Math.max(this.tintCanvas.width, tw);
            this.tintCanvas.height = Math.max(this.tintCanvas.height, th);
          }
          const tc = this.tintCtx;
          if (!tc) return;
          tc.clearRect(0, 0, tw, th);
          tc.save();
          tc.imageSmoothingEnabled = false;
          if (!g.facingRight) {
            tc.translate(tw, 0);
            tc.scale(-1, 1);
          }
          drawHeroMapSprite(tc, core.player.appearance, 0, 0, tw, th, false, g.walkPhase, true);
          tc.globalCompositeOperation = 'source-in';
          tc.fillStyle = tint;
          tc.fillRect(0, 0, tw, th);
          tc.restore();

          ctx.save();
          ctx.globalAlpha = p * 0.52;
          ctx.drawImage(this.tintCanvas, 0, 0, tw, th, Math.round(gx - dw * 0.5), Math.round(footY - dh), dw, dh);
          ctx.restore();
        },
      });
    }

    // Living Frontier Town props, stalls, wagon, critters & ambient townsfolk
    this.townLife.collectDrawItems(core, ctx, offX, offY, pxPerTile, s, tAnim, items);

    // Hero
    items.push({
      sortY: rt.player.y + 0.08,
      draw: () => this.drawHero(ctx, rt, offX, offY, pxPerTile, s, tAnim),
    });

    items.sort((a, b) => a.sortY - b.sortY);
    for (const it of items) it.draw();

    // -------------------------------------------------------------------------
    // PASS 4: Slash Smear Arcs, Projectiles & Particles
    // -------------------------------------------------------------------------
    for (const arc of rt.slashArcs) {
      this.drawSlashArc(ctx, arc, offX, offY, pxPerTile, s);
    }

    for (const pr of rt.projectiles) {
      this.drawProjectile(ctx, pr, offX, offY, pxPerTile, s, tAnim);
    }

    // Simulation particles (rt.particles)
    for (const pt of rt.particles) {
      const alpha = clamp(pt.life / Math.max(0.01, pt.maxLife), 0, 1);
      const px = pt.x * pxPerTile + offX;
      const py = pt.y * pxPerTile + offY;
      const sz = Math.max(1.5, pt.size * s);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
      ctx.restore();
    }

    // Local event sparks
    for (const sp of this.sparks) {
      const alpha = clamp(sp.life / Math.max(0.01, sp.maxLife), 0, 1);
      const px = sp.x * pxPerTile + offX;
      const py = sp.y * pxPerTile + offY;
      const sz = sp.size * s;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = sp.color;
      ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
      ctx.restore();
    }

    // -------------------------------------------------------------------------
    // PASS 5: Atmospheric Dark-Medieval Lighting (0.68x offscreen multiply!)
    // -------------------------------------------------------------------------
    this.renderLighting(ctx, rt, offX, offY, pxPerTile, s, w, h, tAnim, glowingWindows);

    // Town drifting leaves, forge sparks, butterflies & tavern notes
    this.townLife.renderOverlayParticles(core, ctx, offX, offY, pxPerTile, s, tAnim);

    // Ambient embers, fireflies, sparkles, wisps (above multiply lightmap so they sparkle!)
    for (const p of this.ambient) {
      if (!p.active) continue;
      const alpha = Math.sin(clamp(p.life / Math.max(0.01, p.maxLife), 0, 1) * Math.PI);
      const px = p.x * pxPerTile + offX;
      const py = p.y * pxPerTile + offY;
      if (p.kind === 'ember') {
        ctx.fillStyle = `rgba(255, 206, 102, ${(alpha * 0.88).toFixed(2)})`;
        ctx.fillRect(px, py, 2 * s, 2 * s);
      } else if (p.kind === 'firefly') {
        ctx.fillStyle = `rgba(245, 226, 140, ${(alpha * 0.62).toFixed(2)})`;
        ctx.fillRect(px, py, 1.8 * s, 1.8 * s);
      } else if (p.kind === 'sparkle') {
        ctx.fillStyle = `rgba(124, 240, 228, ${(alpha * 0.78).toFixed(2)})`;
        ctx.fillRect(px, py, 2 * s, 2 * s);
      } else if (p.kind === 'smoke' || p.kind === 'ash') {
        ctx.fillStyle = p.kind === 'ash' ? `rgba(198, 190, 178, ${(alpha * 0.34).toFixed(2)})` : `rgba(165, 158, 172, ${(alpha * 0.24).toFixed(2)})`;
        ctx.fillRect(px, py, 3 * s, 3 * s);
      } else if (p.kind === 'poison_wisp') {
        ctx.fillStyle = `rgba(118, 228, 96, ${(alpha * 0.68).toFixed(2)})`;
        ctx.fillRect(px, py, 2.2 * s, 2.2 * s);
      }
    }

    // -------------------------------------------------------------------------
    // PASS 6: World-Space Callouts, [E] Interact Prompt, Vignettes & Reticle
    // -------------------------------------------------------------------------
    ctx.imageSmoothingEnabled = true;
    this.drawFloatingTexts(ctx, rt, offX, offY, pxPerTile, s);

    if (rt.nearestInteract && !rt.paused) {
      this.drawInteractPrompt(ctx, rt.nearestInteract, offX, offY, pxPerTile, s, tAnim);
    }

    this.drawVignettes(ctx, rt, w, h, tAnim);

    if (!rt.paused && Number.isFinite(aimScreenX) && Number.isFinite(aimScreenY)) {
      this.drawReticle(ctx, rt, aimScreenX, aimScreenY, offX, offY, pxPerTile, s);
    }
  }

  private drawGroundEdgeBlending(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    px: number,
    py: number,
    pxPerTile: number,
    s: number,
    isCobble: boolean,
    isDirt: boolean,
    north: { kind: TileKind; sector: SectorId } | undefined,
    south: { kind: TileKind; sector: SectorId } | undefined,
    west: { kind: TileKind; sector: SectorId } | undefined,
    east: { kind: TileKind; sector: SectorId } | undefined
  ): void {
    const nGrass = isGrassLikeTile(north);
    const sGrass = isGrassLikeTile(south);
    const wGrass = isGrassLikeTile(west);
    const eGrass = isGrassLikeTile(east);

    const nCobble = isDirt && north?.kind === 'cobble';
    const sCobble = isDirt && south?.kind === 'cobble';
    const wCobble = isDirt && west?.kind === 'cobble';
    const eCobble = isDirt && east?.kind === 'cobble';

    const nDirt = isCobble && north?.kind === 'dirt_path';
    const sDirt = isCobble && south?.kind === 'dirt_path';
    const wDirt = isCobble && west?.kind === 'dirt_path';
    const eDirt = isCobble && east?.kind === 'dirt_path';

    if (
      !nGrass && !sGrass && !wGrass && !eGrass &&
      !nCobble && !sCobble && !wCobble && !eCobble &&
      !nDirt && !sDirt && !wDirt && !eDirt
    ) {
      return;
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;

    const drawGrassEdge = (side: 0 | 1 | 2 | 3) => {
      const depth = 3.8 * s;
      const grad =
        side === 0
          ? ctx.createLinearGradient(px, py, px, py + depth)
          : side === 1
            ? ctx.createLinearGradient(px, py + pxPerTile, px, py + pxPerTile - depth)
            : side === 2
              ? ctx.createLinearGradient(px, py, px + depth, py)
              : ctx.createLinearGradient(px + pxPerTile, py, px + pxPerTile - depth, py);
      grad.addColorStop(0, 'rgba(34, 52, 30, 0.56)');
      grad.addColorStop(1, 'rgba(34, 52, 30, 0)');
      ctx.fillStyle = grad;
      if (side === 0) ctx.fillRect(px, py, pxPerTile, depth);
      else if (side === 1) ctx.fillRect(px, py + pxPerTile - depth, pxPerTile, depth);
      else if (side === 2) ctx.fillRect(px, py, depth, pxPerTile);
      else ctx.fillRect(px + pxPerTile - depth, py, depth, pxPerTile);

      // Soft mossy/grass tufts encroaching 3-5 * s into path/plaza border
      const lobes = 5;
      for (let i = 0; i < lobes; i++) {
        const h1 = tileHash(x, y, side * 31 + i * 7 + 1);
        const h2 = tileHash(x, y, side * 31 + i * 7 + 2);
        const along = ((i + 0.18 + h1 * 0.64) / lobes) * pxPerTile;
        const reach = (2.6 + h2 * 2.2) * s;
        const spread = (3.4 + h1 * 2.8) * s;

        const cx = side === 0 || side === 1 ? px + along : side === 2 ? px + reach * 0.25 : px + pxPerTile - reach * 0.25;
        const cy = side === 2 || side === 3 ? py + along : side === 0 ? py + reach * 0.25 : py + pxPerTile - reach * 0.25;
        const rx = side === 0 || side === 1 ? spread : reach;
        const ry = side === 0 || side === 1 ? reach : spread;

        ctx.fillStyle = 'rgba(26, 42, 24, 0.40)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * 1.12, ry * 1.12, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(44, 68, 38, 0.88)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * 0.84, ry * 0.84, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Tiny curved overhanging grass blades & lighter highlight tips
      ctx.lineCap = 'round';
      const blades = 6;
      for (let i = 0; i < blades; i++) {
        const h1 = tileHash(x, y, side * 53 + i * 11 + 3);
        const h2 = tileHash(x, y, side * 53 + i * 11 + 4);
        const h3 = tileHash(x, y, side * 53 + i * 11 + 5);
        const along = ((i + 0.15 + h1 * 0.7) / blades) * pxPerTile;
        const bLen = (3.0 + h2 * 2.1) * s;
        const bend = (h3 - 0.5) * 3.8 * s;

        let bx = px;
        let by = py;
        let tx = px;
        let ty = py;
        let cpx = px;
        let cpy = py;
        if (side === 0) {
          bx = px + along;
          by = py;
          cpx = bx + bend * 0.45;
          cpy = by + bLen * 0.55;
          tx = bx + bend;
          ty = by + bLen;
        } else if (side === 1) {
          bx = px + along;
          by = py + pxPerTile;
          cpx = bx + bend * 0.45;
          cpy = by - bLen * 0.55;
          tx = bx + bend;
          ty = by - bLen;
        } else if (side === 2) {
          bx = px;
          by = py + along;
          cpx = bx + bLen * 0.55;
          cpy = by + bend * 0.45;
          tx = bx + bLen;
          ty = by + bend;
        } else {
          bx = px + pxPerTile;
          by = py + along;
          cpx = bx - bLen * 0.55;
          cpy = by + bend * 0.45;
          tx = bx - bLen;
          ty = by + bend;
        }

        ctx.strokeStyle = 'rgba(44, 68, 38, 0.88)';
        ctx.lineWidth = Math.max(1.1, 1.35 * s);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(cpx, cpy, tx, ty);
        ctx.stroke();

        // Highlight blade tip
        if (h2 > 0.28) {
          ctx.strokeStyle = 'rgba(92, 128, 68, 0.68)';
          ctx.lineWidth = Math.max(0.75, 0.85 * s);
          ctx.beginPath();
          ctx.moveTo((cpx + tx) * 0.5, (cpy + ty) * 0.5);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }
      }
    };

    if (nGrass) drawGrassEdge(0);
    if (sGrass) drawGrassEdge(1);
    if (wGrass) drawGrassEdge(2);
    if (eGrass) drawGrassEdge(3);

    // Smooth rounded inner corner grass tufts to soften 90-degree corners
    const drawCornerTuft = (cx: number, cy: number, sxDir: number, syDir: number, seed: number) => {
      const r = (4.6 + tileHash(x, y, seed) * 1.4) * s;
      ctx.fillStyle = 'rgba(44, 68, 38, 0.88)';
      ctx.beginPath();
      ctx.arc(cx + sxDir * 0.8 * s, cy + syDir * 0.8 * s, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(92, 128, 68, 0.64)';
      ctx.lineWidth = Math.max(0.9, 0.9 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + sxDir * 2 * s, cy + syDir * 2 * s);
      ctx.quadraticCurveTo(cx + sxDir * 4.5 * s, cy + syDir * 2.5 * s, cx + sxDir * 5.6 * s, cy + syDir * 5.2 * s);
      ctx.stroke();
    };
    if (nGrass && wGrass) drawCornerTuft(px, py, 1, 1, 91);
    if (nGrass && eGrass) drawCornerTuft(px + pxPerTile, py, -1, 1, 92);
    if (sGrass && wGrass) drawCornerTuft(px, py + pxPerTile, 1, -1, 93);
    if (sGrass && eGrass) drawCornerTuft(px + pxPerTile, py + pxPerTile, -1, -1, 94);

    // Soft stone/soil dust bevel when cobble meets dirt_path
    const drawDustStoneBevel = (side: 0 | 1 | 2 | 3, onDirtSide: boolean) => {
      const depth = (onDirtSide ? 4.8 : 3.8) * s;
      const grad =
        side === 0
          ? ctx.createLinearGradient(px, py, px, py + depth)
          : side === 1
            ? ctx.createLinearGradient(px, py + pxPerTile, px, py + pxPerTile - depth)
            : side === 2
              ? ctx.createLinearGradient(px, py, px + depth, py)
              : ctx.createLinearGradient(px + pxPerTile, py, px + pxPerTile - depth, py);
      grad.addColorStop(0, onDirtSide ? 'rgba(68, 56, 42, 0.46)' : 'rgba(68, 56, 42, 0.42)');
      grad.addColorStop(1, 'rgba(68, 56, 42, 0)');
      ctx.fillStyle = grad;
      if (side === 0) ctx.fillRect(px, py, pxPerTile, depth);
      else if (side === 1) ctx.fillRect(px, py + pxPerTile - depth, pxPerTile, depth);
      else if (side === 2) ctx.fillRect(px, py, depth, pxPerTile);
      else ctx.fillRect(px + pxPerTile - depth, py, depth, pxPerTile);

      const pebbles = onDirtSide ? 6 : 4;
      for (let i = 0; i < pebbles; i++) {
        const h1 = tileHash(x, y, side * 71 + i * 13 + (onDirtSide ? 200 : 300));
        const h2 = tileHash(x, y, side * 71 + i * 13 + (onDirtSide ? 201 : 301));
        const h3 = tileHash(x, y, side * 71 + i * 13 + (onDirtSide ? 202 : 302));
        const along = ((i + 0.14 + h1 * 0.72) / pebbles) * pxPerTile;
        const inset = (1.1 + h2 * (onDirtSide ? 5.2 : 3.6)) * s;
        const rx = (onDirtSide ? 1.0 + h3 * 1.45 : 0.7 + h3 * 0.95) * s;
        const ry = rx * (0.62 + h1 * 0.3);

        const cx = side === 0 || side === 1 ? px + along : side === 2 ? px + inset : px + pxPerTile - inset;
        const cy = side === 2 || side === 3 ? py + along : side === 0 ? py + inset : py + pxPerTile - inset;

        if (onDirtSide && h3 > 0.45) {
          // Flat irregular curb-edge stone chip breaking the straight cobble seam
          ctx.fillStyle = 'rgba(78, 76, 86, 0.48)';
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx * 1.35, ry * 1.15, h1 * Math.PI, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(128, 120, 118, 0.28)';
          ctx.beginPath();
          ctx.ellipse(cx, cy - 0.35 * s, rx * 0.85, ry * 0.55, h1 * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = onDirtSide ? 'rgba(68, 56, 42, 0.56)' : 'rgba(116, 98, 76, 0.42)';
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, h2 * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    if (nCobble) drawDustStoneBevel(0, true);
    if (sCobble) drawDustStoneBevel(1, true);
    if (wCobble) drawDustStoneBevel(2, true);
    if (eCobble) drawDustStoneBevel(3, true);

    if (nDirt) drawDustStoneBevel(0, false);
    if (sDirt) drawDustStoneBevel(1, false);
    if (wDirt) drawDustStoneBevel(2, false);
    if (eDirt) drawDustStoneBevel(3, false);

    ctx.restore();
  }

  private drawAnimatedTileOverlay(
    ctx: CanvasRenderingContext2D,
    kind: TileKind,
    x: number,
    y: number,
    px: number,
    py: number,
    pxPerTile: number,
    s: number,
    tAnim: number,
    hp?: number
  ): void {
    if (kind === 'miasma_tile') {
      const mPulse = 0.16 + Math.sin(tAnim * 2.4 + x * 0.9 + y * 1.1) * 0.08;
      ctx.fillStyle = `rgba(109, 143, 52, ${mPulse.toFixed(3)})`;
      ctx.fillRect(px, py, pxPerTile, pxPerTile);
      const wy = py + ((tAnim * 8 + x * 13 + y * 7) % (pxPerTile * 0.7));
      ctx.fillStyle = `rgba(170, 206, 86, ${(mPulse * 0.85).toFixed(3)})`;
      ctx.fillRect(px + 6 * s, wy, 8 * s, 2 * s);
    } else if (kind === 'arcane_rune_floor') {
      const aPulse = 0.14 + Math.sin(tAnim * 3.1 + x * 0.7 + y * 0.5) * 0.09;
      ctx.fillStyle = `rgba(142, 130, 217, ${aPulse.toFixed(3)})`;
      ctx.fillRect(px + 2 * s, py + 2 * s, pxPerTile - 4 * s, pxPerTile - 4 * s);
      ctx.strokeStyle = `rgba(164, 212, 235, ${(aPulse * 1.4).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 0.7 * s);
      ctx.strokeRect(px + 5 * s, py + 5 * s, pxPerTile - 10 * s, pxPerTile - 10 * s);
    } else if (kind === 'brazier_lit') {
      const bPulse = 0.24 + Math.sin(tAnim * 7.2 + x * 1.9 + y * 1.3) * 0.09;
      const cx = px + pxPerTile * 0.5;
      const cy = py + pxPerTile * 0.42;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pxPerTile * 0.65);
      grad.addColorStop(0, `rgba(255, 214, 112, ${(bPulse * 1.15).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(245, 165, 65, ${(bPulse * 0.55).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(px - pxPerTile * 0.15, py - pxPerTile * 0.15, pxPerTile * 1.3, pxPerTile * 1.3);
    } else if (kind === 'altar_lakiratas' || kind === 'altar_balthazar') {
      const isBalth = kind === 'altar_balthazar';
      const cPulse = 0.24 + Math.sin(tAnim * 3.2 + x * 0.6) * 0.1;
      const cx = px + pxPerTile * 0.5;
      const cy = py + pxPerTile * 0.48;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pxPerTile * 0.95);
      grad.addColorStop(0, isBalth ? `rgba(255, 204, 88, ${(cPulse * 1.15).toFixed(3)})` : `rgba(184, 29, 49, ${(cPulse * 1.15).toFixed(3)})`);
      grad.addColorStop(0.55, isBalth ? `rgba(214, 92, 42, ${(cPulse * 0.48).toFixed(3)})` : `rgba(184, 29, 49, ${(cPulse * 0.45).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(px - pxPerTile * 0.4, py - pxPerTile * 0.4, pxPerTile * 1.8, pxPerTile * 1.8);
    } else if (kind === 'ember_bed') {
      const ePulse = 0.2 + Math.sin(tAnim * 4.8 + x * 1.3 + y * 0.9) * 0.1;
      ctx.fillStyle = `rgba(255, 118, 36, ${ePulse.toFixed(3)})`;
      ctx.fillRect(px + 2 * s, py + 2 * s, pxPerTile - 4 * s, pxPerTile - 4 * s);
    } else if (kind === 'choking_ash') {
      const sPulse = 0.22 + Math.sin(tAnim * 2.1 + x * 0.8 + y * 1.2) * 0.08;
      ctx.fillStyle = `rgba(156, 148, 138, ${sPulse.toFixed(3)})`;
      ctx.fillRect(px, py, pxPerTile, pxPerTile);
    } else if (kind === 'plague_pool') {
      const pPulse = 0.18 + Math.sin(tAnim * 2.8 + x * 0.9 + y * 1.1) * 0.08;
      ctx.fillStyle = `rgba(132, 168, 58, ${pPulse.toFixed(3)})`;
      ctx.fillRect(px + 2 * s, py + 2 * s, pxPerTile - 4 * s, pxPerTile - 4 * s);
    } else if (kind === 'smoke_cloud') {
      const smPulse = 0.34 + Math.sin(tAnim * 1.7 + x * 0.6 + y * 0.8) * 0.08;
      ctx.fillStyle = `rgba(88, 92, 102, ${smPulse.toFixed(3)})`;
      ctx.fillRect(px, py, pxPerTile, pxPerTile);
    } else if (kind === 'war_banner' || kind === 'dread_totem' || kind === 'war_drum' || kind === 'blood_brazier') {
      const isBanner = kind === 'war_banner' || kind === 'blood_brazier';
      const isDrum = kind === 'war_drum';
      const pAlpha = 0.3 + Math.sin(tAnim * 4.2 + x + y) * 0.14;
      ctx.save();
      ctx.strokeStyle = isDrum
        ? `rgba(245, 184, 83, ${pAlpha.toFixed(2)})`
        : isBanner
          ? `rgba(218, 56, 72, ${pAlpha.toFixed(2)})`
          : `rgba(164, 118, 232, ${pAlpha.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 0.7 * s);
      ctx.beginPath();
      ctx.ellipse(px + pxPerTile * 0.5, py + pxPerTile * 0.86, pxPerTile * 0.42, pxPerTile * 0.18, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (hp !== undefined && hp < 30) {
        const bw = pxPerTile - 6 * s;
        const bx = px + 3 * s;
        const by = py - 5 * s;
        ctx.fillStyle = '#14121a';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 5);
        ctx.fillStyle = isDrum ? '#f5b853' : isBanner ? '#eb3b49' : '#9c6de0';
        ctx.fillRect(bx, by, bw * Math.max(0, hp / 30), 3);
      }
      ctx.restore();
    }
  }

  private drawTrapOverlay(
    ctx: CanvasRenderingContext2D,
    kind: TileKind,
    disarmed: boolean,
    inspected: boolean,
    trapRt: RtTrapRuntime | undefined,
    px: number,
    py: number,
    pxPerTile: number,
    s: number,
    tAnim: number,
    senseActive: boolean
  ): void {
    if (disarmed) {
      // Muted + tiny crisp emerald checkmark dot
      const dotR = Math.max(4, 3.8 * s);
      const dotX = px + pxPerTile - 6.5 * s;
      const dotY = py + 6.5 * s;
      ctx.save();
      ctx.fillStyle = '#0e1412';
      ctx.beginPath();
      ctx.arc(dotX, dotY, dotR + 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#58cf85';
      ctx.beginPath();
      ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0b1a10';
      ctx.lineWidth = Math.max(1.5, 1.2 * s);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(dotX - dotR * 0.45, dotY + dotR * 0.05);
      ctx.lineTo(dotX - dotR * 0.1, dotY + dotR * 0.4);
      ctx.lineTo(dotX + dotR * 0.5, dotY - dotR * 0.35);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Subtle detection outline during Observe / once inspected
    if (senseActive || inspected) {
      const pulse = 0.45 + Math.sin(tAnim * 6.5 + px * 0.05) * 0.25;
      ctx.save();
      ctx.strokeStyle = senseActive ? `rgba(124, 240, 228, ${pulse.toFixed(2)})` : 'rgba(245, 166, 35, 0.52)';
      ctx.lineWidth = Math.max(1.5, 1.2 * s);
      ctx.setLineDash([Math.round(3 * s), Math.round(2.5 * s)]);
      ctx.strokeRect(px + 2, py + 2, pxPerTile - 4, pxPerTile - 4);
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (!trapRt) return;

    if (trapRt.phase === 'warning') {
      const pulse = 0.5 + 0.5 * Math.sin(tAnim * 24);
      const isDanger = pulse > 0.55;
      const borderCol = isDanger ? '#eb3b49' : '#f5a623';
      ctx.save();
      ctx.fillStyle = isDanger ? 'rgba(235, 59, 73, 0.34)' : 'rgba(245, 166, 35, 0.28)';
      ctx.fillRect(px + 2, py + 2, pxPerTile - 4, pxPerTile - 4);
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = Math.max(2, 1.8 * s);
      ctx.strokeRect(px + 2, py + 2, pxPerTile - 4, pxPerTile - 4);

      // Pulsing exclamation chevron triangle above trap
      const cx = px + pxPerTile * 0.5;
      const cy = py + pxPerTile * 0.42 - Math.abs(Math.sin(tAnim * 12)) * 3 * s;
      const sz = 6.5 * s;
      ctx.fillStyle = '#14121a';
      ctx.beginPath();
      ctx.moveTo(cx, cy - sz - 1.5);
      ctx.lineTo(cx + sz + 1.5, cy + sz * 0.75 + 1.5);
      ctx.lineTo(cx - sz - 1.5, cy + sz * 0.75 + 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = borderCol;
      ctx.beginPath();
      ctx.moveTo(cx, cy - sz);
      ctx.lineTo(cx + sz, cy + sz * 0.75);
      ctx.lineTo(cx - sz, cy + sz * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff6d8';
      ctx.fillRect(cx - 1 * s, cy - sz * 0.42, 2 * s, sz * 0.58);
      ctx.fillRect(cx - 1 * s, cy + sz * 0.3, 2 * s, 1.8 * s);
      ctx.restore();
    } else if (trapRt.phase === 'active') {
      const cx = px + pxPerTile * 0.5;
      const cy = py + pxPerTile * 0.5;
      ctx.save();
      if (kind === 'poison_vent') {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, pxPerTile * 0.65);
        g.addColorStop(0, 'rgba(138, 255, 112, 0.72)');
        g.addColorStop(0.55, 'rgba(64, 186, 86, 0.42)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, pxPerTile * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'flame_jet') {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, pxPerTile * 0.68);
        g.addColorStop(0, 'rgba(255, 248, 196, 0.92)');
        g.addColorStop(0.45, 'rgba(255, 128, 36, 0.72)');
        g.addColorStop(1, 'rgba(235, 42, 36, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, pxPerTile * 0.68, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Metallic spike / snare burst flash
        ctx.fillStyle = 'rgba(235, 59, 73, 0.25)';
        ctx.fillRect(px + 2, py + 2, pxPerTile - 4, pxPerTile - 4);
        ctx.strokeStyle = '#eef5ff';
        ctx.lineWidth = Math.max(2, 1.4 * s);
        for (let i = -1; i <= 1; i++) {
          const sx = cx + i * 7 * s;
          ctx.beginPath();
          ctx.moveTo(sx, cy + 8 * s);
          ctx.lineTo(sx, cy - 8 * s);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawHazardPool(
    ctx: CanvasRenderingContext2D,
    pool: RtHazardPool,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number
  ): void {
    const cx = pool.x * pxPerTile + offX;
    const cy = pool.y * pxPerTile + offY;
    const r = pool.radius * pxPerTile;
    const fade = clamp(pool.life / Math.min(1.0, Math.max(0.01, pool.maxLife)), 0, 1);

    ctx.save();
    ctx.globalAlpha = fade;
    if (pool.kind === 'oil') {
      ctx.fillStyle = 'rgba(12, 10, 18, 0.82)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      const irid = 0.28 + Math.sin(tAnim * 2.5 + pool.x) * 0.12;
      ctx.strokeStyle = `rgba(128, 92, 198, ${irid.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.4 * s);
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.76, r * 0.56, 0.2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (pool.kind === 'fire') {
      const flick = Math.sin(tAnim * 13 + pool.x * 2.1);
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, 'rgba(255, 232, 128, 0.78)');
      grad.addColorStop(0.55, 'rgba(240, 102, 28, 0.62)');
      grad.addColorStop(1, 'rgba(184, 29, 49, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * (1 + flick * 0.05), 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 4; i++) {
        const ang = i * 1.57 + tAnim * 2.2;
        const fx = cx + Math.cos(ang) * r * 0.42;
        const fy = cy + Math.sin(ang) * r * 0.34 - Math.abs(Math.sin(tAnim * 9 + i)) * 5 * s;
        ctx.fillStyle = i % 2 === 0 ? '#ffd86b' : '#ff7b36';
        ctx.fillRect(fx - 2 * s, fy - 4 * s, 4 * s, 6 * s);
      }
    } else {
      // Bubbling toxic green spit pool!
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, 'rgba(128, 236, 98, 0.55)');
      grad.addColorStop(0.65, 'rgba(66, 174, 82, 0.42)');
      grad.addColorStop(1, 'rgba(32, 92, 42, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(164, 255, 132, 0.52)';
      ctx.lineWidth = Math.max(1.2, s);
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.9, r * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Rising acid bubbles
      for (let i = 0; i < 4; i++) {
        const bp = (tAnim * 1.3 + i * 0.27 + pool.x * 0.7) % 1;
        const bx = cx + Math.cos(i * 1.9 + pool.y) * r * 0.48;
        const by = cy + Math.sin(i * 2.3 + pool.x) * r * 0.34 - bp * 6 * s;
        const br = (1.6 + Math.sin(bp * Math.PI) * 2.4) * s;
        ctx.strokeStyle = `rgba(218, 255, 168, ${(Math.sin(bp * Math.PI) * 0.85).toFixed(2)})`;
        ctx.lineWidth = Math.max(1, 0.9 * s);
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawTelegraph(
    ctx: CanvasRenderingContext2D,
    tg: RtTelegraph,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number
  ): void {
    const pal = TELEGRAPH_PALETTE[tg.color];
    const p = clamp(tg.elapsed / Math.max(0.01, tg.duration), 0, 1);
    const cx = tg.x * pxPerTile + offX;
    const cy = tg.y * pxPerTile + offY;
    const rad = tg.radius * pxPerTile;
    const peakFlash = p >= 0.8 ? 0.5 + 0.5 * Math.sin(tAnim * 40) : 0;
    const borderColor = peakFlash > 0.6 ? '#fff6dc' : pal.border;

    ctx.save();
    if (tg.shape === 'cone') {
      const halfArc = (tg.arcRad ?? Math.PI / 3) * 0.5;
      const a0 = tg.angle - halfArc;
      const a1 = tg.angle + halfArc;

      // Outer faint fill wedge
      ctx.fillStyle = `rgba(${pal.fillRgb}, 0.16)`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.closePath();
      ctx.fill();

      // Inner filling progress wedge (0 -> radius)
      const fillR = rad * p;
      ctx.fillStyle = `rgba(${pal.coreRgb}, ${(0.28 + p * 0.34).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, fillR, a0, a1);
      ctx.closePath();
      ctx.fill();

      // Leading inner edge rim
      ctx.strokeStyle = pal.bright;
      ctx.lineWidth = Math.max(1.5, 1.4 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, fillR, a0, a1);
      ctx.stroke();

      // Outer glowing border wedge
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(2, (2.2 + peakFlash * 1.2) * s * 0.78);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.closePath();
      ctx.stroke();
    } else if (tg.shape === 'circle') {
      // Base translucent fill
      ctx.fillStyle = `rgba(${pal.fillRgb}, 0.14)`;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();

      // Expanding inner progress circle
      const fillR = rad * p;
      ctx.fillStyle = `rgba(${pal.coreRgb}, ${(0.24 + p * 0.36).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, fillR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pal.bright;
      ctx.lineWidth = Math.max(1.2, 1.1 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, fillR, 0, Math.PI * 2);
      ctx.stroke();

      // Outer crisp ring
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(2, (2.1 + peakFlash * 1.2) * s * 0.8);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    } else if (tg.shape === 'line') {
      const halfW = ((tg.width ?? 1.0) * pxPerTile) * 0.5;
      ctx.translate(cx, cy);
      ctx.rotate(tg.angle);

      // Outer corridor box
      ctx.fillStyle = `rgba(${pal.fillRgb}, 0.16)`;
      ctx.fillRect(0, -halfW, rad, halfW * 2);

      // Progress sweep rectangle along length
      const sweepLen = rad * p;
      ctx.fillStyle = `rgba(${pal.coreRgb}, ${(0.28 + p * 0.34).toFixed(3)})`;
      ctx.fillRect(0, -halfW, sweepLen, halfW * 2);

      // Animated scrolling chevrons clipped to corridor
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, -halfW, rad, halfW * 2);
      ctx.clip();
      const spacing = Math.max(18, 22 * s);
      const scroll = (tAnim * 95 * s) % spacing;
      ctx.strokeStyle = `rgba(255, 240, 210, ${(0.38 + p * 0.32).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.4 * s);
      for (let lx = -spacing + scroll; lx < rad + spacing; lx += spacing) {
        ctx.beginPath();
        ctx.moveTo(lx - halfW * 0.45, -halfW * 0.68);
        ctx.lineTo(lx + halfW * 0.35, 0);
        ctx.lineTo(lx - halfW * 0.45, halfW * 0.68);
        ctx.stroke();
      }
      ctx.restore();

      // Leading edge bar
      ctx.strokeStyle = pal.bright;
      ctx.lineWidth = Math.max(2, 1.6 * s);
      ctx.beginPath();
      ctx.moveTo(sweepLen, -halfW);
      ctx.lineTo(sweepLen, halfW);
      ctx.stroke();

      // Outer crisp border
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(2, (2.1 + peakFlash * 1.1) * s * 0.78);
      ctx.strokeRect(0, -halfW, rad, halfW * 2);
    } else if (tg.shape === 'ring') {
      const innerR = (tg.innerRadius ?? tg.radius * 0.52) * pxPerTile;
      const bandAlpha = 0.16 + Math.pow(p, 1.4) * 0.42 + Math.sin(tAnim * 18) * 0.06;

      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2, false);
      ctx.arc(cx, cy, Math.max(0, innerR), 0, Math.PI * 2, true);
      ctx.fillStyle = `rgba(${pal.coreRgb}, ${clamp(bandAlpha, 0.08, 0.78).toFixed(3)})`;
      ctx.fill('evenodd');

      // Outer & inner glowing rings
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(2, (2.1 + peakFlash) * s * 0.78);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, innerR), 0, Math.PI * 2);
      ctx.stroke();
    } else if (tg.shape === 'ainshar_beam') {
      // Colossal golden-crimson runic circle with rotating cross-sigils & closing outer ring!
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad * 1.15);
      glow.addColorStop(0, `rgba(255, 238, 168, ${(0.18 + p * 0.45).toFixed(3)})`);
      glow.addColorStop(0.6, `rgba(235, 86, 68, ${(0.16 + p * 0.34).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Static target golden-crimson circle
      ctx.strokeStyle = p > 0.85 ? '#fff8d4' : '#f7d469';
      ctx.lineWidth = Math.max(2.5, 2.4 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(235, 59, 73, 0.85)';
      ctx.lineWidth = Math.max(1.5, 1.3 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.84, 0, Math.PI * 2);
      ctx.stroke();

      // Counter-rotating inscribed squares & cross-sigils
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tAnim * 1.1 + p * 2.2);
      const sq = rad * 0.58;
      ctx.strokeStyle = 'rgba(247, 212, 105, 0.78)';
      ctx.lineWidth = Math.max(1.5, 1.2 * s);
      ctx.strokeRect(-sq, -sq, sq * 2, sq * 2);
      ctx.beginPath();
      ctx.moveTo(-rad * 0.86, 0);
      ctx.lineTo(rad * 0.86, 0);
      ctx.moveTo(0, -rad * 0.86);
      ctx.lineTo(0, rad * 0.86);
      ctx.stroke();
      ctx.rotate(Math.PI / 4 - tAnim * 2.2);
      ctx.strokeStyle = 'rgba(235, 59, 73, 0.72)';
      ctx.strokeRect(-sq * 0.92, -sq * 0.92, sq * 1.84, sq * 1.84);
      ctx.restore();

      // Closing outer timing ring (1.55x -> 1.0x)
      const closeR = rad * (1.55 - 0.55 * p);
      ctx.strokeStyle = peakFlash > 0.5 ? '#ffffff' : 'rgba(255, 118, 92, 0.9)';
      ctx.lineWidth = Math.max(2, (1.8 + p * 1.6) * s * 0.8);
      ctx.setLineDash([Math.round(8 * s), Math.round(5 * s)]);
      ctx.beginPath();
      ctx.arc(cx, cy, closeR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (tg.label && p < 0.92 && (tg.shape === 'ainshar_beam' || tg.shape === 'ring' || tg.radius >= 1.6)) {
      ctx.font = `700 ${Math.round(6.8 * s)}px "Inter", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2.5, 2 * s);
      ctx.strokeStyle = '#121018';
      ctx.strokeText(tg.label, cx, cy - Math.min(rad, 32 * s) - 6 * s);
      ctx.fillStyle = pal.bright;
      ctx.fillText(tg.label, cx, cy - Math.min(rad, 32 * s) - 6 * s);
    }

    ctx.restore();
  }

  private drawEnemy(
    ctx: CanvasRenderingContext2D,
    e: RtEnemy,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number,
    senseActive: boolean
  ): void {
    const cx = e.x * pxPerTile + offX;
    const cy = e.y * pxPerTile + offY;
    const isBoss = e.isBoss;
    const isPlagueRat = e.defId === 'plague_rat';
    const isArmoredRat = e.defId === 'armored_rat';
    const isAlphaRat = e.defId === 'alpha_rat';
    const isMatureRat = e.defId === 'mature_rat';

    const sizeMult = isBoss
      ? 1.98
      : isAlphaRat
        ? 1.28
        : isArmoredRat
          ? 1.16
          : isPlagueRat || isMatureRat
            ? 1.08
            : e.defId === 'big_rat'
              ? 0.96
              : 1.0;

    const footY = cy + (isBoss ? 0.56 : 0.34) * pxPerTile;

    // Phase / archetype floor auras
    if (isBoss && e.phase >= 2) {
      const isBerserk = e.phase >= 3 || e.berserkTriggered;
      const pSpeed = isBerserk ? 14 : 8.5;
      const pAlpha = 0.55 + Math.sin(tAnim * pSpeed) * 0.32;
      ctx.save();
      ctx.strokeStyle = isBerserk
        ? `rgba(235, 42, 58, ${pAlpha.toFixed(2)})`
        : `rgba(235, 92, 68, ${(pAlpha * 0.8).toFixed(2)})`;
      ctx.lineWidth = Math.max(2.5, (isBerserk ? 3.2 : 2.2) * s);
      ctx.beginPath();
      ctx.ellipse(cx, footY - 2 * s, 28 * s, 11 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (isBerserk) {
        const outerGrad = ctx.createRadialGradient(cx, cy, 4 * s, cx, cy, 38 * s);
        outerGrad.addColorStop(0, 'rgba(235, 42, 58, 0.24)');
        outerGrad.addColorStop(1, 'rgba(235, 42, 58, 0)');
        ctx.fillStyle = outerGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, 38 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (isPlagueRat) {
      ctx.save();
      ctx.strokeStyle = `rgba(93, 214, 78, ${(0.38 + Math.sin(tAnim * 5.2) * 0.18).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.3 * s);
      ctx.beginPath();
      ctx.ellipse(cx, footY - 2 * s, 13 * s, 5.5 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (isAlphaRat) {
      ctx.save();
      ctx.strokeStyle = `rgba(235, 59, 73, ${(0.52 + Math.sin(tAnim * 6.8) * 0.22).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, 1.6 * s);
      ctx.beginPath();
      ctx.ellipse(cx, footY - 2 * s, 16 * s, 6.8 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Stunned amber floor ring
    if (e.stunTimer > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(247, 212, 105, ${(0.62 + Math.sin(tAnim * 10) * 0.25).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, 1.5 * s);
      ctx.setLineDash([Math.round(4 * s), Math.round(3 * s)]);
      ctx.beginPath();
      ctx.ellipse(cx, footY - 2 * s, (isBoss ? 25 : 14) * s, (isBoss ? 9.5 : 5.5) * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Grounded contact shadow
    ctx.fillStyle = 'rgba(11, 10, 14, 0.56)';
    ctx.beginPath();
    ctx.ellipse(
      cx,
      footY - 2 * s,
      (isBoss ? 21 : 10.5 * sizeMult) * s,
      (isBoss ? 7.5 : 4.2 * sizeMult) * s,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Sprite draw with CORRECT facing flip (all rat sprites face LEFT natively!),
    // 6-frame procedural scamper/tail-whip/lunge atlas, windup tremble, lunge stretch, hurt tilt & dummy wobble
    const baseImg = assets.get(e.spriteKey);
    const flashImg = assets.get(`${e.spriteKey}_flash`);
    const dw = Math.round(pxPerTile * sizeMult);
    const dh = e.isDummy ? Math.round(48 * s) : Math.round(pxPerTile * sizeMult);
    const moving = Math.hypot(e.vx, e.vy) > 0.2;
    const isWindup = e.state === 'windup' && !e.isDummy;
    const isLunging = (e.state === 'attack' || e.state === 'charge') && !e.isDummy;
    const isRecover = e.state === 'recover' && !e.isDummy;

    // Pick crisp frame from 6-frame animated atlas
    const ratFrame = isWindup || isLunging
      ? 5
      : moving
        ? ([2, 3, 4, 3][Math.floor((((e.walkPhase % 1) + 1) % 1) * 4) % 4]!)
        : Math.sin(tAnim * (isBoss ? 2.4 : 3.2) + e.homeX * 1.7 + e.homeY * 0.9) > 0.1
          ? 1
          : 0;

    const hop = moving ? Math.abs(Math.sin(e.walkPhase * Math.PI * 2)) * (isBoss ? 3.2 : 2.2) * s : 0;
    const breathWave = Math.sin(tAnim * (isBoss ? 2.4 : 3.3) + e.homeX * 1.3);
    const bob = moving || e.isDummy ? 0 : breathWave * 0.45 * s;
    const breathScaleY = moving || e.isDummy ? 1.0 : 1.0 + breathWave * (isBoss ? 0.032 : 0.025);
    const breathScaleX = moving || e.isDummy ? 1.0 : 1.0 - breathWave * 0.015;
    const windupCrouch = isWindup ? (isBoss ? 3.8 : 2.4) * s : 0;
    const pullbackX = isWindup ? -Math.cos(e.facingAngle) * (isBoss ? 5.2 : 3.6) * s : isLunging ? Math.cos(e.facingAngle) * (isBoss ? 4.8 : 3.6) * s : 0;
    const pullbackY = isWindup ? -Math.sin(e.facingAngle) * 2.1 * s : isLunging ? Math.sin(e.facingAngle) * 1.8 * s : 0;
    const tremble = isWindup ? Math.sin(tAnim * 62 + e.homeX * 3.1) * (isBoss ? 1.8 : 1.2) * s : 0;
    const scaleX = (isWindup ? 1.1 : isLunging ? 1.2 : isRecover ? 0.96 : 1.0) * breathScaleX;
    const scaleY = (isWindup ? 0.86 : isLunging ? 0.86 : isRecover ? 1.04 : 1.0) * breathScaleY;
    const flashing = e.hitFlash > 0;
    const hurtTilt = flashing ? (e.facingRight ? -0.2 : 0.2) * clamp(e.hitFlash * 5.5, 0, 1) : 0;
    const lungeTilt = isLunging ? (e.facingRight ? 0.14 : -0.14) : isWindup ? (e.facingRight ? -0.1 : 0.1) : 0;
    const dummyRot = e.isDummy ? (this.dummyWobble.get(e.id)?.angle ?? 0) : 0;
    // CRITICAL: all 6 rat PNGs natively face LEFT! Flip X when facingRight = true.
    const facingFlip = e.isDummy ? 1 : e.facingRight ? -1 : 1;
    const anchors = e.isDummy ? null : getEnemyAnimAnchors(e.spriteKey);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx + pullbackX + tremble, footY - hop - bob + windupCrouch + pullbackY);
    ctx.rotate(hurtTilt + lungeTilt + dummyRot);
    ctx.scale(facingFlip * scaleX, scaleY);
    const drewAtlas = !e.isDummy && drawEnemyAnimatedSprite(ctx, e.spriteKey, ratFrame, dw, dh, flashing && !!flashImg);
    if (drewAtlas) {
      if (flashing && baseImg) {
        this.drawTintedSprite(ctx, baseImg, -dw * 0.5, -dh, dw, dh, '#ff4a56', clamp(e.hitFlash * 2.5, 0, 0.36), false);
      }
    } else if (flashing && flashImg) {
      ctx.drawImage(flashImg, -dw * 0.5, -dh, dw, dh);
      if (baseImg) {
        this.drawTintedSprite(ctx, baseImg, -dw * 0.5, -dh, dw, dh, '#ff4a56', clamp(e.hitFlash * 2.5, 0, 0.38), false);
      }
    } else if (baseImg) {
      ctx.drawImage(baseImg, -dw * 0.5, -dh, dw, dh);
      if (flashing) {
        this.drawTintedSprite(ctx, baseImg, -dw * 0.5, -dh, dw, dh, '#ffe2dc', 0.72, false);
        this.drawTintedSprite(ctx, baseImg, -dw * 0.5, -dh, dw, dh, '#ff4a56', clamp(e.hitFlash * 2.5, 0, 0.38), false);
      }
    } else {
      ctx.fillStyle = flashing ? '#fff2e8' : isBoss ? '#8a2334' : '#6c5a52';
      ctx.beginPath();
      ctx.ellipse(0, -dh * 0.45, dw * 0.36, dh * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Living sprite-locked overlays (native LEFT-facing coordinates!)
    if (anchors && !flashing) {
      const rx = (px: number) => (px / anchors.width - 0.5) * dw;
      const ry = (py: number) => (py / anchors.height - 1) * dh;
      const headOffX = ratFrame === 5 ? (isBoss ? -5 : -3) : ratFrame === 2 || ratFrame === 3 ? -2 : 0;
      const headOffY = ratFrame === 5 ? 1 : ratFrame === 3 ? -2 : ratFrame === 1 ? -1 : 0;

      // Pulsing living glowing eyes (flare bright white-hot during windup!)
      const eyePulse = isWindup ? 1.0 : e.alerted ? 0.65 + Math.sin(tAnim * 9 + e.homeX) * 0.25 : 0.35 + Math.sin(tAnim * 3.1 + e.homeY) * 0.2;
      const blink = !isWindup && !isLunging && Math.sin(tAnim * 1.4 + e.homeX * 3.7) > 0.965;
      if (!blink) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = 'screen';
        const er = (isBoss ? 3.8 : 2.1) * s * (isWindup ? 1.45 : 1.0);
        for (const ep of anchors.eyes) {
          const ex = rx(ep.x + headOffX);
          const ey = ry(ep.y + headOffY);
          const eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, er * 2.1);
          eg.addColorStop(0, isWindup ? '#fff6d8' : anchors.eyeColor);
          eg.addColorStop(0.45, anchors.eyeGlow);
          eg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = eyePulse;
          ctx.fillStyle = eg;
          ctx.beginPath();
          ctx.arc(ex, ey, er * 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Armored rat sweeping metallic dorsal glint
      if (anchors.armorPlate) {
        const sweep = (tAnim * 0.68 + e.homeX * 0.3) % 2.4;
        if (sweep < 0.72) {
          const ap = anchors.armorPlate;
          const u = sweep / 0.72;
          const gx = rx(ap.x + u * ap.w);
          const gy = ry(ap.y + ap.h * 0.45);
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.globalCompositeOperation = 'screen';
          ctx.strokeStyle = `rgba(215, 248, 255, ${(Math.sin(u * Math.PI) * 0.85).toFixed(2)})`;
          ctx.lineWidth = Math.max(1.5, 2.2 * s);
          ctx.beginPath();
          ctx.moveTo(gx - 2.5 * s, gy + 3.2 * s);
          ctx.lineTo(gx + 2.5 * s, gy - 3.2 * s);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Plague rat glowing pustules & animated falling venom drop from jaw
      if (isPlagueRat && anchors.venomDrop) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = 'screen';
        if (anchors.spines) {
          for (let i = 0; i < anchors.spines.length; i++) {
            const sp = anchors.spines[i]!;
            const pp = 0.4 + 0.55 * Math.sin(tAnim * 4.2 + i * 1.4 + e.homeX);
            ctx.fillStyle = `rgba(154, 255, 88, ${pp.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(rx(sp.x), ry(sp.y), 1.45 * s, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
        const dropP = (tAnim * 1.25 + e.homeX * 0.7) % 1;
        const dx = rx(anchors.venomDrop.x + headOffX);
        const dy = ry(anchors.venomDrop.y + headOffY) + dropP * 8.5 * s;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.fillStyle = `rgba(128, 255, 86, ${(1 - dropP * 0.85).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(dx, dy, 1.15 * s, (1.35 + dropP * 0.9) * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Alpha rat & Boss pulsing crimson dorsal spines
      if ((isAlphaRat || (isBoss && e.phase >= 2)) && anchors.spines) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < anchors.spines.length; i++) {
          const sp = anchors.spines[i]!;
          const pp = (isWindup ? 0.85 : 0.45) + 0.45 * Math.sin(tAnim * (isBoss ? 8 : 5.5) + i * 0.9);
          ctx.fillStyle = `rgba(255, 62, 74, ${clamp(pp, 0, 1).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(rx(sp.x), ry(sp.y), (isBoss ? 3.2 : 1.7) * s, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Snout breath steam / boss jaw embers during windup or alert idle
      if ((isBoss && (e.alerted || isWindup)) || (isAlphaRat && isWindup)) {
        const bp = (tAnim * (isWindup ? 2.6 : 1.1) + e.homeY) % 1;
        const sx = rx(anchors.snout.x + headOffX) - bp * (isBoss ? 10 : 5) * s;
        const sy = ry(anchors.snout.y + headOffY) - bp * (isBoss ? 5 : 2.5) * s;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.fillStyle = isBoss && e.phase >= 2
          ? `rgba(255, ${bp < 0.5 ? 110 : 68}, 62, ${((1 - bp) * 0.58).toFixed(2)})`
          : `rgba(232, 224, 214, ${((1 - bp) * 0.42).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, (isBoss ? 3.4 + bp * 3.8 : 1.8 + bp * 2.2) * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();

    // Armored rat cyan front shield sheen when armor intact!
    if (isArmoredRat && e.armorBrokenTimer <= 0) {
      const fAng = e.facingAngle;
      const shimmer = 0.55 + Math.sin(tAnim * 4.5 + e.homeY) * 0.25;
      ctx.save();
      ctx.strokeStyle = `rgba(124, 232, 248, ${shimmer.toFixed(2)})`;
      ctx.lineWidth = Math.max(2.5, 2.4 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, 17 * s * sizeMult * 0.85, fAng - 0.82, fAng + 0.82);
      ctx.stroke();
      ctx.strokeStyle = `rgba(232, 250, 255, ${(shimmer * 0.75).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.2, 1.0 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, 18.5 * s * sizeMult * 0.85, fAng - 0.55, fAng + 0.55);
      ctx.stroke();
      ctx.restore();
    }

    // Rising archetype particles (plague spores / boss berserk embers)
    if (!flashing && (isPlagueRat || (isBoss && e.phase >= 3))) {
      const count = isBoss ? 4 : 2;
      for (let i = 0; i < count; i++) {
        const ph = (tAnim * 1.1 + i * 0.29 + e.homeX) % 1;
        const px = cx + (Math.sin(tAnim * 3.5 + i * 2.2) * (isBoss ? 18 : 8)) * s;
        const py = footY - dh * (0.28 + ph * 0.72);
        const alpha = Math.sin(ph * Math.PI) * 0.85;
        ctx.fillStyle = isBoss
          ? `rgba(255, ${i % 2 === 0 ? 78 : 210}, 92, ${alpha.toFixed(2)})`
          : `rgba(134, 245, 76, ${alpha.toFixed(2)})`;
        ctx.fillRect(px, py, 2 * s, 2 * s);
      }
    }

    // Spinning stars above head when stunned
    if (e.stunTimer > 0) {
      const starY = footY - dh - 8 * s;
      for (let i = 0; i < 3; i++) {
        const ang = tAnim * 5.2 + (i * Math.PI * 2) / 3;
        const sx = cx + Math.cos(ang) * (isBoss ? 16 : 9) * s;
        const sy = starY + Math.sin(ang) * 3.5 * s;
        ctx.fillStyle = '#14121a';
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe26a';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Mini HP bar + status badges for damaged / status-afflicted non-boss enemies
    const hasStatusBadge =
      e.poisonTimer > 0 ||
      e.burnTimer > 0 ||
      e.bleedTimer > 0 ||
      e.stunTimer > 0 ||
      e.armorBrokenTimer > 0 ||
      e.offBalanceTimer > 0;
    if (!isBoss && !e.isDummy && (e.hp < e.maxHp || hasStatusBadge || (senseActive && e.alerted))) {
      const bw = Math.round(clamp(pxPerTile * 0.78 * sizeMult, 30, 56));
      const bh = Math.max(4, Math.round(3.6 * s));
      const bx = Math.round(cx - bw * 0.5);
      const by = Math.round(footY - dh - (e.stunTimer > 0 ? 18 : 10) * s);
      const hpRatio = clamp(e.hp / Math.max(1, e.maxHp), 0, 1);
      const trailRatio = clamp((this.enemyTrailHp.get(e.id) ?? e.hp) / Math.max(1, e.maxHp), 0, 1);

      ctx.fillStyle = 'rgba(12, 10, 18, 0.92)';
      ctx.fillRect(bx - 1.5, by - 1.5, bw + 3, bh + 3);
      ctx.fillStyle = '#2d1c22';
      ctx.fillRect(bx, by, bw, bh);
      // Smooth damage drain bar
      if (trailRatio > hpRatio) {
        ctx.fillStyle = '#f7e09c';
        ctx.fillRect(bx, by, Math.round(bw * trailRatio), bh);
      }
      ctx.fillStyle = e.offBalanceTimer > 0 ? '#7cf0e4' : '#d93848';
      ctx.fillRect(bx, by, Math.round(bw * hpRatio), bh);
      // Top crisp highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillRect(bx, by, Math.round(bw * hpRatio), 1);

      // Tiny status pips row directly above HP bar
      if (hasStatusBadge) {
        const badges: Array<{ col: string; glyph: string }> = [];
        if (e.poisonTimer > 0) badges.push({ col: '#58cf85', glyph: '☠' });
        if (e.burnTimer > 0) badges.push({ col: '#ff8a34', glyph: '!' });
        if (e.bleedTimer > 0) badges.push({ col: '#eb3b49', glyph: '•' });
        if (e.stunTimer > 0) badges.push({ col: '#f7d469', glyph: '★' });
        if (e.armorBrokenTimer > 0) badges.push({ col: '#7cf0e4', glyph: '◇' });
        if (e.offBalanceTimer > 0) badges.push({ col: '#84f0e6', glyph: '!' });
        let sx = cx - ((badges.length - 1) * 9 * s) * 0.5;
        const sy = by - 5.5 * s;
        for (const b of badges) {
          ctx.fillStyle = '#121018';
          ctx.beginPath();
          ctx.arc(sx, sy, 3.6 * s, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = b.col;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.5 * s, 0, Math.PI * 2);
          ctx.fill();
          sx += 9 * s;
        }
      }
    }

    // Windup exclamation tell
    if (e.state === 'windup' && !e.isDummy) {
      const wy = footY - dh - (isBoss ? 22 : 20) * s;
      ctx.save();
      ctx.font = `800 ${Math.round(8.2 * s)}px "Inter", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = Math.max(2.5, 2.2 * s);
      ctx.strokeStyle = '#121018';
      ctx.strokeText('!', cx, wy);
      ctx.fillStyle = '#ff7272';
      ctx.fillText('!', cx, wy);
      ctx.restore();
    }
  }

  private drawDyingCorpse(
    ctx: CanvasRenderingContext2D,
    c: DyingCorpse,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number
  ): void {
    const p = clamp(1 - c.life / Math.max(0.01, c.maxLife), 0, 1);
    const fallT = easeOutCubic(Math.min(1, p / 0.42));
    const fadeAlpha = p < 0.45 ? 1 : clamp(1 - (p - 0.45) / 0.55, 0, 1);
    const cx = c.x * pxPerTile + offX;
    const cy = c.y * pxPerTile + offY;
    const footY = cy + (c.isBoss ? 0.56 : 0.34) * pxPerTile;
    const dw = Math.round(pxPerTile * c.sizeMult);
    const dh = Math.round(pxPerTile * c.sizeMult);
    const facingFlip = c.facingRight ? -1 : 1;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    // Shrinking ground shadow
    ctx.fillStyle = 'rgba(11, 10, 14, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, footY - 2 * s, (c.isBoss ? 22 : 11 * c.sizeMult) * s * (1 + fallT * 0.25), (c.isBoss ? 7.5 : 4.2) * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tumble/collapse onto side with initial white-hot impact flash
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, footY - Math.sin(Math.min(1, p / 0.32) * Math.PI) * (c.isBoss ? 10 : 7) * s);
    ctx.rotate(c.spinDir * fallT * 1.42);
    ctx.scale(facingFlip * (1 + fallT * 0.14), 1 - fallT * 0.24);
    const showFlash = p < 0.16;
    const drew = drawEnemyAnimatedSprite(ctx, c.spriteKey, 5, dw, dh, showFlash);
    if (!drew) {
      const img = assets.get(showFlash ? `${c.spriteKey}_flash` : c.spriteKey);
      if (img) ctx.drawImage(img, -dw * 0.5, -dh, dw, dh);
    }
    ctx.restore();
  }

  private drawArticulatedArm(
    ctx: CanvasRenderingContext2D,
    shoulderX: number,
    shoulderY: number,
    handX: number,
    handY: number,
    cloakColor: string,
    skinTone: string,
    s: number,
    bendSide: number,
    layer: 'sleeve' | 'hand' | 'both' = 'both'
  ): void {
    const dx = handX - shoulderX;
    const dy = handY - shoulderY;
    const dist = Math.hypot(dx, dy) || 0.001;
    const nx = -dy / dist;
    const ny = dx / dist;
    const slack = clamp(12.5 * s - dist, 0, 6.5 * s);
    const bend = (0.7 * s + slack * 0.38) * bendSide;
    const ex = (shoulderX + handX) * 0.5 + nx * bend;
    const ey = (shoulderY + handY) * 0.5 + ny * bend + 0.6 * s;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (layer === 'sleeve' || layer === 'both') {
      // Subtle dark outline linking shoulder -> elbow -> wrist
      ctx.strokeStyle = '#14121a';
      ctx.lineWidth = Math.max(2.4, 4.2 * s);
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.quadraticCurveTo(ex, ey, handX, handY);
      ctx.stroke();

      // Cloak-tinted upper sleeve (true midpoint — NOT scaled canvas coord!)
      ctx.strokeStyle = cloakColor || '#4a3222';
      ctx.lineWidth = Math.max(1.5, 2.6 * s);
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.quadraticCurveTo(ex, ey, (ex + handX) * 0.5, (ey + handY) * 0.5);
      ctx.stroke();

      // Subtle top edge highlight along sleeve
      ctx.strokeStyle = 'rgba(255, 240, 214, 0.14)';
      ctx.lineWidth = Math.max(0.8, 0.95 * s);
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY - 0.5 * s);
      ctx.lineTo(ex, ey - 0.45 * s);
      ctx.stroke();

      // Leather cuff/bracer on forearm
      const midX = (ex + handX) * 0.5;
      const midY = (ey + handY) * 0.5;
      ctx.strokeStyle = '#3d2b20';
      ctx.lineWidth = Math.max(1.4, 2.2 * s);
      ctx.beginPath();
      ctx.moveTo(midX, midY);
      ctx.lineTo(handX, handY);
      ctx.stroke();
    }

    if (layer === 'hand' || layer === 'both') {
      // Brass-trimmed leather cuff + clenched fist drawn RIGHT OVER weapon grip
      const cuffX = (ex + handX) * 0.5 + (handX - ex) * 0.25;
      const cuffY = (ey + handY) * 0.5 + (handY - ey) * 0.25;
      ctx.fillStyle = '#14121a';
      ctx.beginPath();
      ctx.arc(cuffX, cuffY, 1.75 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3d2b20';
      ctx.beginPath();
      ctx.arc(cuffX, cuffY, 1.25 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c49b56';
      ctx.beginPath();
      ctx.arc(cuffX, cuffY, 0.42 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#14121a';
      ctx.beginPath();
      ctx.arc(handX, handY, 2.35 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = skinTone || '#c99672';
      ctx.beginPath();
      ctx.arc(handX, handY, 1.55 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 244, 224, 0.36)';
      ctx.beginPath();
      ctx.arc(handX - 0.35 * s, handY - 0.45 * s, 0.62 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHero(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number
  ): void {
    const p = rt.player;
    const cx = p.x * pxPerTile + offX;
    const cy = p.y * pxPerTile + offY;
    const footY = cy + Math.round(0.36 * pxPerTile);
    const dw = Math.round(pxPerTile * 1.0);
    const dh = Math.round(pxPerTile * 1.5);
    const flashing = p.hitFlash > 0;
    const senseActive = p.observeActiveTimer > 0;
    const activeInst = getActiveWeapon(rt.core.player);
    const activeDef = activeInst ? (ITEMS[activeInst.itemId] ?? null) : null;
    const weaponSpec = resolveWeaponSpriteSpec(activeInst?.itemId ?? null, activeDef);
    const offShieldSpec = getOffhandShieldSpec(rt.core.player.equipment.offHand?.itemId);
    const appearance = rt.core.player.appearance;
    const cloakColor = appearance?.cloakColor ?? '#4a3222';
    const skinTone = appearance?.skinTone ?? '#c99672';

    // Observe / Sense pulsing radar ring around hero
    if (senseActive) {
      const rtWave = (tAnim * 1.35) % 1;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = `rgba(124, 240, 228, ${((1 - rtWave) * 0.65).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.5 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, (0.6 + rtWave * 3.8) * pxPerTile, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Active buffs subtle foot ring (breathless / counter / unyielding / power)
    if (p.buffUnyieldingTimer > 0 || p.buffPowerTimer > 0 || p.buffCounterTimer > 0 || p.buffBreathlessTimer > 0) {
      const buffCol =
        p.buffUnyieldingTimer > 0
          ? 'rgba(255, 242, 178, 0.72)'
          : p.buffPowerTimer > 0
            ? 'rgba(235, 82, 68, 0.68)'
            : p.buffCounterTimer > 0
              ? 'rgba(247, 212, 105, 0.68)'
              : 'rgba(132, 240, 230, 0.68)';
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = buffCol;
      ctx.lineWidth = Math.max(1.8, 1.4 * s);
      ctx.beginPath();
      ctx.ellipse(cx, footY - 2 * s, 15 * s, 6.2 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Glowing cyan i-frame ring during dash invulnerability!
    if (p.iFrames > 0) {
      const ia = 0.55 + Math.sin(tAnim * 28) * 0.28;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = `rgba(124, 240, 228, ${ia.toFixed(2)})`;
      ctx.lineWidth = Math.max(2.2, 2 * s);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 4 * s, 18 * s, 9 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      const grad = ctx.createRadialGradient(cx, cy, 2 * s, cx, cy, 24 * s);
      grad.addColorStop(0, `rgba(124, 240, 228, ${(ia * 0.25).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(124, 240, 228, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Soft anti-aliased contact shadow
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = 'rgba(10, 9, 14, 0.58)';
    ctx.beginPath();
    ctx.ellipse(cx, footY - 2 * s, (p.dashTimer > 0 ? 13.5 : 11.5) * s, (p.dashTimer > 0 ? 3.8 : 4.6) * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Motion parameters synced across hero sprite + arms + weapon (ZERO detachment!)
    const isDashing = p.dashTimer > 0;
    const lean = clamp(p.vx * 0.022, -0.14, 0.14) + (isDashing ? Math.sign(p.dashDirX || 1) * 0.18 : 0);
    const hop = p.walking && !isDashing ? Math.abs(Math.sin(p.walkPhase * Math.PI * 2)) * 2.2 * s : 0;
    const breathWave = Math.sin(tAnim * 2.5);
    const idleBob = p.walking ? 0 : breathWave * 0.55 * s;
    const idleScaleY = p.walking || isDashing ? 1 : 1 + breathWave * 0.022;
    const idleScaleX = p.walking || isDashing ? 1 : 1 - breathWave * 0.011;
    const bodyY = footY - hop - idleBob;
    const pivotY = bodyY - 21.5 * s;
    const swinging = p.swingTimer > 0 && p.swingDuration > 0;
    const baseAngle = swinging ? p.swingAngle : p.aimAngle;
    const aimLeft = Math.cos(baseAngle) < 0;
    const aimBehindHead = Math.sin(baseAngle) < -0.62 && !swinging;
    const sideSign = aimLeft ? -1 : 1;

    // Draw weapon behind hero body when aiming strictly north (depth realism!)
    if (aimBehindHead && weaponSpec) {
      this.drawRotatingWeapon(ctx, rt, weaponSpec, cx, pivotY, bodyY, s, tAnim);
    }

    // Draw hero sprite with breathing, velocity lean & crisp dash squash/stretch along dash velocity vector
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, bodyY);
    if (isDashing) {
      const dashAng = Math.atan2(p.dashDirY || 0, p.dashDirX || 1);
      ctx.translate(0, -dh * 0.42);
      ctx.rotate(dashAng);
      ctx.scale(1.24, 0.80);
      ctx.rotate(-dashAng);
      ctx.translate(0, dh * 0.42);
    } else {
      ctx.rotate(lean);
      ctx.scale(idleScaleX, idleScaleY);
    }
    ctx.scale(p.facingRight ? 1 : -1, 1);
    if (p.iFrames > 0) ctx.globalAlpha = 0.88;
    drawHeroMapSprite(ctx, appearance, -dw * 0.5, -dh, dw, dh, flashing, p.walkPhase, p.walking);
    ctx.restore();

    // Off-hand shield snugly anchored to opposite arm with leather forearm strap
    const blocking = p.blockHeld || p.parryWindow > 0;
    if (offShieldSpec && !blocking) {
      const shImg = assets.get(offShieldSpec.key) ?? assets.get('weapon_shield');
      if (shImg) {
        const offShX = cx - sideSign * 4.8 * s;
        const offShY = bodyY - 26.8 * s;
        const sx = cx - sideSign * 6.2 * s;
        const sy = pivotY + 0.6 * s + (p.walking ? Math.sin(p.walkPhase * Math.PI * 2) * 0.9 * s : 0);

        // Leather strap connecting shoulder flank to shield grip
        this.drawArticulatedArm(ctx, offShX, offShY, sx, sy, cloakColor, '#3d2b20', s, -sideSign, 'sleeve');

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(sx, sy);
        if (!p.facingRight) ctx.scale(-1, 1);
        ctx.rotate(-0.08);
        ctx.drawImage(
          shImg,
          -offShieldSpec.gripX * s * 0.92,
          -offShieldSpec.gripY * s * 0.92,
          shImg.width * s * 0.92,
          shImg.height * s * 0.92
        );
        ctx.restore();
      }
    }

    // Main-hand articulated weapon OR barehanded punching fists (NEVER fallback sword!)
    if (!weaponSpec) {
      this.drawUnarmedFists(ctx, rt, cx, pivotY, bodyY, s, tAnim);
    } else if (!aimBehindHead && !(blocking && weaponSpec.isShield)) {
      this.drawRotatingWeapon(ctx, rt, weaponSpec, cx, pivotY, bodyY, s, tAnim);
    }

    // Active Block / Parry: snap actual equipped shield sprite forward + sleek ward ribbon & golden parry hexagon!
    if (blocking) {
      const isParry = p.parryWindow > 0;
      const shSpec: ShieldSpriteSpec | null =
        offShieldSpec ??
        (weaponSpec?.isShield
          ? { key: weaponSpec.key, gripX: weaponSpec.gripX, gripY: weaponSpec.gripY }
          : null);
      const braceX = cx + Math.cos(p.aimAngle) * (isParry ? 11.2 : 9.6) * s;
      const braceY = pivotY + Math.sin(p.aimAngle) * (isParry ? 8.8 : 7.6) * s;
      const braceShX = cx - sideSign * 4.5 * s;
      const braceShY = bodyY - 26.8 * s;

      this.drawArticulatedArm(ctx, braceShX, braceShY, braceX, braceY, cloakColor, skinTone, s, -sideSign, 'sleeve');

      if (shSpec) {
        const shImg = assets.get(shSpec.key) ?? assets.get('weapon_shield');
        if (shImg) {
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(braceX, braceY);
          ctx.rotate(p.aimAngle * 0.25 + (isParry ? (p.facingRight ? -0.14 : 0.14) : 0));
          if (Math.cos(p.aimAngle) < 0) ctx.scale(-1, 1);
          const sc = (isParry ? 1.08 : 0.98) * s;
          ctx.drawImage(shImg, -shSpec.gripX * sc, -shSpec.gripY * sc, shImg.width * sc, shImg.height * sc);
          ctx.restore();
        }
      }

      const shR = (isParry ? 23.5 : 20.5) * s;
      const halfSpan = isParry ? 1.18 : 0.92;
      const flare = isParry ? 0.85 + Math.sin(tAnim * 35) * 0.15 : 0.65;

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.translate(cx, pivotY);
      ctx.rotate(p.aimAngle);

      if (isParry) {
        const g = ctx.createRadialGradient(shR * 0.65, 0, 2 * s, shR * 0.65, 0, 24 * s);
        g.addColorStop(0, `rgba(255, 248, 200, ${(flare * 0.72).toFixed(2)})`);
        g.addColorStop(0.5, `rgba(247, 212, 105, ${(flare * 0.36).toFixed(2)})`);
        g.addColorStop(1, 'rgba(247, 212, 105, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(shR * 0.65, 0, 24 * s, 0, Math.PI * 2);
        ctx.fill();

        // Crisp golden burst hexagon on Perfect Parry!
        ctx.strokeStyle = `rgba(255, 232, 134, ${flare.toFixed(2)})`;
        ctx.lineWidth = Math.max(2, 2.1 * s);
        drawHexagonPath(ctx, shR * 0.68, 0, (12.5 + Math.sin(tAnim * 30) * 1.8) * s, tAnim * 1.8);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = Math.max(1, 1.0 * s);
        drawHexagonPath(ctx, shR * 0.68, 0, 9.2 * s, -tAnim * 1.4 + Math.PI / 6);
        ctx.stroke();
      }

      // Shield body ribbon arc
      ctx.strokeStyle = isParry ? `rgba(255, 240, 168, ${flare.toFixed(2)})` : 'rgba(148, 198, 232, 0.56)';
      ctx.lineWidth = Math.max(3.8, (isParry ? 6.0 : 4.2) * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, shR, -halfSpan, halfSpan);
      ctx.stroke();

      // Crisp specular front rim
      ctx.strokeStyle = isParry ? '#ffffff' : '#dcecff';
      ctx.lineWidth = Math.max(1.6, (isParry ? 2.4 : 1.7) * s);
      ctx.beginPath();
      ctx.arc(0, 0, shR + 1.8 * s, -halfSpan * 0.88, halfSpan * 0.88);
      ctx.stroke();
      ctx.restore();
    }

    // Disarm progress halo directly at hero if player is actively disarming
    if (p.disarmTargetKey && p.disarmProgress > 0 && p.disarmProgress < 1) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = '#58cf85';
      ctx.lineWidth = Math.max(2.5, 2.2 * s);
      ctx.beginPath();
      ctx.arc(cx, pivotY, 19 * s, -Math.PI * 0.5, -Math.PI * 0.5 + p.disarmProgress * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawUnarmedFists(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    cx: number,
    pivotY: number,
    bodyY: number,
    s: number,
    tAnim: number
  ): void {
    const p = rt.player;
    const swinging = p.swingTimer > 0 && p.swingDuration > 0;
    // Hero pixel-art sprite already has clean baked arms/hands — only draw punch fist + smear during active swings!
    if (!swinging) return;
    const cloakColor = rt.core.player.appearance?.cloakColor ?? '#4a3222';
    const skinTone = rt.core.player.appearance?.skinTone ?? '#c99672';
    const baseAngle = p.swingAngle;
    const aimLeft = Math.cos(baseAngle) < 0;
    const sideSign = aimLeft ? -1 : 1;
    const activeCombo = p.swingDuration >= 0.28 ? 2 : (p.comboStep + 2) % 3;

    const leadShoulderX = cx + sideSign * 4.8 * s;
    const leadShoulderY = bodyY - 26.8 * s;
    const backShoulderX = cx - sideSign * 4.8 * s;
    const backShoulderY = bodyY - 26.8 * s;

    const sway = p.walking ? Math.sin(p.walkPhase * Math.PI * 2) * 1.4 * s : Math.sin(tAnim * 3.8) * 0.55 * s;
    let leadHandX = cx + Math.cos(baseAngle) * 6.4 * s;
    let leadHandY = pivotY + Math.sin(baseAngle) * 4.6 * s + sway;
    let backHandX = cx - sideSign * 5.8 * s + Math.cos(baseAngle) * 1.8 * s;
    let backHandY = pivotY + 1.0 * s - sway;

    {
      const t = clamp(1 - p.swingTimer / p.swingDuration, 0, 1);
      const env = evalThreePhaseSwing(t);
      const punchExt =
        env.phase === 'windup'
          ? -3.5 * env.u
          : env.phase === 'strike'
            ? -3.5 + 18.5 * env.u
            : 15.0 * (1 - env.u);

      if (activeCombo === 0) {
        // Snappy left jab
        backHandX = cx + Math.cos(baseAngle) * (5.2 + punchExt * 0.92) * s;
        backHandY = pivotY + Math.sin(baseAngle) * (4.2 + punchExt * 0.92) * s;
      } else if (activeCombo === 1) {
        // Right cross with shoulder drive
        leadHandX = cx + Math.cos(baseAngle) * (6.2 + punchExt * 1.05) * s;
        leadHandY = pivotY + Math.sin(baseAngle) * (4.6 + punchExt * 1.05) * s;
      } else {
        // Spinning haymaker / roundhouse finisher arc with crisp white impact rings!
        const sweep =
          env.phase === 'windup'
            ? -2.0 * env.u
            : env.phase === 'strike'
              ? -2.0 + 4.35 * env.u
              : 2.35 * (1 - env.u);
        const arcA = baseAngle + sweep * sideSign;
        const r = (env.phase === 'strike' ? 14.5 : 8.5) * s;
        leadHandX = cx + Math.cos(arcA) * r;
        leadHandY = pivotY + Math.sin(arcA) * r;

        if (env.phase === 'strike' || t < 0.72) {
          const rp = clamp((t - 0.16) / 0.56, 0, 1);
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.strokeStyle = `rgba(255, 250, 232, ${((1 - rp) * 0.85).toFixed(2)})`;
          ctx.lineWidth = Math.max(2, (4.2 - rp * 3) * s);
          ctx.beginPath();
          ctx.arc(leadHandX, leadHandY, (4.5 + rp * 11) * s, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = `rgba(247, 212, 105, ${((1 - rp) * 0.65).toFixed(2)})`;
          ctx.lineWidth = Math.max(1.2, 1.8 * s);
          ctx.beginPath();
          ctx.arc(cx, pivotY, 16 * s, Math.min(baseAngle - 1.2, arcA), Math.max(baseAngle - 1.2, arcA));
          ctx.stroke();
          ctx.restore();
        }
      }

      // Crisp speed streak line for jabs/crosses
      if (env.phase === 'strike' && activeCombo < 2) {
        const hx = activeCombo === 0 ? backHandX : leadHandX;
        const hy = activeCombo === 0 ? backHandY : leadHandY;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.strokeStyle = 'rgba(255, 250, 235, 0.78)';
        ctx.lineWidth = Math.max(1.4, 2.2 * s);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hx - Math.cos(baseAngle) * 10 * s, hy - Math.sin(baseAngle) * 10 * s);
        ctx.lineTo(hx + Math.cos(baseAngle) * 2 * s, hy + Math.sin(baseAngle) * 2 * s);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, hy, (3.2 + env.u * 4.5) * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (activeCombo === 0) {
      this.drawArticulatedArm(ctx, backShoulderX, backShoulderY, backHandX, backHandY, cloakColor, skinTone, s, -sideSign, 'both');
    } else {
      this.drawArticulatedArm(ctx, leadShoulderX, leadShoulderY, leadHandX, leadHandY, cloakColor, skinTone, s, sideSign, 'both');
    }
  }

  private drawRotatingWeapon(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    spec: WeaponSpriteSpec,
    cx: number,
    pivotY: number,
    bodyY: number,
    s: number,
    tAnim: number
  ): void {
    const p = rt.player;
    const wImg = assets.get(spec.key) ?? assets.get('weapon_sword');
    if (!wImg) return;
    const appearance = rt.core.player.appearance;
    const cloakColor = appearance?.cloakColor ?? '#4a3222';
    const skinTone = appearance?.skinTone ?? '#c99672';

    const swinging = p.swingTimer > 0 && p.swingDuration > 0;
    const style: WeaponAnimStyle = swinging ? p.swingStyle : 'sword';
    const baseAngle = swinging ? p.swingAngle : p.aimAngle;
    const aimLeft = Math.cos(baseAngle) < 0;
    const sideSign = aimLeft ? -1 : 1;

    // Exact near shoulder anchor on hero's torso
    const shoulderX = cx + sideSign * 4.8 * s;
    const shoulderY = bodyY - 27.0 * s + Math.sin(baseAngle) * 0.9 * s;

    // Close & natural heroic idle/walk orbit distances per weapon weight
    let orbitDist =
      spec.weaponClass === 'bow'
        ? 7.2 * s
        : spec.weaponClass === 'heavy'
          ? 6.6 * s
          : spec.weaponClass === 'spear'
            ? 5.2 * s
            : spec.weaponClass === 'staff'
              ? 6.2 * s
              : spec.weaponClass === 'shield'
                ? 6.4 * s
                : spec.weaponClass === 'dagger'
                  ? 5.7 * s
                  : 6.0 * s;

    // Natural heroic guard tilt when idle/walking
    let angleOffset =
      spec.isBow || spec.isShield
        ? 0
        : spec.isStaff
          ? -0.18 * sideSign
          : spec.weaponClass === 'spear'
            ? -0.12 * sideSign
            : -0.26 * sideSign;

    const walkBob = p.walking && !swinging ? Math.sin(p.walkPhase * Math.PI * 2) * 0.95 * s : 0;
    const activeCombo = p.swingDuration >= 0.28 ? 2 : (p.comboStep + 2) % 3;
    const t = swinging ? clamp(1 - p.swingTimer / p.swingDuration, 0, 1) : 0;
    const isGreatswordHeavy = spec.weaponClass === 'heavy';
    let bowPull = 0.5;
    let staffFlare = 0;

    if (swinging) {
      const dir = p.swingFlip ? -1 : 1;
      const env = evalThreePhaseSwing(t);

      // Fire one crisp spark/ember burst at strike peak per swing
      const burstKey = `${p.swingAngle.toFixed(2)}:${p.swingDuration.toFixed(2)}:${p.comboStep}`;
      if (env.phase === 'strike' && env.u > 0.35 && this.lastSwingBurstKey !== burstKey) {
        this.lastSwingBurstKey = burstKey;
        const fx = p.x + Math.cos(baseAngle) * (spec.weaponClass === 'spear' ? 1.7 : 1.15);
        const fy = p.y + Math.sin(baseAngle) * (spec.weaponClass === 'spear' ? 1.7 : 1.15);
        if (activeCombo === 2 && (style === 'sword' || style === 'unarmed')) {
          this.spawnSparkBurst(fx, fy, 10, '#fff4be', '#ff8c3a', 3.1);
        } else if (style === 'staff') {
          this.spawnSparkBurst(fx, fy, 7, spec.isSpiritWand ? '#c4f8ff' : '#ffe89c', spec.isSpiritWand ? '#8e82d9' : '#f5762a', 2.4);
        } else if (style === 'spear') {
          this.spawnSparkBurst(fx, fy, 6, '#ffffff', '#b8e8ff', 2.6);
        }
      }

      if (style === 'spear') {
        // Draw-back windup -> blistering piercing thrust -> settle
        const thrust =
          env.phase === 'windup'
            ? -4.6 * env.u
            : env.phase === 'strike'
              ? -4.6 + 17.5 * env.u
              : 12.9 * (1 - env.u);
        orbitDist += thrust * s;
        angleOffset = activeCombo === 2 ? dir * Math.sin(t * Math.PI) * 0.42 : 0;
      } else if (style === 'dagger') {
        if (activeCombo === 0) {
          // Lightning dart jab
          const jab =
            env.phase === 'windup'
              ? -3.2 * env.u
              : env.phase === 'strike'
                ? -3.2 + 13.5 * env.u
                : 10.3 * (1 - env.u);
          orbitDist += jab * s;
          angleOffset = -0.1 * dir;
        } else if (activeCombo === 1) {
          // Cross slash
          const sVal =
            env.phase === 'windup'
              ? -1.35 * dir * env.u
              : env.phase === 'strike'
                ? (-1.35 + 2.85 * env.u) * dir
                : 1.5 * dir * (1 - env.u);
          angleOffset = sVal;
          orbitDist += Math.sin(t * Math.PI) * 5.2 * s;
        } else {
          // Lunging finisher slash
          const sVal =
            env.phase === 'windup'
              ? -1.85 * dir * env.u
              : env.phase === 'strike'
                ? (-1.85 + 3.9 * env.u) * dir
                : 2.05 * dir * (1 - env.u);
          angleOffset = sVal;
          orbitDist += Math.sin(t * Math.PI) * 7.4 * s;
        }
      } else if (style === 'bow') {
        if (env.phase === 'windup') {
          bowPull = 0.5 + 7.2 * env.u;
          orbitDist -= 1.8 * env.u * s;
        } else if (env.phase === 'strike') {
          const twang = Math.sin((t - 0.18) * 62) * Math.exp(-(t - 0.18) * 10) * 3.4;
          bowPull = 0.5 + twang;
          orbitDist -= (1 - env.u) * 3.2 * s;
        } else {
          bowPull = 0.5 + Math.sin((t - 0.18) * 50) * Math.exp(-(t - 0.18) * 11) * 1.6;
        }
      } else if (style === 'staff') {
        // Sweeping arcane lift + charge flare
        const lift =
          env.phase === 'windup'
            ? -0.45 * env.u
            : env.phase === 'strike'
              ? -0.45 + 1.05 * env.u
              : 0.6 * (1 - env.u);
        orbitDist += Math.sin(t * Math.PI) * 5.2 * s;
        angleOffset = lift * sideSign;
        staffFlare = Math.sin(t * Math.PI);
      } else if (style === 'shield') {
        // Brace pull-in -> bash lunge shockwave
        const bash =
          env.phase === 'windup'
            ? -2.8 * env.u
            : env.phase === 'strike'
              ? -2.8 + 13.0 * env.u
              : 10.2 * (1 - env.u);
        orbitDist += bash * s;
        angleOffset = 0;
      } else {
        // Sword / Greatsword / Cleaver true 3-phase multi-hit combo!
        const reachBonus = isGreatswordHeavy ? 2.2 : 0;
        if (activeCombo === 2) {
          // Slightly wider controlled follow-up sweep (matches toned-down hitbox!)
          const startA = -1.58 * dir;
          const endA = 1.48 * dir;
          angleOffset =
            env.phase === 'windup'
              ? startA * env.u
              : env.phase === 'strike'
                ? startA + (endA - startA) * env.u
                : endA * (1 - env.u * 0.9);
          orbitDist += (Math.sin(t * Math.PI) * (3.6 + reachBonus)) * s;
        } else if (activeCombo === 1) {
          // Snappy backhand reverse sweep
          const startA = 1.42 * dir;
          const endA = -1.32 * dir;
          angleOffset =
            env.phase === 'windup'
              ? startA * env.u
              : env.phase === 'strike'
                ? startA + (endA - startA) * env.u
                : endA * (1 - env.u);
          orbitDist += (Math.sin(t * Math.PI) * (4.6 + reachBonus)) * s;
        } else {
          // Diagonal top-to-bottom sweep
          const startA = -1.48 * dir;
          const endA = 1.3 * dir;
          angleOffset =
            env.phase === 'windup'
              ? startA * env.u
              : env.phase === 'strike'
                ? startA + (endA - startA) * env.u
                : endA * (1 - env.u);
          orbitDist += (Math.sin(t * Math.PI) * (4.8 + reachBonus)) * s;
        }
      }
    } else {
      this.lastSwingBurstKey = '';
    }

    const totalAngle = baseAngle + angleOffset;
    const handX = cx + Math.cos(totalAngle) * orbitDist;
    const handY = pivotY + Math.sin(totalAngle) * orbitDist * 0.86 + walkBob;
    const spriteScale = s * 0.96;

    // 1. Draw tapered cloak sleeve + leather forearm BEHIND weapon grip
    this.drawArticulatedArm(ctx, shoulderX, shoulderY, handX, handY, cloakColor, skinTone, s, sideSign, 'sleeve');

    // 2. Draw crisp pixel-art weapon sprite locked to measured grip pixel
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(handX, handY);
    ctx.rotate(totalAngle);
    if (aimLeft && !spec.isBow) {
      ctx.scale(1, -1);
    }
    ctx.rotate(-spec.spriteAngle);
    ctx.drawImage(
      wImg,
      -spec.gripX * spriteScale,
      -spec.gripY * spriteScale,
      wImg.width * spriteScale,
      wImg.height * spriteScale
    );

    // Bow animated bowstring + nocked glowing arrow + release flash!
    if (spec.isBow) {
      const topX = (8 - spec.gripX) * spriteScale;
      const topY = (4 - spec.gripY) * spriteScale;
      const botX = (8 - spec.gripX) * spriteScale;
      const botY = (24 - spec.gripY) * spriteScale;
      const midX = (8 - bowPull - spec.gripX) * spriteScale;
      const midY = (14 - spec.gripY) * spriteScale;

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = '#1b1410';
      ctx.lineWidth = Math.max(1.6, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(midX, midY);
      ctx.lineTo(botX, botY);
      ctx.stroke();

      ctx.strokeStyle = '#efe6ce';
      ctx.lineWidth = Math.max(0.9, 0.85 * s);
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(midX, midY);
      ctx.lineTo(botX, botY);
      ctx.stroke();

      // Nocked glowing arrow ready / during draw
      if (!swinging || t < 0.21) {
        const tipX = (22.5 - spec.gripX) * spriteScale;
        ctx.strokeStyle = '#8b6238';
        ctx.lineWidth = Math.max(1.4, 1.3 * s);
        ctx.beginPath();
        ctx.moveTo(midX, midY);
        ctx.lineTo(tipX, midY);
        ctx.stroke();
        // Fletching
        ctx.strokeStyle = '#efe6d2';
        ctx.lineWidth = Math.max(1.1, 1.0 * s);
        ctx.beginPath();
        ctx.moveTo(midX, midY);
        ctx.lineTo(midX - 2.6 * s, midY - 1.7 * s);
        ctx.moveTo(midX, midY);
        ctx.lineTo(midX - 2.6 * s, midY + 1.7 * s);
        ctx.stroke();
        // Glowing steel tip
        ctx.fillStyle = swinging ? '#fff4b8' : '#e6dcc8';
        ctx.beginPath();
        ctx.moveTo(tipX + 2.8 * s, midY);
        ctx.lineTo(tipX - 0.8 * s, midY - 1.7 * s);
        ctx.lineTo(tipX - 0.8 * s, midY + 1.7 * s);
        ctx.closePath();
        ctx.fill();
      } else if (t < 0.36) {
        // Brief arrow release muzzle flash
        const fp = (t - 0.21) / 0.15;
        const fx = (21 - spec.gripX) * spriteScale;
        ctx.globalCompositeOperation = 'screen';
        const fg = ctx.createRadialGradient(fx, midY, 0, fx, midY, (8 + fp * 6) * s);
        fg.addColorStop(0, `rgba(255, 246, 198, ${((1 - fp) * 0.9).toFixed(2)})`);
        fg.addColorStop(1, 'rgba(255, 200, 92, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(fx, midY, (8 + fp * 6) * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Glowing orb + orbiting arcane motes + cast flare ring on Staff / Wand!
    if (spec.isStaff && spec.tipX !== undefined && spec.tipY !== undefined) {
      const tipX = (spec.tipX - spec.gripX) * spriteScale;
      const tipY = (spec.tipY - spec.gripY) * spriteScale;
      const pulse = 0.48 + Math.sin(tAnim * 7.5) * 0.14 + staffFlare * 0.52;
      const rad = (7.5 + staffFlare * 9.5) * s;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalCompositeOperation = 'screen';
      const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, rad);
      if (spec.isSpiritWand) {
        grad.addColorStop(0, `rgba(196, 248, 255, ${clamp(pulse + 0.25, 0, 1).toFixed(2)})`);
        grad.addColorStop(0.5, `rgba(142, 130, 217, ${(pulse * 0.72).toFixed(2)})`);
      } else {
        grad.addColorStop(0, `rgba(255, 244, 182, ${clamp(pulse + 0.25, 0, 1).toFixed(2)})`);
        grad.addColorStop(0.5, `rgba(245, 118, 42, ${(pulse * 0.75).toFixed(2)})`);
      }
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(tipX, tipY, rad, 0, Math.PI * 2);
      ctx.fill();

      // 3 orbiting charge motes
      const moteSpeed = swinging ? 12.5 : 3.4;
      const moteR = (4.8 + staffFlare * 4.5) * s;
      for (let i = 0; i < 3; i++) {
        const ang = tAnim * moteSpeed + (i * Math.PI * 2) / 3;
        const mx = tipX + Math.cos(ang) * moteR;
        const my = tipY + Math.sin(ang) * moteR * 0.72;
        ctx.fillStyle = spec.isSpiritWand ? 'rgba(182, 246, 255, 0.9)' : 'rgba(255, 224, 132, 0.92)';
        ctx.beginPath();
        ctx.arc(mx, my, (1.1 + staffFlare * 0.55) * s, 0, Math.PI * 2);
        ctx.fill();
      }

      // Expanding flare ring on cast
      if (swinging && t > 0.16 && t < 0.78) {
        const cp = (t - 0.16) / 0.62;
        ctx.strokeStyle = spec.isSpiritWand
          ? `rgba(176, 236, 255, ${((1 - cp) * 0.85).toFixed(2)})`
          : `rgba(255, 206, 98, ${((1 - cp) * 0.85).toFixed(2)})`;
        ctx.lineWidth = Math.max(1.2, (2.4 - cp * 1.6) * s);
        ctx.beginPath();
        ctx.arc(tipX, tipY, (4 + cp * 13) * s, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Glowing blade edge sheen on combo 2 finisher sweep!
    if (swinging && activeCombo === 2 && (style === 'sword' || style === 'spear') && t > 0.14 && t < 0.58) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = 'rgba(255, 238, 168, 0.78)';
      ctx.lineWidth = Math.max(1.4, 1.8 * s);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo((wImg.width - spec.gripX) * spriteScale * 0.95, -spec.gripY * spriteScale * 0.85);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // 3. Draw leather bracer rivet + clenched fist RIGHT OVER the weapon grip!
    this.drawArticulatedArm(ctx, shoulderX, shoulderY, handX, handY, cloakColor, skinTone, s, sideSign, 'hand');

    // Crisp velocity streak lines on spear/dagger thrusts
    if (swinging && (style === 'spear' || (style === 'dagger' && activeCombo === 0)) && t > 0.18 && t < 0.56) {
      const vp = (t - 0.18) / 0.38;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.translate(cx, pivotY);
      ctx.rotate(baseAngle);
      ctx.strokeStyle = `rgba(255, 255, 255, ${((1 - vp) * 0.82).toFixed(2)})`;
      ctx.lineCap = 'round';
      for (const oy of [-4.2, 0, 4.2]) {
        ctx.lineWidth = Math.max(1, (oy === 0 ? 2.1 : 1.2) * s);
        ctx.beginPath();
        ctx.moveTo((10 + vp * 8) * s, oy * s);
        ctx.lineTo((26 + vp * 16 - Math.abs(oy) * 1.1) * s, oy * s);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawSlashArc(
    ctx: CanvasRenderingContext2D,
    arc: RtSlashArc,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number
  ): void {
    const t = clamp(1 - arc.life / Math.max(0.01, arc.maxLife), 0, 1);
    const alpha = Math.pow(1 - t, 1.15);
    const cx = arc.x * pxPerTile + offX;
    const cy = arc.y * pxPerTile + offY;
    const rad = arc.radius * pxPerTile;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.translate(cx, cy);
    ctx.rotate(arc.angle);
    ctx.globalAlpha = alpha;

    if (arc.style === 'slash') {
      const half = arc.arcRad * 0.5;
      const dir = arc.flip ? -1 : 1;
      const start = -half * dir;
      const end = half * dir;
      const outerR = rad * (0.94 + t * 0.12);
      const thickness = (12.5 - t * 6.8) * s * (arc.comboStep === 2 ? 1.12 : 1.0);
      const steps = arc.comboStep === 2 ? 18 : 16;

      // Subtle warm glint crescent on combo 3 follow-up slash
      if (arc.comboStep === 2) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.strokeStyle = 'rgba(240, 212, 148, 0.24)';
        ctx.lineWidth = Math.max(3, thickness * 0.82);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, outerR * 0.95, Math.min(start, end), Math.max(start, end));
        ctx.stroke();
        ctx.restore();
      }

      // Tapered Ravenswatch crescent smear polygon
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const a = start + (end - start) * u;
        ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
      }
      for (let i = steps; i >= 0; i--) {
        const u = i / steps;
        const a = start + (end - start) * u;
        const wFactor = Math.sin(u * Math.PI * 0.92) * (0.35 + u * 0.65);
        const innerR = Math.max(4 * s, outerR - thickness * wFactor);
        ctx.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
      }
      ctx.closePath();
      ctx.fillStyle = arc.color;
      ctx.fill();

      // Secondary inner razor ribbon
      ctx.strokeStyle = arc.coreColor;
      ctx.lineWidth = Math.max(1.5, (3.1 - t * 1.7) * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      const leadStart = start + (end - start) * 0.22;
      ctx.arc(0, 0, outerR - 1 * s, Math.min(leadStart, end), Math.max(leadStart, end));
      ctx.stroke();

      // Tiny trailing smear sparks
      for (let i = 0; i < (arc.comboStep === 2 ? 5 : 3); i++) {
        const u = 0.25 + i * 0.16 + t * 0.12;
        if (u > 1) continue;
        const a = start + (end - start) * u;
        const r = outerR + (i % 2 === 0 ? 3.5 : -2.5) * s;
        ctx.fillStyle = arc.comboStep === 2 ? '#ffe484' : '#ffffff';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, Math.max(1, (1.8 - t) * s), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (arc.style === 'thrust') {
      // Piercing spear / dagger streak with tapered white velocity lines!
      const len = rad * (0.85 + t * 0.34);
      const halfH = (5.4 - t * 3.5) * s;
      ctx.fillStyle = arc.color;
      ctx.beginPath();
      ctx.moveTo(len * 0.12, 0);
      ctx.lineTo(len * 0.72, -halfH);
      ctx.lineTo(len, 0);
      ctx.lineTo(len * 0.72, halfH);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = arc.coreColor;
      ctx.lineWidth = Math.max(1.5, (2.6 - t * 1.6) * s);
      ctx.beginPath();
      ctx.moveTo(len * 0.2, 0);
      ctx.lineTo(len * 1.08, 0);
      ctx.stroke();

      for (const oy of [-halfH * 0.85, halfH * 0.85]) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = Math.max(1, 1.2 * s);
        ctx.beginPath();
        ctx.moveTo(len * 0.28, oy);
        ctx.lineTo(len * 0.92, oy * 0.3);
        ctx.stroke();
      }
    } else if (arc.style === 'slam') {
      // Expanding double shock ring + 250° overhead finisher crescent smear!
      const rNow = rad * (0.28 + easeOutCubic(t) * 0.82);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = Math.max(2, (8 - t * 5.8) * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, rNow, -2.18, 2.18);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = arc.color;
      ctx.lineWidth = Math.max(2, (6.5 - t * 4.8) * s);
      ctx.beginPath();
      ctx.arc(0, 0, rNow, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = arc.coreColor;
      ctx.lineWidth = Math.max(1.5, (2.8 - t * 2) * s);
      ctx.beginPath();
      ctx.arc(0, 0, rNow * 0.86, 0, Math.PI * 2);
      ctx.stroke();
    } else if (arc.style === 'bite') {
      // Snapping twin fang jaws + crisp inner teeth flash!
      const snapEase = easeOutExpo(Math.min(1, t * 2.2));
      const spread = (11.5 - snapEase * 8.2) * s;
      const jawR = rad * 0.44;
      const jawX = rad * 0.44;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = Math.max(2.5, (5.2 - t * 3.0) * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(jawX, -spread, jawR, 0.22, 2.08);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(jawX, spread, jawR, -2.08, -0.22);
      ctx.stroke();
      ctx.restore();

      // Razor white fang tips closing inward
      ctx.fillStyle = arc.coreColor;
      for (const fi of [-0.65, 0, 0.65]) {
        const fx = jawX + Math.sin(fi) * jawR * 0.86;
        const fangLen = (fi === 0 ? 5.2 : 3.6) * s * (1 - t * 0.5);
        // Upper fang
        const uy = -spread + Math.cos(fi) * jawR * 0.72;
        ctx.beginPath();
        ctx.moveTo(fx - 1.4 * s, uy);
        ctx.lineTo(fx, uy + fangLen);
        ctx.lineTo(fx + 1.4 * s, uy);
        ctx.closePath();
        ctx.fill();
        // Lower fang
        const ly = spread - Math.cos(fi) * jawR * 0.72;
        ctx.beginPath();
        ctx.moveTo(fx - 1.4 * s, ly);
        ctx.lineTo(fx, ly - fangLen);
        ctx.lineTo(fx + 1.4 * s, ly);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // Golden parry starburst!
      const burstR = rad * (0.55 + easeOutCubic(t) * 0.85);
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = Math.max(2, (4 - t * 2.5) * s);
      ctx.beginPath();
      ctx.arc(0, 0, burstR * 0.65, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = arc.coreColor;
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4 + t * 0.45);
        const l = i % 2 === 0 ? burstR : burstR * 0.62;
        const w = (3.4 - t * 2.2) * s;
        ctx.beginPath();
        ctx.moveTo(0, -l);
        ctx.lineTo(w, 0);
        ctx.lineTo(0, l);
        ctx.lineTo(-w, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawProjectile(
    ctx: CanvasRenderingContext2D,
    pr: RtProjectile,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number
  ): void {
    const cx = pr.x * pxPerTile + offX;
    const cy = pr.y * pxPerTile + offY;
    const ang = pr.angle;
    const isEnemy = pr.owner !== 'player';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);

    // Motion trail behind projectile
    const trailLen =
      pr.kind === 'flame_wave' ? 28 * s : pr.kind === 'fireball' ? 26 * s : pr.kind === 'poison_spit' ? 18 * s : 22 * s;
    const trailGrad = ctx.createLinearGradient(-trailLen, 0, 4 * s, 0);
    if (pr.kind === 'fireball' || pr.kind === 'flame_wave') {
      trailGrad.addColorStop(0, 'rgba(235, 68, 36, 0)');
      trailGrad.addColorStop(1, 'rgba(255, 206, 86, 0.72)');
    } else if (pr.kind === 'poison_spit' || pr.kind === 'arrow_poison') {
      trailGrad.addColorStop(0, 'rgba(62, 184, 78, 0)');
      trailGrad.addColorStop(1, 'rgba(134, 245, 112, 0.65)');
    } else if (pr.kind === 'arrow_paralysis') {
      trailGrad.addColorStop(0, 'rgba(245, 204, 83, 0)');
      trailGrad.addColorStop(1, 'rgba(255, 242, 168, 0.68)');
    } else if (pr.kind === 'arcane_bolt') {
      trailGrad.addColorStop(0, 'rgba(142, 130, 217, 0)');
      trailGrad.addColorStop(1, 'rgba(148, 224, 248, 0.7)');
    } else {
      trailGrad.addColorStop(0, isEnemy ? 'rgba(235, 59, 73, 0)' : 'rgba(235, 224, 198, 0)');
      trailGrad.addColorStop(1, isEnemy ? 'rgba(255, 110, 118, 0.65)' : 'rgba(255, 242, 212, 0.55)');
    }
    ctx.fillStyle = trailGrad;
    ctx.fillRect(-trailLen, -3 * s, trailLen + 4 * s, 6 * s);

    if (pr.kind === 'poison_spit') {
      // Custom glowing toxic spit glob!
      const wobble = 1 + Math.sin(tAnim * 24 + pr.x * 4) * 0.14;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 11 * s);
      g.addColorStop(0, 'rgba(218, 255, 152, 0.95)');
      g.addColorStop(0.5, 'rgba(88, 214, 78, 0.7)');
      g.addColorStop(1, 'rgba(42, 128, 42, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 11 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7cf052';
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2 * s * wobble, 4.4 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecffb8';
      ctx.beginPath();
      ctx.arc(1.8 * s, -1.2 * s, 2 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (pr.kind === 'flame_wave') {
      // Sweeping fiery wave crescent!
      const wRad = Math.max(18 * s, pr.radius * pxPerTile * 0.95);
      const g = ctx.createLinearGradient(-12 * s, 0, 10 * s, 0);
      g.addColorStop(0, 'rgba(235, 59, 36, 0.15)');
      g.addColorStop(0.55, 'rgba(255, 146, 36, 0.85)');
      g.addColorStop(1, 'rgba(255, 246, 178, 0.98)');
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(4, 7 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-wRad * 0.45, 0, wRad * 0.72, -0.82, 0.82);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 250, 210, 0.92)';
      ctx.lineWidth = Math.max(1.8, 2.2 * s);
      ctx.beginPath();
      ctx.arc(-wRad * 0.42, 0, wRad * 0.75, -0.68, 0.68);
      ctx.stroke();
    } else {
      const pKey =
        pr.kind === 'fireball'
          ? 'proj_fireball'
          : pr.kind === 'arrow_poison'
            ? 'proj_arrow_poison'
            : pr.kind === 'arrow_paralysis'
              ? 'proj_arrow_para'
              : pr.kind === 'arcane_bolt'
                ? 'proj_arcane_bolt'
                : 'proj_arrow_reg';
      const pImg = assets.get(pKey);
      const sz = (pr.kind === 'fireball' ? 24 : pr.kind === 'arrow_heavy' ? 23 : 19) * s;

      if (isEnemy || pr.kind === 'fireball' || pr.kind === 'arcane_bolt') {
        const haloCol =
          pr.kind === 'fireball'
            ? 'rgba(255, 146, 48, 0.48)'
            : pr.kind === 'arcane_bolt'
              ? 'rgba(148, 224, 248, 0.45)'
              : 'rgba(235, 59, 73, 0.42)';
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, sz * 0.75);
        g.addColorStop(0, haloCol);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }

      if (pImg) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(pImg, -sz * 0.5, -sz * 0.5, sz, sz);
      } else {
        ctx.fillStyle = pr.color || '#f7d469';
        ctx.fillRect(-5 * s, -2 * s, 10 * s, 4 * s);
      }
    }

    ctx.restore();
  }

  private renderLighting(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    w: number,
    h: number,
    tAnim: number,
    glowingWindows: Array<{ wx: number; wy: number }>
  ): void {
    const core = rt.core;
    const lw = Math.max(64, Math.round(w * 0.68));
    const lh = Math.max(64, Math.round(h * 0.68));
    if (this.lightCanvas.width !== lw || this.lightCanvas.height !== lh) {
      this.lightCanvas.width = lw;
      this.lightCanvas.height = lh;
    }
    const lctx = this.lightCtx;
    if (lctx) {
      const sx = lw / w;
      const sy = lh / h;
      const ambient = AMBIENT_BY_SECTOR[core.currentSector] ?? 'rgb(98, 102, 126)';

      lctx.globalCompositeOperation = 'source-over';
      lctx.fillStyle = ambient;
      lctx.fillRect(0, 0, lw, lh);

      lctx.globalCompositeOperation = 'lighter';
      const drawPool = (wx: number, wy: number, radiusTiles: number, innerColor: string, midColor: string) => {
        const lx = (wx * pxPerTile + offX) * sx;
        const ly = (wy * pxPerTile + offY) * sy;
        const lr = radiusTiles * pxPerTile * sx;
        if (lx + lr < 0 || lx - lr > lw || ly + lr < 0 || ly - lr > lh) return;
        const grad = lctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
        grad.addColorStop(0, innerColor);
        grad.addColorStop(0.46, midColor);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.fillStyle = grad;
        lctx.beginPath();
        lctx.arc(lx, ly, lr, 0, Math.PI * 2);
        lctx.fill();
      };

      // Hero personal lantern/vision pool (crisp combat readability!)
      drawPool(rt.player.x, rt.player.y - 0.1, 5.2, 'rgba(176, 158, 132, 0.92)', 'rgba(72, 62, 54, 0.45)');

      // Map lights
      for (const l of core.lights) {
        const lt = core.tiles[l.y]?.[l.x];
        if (!lt || (lt.fog !== 2 && !(core.currentSector === 'village' && lt.sector === 'village'))) continue;
        const flick = this.lightFlicker(l, tAnim);
        const rad = l.radius * 0.95 * flick;
        const wx = l.x + 0.5;
        const wy = l.y + 0.35;
        if (l.color === 'spring') drawPool(wx, wy, rad, 'rgba(85, 232, 220, 0.9)', 'rgba(32, 128, 124, 0.48)');
        else if (l.color === 'boss') drawPool(wx, wy, rad, 'rgba(225, 72, 68, 0.86)', 'rgba(115, 28, 36, 0.42)');
        else if (l.color === 'mural') drawPool(wx, wy, rad, 'rgba(155, 130, 220, 0.8)', 'rgba(65, 52, 115, 0.36)');
        else if (l.color === 'village') drawPool(wx, wy, rad, 'rgba(195, 152, 86, 0.65)', 'rgba(92, 68, 36, 0.3)');
        else if (l.color === 'crimson_altar') drawPool(wx, wy, rad, 'rgba(184, 29, 49, 0.92)', 'rgba(184, 29, 49, 0.42)');
        else if (l.color === 'arcane') drawPool(wx, wy, rad, 'rgba(142, 130, 217, 0.88)', 'rgba(142, 130, 217, 0.38)');
        else if (l.color === 'miasma') drawPool(wx, wy, rad, 'rgba(109, 143, 52, 0.78)', 'rgba(109, 143, 52, 0.34)');
        else if (l.color === 'brazier') drawPool(wx, wy, rad, 'rgba(245, 180, 68, 0.96)', 'rgba(245, 180, 68, 0.46)');
        else if (l.color === 'forge') drawPool(wx, wy, rad, 'rgba(255, 132, 48, 0.94)', 'rgba(184, 62, 24, 0.44)');
        else if (l.color === 'banner') drawPool(wx, wy, rad, 'rgba(220, 68, 76, 0.82)', 'rgba(120, 26, 36, 0.36)');
        else if (l.color === 'ember') drawPool(wx, wy, rad, 'rgba(255, 118, 42, 0.92)', 'rgba(168, 52, 22, 0.42)');
        else if (l.color === 'balthazar') drawPool(wx, wy, rad, 'rgba(255, 204, 88, 0.95)', 'rgba(196, 78, 42, 0.46)');
        else if (l.color === 'blood_gold') drawPool(wx, wy, rad, 'rgba(245, 168, 72, 0.92)', 'rgba(176, 38, 48, 0.46)');
        else drawPool(wx, wy, rad, 'rgba(240, 168, 78, 0.94)', 'rgba(122, 70, 28, 0.46)');
      }

      // Cozy cottage window glows
      for (const win of glowingWindows) {
        drawPool(win.wx, win.wy, 2.2, 'rgba(185, 132, 62, 0.58)', 'rgba(82, 54, 24, 0.24)');
      }

      // Burning / toxic pools light up darkness
      for (const pool of rt.pools) {
        if (pool.kind === 'fire') {
          const flick = 1 + Math.sin(tAnim * 12 + pool.x * 2.1) * 0.08;
          drawPool(pool.x, pool.y, (pool.radius + 2.2) * flick, 'rgba(255, 166, 62, 0.9)', 'rgba(168, 58, 22, 0.4)');
        } else if (pool.kind === 'poison') {
          drawPool(pool.x, pool.y, pool.radius + 1.4, 'rgba(88, 214, 96, 0.58)', 'rgba(32, 112, 46, 0.24)');
        }
      }

      // Dynamic projectile light pools
      for (const pr of rt.projectiles) {
        if (pr.kind === 'fireball' || pr.kind === 'flame_wave') {
          drawPool(pr.x, pr.y, 3.2, 'rgba(255, 182, 76, 0.95)', 'rgba(185, 70, 24, 0.45)');
        } else if (pr.kind === 'arcane_bolt') {
          drawPool(pr.x, pr.y, 2.5, 'rgba(142, 130, 217, 0.85)', 'rgba(88, 130, 198, 0.35)');
        } else if (pr.kind === 'poison_spit') {
          drawPool(pr.x, pr.y, 1.9, 'rgba(110, 232, 92, 0.72)', 'rgba(36, 128, 42, 0.28)');
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.lightCanvas, 0, 0, w, h);
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    }

    // Additive screen halos for crisp flickering warmth
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const drawHalo = (wx: number, wy: number, radiusTiles: number, col: string) => {
      const cx = wx * pxPerTile + offX;
      const cy = wy * pxPerTile + offY;
      const r = radiusTiles * pxPerTile;
      if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) return;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };

    for (const l of core.lights) {
      const lt = core.tiles[l.y]?.[l.x];
      if (!lt || (lt.fog !== 2 && !(core.currentSector === 'village' && lt.sector === 'village'))) continue;
      const f = this.lightFlicker(l, tAnim);
      const wx = l.x + 0.5;
      const wy = l.y + (l.color === 'village' ? -0.1 : 0.2);
      if (l.color === 'torch') drawHalo(wx, wy, 1.85 * f, 'rgba(245, 165, 65, 0.17)');
      else if (l.color === 'brazier') drawHalo(wx, wy, 2.2 * f, 'rgba(245, 180, 68, 0.2)');
      else if (l.color === 'village' && core.tiles[l.y]?.[l.x]?.kind === 'lantern') {
        drawHalo(wx + 0.18, wy, 1.9 * f, 'rgba(245, 192, 92, 0.18)');
      } else if (l.color === 'spring') drawHalo(wx, wy, 3.2, 'rgba(80, 228, 218, 0.15)');
      else if (l.color === 'boss') drawHalo(wx, wy, 2.2, 'rgba(235, 59, 73, 0.15)');
      else if (l.color === 'crimson_altar') drawHalo(wx, wy, 2.6, 'rgba(184, 29, 49, 0.18)');
      else if (l.color === 'arcane') drawHalo(wx, wy, 2.2, 'rgba(142, 130, 217, 0.16)');
      else if (l.color === 'miasma') drawHalo(wx, wy, 2.0, 'rgba(109, 143, 52, 0.13)');
      else if (l.color === 'forge') drawHalo(wx, wy, 2.8 * f, 'rgba(255, 132, 48, 0.2)');
      else if (l.color === 'balthazar') drawHalo(wx, wy, 2.9, 'rgba(255, 204, 92, 0.22)');
      else if (l.color === 'blood_gold') drawHalo(wx, wy, 2.8, 'rgba(235, 92, 72, 0.2)');
    }
    for (const win of glowingWindows) {
      drawHalo(win.wx, win.wy, 1.15, 'rgba(245, 190, 92, 0.12)');
    }
    for (const pool of rt.pools) {
      if (pool.kind === 'fire') drawHalo(pool.x, pool.y, pool.radius + 1.2 + 0.12 * s, 'rgba(255, 152, 54, 0.18)');
    }
    ctx.restore();
  }

  private lightFlicker(l: MapLight, tAnim: number): number {
    if (l.color === 'torch' || l.color === 'village' || l.color === 'brazier' || l.color === 'forge') {
      return 1 + Math.sin(tAnim * 6.8 + l.x * 2.1) * 0.05 + Math.sin(tAnim * 12.1 + l.y * 1.3) * 0.028;
    }
    if (l.color === 'boss' || l.color === 'crimson_altar') return 1 + Math.sin(tAnim * 3.8) * 0.08;
    if (l.color === 'arcane' || l.color === 'miasma') return 1 + Math.sin(tAnim * 2.9 + l.x) * 0.06;
    return 1;
  }

  private drawNameTag(ctx: CanvasRenderingContext2D, cx: number, topY: number, name: string, s: number): void {
    ctx.save();
    const fontSize = Math.round(6.6 * s);
    ctx.font = `600 ${fontSize}px "Inter", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(name).width;
    const padX = Math.round(6 * s);
    const pw = textW + padX * 2;
    const ph = fontSize + Math.round(6 * s);
    const bx = Math.round(cx - pw * 0.5);
    const by = Math.round(topY - ph);

    ctx.fillStyle = 'rgba(14, 12, 20, 0.84)';
    drawRoundedRectPath(ctx, bx, by, pw, ph, Math.round(4 * s));
    ctx.fill();
    ctx.strokeStyle = 'rgba(214, 184, 118, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#efe4cc';
    ctx.fillText(name, cx, by + ph * 0.5 + 0.5);
    ctx.restore();
  }

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number
  ): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const ft of rt.floatingTexts) {
      const p = clamp(1 - ft.life / Math.max(0.01, ft.maxLife), 0, 1);
      const pop = p < 0.16 ? easeOutBack(p / 0.16) : 1;
      const alpha = p < 0.65 ? 1 : clamp(1 - (p - 0.65) / 0.35, 0, 1);
      const fx = ft.x * pxPerTile + offX;
      const fy = ft.y * pxPerTile + offY - Math.round(14 * s);
      const fontSize = Math.max(11, Math.round(8.2 * s * ft.scale * pop));

      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px "Inter", "Segoe UI", sans-serif`;
      ctx.lineWidth = Math.max(2.5, 2.4 * s);
      ctx.strokeStyle = '#121018';
      ctx.strokeText(ft.text, fx, fy);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, fx, fy);
    }
    ctx.restore();
  }

  private drawInteractPrompt(
    ctx: CanvasRenderingContext2D,
    prompt: RtInteractPrompt,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number
  ): void {
    const cx = prompt.x * pxPerTile + offX;
    const bob = Math.sin(tAnim * 4.5) * 2.2 * s;
    const headLift = prompt.kind === 'npc' ? 42 * s : 32 * s;
    const anchorY = prompt.y * pxPerTile + offY - Math.round(headLift) + bob;
    const hasProgress = prompt.progress !== undefined && prompt.progress > 0;

    ctx.save();
    const labelFont = Math.max(11, Math.round(7.4 * s));
    const subFont = Math.max(10, Math.round(6.1 * s));
    ctx.font = `700 ${labelFont}px "Inter", "Segoe UI", sans-serif`;
    const labelW = ctx.measureText(prompt.label).width;
    let subW = 0;
    if (prompt.sublabel) {
      ctx.font = `500 ${subFont}px "Inter", "Segoe UI", sans-serif`;
      subW = ctx.measureText(prompt.sublabel).width;
    }

    const keySize = Math.max(18, Math.round(14 * s));
    const padX = Math.round(7 * s);
    const gap = Math.round(6 * s);
    const textColW = Math.max(labelW, subW);
    const pillW = Math.round(padX * 2 + keySize + gap + textColW);
    const pillH = Math.round((prompt.sublabel ? labelFont + subFont + 11 : Math.max(keySize, labelFont) + 8) + (hasProgress ? 5 : 0));
    const bx = Math.round(cx - pillW * 0.5);
    const by = Math.round(anchorY - pillH);

    // HD dark-obsidian + antique-brass frosted pill with subtle outer glow
    ctx.imageSmoothingEnabled = true;
    ctx.save();
    ctx.shadowColor = hasProgress ? 'rgba(88, 207, 133, 0.35)' : 'rgba(212, 162, 89, 0.28)';
    ctx.shadowBlur = 10 * Math.max(0.8, s * 0.7);
    ctx.fillStyle = 'rgba(16, 14, 22, 0.90)';
    drawRoundedRectPath(ctx, bx, by, pillW, pillH, Math.round(6 * s));
    ctx.fill();
    ctx.restore();

    // Crisp hairline brass border + faint inner top sheen
    ctx.fillStyle = 'rgba(255, 240, 204, 0.06)';
    drawRoundedRectPath(ctx, bx + 1, by + 1, pillW - 2, Math.max(4, pillH * 0.44), Math.round(5 * s));
    ctx.fill();

    ctx.strokeStyle = hasProgress ? '#58cf85' : '#d4a259';
    ctx.lineWidth = Math.max(1.2, s * 0.8);
    drawRoundedRectPath(ctx, bx, by, pillW, pillH, Math.round(6 * s));
    ctx.stroke();

    // Pointer chevron matching obsidian + brass edge
    ctx.fillStyle = 'rgba(16, 14, 22, 0.90)';
    ctx.beginPath();
    ctx.moveTo(cx - 5 * s, by + pillH - 0.5);
    ctx.lineTo(cx + 5 * s, by + pillH - 0.5);
    ctx.lineTo(cx, by + pillH + 5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hasProgress ? '#58cf85' : '#d4a259';
    ctx.lineWidth = Math.max(1.0, s * 0.7);
    ctx.beginPath();
    ctx.moveTo(cx - 4.5 * s, by + pillH);
    ctx.lineTo(cx, by + pillH + 4.8 * s);
    ctx.lineTo(cx + 4.5 * s, by + pillH);
    ctx.stroke();

    // [E] antique-brass keycap chip
    const kx = bx + padX;
    const ky = Math.round(by + (pillH - (hasProgress ? 5 : 0) - keySize) * 0.5);
    const kGrad = ctx.createLinearGradient(kx, ky, kx, ky + keySize);
    kGrad.addColorStop(0, '#322836');
    kGrad.addColorStop(1, '#1c1722');
    ctx.fillStyle = kGrad;
    drawRoundedRectPath(ctx, kx, ky, keySize, keySize, Math.round(3.5 * s));
    ctx.fill();
    ctx.strokeStyle = '#d4a259';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.font = `800 ${Math.max(10, Math.round(7.4 * s))}px "Inter", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff2cc';
    ctx.fillText('E', kx + keySize * 0.5, ky + keySize * 0.5 + 0.5);

    // Label & optional sublabel
    const tx = kx + keySize + gap;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (prompt.sublabel) {
      ctx.font = `700 ${labelFont}px "Inter", "Segoe UI", sans-serif`;
      ctx.fillStyle = '#f5ecd8';
      ctx.fillText(prompt.label, tx, by + Math.round(labelFont * 0.5 + 4));
      ctx.font = `500 ${subFont}px "Inter", "Segoe UI", sans-serif`;
      ctx.fillStyle = '#b9c0cc';
      ctx.fillText(prompt.sublabel, tx, by + Math.round(labelFont + subFont * 0.5 + 6));
    } else {
      ctx.font = `700 ${labelFont}px "Inter", "Segoe UI", sans-serif`;
      ctx.fillStyle = '#f5ecd8';
      ctx.fillText(prompt.label, tx, by + Math.round((pillH - (hasProgress ? 5 : 0)) * 0.5) + 0.5);
    }

    // Disarm progress bar (linear across pill bottom)
    if (hasProgress && prompt.progress !== undefined) {
      const prg = clamp(prompt.progress, 0, 1);
      const barX = bx + 4;
      const barY = by + pillH - 5;
      const barW = pillW - 8;
      ctx.fillStyle = '#1b2420';
      ctx.fillRect(barX, barY, barW, 3);
      ctx.fillStyle = '#58cf85';
      ctx.fillRect(barX, barY, Math.round(barW * prg), 3);
    }

    ctx.restore();
  }

  private drawVignettes(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    w: number,
    h: number,
    tAnim: number
  ): void {
    const maxHp = Math.max(1, rt.playerMaxHpCached || 100);
    const hpRatio = rt.core.player.hp / maxHp;
    const lowHp = hpRatio <= 0.28 || rt.ainsharTrialActive;

    // Gentle framing vignette or low-HP heartbeat crimson pulse
    if (lowHp) {
      // Realistic double-pulse heartbeat
      const beatCycle = (tAnim * 1.45) % 1;
      const beat =
        beatCycle < 0.14
          ? Math.sin((beatCycle / 0.14) * Math.PI)
          : beatCycle > 0.2 && beatCycle < 0.34
            ? Math.sin(((beatCycle - 0.2) / 0.14) * Math.PI) * 0.72
            : 0;
      const alpha = 0.22 + beat * 0.26;
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.22, w * 0.5, h * 0.5, w * 0.68);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(184, 29, 49, ${alpha.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.33, w * 0.5, h * 0.5, w * 0.74);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(8, 7, 14, 0.34)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Combat / hit / parry edge flash vignette (blends state & event flashes)
    const stateAlpha = rt.screenFlashAlpha > 0.005 ? clamp(rt.screenFlashAlpha, 0, 0.36) : 0;
    const useState = stateAlpha >= this.extraFlashAlpha;
    const flashAlpha = useState ? stateAlpha : this.extraFlashAlpha;
    if (flashAlpha > 0.005) {
      const rgb = useState ? parseColorRgb(rt.screenFlashColor) : this.extraFlashColor;
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.26, w * 0.5, h * 0.5, w * 0.68);
      grad.addColorStop(0, `rgba(${rgb}, 0)`);
      grad.addColorStop(0.65, `rgba(${rgb}, ${(flashAlpha * 0.28).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, ${flashAlpha.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawReticle(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    aimX: number,
    aimY: number,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number
  ): void {
    // Check if reticle hovers directly over an alive enemy for subtle crimson lock-on tint
    const wx = (aimX - offX) / Math.max(1, pxPerTile);
    const wy = (aimY - offY) / Math.max(1, pxPerTile);
    let onEnemy = false;
    for (const e of rt.enemies) {
      if (!e.alive || e.isDummy) continue;
      if (Math.hypot(e.x - wx, e.y - wy) <= Math.max(0.55, e.radius + 0.32)) {
        onEnemy = true;
        break;
      }
    }

    const r = (6.8 + this.reticlePulse * 3.6) * Math.max(0.85, s * 0.72);
    const tickLen = 4.5 * Math.max(0.85, s * 0.72);
    const col = onEnemy ? '#eb3b49' : '#d4a259';
    const coreDot = onEnemy ? '#ff9aa2' : '#fff2c6';

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.translate(aimX, aimY);

    // Subtle dark-obsidian backing halo + soft brass/crimson glow
    ctx.fillStyle = 'rgba(16, 14, 22, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = onEnemy ? 'rgba(235, 59, 73, 0.55)' : 'rgba(212, 162, 89, 0.42)';
    ctx.shadowBlur = 7;

    ctx.strokeStyle = 'rgba(16, 14, 22, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // 4 cardinal antique-brass ticks (angled slightly into diamond lock brackets on enemy!)
    const baseRot = onEnemy ? Math.PI / 4 : 0;
    for (let i = 0; i < 4; i++) {
      const a = baseRot + (i * Math.PI) / 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.strokeStyle = 'rgba(16, 14, 22, 0.9)';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(cos * (r - 1.4), sin * (r - 1.4));
      ctx.lineTo(cos * (r + tickLen), sin * (r + tickLen));
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cos * (r - 1.4), sin * (r - 1.4));
      ctx.lineTo(cos * (r + tickLen), sin * (r + tickLen));
      ctx.stroke();
    }

    // Crisp center pip
    ctx.fillStyle = '#100e16';
    ctx.beginPath();
    ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = coreDot;
    ctx.beginPath();
    ctx.arc(0, 0, 1.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
