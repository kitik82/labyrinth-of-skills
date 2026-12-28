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

  const size = 64;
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
      if (x < 7 || x > 56 || y < 3) {
        if (lum < 0.19 && sat < 26) continue;
      }

      // Central face/neck ellipse detection
      const fdx = (x - (isHood ? 28 : 27)) / 12.5;
      const fdy = (y - (isHood ? 28 : 28)) / 13.5;
      const inFace = fdx * fdx + fdy * fdy < 1.0 && x >= 15 && x <= 44 && y >= 15 && y <= 46;
      const isWarmSkin = r > gr + 6 && gr > b - 4 && r - b > 20 && lum > 0.24 && lum < 0.9;

      if (inFace && isWarmSkin) {
        if (!isDefaultSkin) {
          const [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [201, 150, 114]);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
        // Subtle warm lip tint for female preset
        if (a.gender === 'female' && y >= 33 && y <= 35 && x >= 22 && x <= 31 && lum < 0.65 && r > b + 20) {
          d[idx] = clampByte(d[idx]! * 1.12 + 12);
          d[idx + 1] = clampByte(d[idx + 1]! * 0.88);
          d[idx + 2] = clampByte(d[idx + 2]! * 0.94);
        }
        continue;
      }

      if (isHood) {
        // Hair fringe peek just inside top of hood
        if (y >= 16 && y <= 23 && x >= 18 && x <= 34 && lum < 0.28) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.72, 0.22);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }
        // Hood & cloak shoulders (warm brown/slate fabric outside face)
        if (!inFace && !isDefaultCloak && (lum >= 0.145 || sat >= 18)) {
          // Keep distant pure background dark dots untouched
          const outDist = Math.hypot((x - 31) / 26, (y - 38) / 31);
          if (outDist > 1.05 && lum < 0.2) continue;
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.82, 0.27);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
      } else {
        // Unhooded portrait (broken_man base)
        // Lower garment / shoulders
        if (y >= 39 && (lum >= 0.145 || sat >= 14)) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.85, 0.26);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }
        // Upper head hair cluster around crown & sides
        const inHairZone = y >= 5 && y <= 38 && x >= 14 && x <= 48 && !inFace;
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

  // Clean style & gender pixel refinements (subtle, matching painterly pixel depth)
  const hairDark = shadeRgb(hairRgb, 0.58);
  const hairHi = shadeRgb(hairRgb, 1.32);

  if (a.gender === 'female') {
    // Subtle dark eyelash accents + softened cheek jaw contour
    g.fillStyle = '#14121a';
    g.fillRect(21, 23, 4, 1);
    g.fillRect(29, 23, 4, 1);
    g.fillStyle = 'rgba(227, 191, 161, 0.22)';
    g.fillRect(22, 30, 3, 2);
    g.fillRect(31, 30, 3, 2);
  }

  if (a.hairStyle === 'long') {
    // Shaded long locks draping neatly along both sides down past the collar
    const drawLock = (lx: number, w: number, endY: number, lightLeft: boolean) => {
      g.fillStyle = '#14121a';
      g.fillRect(lx - 1, 20, w + 2, endY - 20);
      for (let py = 20; py < endY; py++) {
        const taper = py > endY - 6 ? Math.floor((py - (endY - 6)) / 2) : 0;
        const cw = Math.max(2, w - taper);
        const cx = lightLeft ? lx : lx + taper;
        g.fillStyle = a.hairColor;
        g.fillRect(cx, py, cw, 1);
        g.fillStyle = hairHi;
        g.fillRect(cx + (lightLeft ? 1 : 0), py, Math.max(1, Math.floor(cw / 3)), 1);
        g.fillStyle = hairDark;
        g.fillRect(cx + cw - 2, py, Math.min(2, cw), 1);
      }
    };
    drawLock(15, 5, 53, true);
    drawLock(39, 6, 54, false);
  } else if (a.hairStyle === 'scar') {
    // Slightly curved weathered leather headband across brow
    g.fillStyle = '#14121a';
    g.fillRect(17, 15, 22, 4);
    g.fillRect(16, 16, 24, 3);
    g.fillStyle = '#5c3c27';
    g.fillRect(18, 16, 20, 2);
    g.fillRect(17, 17, 22, 1);
    g.fillStyle = '#8f6543';
    g.fillRect(19, 16, 14, 1);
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
      g.fillRect(sx, sy, 1, 1);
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

  const W = 32;
  const H = 48;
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

      // Face & hands skin pixels
      const isFace = y >= 7 && y <= 14 && x >= 13 && x <= 22;
      const isHand = y >= 26 && y <= 33 && (x <= 12 || x >= 22);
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
      const isBoot = y >= 37;
      if (!isBoot && !isDefaultCloak) {
        const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.84, 0.27);
        d[idx] = nr;
        d[idx + 1] = ng;
        d[idx + 2] = nb;
      }
    }
  }

  g.putImageData(imgData, 0, 0);

  // Unhooded hairstyles replace the upper hood silhouette with crisp rounded pixel hair
  if (a.hairStyle !== 'hood') {
    const hairDark = shadeRgb(hairRgb, 0.58);
    const hairHi = shadeRgb(hairRgb, 1.3);

    // Gently rounded crown silhouette (no boxy helmet corners!)
    g.fillStyle = '#14121a';
    g.fillRect(13, 3, 7, 1);
    g.fillRect(12, 4, 9, 5);
    g.fillRect(11, 5, 11, 4);
    g.fillStyle = a.hairColor;
    g.fillRect(13, 4, 7, 4);
    g.fillRect(12, 5, 9, 3);
    g.fillStyle = hairHi;
    g.fillRect(14, 4, 4, 1);
    g.fillRect(13, 5, 2, 1);
    g.fillStyle = hairDark;
    g.fillRect(18, 5, 3, 3);
    g.fillRect(12, 8, 2, 3);

    if (a.hairStyle === 'long') {
      g.fillStyle = '#14121a';
      g.fillRect(10, 8, 3, 9);
      g.fillRect(21, 9, 3, 8);
      g.fillStyle = a.hairColor;
      g.fillRect(11, 8, 2, 8);
      g.fillRect(21, 9, 2, 7);
      g.fillStyle = hairHi;
      g.fillRect(11, 8, 1, 4);
      g.fillStyle = hairDark;
      g.fillRect(22, 10, 1, 6);
    } else if (a.hairStyle === 'scar') {
      // Slim weathered leather headband + subtle scar
      g.fillStyle = '#4a301e';
      g.fillRect(12, 7, 9, 1);
      g.fillStyle = '#87603e';
      g.fillRect(13, 7, 5, 1);
      g.fillStyle = '#8c2a34';
      g.fillRect(19, 10, 1, 2);
    }
  }

  spriteCache.set(key, off);
  return off;
}

/**
 * Crisp 64x64 pixel-art character portrait built from real refined artwork with palette recoloring.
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

/**
 * Crisp 32x48 in-world hero sprite built from real refined hero_body.png with palette recoloring.
 */
export function drawHeroMapSprite(
  ctx: CanvasRenderingContext2D,
  a: CharacterAppearance,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  flash = false
) {
  ctx.imageSmoothingEnabled = false;
  const canvas = buildMapSpriteCanvas(a, flash);
  if (canvas) {
    ctx.drawImage(canvas, dx, dy, dw, dh);
    return;
  }
  const fallback = assets.get(flash ? 'hero_body_flash' : 'hero_body');
  if (fallback) {
    ctx.drawImage(fallback, dx, dy, dw, dh);
  }
}
