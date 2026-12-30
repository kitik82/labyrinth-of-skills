import type { CharacterAppearance, GameState } from '../core/types/index.ts';
import { drawHeroMapSprite } from './heroSprite.ts';

export interface TownDrawItem {
  sortY: number;
  draw: () => void;
}

interface TownWaypoint {
  x: number;
  y: number;
  wait: number;
  action: 'idle' | 'sweep' | 'hammer' | 'mug' | 'wave' | 'chat' | 'sit' | 'guard';
  facing?: -1 | 1;
}

interface AmbientVillager {
  id: string;
  role: 'guard' | 'baker' | 'merchant_red' | 'merchant_green' | 'courier' | 'blacksmith' | 'innkeeper' | 'elder' | 'herbalist' | 'patron';
  appearance: CharacterAppearance;
  scale: number;
  waypoints: TownWaypoint[];
  speed: number;
  x: number;
  y: number;
  wpIdx: number;
  waitTimer: number;
  facing: -1 | 1;
  walkPhase: number;
  moving: boolean;
  action: TownWaypoint['action'];
  emotePhase: number;
}

interface TownCritter {
  kind: 'chicken' | 'rooster' | 'cat' | 'pigeon';
  homeX: number;
  homeY: number;
  roamRadius: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  waitTimer: number;
  facing: -1 | 1;
  phase: number;
  hop: number;
  color: string;
  accent: string;
}

interface TownParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  kind: 'spark' | 'leaf' | 'butterfly' | 'note';
  color: string;
  phase: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createInitialVillagers(): AmbientVillager[] {
  const defs: Array<{
    id: string;
    role: AmbientVillager['role'];
    appearance: CharacterAppearance;
    scale: number;
    speed: number;
    waypoints: TownWaypoint[];
  }> = [
    {
      id: 'guard_gate',
      role: 'guard',
      scale: 0.94,
      appearance: { name: '', gender: 'male', outfit: 'mercenary', hairColor: '#261b16', cloakColor: '#3a4654', skinTone: '#e3bfa1' },
      speed: 1.0,
      waypoints: [
        { x: 14.8, y: 60.75, wait: 3.6, action: 'guard', facing: 1 },
        { x: 17.8, y: 60.75, wait: 3.8, action: 'guard', facing: -1 },
      ],
    },
    {
      id: 'baker_wife',
      role: 'baker',
      scale: 0.88,
      appearance: { name: '', gender: 'female', outfit: 'ranger', hairColor: '#694630', cloakColor: '#6f4c36', skinTone: '#edd3bc' },
      speed: 0.85,
      waypoints: [
        { x: 6.4, y: 71.05, wait: 4.5, action: 'sweep', facing: 1 },
        { x: 7.4, y: 71.15, wait: 3.8, action: 'sweep', facing: -1 },
      ],
    },
    {
      id: 'merchant_red',
      role: 'merchant_red',
      scale: 0.9,
      appearance: { name: '', gender: 'male', outfit: 'acolyte', hairColor: '#694630', cloakColor: '#6b1d28', skinTone: '#c99672' },
      speed: 0.72,
      waypoints: [
        { x: 10.6, y: 61.18, wait: 5.0, action: 'wave', facing: 1 },
        { x: 11.4, y: 61.18, wait: 4.0, action: 'idle', facing: -1 },
      ],
    },
    {
      id: 'merchant_green',
      role: 'merchant_green',
      scale: 0.9,
      appearance: { name: '', gender: 'female', outfit: 'wanderer', hairColor: '#261b16', cloakColor: '#2e4731', skinTone: '#e3bfa1' },
      speed: 0.72,
      waypoints: [
        { x: 16.4, y: 62.72, wait: 5.5, action: 'idle', facing: -1 },
        { x: 17.1, y: 62.72, wait: 4.2, action: 'wave', facing: -1 },
      ],
    },
    {
      id: 'courier',
      role: 'courier',
      scale: 0.88,
      appearance: { name: '', gender: 'male', outfit: 'ranger', hairColor: '#8f4b2c', cloakColor: '#2b3648', skinTone: '#e3bfa1' },
      speed: 1.9,
      waypoints: [
        { x: 13.55, y: 64.25, wait: 2.2, action: 'idle', facing: -1 },
        { x: 13.55, y: 70.6, wait: 1.1, action: 'idle', facing: 1 },
        { x: 16.4, y: 72.1, wait: 2.5, action: 'chat', facing: 1 },
        { x: 20.55, y: 69.5, wait: 2.4, action: 'wave', facing: 1 },
        { x: 19.6, y: 65.45, wait: 1.2, action: 'idle', facing: -1 },
        { x: 14.35, y: 65.15, wait: 2.0, action: 'idle', facing: -1 },
      ],
    },
    {
      id: 'blacksmith',
      role: 'blacksmith',
      scale: 0.96,
      appearance: { name: '', gender: 'male', outfit: 'mercenary', hairColor: '#261b16', cloakColor: '#4a3222', skinTone: '#8a6f4e' },
      speed: 0.78,
      waypoints: [
        { x: 21.15, y: 76.25, wait: 6.5, action: 'hammer', facing: -1 },
        { x: 21.15, y: 75.55, wait: 2.2, action: 'idle', facing: -1 },
      ],
    },
    {
      id: 'innkeeper',
      role: 'innkeeper',
      scale: 0.92,
      appearance: { name: '', gender: 'male', outfit: 'acolyte', hairColor: '#694630', cloakColor: '#4a3222', skinTone: '#e3bfa1' },
      speed: 0.85,
      waypoints: [
        { x: 24.3, y: 69.1, wait: 4.8, action: 'mug', facing: -1 },
        { x: 23.3, y: 69.1, wait: 3.6, action: 'wave', facing: 1 },
      ],
    },
    {
      id: 'elder',
      role: 'elder',
      scale: 0.9,
      appearance: { name: '', gender: 'female', outfit: 'acolyte', hairColor: '#b2b6be', cloakColor: '#666057', skinTone: '#edd3bc' },
      speed: 0,
      waypoints: [
        { x: 12.8, y: 73.54, wait: 99, action: 'sit', facing: 1 },
      ],
    },
    {
      id: 'herbalist',
      role: 'herbalist',
      scale: 0.88,
      appearance: { name: '', gender: 'female', outfit: 'wanderer', hairColor: '#8f4b2c', cloakColor: '#2e4731', skinTone: '#edd3bc' },
      speed: 0,
      waypoints: [
        { x: 16.75, y: 73.62, wait: 99, action: 'chat', facing: 1 },
      ],
    },
    {
      id: 'patron',
      role: 'patron',
      scale: 0.92,
      appearance: { name: '', gender: 'male', outfit: 'ranger', hairColor: '#261b16', cloakColor: '#4a3222', skinTone: '#c99672' },
      speed: 0.85,
      waypoints: [
        { x: 17.65, y: 73.62, wait: 6.0, action: 'chat', facing: -1 },
        { x: 17.65, y: 72.35, wait: 2.5, action: 'mug', facing: -1 },
      ],
    },
  ];

  return defs.map((d, i) => ({
    ...d,
    x: d.waypoints[0]!.x,
    y: d.waypoints[0]!.y,
    wpIdx: 0,
    waitTimer: 1.0 + (i % 3) * 0.9,
    facing: d.waypoints[0]!.facing ?? 1,
    walkPhase: (i * 0.27) % 1,
    moving: false,
    action: d.waypoints[0]!.action,
    emotePhase: i * 1.4,
  }));
}

function createInitialCritters(): TownCritter[] {
  return [
    { kind: 'chicken', homeX: 5.4, homeY: 71.7, roamRadius: 0.65, x: 5.4, y: 71.7, targetX: 5.9, targetY: 71.6, waitTimer: 1.4, facing: 1, phase: 0.3, hop: 0, color: '#e8e0cf', accent: '#c9413a' },
    { kind: 'rooster', homeX: 7.9, homeY: 72.1, roamRadius: 0.7, x: 7.9, y: 72.1, targetX: 7.4, targetY: 72.3, waitTimer: 2.1, facing: -1, phase: 1.1, hop: 0, color: '#8f4728', accent: '#e03e34' },
    { kind: 'chicken', homeX: 18.8, homeY: 76.4, roamRadius: 0.6, x: 18.8, y: 76.4, targetX: 19.2, targetY: 76.0, waitTimer: 1.0, facing: 1, phase: 2.2, hop: 0, color: '#d8ccb4', accent: '#c9413a' },
    { kind: 'chicken', homeX: 25.0, homeY: 70.6, roamRadius: 0.75, x: 25.0, y: 70.6, targetX: 24.3, targetY: 70.4, waitTimer: 1.8, facing: -1, phase: 3.1, hop: 0, color: '#cfc0a6', accent: '#c9413a' },
    { kind: 'cat', homeX: 13.6, homeY: 66.6, roamRadius: 0.9, x: 13.6, y: 66.6, targetX: 14.3, targetY: 66.5, waitTimer: 4.5, facing: 1, phase: 0.8, hop: 0, color: '#c47a3c', accent: '#f0dec2' },
    { kind: 'pigeon', homeX: 10.2, homeY: 63.3, roamRadius: 0.55, x: 10.2, y: 63.3, targetX: 10.7, targetY: 63.1, waitTimer: 1.6, facing: 1, phase: 0.5, hop: 0, color: '#8f949f', accent: '#4d525c' },
    { kind: 'pigeon', homeX: 12.6, homeY: 65.2, roamRadius: 0.55, x: 12.6, y: 65.2, targetX: 12.2, targetY: 65.5, waitTimer: 2.4, facing: -1, phase: 1.7, hop: 0, color: '#9ca2ad', accent: '#545a66' },
    { kind: 'pigeon', homeX: 22.8, homeY: 70.2, roamRadius: 0.65, x: 22.8, y: 70.2, targetX: 23.3, targetY: 69.9, waitTimer: 2.0, facing: 1, phase: 2.9, hop: 0, color: '#8a8f9a', accent: '#4a4f5a' },
  ];
}

export class TownLifeSystem {
  private villagers: AmbientVillager[] = createInitialVillagers();
  private critters: TownCritter[] = createInitialCritters();
  private particles: TownParticle[] = [];
  private hammerTimer = 0.6;
  private leafTimer = 0.4;
  private noteTimer = 1.8;

  public reset(): void {
    this.villagers = createInitialVillagers();
    this.critters = createInitialCritters();
    this.particles.length = 0;
    this.hammerTimer = 0.6;
    this.leafTimer = 0.4;
    this.noteTimer = 1.8;
  }

  public update(dt: number, tAnim: number, floor: number): void {
    if (floor !== 1) return;
    const effDt = clamp(dt, 0, 0.08);
    if (effDt <= 0) return;

    // Update ambient villagers along town lanes
    for (const v of this.villagers) {
      const wp = v.waypoints[v.wpIdx]!;
      if (v.waypoints.length === 1 || v.speed <= 0) {
        v.moving = false;
        v.action = wp.action;
        v.facing = wp.facing ?? v.facing;
        continue;
      }

      if (v.waitTimer > 0) {
        v.waitTimer -= effDt;
        v.moving = false;
        v.action = wp.action;
        if (wp.facing) v.facing = wp.facing;
        if (v.waitTimer <= 0) {
          v.wpIdx = (v.wpIdx + 1) % v.waypoints.length;
        }
        continue;
      }

      const nextWp = v.waypoints[v.wpIdx]!;
      const dx = nextWp.x - v.x;
      const dy = nextWp.y - v.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 0.06) {
        v.x = nextWp.x;
        v.y = nextWp.y;
        v.waitTimer = nextWp.wait;
        v.moving = false;
        v.action = nextWp.action;
        if (nextWp.facing) v.facing = nextWp.facing;
      } else {
        const step = Math.min(dist, v.speed * effDt);
        v.x += (dx / dist) * step;
        v.y += (dy / dist) * step;
        v.facing = dx >= -0.02 ? 1 : -1;
        v.walkPhase = (v.walkPhase + effDt * (1.6 + v.speed * 0.85)) % 1;
        v.moving = true;
        v.action = 'idle';
      }
    }

    // Blacksmith orange hammer sparks directly on outdoor anvil (20, 76)
    this.hammerTimer -= effDt;
    if (this.hammerTimer <= 0) {
      this.hammerTimer = 1.05;
      const smith = this.villagers.find((x) => x.id === 'blacksmith');
      if (smith && smith.action === 'hammer') {
        for (let i = 0; i < 7; i++) {
          const ang = -Math.PI * 0.92 + Math.random() * Math.PI * 0.88;
          const spd = 1.15 + Math.random() * 1.45;
          this.particles.push({
            x: 20.52,
            y: 76.22,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 0.55,
            life: 0.34 + Math.random() * 0.24,
            maxLife: 0.58,
            kind: 'spark',
            color: i % 2 === 0 ? '#fff2b2' : '#ff8c34',
            phase: Math.random() * 6,
          });
        }
      }
    }

    // Tavern floating musical notes
    this.noteTimer -= effDt;
    if (this.noteTimer <= 0) {
      this.noteTimer = 2.6 + Math.random() * 1.8;
      this.particles.push({
        x: 24.3 + (Math.random() - 0.5) * 0.35,
        y: 67.4,
        vx: (Math.random() - 0.5) * 0.16,
        vy: -0.42,
        life: 1.8,
        maxLife: 1.8,
        kind: 'note',
        color: '#f5d78e',
        phase: tAnim,
      });
    }

    // Drifting leaves & warm garden butterflies
    this.leafTimer -= effDt;
    if (this.leafTimer <= 0 && this.particles.length < 48) {
      this.leafTimer = 0.55 + Math.random() * 0.55;
      const isButterfly = Math.random() < 0.28;
      if (isButterfly) {
        this.particles.push({
          x: 5 + Math.random() * 18,
          y: 62 + Math.random() * 14,
          vx: (Math.random() - 0.5) * 0.45,
          vy: (Math.random() - 0.5) * 0.3,
          life: 3.4 + Math.random() * 2.0,
          maxLife: 5.4,
          kind: 'butterfly',
          color: Math.random() < 0.5 ? '#ffe896' : '#c6e8f8',
          phase: Math.random() * 6.28,
        });
      } else {
        this.particles.push({
          x: 3 + Math.random() * 22,
          y: 58 + Math.random() * 18,
          vx: 0.42 + Math.random() * 0.32,
          vy: 0.26 + Math.random() * 0.18,
          life: 3.2 + Math.random() * 1.8,
          maxLife: 5.0,
          kind: 'leaf',
          color: Math.random() < 0.5 ? '#b88246' : '#8da34e',
          phase: Math.random() * 6.28,
        });
      }
    }

    // Update critters within tight safe roam radii (never under wagon/walls)
    for (const c of this.critters) {
      if (c.waitTimer > 0) {
        c.waitTimer -= effDt;
        c.hop = 0;
        if (c.waitTimer <= 0) {
          const rad = c.roamRadius;
          c.targetX = c.homeX + (Math.random() * 2 - 1) * rad;
          c.targetY = c.homeY + (Math.random() * 2 - 1) * (rad * 0.65);
        }
        continue;
      }
      const dx = c.targetX - c.x;
      const dy = c.targetY - c.y;
      const d = Math.hypot(dx, dy);
      if (d <= 0.05) {
        c.x = c.targetX;
        c.y = c.targetY;
        c.hop = 0;
        c.waitTimer = c.kind === 'cat' ? 3.2 + Math.random() * 3.5 : 1.1 + Math.random() * 2.2;
      } else {
        const spd = c.kind === 'cat' ? 0.85 : c.kind === 'pigeon' ? 0.95 : 1.1;
        const step = Math.min(d, spd * effDt);
        c.x += (dx / d) * step;
        c.y += (dy / d) * step;
        c.facing = dx >= 0 ? 1 : -1;
        c.phase = (c.phase + effDt * 6.5) % (Math.PI * 2);
        c.hop = Math.abs(Math.sin(c.phase)) * (c.kind === 'cat' ? 0.03 : 0.08);
      }
    }

    // Update town particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= effDt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * effDt;
      p.y += p.vy * effDt;
      if (p.kind === 'spark') {
        p.vy += 4.2 * effDt;
      } else if (p.kind === 'leaf') {
        p.x += Math.sin(tAnim * 2.6 + p.phase) * 0.25 * effDt;
      } else if (p.kind === 'butterfly') {
        p.x += Math.sin(tAnim * 4.1 + p.phase) * 0.35 * effDt;
        p.y += Math.cos(tAnim * 5.2 + p.phase) * 0.28 * effDt;
      }
    }
  }

  public collectDrawItems(
    core: GameState,
    ctx: CanvasRenderingContext2D,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number,
    items: TownDrawItem[]
  ): void {
    if (core.floor !== 1) return;
    const isVis = (wx: number, wy: number) => {
      const t = core.tiles[Math.floor(wy)]?.[Math.floor(wx)];
      return !!t && (t.fog === 2 || (core.currentSector === 'village' && t.sector === 'village'));
    };

    // 1. Kitchen Garden (rows of soil + leafy cabbages & carrots beside SW bakery)
    if (isVis(5.2, 70.8)) {
      items.push({
        sortY: 69.8,
        draw: () => this.drawKitchenGarden(ctx, 4.15, 70.15, offX, offY, pxPerTile, s, tAnim),
      });
    }

    // 2. Market Stalls (3 colorful medieval canopies!)
    const stalls: Array<{ wx: number; wy: number; c1: string; c2: string; goods: 'produce' | 'herbs' | 'cloth' }> = [
      { wx: 11.0, wy: 60.85, c1: '#8e2d34', c2: '#e8dcc2', goods: 'produce' },
      { wx: 16.8, wy: 62.35, c1: '#2e6244', c2: '#e6dcc4', goods: 'herbs' },
      { wx: 23.8, wy: 71.55, c1: '#2f4568', c2: '#e3c47a', goods: 'cloth' },
    ];
    for (const st of stalls) {
      if (!isVis(st.wx, st.wy)) continue;
      items.push({
        sortY: st.wy + 0.35,
        draw: () => this.drawMarketStall(ctx, st.wx, st.wy, st.c1, st.c2, st.goods, offX, offY, pxPerTile, s, tAnim),
      });
    }

    // 3. Swinging Wrought-Iron Tavern Sign on East Tavern facade
    if (isVis(22.2, 68.0)) {
      items.push({
        sortY: 68.15,
        draw: () => this.drawTavernSign(ctx, 22.15, 67.5, offX, offY, pxPerTile, s, tAnim),
      });
    }

    // 4. Wooden Merchant Wagon on Southern Caravan Rest
    if (isVis(16.6, 75.3)) {
      items.push({
        sortY: 75.6,
        draw: () => this.drawMerchantWagon(ctx, 16.6, 75.4, offX, offY, pxPerTile, s),
      });
    }

    // 5. Billowing Laundry Line placed cleanly on sunny grass EAST of garden (zero overlap!)
    if (isVis(8.1, 71.1)) {
      items.push({
        sortY: 71.25,
        draw: () => this.drawLaundryLine(ctx, 7.2, 9.05, 71.15, offX, offY, pxPerTile, s, tAnim),
      });
    }

    // 6. Training Yard Weapon Rack cleanly clear of fence rail (y=60!)
    if (isVis(6.25, 62.65)) {
      items.push({
        sortY: 62.7,
        draw: () => this.drawWeaponRack(ctx, 6.25, 62.65, offX, offY, pxPerTile, s),
      });
    }

    // 7. Wooden Town Benches (Well & Communal Hearth)
    const benches: Array<[number, number]> = [
      [12.8, 64.55],
      [12.8, 73.5],
      [15.8, 73.5],
      [25.1, 69.2],
    ];
    for (const [bx, by] of benches) {
      if (!isVis(bx, by)) continue;
      items.push({
        sortY: by + 0.02,
        draw: () => this.drawBench(ctx, bx, by, offX, offY, pxPerTile, s),
      });
    }

    // 8. Cooking-pot Tripod over the communal courtyard brazier (14,73)
    if (isVis(14.5, 73.5)) {
      items.push({
        sortY: 73.55,
        draw: () => this.drawCookingPot(ctx, 14.5, 73.45, offX, offY, pxPerTile, s, tAnim),
      });
    }

    // 9. Stacked Firewood & Hay Bales tucked cleanly in open yard corners (zero wall overlap!)
    const clutter: Array<{ wx: number; wy: number; kind: 'wood' | 'hay' }> = [
      { wx: 3.6, wy: 60.6, kind: 'wood' },
      { wx: 25.4, wy: 78.3, kind: 'wood' },
      { wx: 18.2, wy: 75.5, kind: 'hay' },
      { wx: 12.2, wy: 77.7, kind: 'hay' },
      { wx: 27.1, wy: 69.6, kind: 'hay' },
    ];
    for (const cl of clutter) {
      if (!isVis(cl.wx, cl.wy)) continue;
      items.push({
        sortY: cl.wy + 0.1,
        draw: () =>
          cl.kind === 'wood'
            ? this.drawFirewood(ctx, cl.wx, cl.wy, offX, offY, pxPerTile, s)
            : this.drawHayBale(ctx, cl.wx, cl.wy, offX, offY, pxPerTile, s),
      });
    }

    // 10. Ambient Town Critters (chickens, rooster, ginger cat, pigeons)
    for (const c of this.critters) {
      if (!isVis(c.x, c.y)) continue;
      items.push({
        sortY: c.y + 0.08,
        draw: () => this.drawCritter(ctx, c, offX, offY, pxPerTile, s, tAnim),
      });
    }

    // 11. Living Pixel-Art Ambient Townsfolk (sorted naturally in front of benches!)
    for (const v of this.villagers) {
      if (!isVis(v.x, v.y)) continue;
      items.push({
        sortY: v.action === 'sit' ? v.y + 0.14 : v.y + 0.12,
        draw: () => this.drawVillager(ctx, v, offX, offY, pxPerTile, s, tAnim),
      });
    }
  }

  public renderOverlayParticles(
    core: GameState,
    ctx: CanvasRenderingContext2D,
    offX: number,
    offY: number,
    pxPerTile: number,
    s: number,
    tAnim: number
  ): void {
    if (core.floor !== 1) return;
    ctx.save();
    for (const p of this.particles) {
      const pt = core.tiles[Math.floor(p.y)]?.[Math.floor(p.x)];
      if (!pt || (pt.fog !== 2 && !(core.currentSector === 'village' && pt.sector === 'village'))) continue;
      const alpha = Math.sin(clamp(p.life / Math.max(0.01, p.maxLife), 0, 1) * Math.PI);
      const px = p.x * pxPerTile + offX;
      const py = p.y * pxPerTile + offY;
      ctx.globalAlpha = alpha;
      if (p.kind === 'spark') {
        ctx.fillStyle = p.color;
        ctx.fillRect(px, py, 2.2 * s, 2.2 * s);
      } else if (p.kind === 'leaf') {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(tAnim * 2.2 + p.phase);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, 2.4 * s, 1.2 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'butterfly') {
        const wing = Math.abs(Math.sin(tAnim * 18 + p.phase));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(px - 1.2 * s * wing, py, 1.6 * s * wing + 0.4 * s, 1.4 * s, -0.3, 0, Math.PI * 2);
        ctx.ellipse(px + 1.2 * s * wing, py, 1.6 * s * wing + 0.4 * s, 1.4 * s, 0.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'note') {
        ctx.font = `700 ${Math.round(7.5 * s)}px "Alegreya Sans", sans-serif`;
        ctx.fillStyle = p.color;
        ctx.textAlign = 'center';
        ctx.fillText('♪', px, py);
      }
    }
    ctx.restore();
  }

  private drawKitchenGarden(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number, tAnim: number): void {
    const px = wx * ppt + offX;
    const py = wy * ppt + offY;
    const gw = ppt * 2.15;
    const gh = ppt * 1.4;
    ctx.save();
    ctx.fillStyle = '#251a12';
    ctx.fillRect(px - 1.5 * s, py - 1.5 * s, gw + 3 * s, gh + 3 * s);
    ctx.fillStyle = '#3b2b1e';
    ctx.fillRect(px, py, gw, gh);
    ctx.fillStyle = '#4e3927';
    for (let r = 0; r < 3; r++) {
      const ry = py + (0.14 + r * 0.43) * ppt;
      ctx.fillRect(px + 3 * s, ry, gw - 6 * s, 8 * s);
      for (let c = 0; c < 4; c++) {
        const cx = px + (0.28 + c * 0.52) * ppt;
        const sway = Math.sin(tAnim * 2.0 + r + c) * 0.6 * s;
        if (r === 1) {
          ctx.fillStyle = '#3e6e32';
          ctx.beginPath();
          ctx.arc(cx + sway, ry + 3 * s, 3.2 * s, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#c87228';
          ctx.fillRect(cx - 1.2 * s, ry + 5 * s, 2.4 * s, 2.5 * s);
        } else {
          ctx.fillStyle = '#325a2b';
          ctx.beginPath();
          ctx.arc(cx + sway, ry + 4 * s, 4.4 * s, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#5c9142';
          ctx.beginPath();
          ctx.arc(cx - 1 * s + sway, ry + 3 * s, 2.6 * s, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#4e3927';
      }
    }
    ctx.restore();
  }

  private drawMarketStall(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    c1: string,
    c2: string,
    goods: 'produce' | 'herbs' | 'cloth',
    offX: number,
    offY: number,
    ppt: number,
    s: number,
    tAnim: number
  ): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    const w = 48 * s;
    const h = 36 * s;
    const flutter = Math.sin(tAnim * 2.6 + wx * 1.4) * 1.2 * s;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.44)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 6 * s, w * 0.56, 7.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#3a271a';
    ctx.fillRect(cx - w * 0.46, cy - 22 * s, 3.2 * s, 26 * s);
    ctx.fillRect(cx + w * 0.46 - 3.2 * s, cy - 22 * s, 3.2 * s, 26 * s);
    ctx.fillStyle = '#5e3d26';
    ctx.fillRect(cx - w * 0.48, cy - 6 * s, w * 0.96, 11 * s);
    ctx.fillStyle = '#7c5334';
    ctx.fillRect(cx - w * 0.48, cy - 8 * s, w * 0.96, 3.5 * s);
    ctx.strokeStyle = '#1c130e';
    ctx.lineWidth = Math.max(1, 0.9 * s);
    ctx.strokeRect(cx - w * 0.48, cy - 8 * s, w * 0.96, 13 * s);

    if (goods === 'produce') {
      const colors = ['#c94238', '#d9a43c', '#5e963c', '#c94238', '#c88c48', '#d4b47c'];
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = colors[i]!;
        ctx.beginPath();
        ctx.arc(cx - 15 * s + i * 6 * s, cy - 9.2 * s, 2.6 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (goods === 'herbs') {
      const colors = ['#4fd47a', '#6eb8e8', '#d9689a', '#62d478', '#e8b848'];
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = '#241c24';
        ctx.fillRect(cx - 13 * s + i * 6.5 * s - 2 * s, cy - 12.5 * s, 4 * s, 5.5 * s);
        ctx.fillStyle = colors[i]!;
        ctx.fillRect(cx - 13 * s + i * 6.5 * s - 1.2 * s, cy - 11.2 * s, 2.4 * s, 3.6 * s);
      }
    } else {
      const colors = ['#b43c44', '#3f6290', '#d8a642'];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = colors[i]!;
        ctx.fillRect(cx - 16 * s + i * 11 * s, cy - 11.5 * s, 9.5 * s, 4.5 * s);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(cx - 16 * s + i * 11 * s, cy - 11.5 * s, 9.5 * s, 1.4 * s);
      }
    }

    const stripes = 6;
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      const sx = cx - w * 0.5 + i * sw;
      ctx.fillStyle = i % 2 === 0 ? c1 : c2;
      ctx.beginPath();
      ctx.moveTo(sx + 1.5 * s, cy - h);
      ctx.lineTo(sx + sw + 1.5 * s, cy - h);
      ctx.lineTo(sx + sw, cy - 18 * s);
      ctx.lineTo(sx, cy - 18 * s);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx + sw * 0.5, cy - 18 * s + (i % 2 === 0 ? flutter * 0.5 : -flutter * 0.35), sw * 0.5, 0, Math.PI);
      ctx.fill();
    }
    ctx.strokeStyle = '#181312';
    ctx.lineWidth = Math.max(1.2, 1.0 * s);
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.5, cy - 18 * s);
    ctx.lineTo(cx - w * 0.5 + 1.5 * s, cy - h);
    ctx.lineTo(cx + w * 0.5 + 1.5 * s, cy - h);
    ctx.lineTo(cx + w * 0.5, cy - 18 * s);
    ctx.stroke();
    ctx.restore();
  }

  private drawTavernSign(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number, tAnim: number): void {
    const px = wx * ppt + offX;
    const py = wy * ppt + offY;
    const swing = Math.sin(tAnim * 2.4) * 0.14;
    ctx.save();
    ctx.strokeStyle = '#201e24';
    ctx.lineWidth = Math.max(2, 2.2 * s);
    ctx.beginPath();
    ctx.moveTo(px - 10 * s, py - 10 * s);
    ctx.lineTo(px + 6 * s, py - 10 * s);
    ctx.stroke();

    ctx.translate(px + 1 * s, py - 10 * s);
    ctx.rotate(swing);
    ctx.fillStyle = '#3d281a';
    ctx.fillRect(-7.5 * s, 2 * s, 15 * s, 11 * s);
    ctx.strokeStyle = '#d4a259';
    ctx.lineWidth = Math.max(1, 0.9 * s);
    ctx.strokeRect(-7.5 * s, 2 * s, 15 * s, 11 * s);
    ctx.fillStyle = '#f5ca64';
    ctx.fillRect(-2.5 * s, 5 * s, 4.5 * s, 5.2 * s);
    ctx.fillStyle = '#fff5d6';
    ctx.fillRect(-2.8 * s, 4.2 * s, 5 * s, 1.8 * s);
    ctx.strokeStyle = '#f5ca64';
    ctx.strokeRect(2 * s, 6 * s, 2 * s, 3 * s);
    ctx.restore();
  }

  private drawMerchantWagon(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    const w = 52 * s;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 5 * s, w * 0.56, 8 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    for (const ox of [-16 * s, 16 * s]) {
      ctx.fillStyle = '#2d1c12';
      ctx.beginPath();
      ctx.arc(cx + ox, cy + 2 * s, 7 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6c4930';
      ctx.lineWidth = Math.max(1.4, 1.5 * s);
      ctx.stroke();
      ctx.fillStyle = '#b49266';
      ctx.beginPath();
      ctx.arc(cx + ox, cy + 2 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#5c3c24';
    ctx.fillRect(cx - w * 0.48, cy - 10 * s, w * 0.96, 11 * s);
    ctx.strokeStyle = '#24160e';
    ctx.lineWidth = Math.max(1.2, 1.0 * s);
    ctx.strokeRect(cx - w * 0.48, cy - 10 * s, w * 0.96, 11 * s);

    ctx.fillStyle = '#cfc1a4';
    ctx.beginPath();
    ctx.ellipse(cx - 2 * s, cy - 11 * s, w * 0.44, 15 * s, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4a3d2f';
    ctx.stroke();
    ctx.strokeStyle = 'rgba(92, 72, 54, 0.35)';
    for (const rx of [-12 * s, 0, 10 * s]) {
      ctx.beginPath();
      ctx.moveTo(cx + rx, cy - 10 * s);
      ctx.quadraticCurveTo(cx + rx, cy - 26 * s, cx + rx - 1 * s, cy - 25 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLaundryLine(ctx: CanvasRenderingContext2D, x1: number, x2: number, wy: number, offX: number, offY: number, ppt: number, s: number, tAnim: number): void {
    const px1 = x1 * ppt + offX;
    const px2 = x2 * ppt + offX;
    const py = wy * ppt + offY;
    ctx.save();
    ctx.fillStyle = '#3b281c';
    ctx.fillRect(px1 - 1.8 * s, py - 24 * s, 3.6 * s, 26 * s);
    ctx.fillRect(px2 - 1.8 * s, py - 24 * s, 3.6 * s, 26 * s);
    ctx.strokeStyle = '#c4b496';
    ctx.lineWidth = Math.max(1, 0.9 * s);
    ctx.beginPath();
    ctx.moveTo(px1, py - 21 * s);
    ctx.quadraticCurveTo((px1 + px2) * 0.5, py - 17 * s, px2, py - 21 * s);
    ctx.stroke();
    const linens = ['#d6ccb8', '#688296', '#9e544c'];
    for (let i = 0; i < 3; i++) {
      const lx = px1 + (px2 - px1) * (0.24 + i * 0.26);
      const sway = Math.sin(tAnim * 3.1 + i * 1.1) * 3.2 * s;
      ctx.fillStyle = linens[i]!;
      ctx.beginPath();
      ctx.moveTo(lx - 4.5 * s, py - 19 * s);
      ctx.lineTo(lx + 4.5 * s, py - 19 * s);
      ctx.lineTo(lx + 5.5 * s + sway, py - 6 * s);
      ctx.lineTo(lx - 3.5 * s + sway, py - 5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(22, 18, 18, 0.45)';
      ctx.lineWidth = Math.max(0.8, 0.7 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawWeaponRack(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3 * s, 12 * s, 3.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4c3220';
    ctx.fillRect(cx - 10 * s, cy - 16 * s, 2.6 * s, 19 * s);
    ctx.fillRect(cx + 7.4 * s, cy - 16 * s, 2.6 * s, 19 * s);
    ctx.fillRect(cx - 11 * s, cy - 13 * s, 22 * s, 2.5 * s);
    ctx.fillRect(cx - 11 * s, cy - 4 * s, 22 * s, 2.5 * s);
    ctx.strokeStyle = '#a8845c';
    ctx.lineWidth = Math.max(1.4, 1.5 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 4 * s, cy + 2 * s);
    ctx.lineTo(cx - 2 * s, cy - 22 * s);
    ctx.moveTo(cx + 3 * s, cy + 2 * s);
    ctx.lineTo(cx + 5 * s, cy - 19 * s);
    ctx.stroke();
    ctx.fillStyle = '#9aa4b0';
    ctx.fillRect(cx - 3.2 * s, cy - 24 * s, 2.4 * s, 4 * s);
    ctx.restore();
  }

  private drawBench(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3.5 * s, 13.5 * s, 3.8 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#241812';
    ctx.fillRect(cx - 12.6 * s, cy - 6.2 * s, 25.2 * s, 5.6 * s);
    ctx.fillStyle = '#3a2518';
    ctx.fillRect(cx - 9.5 * s, cy - 2 * s, 2.8 * s, 5 * s);
    ctx.fillRect(cx + 6.7 * s, cy - 2 * s, 2.8 * s, 5 * s);
    ctx.fillStyle = '#6c482e';
    ctx.fillRect(cx - 12 * s, cy - 5.5 * s, 24 * s, 4.2 * s);
    ctx.fillStyle = '#8b603e';
    ctx.fillRect(cx - 12 * s, cy - 5.5 * s, 24 * s, 1.5 * s);
    ctx.restore();
  }

  private drawCookingPot(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number, tAnim: number): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    ctx.save();
    ctx.strokeStyle = '#222028';
    ctx.lineWidth = Math.max(1.5, 1.6 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 9 * s, cy + 2 * s);
    ctx.lineTo(cx, cy - 22 * s);
    ctx.lineTo(cx + 9 * s, cy + 2 * s);
    ctx.moveTo(cx, cy - 22 * s);
    ctx.lineTo(cx, cy - 11 * s);
    ctx.stroke();
    ctx.fillStyle = '#1e1c24';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 8 * s, 5.5 * s, 4.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 2; i++) {
      const sp = (tAnim * 0.85 + i * 0.5) % 1;
      ctx.fillStyle = `rgba(232, 226, 218, ${((1 - sp) * 0.42).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx + Math.sin(tAnim * 2.5 + i * 2) * 2.5 * s, cy - 13 * s - sp * 11 * s, (2 + sp * 2.5) * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFirewood(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2 * s, 10 * s, 3.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    const logs = [[-5, -2], [0, -2], [5, -2], [-2.5, -5.8], [2.5, -5.8], [0, -9.2]];
    for (const [ox, oy] of logs) {
      ctx.fillStyle = '#4e321f';
      ctx.beginPath();
      ctx.arc(cx + ox! * s, cy + oy! * s, 2.7 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9c7148';
      ctx.beginPath();
      ctx.arc(cx + ox! * s, cy + oy! * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHayBale(ctx: CanvasRenderingContext2D, wx: number, wy: number, offX: number, offY: number, ppt: number, s: number): void {
    const cx = wx * ppt + offX;
    const cy = wy * ppt + offY;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3 * s, 11.2 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2d2210';
    ctx.fillRect(cx - 9.8 * s, cy - 8.8 * s, 19.6 * s, 11.6 * s);
    ctx.fillStyle = '#a88a42';
    ctx.fillRect(cx - 9 * s, cy - 8 * s, 18 * s, 10 * s);
    ctx.fillStyle = '#cbb05e';
    ctx.fillRect(cx - 9 * s, cy - 8 * s, 18 * s, 3.2 * s);
    ctx.strokeStyle = '#5e4920';
    ctx.lineWidth = Math.max(1, 0.9 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 4 * s, cy - 8 * s);
    ctx.lineTo(cx - 4 * s, cy + 2 * s);
    ctx.moveTo(cx + 4 * s, cy - 8 * s);
    ctx.lineTo(cx + 4 * s, cy + 2 * s);
    ctx.stroke();
    ctx.restore();
  }

  private drawCritter(ctx: CanvasRenderingContext2D, c: TownCritter, offX: number, offY: number, ppt: number, s: number, tAnim: number): void {
    const cx = c.x * ppt + offX;
    const cy = c.y * ppt + offY;
    const hopPx = c.hop * ppt;
    const peck = c.waitTimer > 0 && c.kind !== 'cat' && Math.sin(tAnim * 4.5 + c.phase) > 0.65 ? 1 : 0;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 9, 14, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1 * s, (c.kind === 'cat' ? 5.2 : 3.2) * s, 1.8 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(cx, cy - hopPx);
    ctx.scale(c.facing, 1);

    if (c.kind === 'cat') {
      const tailWag = Math.sin(tAnim * 2.8 + c.phase) * 2.5 * s;
      ctx.strokeStyle = c.color;
      ctx.lineWidth = Math.max(1.2, 1.5 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4 * s, -2 * s);
      ctx.quadraticCurveTo(-7.5 * s, -5 * s + tailWag * 0.4, -6 * s, -7.5 * s);
      ctx.stroke();
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.ellipse(0, -2.5 * s, 4.8 * s, 2.8 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(3.8 * s, -4.6 * s, 2.6 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.fillRect(2 * s, -1.5 * s, 3 * s, 1.5 * s);
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.moveTo(2.4 * s, -6.5 * s);
      ctx.lineTo(3.2 * s, -8.8 * s);
      ctx.lineTo(4.2 * s, -6.6 * s);
      ctx.fill();
    } else {
      const bodyR = c.kind === 'pigeon' ? 2.6 : 3.1;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.ellipse(0, -3.2 * s, bodyR * s, 2.5 * s, peck * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(2.5 * s, (-5.2 + peck * 2.5) * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();
      if (c.kind === 'chicken' || c.kind === 'rooster') {
        ctx.fillStyle = c.accent;
        ctx.fillRect(1.8 * s, (-7.8 + peck * 2.5) * s, 1.8 * s, 1.6 * s);
      }
      ctx.fillStyle = '#e5b84b';
      ctx.fillRect(4.0 * s, (-5.2 + peck * 2.5) * s, 1.6 * s, 1.0 * s);
    }
    ctx.restore();
  }

  private drawVillager(ctx: CanvasRenderingContext2D, v: AmbientVillager, offX: number, offY: number, ppt: number, s: number, tAnim: number): void {
    const cx = v.x * ppt + offX;
    const cy = v.y * ppt + offY;
    const isSitting = v.action === 'sit';
    const dw = Math.round(ppt * v.scale);
    const dh = Math.round(ppt * 1.5 * v.scale);
    const breathWave = Math.sin(tAnim * 2.3 + v.emotePhase);
    const scaleY = v.moving ? 1 : 1 + breathWave * 0.018;
    const bob = v.moving ? Math.abs(Math.sin(v.walkPhase * Math.PI * 2)) * 1.6 * s : breathWave * 0.4 * s;
    const hammerBeat = v.action === 'hammer' ? Math.sin(tAnim * Math.PI * 2 / 1.05) : 0;

    ctx.save();
    // Soft grounded contact shadow
    ctx.fillStyle = 'rgba(10, 9, 14, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2.0 * s, 10.2 * s * v.scale, 3.8 * s * v.scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // True pixel-art character sprite (reuses real 64x96 masked outfits + 4-frame stride walk!)
    ctx.translate(cx, cy - bob + (isSitting ? 4 * s : 0));
    ctx.scale(v.facing, scaleY);
    ctx.imageSmoothingEnabled = false;
    drawHeroMapSprite(ctx, v.appearance, -dw * 0.5, -dh, dw, dh, false, v.walkPhase, v.moving);

    // Compact atmospheric role props (spear, broom, blacksmith hammer, tavern mug)
    if (v.role === 'guard') {
      ctx.strokeStyle = '#6a4a30';
      ctx.lineWidth = Math.max(1.5, 1.6 * s);
      ctx.beginPath();
      ctx.moveTo(8.5 * s, -2 * s);
      ctx.lineTo(8.5 * s, -38 * s);
      ctx.stroke();
      ctx.fillStyle = '#c4ccd6';
      ctx.beginPath();
      ctx.moveTo(8.5 * s, -43 * s);
      ctx.lineTo(6.6 * s, -37 * s);
      ctx.lineTo(10.4 * s, -37 * s);
      ctx.closePath();
      ctx.fill();
    } else if (v.action === 'sweep') {
      const sw = Math.sin(tAnim * 4.5) * 3.8 * s;
      ctx.strokeStyle = '#785636';
      ctx.lineWidth = Math.max(1.3, 1.3 * s);
      ctx.beginPath();
      ctx.moveTo(5.5 * s, -17 * s);
      ctx.lineTo(9.5 * s + sw, -1 * s);
      ctx.stroke();
      ctx.fillStyle = '#c4a85c';
      ctx.fillRect(7.5 * s + sw, -2.5 * s, 4.5 * s, 3 * s);
    } else if (v.action === 'hammer') {
      ctx.save();
      ctx.translate(7 * s, -18 * s);
      ctx.rotate(-0.4 + Math.max(0, hammerBeat) * 1.15);
      ctx.strokeStyle = '#6c492e';
      ctx.lineWidth = Math.max(1.5, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(8.5 * s, -8.5 * s);
      ctx.stroke();
      ctx.fillStyle = '#646c78';
      ctx.fillRect(6 * s, -12 * s, 5.5 * s, 4.2 * s);
      ctx.restore();
    } else if (v.action === 'mug') {
      const lift = Math.max(0, Math.sin(tAnim * 1.8 + v.emotePhase)) * 2.5 * s;
      ctx.fillStyle = '#d4a259';
      ctx.fillRect(6.5 * s, -17 * s - lift, 3.8 * s, 4.4 * s);
      ctx.fillStyle = '#fff2d0';
      ctx.fillRect(6.5 * s, -17.8 * s - lift, 3.8 * s, 1.4 * s);
    }

    ctx.restore();

    // Subtle non-intrusive quiet chat bubble between talking townsfolk
    if (v.action === 'chat' && Math.sin(tAnim * 0.8 + v.emotePhase) > 0.48) {
      ctx.save();
      const bx = cx;
      const by = cy - dh - 5 * s;
      ctx.fillStyle = 'rgba(24, 20, 28, 0.78)';
      ctx.beginPath();
      ctx.ellipse(bx, by, 7.5 * s, 4.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8dcc0';
      for (const ox of [-3, 0, 3]) {
        ctx.beginPath();
        ctx.arc(bx + ox * s, by, 0.9 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
