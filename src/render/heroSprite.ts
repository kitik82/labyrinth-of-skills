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

export function clearHeroCaches(): void {
  portraitCache.clear();
  spriteCache.clear();
  strideCache.clear();
}

const STRIDE_FRAME_ORDER = [1, 2, 3, 2] as const;

function getThemeMetrics() {
  const isPixel = assets.theme === 'pixel';
  return isPixel
    ? {
        isPixel: true,
        spriteW: 64,
        spriteH: 96,
        portraitSize: 128,
        legSplitY: 68,
        legMidX: 34,
        cloakTailX: 16,
        cloakSliceW: 22,
        cloakSliceH: 18,
        cloakTailReW: 15,
        cloakTailReH: 13,
        hipOverlap: 2,
        cloakOffsetY: 3,
        cloakTailOffsetY: 1,
        poses: [
          { frame: 1, bodyY: 1, cloakDx: -2, leftDx: 3, leftDy: -3, rightDx: -3, rightDy: -1, drawRightFirst: true },
          { frame: 2, bodyY: -2, cloakDx: 0, leftDx: 2, leftDy: -1, rightDx: -2, rightDy: -1, drawRightFirst: true },
          { frame: 3, bodyY: 1, cloakDx: 2, leftDx: -3, leftDy: 0, rightDx: 3, rightDy: -3, drawRightFirst: false },
        ],
      }
    : {
        isPixel: false,
        spriteW: 128,
        spriteH: 192,
        portraitSize: 256,
        legSplitY: 140,
        legMidX: 64,
        cloakTailX: 28,
        cloakSliceW: 44,
        cloakSliceH: 36,
        cloakTailReW: 30,
        cloakTailReH: 26,
        hipOverlap: 4,
        cloakOffsetY: 6,
        cloakTailOffsetY: 2,
        poses: [
          { frame: 1, bodyY: 2, cloakDx: -3, leftDx: 6, leftDy: -5, rightDx: -6, rightDy: -2, drawRightFirst: true },
          { frame: 2, bodyY: -3, cloakDx: 0, leftDx: 3, leftDy: -2, rightDx: -3, rightDy: -2, drawRightFirst: true },
          { frame: 3, bodyY: 2, cloakDx: 3, leftDx: -5, leftDy: 0, rightDx: 5, rightDy: -6, drawRightFirst: false },
        ],
      };
}

function appearanceKey(a: CharacterAppearance, suffix = ''): string {
  return `${assets.theme}|${a.gender}|${a.hairStyle}|${a.hairColor}|${a.cloakColor}|${a.skinTone}${suffix}`;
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

  const m = getThemeMetrics();
  const size = m.portraitSize;
  const k = size / 256;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = !m.isPixel;
  if (!m.isPixel) g.imageSmoothingQuality = 'high';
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
        const fdx = (x - 134 * k) / (56 * k);
        const fdy = (y - 108 * k) / (58 * k);
        const inFace = fdx * fdx + fdy * fdy < 1.0 && x >= 78 * k && x <= 188 * k && y >= 54 * k && y <= 172 * k;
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
        if (!defaultCloak && y >= 134 * k) {
          const isBackdrop = (x < 34 * k || x > 224 * k) && lum < 0.16 && b >= r;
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
        if (!defaultHair && y >= 16 * k && y <= 148 * k && x >= 56 * k && x <= 206 * k && !inFace) {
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

  // Subtle scar overlay only (never overwrite portrait hair/face with rectangles!)
  if (a.hairStyle === 'scar') {
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(130, 24, 42, 0.85)';
    g.lineWidth = Math.max(1.5, 3.5 * k);
    g.beginPath();
    g.moveTo(116 * k, 78 * k);
    g.quadraticCurveTo(123 * k, 98 * k, 129 * k, 122 * k);
    g.stroke();
    g.strokeStyle = 'rgba(232, 145, 142, 0.55)';
    g.lineWidth = Math.max(0.8, 1.4 * k);
    g.beginPath();
    g.moveTo(115 * k, 79 * k);
    g.quadraticCurveTo(122 * k, 98 * k, 128 * k, 121 * k);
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

  const m = getThemeMetrics();
  const W = m.spriteW;
  const H = m.spriteH;
  const k = W / 128;
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = !m.isPixel;
  if (!m.isPixel) g.imageSmoothingQuality = 'high';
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

        // Face & hands skin pixels scaled cleanly for pixel (64x96) and HD (128x192)
        const isFace = y >= 18 * k && y <= 40 * k && x >= 62 * k && x <= 86 * k;
        const isHand = y >= 88 * k && y <= 112 * k && (x <= 60 * k || x >= 88 * k);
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
        if (!defaultHair && y <= 32 * k && lum >= 0.08 && lum <= 0.34 && sat < 36) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.78, 0.16);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }

        // Coat/tunic (preserve boots at bottom)
        const isBoot = y >= 156 * k;
        if (!isBoot && !defaultCloak && y >= 34 * k && lum >= 0.09) {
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
 * Character portrait adapted to the active theme (128x128 crisp pixel or 256x256 HD).
 */
export function drawHeroPortrait(ctx: CanvasRenderingContext2D, a: CharacterAppearance, size: number) {
  const isPixel = assets.theme === 'pixel';
  ctx.imageSmoothingEnabled = !isPixel;
  if (!isPixel) ctx.imageSmoothingQuality = 'high';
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

  const m = getThemeMetrics();
  const atlas = document.createElement('canvas');
  atlas.width = m.spriteW * 4;
  atlas.height = m.spriteH;
  const g = atlas.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = !m.isPixel;
  if (!m.isPixel) g.imageSmoothingQuality = 'high';

  // Frame 0: idle (exact unmodified base sprite)
  g.drawImage(base, 0, 0);

  const drawLeg = (ox: number, sx: number, sw: number, dx: number, dy: number) => {
    g.drawImage(
      base,
      sx,
      m.legSplitY,
      sw,
      m.spriteH - m.legSplitY,
      ox + sx + dx,
      m.legSplitY + dy,
      sw,
      m.spriteH - m.legSplitY
    );
  };

  for (const p of m.poses) {
    const ox = p.frame * m.spriteW;
    // Swaying back coat tail slice
    g.drawImage(
      base,
      0,
      m.legSplitY - m.cloakOffsetY,
      m.cloakSliceW,
      m.cloakSliceH,
      ox + p.cloakDx,
      m.legSplitY - m.cloakOffsetY + p.bodyY,
      m.cloakSliceW,
      m.cloakSliceH
    );
    // Crisp dark hip shadow seam in pixel mode so stride never shows transparent gaps
    if (m.isPixel) {
      g.fillStyle = '#14121a';
      g.fillRect(ox + m.cloakTailX, m.legSplitY - 2, 28, 8);
    }
    // Back/front legs with subtle overlap shift
    if (p.drawRightFirst) {
      drawLeg(ox, m.legMidX, m.spriteW - m.legMidX, p.rightDx, p.rightDy);
      drawLeg(ox, m.cloakTailX, m.legMidX - m.cloakTailX, p.leftDx, p.leftDy);
    } else {
      drawLeg(ox, m.cloakTailX, m.legMidX - m.cloakTailX, p.leftDx, p.leftDy);
      drawLeg(ox, m.legMidX, m.spriteW - m.legMidX, p.rightDx, p.rightDy);
    }
    // Upper body seamlessly covering hip seam
    g.drawImage(base, 0, 0, m.spriteW, m.legSplitY + m.hipOverlap, ox, p.bodyY, m.spriteW, m.legSplitY + m.hipOverlap);
    // Re-stamp swaying outer cloak tail
    g.drawImage(
      base,
      0,
      m.legSplitY - m.cloakTailOffsetY,
      m.cloakTailReW,
      m.cloakTailReH,
      ox + p.cloakDx,
      m.legSplitY - m.cloakTailOffsetY + p.bodyY,
      m.cloakTailReW,
      m.cloakTailReH
    );
  }

  strideCache.set(key, atlas);
  return atlas;
}

/**
 * Hero map sprite with cached 4-frame stride atlas adapted to the active theme.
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
  const m = getThemeMetrics();
  ctx.imageSmoothingEnabled = !m.isPixel;
  if (!m.isPixel) ctx.imageSmoothingQuality = 'high';
  const atlas = buildStrideAtlasCanvas(a, flash);
  if (atlas) {
    const normPhase = ((walkPhase % 1) + 1) % 1;
    const frameIdx = walking ? STRIDE_FRAME_ORDER[Math.floor(normPhase * 4) % 4]! : 0;
    ctx.drawImage(atlas, frameIdx * m.spriteW, 0, m.spriteW, m.spriteH, dx, dy, dw, dh);
    return;
  }
  const fallback = assets.get(flash ? 'hero_body_flash' : 'hero_body');
  if (fallback) {
    ctx.drawImage(fallback, dx, dy, dw, dh);
  }
}
