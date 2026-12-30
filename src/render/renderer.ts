import { ITEMS } from '../content/items.ts';
import { MONSTERS } from '../content/monsters.ts';
import type { GameEvent, GameState, TileKind } from '../core/types/index.ts';
import type { Point } from '../core/world/pathfinding.ts';
import { getActiveWeapon, isSkillUnlocked } from '../core/combat/stats.ts';
import { hasStatus } from '../core/combat/statuses.ts';
import { isMonsterHiddenFromPlayer } from '../core/world/grid.ts';
import { assets } from './assets.ts';
import { drawHeroMapSprite } from './heroSprite.ts';

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface FlashEffect {
  entityId: string;
  timer: number;
}

interface SlashEffect {
  x: number;
  y: number;
  angle: number;
  life: number;
  maxLife: number;
  crit: boolean;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface AmbientParticle {
  active: boolean;
  x: number; // world tile coords
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  kind: 'ember' | 'firefly' | 'sparkle' | 'smoke' | 'poison_wisp';
  phase: number;
}

interface StepAnim {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  x: number;
  y: number;
  hop: number; // 0..1 vertical footstep bounce arc
  elapsed: number;
  duration: number;
}

interface LungeAnim {
  dx: number;
  dy: number;
  life: number;
  maxLife: number;
}

type WeaponVisualKind = 'sword' | 'dagger' | 'spear' | 'bow' | 'staff';

interface WeaponAnim {
  kind: 'slash' | 'stab' | 'thrust' | 'shoot' | 'cast' | 'swap' | 'melee_pending' | 'punch' | 'kick';
  dirX: number;
  dirY: number;
  elapsed: number;
  duration: number;
  crit: boolean;
  comboFlip: boolean;
}

interface ShieldAnim {
  elapsed: number;
  duration: number;
}

interface WeaponSpec {
  assetKey: string;
  gripX: number;
  gripY: number;
  restAngle: number;
  handOffsetX: number;
  handOffsetY: number;
}

const WEAPON_SPECS: Record<WeaponVisualKind, WeaponSpec> = {
  sword: {
    assetKey: 'weapon_sword',
    gripX: 6.5,
    gripY: 21.5,
    restAngle: 0.22,
    handOffsetX: 0,
    handOffsetY: 0,
  },
  dagger: {
    assetKey: 'weapon_dagger',
    gripX: 6.5,
    gripY: 17.5,
    restAngle: 0.34,
    handOffsetX: 0.5,
    handOffsetY: 0.5,
  },
  spear: {
    assetKey: 'weapon_spear',
    gripX: 14,
    gripY: 22,
    restAngle: 0.42,
    handOffsetX: -0.5,
    handOffsetY: 0.5,
  },
  bow: {
    assetKey: 'weapon_bow',
    gripX: 15,
    gripY: 14,
    restAngle: 0,
    handOffsetX: 1.0,
    handOffsetY: -0.5,
  },
  staff: {
    assetKey: 'weapon_staff',
    gripX: 12,
    gripY: 21,
    restAngle: 0.1,
    handOffsetX: 0.5,
    handOffsetY: 0,
  },
};

function resolveWeaponVisual(itemId: string): WeaponVisualKind {
  if (itemId === 'iron_spear') return 'spear';
  const kind = ITEMS[itemId]?.weaponKind;
  if (kind === 'spear') return 'spear';
  if (kind === 'dagger') return 'dagger';
  if (kind === 'bow') return 'bow';
  if (kind === 'staff') return 'staff';
  return 'sword';
}

function resolveWeaponAssetKey(itemId: string, vKind: WeaponVisualKind): string {
  if (itemId === 'wand_of_random_spirits') return 'weapon_wand_spirits';
  if (itemId === 'lakiratas_sword' || itemId === 'lakiratas_relic_sword') return 'weapon_lakiratas_sword';
  if (itemId === 'goblin_lord_glaive') return 'weapon_lord_glaive';
  if (itemId === 'heavy_greatsword') return 'weapon_heavy_greatsword';
  if (itemId === 'orc_cleaver') return 'weapon_orc_cleaver';
  if (itemId === 'orc_war_spear') return 'weapon_orc_war_spear';
  return WEAPON_SPECS[vKind].assetKey;
}

function getFloor2BaseTileKey(sector: GameState['currentSector'], variant: number): string | null {
  if (sector === 'f2_boss_sanctum' || sector === 'lakiratas_altar') {
    return `obsidian_floor_${variant % 2}`;
  }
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
  if (sector.startsWith('f3_') || sector === 'floor4_stairs') {
    return `basalt_floor_${variant % 4}`;
  }
  if (sector === 'f4_balthazar_arena' || sector === 'f4_boss_arena') {
    return `obsidian_floor_${variant % 2}`;
  }
  if (sector.startsWith('f4_') || sector === 'floor5_stairs') {
    return `ash_floor_${variant % 4}`;
  }
  if (sector === 'f5_blood_plateau' || sector === 'f5_blood_sanctum' || sector === 'f5_secret_chapel') {
    return `obsidian_floor_${variant % 2}`;
  }
  if (sector.startsWith('f5_') || sector === 'floor6_stairs') {
    return `basalt_floor_${variant % 4}`;
  }
  return null;
}

function easeOutCubic(t: number): number {
  const k = 1 - Math.max(0, Math.min(1, t));
  return 1 - k * k * k;
}

function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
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

export class GameRenderer {
  private floats: FloatingText[] = [];
  private flashes: FlashEffect[] = [];
  private slashes: SlashEffect[] = [];
  private sparks: SparkParticle[] = [];
  private ambient: AmbientParticle[] = [];
  private visualPos = new Map<string, StepAnim>();
  private lunges = new Map<string, LungeAnim>();
  private heroFacingDir: 1 | -1 = 1;
  private heroWalkPhase = 0;
  private stepParity: 1 | -1 = 1;
  private lastActiveWeaponId: string | null | undefined = undefined;
  private weaponAnim: WeaponAnim | null = null;
  private shieldAnim: ShieldAnim | null = null;
  private blockBlend = 0;
  private comboToggle = false;
  private lastAttackDir = { dx: 1, dy: 0 };
  private bowNoStringCanvas: HTMLCanvasElement | null = null;

  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D | null;

  private shakeTime = 0;
  private shakeIntensity = 0;
  private hitStop = 0;
  private screenFlashColor = '210, 45, 55';
  private screenFlashAlpha = 0;
  private camX = 0;
  private camY = 0;
  private camInit = false;
  private animTime = 0;
  private tileSize = 32;
  private scale = 2;

  constructor() {
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = 320;
    this.lightCanvas.height = 180;
    this.lightCtx = this.lightCanvas.getContext('2d');
    for (let i = 0; i < 48; i++) {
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

  private triggerScreenFlash(color: string, alpha: number) {
    const clamped = Math.min(0.36, Math.max(0, alpha));
    if (clamped >= this.screenFlashAlpha) {
      this.screenFlashColor = color;
      this.screenFlashAlpha = clamped;
    }
  }

  public consumeEvents(events: GameEvent[]) {
    for (const ev of events) {
      const evType: string = ev.type;
      if (ev.type === 'MOVE') {
        this.stepParity = this.stepParity === 1 ? -1 : 1;
      } else if (ev.type === 'ATTACK' && ev.x !== undefined && ev.y !== undefined && ev.targetX !== undefined && ev.targetY !== undefined) {
        const rawDx = ev.targetX - ev.x;
        const rawDy = ev.targetY - ev.y;
        const len = Math.hypot(rawDx, rawDy) || 1;
        const dirX = rawDx / len;
        const dirY = rawDy / len;
        this.lastAttackDir = { dx: dirX, dy: dirY };
        if (Math.sign(rawDx) !== 0) this.heroFacingDir = rawDx < 0 ? -1 : 1;

        if (ev.text === 'bow') {
          this.weaponAnim = {
            kind: 'shoot',
            dirX,
            dirY,
            elapsed: 0,
            duration: 0.28,
            crit: !!ev.crit,
            comboFlip: false,
          };
          this.lunges.set('player', { dx: -dirX * 0.35, dy: -dirY * 0.35, life: 0.14, maxLife: 0.14 });
        } else if (ev.text === 'cast') {
          this.weaponAnim = {
            kind: 'cast',
            dirX,
            dirY,
            elapsed: 0,
            duration: 0.3,
            crit: !!ev.crit,
            comboFlip: false,
          };
          this.lunges.set('player', { dx: dirX * 0.45, dy: dirY * 0.45, life: 0.16, maxLife: 0.16 });
          for (let i = 0; i < 6; i++) {
            const ang = Math.atan2(dirY, dirX) + (Math.random() - 0.5) * 0.9;
            const spd = 1.1 + Math.random() * 1.8;
            this.sparks.push({
              x: ev.x + 0.5 + dirX * 0.35,
              y: ev.y + 0.25 + dirY * 0.2,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.4,
              color: i % 2 === 0 ? '#fff2b2' : '#eb3b49',
              size: 2,
              life: 0.22 + Math.random() * 0.16,
              maxLife: 0.38,
            });
          }
        } else {
          const dx = Math.sign(rawDx);
          const dy = Math.sign(rawDy);
          if (dx !== 0 || dy !== 0) {
            this.lunges.set('player', { dx, dy, life: 0.2, maxLife: 0.2 });
          }
          this.comboToggle = !this.comboToggle;
          this.weaponAnim = {
            kind: 'melee_pending',
            dirX,
            dirY,
            elapsed: 0,
            duration: 0.26,
            crit: !!ev.crit,
            comboFlip: this.comboToggle,
          };
        }
      } else if (ev.type === 'DAMAGE' && ev.x !== undefined && ev.y !== undefined) {
        this.floats.push({
          x: ev.x,
          y: ev.y,
          text: ev.amount === 0 ? '0' : `-${ev.amount}`,
          color: ev.entityId === 'player' ? '#eb3b49' : ev.crit ? '#fff2b2' : '#f5cc53',
          life: 0.9,
          maxLife: 0.9,
        });
        if (ev.entityId) this.flashes.push({ entityId: ev.entityId, timer: 0.14 });
        if ((ev.amount ?? 0) > 0) {
          const baseAng =
            ev.entityId === 'player'
              ? (Math.random() - 0.5) * 1.4 - 0.5
              : Math.atan2(this.lastAttackDir.dy, this.lastAttackDir.dx) + (this.comboToggle ? 0.28 : -0.28);
          this.slashes.push({
            x: ev.x,
            y: ev.y,
            angle: baseAng,
            life: 0.18,
            maxLife: 0.18,
            crit: !!ev.crit,
          });
          const count = ev.crit ? 8 : 5;
          for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.8 + Math.random() * 2.2;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.45,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.6,
              color: i % 2 === 0 ? (ev.crit ? '#fff2b2' : '#eb3b49') : '#b81d31',
              size: ev.crit ? 3 : 2,
              life: 0.25 + Math.random() * 0.2,
              maxLife: 0.45,
            });
          }
        }
        if ((ev.amount ?? 0) >= 8 || ev.crit) {
          this.shakeTime = Math.max(this.shakeTime, 0.16);
          this.shakeIntensity = Math.max(this.shakeIntensity, ev.crit ? 4 : 2);
          this.hitStop = Math.max(this.hitStop, 0.065);
        }
        if (ev.entityId === 'player' && (ev.amount ?? 0) >= 10) {
          this.triggerScreenFlash('210, 45, 55', 0.32);
          this.shakeTime = Math.max(this.shakeTime, 0.22);
          this.shakeIntensity = Math.max(this.shakeIntensity, 4.5);
        } else if (ev.crit) {
          this.triggerScreenFlash('245, 168, 48', 0.24);
          this.shakeTime = Math.max(this.shakeTime, 0.18);
          this.shakeIntensity = Math.max(this.shakeIntensity, 4);
        }
      } else if (evType === 'PLAYER_HIT' || evType === 'PLAYER_DAMAGE') {
        if (evType === 'PLAYER_DAMAGE' || (ev.amount ?? 0) >= 10) {
          this.triggerScreenFlash('210, 45, 55', 0.32);
          this.shakeTime = Math.max(this.shakeTime, 0.22);
          this.shakeIntensity = Math.max(this.shakeIntensity, 4.5);
        } else if (ev.crit) {
          this.triggerScreenFlash('245, 168, 48', 0.24);
          this.shakeTime = Math.max(this.shakeTime, 0.18);
          this.shakeIntensity = Math.max(this.shakeIntensity, 4);
        }
      } else if (evType === 'TRAP_FIRE') {
        this.triggerScreenFlash('210, 45, 55', 0.28);
        this.shakeTime = Math.max(this.shakeTime, 0.2);
        this.shakeIntensity = Math.max(this.shakeIntensity, 4);
      } else if (evType === 'BARREL_BURST') {
        this.triggerScreenFlash('245, 152, 42', 0.34);
        this.shakeTime = Math.max(this.shakeTime, 0.3);
        this.shakeIntensity = Math.max(this.shakeIntensity, 6);
        if (ev.x !== undefined && ev.y !== undefined) {
          const colors = ['#fff2b2', '#f5cc53', '#eb3b49', '#bf6638', '#291c15'];
          for (let i = 0; i < 18; i++) {
            const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
            const spd = 1.6 + Math.random() * 2.8;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.45,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.8,
              color: colors[i % colors.length]!,
              size: i % 3 === 0 ? 3 : 2,
              life: 0.28 + Math.random() * 0.28,
              maxLife: 0.56,
            });
          }
        }
      } else if (evType === 'BARRICADE_BREAK') {
        this.shakeTime = Math.max(this.shakeTime, 0.16);
        this.shakeIntensity = Math.max(this.shakeIntensity, 3.5);
        if (ev.x !== undefined && ev.y !== undefined) {
          const splinters = ['#78543a', '#997553', '#4a3222', '#dcc8a2', '#8c8478'];
          for (let i = 0; i < 12; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.9 + Math.random() * 2.2;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.5,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.7,
              color: splinters[i % splinters.length]!,
              size: i % 2 === 0 ? 2.5 : 2,
              life: 0.26 + Math.random() * 0.24,
              maxLife: 0.5,
            });
          }
        }
      } else if (
        ev.type === 'MISS' ||
        ev.type === 'BLOCK' ||
        ev.type === 'DEFLECT' ||
        ev.type === 'ENDURANCE' ||
        ev.type === 'ARROW_CAUGHT' ||
        ev.type === 'HEAL'
      ) {
        if (ev.x !== undefined && ev.y !== undefined) {
          this.floats.push({
            x: ev.x,
            y: ev.y,
            text: ev.text ?? (ev.amount ? `+${ev.amount}` : ''),
            color: ev.type === 'HEAL' ? '#7cf0e4' : ev.type === 'ENDURANCE' ? '#fff2b2' : '#a8b0bd',
            life: 1.0,
            maxLife: 1.0,
          });
        }
        if ((ev.type === 'BLOCK' || ev.type === 'DEFLECT') && ev.x !== undefined && ev.y !== undefined) {
          this.shieldAnim = { elapsed: 0, duration: 0.24 };
          for (let i = 0; i < 6; i++) {
            const ang = (Math.random() - 0.5) * 2.2 - Math.PI * 0.5;
            const spd = 1.0 + Math.random() * 1.9;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.38,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.3,
              color: i % 2 === 0 ? '#fff2b2' : '#a8b0bd',
              size: 2,
              life: 0.2 + Math.random() * 0.16,
              maxLife: 0.36,
            });
          }
        }
        if (ev.type === 'ENDURANCE') {
          this.shakeTime = 0.25;
          this.shakeIntensity = 5;
          this.hitStop = 0.12;
        }
      } else if (ev.type === 'BOSS_PHASE' || ev.type === 'FIREBALL' || ev.type === 'PILLAR_STUN') {
        this.shakeTime = ev.type === 'PILLAR_STUN' ? 0.4 : 0.35;
        this.shakeIntensity = ev.type === 'PILLAR_STUN' ? 7 : 6;
        if (ev.x !== undefined && ev.y !== undefined && ev.text) {
          this.floats.push({
            x: ev.x,
            y: ev.y,
            text: ev.text,
            color: ev.type === 'PILLAR_STUN' ? '#f7d469' : '#ff8578',
            life: 1.4,
            maxLife: 1.4,
          });
        }
        if (ev.type === 'PILLAR_STUN' && ev.x !== undefined && ev.y !== undefined) {
          for (let i = 0; i < 12; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.2 + Math.random() * 2.4;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.45,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.5,
              color: i % 2 === 0 ? '#c4b89c' : '#8a8275',
              size: 3,
              life: 0.32 + Math.random() * 0.25,
              maxLife: 0.58,
            });
          }
        }
      } else if (ev.type === 'BLOCK_IMPACT' || ev.type === 'SHOVE_IMPACT') {
        if (ev.x !== undefined && ev.y !== undefined) {
          const isBlock = ev.type === 'BLOCK_IMPACT';
          if (isBlock) this.shieldAnim = { elapsed: 0, duration: 0.28 };
          for (let i = 0; i < 9; i++) {
            const ang = isBlock ? Math.random() * Math.PI * 2 : (Math.random() - 0.5) * 1.4;
            const dx = ev.targetX !== undefined ? Math.sign(ev.targetX - ev.x) : 1;
            const spd = isBlock ? 1.4 + Math.random() * 2.1 : 1.8 + Math.random() * 2.0;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.4,
              vx: (isBlock ? Math.cos(ang) : dx * Math.abs(Math.cos(ang))) * spd,
              vy: Math.sin(ang) * spd - 0.2,
              color: isBlock ? (i % 2 === 0 ? '#fff2b2' : '#7cf0e4') : i % 2 === 0 ? '#e6dcc8' : '#b8ad96',
              size: isBlock ? 2.5 : 2,
              life: 0.24 + Math.random() * 0.16,
              maxLife: 0.4,
            });
          }
        }
      }
    }
  }

  public screenToTile(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const sx = (clientX - rect.left) * (canvas.width / Math.max(1, rect.width));
    const sy = (clientY - rect.top) * (canvas.height / Math.max(1, rect.height));
    const step = this.tileSize * this.scale;
    const tx = Math.floor((sx + this.camX) / step);
    const ty = Math.floor((sy + this.camY) / step);
    return { x: tx, y: ty };
  }

  private spawnFootstepPuffs(x: number, y: number, tileKind?: TileKind) {
    const isGrassOrDirt = tileKind === 'grass' || tileKind === 'dirt_path';
    const isWater = tileKind === 'water_shallow' || tileKind === 'water_deep';
    const c1 = isWater ? '#7cf0e4' : isGrassOrDirt ? '#8c7a62' : '#8d93a1';
    const c2 = isWater ? '#b2fff5' : isGrassOrDirt ? '#6e5f4d' : '#686e7d';
    const count = 3 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const ang = Math.PI + (Math.random() - 0.5) * 1.8;
      const spd = 0.25 + Math.random() * 0.55;
      this.sparks.push({
        x: x + 0.35 + Math.random() * 0.3,
        y: y + 0.8 + (Math.random() - 0.5) * 0.08,
        vx: Math.cos(ang) * spd * this.heroFacingDir,
        vy: isWater ? -0.8 - Math.random() * 0.6 : -0.35 - Math.random() * 0.35,
        color: i % 2 === 0 ? c1 : c2,
        size: isWater ? 1.5 : 2,
        life: 0.22 + Math.random() * 0.16,
        maxLife: 0.38,
      });
    }
  }

  private updateEntityVisual(
    id: string,
    tx: number,
    ty: number,
    dt: number,
    duration: number,
    stepTileKind?: TileKind
  ): StepAnim {
    let anim = this.visualPos.get(id);
    if (!anim || Math.hypot(tx - anim.toX, ty - anim.toY) > 2.2) {
      anim = { fromX: tx, fromY: ty, toX: tx, toY: ty, x: tx, y: ty, hop: 0, elapsed: duration, duration };
      this.visualPos.set(id, anim);
      return anim;
    }
    if (anim.toX !== tx || anim.toY !== ty) {
      if (id === 'player') {
        this.spawnFootstepPuffs(anim.toX, anim.toY, stepTileKind);
      }
      anim.fromX = anim.x;
      anim.fromY = anim.y;
      anim.toX = tx;
      anim.toY = ty;
      anim.elapsed = 0;
      anim.duration = duration;
    }
    anim.elapsed = Math.min(anim.duration, anim.elapsed + dt);
    const t = anim.duration > 0 ? anim.elapsed / anim.duration : 1;
    const ease = 1 - (1 - t) * (1 - t);
    anim.x = anim.fromX + (anim.toX - anim.fromX) * ease;
    anim.y = anim.fromY + (anim.toY - anim.fromY) * ease;
    anim.hop = t < 1 ? Math.sin(t * Math.PI) : 0;
    return anim;
  }

  private getLungeOffset(id: string): { ox: number; oy: number } {
    const l = this.lunges.get(id);
    if (!l || l.life <= 0) return { ox: 0, oy: 0 };
    const prog = 1 - l.life / l.maxLife;
    const amp = Math.sin(prog * Math.PI) * 7 * this.scale;
    return { ox: Math.round(l.dx * amp), oy: Math.round(l.dy * amp) };
  }

  private updateAmbientParticles(state: GameState, minX: number, maxX: number, minY: number, maxY: number, dt: number) {
    for (const p of this.ambient) {
      if (p.active) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'firefly') {
          p.x += Math.sin(this.animTime * 1.4 + p.phase) * 0.25 * dt;
          p.y += Math.cos(this.animTime * 1.1 + p.phase) * 0.18 * dt;
        } else if (p.kind === 'ember' || p.kind === 'smoke' || p.kind === 'poison_wisp') {
          p.x += Math.sin(this.animTime * 3.2 + p.phase) * 0.28 * dt;
        }
        if (p.life <= 0) p.active = false;
        continue;
      }

      // Spawn lightweight contextual particle from visible world
      if (Math.random() > dt * 3.5) continue;
      const sx = minX + Math.floor(Math.random() * Math.max(1, maxX - minX + 1));
      const sy = minY + Math.floor(Math.random() * Math.max(1, maxY - minY + 1));
      const t = state.tiles[sy]?.[sx];
      if (!t || t.fog !== 2) continue;

      if (t.fireTurns > 0) {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.2 + Math.random() * 0.6;
        p.y = sy + 0.4;
        p.vx = (Math.random() - 0.5) * 0.3;
        p.vy = -0.6 - Math.random() * 0.5;
        p.life = p.maxLife = 0.8 + Math.random() * 0.7;
      } else if (t.kind === 'poison_vent') {
        p.active = true;
        p.kind = 'poison_wisp';
        p.x = sx + 0.28 + Math.random() * 0.44;
        p.y = sy + 0.42;
        p.vx = (Math.random() - 0.5) * 0.14;
        p.vy = -0.35 - Math.random() * 0.28;
        p.life = p.maxLife = 0.9 + Math.random() * 0.7;
      } else if (t.kind === 'flame_jet' || t.kind === 'brazier_lit') {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.32 + Math.random() * 0.36;
        p.y = sy + (t.kind === 'brazier_lit' ? 0.32 : 0.45);
        p.vx = (Math.random() - 0.5) * 0.18;
        p.vy = -0.5 - Math.random() * 0.42;
        p.life = p.maxLife = 0.65 + Math.random() * 0.55;
      } else if (t.kind === 'ember_bed' && Math.random() < 0.42) {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.14 + Math.random() * 0.72;
        p.y = sy + 0.25 + Math.random() * 0.55;
        p.vx = (Math.random() - 0.5) * 0.22;
        p.vy = -0.45 - Math.random() * 0.4;
        p.life = p.maxLife = 0.6 + Math.random() * 0.6;
      } else if (t.kind === 'choking_ash' && Math.random() < 0.35) {
        p.active = true;
        p.kind = 'smoke';
        p.x = sx + 0.12 + Math.random() * 0.76;
        p.y = sy + 0.55;
        p.vx = (Math.random() - 0.5) * 0.24;
        p.vy = -0.22 - Math.random() * 0.18;
        p.life = p.maxLife = 1.2 + Math.random() * 0.9;
      } else if (t.kind === 'miasma_tile' && Math.random() < 0.35) {
        p.active = true;
        p.kind = 'poison_wisp';
        p.x = sx + 0.18 + Math.random() * 0.64;
        p.y = sy + 0.55;
        p.vx = (Math.random() - 0.5) * 0.12;
        p.vy = -0.25 - Math.random() * 0.2;
        p.life = p.maxLife = 1.0 + Math.random() * 0.8;
      } else if (t.kind === 'water_shallow' || t.kind === 'water_deep') {
        p.active = true;
        p.kind = 'sparkle';
        p.x = sx + Math.random();
        p.y = sy + Math.random();
        p.vx = 0;
        p.vy = -0.25 - Math.random() * 0.2;
        p.life = p.maxLife = 0.9 + Math.random() * 0.8;
      } else if (t.kind === 'grass' || t.kind === 'lantern') {
        p.active = true;
        p.kind = t.kind === 'lantern' ? 'ember' : 'firefly';
        p.x = sx + 0.2 + Math.random() * 0.6;
        p.y = t.kind === 'lantern' ? sy - 0.2 : sy + Math.random();
        p.vx = (Math.random() - 0.5) * 0.16;
        p.vy = t.kind === 'lantern' ? -0.35 : -0.05;
        p.life = p.maxLife = 1.6 + Math.random() * 2.0;
      } else if (t.kind === 'house_wall' && state.tiles[sy + 1]?.[sx]?.kind === 'house_wall' && Math.random() < 0.22) {
        p.active = true;
        p.kind = 'smoke';
        p.x = sx + 0.5 + (Math.random() - 0.5) * 0.2;
        p.y = sy + 0.2;
        p.vx = 0.14;
        p.vy = -0.35 - Math.random() * 0.18;
        p.life = p.maxLife = 1.8 + Math.random() * 1.2;
      } else {
        // Occasional torch ember
        const light = state.lights.find((l) => l.color === 'torch' && l.x === sx && l.y === sy);
        if (light) {
          p.active = true;
          p.kind = 'ember';
          p.x = sx + 0.45 + (Math.random() - 0.5) * 0.2;
          p.y = sy + 0.05;
          p.vx = (Math.random() - 0.5) * 0.22;
          p.vy = -0.55 - Math.random() * 0.4;
          p.life = p.maxLife = 0.7 + Math.random() * 0.8;
        }
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    hoverTile: { x: number; y: number } | null,
    dt: number,
    preview?: { path?: Point[]; los?: { points: Point[]; blockedAt: Point | null } }
  ) {
    this.animTime += dt;
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * (0.36 / 0.22));
    }
    if (this.hitStop > 0) {
      this.hitStop -= dt;
    } else {
      for (let i = this.floats.length - 1; i >= 0; i--) {
        this.floats[i]!.life -= dt;
        if (this.floats[i]!.life <= 0) this.floats.splice(i, 1);
      }
      for (let i = this.flashes.length - 1; i >= 0; i--) {
        this.flashes[i]!.timer -= dt;
        if (this.flashes[i]!.timer <= 0) this.flashes.splice(i, 1);
      }
      for (let i = this.slashes.length - 1; i >= 0; i--) {
        this.slashes[i]!.life -= dt;
        if (this.slashes[i]!.life <= 0) this.slashes.splice(i, 1);
      }
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const sp = this.sparks[i]!;
        sp.life -= dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 3.5 * dt;
        if (sp.life <= 0) this.sparks.splice(i, 1);
      }
      if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
      for (const [id, l] of this.lunges) {
        l.life -= dt;
        if (l.life <= 0) this.lunges.delete(id);
      }
      if (this.weaponAnim) {
        this.weaponAnim.elapsed += dt;
        if (this.weaponAnim.elapsed >= this.weaponAnim.duration) this.weaponAnim = null;
      }
      if (this.shieldAnim) {
        this.shieldAnim.elapsed += dt;
        if (this.shieldAnim.elapsed >= this.shieldAnim.duration) this.shieldAnim = null;
      }
    }

    // Update hero horizontal facing & smooth block stance transition
    if (state.player.facingX > 0) this.heroFacingDir = 1;
    else if (state.player.facingX < 0) this.heroFacingDir = -1;
    const blockingNow =
      hasStatus(state.player.statuses, 'active_block') || hasStatus(state.player.statuses, 'deflection_ready');
    this.blockBlend += ((blockingNow ? 1 : 0) - this.blockBlend) * Math.min(1, dt * 14);

    // Detect active weapon swap/equip for draw animation
    const curActive = getActiveWeapon(state.player);
    const curWeaponId = curActive?.itemId ?? null;
    if (this.lastActiveWeaponId === undefined) {
      this.lastActiveWeaponId = curWeaponId;
    } else if (curWeaponId !== this.lastActiveWeaponId) {
      this.lastActiveWeaponId = curWeaponId;
      if (curWeaponId) {
        this.weaponAnim = {
          kind: 'swap',
          dirX: this.heroFacingDir,
          dirY: 0,
          elapsed: 0,
          duration: 0.18,
          crit: false,
          comboFlip: false,
        };
      }
    }

    // Resolve melee_pending into the exact equipped weapon or unarmed animation
    if (this.weaponAnim && this.weaponAnim.kind === 'melee_pending') {
      if (!curWeaponId) {
        if (this.weaponAnim.comboFlip) {
          this.weaponAnim.kind = 'punch';
          this.weaponAnim.duration = 0.25;
        } else {
          this.weaponAnim.kind = 'kick';
          this.weaponAnim.duration = 0.28;
        }
      } else {
        const vKind = resolveWeaponVisual(curWeaponId);
        if (vKind === 'dagger') {
          this.weaponAnim.kind = 'stab';
          this.weaponAnim.duration = 0.19;
        } else if (vKind === 'spear') {
          this.weaponAnim.kind = 'thrust';
          this.weaponAnim.duration = 0.24;
        } else if (vKind === 'staff') {
          this.weaponAnim.kind = 'cast';
          this.weaponAnim.duration = 0.26;
        } else {
          this.weaponAnim.kind = 'slash';
          this.weaponAnim.duration = 0.26;
        }
      }
    }

    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    this.scale = w >= 1650 ? 3 : 2;
    const step = this.tileSize * this.scale;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0c0b10';
    ctx.fillRect(0, 0, w, h);

    const pTileKind = state.tiles[state.player.y]?.[state.player.x]?.kind;
    const pVis = this.updateEntityVisual('player', state.player.x, state.player.y, dt, 0.21, pTileKind);
    if (pVis.hop > 0.02) {
      this.heroWalkPhase = (this.heroWalkPhase + dt * 5.2) % 1;
    } else if (this.heroWalkPhase > 0.001) {
      this.heroWalkPhase = this.heroWalkPhase < 0.5
        ? Math.max(0, this.heroWalkPhase - dt * 4.5)
        : (this.heroWalkPhase + dt * 4.5) % 1;
      if (this.heroWalkPhase > 0.99 || this.heroWalkPhase < 0.01) this.heroWalkPhase = 0;
    }
    const targetCamX = pVis.x * step + step * 0.5 - w / 2;
    const targetCamY = pVis.y * step + step * 0.5 - h / 2;
    if (!this.camInit) {
      this.camX = targetCamX;
      this.camY = targetCamY;
      this.camInit = true;
    } else {
      this.camX += (targetCamX - this.camX) * Math.min(1, dt * 6.5);
      this.camY += (targetCamY - this.camY) * Math.min(1, dt * 6.5);
    }

    const shakeX = this.shakeTime > 0 ? Math.round((Math.random() - 0.5) * this.shakeIntensity * 2) : 0;
    const shakeY = this.shakeTime > 0 ? Math.round((Math.random() - 0.5) * this.shakeIntensity * 2) : 0;
    const offX = -Math.round(this.camX) + shakeX;
    const offY = -Math.round(this.camY) + shakeY;

    const minX = Math.max(0, Math.floor(-offX / step) - 1);
    const maxX = Math.min(state.width - 1, Math.ceil((w - offX) / step) + 1);
    const minY = Math.max(0, Math.floor(-offY / step) - 1);
    const maxY = Math.min(state.height - 1, Math.ceil((h - offY) / step) + 1);

    this.updateAmbientParticles(state, minX, maxX, minY, maxY, dt);

    const waterFrame = Math.floor(this.animTime * 2.5) % 3;
    const torchFrame = Math.floor(this.animTime * 5) % 2;
    const breathe = Math.sin(this.animTime * 2.6) > 0 ? 1 : 0;
    const sway = Math.round(Math.sin(this.animTime * 1.4));

    const glowingWindows: Array<{ px: number; py: number }> = [];

    // Pass 1: Floors, ground edge blending, cottage facades/roofs, contextual dungeon walls, AO shadows
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = state.tiles[y]![x]!;
        if (t.fog === 0) continue;

        const px = x * step + offX;
        const py = y * step + offY;
        const north = state.tiles[y - 1]?.[x];
        const south = state.tiles[y + 1]?.[x];
        const west = state.tiles[y]?.[x - 1];
        const east = state.tiles[y]?.[x + 1];

        if (isDungeonWall(t.kind)) {
          const southOpen = !south || !isDungeonWall(south.kind);
          if (southOpen) {
            const hideSecretWall = (state.floor === 3 || state.floor === 4 || state.floor === 5) && t.kind === 'secret_wall' && !t.inspected;
            const key =
              t.kind === 'wall' || hideSecretWall
                ? `wall_face_${t.variant % 4}`
                : `${t.kind}_face`;
            const img = assets.get(key) ?? assets.get('wall_face');
            if (img) ctx.drawImage(img, px, py, step, step);
            // Crisp stone cornice strip cleanly linking adjacent south-facing walls
            ctx.fillStyle = '#53586b';
            ctx.fillRect(px, py - 4 * this.scale, step, 2 * this.scale);
            ctx.fillStyle = '#1b1b24';
            ctx.fillRect(px, py - 6 * this.scale, step, 2 * this.scale);
          } else {
            const topImg = assets.get('wall_top_solid');
            if (topImg) ctx.drawImage(topImg, px, py, step, step);
            else {
              ctx.fillStyle = '#13121a';
              ctx.fillRect(px, py, step, step);
            }
            // Crisp beveled rims ONLY along edges facing discovered non-wall tiles (no fog-peeking secret rooms!)
            const rim = 2 * this.scale;
            if (north && north.fog > 0 && !isDungeonWall(north.kind)) {
              ctx.fillStyle = '#484c5a';
              ctx.fillRect(px, py, step, rim);
            }
            if (west && west.fog > 0 && !isDungeonWall(west.kind)) {
              ctx.fillStyle = '#3c404e';
              ctx.fillRect(px, py, rim, step);
            }
            if (east && east.fog > 0 && !isDungeonWall(east.kind)) {
              ctx.fillStyle = '#2a2d36';
              ctx.fillRect(px + step - rim, py, rim, step);
            }
          }
          continue;
        }

        if (t.kind === 'house_wall') {
          const southIsHouse = south?.kind === 'house_wall';
          const northIsHouse = north?.kind === 'house_wall';
          if (southIsHouse) {
            // Pitched medieval shingle roof
            const rImg = assets.get(`house_roof_${(x + y) % 3}`) ?? assets.get('house_roof_0');
            if (rImg) ctx.drawImage(rImg, px, py, step, step);
            if (!northIsHouse) {
              ctx.fillStyle = '#9e6246';
              ctx.fillRect(px, py, step, 2 * this.scale);
              ctx.fillStyle = '#311914';
              ctx.fillRect(px, py + 2 * this.scale, step, this.scale);
            }
          } else {
            // Cottage front facade: vary door / window / plaster cleanly across contiguous width!
            let leftX = x;
            while (state.tiles[y]?.[leftX - 1]?.kind === 'house_wall') leftX--;
            let rightX = x;
            while (state.tiles[y]?.[rightX + 1]?.kind === 'house_wall') rightX++;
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
            if (fImg) ctx.drawImage(fImg, px, py, step, step);
            if (facadeKey === 'house_wall_window') {
              glowingWindows.push({ px: px + step * 0.5, py: py + step * 0.44 });
            } else if (facadeKey === 'house_wall_door') {
              glowingWindows.push({ px: px + step * 0.8, py: py + step * 0.46 });
            }
            // Subtle warm roof overhang shadow along top of facade
            ctx.fillStyle = 'rgba(20, 14, 12, 0.35)';
            ctx.fillRect(px, py, step, 3 * this.scale);
          }
          continue;
        }

        // Ground tile draw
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
          // Floor underneath prop/door/tree/bush/fence/lantern
          const f2Base = getFloor2BaseTileKey(t.sector, t.variant);
          if (t.sector === 'village') {
            key = t.kind === 'tree' || t.kind === 'bush' || t.kind === 'fence'
              ? `grass_${(x + y) % 4}`
              : t.kind === 'lantern'
                ? (north && isPathOrStone(north.kind) ? `cobble_${t.variant % 4}` : `grass_${t.variant % 4}`)
                : `cobble_${t.variant % 4}`;
            if (t.kind === 'cave_mouth') key = `dirt_path_${t.variant % 4}`;
          } else if (t.sector === 'deep_warrens') {
            key = `warren_${t.variant % 4}`;
          } else if (f2Base) {
            key = f2Base;
          } else {
            key = `stone_${t.variant % 4}`;
          }
          // Y-sorted tall props drawn in Pass 4; flat/low props drawn right here
          if (t.kind !== 'tree' && t.kind !== 'lantern' && t.kind !== 'fence') {
            if (t.kind === 'bush') propKey = `bush_${t.variant % 2}`;
            else if (t.kind === 'spike_trap') propKey = t.trapTriggered ? 'spike_trap_armed' : 'spike_trap';
            else if ((t.kind as string) === 'oil_barrel') propKey = 'oil_barrel';
            else propKey = t.kind;
          }
        }

        const img = assets.get(key);
        if (img) ctx.drawImage(img, px, py, step, step);

        // Soft organic grass-to-cobble/dirt edge blending (eliminates razor grid seams!)
        if (isPathOrStone(t.kind) || (t.sector === 'village' && key.startsWith('cobble'))) {
          const fringe = 3 * this.scale;
          if (north?.kind === 'grass') {
            ctx.fillStyle = '#263a25';
            ctx.fillRect(px, py, step, fringe);
            ctx.fillStyle = '#385233';
            ctx.fillRect(px + 3 * this.scale, py, 6 * this.scale, fringe + this.scale);
            ctx.fillRect(px + 18 * this.scale, py, 8 * this.scale, fringe + this.scale);
          }
          if (south?.kind === 'grass') {
            ctx.fillStyle = '#263a25';
            ctx.fillRect(px, py + step - fringe, step, fringe);
            ctx.fillStyle = '#385233';
            ctx.fillRect(px + 6 * this.scale, py + step - fringe - this.scale, 7 * this.scale, fringe + this.scale);
            ctx.fillRect(px + 21 * this.scale, py + step - fringe - this.scale, 5 * this.scale, fringe + this.scale);
          }
          if (west?.kind === 'grass') {
            ctx.fillStyle = '#263a25';
            ctx.fillRect(px, py, fringe, step);
            ctx.fillStyle = '#385233';
            ctx.fillRect(px, py + 7 * this.scale, fringe + this.scale, 7 * this.scale);
            ctx.fillRect(px, py + 22 * this.scale, fringe + this.scale, 5 * this.scale);
          }
          if (east?.kind === 'grass') {
            ctx.fillStyle = '#263a25';
            ctx.fillRect(px + step - fringe, py, fringe, step);
            ctx.fillStyle = '#385233';
            ctx.fillRect(px + step - fringe - this.scale, py + 4 * this.scale, fringe + this.scale, 8 * this.scale);
            ctx.fillRect(px + step - fringe - this.scale, py + 20 * this.scale, fringe + this.scale, 6 * this.scale);
          }
        }

        // Soft edge transition where cobble plaza meets packed-earth road
        if (t.kind === 'dirt_path') {
          const lip = 3 * this.scale;
          if (north?.kind === 'cobble') {
            ctx.fillStyle = 'rgba(66, 62, 70, 0.55)';
            ctx.fillRect(px, py, step, lip);
            ctx.fillStyle = 'rgba(66, 62, 70, 0.35)';
            ctx.fillRect(px + 4 * this.scale, py + lip, 7 * this.scale, this.scale * 2);
            ctx.fillRect(px + 20 * this.scale, py + lip, 6 * this.scale, this.scale * 2);
          }
          if (south?.kind === 'cobble') {
            ctx.fillStyle = 'rgba(66, 62, 70, 0.55)';
            ctx.fillRect(px, py + step - lip, step, lip);
          }
          if (east?.kind === 'cobble') {
            ctx.fillStyle = 'rgba(66, 62, 70, 0.52)';
            ctx.fillRect(px + step - lip, py, lip, step);
          }
          if (west?.kind === 'cobble') {
            ctx.fillStyle = 'rgba(66, 62, 70, 0.52)';
            ctx.fillRect(px, py, lip, step);
          }
        }

        // Soft wet-sand & shimmering edge around Life Spring water
        if (t.kind === 'water_shallow') {
          const shore = 2 * this.scale;
          if (north?.kind === 'sand') {
            ctx.fillStyle = 'rgba(178, 255, 245, 0.35)';
            ctx.fillRect(px, py, step, shore);
          }
          if (west?.kind === 'sand') {
            ctx.fillStyle = 'rgba(178, 255, 245, 0.25)';
            ctx.fillRect(px, py, shore, step);
          }
        }

        // Grounded cast shadows / ambient occlusion from adjacent walls & houses
        if (north && isWallLike(north.kind)) {
          ctx.fillStyle = 'rgba(10, 9, 16, 0.32)';
          ctx.fillRect(px, py, step, 6 * this.scale);
          ctx.fillStyle = 'rgba(10, 9, 16, 0.14)';
          ctx.fillRect(px, py + 6 * this.scale, step, 4 * this.scale);
        }
        if (west && isWallLike(west.kind)) {
          ctx.fillStyle = 'rgba(10, 9, 16, 0.18)';
          ctx.fillRect(px, py, 4 * this.scale, step);
        }

        if (t.decor) {
          const dImg = assets.get(`decor_${t.decor}`);
          if (dImg) ctx.drawImage(dImg, px, py, step, step);
        }

        if (propKey) {
          const pImg = assets.get(propKey);
          const isTrapTile =
            t.kind === 'spike_trap' ||
            t.kind === 'pressure_plate' ||
            t.kind === 'poison_vent' ||
            t.kind === 'flame_jet' ||
            t.kind === 'snare_trap';
          if (pImg) {
            if (isTrapTile && t.trapDisarmed) {
              ctx.save();
              ctx.globalAlpha = 0.42;
              ctx.drawImage(pImg, px, py, step, step);
              ctx.restore();
            } else {
              ctx.drawImage(pImg, px, py, step, step);
            }
          }
          if (isTrapTile && t.trapDisarmed) {
            const dotR = Math.max(2.5, 2.6 * this.scale);
            const dotX = px + step - 5.5 * this.scale;
            const dotY = py + 5.5 * this.scale;
            ctx.save();
            ctx.fillStyle = '#101417';
            ctx.beginPath();
            ctx.arc(dotX, dotY, dotR + 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#58cf85';
            ctx.beginPath();
            ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // Animated Floor 2 tile overlays
        if (t.kind === 'miasma_tile') {
          const mPulse = 0.16 + Math.sin(this.animTime * 2.4 + x * 0.9 + y * 1.1) * 0.08;
          ctx.fillStyle = `rgba(109, 143, 52, ${mPulse.toFixed(3)})`;
          ctx.fillRect(px, py, step, step);
          const wispY = py + ((this.animTime * 6 + x * 13 + y * 7) % (step * 0.7));
          ctx.fillStyle = `rgba(170, 206, 86, ${(mPulse * 0.85).toFixed(3)})`;
          ctx.fillRect(px + 6 * this.scale, wispY, 8 * this.scale, 2 * this.scale);
          ctx.fillRect(px + 18 * this.scale, py + step - (wispY - py) * 0.7 - 4 * this.scale, 6 * this.scale, 2 * this.scale);
        } else if (t.kind === 'arcane_rune_floor') {
          const aPulse = 0.14 + Math.sin(this.animTime * 3.1 + x * 0.7 + y * 0.5) * 0.09;
          ctx.fillStyle = `rgba(142, 130, 217, ${aPulse.toFixed(3)})`;
          ctx.fillRect(px + 2 * this.scale, py + 2 * this.scale, step - 4 * this.scale, step - 4 * this.scale);
          ctx.strokeStyle = `rgba(164, 212, 235, ${(aPulse * 1.4).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, this.scale * 0.7);
          ctx.strokeRect(px + 5 * this.scale, py + 5 * this.scale, step - 10 * this.scale, step - 10 * this.scale);
        } else if (t.kind === 'brazier_lit') {
          const bPulse = 0.22 + Math.sin(this.animTime * 7.2 + x * 1.9 + y * 1.3) * 0.09;
          const cx = px + step * 0.5;
          const cy = py + step * 0.42;
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, step * 0.62);
          grad.addColorStop(0, `rgba(255, 214, 112, ${(bPulse * 1.1).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(245, 165, 65, ${(bPulse * 0.55).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - step * 0.15, py - step * 0.15, step * 1.3, step * 1.3);
        } else if (t.kind === 'altar_lakiratas') {
          const cPulse = 0.22 + Math.sin(this.animTime * 3.4 + x * 0.6) * 0.11;
          const cx = px + step * 0.5;
          const cy = py + step * 0.5;
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, step * 0.85);
          grad.addColorStop(0, `rgba(184, 29, 49, ${(cPulse * 1.15).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(184, 29, 49, ${(cPulse * 0.45).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - step * 0.35, py - step * 0.35, step * 1.7, step * 1.7);
        } else if (t.kind === 'altar_balthazar') {
          const gPulse = 0.26 + Math.sin(this.animTime * 3.0 + x * 0.5) * 0.1;
          const cx = px + step * 0.5;
          const cy = py + step * 0.48;
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, step * 1.0);
          grad.addColorStop(0, `rgba(255, 204, 88, ${(gPulse * 1.15).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(214, 92, 42, ${(gPulse * 0.5).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px - step * 0.45, py - step * 0.45, step * 1.9, step * 1.9);
        } else if (t.kind === 'ember_bed') {
          const ePulse = 0.2 + Math.sin(this.animTime * 4.8 + x * 1.3 + y * 0.9) * 0.1;
          ctx.fillStyle = `rgba(255, 118, 36, ${ePulse.toFixed(3)})`;
          ctx.fillRect(px + 2 * this.scale, py + 2 * this.scale, step - 4 * this.scale, step - 4 * this.scale);
          ctx.fillStyle = `rgba(255, 212, 92, ${(ePulse * 0.7).toFixed(3)})`;
          ctx.fillRect(px + ((x * 7) % 14 + 5) * this.scale, py + ((y * 9) % 14 + 5) * this.scale, 4 * this.scale, 2 * this.scale);
        } else if (t.kind === 'choking_ash') {
          const sPulse = 0.22 + Math.sin(this.animTime * 2.1 + x * 0.8 + y * 1.2) * 0.08;
          ctx.fillStyle = `rgba(156, 148, 138, ${sPulse.toFixed(3)})`;
          ctx.fillRect(px, py, step, step);
          const ashX = px + ((this.animTime * 8 + x * 11 + y * 5) % (step * 0.65));
          ctx.fillStyle = `rgba(206, 198, 188, ${(sPulse * 0.85).toFixed(3)})`;
          ctx.fillRect(ashX, py + 8 * this.scale, 7 * this.scale, 2 * this.scale);
          ctx.fillRect(px + step - (ashX - px) * 0.7 - 5 * this.scale, py + 20 * this.scale, 6 * this.scale, 2 * this.scale);
        } else if (t.kind === 'war_banner' || t.kind === 'dread_totem' || t.kind === 'war_drum' || t.kind === 'blood_brazier') {
          const isBanner = t.kind === 'war_banner' || t.kind === 'blood_brazier';
          const isDrum = t.kind === 'war_drum';
          const pAlpha = 0.28 + Math.sin(this.animTime * 4.2 + x + y) * 0.14;
          ctx.strokeStyle = isDrum
            ? `rgba(245, 184, 83, ${pAlpha.toFixed(2)})`
            : isBanner
              ? `rgba(218, 56, 72, ${pAlpha.toFixed(2)})`
              : `rgba(164, 118, 232, ${pAlpha.toFixed(2)})`;
          ctx.lineWidth = Math.max(1.5, this.scale * 0.7);
          ctx.beginPath();
          ctx.ellipse(px + step * 0.5, py + step * 0.86, step * 0.42, step * 0.18, 0, 0, Math.PI * 2);
          ctx.stroke();
          if (t.hp !== undefined && t.hp < 30) {
            const bw = step - 6 * this.scale;
            const bx = px + 3 * this.scale;
            const by = py - 5 * this.scale;
            ctx.fillStyle = '#14121a';
            ctx.fillRect(bx - 1, by - 1, bw + 2, 5);
            ctx.fillStyle = isDrum ? '#f5b853' : isBanner ? '#eb3b49' : '#9c6de0';
            ctx.fillRect(bx, by, bw * Math.max(0, t.hp / 30), 3);
          }
        } else if (t.kind === 'plague_pool') {
          const pPulse = 0.16 + Math.sin(this.animTime * 2.8 + x * 0.9 + y * 1.1) * 0.08;
          ctx.fillStyle = `rgba(132, 168, 58, ${pPulse.toFixed(3)})`;
          ctx.fillRect(px + 2 * this.scale, py + 2 * this.scale, step - 4 * this.scale, step - 4 * this.scale);
        } else if (t.kind === 'smoke_cloud') {
          const smPulse = 0.34 + Math.sin(this.animTime * 1.7 + x * 0.6 + y * 0.8) * 0.08;
          ctx.fillStyle = `rgba(88, 92, 102, ${smPulse.toFixed(3)})`;
          ctx.fillRect(px, py, step, step);
        }

        // Oil slick overlay
        if (t.oil) {
          ctx.fillStyle = 'rgba(11, 10, 14, 0.72)';
          ctx.fillRect(px + 2 * this.scale, py + 4 * this.scale, step - 4 * this.scale, step - 8 * this.scale);
          ctx.fillStyle = 'rgba(94, 75, 138, 0.35)';
          ctx.fillRect(px + 6 * this.scale, py + 8 * this.scale, 8 * this.scale, 3 * this.scale);
        }

        // Fire tile overlay
        if (t.fireTurns > 0) {
          const ff = Math.floor(this.animTime * 9 + x + y) % 2;
          ctx.fillStyle = ff === 0 ? 'rgba(235, 59, 73, 0.65)' : 'rgba(245, 204, 83, 0.75)';
          ctx.fillRect(px + 4 * this.scale, py + 4 * this.scale, step - 8 * this.scale, step - 6 * this.scale);
        }

        // Blood decals
        if (t.blood > 0) {
          const bImg = assets.get(`blood_${Math.min(3, t.blood)}`);
          if (bImg) ctx.drawImage(bImg, px, py, step, step);
        }

        // Trap line-of-fire when pressure plate inspected
        if (t.kind === 'pressure_plate' && t.inspected && t.fog === 2 && !state.trapCorridor.disabled) {
          ctx.strokeStyle = 'rgba(235, 59, 73, 0.5)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(px - step, py + step / 2);
          ctx.lineTo(px + step * 2, py + step / 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Pass 2: Tactical monster telegraphs
    for (const mon of state.monsters) {
      if (!mon.alive || !mon.telegraph) continue;
      if (state.tiles[mon.y]?.[mon.x]?.fog !== 2) continue;
      const tg = mon.telegraph;
      if (isMonsterHiddenFromPlayer(mon) && tg.kind !== 'assassin_ambush') continue;
      const mx = mon.x * step + offX + step * 0.5;
      const my = mon.y * step + offY + step * 0.5;
      const tx = tg.targetX * step + offX;
      const ty = tg.targetY * step + offY;
      const tcx = tx + step * 0.5;
      const tcy = ty + step * 0.5;
      const pulse = 0.45 + Math.sin(this.animTime * 10) * 0.25;

      if (tg.kind === 'horn_call') {
        const ringT = (this.animTime * 1.4) % 1;
        const r = step * (0.45 + ringT * 1.35);
        ctx.save();
        ctx.strokeStyle = `rgba(245, 194, 72, ${(1 - ringT) * 0.85})`;
        ctx.lineWidth = 3 * (1 - ringT * 0.5);
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(184, 29, 49, ${(1 - ringT) * 0.65})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(mx, my, r * 0.72, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'arcane_cast') {
        ctx.save();
        ctx.strokeStyle = `rgba(142, 130, 217, ${0.55 + pulse * 0.4})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        ctx.setLineDash([]);
        // Crosshair at target
        ctx.strokeStyle = `rgba(148, 224, 240, ${0.7 + pulse * 0.3})`;
        const cr = step * 0.34;
        ctx.beginPath();
        ctx.arc(tcx, tcy, cr, 0, Math.PI * 2);
        ctx.moveTo(tcx - cr - 4, tcy);
        ctx.lineTo(tcx + cr + 4, tcy);
        ctx.moveTo(tcx, tcy - cr - 4);
        ctx.lineTo(tcx, tcy + cr + 4);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'rune_blast') {
        ctx.save();
        const rr = step * (0.42 + Math.sin(this.animTime * 8) * 0.06);
        ctx.fillStyle = `rgba(142, 130, 217, ${pulse * 0.42})`;
        ctx.beginPath();
        ctx.arc(tcx, tcy, rr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(164, 226, 245, ${0.65 + pulse * 0.3})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(tcx, tcy, rr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(205, 168, 255, ${0.5 + pulse * 0.35})`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tx + step * 0.22, ty + step * 0.22, step * 0.56, step * 0.56);
        ctx.restore();
      } else if (tg.kind === 'spear_lunge') {
        ctx.save();
        ctx.fillStyle = `rgba(235, 59, 73, ${pulse * 0.38})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.strokeStyle = `rgba(255, 86, 98, ${0.75 + pulse * 0.25})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        const ang = Math.atan2(tcy - my, tcx - mx);
        const head = 8 * this.scale;
        ctx.beginPath();
        ctx.moveTo(tcx, tcy);
        ctx.lineTo(tcx - Math.cos(ang - 0.48) * head, tcy - Math.sin(ang - 0.48) * head);
        ctx.moveTo(tcx, tcy);
        ctx.lineTo(tcx - Math.cos(ang + 0.48) * head, tcy - Math.sin(ang + 0.48) * head);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'disarm_sweep') {
        ctx.save();
        ctx.fillStyle = `rgba(245, 168, 56, ${pulse * 0.36})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        const ang = Math.atan2(tcy - my, tcx - mx);
        ctx.strokeStyle = `rgba(255, 206, 86, ${0.75 + pulse * 0.25})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(tcx, tcy, step * 0.4, ang - 1.15, ang + 1.15);
        ctx.stroke();
        ctx.strokeStyle = `rgba(235, 59, 73, ${0.7 + pulse * 0.25})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tcx, tcy, step * 0.3, ang - 0.9, ang + 0.9);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'crimson_cleave' || tg.kind === 'lord_execution') {
        const isExec = tg.kind === 'lord_execution';
        ctx.save();
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const gx = mon.x + dx;
            const gy = mon.y + dy;
            if (gx === mon.x && gy === mon.y) continue;
            const cheb = Math.max(Math.abs(dx), Math.abs(dy));
            const dist = Math.abs(dx) + Math.abs(dy);
            const tDist = Math.abs(gx - tg.targetX) + Math.abs(gy - tg.targetY);
            const inHit = (gx === tg.targetX && gy === tg.targetY) || cheb <= 1 || (dist <= 2 && tDist <= 1);
            if (!inHit) continue;
            const hx = gx * step + offX;
            const hy = gy * step + offY;
            ctx.fillStyle = isExec
              ? `rgba(210, 26, 48, ${(pulse * 0.45).toFixed(2)})`
              : `rgba(184, 29, 49, ${(pulse * 0.42).toFixed(2)})`;
            ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
            ctx.strokeStyle = isExec ? `rgba(255, 198, 92, ${(0.55 + pulse * 0.35).toFixed(2)})` : `rgba(255, 92, 92, ${(0.6 + pulse * 0.3).toFixed(2)})`;
            ctx.lineWidth = gx === tg.targetX && gy === tg.targetY ? 3 : 1.5;
            ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
          }
        }
        ctx.strokeStyle = isExec ? '#ffd066' : `rgba(255, 92, 92, ${0.8 + pulse * 0.2})`;
        ctx.lineWidth = 4;
        const pad = step * 0.16;
        ctx.beginPath();
        ctx.moveTo(tx + pad, ty + pad);
        ctx.lineTo(tx + step - pad, ty + step - pad);
        ctx.moveTo(tx + step - pad, ty + pad);
        ctx.lineTo(tx + pad, ty + step - pad);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'lord_warcry') {
        const ringT = (this.animTime * 1.25) % 1;
        const r = step * (0.65 + ringT * 2.15);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 198, 86, ${(1 - ringT) * 0.9})`;
        ctx.lineWidth = 4 * (1 - ringT * 0.45);
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(220, 42, 62, ${(1 - ringT) * 0.8})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(mx, my, r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'crusher_slam') {
        ctx.save();
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const gx = mon.x + dx;
            const gy = mon.y + dy;
            if (gx === mon.x && gy === mon.y) continue;
            const hx = gx * step + offX;
            const hy = gy * step + offY;
            ctx.fillStyle = `rgba(235, 122, 42, ${(pulse * 0.36).toFixed(2)})`;
            ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
            ctx.strokeStyle = `rgba(255, 180, 72, ${(0.65 + pulse * 0.3).toFixed(2)})`;
            ctx.lineWidth = 2;
            ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
          }
        }
        ctx.fillStyle = `rgba(235, 59, 73, ${(pulse * 0.48).toFixed(2)})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.restore();
      } else if (tg.kind === 'assassin_ambush') {
        ctx.save();
        ctx.strokeStyle = `rgba(176, 112, 240, ${(0.65 + pulse * 0.3).toFixed(2)})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(255, 86, 112, ${(0.75 + pulse * 0.25).toFixed(2)})`;
        ctx.lineWidth = 2;
        const dr = step * 0.36;
        ctx.beginPath();
        ctx.moveTo(tcx, tcy - dr);
        ctx.lineTo(tcx + dr, tcy);
        ctx.lineTo(tcx, tcy + dr);
        ctx.lineTo(tcx - dr, tcy);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'bow_aim') {
        ctx.save();
        ctx.strokeStyle = `rgba(235, 59, 73, ${0.65 + pulse * 0.3})`;
        ctx.lineWidth = Math.max(1.5, this.scale * 0.9);
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        ctx.setLineDash([]);
        // Small crimson crosshair ring at target tile
        const cr = step * 0.3;
        ctx.strokeStyle = `rgba(255, 110, 110, ${0.75 + pulse * 0.25})`;
        ctx.lineWidth = Math.max(1.5, this.scale * 0.85);
        ctx.beginPath();
        ctx.arc(tcx, tcy, cr, 0, Math.PI * 2);
        ctx.moveTo(tcx - cr - 3 * this.scale, tcy);
        ctx.lineTo(tcx - cr + 2 * this.scale, tcy);
        ctx.moveTo(tcx + cr - 2 * this.scale, tcy);
        ctx.lineTo(tcx + cr + 3 * this.scale, tcy);
        ctx.moveTo(tcx, tcy - cr - 3 * this.scale);
        ctx.lineTo(tcx, tcy - cr + 2 * this.scale);
        ctx.moveTo(tcx, tcy + cr - 2 * this.scale);
        ctx.lineTo(tcx, tcy + cr + 3 * this.scale);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'siege_leap') {
        const isEchoLeap = mon.role === 'orc_echo_bearer';
        ctx.save();
        if (isEchoLeap) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const hx = (tg.targetX + dx) * step + offX;
              const hy = (tg.targetY + dy) * step + offY;
              ctx.fillStyle = `rgba(235, 92, 36, ${(pulse * (dx === 0 && dy === 0 ? 0.54 : 0.34)).toFixed(2)})`;
              ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
              ctx.strokeStyle = dx === 0 && dy === 0 ? '#ffd066' : `rgba(255, 138, 72, ${(0.65 + pulse * 0.3).toFixed(2)})`;
              ctx.lineWidth = dx === 0 && dy === 0 ? 3 : 1.5;
              ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
            }
          }
        } else {
          const hx = tg.targetX * step + offX;
          const hy = tg.targetY * step + offY;
          ctx.fillStyle = `rgba(235, 92, 36, ${(pulse * 0.52).toFixed(2)})`;
          ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
          ctx.strokeStyle = '#ffd066';
          ctx.lineWidth = 3;
          ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
        }
        ctx.strokeStyle = `rgba(255, 200, 92, ${0.7 + pulse * 0.25})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (tg.kind === 'javelin_throw' || tg.kind === 'axe_throw' || tg.kind === 'blood_hex' || tg.kind === 'blood_pact_bolt') {
        const isMagic = tg.kind === 'blood_hex' || tg.kind === 'blood_pact_bolt';
        ctx.save();
        ctx.strokeStyle = isMagic ? `rgba(218, 68, 128, ${0.75 + pulse * 0.25})` : `rgba(255, 148, 72, ${0.75 + pulse * 0.25})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = isMagic ? '#ff8ec8' : '#ffd080';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tcx, tcy, step * 0.32, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'war_curse') {
        const ringT = (this.animTime * 1.4) % 1;
        ctx.save();
        ctx.strokeStyle = `rgba(198, 72, 138, ${(1 - ringT) * 0.9})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(tcx, tcy, step * (0.3 + ringT * 0.9), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'echo_cleave') {
        ctx.save();
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const gx = mon.x + dx;
            const gy = mon.y + dy;
            if (gx === mon.x && gy === mon.y) continue;
            if (Math.max(Math.abs(dx), Math.abs(dy)) <= 2 && Math.abs(gx - tg.targetX) + Math.abs(gy - tg.targetY) <= 1) {
              const hx = gx * step + offX;
              const hy = gy * step + offY;
              ctx.fillStyle = `rgba(240, 198, 92, ${(pulse * 0.36).toFixed(2)})`;
              ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
              ctx.strokeStyle = `rgba(255, 224, 138, ${(0.6 + pulse * 0.3).toFixed(2)})`;
              ctx.lineWidth = 1.5;
              ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
            }
          }
        }
        ctx.restore();
      } else if (tg.kind === 'shield_bash') {
        ctx.save();
        ctx.fillStyle = `rgba(168, 200, 230, ${pulse * 0.42})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.strokeStyle = '#cfe4f5';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.restore();
      } else if (tg.kind === 'orc_wide_cleave' || tg.kind === 'orc_berserk_rend') {
        const isBerserk = tg.kind === 'orc_berserk_rend';
        ctx.save();
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const gx = mon.x + dx;
            const gy = mon.y + dy;
            if (gx === mon.x && gy === mon.y) continue;
            const cheb = Math.max(Math.abs(dx), Math.abs(dy));
            const tDist = Math.abs(gx - tg.targetX) + Math.abs(gy - tg.targetY);
            const inHit = (gx === tg.targetX && gy === tg.targetY) || (cheb <= 2 && tDist <= 1);
            if (!inHit) continue;
            const hx = gx * step + offX;
            const hy = gy * step + offY;
            ctx.fillStyle = isBerserk
              ? `rgba(225, 42, 32, ${(pulse * 0.5).toFixed(2)})`
              : `rgba(235, 118, 38, ${(pulse * 0.42).toFixed(2)})`;
            ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
            ctx.strokeStyle = isBerserk ? '#ffce66' : `rgba(255, 168, 72, ${(0.65 + pulse * 0.3).toFixed(2)})`;
            ctx.lineWidth = gx === tg.targetX && gy === tg.targetY ? 3 : 1.5;
            ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
          }
        }
        ctx.restore();
      } else if (tg.kind === 'orc_rush') {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 152, 56, ${0.75 + pulse * 0.25})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        const rdx = Math.sign(tg.targetX - mon.x);
        const rdy = Math.sign(tg.targetY - mon.y);
        for (let k = 1; k <= 3; k++) {
          const rx = (mon.x + rdx * k) * step + offX;
          const ry = (mon.y + rdy * k) * step + offY;
          ctx.fillStyle = `rgba(235, 110, 38, ${(pulse * 0.38).toFixed(2)})`;
          ctx.fillRect(rx + 2, ry + 2, step - 4, step - 4);
          ctx.strokeStyle = `rgba(255, 198, 86, ${(0.55 + pulse * 0.3).toFixed(2)})`;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(rx + 2, ry + 2, step - 4, step - 4);
        }
        ctx.restore();
      } else if (tg.kind === 'orc_impale') {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 96, 68, ${0.8 + pulse * 0.2})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tcx, tcy);
        ctx.stroke();
        ctx.fillStyle = `rgba(235, 59, 48, ${(pulse * 0.42).toFixed(2)})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        const midX = (mon.x + Math.sign(tg.targetX - mon.x)) * step + offX;
        const midY = (mon.y + Math.sign(tg.targetY - mon.y)) * step + offY;
        ctx.strokeStyle = `rgba(255, 148, 88, ${(0.6 + pulse * 0.3).toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(midX + 4, midY + 4, step - 8, step - 8);
        ctx.restore();
      } else if (tg.kind === 'orc_ash_stomp') {
        ctx.save();
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const hx = (mon.x + dx) * step + offX;
            const hy = (mon.y + dy) * step + offY;
            ctx.fillStyle = `rgba(182, 168, 152, ${(pulse * 0.38).toFixed(2)})`;
            ctx.fillRect(hx + 2, hy + 2, step - 4, step - 4);
            ctx.strokeStyle = `rgba(255, 180, 92, ${(0.5 + pulse * 0.3).toFixed(2)})`;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(hx + 2, hy + 2, step - 4, step - 4);
          }
        }
        ctx.restore();
      } else if (tg.kind === 'orc_weapon_lock' || tg.kind === 'orc_pommel_smash') {
        ctx.save();
        ctx.fillStyle = `rgba(245, 178, 56, ${pulse * 0.42})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.strokeStyle = '#ffd266';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(tx + 3, ty + 3, step - 6, step - 6);
        ctx.restore();
      } else if (tg.kind === 'orc_heavy_slash' || tg.kind === 'orc_limb_breaker') {
        ctx.save();
        ctx.fillStyle = tg.kind === 'orc_limb_breaker'
          ? `rgba(235, 92, 42, ${pulse * 0.46})`
          : `rgba(235, 59, 52, ${pulse * 0.44})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.strokeStyle = tg.kind === 'orc_limb_breaker' ? '#ffba52' : '#ff7a6b';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.restore();
      } else if (tg.kind === 'shield_brace') {
        ctx.save();
        ctx.strokeStyle = `rgba(206, 224, 240, ${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(mx, mon.y * step + offY + step - 3 * this.scale, 13 * this.scale, 5.5 * this.scale, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = tg.nonLethal ? `rgba(245, 204, 83, ${pulse * 0.5})` : `rgba(235, 59, 73, ${pulse * 0.48})`;
        ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
        ctx.strokeStyle = tg.nonLethal ? '#f5cc53' : '#ff8578';
        ctx.lineWidth = 2;
        ctx.strokeRect(tx + 2, ty + 2, step - 4, step - 4);
      }

      if (tg.bounceX !== undefined && tg.bounceY !== undefined && mon.patternRead >= 30) {
        const bx = tg.bounceX * step + offX;
        const by = tg.bounceY * step + offY;
        ctx.strokeStyle = '#7cf0e4';
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(bx + 4, by + 4, step - 8, step - 8);
        ctx.setLineDash([]);
      }
    }

    // Pass 3: Dropped loot sacks
    for (const drop of state.lootDrops) {
      if (state.tiles[drop.y]?.[drop.x]?.fog !== 2) continue;
      const px = drop.x * step + offX;
      const py = drop.y * step + offY;
      ctx.fillStyle = '#d4932a';
      ctx.fillRect(px + 10 * this.scale, py + 18 * this.scale, 12 * this.scale, 9 * this.scale);
      ctx.strokeStyle = '#14121a';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 10 * this.scale, py + 18 * this.scale, 12 * this.scale, 9 * this.scale);
    }

    // Pass 4: Y-sorted entities (Cottage eaves, Trees, Lanterns, Fences, Torches, NPCs, Monsters, Hero)
    type DrawItem = { sortY: number; draw: () => void };
    const items: DrawItem[] = [];

    // Cottage overhanging eaves, Trees, Lanterns, Fences
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = state.tiles[y]![x]!;
        if (t.fog === 0) continue;
        const px = x * step + offX;
        const py = y * step + offY;

        if (t.kind === 'house_wall' && state.tiles[y + 1]?.[x]?.kind !== 'house_wall') {
          const eave = assets.get('house_roof_eave');
          if (eave) {
            items.push({
              sortY: y - 0.1,
              draw: () => ctx.drawImage(eave, px, py - 12 * this.scale, step, 16 * this.scale),
            });
          }
        } else if (t.kind === 'tree') {
          items.push({
            sortY: y + 0.62,
            draw: () => {
              // Wide soft canopy ground shadow
              ctx.fillStyle = 'rgba(10, 12, 10, 0.36)';
              ctx.beginPath();
              ctx.ellipse(px + step / 2, py + step - 4 * this.scale, 17 * this.scale, 7 * this.scale, 0, 0, Math.PI * 2);
              ctx.fill();
              const tImg = assets.get(`tree_${t.variant % 2}`);
              const dw = 48 * this.scale;
              const dh = 64 * this.scale;
              if (tImg) ctx.drawImage(tImg, px - (dw - step) / 2 + (x % 2 === 0 ? sway : 0), py + step - dh, dw, dh);
            },
          });
        } else if (t.kind === 'lantern') {
          items.push({
            sortY: y + 0.45,
            draw: () => {
              ctx.fillStyle = 'rgba(10, 9, 14, 0.4)';
              ctx.beginPath();
              ctx.ellipse(px + step / 2, py + step - 3 * this.scale, 8 * this.scale, 3 * this.scale, 0, 0, Math.PI * 2);
              ctx.fill();
              const lImg = assets.get(`lantern_${torchFrame}`);
              if (lImg) ctx.drawImage(lImg, px, py + step - 48 * this.scale, step, 48 * this.scale);
            },
          });
        } else if (t.kind === 'fence') {
          items.push({
            sortY: y + 0.4,
            draw: () => {
              const adjH =
                state.tiles[y]?.[x - 1]?.kind === 'fence' ||
                state.tiles[y]?.[x + 1]?.kind === 'fence' ||
                state.tiles[y]?.[x - 1]?.kind === 'house_wall' ||
                state.tiles[y]?.[x + 1]?.kind === 'house_wall';
              const adjV =
                state.tiles[y - 1]?.[x]?.kind === 'fence' ||
                state.tiles[y + 1]?.[x]?.kind === 'fence' ||
                state.tiles[y - 1]?.[x]?.kind === 'house_wall' ||
                state.tiles[y + 1]?.[x]?.kind === 'house_wall';
              const fKey = adjH ? 'fence_h' : adjV ? 'fence_v' : 'fence_post';
              const fImg = assets.get(fKey);
              if (fImg) ctx.drawImage(fImg, px, py, step, step);
            },
          });
        }
      }
    }

    // Wall torches
    for (const l of state.lights) {
      if (l.color === 'torch' && state.tiles[l.y]?.[l.x]?.fog === 2) {
        items.push({
          sortY: l.y + 0.12,
          draw: () => {
            const tImg = assets.get(`torch_${torchFrame}`);
            if (tImg) ctx.drawImage(tImg, l.x * step + offX, l.y * step + offY - 8 * this.scale, step, step);
          },
        });
      }
    }

    // NPCs
    for (const npc of state.npcs) {
      if (!npc.visible || state.tiles[npc.y]?.[npc.x]?.fog !== 2) continue;
      items.push({
        sortY: npc.y + 0.5,
        draw: () => {
          const px = npc.x * step + offX;
          const py = npc.y * step + offY;
          ctx.fillStyle = 'rgba(11, 10, 14, 0.52)';
          ctx.beginPath();
          ctx.ellipse(px + step / 2, py + step - 4 * this.scale, 10 * this.scale, 4 * this.scale, 0, 0, Math.PI * 2);
          ctx.fill();

          const img = assets.get(npc.spriteKey);
          const dh = npc.spriteKey === 'stele' ? step : 48 * this.scale;
          if (img) ctx.drawImage(img, px, py + step - dh - breathe, step, dh);

          if (
            npc.id === 'ainshar' ||
            (npc.id === 'broken_man' && !npc.flags.gaveGear && !npc.flags.beatPlayer) ||
            (npc.id === 'lost_king_dwarf' && state.floor === 1 && (!state.player.shopUnlocked || state.player.bossDefeated)) ||
            (npc.id === 'captive_blacksmith' && !npc.flags.rescued)
          ) {
            const bob = Math.sin(this.animTime * 4) * 3;
            ctx.font = `700 ${Math.round(8 * this.scale)}px "Inter", "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#121018';
            ctx.strokeText('!', px + step / 2, py - 18 * this.scale + bob);
            ctx.fillStyle = '#f7d469';
            ctx.fillText('!', px + step / 2, py - 18 * this.scale + bob);
          }
        },
      });
    }

    // Monsters
    for (const mon of state.monsters) {
      if (!mon.alive || state.tiles[mon.y]?.[mon.x]?.fog !== 2) continue;
      if (mon.stealthed && !mon.stealthRevealed && mon.telegraph?.kind !== 'assassin_ambush') continue;
      const isAmbushShimmer = Boolean(mon.stealthed && !mon.stealthRevealed);
      const mVis = this.updateEntityVisual(mon.id, mon.x, mon.y, dt, 0.17);
      items.push({
        sortY: mVis.y + 0.52,
        draw: () => {
          const px = mVis.x * step + offX;
          const py = mVis.y * step + offY;
          const hopPx = Math.round(mVis.hop * 3.0 * this.scale);
          const idleBob = mVis.hop > 0.02 ? 0 : breathe;
          const shadowScale = 1 - mVis.hop * 0.18;
          const flashing = this.flashes.some((f) => f.entityId === mon.id);

          const isMatureRat = mon.defId === 'mature_rat';
          const isPlagueRat = mon.defId === 'plague_rat';
          const isArmoredRat = mon.defId === 'armored_rat';
          const isAlphaRat = mon.defId === 'alpha_rat';
          const monScale = isAlphaRat
            ? 1.28
            : isArmoredRat
              ? 1.16
              : isPlagueRat
                ? 1.08
                : isMatureRat
                  ? 1.07
                  : mon.defId === 'big_rat'
                    ? 0.96
                    : 1;

          if (mon.isBoss && mon.phase >= 2) {
            const pSpeed = mon.phase >= 3 ? 13 : 9;
            ctx.strokeStyle =
              mon.phase >= 3
                ? `rgba(255, 198, 86, ${0.65 + Math.sin(this.animTime * pSpeed) * 0.3})`
                : `rgba(235, 59, 73, ${0.55 + Math.sin(this.animTime * pSpeed) * 0.3})`;
            ctx.lineWidth = mon.phase >= 3 ? 4 : 3;
            ctx.beginPath();
            ctx.ellipse(px + step / 2, py + step - 2 * this.scale, 24 * this.scale, 10 * this.scale, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else if (isPlagueRat) {
            const pPulse = 0.38 + Math.sin(this.animTime * 5.2) * 0.18;
            ctx.strokeStyle = `rgba(93, 184, 70, ${pPulse.toFixed(2)})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(px + step / 2, py + step - 3 * this.scale, 13 * this.scale, 5.5 * this.scale, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else if (isArmoredRat) {
            ctx.strokeStyle = 'rgba(168, 176, 189, 0.45)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(px + step / 2, py + step - 3 * this.scale, 14 * this.scale, 5.8 * this.scale, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else if (isAlphaRat) {
            const aPulse = 0.55 + Math.sin(this.animTime * 6.8) * 0.22;
            ctx.strokeStyle = `rgba(235, 59, 73, ${aPulse.toFixed(2)})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(px + step / 2, py + step - 2.5 * this.scale, 16.5 * this.scale, 6.8 * this.scale, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.fillStyle = 'rgba(11, 10, 14, 0.54)';
          ctx.beginPath();
          ctx.ellipse(
            px + step / 2,
            py + step - 3 * this.scale,
            (mon.isBoss ? 18 : 10 * monScale) * this.scale * shadowScale,
            (mon.isBoss ? 6 : 4 * monScale) * this.scale * shadowScale,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();

          const baseKey = MONSTERS[mon.defId]?.spriteKey ?? mon.spriteKey;
          const sprKey = flashing ? `${baseKey}_flash` : baseKey;
          const img = assets.get(sprKey) ?? assets.get(baseKey) ?? assets.get(mon.spriteKey);
          const crouch = mon.telegraph ? 2 * this.scale : 0;
          const dw = mon.isBoss ? 64 * this.scale : Math.round(step * monScale);
          const dh = mon.isBoss
            ? 64 * this.scale
            : mon.isDummy || mon.isNpcSpar
              ? 48 * this.scale
              : Math.round(step * monScale);
          const drawX = px - (dw - step) / 2;
          const drawY = py + step - dh + crouch - hopPx - (mon.telegraph ? 0 : idleBob);
          if (img) {
            if (isAmbushShimmer) {
              ctx.save();
              ctx.globalAlpha = 0.28 + Math.sin(this.animTime * 14) * 0.1;
              ctx.drawImage(img, drawX, drawY, dw, dh);
              ctx.restore();
            } else {
              ctx.drawImage(img, drawX, drawY, dw, dh);
            }
          }

          // Animated visual tells distinguishing rat archetypes by ability & tier
          if (!flashing) {
            if (isPlagueRat) {
              // 3 rising toxic bubbles/spores drifting above the plague rat
              for (let i = 0; i < 3; i++) {
                const phase = (this.animTime * 0.85 + i * 0.33 + mon.x * 1.7 + mon.y) % 1;
                const sx = drawX + dw * (0.28 + i * 0.22) + Math.sin(this.animTime * 3.1 + i * 2.1 + mon.x) * 2.5 * this.scale;
                const sy = drawY + dh * (0.58 - phase * 0.56);
                const alpha = Math.sin(phase * Math.PI) * 0.88;
                ctx.fillStyle = i % 2 === 0
                  ? `rgba(126, 245, 59, ${alpha.toFixed(2)})`
                  : `rgba(228, 255, 138, ${alpha.toFixed(2)})`;
                const sz = (i === 1 ? 2 : 1.5) * this.scale;
                ctx.fillRect(Math.round(sx), Math.round(sy), sz, sz);
              }
            } else if (isArmoredRat) {
              // Periodic crisp steel-white metallic glint on dorsal armor plate
              const glintCycle = (this.animTime * 0.9 + mon.x * 0.7 + mon.y * 0.4) % 2.4;
              if (glintCycle < 0.35) {
                const alpha = Math.sin((glintCycle / 0.35) * Math.PI);
                const gx = Math.round(drawX + dw * 0.52);
                const gy = Math.round(drawY + dh * 0.42);
                const arm = Math.round((2 + alpha * 2) * this.scale);
                ctx.fillStyle = `rgba(232, 241, 250, ${(alpha * 0.95).toFixed(2)})`;
                ctx.fillRect(gx - arm, gy, arm * 2 + this.scale, this.scale);
                ctx.fillRect(gx, gy - arm, this.scale, arm * 2 + this.scale);
              }
            } else if (isAlphaRat) {
              // 3 rising fiery crimson rage embers drifting from spiked mane
              for (let i = 0; i < 3; i++) {
                const phase = (this.animTime * 1.15 + i * 0.33 + mon.x * 0.9 + mon.y * 1.3) % 1;
                const sx = drawX + dw * (0.3 + i * 0.18) + Math.sin(this.animTime * 4.2 + i * 1.9 + mon.y) * 2.2 * this.scale;
                const sy = drawY + dh * (0.42 - phase * 0.48);
                const alpha = Math.sin(phase * Math.PI) * 0.9;
                ctx.fillStyle = i === 1
                  ? `rgba(255, 242, 178, ${alpha.toFixed(2)})`
                  : `rgba(255, 56, 72, ${alpha.toFixed(2)})`;
                ctx.fillRect(Math.round(sx), Math.round(sy), 1.5 * this.scale, 1.5 * this.scale);
              }
            }
          }

          if (mon.statuses.some((s) => s.id === 'orc_guard' && s.turns > 0)) {
            const gPulse = 0.6 + Math.sin(this.animTime * 5 + mon.x) * 0.25;
            ctx.save();
            ctx.strokeStyle = `rgba(208, 222, 240, ${gPulse.toFixed(2)})`;
            ctx.lineWidth = Math.max(2, this.scale * 1.1);
            ctx.beginPath();
            ctx.ellipse(px + step * 0.5, py + step * 0.86, step * 0.45, step * 0.2, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          } else if (mon.statuses.some((s) => s.id === 'shield_brace' && s.turns > 0)) {
            const pPulse = 0.55 + Math.sin(this.animTime * 4 + mon.x) * 0.2;
            ctx.save();
            ctx.strokeStyle = `rgba(130, 198, 232, ${pPulse.toFixed(2)})`;
            ctx.lineWidth = Math.max(1.5, this.scale * 0.9);
            ctx.setLineDash([4, 2]);
            ctx.beginPath();
            ctx.ellipse(px + step * 0.5, py + step * 0.86, step * 0.42, step * 0.18, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }

          if (!mon.isDummy && !isAmbushShimmer && (mon.hp < mon.maxHp || mon.alerted || mon.isBoss)) {
            const bw = mon.isBoss ? step * 1.6 : step - 4;
            const bx = px + step / 2 - bw / 2;
            const by = py - (mon.isBoss ? 34 * this.scale : 8 * this.scale);
            ctx.fillStyle = '#14121a';
            ctx.fillRect(bx - 1, by - 1, bw + 2, 5);
            ctx.fillStyle = mon.isBoss && mon.phase >= 2 ? '#ff8578' : '#b81d31';
            ctx.fillRect(bx, by, bw * Math.max(0, mon.hp / mon.maxHp), 3);
          }

          if (mon.telegraph) {
            if (mon.telegraph.kind === 'shield_brace') {
              // Crisp steel shield glint icon above bracing enemy
              const sx = Math.round(px + step / 2);
              const sy = Math.round(py - (mon.isBoss ? 44 * this.scale : 18 * this.scale));
              const w = 5 * this.scale;
              const h = 6 * this.scale;
              ctx.save();
              ctx.fillStyle = '#14121a';
              ctx.beginPath();
              ctx.moveTo(sx - w - 1, sy - h * 0.5 - 1);
              ctx.lineTo(sx + w + 1, sy - h * 0.5 - 1);
              ctx.lineTo(sx + w + 1, sy + h * 0.1);
              ctx.lineTo(sx, sy + h * 0.72 + 1);
              ctx.lineTo(sx - w - 1, sy + h * 0.1);
              ctx.closePath();
              ctx.fill();
              ctx.fillStyle = '#b9c8d8';
              ctx.beginPath();
              ctx.moveTo(sx - w, sy - h * 0.5);
              ctx.lineTo(sx + w, sy - h * 0.5);
              ctx.lineTo(sx + w, sy + h * 0.08);
              ctx.lineTo(sx, sy + h * 0.65);
              ctx.lineTo(sx - w, sy + h * 0.08);
              ctx.closePath();
              ctx.fill();
              ctx.fillStyle = '#eaf4ff';
              ctx.fillRect(sx - w * 0.45, sy - h * 0.35, w * 0.5, h * 0.5);
              ctx.restore();
            } else {
              ctx.font = `700 ${Math.round(7.5 * this.scale)}px "Inter", "Segoe UI", sans-serif`;
              ctx.textAlign = 'center';
              ctx.lineJoin = 'round';
              ctx.lineWidth = 3;
              ctx.strokeStyle = '#121018';
              ctx.strokeText('[!]', px + step / 2, py - (mon.isBoss ? 40 * this.scale : 14 * this.scale));
              ctx.fillStyle = '#ff6b6b';
              ctx.fillText('[!]', px + step / 2, py - (mon.isBoss ? 40 * this.scale : 14 * this.scale));
            }
          }
          if (hasStatus(mon.statuses, 'paralysis')) {
            ctx.font = `700 ${Math.round(6 * this.scale)}px "Inter", "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#121018';
            ctx.strokeText('ПАРАЛИЧ', px + step / 2, py - (mon.isBoss ? 48 * this.scale : 22 * this.scale));
            ctx.fillStyle = '#f7d469';
            ctx.fillText('ПАРАЛИЧ', px + step / 2, py - (mon.isBoss ? 48 * this.scale : 22 * this.scale));
          } else if (hasStatus(mon.statuses, 'off_balance')) {
            ctx.font = `700 ${Math.round(6 * this.scale)}px "Inter", "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#121018';
            ctx.strokeText('ОТКРЫТ', px + step / 2, py - (mon.isBoss ? 48 * this.scale : 22 * this.scale));
            ctx.fillStyle = '#84f0e6';
            ctx.fillText('ОТКРЫТ', px + step / 2, py - (mon.isBoss ? 48 * this.scale : 22 * this.scale));
          }
        },
      });
    }

    // Hero Player (real recolored pixel hero with facing mirror, hand-anchored weapon & combat animations!)
    items.push({
      sortY: pVis.y + 0.55,
      draw: () => {
        this.drawHeroWithGear(ctx, state, pVis, offX, offY, step, breathe);
      },
    });

    items.sort((a, b) => a.sortY - b.sortY);
    for (const it of items) it.draw();

    // Pass 5: Projectiles, slash arcs & impact sparks
    for (const pr of state.projectiles) {
      if (!pr.alive) continue;
      const pcx = pr.x * step + offX + step * 0.5;
      const pcy = pr.y * step + offY + step * 0.5;
      const isEnemyOrTrapProj =
        pr.owner !== 'player' && (pr.kind.startsWith('arrow_') || pr.kind === 'arcane_bolt');

      // Readable dashed trajectory line extending ~3.5 tiles ahead + faint glowing nose dot
      if (isEnemyOrTrapProj && (pr.dx !== 0 || pr.dy !== 0)) {
        const dirLen = Math.hypot(pr.dx, pr.dy) || 1;
        const nx = pr.dx / dirLen;
        const ny = pr.dy / dirLen;
        const lineLen = 3.5 * step;
        const isArcane = pr.kind === 'arcane_bolt';
        ctx.save();
        ctx.strokeStyle = isArcane ? 'rgba(110, 226, 240, 0.72)' : 'rgba(235, 68, 80, 0.78)';
        ctx.lineWidth = Math.max(1.5, this.scale * 0.85);
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(pcx, pcy);
        ctx.lineTo(pcx + nx * lineLen, pcy + ny * lineLen);
        ctx.stroke();
        ctx.setLineDash([]);
        // Faint glowing dot at the projectile nose
        const noseX = pcx + nx * 9 * this.scale;
        const noseY = pcy + ny * 9 * this.scale;
        const glowGrad = ctx.createRadialGradient(noseX, noseY, 0, noseX, noseY, 6 * this.scale);
        glowGrad.addColorStop(0, isArcane ? 'rgba(164, 245, 255, 0.95)' : 'rgba(255, 168, 168, 0.95)');
        glowGrad.addColorStop(0.5, isArcane ? 'rgba(84, 214, 232, 0.45)' : 'rgba(235, 59, 73, 0.45)');
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.arc(noseX, noseY, 6 * this.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isArcane ? '#e0ffff' : '#ffd9d9';
        ctx.beginPath();
        ctx.arc(noseX, noseY, Math.max(1.8, 1.8 * this.scale), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (pr.kind === 'arcane_bolt' || pr.kind === 'spirit_shard') {
        const isArcane = pr.kind === 'arcane_bolt';
        const pKey = isArcane ? 'proj_arcane_bolt' : 'proj_spirit_shard';
        const pImg = assets.get(pKey);
        const ang = Math.atan2(pr.dy, pr.dx);
        ctx.save();
        ctx.translate(pcx, pcy);
        ctx.rotate(ang);
        // Subtle trail glow behind projectile
        const trailGrad = ctx.createLinearGradient(-16 * this.scale, 0, 6 * this.scale, 0);
        if (isArcane) {
          trailGrad.addColorStop(0, 'rgba(142, 130, 217, 0)');
          trailGrad.addColorStop(1, 'rgba(154, 214, 245, 0.55)');
        } else {
          trailGrad.addColorStop(0, 'rgba(80, 228, 218, 0)');
          trailGrad.addColorStop(1, 'rgba(124, 240, 228, 0.6)');
        }
        ctx.fillStyle = trailGrad;
        ctx.fillRect(-16 * this.scale, -3.5 * this.scale, 22 * this.scale, 7 * this.scale);
        if (pImg) {
          const sz = 20 * this.scale;
          ctx.drawImage(pImg, -sz / 2, -sz / 2, sz, sz);
        } else {
          ctx.fillStyle = isArcane ? '#9d8df2' : '#7cf0e4';
          ctx.beginPath();
          ctx.arc(0, 0, 4 * this.scale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      const pKey =
        pr.kind === 'fireball'
          ? 'proj_fireball'
          : pr.kind === 'arrow_poison'
            ? 'proj_arrow_poison'
            : pr.kind === 'arrow_paralysis'
              ? 'proj_arrow_para'
              : pr.kind === 'javelin'
                ? 'proj_javelin'
                : pr.kind === 'throwing_axe'
                  ? 'proj_throwing_axe'
                  : pr.kind === 'blood_bolt'
                    ? 'proj_blood_bolt'
                    : 'proj_arrow_reg';
      const pImg = assets.get(pKey);
      if (pImg) {
        ctx.drawImage(pImg, pr.x * step + offX + 6 * this.scale, pr.y * step + offY + 6 * this.scale, 20 * this.scale, 20 * this.scale);
      }
    }

    for (const sl of this.slashes) {
      const t = 1 - sl.life / sl.maxLife;
      const cx = sl.x * step + offX + step * 0.5;
      const cy = sl.y * step + offY + step * 0.45;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sl.angle);
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = sl.crit ? '#fff2b2' : '#f5cc53';
      ctx.lineWidth = (sl.crit ? 5 : 3) * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, step * 0.42, -0.9 + t * 0.8, 0.7 + t * 0.8);
      ctx.stroke();
      ctx.restore();
    }

    for (const sp of this.sparks) {
      ctx.globalAlpha = Math.max(0, sp.life / sp.maxLife);
      ctx.fillStyle = sp.color;
      ctx.fillRect(sp.x * step + offX, sp.y * step + offY, sp.size * this.scale, sp.size * this.scale);
    }
    ctx.globalAlpha = 1;

    // Pass 6A: Soft explored fog (fog === 1) + feathered boundary rim near fog === 0
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = state.tiles[y]![x]!;
        if (t.fog === 0) continue;
        const px = x * step + offX;
        const py = y * step + offY;
        if (t.fog === 1 && !(state.currentSector === 'village' && t.sector === 'village')) {
          ctx.fillStyle = 'rgba(11, 12, 20, 0.62)';
          ctx.fillRect(px, py, step, step);
        }
        // Soft edge feather toward unexplored void
        const edge = 6 * this.scale;
        if (state.tiles[y - 1]?.[x]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.42)';
          ctx.fillRect(px, py, step, edge);
        }
        if (state.tiles[y + 1]?.[x]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.42)';
          ctx.fillRect(px, py + step - edge, step, edge);
        }
        if (state.tiles[y]?.[x - 1]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.42)';
          ctx.fillRect(px, py, edge, step);
        }
        if (state.tiles[y]?.[x + 1]?.fog === 0) {
          ctx.fillStyle = 'rgba(12, 11, 16, 0.42)';
          ctx.fillRect(px + step - edge, py, edge, step);
        }
      }
    }

    // Pass 6B: Buttery smooth offscreen radial Lightmap (multiply!)
    const lw = Math.max(64, Math.ceil(w / 4));
    const lh = Math.max(64, Math.ceil(h / 4));
    if (this.lightCanvas.width !== lw || this.lightCanvas.height !== lh) {
      this.lightCanvas.width = lw;
      this.lightCanvas.height = lh;
    }
    const lctx = this.lightCtx;
    if (lctx) {
      const sx = lw / w;
      const sy = lh / h;
      // Sector ambient base (warm readable dusk in Village, moody atmospheric slate in dungeon)
      let ambient = 'rgb(112, 118, 138)';
      if (state.currentSector === 'village') ambient = 'rgb(208, 198, 186)';
      else if (state.currentSector === 'life_spring') ambient = 'rgb(118, 148, 158)';
      else if (state.currentSector === 'deep_warrens') ambient = 'rgb(96, 86, 94)';
      else if (state.currentSector === 'boss_arena' || state.currentSector === 'boss_antechamber') ambient = 'rgb(112, 82, 92)';
      else if (state.currentSector === 'shop') ambient = 'rgb(168, 152, 136)';
      else if (state.currentSector === 'f2_entry_camp') ambient = 'rgb(116, 108, 98)';
      else if (state.currentSector === 'goblin_mines' || state.currentSector === 'goblin_warrens') ambient = 'rgb(96, 90, 96)';
      else if (state.currentSector === 'miasma_drift') ambient = 'rgb(92, 104, 80)';
      else if (state.currentSector === 'lakiratas_altar' || state.currentSector === 'f2_boss_sanctum') ambient = 'rgb(100, 74, 84)';
      else if (state.currentSector === 'buried_crypt' || state.currentSector === 'f2_secret_vault') ambient = 'rgb(90, 88, 118)';
      else if (state.currentSector === 'floor3_stairs') ambient = 'rgb(88, 90, 108)';
      else if (state.currentSector === 'f3_entry_camp' || state.currentSector === 'f3_mid_camp') ambient = 'rgb(122, 110, 96)';
      else if (state.currentSector === 'f3_barbican' || state.currentSector === 'f3_barracks') ambient = 'rgb(98, 92, 102)';
      else if (state.currentSector === 'f3_trap_gauntlet') ambient = 'rgb(86, 86, 98)';
      else if (state.currentSector === 'f3_slag_forge') ambient = 'rgb(124, 86, 70)';
      else if (state.currentSector === 'f3_secret_armory') ambient = 'rgb(94, 96, 118)';
      else if (state.currentSector === 'f3_throne_hall') ambient = 'rgb(112, 74, 80)';
      else if (state.currentSector === 'floor4_stairs') ambient = 'rgb(86, 88, 108)';
      else if (state.currentSector === 'f4_entry_camp' || state.currentSector === 'f4_mid_camp') ambient = 'rgb(126, 108, 92)';
      else if (state.currentSector === 'f4_ash_gallery' || state.currentSector === 'f4_guard_hall') ambient = 'rgb(100, 94, 92)';
      else if (state.currentSector === 'f4_ember_hearth') ambient = 'rgb(132, 82, 62)';
      else if (state.currentSector === 'f4_balthazar_arena') ambient = 'rgb(138, 106, 82)';
      else if (state.currentSector === 'f4_secret_sanctum') ambient = 'rgb(96, 98, 120)';
      else if (state.currentSector === 'f4_warlord_gate') ambient = 'rgb(118, 86, 78)';
      else if (state.currentSector === 'f4_boss_arena') ambient = 'rgb(126, 72, 68)';
      else if (state.currentSector === 'floor5_stairs') ambient = 'rgb(108, 98, 96)';
      else if (state.currentSector === 'f5_entry_camp' || state.currentSector === 'f5_mid_camp') ambient = 'rgb(128, 108, 92)';
      else if (state.currentSector === 'f5_outer_palisade' || state.currentSector === 'f5_drum_courtyard') ambient = 'rgb(108, 94, 88)';
      else if (state.currentSector === 'f5_blood_sanctum' || state.currentSector === 'f5_plateau_gate') ambient = 'rgb(112, 76, 80)';
      else if (state.currentSector === 'f5_war_bastion') ambient = 'rgb(96, 88, 96)';
      else if (state.currentSector === 'f5_secret_chapel') ambient = 'rgb(128, 114, 92)';
      else if (state.currentSector === 'f5_blood_plateau') ambient = 'rgb(122, 68, 72)';
      else if (state.currentSector === 'floor6_stairs') ambient = 'rgb(124, 114, 104)';

      lctx.globalCompositeOperation = 'source-over';
      lctx.fillStyle = ambient;
      lctx.fillRect(0, 0, lw, lh);

      lctx.globalCompositeOperation = 'lighter';
      const drawPool = (cx: number, cy: number, radiusPx: number, innerColor: string, midColor: string) => {
        const lx = cx * sx;
        const ly = cy * sy;
        const lr = radiusPx * sx;
        if (lx + lr < 0 || lx - lr > lw || ly + lr < 0 || ly - lr > lh) return;
        const grad = lctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
        grad.addColorStop(0, innerColor);
        grad.addColorStop(0.45, midColor);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.fillStyle = grad;
        lctx.beginPath();
        lctx.arc(lx, ly, lr, 0, Math.PI * 2);
        lctx.fill();
      };

      // Player personal warm lantern aura
      drawPool(
        pVis.x * step + offX + step * 0.5,
        pVis.y * step + offY + step * 0.4,
        4.6 * step,
        'rgba(148, 126, 96, 0.85)',
        'rgba(62, 52, 42, 0.42)'
      );

      // Map lights (torches, village lanterns, Life Spring, Boss Door, Mural, Floor 2 fixtures)
      for (const l of state.lights) {
        if (state.tiles[l.y]?.[l.x]?.fog !== 2) continue;
        const flick =
          l.color === 'torch' || l.color === 'village' || l.color === 'brazier'
            ? 1 + Math.sin(this.animTime * 6.5 + l.x * 2.1) * 0.045 + Math.sin(this.animTime * 11.3 + l.y) * 0.025
            : l.color === 'boss' || l.color === 'crimson_altar'
              ? 1 + Math.sin(this.animTime * 3.8) * 0.08
              : l.color === 'arcane' || l.color === 'miasma'
                ? 1 + Math.sin(this.animTime * 2.9 + l.x) * 0.06
                : 1;
        const cx = l.x * step + offX + step * 0.5;
        const cy = l.y * step + offY + step * 0.35;
        const rad = l.radius * step * 0.92 * flick;
        if (l.color === 'spring') {
          drawPool(cx, cy, rad, 'rgba(85, 225, 215, 0.85)', 'rgba(32, 118, 122, 0.45)');
        } else if (l.color === 'boss') {
          drawPool(cx, cy, rad, 'rgba(225, 72, 68, 0.85)', 'rgba(115, 28, 36, 0.4)');
        } else if (l.color === 'mural') {
          drawPool(cx, cy, rad, 'rgba(155, 130, 220, 0.78)', 'rgba(65, 52, 115, 0.36)');
        } else if (l.color === 'village') {
          drawPool(cx, cy, rad, 'rgba(195, 152, 86, 0.65)', 'rgba(92, 68, 36, 0.3)');
        } else if (l.color === 'crimson_altar') {
          drawPool(cx, cy, rad, 'rgba(184, 29, 49, 0.92)', 'rgba(184, 29, 49, 0.42)');
        } else if (l.color === 'arcane') {
          drawPool(cx, cy, rad, 'rgba(142, 130, 217, 0.88)', 'rgba(142, 130, 217, 0.38)');
        } else if (l.color === 'miasma') {
          drawPool(cx, cy, rad, 'rgba(109, 143, 52, 0.78)', 'rgba(109, 143, 52, 0.34)');
        } else if (l.color === 'brazier') {
          drawPool(cx, cy, rad, 'rgba(245, 180, 68, 0.95)', 'rgba(245, 180, 68, 0.46)');
        } else if (l.color === 'forge') {
          drawPool(cx, cy, rad, 'rgba(255, 132, 48, 0.94)', 'rgba(184, 62, 24, 0.44)');
        } else if (l.color === 'banner') {
          drawPool(cx, cy, rad, 'rgba(220, 68, 76, 0.8)', 'rgba(120, 26, 36, 0.36)');
        } else if (l.color === 'ember') {
          drawPool(cx, cy, rad, 'rgba(255, 118, 42, 0.92)', 'rgba(168, 52, 22, 0.42)');
        } else if (l.color === 'balthazar') {
          drawPool(cx, cy, rad, 'rgba(255, 204, 88, 0.95)', 'rgba(196, 78, 42, 0.46)');
        } else if (l.color === 'blood_gold') {
          drawPool(cx, cy, rad, 'rgba(245, 168, 72, 0.92)', 'rgba(176, 38, 48, 0.46)');
        } else {
          drawPool(cx, cy, rad, 'rgba(235, 162, 74, 0.92)', 'rgba(118, 68, 28, 0.46)');
        }
      }

      // Cozy warm glow spilling from cottage windows & doorways
      for (const win of glowingWindows) {
        drawPool(win.px, win.py, 2.2 * step, 'rgba(185, 132, 62, 0.58)', 'rgba(82, 54, 24, 0.24)');
      }

      // Projectiles in flight
      for (const pr of state.projectiles) {
        if (!pr.alive) continue;
        const pcx = pr.x * step + offX + step * 0.5;
        const pcy = pr.y * step + offY + step * 0.5;
        if (pr.kind === 'fireball') {
          drawPool(pcx, pcy, 3.2 * step, 'rgba(255, 180, 72, 0.95)', 'rgba(185, 70, 24, 0.45)');
        } else if (pr.kind === 'arcane_bolt') {
          drawPool(pcx, pcy, 2.4 * step, 'rgba(142, 130, 217, 0.85)', 'rgba(88, 130, 198, 0.35)');
        } else if (pr.kind === 'spirit_shard') {
          drawPool(pcx, pcy, 2.2 * step, 'rgba(110, 232, 224, 0.85)', 'rgba(42, 132, 136, 0.35)');
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.lightCanvas, 0, 0, w, h);
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    }

    // Pass 6C: Soft additive bloom halos on key light fixtures (screen blend)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const drawHalo = (cx: number, cy: number, r: number, col: string) => {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const l of state.lights) {
      if (state.tiles[l.y]?.[l.x]?.fog !== 2) continue;
      const cx = l.x * step + offX + step * 0.5;
      const cy = l.y * step + offY + (l.color === 'village' ? -0.1 * step : 0.2 * step);
      if (l.color === 'torch') drawHalo(cx, cy, 1.8 * step, 'rgba(245, 165, 65, 0.16)');
      else if (l.color === 'brazier') drawHalo(cx, cy, 2.1 * step, 'rgba(245, 180, 68, 0.19)');
      else if (l.color === 'village' && state.tiles[l.y]?.[l.x]?.kind === 'lantern') {
        drawHalo(cx + 0.18 * step, cy, 1.9 * step, 'rgba(245, 192, 92, 0.17)');
      } else if (l.color === 'spring') drawHalo(cx, cy, 3.2 * step, 'rgba(80, 228, 218, 0.14)');
      else if (l.color === 'boss') drawHalo(cx, cy, 2.2 * step, 'rgba(235, 59, 73, 0.14)');
      else if (l.color === 'crimson_altar') drawHalo(cx, cy, 2.6 * step, 'rgba(184, 29, 49, 0.18)');
      else if (l.color === 'arcane') drawHalo(cx, cy, 2.2 * step, 'rgba(142, 130, 217, 0.16)');
      else if (l.color === 'miasma') drawHalo(cx, cy, 2.0 * step, 'rgba(109, 143, 52, 0.13)');
      else if (l.color === 'forge') drawHalo(cx, cy, 2.8 * step, 'rgba(255, 132, 48, 0.2)');
      else if (l.color === 'banner') drawHalo(cx, cy, 1.9 * step, 'rgba(220, 68, 76, 0.14)');
      else if (l.color === 'ember') drawHalo(cx, cy, 2.3 * step, 'rgba(255, 124, 48, 0.18)');
      else if (l.color === 'balthazar') drawHalo(cx, cy, 2.9 * step, 'rgba(255, 204, 92, 0.22)');
      else if (l.color === 'blood_gold') drawHalo(cx, cy, 2.8 * step, 'rgba(235, 92, 72, 0.2)');
    }
    for (const win of glowingWindows) {
      drawHalo(win.px, win.py, 1.15 * step, 'rgba(245, 190, 92, 0.12)');
    }
    ctx.restore();

    // Ambient particles (embers, fireflies, sparkles, chimney smoke)
    for (const p of this.ambient) {
      if (!p.active) continue;
      const alpha = Math.sin((p.life / p.maxLife) * Math.PI);
      const px = p.x * step + offX;
      const py = p.y * step + offY;
      if (p.kind === 'ember') {
        ctx.fillStyle = `rgba(255, 206, 102, ${(alpha * 0.85).toFixed(2)})`;
        ctx.fillRect(px, py, 2 * this.scale, 2 * this.scale);
      } else if (p.kind === 'firefly') {
        ctx.fillStyle = `rgba(245, 226, 140, ${(alpha * 0.55).toFixed(2)})`;
        ctx.fillRect(px, py, 1.5 * this.scale, 1.5 * this.scale);
      } else if (p.kind === 'sparkle') {
        ctx.fillStyle = `rgba(124, 240, 228, ${(alpha * 0.72).toFixed(2)})`;
        ctx.fillRect(px, py, 2 * this.scale, 2 * this.scale);
      } else if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(165, 158, 172, ${(alpha * 0.24).toFixed(2)})`;
        ctx.fillRect(px, py, 3 * this.scale, 3 * this.scale);
      } else if (p.kind === 'poison_wisp') {
        ctx.fillStyle = `rgba(118, 224, 94, ${(alpha * 0.62).toFixed(2)})`;
        ctx.fillRect(px, py, 2 * this.scale, 2 * this.scale);
      }
    }

    // Note / Last-death epitaph floor glints on explored walkable tiles
    for (let ry = 0; ry < state.height; ry++) {
      for (let rx = 0; rx < state.width; rx++) {
        const nt = state.tiles[ry]?.[rx];
        if (!nt || !nt.noteText || nt.fog === 0) continue;
        const sx = rx * step + offX + step / 2;
        const sy = ry * step + offY + step / 2;
        if (sx < -step || sy < -step || sx > ctx.canvas.width + step || sy > ctx.canvas.height + step) continue;
        const isEpitaph = nt.noteTitle === 'След прошлой попытки';
        const pulse = 0.65 + Math.sin(this.animTime * 3.2 + rx + ry) * 0.25;
        ctx.save();
        ctx.globalAlpha = nt.fog === 2 ? pulse : pulse * 0.45;
        if (isEpitaph) {
          ctx.fillStyle = '#c9444c';
          ctx.fillRect(sx - 2 * this.scale, sy - 4 * this.scale, 1.5 * this.scale, 7 * this.scale);
          ctx.fillRect(sx - 4 * this.scale, sy + 1 * this.scale, 5.5 * this.scale, 1.5 * this.scale);
        } else {
          ctx.fillStyle = '#e8d7ad';
          ctx.fillRect(sx - 3.5 * this.scale, sy - 2.5 * this.scale, 7 * this.scale, 5 * this.scale);
          ctx.fillStyle = '#8b6f42';
          ctx.fillRect(sx - 2.5 * this.scale, sy - 1 * this.scale, 5 * this.scale, 1 * this.scale);
          ctx.fillRect(sx - 2.5 * this.scale, sy + 0.8 * this.scale, 4 * this.scale, 1 * this.scale);
        }
        ctx.restore();
      }
    }

    // Dungeon Hearing sonar rings for hidden monsters within 2 tiles through walls/doors
    if (isSkillUnlocked(state.player, 'dungeon_hearing')) {
      const pulse = (this.animTime * 1.1) % 1;
      for (const m of state.monsters) {
        if (!m.alive || m.isDummy || m.isNpcSpar) continue;
        const mt = state.tiles[m.y]?.[m.x];
        if (!mt || mt.fog === 2) continue;
        if (Math.abs(m.x - state.player.x) + Math.abs(m.y - state.player.y) <= 2) {
          const sx = m.x * step + offX + step / 2;
          const sy = m.y * step + offY + step / 2;
          ctx.save();
          ctx.strokeStyle = `rgba(124, 240, 228, ${((1 - pulse) * 0.75).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, (4 + pulse * 10) * this.scale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // A* Path preview dots
    if (preview?.path && preview.path.length > 0) {
      ctx.save();
      for (let i = 0; i < preview.path.length; i++) {
        const pt = preview.path[i]!;
        const px = pt.x * step + offX + step / 2;
        const py = pt.y * step + offY + step / 2;
        const isLast = i === preview.path.length - 1;
        ctx.fillStyle = isLast ? 'rgba(247, 212, 105, 0.88)' : 'rgba(239, 228, 204, 0.5)';
        ctx.beginPath();
        ctx.arc(px, py, (isLast ? 3.2 : 1.8) * this.scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Ranged LOS preview line
    if (preview?.los) {
      ctx.save();
      for (const pt of preview.los.points) {
        const isBlock = preview.los.blockedAt && pt.x === preview.los.blockedAt.x && pt.y === preview.los.blockedAt.y;
        const px = pt.x * step + offX + step / 2;
        const py = pt.y * step + offY + step / 2;
        if (isBlock) {
          ctx.strokeStyle = 'rgba(235, 59, 73, 0.92)';
          ctx.lineWidth = 2.2;
          const r = 4 * this.scale;
          ctx.beginPath();
          ctx.moveTo(px - r, py - r);
          ctx.lineTo(px + r, py + r);
          ctx.moveTo(px + r, py - r);
          ctx.lineTo(px - r, py + r);
          ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(132, 240, 230, 0.65)';
          ctx.beginPath();
          ctx.arc(px, py, 2 * this.scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Hover highlight
    if (hoverTile && state.tiles[hoverTile.y]?.[hoverTile.x]?.fog === 2) {
      ctx.strokeStyle = 'rgba(220, 200, 162, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(hoverTile.x * step + offX + 1, hoverTile.y * step + offY + 1, step - 2, step - 2);
    }

    // Pass 7: Floating damage/status numbers
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const fl of this.floats) {
      const progress = 1 - fl.life / fl.maxLife;
      const fx = fl.x * step + offX + step / 2;
      const fy = fl.y * step + offY - 12 * this.scale - progress * 24;
      ctx.globalAlpha = Math.max(0, fl.life / fl.maxLife);
      ctx.font = `700 ${Math.round(7.5 * this.scale)}px "Inter", "Segoe UI", sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#121018';
      ctx.strokeText(fl.text, fx, fy);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fx, fy);
    }
    ctx.globalAlpha = 1;

    // Gentle framing vignette (or crimson danger pulse at low HP / Ainshar trial)
    if (state.player.hp <= 25 || state.player.ainsharTrialActive) {
      const pulse = 0.28 + Math.sin(this.animTime * 8) * 0.14;
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.24, w / 2, h / 2, w * 0.66);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(184, 29, 49, ${pulse})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.32, w / 2, h / 2, w * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(8, 7, 14, 0.34)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Tactile hit/crit/burst edge vignette flash (transparent center, colored outer rim, alpha <= 0.36)
    if (this.screenFlashAlpha > 0.005) {
      const a = Math.min(0.36, this.screenFlashAlpha);
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.26, w / 2, h / 2, w * 0.68);
      grad.addColorStop(0, `rgba(${this.screenFlashColor}, 0)`);
      grad.addColorStop(0.65, `rgba(${this.screenFlashColor}, ${(a * 0.28).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${this.screenFlashColor}, ${a.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private getBowNoStringCanvas(img: HTMLImageElement): HTMLCanvasElement {
    if (this.bowNoStringCanvas) return this.bowNoStringCanvas;
    const off = document.createElement('canvas');
    off.width = img.width;
    off.height = img.height;
    const g = off.getContext('2d');
    if (g) {
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0);
      // Clear the straight taut string column (x <= 9, y = 6..21) without touching curved wooden limbs
      g.clearRect(0, 6, 10, 16);
    }
    this.bowNoStringCanvas = off;
    return off;
  }

  private drawHeroWithGear(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    pVis: StepAnim,
    offX: number,
    offY: number,
    step: number,
    breathe: number
  ) {
    const s = this.scale;
    const lunge = this.getLungeOffset('player');
    const px = pVis.x * step + offX + lunge.ox;
    const py = pVis.y * step + offY + lunge.oy;
    const hopPx = Math.round(pVis.hop * 2.2 * s);
    const idleBob = pVis.hop > 0.02 ? 0 : breathe;
    const shadowScale = 1 - pVis.hop * 0.2;
    const flashing = this.flashes.some((f) => f.entityId === 'player');
    const walking = pVis.hop > 0.02;

    // Grounded contact shadow
    ctx.fillStyle = 'rgba(11, 10, 14, 0.55)';
    ctx.beginPath();
    ctx.ellipse(
      px + step / 2,
      py + step - 4 * s,
      10 * s * shadowScale,
      4 * s * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    const spriteTop = py + step - 48 * s - hopPx - idleBob;
    const strideTilt = walking ? this.stepParity * pVis.hop * 0.055 : 0;
    const active = getActiveWeapon(state.player);

    // Dynamic body lean/shift during unarmed punch & kick animations
    let unarmedBodyTilt = 0;
    let unarmedShiftX = 0;
    let unarmedShiftY = 0;
    if (!active && this.weaponAnim && (this.weaponAnim.kind === 'punch' || this.weaponAnim.kind === 'kick')) {
      const anim = this.weaponAnim;
      const t = Math.min(1, anim.elapsed / Math.max(0.01, anim.duration));
      if (anim.kind === 'punch') {
        if (t < 0.22) {
          const p = easeOutCubic(t / 0.22);
          unarmedBodyTilt = -0.12 * p;
          unarmedShiftX = -1.5 * p * s;
          unarmedShiftY = 0;
        } else if (t < 0.56) {
          const p = easeOutCubic((t - 0.22) / 0.34);
          unarmedBodyTilt = -0.12 + 0.3 * p;
          unarmedShiftX = (-1.5 + 4.0 * p) * s;
          unarmedShiftY = Math.sin(p * Math.PI) * 1.0 * s;
        } else {
          const p = easeInOutQuad((t - 0.56) / 0.44);
          unarmedBodyTilt = 0.18 * (1 - p);
          unarmedShiftX = 2.5 * (1 - p) * s;
          unarmedShiftY = 0;
        }
      } else {
        if (t < 0.24) {
          const p = easeOutCubic(t / 0.24);
          unarmedBodyTilt = -0.16 * p;
          unarmedShiftX = -1.0 * p * s;
          unarmedShiftY = -1.5 * p * s;
        } else if (t < 0.58) {
          const p = easeOutCubic((t - 0.24) / 0.34);
          unarmedBodyTilt = -0.16 - 0.1 * p;
          unarmedShiftX = (-1.0 + 3.0 * p) * s;
          unarmedShiftY = (-1.5 - 0.8 * Math.sin(p * Math.PI)) * s;
        } else {
          const p = easeInOutQuad((t - 0.58) / 0.42);
          unarmedBodyTilt = -0.26 * (1 - p);
          unarmedShiftX = 2.0 * (1 - p) * s;
          unarmedShiftY = -1.5 * (1 - p) * s;
        }
      }
    }

    ctx.save();
    // Pivot around hero feet, apply gentle stride tilt and horizontal facing mirror
    ctx.translate(px + 16 * s, spriteTop + 46 * s);
    ctx.rotate(strideTilt);
    ctx.scale(this.heroFacingDir, 1);
    ctx.translate(unarmedShiftX, unarmedShiftY);
    ctx.rotate(unarmedBodyTilt);
    ctx.translate(0, -46 * s);
    ctx.imageSmoothingEnabled = false;

    // Holstered secondary weapon slung diagonally across hero's back
    const secondary =
      state.player.activeWeaponSet === 'main'
        ? state.player.equipment.beltQuick
        : state.player.equipment.mainHand;
    if (secondary && !flashing) {
      const secKind = resolveWeaponVisual(secondary.itemId);
      const secSpec = WEAPON_SPECS[secKind];
      const secKey = resolveWeaponAssetKey(secondary.itemId, secKind);
      const secImg = assets.get(secKey) ?? assets.get(secSpec.assetKey);
      if (secImg) {
        const backBob = walking ? -pVis.hop * 0.6 * s : 0;
        ctx.save();
        ctx.translate(-2 * s, 21 * s + backBob);
        ctx.rotate(-0.62);
        ctx.drawImage(
          secImg,
          -secSpec.gripX * s * 0.9,
          -secSpec.gripY * s * 0.9,
          secImg.width * s * 0.9,
          secImg.height * s * 0.9
        );
        ctx.restore();
      }
    }

    // Hero body drawn centered at local x = -16..+16 (armor does not alter sprite appearance)
    if (state.player.appearance) {
      drawHeroMapSprite(
        ctx,
        state.player.appearance,
        -16 * s,
        0,
        32 * s,
        48 * s,
        flashing,
        this.heroWalkPhase,
        walking
      );
    } else {
      const img = assets.get(flashing ? 'hero_body_flash' : 'hero_body');
      if (img) ctx.drawImage(img, -16 * s, 0, 32 * s, 48 * s);
    }

    // Active weapon anchored to front hand (pixel 25, 27.5 in 32x48 hero_body -> local 9, 27.5)
    if (active) {
      const vKind = resolveWeaponVisual(active.itemId);
      const spec = WEAPON_SPECS[vKind];
      const wKey = resolveWeaponAssetKey(active.itemId, vKind);
      const wImg = assets.get(wKey) ?? assets.get(spec.assetKey);
      if (wImg) {
        const swayAmp = walking ? 0.12 : 0.05;
        const sway = Math.sin(this.animTime * (walking ? 9.5 : 2.6)) * swayAmp;
        const bobY = walking ? -pVis.hop * 0.8 * s : Math.sin(this.animTime * 2.6 - 0.6) * 0.6 * s;

        let handX = (9 + spec.handOffsetX) * s;
        let handY = (27.5 + spec.handOffsetY) * s + bobY;
        let angle = spec.restAngle + sway;
        let drawBowAmt = 0;
        let staffFlare = 0;
        let trailSlash: { t: number; crit: boolean; flip: boolean; dirY: number } | null = null;
        let thrustStreak = 0;

        const anim = this.weaponAnim;
        if (anim) {
          const t = Math.min(1, anim.elapsed / Math.max(0.01, anim.duration));
          const localDirX = anim.dirX * this.heroFacingDir;
          const localDirY = anim.dirY;
          const aimAng = Math.atan2(localDirY, Math.abs(localDirX) < 0.01 && Math.abs(localDirY) < 0.01 ? 1 : localDirX);

          if (anim.kind === 'slash' && vKind === 'sword') {
            const flip = anim.comboFlip ? -1 : 1;
            const aimTilt = Math.max(-0.55, Math.min(0.55, localDirY * 0.55));
            if (t < 0.24) {
              const p = easeOutCubic(t / 0.24);
              angle = spec.restAngle + aimTilt - p * 1.15 * flip;
              handX -= p * 2.2 * s;
              handY -= p * 2.8 * s * flip;
            } else if (t < 0.56) {
              const p = easeOutCubic((t - 0.24) / 0.32);
              angle = spec.restAngle + aimTilt + (-1.15 + p * 2.75) * flip;
              handX += Math.sin(p * Math.PI) * 4.2 * s;
              handY += (localDirY * 2.2 + (p - 0.3) * 1.5 * flip) * s;
            } else {
              const p = easeInOutQuad((t - 0.56) / 0.44);
              angle = spec.restAngle + aimTilt * (1 - p) + 1.6 * flip * (1 - p);
              handX += (1 - p) * 1.2 * s;
            }
            if (t >= 0.2 && t <= 0.68) {
              trailSlash = { t: (t - 0.2) / 0.48, crit: anim.crit, flip: anim.comboFlip, dirY: aimTilt };
            }
          } else if (anim.kind === 'stab' && vKind === 'dagger') {
            const aim = aimAng + Math.PI / 4;
            if (t < 0.28) {
              const p = easeOutCubic(t / 0.28);
              angle = spec.restAngle + (aim - spec.restAngle) * p - p * 0.2;
              handX -= p * 2.0 * s;
            } else if (t < 0.58) {
              const p = easeOutCubic((t - 0.28) / 0.3);
              angle = aim;
              handX += (-2 + p * 9.5) * s;
              handY += localDirY * p * 4.5 * s;
              thrustStreak = 1 - p * 0.6;
            } else {
              const p = easeInOutQuad((t - 0.58) / 0.42);
              angle = aim + (spec.restAngle - aim) * p;
              handX += (1 - p) * 7.5 * s;
              handY += localDirY * (1 - p) * 4.5 * s;
            }
          } else if (anim.kind === 'thrust' && vKind === 'spear') {
            const aim = aimAng + Math.PI / 4;
            const c = Math.cos(aimAng);
            const sn = Math.sin(aimAng);
            if (t < 0.25) {
              const p = easeOutCubic(t / 0.25);
              angle = spec.restAngle + (aim - spec.restAngle) * p;
              handX -= c * p * 4.0 * s;
              handY -= sn * p * 2.5 * s;
            } else if (t < 0.55) {
              const p = easeOutCubic((t - 0.25) / 0.3);
              angle = aim;
              const ext = -4 + p * 14.5;
              handX += c * ext * s;
              handY += sn * ext * s;
              thrustStreak = 1 - Math.abs(p - 0.5) * 1.4;
            } else {
              const p = easeInOutQuad((t - 0.55) / 0.45);
              angle = aim + (spec.restAngle - aim) * p;
              const ext = (1 - p) * 10.5;
              handX += c * ext * s;
              handY += sn * ext * s;
            }
          } else if (anim.kind === 'shoot' && vKind === 'bow') {
            angle = Math.max(-1.0, Math.min(1.0, aimAng));
            if (t < 0.42) {
              drawBowAmt = easeOutCubic(t / 0.42);
              handX += drawBowAmt * 2.5 * s;
            } else if (t < 0.65) {
              const p = (t - 0.42) / 0.23;
              drawBowAmt = (1 - p) * 0.2;
              handX += (2.5 - Math.sin(p * Math.PI) * 2.4) * s;
            } else {
              const p = easeInOutQuad((t - 0.65) / 0.35);
              angle = angle * (1 - p);
              handX += (1 - p) * 1.2 * s;
            }
          } else if (anim.kind === 'cast' && vKind === 'staff') {
            if (t < 0.35) {
              const p = easeOutCubic(t / 0.35);
              angle = spec.restAngle + p * 0.38;
              handX += p * 3.0 * s;
              handY -= p * 3.5 * s;
              staffFlare = p;
            } else {
              const p = easeInOutQuad((t - 0.35) / 0.65);
              angle = spec.restAngle + 0.38 * (1 - p);
              handX += 3.0 * (1 - p) * s;
              handY -= 3.5 * (1 - p) * s;
              staffFlare = 1 - p;
            }
          } else if (anim.kind === 'swap') {
            const p = easeOutCubic(t);
            angle = spec.restAngle - (1 - p) * 0.7;
            handY -= (1 - p) * 4.5 * s;
          }
        }

        // Sword smear arc behind the blade during strike
        if (trailSlash) {
          ctx.save();
          ctx.translate(handX, handY);
          ctx.rotate(spec.restAngle + trailSlash.dirY);
          const alpha = Math.sin(trailSlash.t * Math.PI) * 0.75;
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = trailSlash.crit ? '#fff2b2' : '#dce2ea';
          ctx.lineWidth = (trailSlash.crit ? 4.5 : 3) * s;
          ctx.beginPath();
          if (!trailSlash.flip) {
            ctx.arc(0, 0, 17 * s, -1.65 + trailSlash.t * 0.85, 0.35 + trailSlash.t * 0.75);
          } else {
            ctx.arc(0, 0, 17 * s, -0.4 - trailSlash.t * 0.75, 1.5 - trailSlash.t * 0.85);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Draw weapon sprite pivoted cleanly at its grip pixel
        ctx.save();
        ctx.translate(handX, handY);
        ctx.rotate(angle);

        if (vKind === 'bow' && drawBowAmt > 0.04) {
          const bowNoStr = this.getBowNoStringCanvas(wImg);
          ctx.drawImage(bowNoStr, -spec.gripX * s, -spec.gripY * s, wImg.width * s, wImg.height * s);
          // Dynamic pulled bowstring + nocked arrow
          const strTopX = (8 - spec.gripX) * s;
          const strTopY = (4 - spec.gripY) * s;
          const strBotY = (24 - spec.gripY) * s;
          const pullX = strTopX - drawBowAmt * 7 * s;
          const midY = (14 - spec.gripY) * s;

          ctx.strokeStyle = '#dcc8a2';
          ctx.lineWidth = Math.max(1, s * 0.8);
          ctx.beginPath();
          ctx.moveTo(strTopX, strTopY);
          ctx.lineTo(pullX, midY);
          ctx.lineTo(strTopX, strBotY);
          ctx.stroke();

          // Nocked arrow shaft & tip
          ctx.fillStyle = '#b89c74';
          ctx.fillRect(pullX, midY - 0.5 * s, (14 - drawBowAmt * 2.5) * s, s);
          ctx.fillStyle = '#dce2ea';
          ctx.fillRect(pullX + (13 - drawBowAmt * 2.5) * s, midY - 1 * s, 2 * s, 2 * s);
        } else {
          ctx.drawImage(wImg, -spec.gripX * s, -spec.gripY * s, wImg.width * s, wImg.height * s);
        }

        // Subtle animated glow on Staff crystal tip (arcane cyan-violet for Wand of Random Spirits)
        if (vKind === 'staff') {
          const isSpiritWand = active.itemId === 'wand_of_random_spirits';
          const tipX = (18 - spec.gripX) * s;
          const tipY = (5 - spec.gripY) * s;
          const pulse = 0.28 + Math.sin(this.animTime * 6.5) * 0.1 + staffFlare * 0.55;
          const rad = (7 + staffFlare * 11) * s;
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, rad);
          if (isSpiritWand) {
            grad.addColorStop(0, `rgba(182, 245, 255, ${Math.min(0.95, pulse + 0.25)})`);
            grad.addColorStop(0.45, `rgba(142, 130, 217, ${pulse * 0.72})`);
          } else {
            grad.addColorStop(0, `rgba(255, 242, 178, ${Math.min(0.95, pulse + 0.25)})`);
            grad.addColorStop(0.45, `rgba(235, 90, 55, ${pulse * 0.7})`);
          }
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(tipX, tipY, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Sharp thrust flash streak at spear/dagger tip
        if (thrustStreak > 0.05) {
          const isSpear = vKind === 'spear';
          const tipX = (isSpear ? 33 - spec.gripX : 18 - spec.gripX) * s;
          const tipY = (isSpear ? 3 - spec.gripY : 6 - spec.gripY) * s;
          ctx.save();
          ctx.globalAlpha = thrustStreak * 0.85;
          ctx.strokeStyle = '#fff4e0';
          ctx.lineWidth = 2 * s;
          ctx.beginPath();
          ctx.moveTo(tipX - 8 * s, tipY + 8 * s);
          ctx.lineTo(tipX + 4 * s, tipY - 4 * s);
          ctx.stroke();
          ctx.restore();
        }

        ctx.restore();

        // Crisp 2x2 clenched fist directly over the grip so the hand truly holds the weapon
        const fistColor = state.player.appearance?.skinTone ?? '#c99672';
        ctx.fillStyle = '#14121a';
        ctx.fillRect(handX - 2 * s, handY - 2 * s, 4 * s, 4 * s);
        ctx.fillStyle = fistColor;
        ctx.fillRect(handX - 1 * s, handY - 1 * s, 2 * s, 2 * s);
      }
    } else if (this.weaponAnim && (this.weaponAnim.kind === 'punch' || this.weaponAnim.kind === 'kick')) {
      const anim = this.weaponAnim;
      const t = Math.min(1, anim.elapsed / Math.max(0.01, anim.duration));
      const localDirX = anim.dirX * this.heroFacingDir;
      const localDirY = anim.dirY;
      const aimAng = Math.atan2(localDirY, Math.abs(localDirX) < 0.01 && Math.abs(localDirY) < 0.01 ? 1 : localDirX);
      const burstColor = anim.crit ? '#fff2b2' : '#f5cc53';

      if (anim.kind === 'punch') {
        let reach = 0;
        if (t < 0.22) {
          reach = 4 - 3.5 * easeOutCubic(t / 0.22);
        } else if (t < 0.54) {
          reach = 0.5 + 16.5 * easeOutCubic((t - 0.22) / 0.32);
        } else {
          reach = 17 * (1 - easeInOutQuad((t - 0.54) / 0.46));
        }

        const sleeveColor = state.player.appearance?.cloakColor ?? '#4a3222';
        const fistColor = state.player.appearance?.skinTone ?? '#c99672';

        ctx.save();
        ctx.translate(5 * s, 25 * s);
        ctx.rotate(aimAng);

        // Motion-blur streaks behind the fist during strike peak
        if (t >= 0.22 && t <= 0.64) {
          const streakAlpha = Math.sin(((t - 0.22) / 0.42) * Math.PI) * 0.78;
          ctx.fillStyle = `rgba(245, 232, 200, ${streakAlpha.toFixed(2)})`;
          const base = Math.max(0, (reach - 10) * s);
          ctx.fillRect(base, -3.5 * s, 8 * s, s);
          ctx.fillRect(base - 2 * s, -0.5 * s, 9.5 * s, s);
          ctx.fillRect(base + 0.5 * s, 2.5 * s, 6.5 * s, s);
        }

        // Outlined forearm sleeve
        if (reach > 1) {
          const len = reach * s;
          ctx.fillStyle = '#14121a';
          ctx.fillRect(0, -2.5 * s, len, 5 * s);
          ctx.fillStyle = sleeveColor;
          ctx.fillRect(0, -1.5 * s, len, 3 * s);
        }

        // Chunky pixel fist
        const fx = reach * s - 2 * s;
        ctx.fillStyle = '#14121a';
        ctx.fillRect(fx, -2.5 * s, 6 * s, 5 * s);
        ctx.fillStyle = fistColor;
        ctx.fillRect(fx + s, -1.5 * s, 4 * s, 3 * s);
        // Knuckle highlight on front edge
        ctx.fillStyle = '#fff2d6';
        ctx.fillRect(fx + 3.5 * s, -1.5 * s, 1.5 * s, 3 * s);

        // Impact shockwave ring + burst sparks
        if (t >= 0.34 && t <= 0.68) {
          const imp = (t - 0.34) / 0.34;
          const ix = (reach + 3) * s;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - imp);
          ctx.strokeStyle = burstColor;
          ctx.lineWidth = Math.max(1, (2.2 - imp * 1.2) * s);
          ctx.beginPath();
          ctx.arc(ix, 0, (2.5 + imp * 7.5) * s, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = burstColor;
          const spDist = (4 + imp * 8) * s;
          ctx.fillRect(ix + spDist * 0.85, -spDist * 0.5, 1.5 * s, 1.5 * s);
          ctx.fillRect(ix + spDist * 0.85, spDist * 0.4, 1.5 * s, 1.5 * s);
          ctx.fillRect(ix + spDist, -0.75 * s, 2 * s, 1.5 * s);
          ctx.fillRect(ix - spDist * 0.3, -spDist * 0.85, 1.5 * s, 1.5 * s);
          ctx.restore();
        }

        ctx.restore();
      } else {
        // Kick animation pivoted from front hip
        let sweepOffset = 0;
        let reach = 0;
        if (t < 0.24) {
          const p = easeOutCubic(t / 0.24);
          sweepOffset = -0.55 * p;
          reach = 4 * p;
        } else if (t < 0.56) {
          const p = easeOutCubic((t - 0.24) / 0.32);
          sweepOffset = -0.55 + 0.72 * p;
          reach = 4 + 13.5 * p;
        } else {
          const p = easeInOutQuad((t - 0.56) / 0.44);
          sweepOffset = 0.17 * (1 - p);
          reach = 17.5 * (1 - p);
        }

        ctx.save();
        ctx.translate(3 * s, 35 * s);
        ctx.rotate(aimAng + sweepOffset * 0.85);

        // Curved wind-arc behind the boot during sweep peak
        if (t >= 0.26 && t <= 0.64) {
          const arcAlpha = Math.sin(((t - 0.26) / 0.38) * Math.PI) * 0.72;
          ctx.save();
          ctx.strokeStyle = `rgba(245, 224, 178, ${arcAlpha.toFixed(2)})`;
          ctx.lineWidth = 2.5 * s;
          ctx.beginPath();
          ctx.arc(0, 0, 16 * s, -0.85, 0.2);
          ctx.stroke();
          ctx.restore();
        }

        // Outlined trouser / shin leg
        const shinLen = Math.max(0, (reach - 3) * s);
        if (shinLen > 0) {
          ctx.fillStyle = '#14121a';
          ctx.fillRect(0, -2.5 * s, shinLen, 5 * s);
          ctx.fillStyle = '#2d211b';
          ctx.fillRect(0, -1.5 * s, shinLen, 3 * s);
          if (reach > 6) {
            ctx.fillStyle = '#3b2a1e';
            ctx.fillRect(Math.max(0, shinLen - 3 * s), -2 * s, 3 * s, 4 * s);
          }
        }

        // Chunky pixel medieval leather boot at tip
        const bx = reach * s - 3 * s;
        ctx.fillStyle = '#14121a';
        ctx.fillRect(bx, -2.5 * s, 7 * s, 5 * s);
        ctx.fillStyle = '#5c412d';
        ctx.fillRect(bx + s, -1.5 * s, 5 * s, 3 * s);
        ctx.fillStyle = '#3b2a1e';
        ctx.fillRect(bx + s, 0.5 * s, 2 * s, 1.5 * s);
        ctx.fillStyle = '#8a6544';
        ctx.fillRect(bx + 4 * s, -1.5 * s, 2 * s, 2 * s);

        // Impact burst at boot tip
        if (t >= 0.36 && t <= 0.68) {
          const imp = (t - 0.36) / 0.32;
          const ix = (reach + 3) * s;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - imp);
          ctx.strokeStyle = burstColor;
          ctx.lineWidth = Math.max(1, (2.2 - imp * 1.2) * s);
          ctx.beginPath();
          ctx.arc(ix, 0, (2.5 + imp * 8.5) * s, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = burstColor;
          const spDist = (4 + imp * 8.5) * s;
          ctx.fillRect(ix + spDist * 0.85, -spDist * 0.55, 1.5 * s, 1.5 * s);
          ctx.fillRect(ix + spDist * 0.85, spDist * 0.45, 1.5 * s, 1.5 * s);
          ctx.fillRect(ix + spDist, -0.75 * s, 2 * s, 1.5 * s);
          ctx.restore();
        }

        ctx.restore();
      }
    }

    // Off-hand shield anchored to near forearm (local -6.5, 26.5) with smooth block raise & impact recoil
    const offItem = state.player.equipment.offHand?.itemId;
    const offDef = offItem ? ITEMS[offItem] : null;
    if (offItem && offDef?.category === 'shield') {
      const shKey =
        offItem === 'phalanx_war_shield'
          ? 'weapon_phalanx_shield'
          : offItem === 'heavy_tower_shield' || offItem === 'mine_shield'
            ? 'weapon_shield_tower'
            : 'weapon_shield_wood';
      const sh = assets.get(shKey) ?? assets.get('weapon_shield');
      if (sh) {
        let recoil = 0;
        if (this.shieldAnim) {
          const st = Math.min(1, this.shieldAnim.elapsed / this.shieldAnim.duration);
          recoil = Math.sin(st * Math.PI) * 3.2 * s;
        }
        const shX = (-6.5 + this.blockBlend * 8.0) * s - recoil;
        const shY = (26.5 - this.blockBlend * 2.0) * s - (walking ? pVis.hop * 0.6 * s : 0);
        const shRot = -0.06 + this.blockBlend * 0.08 + (recoil > 0 ? -0.14 : 0);
        const shScale = 1 + this.blockBlend * 0.08;

        ctx.save();
        ctx.translate(shX, shY);
        ctx.rotate(shRot);
        ctx.scale(shScale, shScale);
        ctx.drawImage(sh, (-sh.width / 2) * s, (-sh.height / 2) * s, sh.width * s, sh.height * s);
        ctx.restore();
      }
    }

    ctx.restore();

    // Status aura overlays (unflipped world coords)
    if (hasStatus(state.player.statuses, 'active_block')) {
      ctx.strokeStyle = 'rgba(200, 210, 224, 0.72)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 2, py + 2, step - 4, step - 4);
    } else if (hasStatus(state.player.statuses, 'endurance_invuln')) {
      ctx.strokeStyle = '#fff2b2';
      ctx.lineWidth = 3;
      ctx.strokeRect(px + 1, py + 1, step - 2, step - 2);
    } else if (state.player.dive.active) {
      ctx.fillStyle = 'rgba(50, 181, 184, 0.45)';
      ctx.beginPath();
      ctx.arc(px + step / 2, py + step / 2, 16 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
