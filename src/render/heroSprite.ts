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

export const HAIR_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#291c15', label: 'Тёмный' },
  { hex: '#78543a', label: 'Каштан' },
  { hex: '#94583c', label: 'Рыжий' },
  { hex: '#b89c74', label: 'Русый' },
  { hex: '#a8b0bd', label: 'Седой' },
];

export const CLOAK_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#1a2338', label: 'Бездна' },
  { hex: '#181822', label: 'Обсидиан' },
  { hex: '#8c1634', label: 'Багрянец' },
  { hex: '#1a3b3b', label: 'Тень' },
  { hex: '#2d235c', label: 'Индиго' },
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

function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Luminance-preserving tint: keeps cel-shading depth, specular highlights & crisp ink lineart.
 */
function tintPreserveLum(r: number, g: number, b: number, target: RGB, strength = 0.78, baseLum = 0.24): RGB {
  const lum = luminance(r, g, b);
  const tr = target[0] / 255;
  const tg = target[1] / 255;
  const tb = target[2] / 255;
  const targetLum = Math.max(0.08, 0.299 * tr + 0.587 * tg + 0.114 * tb);
  const scale = Math.min(2.15, Math.max(0.22, (lum / Math.max(0.12, baseLum)) * (0.48 + targetLum * 0.62)));
  const nr = Math.min(255, target[0] * scale);
  const ng = Math.min(255, target[1] * scale);
  const nb = Math.min(255, target[2] * scale);
  return [
    clampByte(r * (1 - strength) + nr * strength),
    clampByte(g * (1 - strength) + ng * strength),
    clampByte(b * (1 - strength) + nb * strength),
  ];
}

function shiftSkinRgb(r: number, g: number, b: number, target: RGB, ref: RGB = [235, 200, 168]): RGB {
  const rx = Math.max(0.55, Math.min(1.22, target[0] / ref[0]));
  const gx = Math.max(0.52, Math.min(1.22, target[1] / ref[1]));
  const bx = Math.max(0.48, Math.min(1.22, target[2] / ref[2]));
  return [clampByte(r * rx), clampByte(g * gx), clampByte(b * bx)];
}

const portraitCache = new Map<string, HTMLCanvasElement>();
const spriteCache = new Map<string, HTMLCanvasElement>();
const strideCache = new Map<string, HTMLCanvasElement>();

const SPRITE_W = 128;
const SPRITE_H = 192;
const PORTRAIT_SIZE = 256;
// Hip/coat-hem split tuned for HD 128x192 hero_body.png (legs cleanly divide below coat belt)
const LEG_SPLIT_Y = 140;
const LEG_MID_X = 64;
const CLOAK_TAIL_X = 28;
const STRIDE_FRAME_ORDER = [1, 2, 3, 2] as const;

function appearanceKey(a: CharacterAppearance, suffix = ''): string {
  return `${a.gender}|${a.hairStyle}|${a.hairColor}|${a.cloakColor}|${a.skinTone}${suffix}`;
}

function isDefaultCloakHex(hex: string): boolean {
  const lower = hex.toLowerCase();
  return lower === '#1a2338' || lower === '#4a3222';
}

function isDefaultHairHex(hex: string): boolean {
  return hex.toLowerCase() === '#291c15';
}

function isDefaultSkinHex(hex: string): boolean {
  const lower = hex.toLowerCase();
  return lower === '#c99672' || lower === '#e3bfa1';
}

function buildPortraitCanvas(a: CharacterAppearance): HTMLCanvasElement | null {
  const img = assets.get('portrait_hero');
  if (!img) return null;

  const key = appearanceKey(a);
  const cached = portraitCache.get(key);
  if (cached) return cached;

  const size = PORTRAIT_SIZE;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, size, size);

  const cloakRgb = hexToRgb(a.cloakColor);
  const hairRgb = hexToRgb(a.hairColor);
  const skinRgb = hexToRgb(a.skinTone);
  const defaultCloak = isDefaultCloakHex(a.cloakColor);
  const defaultHair = isDefaultHairHex(a.hairColor);
  const defaultSkin = isDefaultSkinHex(a.skinTone);

  if (!defaultCloak || !defaultHair || !defaultSkin || a.gender === 'female') {
    const imgData = g.getImageData(0, 0, size, size);
    const d = imgData.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const r = d[idx]!;
        const gr = d[idx + 1]!;
        const b = d[idx + 2]!;
        const lum = luminance(r, gr, b);
        const sat = Math.max(r, gr, b) - Math.min(r, gr, b);

        // Preserve deep midnight-navy background & crisp dark ink lineart
        if (lum < 0.08 && sat < 22) continue;

        // Skin tone region (center bust face + neck in portrait_hero.png)
        const fdx = (x - 134) / 56;
        const fdy = (y - 108) / 58;
        const inFace = fdx * fdx + fdy * fdy < 1.0 && x >= 78 && x <= 188 && y >= 54 && y <= 172;
        const isWarmSkin = r > gr + 10 && gr > b + 4 && r - b > 26 && lum > 0.3 && lum < 0.96;

        if (inFace && isWarmSkin) {
          if (!defaultSkin) {
            const [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [238, 204, 172]);
            d[idx] = nr;
            d[idx + 1] = ng;
            d[idx + 2] = nb;
          }
          continue;
        }

        // Coat/collar region (lower portion of bust, avoiding outer dark background corners)
        if (!defaultCloak && y >= 134) {
          const isBackdrop = (x < 34 || x > 224) && lum < 0.16 && b >= r;
          if (!isBackdrop && lum >= 0.09) {
            // Keep silver/bright metal buckles clean
            const isBuckle = lum > 0.62 && sat < 28;
            if (!isBuckle) {
              const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.72, 0.22);
              d[idx] = nr;
              d[idx + 1] = ng;
              d[idx + 2] = nb;
            }
          }
          continue;
        }

        // Hair tinting (dark neutral strands inside head crown silhouette, preserving cyan rim background)
        if (!defaultHair && y >= 16 && y <= 148 && x >= 56 && x <= 206 && !inFace) {
          const isCyanBackdrop = b > r + 18 && gr > r + 8 && lum < 0.45;
          const isHairTone = lum >= 0.08 && lum <= 0.34 && sat < 34 && !isCyanBackdrop;
          if (isHairTone) {
            const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.76, 0.16);
            d[idx] = nr;
            d[idx + 1] = ng;
            d[idx + 2] = nb;
          }
        }
      }
    }
    g.putImageData(imgData, 0, 0);
  }

  // Subtle anti-aliased scar overlay only (never overwrite crisp manhwa hair/face with rectangles!)
  if (a.hairStyle === 'scar') {
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(130, 24, 42, 0.85)';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(116, 78);
    g.quadraticCurveTo(123, 98, 129, 122);
    g.stroke();
    g.strokeStyle = 'rgba(232, 145, 142, 0.55)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(115, 79);
    g.quadraticCurveTo(122, 98, 128, 121);
    g.stroke();
    g.restore();
  }

  portraitCache.set(key, off);
  return off;
}

function buildMapSpriteCanvas(a: CharacterAppearance, flash: boolean): HTMLCanvasElement | null {
  const img = assets.get(flash ? 'hero_body_flash' : 'hero_body');
  if (!img) return null;

  const key = appearanceKey(a, flash ? ':f' : '');
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const W = SPRITE_W;
  const H = SPRITE_H;
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, W, H);

  if (flash) {
    spriteCache.set(key, off);
    return off;
  }

  const defaultCloak = isDefaultCloakHex(a.cloakColor);
  const defaultHair = isDefaultHairHex(a.hairColor);
  const defaultSkin = isDefaultSkinHex(a.skinTone);

  if (!defaultCloak || !defaultHair || !defaultSkin) {
    const imgData = g.getImageData(0, 0, W, H);
    const d = imgData.data;
    const cloakRgb = hexToRgb(a.cloakColor);
    const hairRgb = hexToRgb(a.hairColor);
    const skinRgb = hexToRgb(a.skinTone);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (d[idx + 3]! < 120) continue;
        const r = d[idx]!;
        const gr = d[idx + 1]!;
        const b = d[idx + 2]!;
        const lum = luminance(r, gr, b);
        const sat = Math.max(r, gr, b) - Math.min(r, gr, b);

        // Preserve dark ink lineart
        if (lum < 0.08) continue;

        // Face & hands skin pixels in HD 128x192 hero_body.png
        const isFace = y >= 18 && y <= 40 && x >= 62 && x <= 86;
        const isHand = y >= 88 && y <= 112 && (x <= 60 || x >= 88);
        const isWarmSkin = r > gr + 12 && gr > b + 6 && r - b > 26 && lum > 0.32;
        if ((isFace || isHand) && isWarmSkin) {
          if (!defaultSkin) {
            const [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [238, 204, 172]);
            d[idx] = nr;
            d[idx + 1] = ng;
            d[idx + 2] = nb;
          }
          continue;
        }

        // Hair strands (crown above face)
        if (!defaultHair && y <= 32 && lum >= 0.08 && lum <= 0.34 && sat < 36) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.78, 0.16);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }

        // Coat/tunic (preserve boots at bottom)
        const isBoot = y >= 156;
        if (!isBoot && !defaultCloak && y >= 34 && lum >= 0.09) {
          const isMetal = lum > 0.6 && sat < 26;
          if (!isMetal) {
            const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.74, 0.22);
            d[idx] = nr;
            d[idx + 1] = ng;
            d[idx + 2] = nb;
          }
        }
      }
    }
    g.putImageData(imgData, 0, 0);
  }

  spriteCache.set(key, off);
  return off;
}

/**
 * Smooth 256x256 Korean Manhwa character portrait built from HD artwork.
 */
export function drawHeroPortrait(ctx: CanvasRenderingContext2D, a: CharacterAppearance, size: number) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, size, size);

  const canvas = buildPortraitCanvas(a);
  if (canvas) {
    ctx.drawImage(canvas, 0, 0, size, size);
    return;
  }

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.4, 2, size * 0.5, size * 0.5, size * 0.7);
  grad.addColorStop(0, '#131c33');
  grad.addColorStop(1, '#070a14');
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
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';

  // Frame 0: idle (exact unmodified HD base sprite)
  g.drawImage(base, 0, 0);

  // Subtle smooth leg-stride poses scaled cleanly for HD 128x192 hero_body.png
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
    { frame: 1, bodyY: 2, cloakDx: -3, leftDx: 6, leftDy: -5, rightDx: -6, rightDy: -2, drawRightFirst: true },
    { frame: 2, bodyY: -3, cloakDx: 0, leftDx: 3, leftDy: -2, rightDx: -3, rightDy: -2, drawRightFirst: true },
    { frame: 3, bodyY: 2, cloakDx: 3, leftDx: -5, leftDy: 0, rightDx: 5, rightDy: -6, drawRightFirst: false },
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
    // Swaying back coat tail slice
    g.drawImage(
      base,
      0,
      LEG_SPLIT_Y - 6,
      44,
      36,
      ox + p.cloakDx,
      LEG_SPLIT_Y - 6 + p.bodyY,
      44,
      36
    );
    // Back/front legs with subtle overlap shift
    if (p.drawRightFirst) {
      drawLeg(ox, LEG_MID_X, SPRITE_W - LEG_MID_X, p.rightDx, p.rightDy);
      drawLeg(ox, CLOAK_TAIL_X, LEG_MID_X - CLOAK_TAIL_X, p.leftDx, p.leftDy);
    } else {
      drawLeg(ox, CLOAK_TAIL_X, LEG_MID_X - CLOAK_TAIL_X, p.leftDx, p.leftDy);
      drawLeg(ox, LEG_MID_X, SPRITE_W - LEG_MID_X, p.rightDx, p.rightDy);
    }
    // Upper body seamlessly covering hip seam
    g.drawImage(base, 0, 0, SPRITE_W, LEG_SPLIT_Y + 4, ox, p.bodyY, SPRITE_W, LEG_SPLIT_Y + 4);
    // Re-stamp swaying outer cloak tail
    g.drawImage(base, 0, LEG_SPLIT_Y - 2, 30, 26, ox + p.cloakDx, LEG_SPLIT_Y - 2 + p.bodyY, 30, 26);
  }

  strideCache.set(key, atlas);
  return atlas;
}

/**
 * Smooth HD 128x192 Korean Manhwa hero sprite with cached 4-frame stride atlas.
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
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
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
