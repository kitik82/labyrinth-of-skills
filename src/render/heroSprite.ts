import type { CharacterAppearance } from '../core/types/index.ts';
import { assets } from './assets.ts';

export const GENDERS: Array<{ id: CharacterAppearance['gender']; label: string }> = [
  { id: 'male', label: 'Мужской' },
  { id: 'female', label: 'Женский' },
];

export const HAIR_STYLES: Array<{ id: CharacterAppearance['hairStyle']; label: string }> = [
  { id: 'hood', label: 'Капюшон' },
  { id: 'short', label: 'Короткая' },
  { id: 'long', label: 'Длинная' },
  { id: 'scar', label: 'Шрам и повязка' },
];

// All colors strictly from the locked 52-color palette
export const HAIR_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#291c15', label: 'Тёмный' },
  { hex: '#78543a', label: 'Каштан' },
  { hex: '#94583c', label: 'Рыжий' },
  { hex: '#b89c74', label: 'Русый' },
  { hex: '#a8b0bd', label: 'Седой' },
];

export const CLOAK_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#373a42', label: 'Сланец' },
  { hex: '#2e4731', label: 'Мох' },
  { hex: '#731424', label: 'Багряный' },
  { hex: '#4a3222', label: 'Кожа' },
  { hex: '#2d234a', label: 'Индиго' },
];

export const SKIN_TONES: Array<{ hex: string; label: string }> = [
  { hex: '#e3bfa1', label: 'Светлая' },
  { hex: '#c99672', label: 'Обычная' },
  { hex: '#8a6f4e', label: 'Смуглая' },
];

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function shadeRgb([r, g, b]: RGB, factor: number): string {
  return `rgb(${clampByte(r * factor)},${clampByte(g * factor)},${clampByte(b * factor)})`;
}

function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Luminance-preserving tint: keeps shading depth, folds, highlights & crisp outlines.
 */
function tintPreserveLum(r: number, g: number, b: number, target: RGB, strength = 0.85, baseLum = 0.28): RGB {
  const lum = luminance(r, g, b);
  const tr = target[0] / 255;
  const tg = target[1] / 255;
  const tb = target[2] / 255;
  const targetLum = Math.max(0.08, 0.299 * tr + 0.587 * tg + 0.114 * tb);
  const scale = Math.min(2.2, Math.max(0.18, (lum / Math.max(0.12, baseLum)) * (0.45 + targetLum * 0.65)));
  const nr = Math.min(255, target[0] * scale);
  const ng = Math.min(255, target[1] * scale);
  const nb = Math.min(255, target[2] * scale);
  return [
    clampByte(r * (1 - strength) + nr * strength),
    clampByte(g * (1 - strength) + ng * strength),
    clampByte(b * (1 - strength) + nb * strength),
  ];
}

function shiftSkinRgb(r: number, g: number, b: number, target: RGB, ref: RGB = [201, 150, 114]): RGB {
  const rx = Math.max(0.55, Math.min(1.45, target[0] / ref[0]));
  const gx = Math.max(0.55, Math.min(1.45, target[1] / ref[1]));
  const bx = Math.max(0.55, Math.min(1.45, target[2] / ref[2]));
  return [clampByte(r * rx), clampByte(g * gx), clampByte(b * bx)];
}

const portraitCache = new Map<string, HTMLCanvasElement>();
const spriteCache = new Map<string, HTMLCanvasElement>();
const strideCache = new Map<string, HTMLCanvasElement>();

const SPRITE_W = 64;
const SPRITE_H = 96;
const LEG_SPLIT_Y = 68;
const LEG_MID_X = 34;
const CLOAK_TAIL_X = 16;
const STRIDE_FRAME_ORDER = [1, 2, 3, 2] as const;

function appearanceKey(a: CharacterAppearance, suffix = ''): string {
  return `${a.gender}|${a.hairStyle}|${a.hairColor}|${a.cloakColor}|${a.skinTone}${suffix}`;
}

function buildPortraitCanvas(a: CharacterAppearance): HTMLCanvasElement | null {
  const isHood = a.hairStyle === 'hood';
  const baseKey = isHood ? 'portrait_hero' : 'portrait_broken_man';
  const img = assets.get(baseKey);
  if (!img) return null;

  const key = appearanceKey(a);
  const cached = portraitCache.get(key);
  if (cached) return cached;

  const size = 128;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, size, size);

  const imgData = g.getImageData(0, 0, size, size);
  const d = imgData.data;

  const cloakRgb = hexToRgb(a.cloakColor);
  const hairRgb = hexToRgb(a.hairColor);
  const skinRgb = hexToRgb(a.skinTone);
  const isDefaultCloak = a.cloakColor.toLowerCase() === '#4a3222';
  const isDefaultSkin = a.skinTone.toLowerCase() === '#c99672';

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const r = d[idx]!;
      const gr = d[idx + 1]!;
      const b = d[idx + 2]!;
      const lum = luminance(r, gr, b);
      const sat = Math.max(r, gr, b) - Math.min(r, gr, b);

      // Protect silky dark portrait backdrop & crisp black outlines
      if (lum < 0.145 && sat < 24) continue;
      if (x < 14 || x > 112 || y < 6) {
        if (lum < 0.19 && sat < 26) continue;
      }

      // Central face/neck ellipse detection (2x scaled for 128x128)
      const fdx = (x - (isHood ? 56 : 54)) / 25.0;
      const fdy = (y - 56) / 27.0;
      const inFace = fdx * fdx + fdy * fdy < 1.0 && x >= 30 && x <= 88 && y >= 30 && y <= 92;
      const isWarmSkin = r > gr + 6 && gr > b - 4 && r - b > 20 && lum > 0.24 && lum < 0.9;

      if (inFace && isWarmSkin) {
        if (!isDefaultSkin) {
          const [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [201, 150, 114]);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
        // Subtle warm lip tint for female preset
        if (a.gender === 'female' && y >= 66 && y <= 70 && x >= 44 && x <= 62 && lum < 0.65 && r > b + 20) {
          d[idx] = clampByte(d[idx]! * 1.12 + 12);
          d[idx + 1] = clampByte(d[idx + 1]! * 0.88);
          d[idx + 2] = clampByte(d[idx + 2]! * 0.94);
        }
        continue;
      }

      if (isHood) {
        // Hair fringe peek just inside top of hood
        if (y >= 32 && y <= 46 && x >= 36 && x <= 68 && lum < 0.28) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.72, 0.22);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }
        // Hood & cloak shoulders (warm brown/slate fabric outside face)
        if (!inFace && !isDefaultCloak && (lum >= 0.145 || sat >= 18)) {
          // Keep distant pure background dark dots untouched
          const outDist = Math.hypot((x - 62) / 52, (y - 76) / 62);
          if (outDist > 1.05 && lum < 0.2) continue;
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.82, 0.27);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
      } else {
        // Unhooded portrait (broken_man base)
        // Lower garment / shoulders
        if (y >= 78 && (lum >= 0.145 || sat >= 14)) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.85, 0.26);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }
        // Upper head hair cluster around crown & sides
        const inHairZone = y >= 10 && y <= 76 && x >= 28 && x <= 96 && !inFace;
        if (inHairZone && lum >= 0.12 && lum < 0.36 && sat < 38) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.88, 0.19);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
      }
    }
  }

  g.putImageData(imgData, 0, 0);

  // Clean style & gender pixel refinements (2x scaled for 128x128)
  const hairDark = shadeRgb(hairRgb, 0.58);
  const hairHi = shadeRgb(hairRgb, 1.32);

  if (a.gender === 'female') {
    // Subtle dark eyelash accents + softened cheek jaw contour
    g.fillStyle = '#14121a';
    g.fillRect(42, 46, 8, 2);
    g.fillRect(58, 46, 8, 2);
    g.fillStyle = 'rgba(227, 191, 161, 0.22)';
    g.fillRect(44, 60, 6, 4);
    g.fillRect(62, 60, 6, 4);
  }

  if (a.hairStyle === 'long') {
    // Shaded long locks draping neatly along both sides down past the collar
    const drawLock = (lx: number, w: number, endY: number, lightLeft: boolean) => {
      g.fillStyle = '#14121a';
      g.fillRect(lx - 2, 40, w + 4, endY - 40);
      for (let py = 40; py < endY; py++) {
        const taper = py > endY - 12 ? Math.floor((py - (endY - 12)) / 2) : 0;
        const cw = Math.max(4, w - taper);
        const cx = lightLeft ? lx : lx + taper;
        g.fillStyle = a.hairColor;
        g.fillRect(cx, py, cw, 1);
        g.fillStyle = hairHi;
        g.fillRect(cx + (lightLeft ? 2 : 0), py, Math.max(2, Math.floor(cw / 3)), 1);
        g.fillStyle = hairDark;
        g.fillRect(cx + cw - 4, py, Math.min(4, cw), 1);
      }
    };
    drawLock(30, 10, 106, true);
    drawLock(78, 12, 108, false);
  } else if (a.hairStyle === 'scar') {
    // Slightly curved weathered leather headband across brow
    g.fillStyle = '#14121a';
    g.fillRect(34, 30, 44, 8);
    g.fillRect(32, 32, 48, 6);
    g.fillStyle = '#5c3c27';
    g.fillRect(36, 32, 40, 4);
    g.fillRect(34, 34, 44, 2);
    g.fillStyle = '#8f6543';
    g.fillRect(38, 32, 28, 2);
    // Crisp 2-tone diagonal scar over right cheek & eye
    const scarPts: Array<[number, number, string]> = [
      [31, 20, '#611320'],
      [32, 21, '#9e1c2e'],
      [32, 22, '#611320'],
      [33, 25, '#9e1c2e'],
      [33, 26, '#c94957'],
      [34, 27, '#9e1c2e'],
      [34, 28, '#611320'],
      [35, 29, '#611320'],
    ];
    for (const [sx, sy, col] of scarPts) {
      g.fillStyle = col;
      g.fillRect(sx * 2, sy * 2, 2, 2);
    }
  }

  portraitCache.set(key, off);
  return off;
}

function buildMapSpriteCanvas(a: CharacterAppearance, flash: boolean): HTMLCanvasElement | null {
  const img = assets.get('hero_body');
  if (!img) return null;

  const key = appearanceKey(a, flash ? ':f' : '');
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const W = 64;
  const H = 96;
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, W, H);

  const imgData = g.getImageData(0, 0, W, H);
  const d = imgData.data;

  const cloakRgb = hexToRgb(a.cloakColor);
  const hairRgb = hexToRgb(a.hairColor);
  const skinRgb = hexToRgb(a.skinTone);
  const isDefaultCloak = a.cloakColor.toLowerCase() === '#4a3222';
  const isDefaultSkin = a.skinTone.toLowerCase() === '#c99672';

  if (flash) {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! > 0) {
        d[i] = 255;
        d[i + 1] = 242;
        d[i + 2] = 178;
        d[i + 3] = 255;
      }
    }
    g.putImageData(imgData, 0, 0);
    spriteCache.set(key, off);
    return off;
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      if (d[idx + 3]! < 128) continue;
      const r = d[idx]!;
      const gr = d[idx + 1]!;
      const b = d[idx + 2]!;
      const lum = luminance(r, gr, b);

      // Keep crisp dark #14121a outline untouched
      if (lum < 0.13) continue;

      // Face & hands skin pixels (2x scaled for 64x96)
      const isFace = y >= 14 && y <= 28 && x >= 26 && x <= 44;
      const isHand = y >= 52 && y <= 66 && (x <= 24 || x >= 44);
      const isSkin = r > gr + 10 && gr > b + 6 && lum > 0.34;
      if ((isFace || isHand) && isSkin) {
        if (!isDefaultSkin) {
          const [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [201, 150, 114]);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
        continue;
      }

      // Boots remain weathered dark leather; recolor cloak/hood/tunic folds
      const isBoot = y >= 74;
      if (!isBoot && !isDefaultCloak) {
        const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.84, 0.27);
        d[idx] = nr;
        d[idx + 1] = ng;
        d[idx + 2] = nb;
      }
    }
  }

  g.putImageData(imgData, 0, 0);

  // Unhooded hairstyles replace the upper hood silhouette with crisp rounded pixel hair (2x scaled)
  if (a.hairStyle !== 'hood') {
    const hairDark = shadeRgb(hairRgb, 0.58);
    const hairHi = shadeRgb(hairRgb, 1.3);

    // Gently rounded crown silhouette (no boxy helmet corners!)
    g.fillStyle = '#14121a';
    g.fillRect(26, 6, 14, 2);
    g.fillRect(24, 8, 18, 10);
    g.fillRect(22, 10, 22, 8);
    g.fillStyle = a.hairColor;
    g.fillRect(26, 8, 14, 8);
    g.fillRect(24, 10, 18, 6);
    g.fillStyle = hairHi;
    g.fillRect(28, 8, 8, 2);
    g.fillRect(26, 10, 4, 2);
    g.fillStyle = hairDark;
    g.fillRect(36, 10, 6, 6);
    g.fillRect(24, 16, 4, 6);

    if (a.hairStyle === 'long') {
      g.fillStyle = '#14121a';
      g.fillRect(20, 16, 6, 18);
      g.fillRect(42, 18, 6, 16);
      g.fillStyle = a.hairColor;
      g.fillRect(22, 16, 4, 16);
      g.fillRect(42, 18, 4, 14);
      g.fillStyle = hairHi;
      g.fillRect(22, 16, 2, 8);
      g.fillStyle = hairDark;
      g.fillRect(44, 20, 2, 12);
    } else if (a.hairStyle === 'scar') {
      // Slim weathered leather headband + subtle scar
      g.fillStyle = '#4a301e';
      g.fillRect(24, 14, 18, 2);
      g.fillStyle = '#87603e';
      g.fillRect(26, 14, 10, 2);
      g.fillStyle = '#8c2a34';
      g.fillRect(38, 20, 2, 4);
    }
  }

  spriteCache.set(key, off);
  return off;
}

/**
 * Crisp 128x128 pixel-art character portrait built from real refined artwork with palette recoloring.
 */
export function drawHeroPortrait(ctx: CanvasRenderingContext2D, a: CharacterAppearance, size: number) {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, size, size);

  const canvas = buildPortraitCanvas(a);
  if (canvas) {
    ctx.drawImage(canvas, 0, 0, size, size);
    return;
  }

  // Subtle placeholder while PNGs finish initial load (assets.onReady triggers redraw)
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.4, 2, size * 0.5, size * 0.5, size * 0.7);
  grad.addColorStop(0, '#221e2b');
  grad.addColorStop(1, '#14121a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
}

function buildStrideAtlasCanvas(a: CharacterAppearance, flash: boolean): HTMLCanvasElement | null {
  const key = appearanceKey(a, flash ? ':f' : '');
  const cached = strideCache.get(key);
  if (cached) return cached;

  const base = buildMapSpriteCanvas(a, flash);
  if (!base) return null;

  const atlas = document.createElement('canvas');
  atlas.width = SPRITE_W * 4;
  atlas.height = SPRITE_H;
  const g = atlas.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = false;

  // Frame 0: idle (exact unmodified base sprite)
  g.drawImage(base, 0, 0);

  // Leg/body pose definitions for 4-frame stride cycle (strideA, pass, strideB)
  const poses: Array<{
    frame: number;
    bodyY: number;
    cloakDx: number;
    leftDx: number;
    leftDy: number;
    rightDx: number;
    rightDy: number;
    drawRightFirst: boolean;
  }> = [
    // Frame 1: strideA — near/left leg forward & up, far/right leg pushed back, body dropped +1, cloak sway back
    { frame: 1, bodyY: 1, cloakDx: -1, leftDx: 4, leftDy: -3, rightDx: -4, rightDy: -1, drawRightFirst: true },
    // Frame 2: pass — legs closer together near center, upper body lifted -2
    { frame: 2, bodyY: -2, cloakDx: 0, leftDx: 2, leftDy: -1, rightDx: -2, rightDy: -1, drawRightFirst: true },
    // Frame 3: strideB — far/right leg lifted forward, near/left leg planted back, body dropped +1, cloak sway forward
    { frame: 3, bodyY: 1, cloakDx: 1, leftDx: -2, leftDy: 0, rightDx: 2, rightDy: -4, drawRightFirst: false },
  ];

  const drawLeg = (ox: number, sx: number, sw: number, dx: number, dy: number) => {
    g.drawImage(
      base,
      sx,
      LEG_SPLIT_Y,
      sw,
      SPRITE_H - LEG_SPLIT_Y,
      ox + sx + dx,
      LEG_SPLIT_Y + dy,
      sw,
      SPRITE_H - LEG_SPLIT_Y
    );
  };

  for (const p of poses) {
    const ox = p.frame * SPRITE_W;
    // Draw cloak tail behind legs with subtle sway (overlap into torso edge so no gap shows)
    g.drawImage(
      base,
      0,
      LEG_SPLIT_Y - 2,
      20,
      12,
      ox + p.cloakDx,
      LEG_SPLIT_Y - 2 + p.bodyY,
      20,
      12
    );
    // Subtle hip/inner-trouser shadow behind thighs so shifting legs never reveal a transparent seam
    g.fillStyle = flash ? '#fff2b2' : '#231812';
    g.fillRect(ox + 21, LEG_SPLIT_Y + p.bodyY - 1, 24, 5);
    // Draw back leg first, then stepping leg so passing limbs overlap cleanly
    if (p.drawRightFirst) {
      drawLeg(ox, LEG_MID_X, SPRITE_W - LEG_MID_X, p.rightDx, p.rightDy);
      drawLeg(ox, CLOAK_TAIL_X, LEG_MID_X - CLOAK_TAIL_X, p.leftDx, p.leftDy);
    } else {
      drawLeg(ox, CLOAK_TAIL_X, LEG_MID_X - CLOAK_TAIL_X, p.leftDx, p.leftDy);
      drawLeg(ox, LEG_MID_X, SPRITE_W - LEG_MID_X, p.rightDx, p.rightDy);
    }
    // Upper body (y=0..LEG_SPLIT_Y + 1) drawn cleanly over top leg seam
    g.drawImage(base, 0, 0, SPRITE_W, LEG_SPLIT_Y + 1, ox, p.bodyY, SPRITE_W, LEG_SPLIT_Y + 1);
    // Re-stamp outer cloak tail edge (x=0..14) so it sways continuously down from the shoulders
    g.drawImage(base, 0, LEG_SPLIT_Y, 14, 10, ox + p.cloakDx, LEG_SPLIT_Y + p.bodyY, 14, 10);
  }

  strideCache.set(key, atlas);
  return atlas;
}

/**
 * Crisp 64x96 in-world hero sprite built from real refined hero_body.png with palette recoloring
 * and cached 4-frame leg-striding walk atlas.
 */
export function drawHeroMapSprite(
  ctx: CanvasRenderingContext2D,
  a: CharacterAppearance,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  flash = false,
  walkPhase = 0,
  walking = false
) {
  ctx.imageSmoothingEnabled = false;
  const atlas = buildStrideAtlasCanvas(a, flash);
  if (atlas) {
    const normPhase = ((walkPhase % 1) + 1) % 1;
    const frameIdx = walking ? STRIDE_FRAME_ORDER[Math.floor(normPhase * 4) % 4]! : 0;
    ctx.drawImage(atlas, frameIdx * SPRITE_W, 0, SPRITE_W, SPRITE_H, dx, dy, dw, dh);
    return;
  }
  const fallback = assets.get(flash ? 'hero_body_flash' : 'hero_body');
  if (fallback) {
    ctx.drawImage(fallback, dx, dy, dw, dh);
  }
}
