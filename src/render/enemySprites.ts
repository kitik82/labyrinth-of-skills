import { assets } from './assets.ts';

export interface EnemyGlowAnchors {
  /** Native pixel coords inside the left-facing PNG. */
  eyes: Array<{ x: number; y: number }>;
  eyeColor: string;
  eyeGlow: string;
  snout: { x: number; y: number };
  spines?: Array<{ x: number; y: number }>;
  armorPlate?: { x: number; y: number; w: number; h: number };
  venomDrop?: { x: number; y: number };
  width: number;
  height: number;
}

const RAT_ANCHORS_BASE = {
  width: 64,
  height: 64,
  snout: { x: 8, y: 44 },
};

const ENEMY_ANCHORS: Record<string, EnemyGlowAnchors> = {
  big_rat: {
    ...RAT_ANCHORS_BASE,
    eyes: [{ x: 10, y: 36 }, { x: 15, y: 37 }],
    eyeColor: '#ff4852',
    eyeGlow: 'rgba(255, 72, 82, 0.55)',
  },
  mature_rat: {
    ...RAT_ANCHORS_BASE,
    eyes: [{ x: 9, y: 38 }, { x: 14, y: 38 }],
    eyeColor: '#ffb347',
    eyeGlow: 'rgba(255, 168, 54, 0.62)',
  },
  plague_rat: {
    ...RAT_ANCHORS_BASE,
    eyes: [{ x: 9, y: 38 }, { x: 14, y: 38 }],
    eyeColor: '#98ff56',
    eyeGlow: 'rgba(112, 240, 74, 0.68)',
    venomDrop: { x: 9, y: 46 },
    spines: [
      { x: 25, y: 31 },
      { x: 31, y: 27 },
      { x: 37, y: 30 },
      { x: 43, y: 34 },
    ],
  },
  armored_rat: {
    ...RAT_ANCHORS_BASE,
    eyes: [{ x: 9, y: 38 }, { x: 14, y: 38 }],
    eyeColor: '#9ceeff',
    eyeGlow: 'rgba(124, 232, 248, 0.68)',
    armorPlate: { x: 19, y: 19, w: 28, h: 18 },
  },
  alpha_rat: {
    ...RAT_ANCHORS_BASE,
    eyes: [{ x: 9, y: 38 }, { x: 15, y: 38 }],
    eyeColor: '#ff2e46',
    eyeGlow: 'rgba(255, 42, 68, 0.78)',
    spines: [
      { x: 19, y: 26 },
      { x: 24, y: 21 },
      { x: 30, y: 18 },
      { x: 36, y: 20 },
      { x: 41, y: 24 },
    ],
  },
  giant_rat_boss: {
    width: 128,
    height: 128,
    eyes: [{ x: 33, y: 27 }, { x: 42, y: 29 }],
    eyeColor: '#ff3444',
    eyeGlow: 'rgba(255, 52, 68, 0.85)',
    snout: { x: 21, y: 43 },
    spines: [
      { x: 56, y: 10 },
      { x: 66, y: 14 },
      { x: 75, y: 22 },
      { x: 82, y: 34 },
    ],
  },
};

export function getEnemyAnimAnchors(spriteKey: string): EnemyGlowAnchors | null {
  return ENEMY_ANCHORS[spriteKey] ?? null;
}

const FRAME_COUNT = 6;
const atlasCache = new Map<string, HTMLCanvasElement>();

function sampleFillColor(ctx: CanvasRenderingContext2D, x: number, y: number, fallback: string): string {
  try {
    const d = ctx.getImageData(x, y, 1, 1).data;
    if (d[3]! > 128) {
      return `rgb(${Math.round(d[0]! * 0.78)},${Math.round(d[1]! * 0.78)},${Math.round(d[2]! * 0.78)})`;
    }
  } catch {
    // ignore canvas taint/bounds issues
  }
  return fallback;
}

/**
 * Builds a crisp nearest-neighbor 6-frame animated atlas for native LEFT-facing rat sprites.
 * Frame 0: Idle A (neutral)
 * Frame 1: Idle B (breathing chest/head rise + subtle tail curl)
 * Frame 2: Scamper A (front paws reach, hind kick, head dips, tail whips UP)
 * Frame 3: Scamper Mid/Leap (body tucked 2px up, extended tail whip)
 * Frame 4: Scamper B (opposite stride, rump compresses, tail whips DOWN)
 * Frame 5: Attack Snarl/Lunge (head lunged forward, low crouch, tail bristled UP)
 */
function buildStandardRatAtlas(base: HTMLImageElement, flash: boolean): HTMLCanvasElement | null {
  const W = 64;
  const H = 64;
  const atlas = document.createElement('canvas');
  atlas.width = W * FRAME_COUNT;
  atlas.height = H;
  const g = atlas.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = false;

  // Sample seam color from base PNG for seamless neck/rump/paw joints
  const probe = document.createElement('canvas');
  probe.width = W;
  probe.height = H;
  const pg = probe.getContext('2d');
  let furSeam = '#2c292e';
  if (pg) {
    pg.imageSmoothingEnabled = false;
    pg.drawImage(base, 0, 0);
    furSeam = flash ? '#fff2b2' : sampleFillColor(pg, 32, 42, '#2c292e');
  }

  // Frame 0: Exact original idle pose
  g.drawImage(base, 0, 0);

  type RatPose = {
    frame: number;
    bodyDx: number;
    bodyDy: number;
    headDx: number;
    headDy: number;
    tailDx: number;
    tailDy: number;
    frontPawDx: number;
    frontPawDy: number;
    hindPawDx: number;
    hindPawDy: number;
  };

  const poses: RatPose[] = [
    // 1: Breathe inhale
    { frame: 1, bodyDx: 0, bodyDy: -1, headDx: 0, headDy: -1, tailDx: 0, tailDy: -1, frontPawDx: 0, frontPawDy: 0, hindPawDx: 0, hindPawDy: 0 },
    // 2: Scamper stride A (front forward/down, hind back/up, tail whipped UP)
    { frame: 2, bodyDx: -1, bodyDy: 0, headDx: -1, headDy: 1, tailDx: 1, tailDy: -3, frontPawDx: -3, frontPawDy: 0, hindPawDx: 3, hindPawDy: -2 },
    // 3: Scamper leap (whole body slightly lifted, outstretched tail)
    { frame: 3, bodyDx: -1, bodyDy: -2, headDx: -2, headDy: -2, tailDx: 2, tailDy: -1, frontPawDx: -2, frontPawDy: -2, hindPawDx: 2, hindPawDy: -3 },
    // 4: Scamper stride B (opposite gait, tail whipped DOWN)
    { frame: 4, bodyDx: 0, bodyDy: 1, headDx: 0, headDy: 1, tailDx: 1, tailDy: 1, frontPawDx: 2, frontPawDy: -2, hindPawDx: -2, hindPawDy: 0 },
    // 5: Attack snarl / lunge crouch
    { frame: 5, bodyDx: -1, bodyDy: 2, headDx: -3, headDy: 1, tailDx: 2, tailDy: -3, frontPawDx: -3, frontPawDy: 0, hindPawDx: 2, hindPawDy: 0 },
  ];

  // Clear regions per frame by drawing anatomical slices in back-to-front order
  for (const p of poses) {
    const ox = p.frame * W;

    // 1. Tail slice (x=46..64, y=42..64) behind rump
    g.drawImage(base, 46, 42, 18, 22, ox + 46 + p.tailDx, 42 + p.tailDy, 18, 22);

    // 2. Small rump joint overlap patch so tail whip never tears away
    if (p.tailDx !== 0 || p.tailDy !== 0) {
      g.fillStyle = furSeam;
      g.fillRect(ox + 44 + Math.min(0, p.bodyDx), 43 + p.bodyDy, 5, 8);
    }

    // 3. Hind paws (x=33..52, y=50..64)
    g.drawImage(base, 33, 50, 19, 14, ox + 33 + p.hindPawDx, 50 + p.hindPawDy, 19, 14);

    // 4. Front paws (x=4..30, y=50..64)
    g.drawImage(base, 4, 50, 26, 14, ox + 4 + p.frontPawDx, 50 + p.frontPawDy, 26, 14);

    // 5. Torso & dorsal armor/spines (x=18..48, y=14..52)
    g.drawImage(base, 18, 14, 30, 38, ox + 18 + p.bodyDx, 14 + p.bodyDy, 30, 38);

    // 6. Neck joint patch so head lunge stays solid
    g.fillStyle = furSeam;
    g.fillRect(ox + 17 + p.bodyDx, 30 + p.bodyDy, 4, 15);

    // 7. Head / snout / ears (x=0..22, y=20..51)
    g.drawImage(base, 0, 20, 22, 31, ox + p.headDx, 20 + p.headDy, 22, 31);
  }

  return atlas;
}

/**
 * Builds a crisp nearest-neighbor 6-frame animated atlas for `giant_rat_boss` (128x128, native LEFT-facing).
 */
function buildBossRatAtlas(base: HTMLImageElement, flash: boolean): HTMLCanvasElement | null {
  const W = 128;
  const H = 128;
  const atlas = document.createElement('canvas');
  atlas.width = W * FRAME_COUNT;
  atlas.height = H;
  const g = atlas.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = false;

  const probe = document.createElement('canvas');
  probe.width = W;
  probe.height = H;
  const pg = probe.getContext('2d');
  let furSeam = '#352624';
  if (pg) {
    pg.imageSmoothingEnabled = false;
    pg.drawImage(base, 0, 0);
    furSeam = flash ? '#fff2b2' : sampleFillColor(pg, 60, 62, '#352624');
  }

  // Frame 0: Neutral
  g.drawImage(base, 0, 0);

  type BossPose = {
    frame: number;
    bodyDy: number;
    headDx: number;
    headDy: number;
    tailDx: number;
    tailDy: number;
    leftLegDx: number;
    leftLegDy: number;
    rightLegDx: number;
    rightLegDy: number;
    clawDx: number;
    clawDy: number;
  };

  const poses: BossPose[] = [
    // 1: Heavy breath inhale (chest/head lift, arms sway subtly)
    { frame: 1, bodyDy: -2, headDx: 0, headDy: -3, tailDx: 1, tailDy: -2, leftLegDx: 0, leftLegDy: 0, rightLegDx: 0, rightLegDy: 0, clawDx: 0, clawDy: -2 },
    // 2: Heavy lumber stride A
    { frame: 2, bodyDy: 1, headDx: -2, headDy: 2, tailDx: 2, tailDy: -5, leftLegDx: -5, leftLegDy: 0, rightLegDx: 5, rightLegDy: -3, clawDx: -3, clawDy: 2 },
    // 3: Heavy lumber mid-bound
    { frame: 3, bodyDy: -3, headDx: -2, headDy: -3, tailDx: 3, tailDy: -2, leftLegDx: -2, leftLegDy: -3, rightLegDx: 2, rightLegDy: -3, clawDx: -2, clawDy: -4 },
    // 4: Heavy lumber stride B
    { frame: 4, bodyDy: 1, headDx: 1, headDy: 2, tailDx: 2, tailDy: 3, leftLegDx: 4, leftLegDy: -3, rightLegDx: -4, rightLegDy: 0, clawDx: 2, clawDy: 1 },
    // 5: Ferocious roar / lunge crouch
    { frame: 5, bodyDy: 3, headDx: -5, headDy: 2, tailDx: 4, tailDy: -6, leftLegDx: -5, leftLegDy: 0, rightLegDx: 4, rightLegDy: 0, clawDx: -6, clawDy: 3 },
  ];

  for (const p of poses) {
    const ox = p.frame * W;

    // 1. Whip tail (x=96..128, y=36..96)
    g.drawImage(base, 96, 36, 32, 60, ox + 96 + p.tailDx, 36 + p.tailDy, 32, 60);
    if (p.tailDx !== 0 || p.tailDy !== 0) {
      g.fillStyle = furSeam;
      g.fillRect(ox + 92, 82 + p.bodyDy, 8, 12);
    }

    // 2. Back leg (right side, x=68..112, y=94..128)
    g.drawImage(base, 68, 94, 44, 34, ox + 68 + p.rightLegDx, 94 + p.rightLegDy, 44, 34);

    // 3. Front leg (left side, x=18..62, y=94..128)
    g.drawImage(base, 18, 94, 44, 34, ox + 18 + p.leftLegDx, 94 + p.leftLegDy, 44, 34);

    // 4. Muscular torso & shoulders (x=30..98, y=44..98)
    g.drawImage(base, 30, 44, 68, 54, ox + 30, 44 + p.bodyDy, 68, 54);

    // 5. Forearm / claw swing (left outstretched arm x=0..38, y=54..102)
    g.drawImage(base, 0, 54, 38, 48, ox + p.clawDx, 54 + p.clawDy, 38, 48);

    // 6. Neck patch so head roar lunge has no gaps
    g.fillStyle = furSeam;
    g.fillRect(ox + 38, 38 + p.bodyDy, 28, 14);

    // 7. Giant snarling head & mane (x=8..92, y=0..48)
    g.drawImage(base, 8, 0, 84, 48, ox + 8 + p.headDx, Math.max(0, p.headDy), 84, 48);
  }

  return atlas;
}

function getOrBuildRatAtlas(spriteKey: string, flash: boolean): HTMLCanvasElement | null {
  const key = `${spriteKey}:${flash ? 'f' : 'b'}`;
  const cached = atlasCache.get(key);
  if (cached) return cached;

  const imgKey = flash ? `${spriteKey}_flash` : spriteKey;
  const img = assets.get(imgKey);
  if (!img) return null;

  const isBoss = spriteKey === 'giant_rat_boss';
  const atlas = isBoss ? buildBossRatAtlas(img, flash) : buildStandardRatAtlas(img, flash);
  if (atlas) {
    atlasCache.set(key, atlas);
  }
  return atlas;
}

/**
 * Draws an animated rat/boss sprite frame centered horizontally on x=0 and bottom-grounded at y=0
 * in the caller's current canvas transform (native LEFT-facing).
 * Returns true if an animated atlas frame was drawn, false if fallback static image should be used.
 */
export function drawEnemyAnimatedSprite(
  ctx: CanvasRenderingContext2D,
  spriteKey: string,
  frameIdx: number,
  dw: number,
  dh: number,
  flash: boolean
): boolean {
  const anchors = ENEMY_ANCHORS[spriteKey];
  if (!anchors) return false;

  const atlas = getOrBuildRatAtlas(spriteKey, flash);
  if (!atlas) return false;

  const f = ((frameIdx % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT;
  ctx.drawImage(
    atlas,
    f * anchors.width,
    0,
    anchors.width,
    anchors.height,
    -dw * 0.5,
    -dh,
    dw,
    dh
  );
  return true;
}
