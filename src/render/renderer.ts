import { ITEMS } from '../content/items.ts';
import type { GameEvent, GameState, TileKind } from '../core/types/index.ts';
import { getActiveWeapon } from '../core/combat/stats.ts';
import { hasStatus } from '../core/combat/statuses.ts';
import { assets, type VisualStyle } from './assets.ts';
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

interface ShockwaveEffect {
  x: number;
  y: number;
  color: string;
  maxRadius: number;
  life: number;
  maxLife: number;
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
  kind: 'slash' | 'stab' | 'thrust' | 'shoot' | 'cast' | 'swap' | 'melee_pending';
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
  if (kind === 'dagger') return 'dagger';
  if (kind === 'bow') return 'bow';
  if (kind === 'staff') return 'staff';
  return 'sword';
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
  private shockwaves: ShockwaveEffect[] = [];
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
  private lastTheme: VisualStyle = assets.theme;

  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D | null;

  private shakeTime = 0;
  private shakeIntensity = 0;
  private hitStop = 0;
  private speedLinesLife = 0;
  private speedLinesMax = 0.4;
  private speedLinesColor = '#e8eef2';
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

  public consumeEvents(events: GameEvent[]) {
    for (const ev of events) {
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
            this.lunges.set('player', { dx, dy, life: 0.18, maxLife: 0.18 });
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
          color: ev.entityId === 'player' ? '#ff3b6b' : ev.crit ? '#fff4c2' : '#ffd04a',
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
            life: 0.22,
            maxLife: 0.22,
            crit: !!ev.crit,
          });
          const theme = assets.theme;
          if (ev.crit) {
            this.shockwaves.push({
              x: ev.x,
              y: ev.y,
              color: theme === 'pixel' ? '#f5cc53' : theme === 'manhwa' ? '#38e8ff' : '#9e1c28',
              maxRadius: 1.45,
              life: 0.34,
              maxLife: 0.34,
            });
            this.shockwaves.push({
              x: ev.x,
              y: ev.y,
              color: theme === 'pixel' ? '#fff2b2' : theme === 'manhwa' ? '#e8fdff' : '#d8d0c0',
              maxRadius: 0.98,
              life: 0.24,
              maxLife: 0.24,
            });
          } else {
            this.shockwaves.push({
              x: ev.x,
              y: ev.y,
              color: theme === 'pixel' ? '#d8b454' : theme === 'manhwa' ? '#38e8ff' : '#7a8694',
              maxRadius: 0.78,
              life: 0.22,
              maxLife: 0.22,
            });
          }
          const count = ev.crit ? 10 : 6;
          for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.8 + Math.random() * 2.2;
            const sparkColor =
              theme === 'pixel'
                ? ev.crit
                  ? i % 3 === 0 ? '#fff2b2' : i % 3 === 1 ? '#f5cc53' : '#d96b27'
                  : i % 2 === 0 ? '#f5cc53' : '#e6e8ec'
                : theme === 'manhwa'
                  ? ev.crit
                    ? i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#38e8ff' : '#ff2e63'
                    : i % 2 === 0 ? '#38e8ff' : '#d8fbff'
                  : ev.crit
                    ? i % 3 === 0 ? '#d8d0c0' : i % 3 === 1 ? '#c9323e' : '#9e1c28'
                    : i % 2 === 0 ? '#9e1c28' : '#b4bec8';
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.45,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.6,
              color: sparkColor,
              size: ev.crit ? 3 : 2,
              life: 0.25 + Math.random() * 0.2,
              maxLife: 0.45,
            });
          }
        }
        if ((ev.amount ?? 0) >= 8 || ev.crit) {
          this.shakeTime = 0.16;
          this.shakeIntensity = ev.crit ? 4 : 2;
          this.hitStop = 0.065;
          if (ev.crit) {
            this.speedLinesLife = 0.36;
            this.speedLinesMax = 0.36;
            this.speedLinesColor = assets.theme === 'manhwa' ? '#38e8ff' : assets.theme === 'pixel' ? '#f5cc53' : '#c9323e';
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
            color:
              ev.type === 'HEAL'
                ? '#74ccc6'
                : ev.type === 'ENDURANCE'
                  ? '#f2e4c2'
                  : ev.type === 'BLOCK' || ev.type === 'DEFLECT'
                    ? '#d4b47c'
                    : '#c8d2dc',
            life: 1.0,
            maxLife: 1.0,
          });
        }
        if ((ev.type === 'BLOCK' || ev.type === 'DEFLECT') && ev.x !== undefined && ev.y !== undefined) {
          this.shieldAnim = { elapsed: 0, duration: 0.24 };
          this.shockwaves.push({
            x: ev.x,
            y: ev.y,
            color: '#d4b47c',
            maxRadius: 1.15,
            life: 0.28,
            maxLife: 0.28,
          });
          for (let i = 0; i < 8; i++) {
            const ang = (Math.random() - 0.5) * 2.2 - Math.PI * 0.5;
            const spd = 1.0 + Math.random() * 1.9;
            this.sparks.push({
              x: ev.x + 0.5,
              y: ev.y + 0.38,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 0.3,
              color: i % 2 === 0 ? '#f2ead8' : '#d4b47c',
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
          this.speedLinesLife = 0.48;
          this.speedLinesMax = 0.48;
          this.speedLinesColor = '#e8a84c';
          if (ev.x !== undefined && ev.y !== undefined) {
            this.shockwaves.push({
              x: ev.x,
              y: ev.y,
              color: '#ffd04a',
              maxRadius: 1.6,
              life: 0.4,
              maxLife: 0.4,
            });
            this.shockwaves.push({
              x: ev.x,
              y: ev.y,
              color: '#ff2e5f',
              maxRadius: 1.15,
              life: 0.3,
              maxLife: 0.3,
            });
          }
        }
      } else if (ev.type === 'BOSS_PHASE' || ev.type === 'FIREBALL') {
        this.shakeTime = 0.35;
        this.shakeIntensity = 6;
        if (ev.type === 'BOSS_PHASE') {
          this.speedLinesLife = 0.65;
          this.speedLinesMax = 0.65;
          this.speedLinesColor = '#9e1c28';
        }
        if (ev.x !== undefined && ev.y !== undefined) {
          this.shockwaves.push({
            x: ev.x,
            y: ev.y,
            color: '#9e1c28',
            maxRadius: 1.85,
            life: 0.44,
            maxLife: 0.44,
          });
          this.shockwaves.push({
            x: ev.x,
            y: ev.y,
            color: '#d8d0c0',
            maxRadius: 1.25,
            life: 0.32,
            maxLife: 0.32,
          });
          if (ev.text) {
            this.floats.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: '#c9323e',
              life: 1.4,
              maxLife: 1.4,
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
      } else if (t.kind === 'flame_jet') {
        p.active = true;
        p.kind = 'ember';
        p.x = sx + 0.32 + Math.random() * 0.36;
        p.y = sy + 0.45;
        p.vx = (Math.random() - 0.5) * 0.18;
        p.vy = -0.5 - Math.random() * 0.42;
        p.life = p.maxLife = 0.65 + Math.random() * 0.55;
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
    dt: number
  ) {
    this.animTime += dt;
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
      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        this.shockwaves[i]!.life -= dt;
        if (this.shockwaves[i]!.life <= 0) this.shockwaves.splice(i, 1);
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
      if (this.speedLinesLife > 0) this.speedLinesLife = Math.max(0, this.speedLinesLife - dt);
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

    // Resolve melee_pending into the exact equipped weapon animation
    if (this.weaponAnim && this.weaponAnim.kind === 'melee_pending') {
      const vKind = curWeaponId ? resolveWeaponVisual(curWeaponId) : 'sword';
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

    const theme = assets.theme;
    if (theme !== this.lastTheme) {
      this.bowNoStringCanvas = null;
      this.lastTheme = theme;
    }
    const isPixel = theme === 'pixel';
    const isManhwa = theme === 'manhwa';
    const isDarkFantasy = theme === 'dark-fantasy';

    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    this.scale = w >= 1650 ? 3 : 2;
    const step = this.tileSize * this.scale;

    ctx.imageSmoothingEnabled = !isPixel;
    if (!isPixel) ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = isPixel ? '#0d0b12' : isManhwa ? '#060a16' : '#060912';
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
            const key = t.kind === 'wall' ? `wall_face_${t.variant % 4}` : `${t.kind}_face`;
            const img = assets.get(key) ?? assets.get('wall_face');
            if (img) ctx.drawImage(img, px, py, step, step);
            // Crisp cold abyssal blue-steel cornice strip cleanly linking adjacent south-facing walls
            ctx.fillStyle = '#4f6791';
            ctx.fillRect(px, py - 4 * this.scale, step, 2 * this.scale);
            ctx.fillStyle = '#0b0f1c';
            ctx.fillRect(px, py - 6 * this.scale, step, 2 * this.scale);
          } else {
            const topImg = assets.get('wall_top_solid');
            if (topImg) ctx.drawImage(topImg, px, py, step, step);
            else {
              ctx.fillStyle = '#0b0f1c';
              ctx.fillRect(px, py, step, step);
            }
            // Crisp beveled rims ONLY along edges facing non-wall tiles
            const rim = 2 * this.scale;
            if (north && !isDungeonWall(north.kind)) {
              ctx.fillStyle = '#3f557d';
              ctx.fillRect(px, py, step, rim);
            }
            if (west && !isDungeonWall(west.kind)) {
              ctx.fillStyle = '#314366';
              ctx.fillRect(px, py, rim, step);
            }
            if (east && !isDungeonWall(east.kind)) {
              ctx.fillStyle = '#212e47';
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
              ctx.fillStyle = '#3d4f73';
              ctx.fillRect(px, py, step, 2 * this.scale);
              ctx.fillStyle = '#0c101e';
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
            // Cool indigo-slate roof overhang shadow along top of facade
            ctx.fillStyle = 'rgba(8, 12, 24, 0.4)';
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
        else if (t.kind === 'grass') key = `grass_${(x * 3 + y * 5 + t.variant) % 4}`;
        else if (t.kind === 'cobble') key = `cobble_${(x * 5 + y * 3 + t.variant) % 4}`;
        else if (t.kind === 'dirt_path') key = `dirt_path_${(x * 7 + y * 11 + t.variant) % 4}`;
        else if (t.kind === 'sand') {
          key = t.sector === 'life_spring' ? `grass_${(x * 3 + y * 5 + t.variant) % 4}` : `sand_${t.variant % 2}`;
        }
        else if (t.kind === 'water_shallow' || t.kind === 'water_deep') key = `water_shallow_${waterFrame}`;
        else {
          // Floor underneath prop/door/tree/bush/fence/lantern
          if (t.sector === 'village') {
            key = t.kind === 'tree' || t.kind === 'bush' || t.kind === 'fence'
              ? `grass_${(x + y) % 4}`
              : t.kind === 'lantern'
                ? (north?.kind === 'cobble' || south?.kind === 'cobble'
                  ? `cobble_${t.variant % 4}`
                  : north?.kind === 'dirt_path' || south?.kind === 'dirt_path' || west?.kind === 'dirt_path' || east?.kind === 'dirt_path'
                    ? `dirt_path_${t.variant % 4}`
                    : `grass_${t.variant % 4}`)
                : `cobble_${t.variant % 4}`;
            if (t.kind === 'cave_mouth') key = `dirt_path_${t.variant % 4}`;
          } else if (t.sector === 'deep_warrens') {
            key = `warren_${t.variant % 4}`;
          } else if (t.sector === 'life_spring') {
            key = `grass_${(x + y) % 4}`;
          } else {
            key = `stone_${t.variant % 4}`;
          }
          // Y-sorted tall props drawn in Pass 4; flat/low props drawn right here
          if (t.kind !== 'tree' && t.kind !== 'lantern' && t.kind !== 'fence') {
            if (t.kind === 'bush') propKey = `bush_${t.variant % 2}`;
            else if (t.kind === 'spike_trap') propKey = t.trapTriggered ? 'spike_trap_armed' : 'spike_trap';
            else propKey = t.kind;
          }
        }

        const img = assets.get(key);
        if (img) ctx.drawImage(img, px, py, step, step);

        // Smooth feathered grass-to-cobble/dirt edge blending (no rectangular seams)
        if (isPathOrStone(t.kind) || (t.sector === 'village' && key.startsWith('cobble'))) {
          const fringe = Math.round(7 * this.scale);
          if (north?.kind === 'grass') {
            const g = ctx.createLinearGradient(px, py, px, py + fringe);
            g.addColorStop(0, 'rgba(19, 44, 48, 0.85)');
            g.addColorStop(1, 'rgba(19, 44, 48, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, step, fringe);
          }
          if (south?.kind === 'grass') {
            const g = ctx.createLinearGradient(px, py + step, px, py + step - fringe);
            g.addColorStop(0, 'rgba(19, 44, 48, 0.85)');
            g.addColorStop(1, 'rgba(19, 44, 48, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py + step - fringe, step, fringe);
          }
          if (west?.kind === 'grass') {
            const g = ctx.createLinearGradient(px, py, px + fringe, py);
            g.addColorStop(0, 'rgba(19, 44, 48, 0.82)');
            g.addColorStop(1, 'rgba(19, 44, 48, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, fringe, step);
          }
          if (east?.kind === 'grass') {
            const g = ctx.createLinearGradient(px + step, py, px + step - fringe, py);
            g.addColorStop(0, 'rgba(19, 44, 48, 0.82)');
            g.addColorStop(1, 'rgba(19, 44, 48, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px + step - fringe, py, fringe, step);
          }
        }

        // Smooth feathered transition where moonstone cobble plaza meets packed-earth road
        if (t.kind === 'dirt_path') {
          const lip = Math.round(6 * this.scale);
          if (north?.kind === 'cobble') {
            const g = ctx.createLinearGradient(px, py, px, py + lip);
            g.addColorStop(0, 'rgba(52, 70, 107, 0.52)');
            g.addColorStop(1, 'rgba(52, 70, 107, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, step, lip);
          }
          if (south?.kind === 'cobble') {
            const g = ctx.createLinearGradient(px, py + step, px, py + step - lip);
            g.addColorStop(0, 'rgba(52, 70, 107, 0.52)');
            g.addColorStop(1, 'rgba(52, 70, 107, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py + step - lip, step, lip);
          }
          if (east?.kind === 'cobble') {
            const g = ctx.createLinearGradient(px + step, py, px + step - lip, py);
            g.addColorStop(0, 'rgba(52, 70, 107, 0.48)');
            g.addColorStop(1, 'rgba(52, 70, 107, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px + step - lip, py, lip, step);
          }
          if (west?.kind === 'cobble') {
            const g = ctx.createLinearGradient(px, py, px + lip, py);
            g.addColorStop(0, 'rgba(52, 70, 107, 0.48)');
            g.addColorStop(1, 'rgba(52, 70, 107, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, lip, step);
          }
        }

        // Sculpted 4-sided shoreline around Life Spring water + subtle wet-sand darkening halo
        const isWaterTile = (k?: TileKind) => k === 'water_shallow' || k === 'water_deep';
        if (isWaterTile(t.kind)) {
          const bank = Math.round(6 * this.scale);
          const rim = Math.max(1.5, 1.3 * this.scale);
          const foamPulse = 0.42 + Math.sin(this.animTime * 2.8 + x * 0.7 + y * 0.9) * 0.14;
          const foamCol = `rgba(158, 250, 255, ${foamPulse.toFixed(2)})`;
          if (!isWaterTile(north?.kind)) {
            const g = ctx.createLinearGradient(px, py, px, py + bank + this.scale * 2);
            g.addColorStop(0, 'rgba(6, 26, 46, 0.72)');
            g.addColorStop(1, 'rgba(6, 26, 46, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, step, bank + this.scale * 2);
            ctx.fillStyle = foamCol;
            ctx.fillRect(px, py + rim * 0.5, step, rim);
          }
          if (!isWaterTile(south?.kind)) {
            const g = ctx.createLinearGradient(px, py + step, px, py + step - bank);
            g.addColorStop(0, 'rgba(6, 26, 46, 0.56)');
            g.addColorStop(1, 'rgba(6, 26, 46, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py + step - bank, step, bank);
            ctx.fillStyle = foamCol;
            ctx.fillRect(px, py + step - rim * 1.5, step, rim);
          }
          if (!isWaterTile(west?.kind)) {
            const g = ctx.createLinearGradient(px, py, px + bank, py);
            g.addColorStop(0, 'rgba(6, 26, 46, 0.58)');
            g.addColorStop(1, 'rgba(6, 26, 46, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, bank, step);
            ctx.fillStyle = foamCol;
            ctx.fillRect(px + rim * 0.5, py, rim, step);
          }
          if (!isWaterTile(east?.kind)) {
            const g = ctx.createLinearGradient(px + step, py, px + step - bank, py);
            g.addColorStop(0, 'rgba(6, 26, 46, 0.54)');
            g.addColorStop(1, 'rgba(6, 26, 46, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px + step - bank, py, bank, step);
            ctx.fillStyle = foamCol;
            ctx.fillRect(px + step - rim * 1.5, py, rim, step);
          }
        } else if ((t.kind === 'grass' || t.kind === 'sand') && t.sector === 'life_spring') {
          const wet = Math.round(5.5 * this.scale);
          if (isWaterTile(north?.kind)) {
            const g = ctx.createLinearGradient(px, py, px, py + wet);
            g.addColorStop(0, 'rgba(12, 46, 42, 0.48)');
            g.addColorStop(1, 'rgba(12, 46, 42, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, step, wet);
          }
          if (isWaterTile(south?.kind)) {
            const g = ctx.createLinearGradient(px, py + step, px, py + step - wet);
            g.addColorStop(0, 'rgba(12, 46, 42, 0.48)');
            g.addColorStop(1, 'rgba(12, 46, 42, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py + step - wet, step, wet);
          }
          if (isWaterTile(west?.kind)) {
            const g = ctx.createLinearGradient(px, py, px + wet, py);
            g.addColorStop(0, 'rgba(12, 46, 42, 0.42)');
            g.addColorStop(1, 'rgba(12, 46, 42, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px, py, wet, step);
          }
          if (isWaterTile(east?.kind)) {
            const g = ctx.createLinearGradient(px + step, py, px + step - wet, py);
            g.addColorStop(0, 'rgba(12, 46, 42, 0.42)');
            g.addColorStop(1, 'rgba(12, 46, 42, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(px + step - wet, py, wet, step);
          }
        }

        // Grounded cast shadows / ambient occlusion from adjacent walls & houses
        if (north && isWallLike(north.kind)) {
          const shadowH = Math.min(step, 13 * this.scale);
          const sg = ctx.createLinearGradient(px, py, px, py + shadowH);
          sg.addColorStop(0, 'rgba(6, 7, 14, 0.44)');
          sg.addColorStop(0.38, 'rgba(8, 9, 18, 0.24)');
          sg.addColorStop(0.72, 'rgba(10, 10, 20, 0.08)');
          sg.addColorStop(1, 'rgba(10, 10, 20, 0)');
          ctx.fillStyle = sg;
          ctx.fillRect(px, py, step, shadowH);
        }
        if (west && isWallLike(west.kind)) {
          const shadowW = Math.min(step, 7 * this.scale);
          const wg = ctx.createLinearGradient(px, py, px + shadowW, py);
          wg.addColorStop(0, 'rgba(8, 9, 18, 0.24)');
          wg.addColorStop(0.55, 'rgba(10, 10, 20, 0.08)');
          wg.addColorStop(1, 'rgba(10, 10, 20, 0)');
          ctx.fillStyle = wg;
          ctx.fillRect(px, py, shadowW, step);
        }

        if (propKey) {
          const pImg = assets.get(propKey);
          if (pImg) ctx.drawImage(pImg, px, py, step, step);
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

        // Subtle secret wall hint highlight
        if (t.kind === 'secret_wall' && t.fog === 2) {
          const pulse = 0.2 + Math.sin(this.animTime * 4) * 0.12;
          ctx.strokeStyle = `rgba(245, 204, 83, ${pulse})`;
          ctx.lineWidth = this.scale;
          ctx.strokeRect(px + this.scale, py + this.scale, step - 2 * this.scale, step - 2 * this.scale);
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

    // Unified seamless elliptical deep-water abyss, glowing mana heart & expanding ripples (42..43, 12)
    const springCoreTile = state.tiles[12]?.[42];
    if (springCoreTile?.kind === 'water_deep' && springCoreTile.fog === 2) {
      const scx = 43 * step + offX;
      const scy = 12.5 * step + offY;
      ctx.save();
      // Smooth feathered elliptical abyssal basin depth (zero hard rectangle!)
      ctx.translate(scx, scy);
      ctx.scale(1.42, 0.92);
      const abyss = ctx.createRadialGradient(0, 0, step * 0.12, 0, 0, step * 1.45);
      abyss.addColorStop(0, 'rgba(5, 24, 46, 0.88)');
      abyss.addColorStop(0.55, 'rgba(7, 38, 64, 0.56)');
      abyss.addColorStop(1, 'rgba(7, 38, 64, 0)');
      ctx.fillStyle = abyss;
      ctx.beginPath();
      ctx.arc(0, 0, step * 1.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Ethereal pulsing cyan mana heart deep beneath the surface
      const heartPulse = 0.28 + Math.sin(this.animTime * 2.4) * 0.1;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const heart = ctx.createRadialGradient(scx, scy, 0, scx, scy, step * 1.05);
      heart.addColorStop(0, `rgba(182, 252, 255, ${(heartPulse + 0.28).toFixed(2)})`);
      heart.addColorStop(0.35, `rgba(74, 224, 248, ${heartPulse.toFixed(2)})`);
      heart.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = heart;
      ctx.beginPath();
      ctx.ellipse(scx, scy, step * 1.15, step * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Expanding translucent sacred ripples
      ctx.save();
      for (let i = 0; i < 2; i++) {
        const rp = (this.animTime * 0.34 + i * 0.5) % 1;
        const rr = step * (0.38 + rp * 2.15);
        const alpha = (1 - rp) * 0.44;
        ctx.strokeStyle = `rgba(168, 250, 255, ${alpha.toFixed(2)})`;
        ctx.lineWidth = Math.max(1.2, (1.8 - rp * 0.9) * this.scale);
        ctx.beginPath();
        ctx.ellipse(scx, scy, rr, rr * 0.68, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Pass 2: Tactical monster telegraphs
    for (const mon of state.monsters) {
      if (!mon.alive || !mon.telegraph) continue;
      if (state.tiles[mon.y]?.[mon.x]?.fog !== 2) continue;
      const tg = mon.telegraph;
      const tx = tg.targetX * step + offX;
      const ty = tg.targetY * step + offY;
      const pulse = 0.45 + Math.sin(this.animTime * 10) * 0.25;

      ctx.fillStyle = tg.nonLethal ? `rgba(245, 204, 83, ${pulse * 0.5})` : `rgba(235, 59, 73, ${pulse * 0.48})`;
      ctx.fillRect(tx + 2, ty + 2, step - 4, step - 4);
      ctx.strokeStyle = tg.nonLethal ? '#f5cc53' : '#ff8578';
      ctx.lineWidth = 2;
      ctx.strokeRect(tx + 2, ty + 2, step - 4, step - 4);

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
            (npc.id === 'broken_man' && !npc.flags.gaveGear) ||
            (npc.id === 'lost_king_dwarf' && (!state.player.shopUnlocked || state.player.bossDefeated))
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

          const isPlagueRat = mon.defId === 'plague_rat';
          const isArmoredRat = mon.defId === 'armored_rat';
          const isAlphaRat = mon.defId === 'alpha_rat';
          const monScale = isAlphaRat ? 1.28 : isArmoredRat ? 1.16 : isPlagueRat ? 1.06 : 1;

          if (mon.isBoss && mon.phase === 2) {
            ctx.strokeStyle = `rgba(235, 59, 73, ${0.55 + Math.sin(this.animTime * 10) * 0.3})`;
            ctx.lineWidth = 3;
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

          const sprKey = flashing ? `${mon.spriteKey}_flash` : mon.spriteKey;
          const img = assets.get(sprKey) ?? assets.get(mon.spriteKey);
          const crouch = mon.telegraph ? 2 * this.scale : 0;
          const dw = mon.isBoss ? 64 * this.scale : Math.round(step * monScale);
          const dh = mon.isBoss
            ? 64 * this.scale
            : mon.isDummy || mon.isNpcSpar
              ? 48 * this.scale
              : Math.round(step * monScale);
          if (img) {
            ctx.drawImage(img, px - (dw - step) / 2, py + step - dh + crouch - hopPx - (mon.telegraph ? 0 : idleBob), dw, dh);
          }

          if (!mon.isDummy && (mon.hp < mon.maxHp || mon.alerted || mon.isBoss)) {
            const bw = mon.isBoss ? step * 1.6 : step - 4;
            const bx = px + step / 2 - bw / 2;
            const by = py - (mon.isBoss ? 34 * this.scale : 8 * this.scale);
            ctx.fillStyle = '#14121a';
            ctx.fillRect(bx - 1, by - 1, bw + 2, 5);
            ctx.fillStyle = mon.isBoss && mon.phase === 2 ? '#ff8578' : '#b81d31';
            ctx.fillRect(bx, by, bw * Math.max(0, mon.hp / mon.maxHp), 3);
          }

          if (mon.telegraph) {
            ctx.font = `700 ${Math.round(7.5 * this.scale)}px "Inter", "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#121018';
            ctx.strokeText('[!]', px + step / 2, py - (mon.isBoss ? 40 * this.scale : 14 * this.scale));
            ctx.fillStyle = '#ff6b6b';
            ctx.fillText('[!]', px + step / 2, py - (mon.isBoss ? 40 * this.scale : 14 * this.scale));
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
      const pKey =
        pr.kind === 'fireball'
          ? 'proj_fireball'
          : pr.kind === 'arrow_poison'
            ? 'proj_arrow_poison'
            : pr.kind === 'arrow_paralysis'
              ? 'proj_arrow_para'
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
      const alpha = Math.max(0, 1 - t);
      const outer = isPixel
        ? (sl.crit ? '#d96b27' : '#b8963e')
        : isManhwa
          ? (sl.crit ? '#ff2e63' : '#1c8cff')
          : (sl.crit ? '#9e1c28' : '#7a8694');
      const mid = isPixel
        ? '#f5cc53'
        : isManhwa
          ? '#38e8ff'
          : (sl.crit ? '#c9323e' : '#b4bec8');
      const core = isPixel
        ? (sl.crit ? '#fff8d6' : '#fff2b2')
        : isManhwa
          ? (sl.crit ? '#ffffff' : '#d8fbff')
          : (sl.crit ? '#d8d0c0' : '#e2ddd2');
      const maxW = (sl.crit ? 6.5 : 4.5) * this.scale * (1 - t * 0.38);
      this.drawCrescentSlash(
        ctx,
        step * (0.44 + t * 0.1),
        -1.05 + t * 0.72,
        0.95 + t * 0.72,
        maxW,
        outer,
        mid,
        core,
        alpha
      );
      ctx.restore();
    }

    for (const sw of this.shockwaves) {
      const t = Math.min(1, Math.max(0, 1 - sw.life / sw.maxLife));
      const ease = 1 - (1 - t) * (1 - t);
      const r = Math.max(2, sw.maxRadius * step * ease);
      const cx = sw.x * step + offX + step * 0.5;
      const cy = sw.y * step + offY + step * 0.48;
      const alpha = Math.max(0, (1 - t) * (1 - t * 0.35));

      ctx.save();
      ctx.globalAlpha = alpha * 0.42;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = Math.max(1.5, (4.5 - t * 2.5) * this.scale);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.94;
      ctx.strokeStyle = '#e2ddd2';
      ctx.lineWidth = Math.max(1, (1.6 - t * 0.9) * this.scale);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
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
    const fogFill = isPixel
      ? 'rgba(12, 10, 16, 0.64)'
      : isManhwa
        ? 'rgba(6, 10, 22, 0.68)'
        : 'rgba(3, 4, 8, 0.70)';
    const fogEdgeFill = isPixel
      ? 'rgba(12, 10, 16, 0.54)'
      : isManhwa
        ? 'rgba(6, 10, 22, 0.56)'
        : 'rgba(3, 4, 8, 0.58)';
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = state.tiles[y]![x]!;
        if (t.fog === 0) continue;
        const px = x * step + offX;
        const py = y * step + offY;
        if (t.fog === 1 && !(state.currentSector === 'village' && t.sector === 'village')) {
          ctx.fillStyle = fogFill;
          ctx.fillRect(px, py, step, step);
        }
        // Soft edge feather toward unexplored void
        const edge = 6 * this.scale;
        if (state.tiles[y - 1]?.[x]?.fog === 0) {
          ctx.fillStyle = fogEdgeFill;
          ctx.fillRect(px, py, step, edge);
        }
        if (state.tiles[y + 1]?.[x]?.fog === 0) {
          ctx.fillStyle = fogEdgeFill;
          ctx.fillRect(px, py + step - edge, step, edge);
        }
        if (state.tiles[y]?.[x - 1]?.fog === 0) {
          ctx.fillStyle = fogEdgeFill;
          ctx.fillRect(px, py, edge, step);
        }
        if (state.tiles[y]?.[x + 1]?.fog === 0) {
          ctx.fillStyle = fogEdgeFill;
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
      // Sector ambient base tailored to active visual theme
      let ambient = isPixel ? 'rgb(108, 100, 116)' : isManhwa ? 'rgb(88, 108, 148)' : 'rgb(68, 74, 92)';
      if (state.currentSector === 'village') {
        ambient = isPixel ? 'rgb(186, 172, 146)' : isManhwa ? 'rgb(156, 178, 214)' : 'rgb(112, 118, 134)';
      } else if (state.currentSector === 'life_spring') {
        ambient = isPixel ? 'rgb(110, 178, 186)' : isManhwa ? 'rgb(116, 194, 198)' : 'rgb(88, 140, 142)';
      } else if (state.currentSector === 'deep_warrens') {
        ambient = isPixel ? 'rgb(88, 76, 102)' : isManhwa ? 'rgb(86, 72, 126)' : 'rgb(60, 50, 72)';
      } else if (state.currentSector === 'boss_arena' || state.currentSector === 'boss_antechamber') {
        ambient = isPixel ? 'rgb(132, 68, 72)' : isManhwa ? 'rgb(128, 56, 84)' : 'rgb(96, 36, 46)';
      } else if (state.currentSector === 'shop') {
        ambient = isPixel ? 'rgb(172, 152, 128)' : isManhwa ? 'rgb(154, 142, 152)' : 'rgb(118, 102, 90)';
      }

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

      // Player personal flickering torch island
      const pFlick = 1 + Math.sin(this.animTime * 5.2) * 0.035 + Math.sin(this.animTime * 9.7) * 0.02;
      drawPool(
        pVis.x * step + offX + step * 0.5,
        pVis.y * step + offY + step * 0.4,
        4.8 * step * pFlick,
        isPixel ? 'rgba(204, 158, 88, 0.90)' : isManhwa ? 'rgba(136, 178, 224, 0.85)' : 'rgba(168, 118, 66, 0.88)',
        isPixel ? 'rgba(98, 72, 34, 0.36)' : isManhwa ? 'rgba(54, 78, 128, 0.34)' : 'rgba(68, 42, 22, 0.36)'
      );

      // Map lights (torches, village lanterns, Life Spring, Boss Door, Mural)
      for (const l of state.lights) {
        if (state.tiles[l.y]?.[l.x]?.fog !== 2) continue;
        const flick =
          l.color === 'torch' || l.color === 'village'
            ? 1 + Math.sin(this.animTime * 6.5 + l.x * 2.1) * 0.045 + Math.sin(this.animTime * 11.3 + l.y) * 0.025
            : l.color === 'boss'
              ? 1 + Math.sin(this.animTime * 3.8) * 0.08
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
          if (isPixel) {
            drawPool(cx, cy, rad, 'rgba(245, 198, 108, 0.90)', 'rgba(148, 102, 40, 0.42)');
          } else if (isManhwa) {
            drawPool(cx, cy, rad, 'rgba(92, 232, 255, 0.88)', 'rgba(34, 118, 168, 0.42)');
          } else {
            drawPool(cx, cy, rad, 'rgba(208, 122, 48, 0.86)', 'rgba(112, 58, 24, 0.38)');
          }
        } else {
          drawPool(cx, cy, rad, 'rgba(235, 162, 74, 0.92)', 'rgba(118, 68, 28, 0.46)');
        }
      }

      // Cottage window & doorway glow tailored to theme
      for (const win of glowingWindows) {
        if (isPixel) {
          drawPool(win.px, win.py, 2.2 * step, 'rgba(245, 198, 108, 0.62)', 'rgba(128, 86, 32, 0.26)');
        } else if (isManhwa) {
          drawPool(win.px, win.py, 2.2 * step, 'rgba(92, 232, 255, 0.48)', 'rgba(34, 108, 156, 0.22)');
        } else {
          drawPool(win.px, win.py, 2.2 * step, 'rgba(208, 122, 48, 0.56)', 'rgba(92, 46, 18, 0.24)');
        }
      }

      // Fireballs in flight
      for (const pr of state.projectiles) {
        if (!pr.alive || pr.kind !== 'fireball') continue;
        drawPool(pr.x * step + offX + step * 0.5, pr.y * step + offY + step * 0.5, 3.2 * step, 'rgba(255, 180, 72, 0.95)', 'rgba(185, 70, 24, 0.45)');
      }

      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.lightCanvas, 0, 0, w, h);
      ctx.restore();
      ctx.imageSmoothingEnabled = !isPixel;
      if (!isPixel) ctx.imageSmoothingQuality = 'high';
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
      else if (l.color === 'village' && state.tiles[l.y]?.[l.x]?.kind === 'lantern') {
        if (isPixel) {
          drawHalo(cx + 0.18 * step, cy, 2.3 * step, 'rgba(245, 198, 108, 0.24)');
          drawHalo(cx + 0.18 * step, cy, 1.15 * step, 'rgba(255, 232, 156, 0.22)');
        } else if (isManhwa) {
          drawHalo(cx + 0.18 * step, cy, 2.3 * step, 'rgba(92, 232, 255, 0.26)');
          drawHalo(cx + 0.18 * step, cy, 1.15 * step, 'rgba(168, 245, 255, 0.22)');
        } else {
          drawHalo(cx + 0.18 * step, cy, 2.3 * step, 'rgba(208, 122, 48, 0.24)');
          drawHalo(cx + 0.18 * step, cy, 1.15 * step, 'rgba(232, 162, 86, 0.20)');
        }
      } else if (l.color === 'spring') {
        drawHalo(cx, cy, 3.6 * step, 'rgba(116, 204, 198, 0.16)');
        if (state.tiles[l.y]?.[l.x]?.kind === 'lantern') {
          drawHalo(cx + 0.16 * step, cy - 0.15 * step, 2.0 * step, 'rgba(132, 219, 212, 0.22)');
        }
      }
      else if (l.color === 'boss') drawHalo(cx, cy, 2.2 * step, 'rgba(201, 42, 62, 0.16)');
    }
    for (const win of glowingWindows) {
      drawHalo(
        win.px,
        win.py,
        1.35 * step,
        isPixel ? 'rgba(245, 198, 108, 0.20)' : isManhwa ? 'rgba(92, 232, 255, 0.16)' : 'rgba(208, 122, 48, 0.18)'
      );
    }

    // Ghostly ash-moonlight diagonal light shafts (dark-fantasy only)
    if (isDarkFantasy) {
      const shaftRgb =
        state.currentSector === 'life_spring'
          ? '110, 174, 170'
          : state.currentSector === 'village'
            ? '186, 146, 104'
            : state.currentSector === 'boss_arena' || state.currentSector === 'boss_antechamber'
              ? '164, 72, 76'
              : '148, 162, 186';
      const shaftSpan = w * 1.45;
      const shaftHalfH = Math.hypot(w, h) * 0.72;
      const shaftSpecs = [
        { anchor: 0.18, widthFrac: 0.13, speed: 0.21, phase: 0.4, baseAlpha: 0.036, pulse: 0.008, angle: 0.44 },
        { anchor: 0.56, widthFrac: 0.17, speed: 0.16, phase: 2.3, baseAlpha: 0.032, pulse: 0.006, angle: 0.41 },
        { anchor: 0.90, widthFrac: 0.11, speed: 0.24, phase: 4.5, baseAlpha: 0.040, pulse: 0.008, angle: 0.46 },
      ];
      for (const sh of shaftSpecs) {
        const swayX = Math.sin(this.animTime * sh.speed + sh.phase) * w * 0.032;
        const rawX = sh.anchor * shaftSpan - this.camX * 0.08 + this.animTime * 4.2 + swayX;
        const cx = (((rawX % shaftSpan) + shaftSpan) % shaftSpan) - w * 0.225;
        const halfW = Math.max(48, w * sh.widthFrac * 0.5);
        const alpha = Math.max(0.028, Math.min(0.048, sh.baseAlpha + Math.sin(this.animTime * (sh.speed * 1.7) + sh.phase) * sh.pulse));

        ctx.save();
        ctx.translate(cx, h * 0.48);
        ctx.rotate(sh.angle);
        const sGrad = ctx.createLinearGradient(-halfW, 0, halfW, 0);
        sGrad.addColorStop(0, `rgba(${shaftRgb}, 0)`);
        sGrad.addColorStop(0.24, `rgba(${shaftRgb}, ${(alpha * 0.52).toFixed(4)})`);
        sGrad.addColorStop(0.5, `rgba(${shaftRgb}, ${alpha.toFixed(4)})`);
        sGrad.addColorStop(0.76, `rgba(${shaftRgb}, ${(alpha * 0.52).toFixed(4)})`);
        sGrad.addColorStop(1, `rgba(${shaftRgb}, 0)`);
        ctx.fillStyle = sGrad;
        ctx.fillRect(-halfW, -shaftHalfH, halfW * 2, shaftHalfH * 2);
        ctx.restore();
      }
    }
    ctx.restore();

    // Subtle low-lying pale mist/ash wisps drifting across the lower viewport (dark-fantasy only)
    if (isDarkFantasy) {
      const mistRgb =
        state.currentSector === 'life_spring'
          ? '148, 198, 194'
          : state.currentSector === 'village'
            ? '164, 168, 182'
            : state.currentSector === 'boss_arena' || state.currentSector === 'boss_antechamber'
              ? '146, 98, 102'
              : '152, 160, 176';
      const mistSpan = w * 1.7;
      const mistSpecs = [
        { anchor: 0.14, yFrac: 0.86, rxFrac: 0.34, ryFrac: 0.11, speed: 5.4, parallax: 0.12, alpha: 0.082, phase: 0.2 },
        { anchor: 0.48, yFrac: 0.78, rxFrac: 0.40, ryFrac: 0.095, speed: -3.8, parallax: 0.09, alpha: 0.072, phase: 1.9 },
        { anchor: 0.76, yFrac: 0.91, rxFrac: 0.38, ryFrac: 0.12, speed: 4.2, parallax: 0.16, alpha: 0.088, phase: 3.4 },
        { anchor: 0.95, yFrac: 0.82, rxFrac: 0.31, ryFrac: 0.09, speed: -4.9, parallax: 0.11, alpha: 0.068, phase: 5.1 },
      ];
      ctx.save();
      for (const ms of mistSpecs) {
        const driftX = ms.anchor * mistSpan - this.camX * ms.parallax + this.animTime * ms.speed;
        const mx = (((driftX % mistSpan) + mistSpan) % mistSpan) - w * 0.35;
        const my = h * ms.yFrac + Math.sin(this.animTime * 0.32 + ms.phase) * h * 0.018;
        const rx = w * ms.rxFrac;
        const ry = h * ms.ryFrac;
        const ma = ms.alpha * (0.86 + 0.14 * Math.sin(this.animTime * 0.45 + ms.phase));
        ctx.save();
        ctx.globalAlpha = ma;
        ctx.translate(mx, my);
        ctx.scale(1, ry / Math.max(1, rx));
        const mGrad = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
        mGrad.addColorStop(0, `rgba(${mistRgb}, 1)`);
        mGrad.addColorStop(0.5, `rgba(${mistRgb}, 0.45)`);
        mGrad.addColorStop(1, `rgba(${mistRgb}, 0)`);
        ctx.fillStyle = mGrad;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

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

    // Subtle drifting silver/ash dust motes inside visible dungeon rooms (skip in pixel mode)
    if (!isPixel && state.currentSector !== 'village') {
      const moteRgb =
        state.currentSector === 'life_spring'
          ? '172, 228, 224'
          : state.currentSector === 'boss_arena' || state.currentSector === 'boss_antechamber'
            ? '216, 156, 152'
            : '198, 206, 224';
      const moteCount = 18;
      for (let i = 0; i < moteCount; i++) {
        const seedX = (i * 0.6180339 + 0.13) % 1;
        const seedY = (i * 0.381966 + 0.29) % 1;
        const speedX = 4 + (i % 4) * 1.9;
        const speedY = 2.6 + (i % 3) * 1.5;
        const rawX = seedX * w - this.camX * 0.14 + this.animTime * speedX + Math.sin(this.animTime * 0.55 + i * 1.7) * 14;
        const rawY = seedY * h - this.camY * 0.14 - this.animTime * speedY + Math.cos(this.animTime * 0.42 + i * 2.3) * 10;
        const mx = ((rawX % w) + w) % w;
        const my = ((rawY % h) + h) % h;
        const tx = Math.floor((mx - offX) / step);
        const ty = Math.floor((my - offY) / step);
        const mTile = state.tiles[ty]?.[tx];
        if (!mTile || mTile.fog !== 2 || isDungeonWall(mTile.kind)) continue;
        const twinkle = 0.45 + 0.55 * Math.sin(this.animTime * (0.9 + (i % 5) * 0.22) + i * 2.1);
        const r = (i % 3 === 0 ? 1.55 : 1.05) * Math.max(1, this.scale * 0.55);
        const ma = twinkle * (i % 4 === 0 ? 0.26 : 0.16);
        ctx.fillStyle = `rgba(${moteRgb}, ${ma.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // LitRPG System corner-bracket targeting reticle
    if (hoverTile && state.tiles[hoverTile.y]?.[hoverTile.x]?.fog === 2) {
      const rx = hoverTile.x * step + offX;
      const ry = hoverTile.y * step + offY;
      const pulse = 0.72 + Math.sin(this.animTime * 6.5) * 0.24;
      const inset = Math.round((1 + Math.sin(this.animTime * 6.5) * 0.8) * this.scale * 0.5);
      const arm = Math.round(step * 0.24);
      const x0 = rx + inset;
      const y0 = ry + inset;
      const x1 = rx + step - inset;
      const y1 = ry + step - inset;

      const reticleRgb = isPixel ? '245, 204, 83' : isManhwa ? '56, 232, 255' : '168, 138, 92';
      ctx.save();
      ctx.strokeStyle = `rgba(${reticleRgb}, ${(pulse * 0.36).toFixed(2)})`;
      ctx.lineWidth = Math.max(3, 2.4 * this.scale);
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
      ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm);
      ctx.moveTo(x0, y1 - arm); ctx.lineTo(x0, y1); ctx.lineTo(x0 + arm, y1);
      ctx.moveTo(x1 - arm, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - arm);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${reticleRgb}, ${pulse.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.1 * this.scale);
      ctx.beginPath();
      ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
      ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm);
      ctx.moveTo(x0, y1 - arm); ctx.lineTo(x0, y1); ctx.lineTo(x0 + arm, y1);
      ctx.moveTo(x1 - arm, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - arm);
      ctx.stroke();
      ctx.restore();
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
      ctx.strokeStyle = '#090c16';
      ctx.strokeText(fl.text, fx, fy);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fx, fy);
    }
    ctx.globalAlpha = 1;

    // Webtoon comic radial speed-lines on critical hits, ENDURANCE & BOSS_PHASE (skip in pixel mode)
    if (!isPixel && this.speedLinesLife > 0) {
      const slAlpha = Math.min(1, this.speedLinesLife / Math.max(0.01, this.speedLinesMax));
      const cx = w * 0.5;
      const cy = h * 0.5;
      const outerR = Math.hypot(cx, cy) * 1.05;
      const count = 42;
      ctx.save();
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + Math.sin(i * 12.7 + this.animTime * 22) * 0.04;
        const innerFrac = 0.44 + ((i * 37) % 19) * 0.016 + (1 - slAlpha) * 0.18;
        const innerR = outerR * Math.min(0.92, innerFrac);
        const spread = (i % 3 === 0 ? 0.018 : 0.009) * slAlpha;
        ctx.fillStyle = i % 4 === 0 ? this.speedLinesColor : '#d8d0c0';
        ctx.globalAlpha = slAlpha * (i % 4 === 0 ? 0.36 : 0.18);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
        ctx.lineTo(cx + Math.cos(ang - spread) * outerR, cy + Math.sin(ang - spread) * outerR);
        ctx.lineTo(cx + Math.cos(ang + spread) * outerR, cy + Math.sin(ang + spread) * outerR);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Oppressive chiaroscuro framing vignette (or arterial-crimson danger pulse at low HP / Ainshar trial)
    if (state.player.hp <= 25 || state.player.ainsharTrialActive) {
      const pulse = 0.28 + Math.sin(this.animTime * 8) * 0.14;
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.24, w / 2, h / 2, w * 0.66);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(158, 28, 40, ${pulse})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      const outerR = Math.hypot(w * 0.5, h * 0.5) * 1.06;
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.30, w * 0.5, h * 0.5, outerR);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      if (isPixel) {
        grad.addColorStop(0.50, 'rgba(8, 6, 12, 0.04)');
        grad.addColorStop(0.78, 'rgba(8, 6, 12, 0.18)');
        grad.addColorStop(1, 'rgba(8, 6, 12, 0.36)');
      } else if (isManhwa) {
        grad.addColorStop(0.50, 'rgba(4, 8, 20, 0.05)');
        grad.addColorStop(0.78, 'rgba(4, 8, 20, 0.20)');
        grad.addColorStop(1, 'rgba(4, 8, 20, 0.38)');
      } else {
        grad.addColorStop(0.50, 'rgba(3, 4, 8, 0.12)');
        grad.addColorStop(0.78, 'rgba(2, 3, 6, 0.44)');
        grad.addColorStop(1, 'rgba(2, 3, 6, 0.74)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawCrescentSlash(
    ctx: CanvasRenderingContext2D,
    radius: number,
    startAng: number,
    endAng: number,
    maxWidth: number,
    outerColor: string,
    midColor: string | null,
    coreColor: string,
    alpha: number
  ) {
    const traceCrescent = (r: number, width: number) => {
      const segs = 14;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const ang = startAng + (endAng - startAng) * u;
        const taper = Math.sin(u * Math.PI);
        const rr = r + width * 0.5 * taper;
        const x = Math.cos(ang) * rr;
        const y = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = segs; i >= 0; i--) {
        const u = i / segs;
        const ang = startAng + (endAng - startAng) * u;
        const taper = Math.sin(u * Math.PI);
        const rr = r - width * 0.5 * taper;
        ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      }
      ctx.closePath();
    };

    ctx.globalAlpha = alpha * 0.42;
    ctx.fillStyle = outerColor;
    traceCrescent(radius, maxWidth * 1.9);
    ctx.fill();

    ctx.globalAlpha = alpha * 0.92;
    ctx.fillStyle = midColor ?? outerColor;
    traceCrescent(radius, maxWidth * 1.05);
    ctx.fill();

    ctx.globalAlpha = Math.min(1, alpha * 1.05);
    ctx.fillStyle = coreColor;
    traceCrescent(radius, Math.max(1.5, maxWidth * 0.4));
    ctx.fill();
  }

  private getBowNoStringCanvas(img: HTMLImageElement): HTMLCanvasElement {
    if (this.bowNoStringCanvas) return this.bowNoStringCanvas;
    const isPixel = assets.theme === 'pixel';
    const off = document.createElement('canvas');
    off.width = img.width;
    off.height = img.height;
    const g = off.getContext('2d');
    if (g) {
      g.imageSmoothingEnabled = !isPixel;
      if (!isPixel) g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0);
      // Clear the straight taut string column scaled to either 1x pixel (24x28) or 4x HD (96x112) weapon_bow
      const sx = img.width / 24;
      const sy = img.height / 28;
      g.clearRect(0, Math.floor(6 * sy), Math.ceil(10 * sx), Math.ceil(16 * sy));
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
    const theme = assets.theme;
    const isPixel = theme === 'pixel';
    const isManhwa = theme === 'manhwa';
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

    ctx.save();
    // Pivot around hero feet, apply gentle stride tilt and horizontal facing mirror
    ctx.translate(px + 16 * s, spriteTop + 46 * s);
    ctx.rotate(strideTilt);
    ctx.scale(this.heroFacingDir, 1);
    ctx.translate(0, -46 * s);
    ctx.imageSmoothingEnabled = !isPixel;
    if (!isPixel) ctx.imageSmoothingQuality = 'high';

    // Hero body drawn centered at local x = -16..+16
    if (state.player.appearance) {
      drawHeroMapSprite(ctx, state.player.appearance, -16 * s, 0, 32 * s, 48 * s, flashing, this.heroWalkPhase, walking);
    } else {
      const img = assets.get(flashing ? 'hero_body_flash' : 'hero_body');
      if (img) ctx.drawImage(img, -16 * s, 0, 32 * s, 48 * s);
    }

    // Active weapon anchored to hero_body.png forward hand for active theme
    const active = getActiveWeapon(state.player);
    if (active) {
      const vKind = resolveWeaponVisual(active.itemId);
      const spec = WEAPON_SPECS[vKind];
      const wImg = assets.get(spec.assetKey);
      if (wImg) {
        const wScale = isPixel ? s : 0.68 * s;
        const wDrawW = isPixel ? wImg.width * s : (wImg.width / 4) * wScale;
        const wDrawH = isPixel ? wImg.height * s : (wImg.height / 4) * wScale;
        const swayAmp = walking ? 0.12 : 0.05;
        const sway = Math.sin(this.animTime * (walking ? 9.5 : 2.6)) * swayAmp;
        const bobY = walking ? -pVis.hop * 0.8 * s : Math.sin(this.animTime * 2.6 - 0.6) * 0.6 * s;

        const baseHandX = isPixel ? 9 : isManhwa ? 7.4 : 6.3;
        const baseHandY = isPixel ? 27.5 : isManhwa ? 24.8 : 25.6;
        let handX = (baseHandX + spec.handOffsetX) * s;
        let handY = (baseHandY + spec.handOffsetY) * s + bobY;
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

        // Bold double-layered manhwa crescent energy smear behind the blade during strike
        if (trailSlash) {
          ctx.save();
          ctx.translate(handX, handY);
          ctx.rotate(spec.restAngle + trailSlash.dirY);
          const alpha = Math.sin(trailSlash.t * Math.PI) * 0.92;
          const startAng = !trailSlash.flip ? -1.65 + trailSlash.t * 0.85 : -0.4 - trailSlash.t * 0.75;
          const endAng = !trailSlash.flip ? 0.35 + trailSlash.t * 0.75 : 1.5 - trailSlash.t * 0.85;
          this.drawCrescentSlash(
            ctx,
            17 * s,
            startAng,
            endAng,
            (trailSlash.crit ? 5.2 : 3.8) * s,
            isPixel
              ? (trailSlash.crit ? '#d96b27' : '#b8963e')
              : isManhwa
                ? (trailSlash.crit ? '#ff2e63' : '#1c8cff')
                : (trailSlash.crit ? '#9e1c28' : '#7a8694'),
            isPixel
              ? '#f5cc53'
              : isManhwa
                ? '#38e8ff'
                : (trailSlash.crit ? '#c9323e' : '#b4bec8'),
            isPixel
              ? (trailSlash.crit ? '#fff8d6' : '#fff2b2')
              : isManhwa
                ? (trailSlash.crit ? '#ffffff' : '#d8fbff')
                : (trailSlash.crit ? '#d8d0c0' : '#e2ddd2'),
            alpha
          );
          ctx.restore();
        }

        // Draw weapon sprite pivoted cleanly at its grip pixel
        ctx.save();
        ctx.translate(handX, handY);
        ctx.rotate(angle);

        if (vKind === 'bow' && drawBowAmt > 0.04) {
          const bowNoStr = this.getBowNoStringCanvas(wImg);
          ctx.drawImage(bowNoStr, -spec.gripX * wScale, -spec.gripY * wScale, wDrawW, wDrawH);
          // Dynamic pulled bowstring + nocked arrow
          const strTopX = (8 - spec.gripX) * wScale;
          const strTopY = (4 - spec.gripY) * wScale;
          const strBotY = (24 - spec.gripY) * wScale;
          const pullX = strTopX - drawBowAmt * 7 * wScale;
          const midY = (14 - spec.gripY) * wScale;

          ctx.strokeStyle = '#dcc8a2';
          ctx.lineWidth = Math.max(1, s * 0.7);
          ctx.beginPath();
          ctx.moveTo(strTopX, strTopY);
          ctx.lineTo(pullX, midY);
          ctx.lineTo(strTopX, strBotY);
          ctx.stroke();

          // Nocked arrow shaft & tip
          ctx.fillStyle = '#b89c74';
          ctx.fillRect(pullX, midY - 0.5 * wScale, (14 - drawBowAmt * 2.5) * wScale, wScale);
          ctx.fillStyle = '#dce2ea';
          ctx.fillRect(pullX + (13 - drawBowAmt * 2.5) * wScale, midY - 1 * wScale, 2 * wScale, 2 * wScale);
        } else {
          ctx.drawImage(wImg, -spec.gripX * wScale, -spec.gripY * wScale, wDrawW, wDrawH);
        }

        // Subtle animated ember glow on Staff of Flame crystal tip
        if (vKind === 'staff') {
          const tipX = (18 - spec.gripX) * wScale;
          const tipY = (5 - spec.gripY) * wScale;
          const pulse = 0.28 + Math.sin(this.animTime * 6.5) * 0.1 + staffFlare * 0.55;
          const rad = (7 + staffFlare * 11) * s;
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, rad);
          grad.addColorStop(0, `rgba(255, 242, 178, ${Math.min(0.95, pulse + 0.25)})`);
          grad.addColorStop(0.45, `rgba(235, 90, 55, ${pulse * 0.7})`);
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
          const tipX = (isSpear ? 33 - spec.gripX : 18 - spec.gripX) * wScale;
          const tipY = (isSpear ? 3 - spec.gripY : 6 - spec.gripY) * wScale;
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

        // Smooth anti-aliased clenched fist / glove wrap directly over the weapon grip
        const hasGloves = !!state.player.equipment.gloves;
        const fistColor = hasGloves ? '#48342a' : state.player.appearance?.skinTone ?? '#e3bfa1';
        ctx.beginPath();
        ctx.arc(handX, handY, 2.0 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#090c16';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(handX, handY, 1.3 * s, 0, Math.PI * 2);
        ctx.fillStyle = fistColor;
        ctx.fill();
      }
    }

    // Off-hand shield anchored to hero_body.png near forearm for active theme
    const offItem = state.player.equipment.offHand?.itemId;
    if (offItem === 'heavy_tower_shield' || offItem === 'wooden_shield') {
      const shKey = offItem === 'heavy_tower_shield' ? 'weapon_shield_tower' : 'weapon_shield_wood';
      const sh = assets.get(shKey) ?? assets.get('weapon_shield');
      if (sh) {
        const shDrawW = isPixel ? sh.width * s : (sh.width / 4) * s;
        const shDrawH = isPixel ? sh.height * s : (sh.height / 4) * s;
        let recoil = 0;
        if (this.shieldAnim) {
          const st = Math.min(1, this.shieldAnim.elapsed / this.shieldAnim.duration);
          recoil = Math.sin(st * Math.PI) * 3.2 * s;
        }
        const baseShX = isPixel ? -6.5 : isManhwa ? -3.2 : -4.8;
        const baseShY = isPixel ? 26.5 : isManhwa ? 24.8 : 26.1;
        const shX = (baseShX + this.blockBlend * 8.0) * s - recoil;
        const shY = (baseShY - this.blockBlend * 2.0) * s - (walking ? pVis.hop * 0.6 * s : 0);
        const shRot = -0.06 + this.blockBlend * 0.08 + (recoil > 0 ? -0.14 : 0);
        const shScale = 1 + this.blockBlend * 0.08;

        ctx.save();
        ctx.translate(shX, shY);
        ctx.rotate(shRot);
        ctx.scale(shScale, shScale);
        ctx.drawImage(sh, -shDrawW / 2, -shDrawH / 2, shDrawW, shDrawH);
        ctx.restore();
      }
    }

    ctx.restore();

    // Status aura overlays (unflipped world coords)
    if (hasStatus(state.player.statuses, 'active_block')) {
      const bPulse = 0.72 + Math.sin(this.animTime * 8) * 0.2;
      const cx = px + step / 2;
      const cy = py + step / 2;
      const facingAng = this.heroFacingDir >= 0 ? 0 : Math.PI;
      ctx.save();
      // Muted arcane-jade & antique-gold shield frame
      ctx.strokeStyle = `rgba(116, 204, 198, ${(bPulse * 0.30).toFixed(2)})`;
      ctx.lineWidth = Math.max(3, 2.4 * s);
      ctx.strokeRect(px + 2, py + 2, step - 4, step - 4);
      ctx.strokeStyle = `rgba(212, 180, 124, ${bPulse.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, s);
      ctx.strokeRect(px + 2, py + 2, step - 4, step - 4);
      // Forward curved energy shield arc (subtle arcane-jade glow, ivory core)
      ctx.strokeStyle = `rgba(116, 204, 198, ${(bPulse * 0.62).toFixed(2)})`;
      ctx.lineWidth = Math.max(3, 2.6 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, step * 0.56, facingAng - 0.9, facingAng + 0.9);
      ctx.stroke();
      ctx.strokeStyle = '#f2ede2';
      ctx.lineWidth = Math.max(1.5, 1.2 * s);
      ctx.beginPath();
      ctx.arc(cx, cy, step * 0.56, facingAng - 0.85, facingAng + 0.85);
      ctx.stroke();
      ctx.restore();
    } else if (hasStatus(state.player.statuses, 'endurance_invuln')) {
      ctx.strokeStyle = '#f2e4c2';
      ctx.lineWidth = 3;
      ctx.strokeRect(px + 1, py + 1, step - 2, step - 2);
    } else if (state.player.dive.active) {
      ctx.fillStyle = 'rgba(116, 204, 198, 0.38)';
      ctx.beginPath();
      ctx.arc(px + step / 2, py + step / 2, 16 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
