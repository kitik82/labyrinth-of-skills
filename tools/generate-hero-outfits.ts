import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { PALETTE_RGB } from '../src/content/palette.ts';

const RAW_DIR = path.resolve('raw-assets');
const OUT_SPRITES = path.resolve('public/assets/sprites');
const OUT_PORTRAITS = path.resolve('public/assets/portraits');
const QA_OUT = 'C:\\Users\\PRAGMA-PC-16\\.gemini\\antigravity\\brain\\e5939da1-9b35-4bdd-868d-e9d07e4fa417\\scratch\\_qa_hero_outfits.png';

fs.mkdirSync(OUT_SPRITES, { recursive: true });
fs.mkdirSync(OUT_PORTRAITS, { recursive: true });
fs.mkdirSync(path.dirname(QA_OUT), { recursive: true });

export const OUTFIT_IDS = ['wanderer', 'mercenary', 'ranger', 'acolyte'] as const;
export const GENDER_IDS = ['male', 'female'] as const;
type OutfitId = (typeof OUTFIT_IDS)[number];
type GenderId = (typeof GENDER_IDS)[number];

// Mask channel IDs: 0=protected, 1=outfit(R), 2=hair(G), 3=skin(B)
const MASK_PROTECTED = 0;
const MASK_OUTFIT = 1;
const MASK_HAIR = 2;
const MASK_SKIN = 3;

const BAYER_2X2 = [
  [0, 2],
  [3, 1],
];

// ---------- Color & OKLab helpers (matching tools/pixel-refinery.ts) ----------
function clamp(v: number, lo = 0, hi = 255): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const PALETTE_LAB = PALETTE_RGB.map(([r, g, b]) => rgbToOklab(r, g, b));

function nearestPaletteColor(r: number, g: number, b: number): [number, number, number] {
  const [L, a, bb] = rgbToOklab(r, g, b);
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < PALETTE_LAB.length; i++) {
    const p = PALETTE_LAB[i]!;
    const dL = L - p[0];
    const da = a - p[1];
    const db = bb - p[2];
    const d = dL * dL * 1.15 + da * da + db * db;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  const c = PALETTE_RGB[best]!;
  return [c[0], c[1], c[2]];
}

function lum(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function hexRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function hash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 > edge1) {
    const t = Math.max(0, Math.min(1, (x - edge1) / Math.max(1e-6, edge0 - edge1)));
    return 1 - t * t * (3 - 2 * t);
  }
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sharpenBuffer(buf: Float32Array, w: number, h: number, skipMask?: Uint8Array, amount = 0.78, maxDelta = 28): Float32Array {
  const out = new Float32Array(buf.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const id = y * w + x;
      const idx = id * 4;
      const a = buf[idx + 3]!;
      out[idx + 3] = a;
      if (a <= 0) continue;
      const r = buf[idx]!;
      const g = buf[idx + 1]!;
      const b = buf[idx + 2]!;
      if (skipMask && skipMask[id]) {
        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
        continue;
      }
      let sumLum = 0;
      let sumW = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const ny = y + ky;
        if (ny < 0 || ny >= h) continue;
        const wy = ky === 0 ? 2 : 1;
        for (let kx = -1; kx <= 1; kx++) {
          const nx = x + kx;
          if (nx < 0 || nx >= w) continue;
          const nid = ny * w + nx;
          if (skipMask && skipMask[nid]) continue;
          const nIdx = nid * 4;
          if (buf[nIdx + 3]! <= 0) continue;
          const kw = wy * (kx === 0 ? 2 : 1);
          sumLum += (0.299 * buf[nIdx]! + 0.587 * buf[nIdx + 1]! + 0.114 * buf[nIdx + 2]!) * kw;
          sumW += kw;
        }
      }
      if (sumW > 0) {
        const curLum = 0.299 * r + 0.587 * g + 0.114 * b;
        const rawDiff = curLum - sumLum / sumW;
        let delta = Math.abs(rawDiff) < 1.4 ? 0 : rawDiff * amount;
        delta = Math.max(-maxDelta, Math.min(maxDelta, delta));
        out[idx] = clamp(r + delta);
        out[idx + 1] = clamp(g + delta);
        out[idx + 2] = clamp(b + delta);
      } else {
        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
      }
    }
  }
  return out;
}

function sampleBilinear(src: Float32Array, w: number, h: number, fx: number, fy: number): [number, number, number] {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const a = src[(y0 * w + x0) * 4 + c]!;
    const b = src[(y0 * w + x1) * 4 + c]!;
    const d = src[(y1 * w + x0) * 4 + c]!;
    const e = src[(y1 * w + x1) * 4 + c]!;
    out[c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
  }
  return out;
}

function portraitBg(x: number, y: number, size: number): [number, number, number] {
  const dx = (x - size / 2) / (size * 0.65);
  const dy = (y - size * 0.42) / (size * 0.65);
  const dist = Math.min(1, Math.hypot(dx, dy));
  return [
    Math.round(30 - dist * 15),
    Math.round(27 - dist * 14),
    Math.round(39 - dist * 17),
  ];
}

function writeMaskColor(png: PNG, x: number, y: number, maskId: number) {
  const idx = (y * png.width + x) * 4;
  png.data[idx] = maskId === MASK_OUTFIT ? 255 : 0;
  png.data[idx + 1] = maskId === MASK_HAIR ? 255 : 0;
  png.data[idx + 2] = maskId === MASK_SKIN ? 255 : 0;
  png.data[idx + 3] = 255;
}

// =========================================================================
// PART 1: HIGH-RES 128×128 PORTRAITS (4× supersampled from raw portrait_hero)
// =========================================================================

function buildPortraits(): { portraits: Record<string, PNG>; maskAtlas: PNG } {
  const rawHero = PNG.sync.read(fs.readFileSync(path.join(RAW_DIR, 'portrait_hero.png')));
  const rawBM = PNG.sync.read(fs.readFileSync(path.join(RAW_DIR, 'portrait_broken_man.png')));
  const S = 256; // 2x supersample working buffer -> crisp area downscale to 128x128
  const OUT = 128;

  const downSampleRaw = (src: PNG): Float32Array => {
    const buf = new Float32Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        const sy0 = Math.floor((y / S) * src.height);
        const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) / S) * src.height));
        const sx0 = Math.floor((x / S) * src.width);
        const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) / S) * src.width));
        for (let sy = sy0; sy < sy1; sy++) {
          for (let sx = sx0; sx < sx1; sx++) {
            const idx = (sy * src.width + sx) * 4;
            sr += src.data[idx]!;
            sg += src.data[idx + 1]!;
            sb += src.data[idx + 2]!;
            cnt++;
          }
        }
        const oIdx = (y * S + x) * 4;
        buf[oIdx] = sr / cnt;
        buf[oIdx + 1] = sg / cnt;
        buf[oIdx + 2] = sb / cnt;
        buf[oIdx + 3] = 255;
      }
    }
    return buf;
  };

  const baseMale = downSampleRaw(rawHero);
  const bmHairBase = downSampleRaw(rawBM);

  // Sculpt genuinely feminine base face at 256x256 (tapered jaw, lifted brow/eyes, smooth stubble-free skin, soft rose lips, subtle lashes)
  const baseFemale = new Float32Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Smooth local radial jaw taper + mild eye lift (face center at 112, 118 in 256x256)
      const jawW = smoothstep(116, 152, y) * (1 - smoothstep(166, 198, y));
      const dxC = x - 110;
      const faceProximity = Math.exp(-(dxC * dxC) / (2 * 44 * 44));
      const srcX = x + dxC * 0.13 * jawW * faceProximity;
      const eyeLift = Math.exp(-((y - 102) * (y - 102)) / (2 * 18 * 18)) * faceProximity;
      const srcY = y + 1.8 * eyeLift;
      const [r, g, b] = sampleBilinear(baseMale, S, S, srcX, srcY);
      const oIdx = (y * S + x) * 4;
      baseFemale[oIdx] = r;
      baseFemale[oIdx + 1] = g;
      baseFemale[oIdx + 2] = b;
      baseFemale[oIdx + 3] = 255;
    }
  }

  // Edge-preserving bilateral smoothing inside jaw/cheek/forehead zone to erase masculine stubble while keeping warm torchlight shading
  const smoothedFemale = new Float32Array(baseFemale);
  for (let y = 76; y < 176; y++) {
    for (let x = 76; x < 152; x++) {
      const fdx = (x - 112) / 38;
      const fdy = (y - 122) / 50;
      const dist = Math.hypot(fdx, fdy);
      if (dist > 1.0) continue;
      const cIdx = (y * S + x) * 4;
      const cr = baseFemale[cIdx]!;
      const cg = baseFemale[cIdx + 1]!;
      const cb = baseFemale[cIdx + 2]!;
      const cl = lum(cr, cg, cb);
      // Only smooth skin (protect dark eyes, brows, deep crease lines)
      if (cl < 0.2 || cr < cg + 8) continue;
      const inJaw = smoothstep(126, 146, y) * (1 - smoothstep(166, 178, y));
      const sigmaCol = 18 + inJaw * 28;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;
      for (let ky = -3; ky <= 3; ky++) {
        for (let kx = -3; kx <= 3; kx++) {
          const nIdx = ((y + ky) * S + (x + kx)) * 4;
          const nr = baseFemale[nIdx]!;
          const ng = baseFemale[nIdx + 1]!;
          const nb = baseFemale[nIdx + 2]!;
          const dCol = Math.abs(nr - cr) + Math.abs(ng - cg) + Math.abs(nb - cb);
          const w = Math.exp(-(kx * kx + ky * ky) / 10) * Math.exp(-(dCol * dCol) / (2 * sigmaCol * sigmaCol));
          sr += nr * w;
          sg += ng * w;
          sb += nb * w;
          sw += w;
        }
      }
      if (sw > 0) {
        const blend = 0.62 + inJaw * 0.26;
        let rr = cr * (1 - blend) + (sr / sw) * blend;
        let gg = cg * (1 - blend) + (sg / sw) * blend;
        let bb = cb * (1 - blend) + (sb / sw) * blend;
        // Gently brighten recessed stubble shadow on lower cheeks/chin
        if (inJaw > 0.2 && cl < 0.56) {
          const lift = inJaw * 18;
          rr += lift * 1.15;
          gg += lift * 0.85;
          bb += lift * 0.72;
        }
        // Soft natural rose lip tint on mouth curve (around x=94..118, y=139..149)
        const lipMask =
          Math.exp(-((x - 104) * (x - 104)) / (2 * 11 * 11)) *
          Math.exp(-((y - 144) * (y - 144)) / (2 * 3.4 * 3.4));
        if (lipMask > 0.15) {
          rr = rr * (1 - lipMask * 0.25) + 188 * (lipMask * 0.25);
          gg = gg * (1 - lipMask * 0.35) + 92 * (lipMask * 0.35);
          bb = bb * (1 - lipMask * 0.25) + 96 * (lipMask * 0.25);
        }
        // Subtle warm cheek blush
        const blushL = Math.exp(-((x - 94) * (x - 94) + (y - 126) * (y - 126)) / (2 * 11 * 11));
        const blushR = Math.exp(-((x - 128) * (x - 128) + (y - 126) * (y - 126)) / (2 * 11 * 11));
        const blush = Math.max(blushL, blushR) * 0.16;
        if (blush > 0.02) {
          rr += blush * 36;
          gg -= blush * 6;
          bb += blush * 4;
        }
        smoothedFemale[cIdx] = clamp(rr);
        smoothedFemale[cIdx + 1] = clamp(gg);
        smoothedFemale[cIdx + 2] = clamp(bb);
      }
    }
  }
  // Delicate arched upper eyelash curves (antialiased 256x256 -> silky 128x128)
  const paintStroke256 = (buf: Float32Array, pts: Array<[number, number]>, r: number, g: number, b: number, radius: number, alpha: number) => {
    for (const [px, py] of pts) {
      for (let dy = -Math.ceil(radius); dy <= Math.ceil(radius); dy++) {
        for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
          const d = Math.hypot(dx, dy);
          if (d > radius) continue;
          const ix = Math.round(px + dx);
          const iy = Math.round(py + dy);
          if (ix < 0 || iy < 0 || ix >= S || iy >= S) continue;
          const w = alpha * (1 - d / (radius + 0.5));
          const idx = (iy * S + ix) * 4;
          buf[idx] = buf[idx]! * (1 - w) + r * w;
          buf[idx + 1] = buf[idx + 1]! * (1 - w) + g * w;
          buf[idx + 2] = buf[idx + 2]! * (1 - w) + b * w;
        }
      }
    }
  };
  const leftLash: Array<[number, number]> = [];
  const rightLash: Array<[number, number]> = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    leftLash.push([84 + t * 18, 100 - Math.sin(t * Math.PI) * 3.5]);
    rightLash.push([116 + t * 18, 99 - Math.sin(t * Math.PI) * 3.5]);
  }
  paintStroke256(smoothedFemale, leftLash, 24, 16, 20, 1.8, 0.72);
  paintStroke256(smoothedFemale, rightLash, 24, 16, 20, 1.8, 0.72);

  // Clean painting helpers for 256x256 portrait layers (writes both RGB and semantic mask!)
  const makeLayer = () => ({
    rgb: new Float32Array(S * S * 4),
    mask: new Uint8Array(S * S),
  });

  const paintPx = (
    buf: Float32Array,
    mask: Uint8Array,
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    maskId: number,
    alpha = 1
  ) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= S || iy >= S) return;
    const idx = (iy * S + ix) * 4;
    const a = alpha;
    buf[idx] = buf[idx]! * (1 - a) + r * a;
    buf[idx + 1] = buf[idx + 1]! * (1 - a) + g * a;
    buf[idx + 2] = buf[idx + 2]! * (1 - a) + b * a;
    buf[idx + 3] = 255;
    if (a >= 0.45) mask[iy * S + ix] = maskId;
  };

  // Directional shaded fabric/hair/metal evaluator (warm torch light from top-left!)
  const shadeTone = (base: [number, number, number], light: number, grain = 0): [number, number, number] => {
    const m = Math.max(0.24, Math.min(1.65, 0.56 + light * 0.68 + grain));
    // Warm tint in highlights, cool slate shift in deep shadows
    const warm = Math.max(0, light - 0.5) * 18;
    const cool = Math.max(0, 0.45 - light) * 14;
    return [
      clamp(base[0] * m + warm - cool * 0.3),
      clamp(base[1] * m + warm * 0.55 - cool * 0.15),
      clamp(base[2] * m - warm * 0.25 + cool * 0.6),
    ];
  };

  const paintHairVolume = (
    buf: Float32Array,
    mask: Uint8Array,
    x: number,
    y: number,
    density: number,
    strandAngle: number,
    hairBase: [number, number, number]
  ) => {
    if (density <= 0.05) return;
    const ca = Math.cos(strandAngle);
    const sa = Math.sin(strandAngle);
    const u = x * ca + y * sa;
    const v = -x * sa + y * ca;
    const strand = Math.sin(u * 0.72 + Math.sin(v * 0.14) * 1.9) * 0.18 + (hash2(Math.floor(u), Math.floor(v * 0.35)) - 0.5) * 0.12;
    const crownLit = smoothstep(145, 36, y) * 0.55 + smoothstep(180, 62, x) * 0.35;
    const edgeAO = smoothstep(0, 0.55, density);
    const [r, g, b] = shadeTone(hairBase, crownLit * edgeAO + strand, 0);
    // Dark feathered hairline rim
    const outlineBlend = smoothstep(0.05, 0.24, density);
    const fr = r * outlineBlend + 18 * (1 - outlineBlend);
    const fg = g * outlineBlend + 14 * (1 - outlineBlend);
    const fb = b * outlineBlend + 20 * (1 - outlineBlend);
    paintPx(buf, mask, x, y, fr, fg, fb, MASK_HAIR, Math.min(1, density * 1.4));
  };

  const drawUnhoodedPortrait = (
    faceSrc: Float32Array,
    outfit: OutfitId,
    gender: GenderId
  ): { rgb: Float32Array; mask: Uint8Array } => {
    const out = makeLayer();
    // 1. Paint clean silky dark slate vignette backdrop
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const [br, bg, bb] = portraitBg(x, y, S);
        const idx = (y * S + x) * 4;
        out.rgb[idx] = br;
        out.rgb[idx + 1] = bg;
        out.rgb[idx + 2] = bb;
        out.rgb[idx + 3] = 255;
        out.mask[y * S + x] = MASK_PROTECTED;
      }
    }

    const hairBase: [number, number, number] = [62, 48, 38];
    const clothBase: [number, number, number] =
      outfit === 'mercenary'
        ? [82, 58, 42]
        : outfit === 'ranger'
          ? [52, 74, 54]
          : [52, 44, 78];

    // 2. Back hair volume behind neck/shoulders ONLY BELOW earline (y >= 92, zero cat ears!)
    if (gender === 'female') {
      const lenY = outfit === 'acolyte' ? 240 : 206;
      for (let y = 92; y < lenY; y++) {
        for (let x = 52; x < 176; x++) {
          const spread = smoothstep(92, 168, y) * (outfit === 'acolyte' ? 16 : 8);
          const halfW = 42 + spread;
          const dx = (x - 116) / halfW;
          const inY = (y - 92) / (lenY - 92);
          const wave = Math.sin(y * 0.08 + x * 0.05) * 0.06;
          const d = 1 - Math.abs(dx) + wave;
          const botFade = smoothstep(1, 0.72, inY);
          const topFade = smoothstep(92, 110, y);
          const density = smoothstep(0.0, 0.28, d) * botFade * topFade;
          if (density > 0.05) {
            paintHairVolume(out.rgb, out.mask, x, y, Math.min(1, density) * 0.88, 0.14, hairBase);
          }
        }
      }
    }

    // 3. Transplant REAL painterly unhooded hair & shoulders base from raw portrait_broken_man
    // (we'll replace the inner face with OUR hero's own sculpted face right after!)
    for (let y = 18; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const sIdx = (y * S + x) * 4;
        const r = bmHairBase[sIdx]!;
        const g = bmHairBase[sIdx + 1]!;
        const b = bmHairBase[sIdx + 2]!;
        const l = lum(r, g, b);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (l < 0.085 && sat < 18) continue; // keep silky backdrop

        if (y < 168) {
          // Real unhooded hair crown & messy strands!
          const isWarmSkin = r > g + 8 && g > b - 2 && r - b > 18 && l > 0.24;
          if (isWarmSkin) continue;
          // Brighten pure-black hair slightly so runtime hairColor tinting shows lush depth!
          const hr = clamp(r * 1.65 + 22);
          const hg = clamp(g * 1.52 + 16);
          const hb = clamp(b * 1.44 + 12);
          paintPx(out.rgb, out.mask, x, y, hr, hg, hb, MASK_HAIR, smoothstep(0.08, 0.16, l));
        } else {
          // Painterly shoulder/torso silhouette from raw portrait_broken_man, recolored per outfit!
          const [tr, tg, tb] = shadeTone(clothBase, l * 1.45 - 0.05, 0);
          const isGor = y >= 170 && y <= 214 && x >= 76 && x <= 178 && l > 0.2 && sat < 26;
          if (outfit === 'mercenary') {
            if (isGor) {
              // Keep steel gorget sheen on mercenary!
              paintPx(out.rgb, out.mask, x, y, r * 1.05, g * 1.08, b * 1.15, MASK_PROTECTED, 1);
            } else {
              paintPx(out.rgb, out.mask, x, y, tr, tg, tb, MASK_OUTFIT, 1);
            }
          } else if (outfit === 'ranger') {
            const scarfZone = y >= 168 && y <= 206 && x >= 72 && x <= 182;
            if (scarfZone) {
              const weave = Math.sin(x * 0.25 + y * 0.35) * 0.08;
              const [sr, sg, sb] = shadeTone([76, 64, 48], l * 1.38 + weave, 0);
              paintPx(out.rgb, out.mask, x, y, sr, sg, sb, MASK_PROTECTED, 1);
            } else {
              paintPx(out.rgb, out.mask, x, y, tr, tg, tb, MASK_OUTFIT, 1);
            }
          } else {
            // Acolyte deep indigo scholar robe with subtle parchment trim!
            const [ar, ag, ab] = shadeTone([58, 48, 86], l * 1.5, 0);
            paintPx(out.rgb, out.mask, x, y, ar, ag, ab, MASK_OUTFIT, 1);
          }
        }
      }
    }

    // 4. Transplant OUR hero's own sculpted face & neck cleanly inside the hair opening!
    for (let y = 62; y < 186; y++) {
      for (let x = 68; x < 156; x++) {
        const neck = y >= 150 ? Math.abs(x - 116) < 26 + (y - 150) * 0.22 : false;
        const headX = (x - 111) / 36;
        const headY = (y - 112) / 46;
        const headDist = Math.hypot(headX, headY);
        const inside = neck || headDist <= 1.0;
        if (!inside) continue;
        const idx = (y * S + x) * 4;
        const r = faceSrc[idx]!;
        const g = faceSrc[idx + 1]!;
        const b = faceSrc[idx + 2]!;
        const l = lum(r, g, b);
        const isWarmSkin = r > g + 6 && g > b - 2 && r - b > 14 && l > 0.18;
        const inCoreFace = headDist < 0.8 && y >= 84 && y <= 160;
        if (!inCoreFace && !isWarmSkin && !neck) continue;
        const edgeAlpha = neck ? smoothstep(186, 166, y) : smoothstep(1.0, 0.84, headDist);
        paintPx(out.rgb, out.mask, x, y, r, g, b, isWarmSkin ? MASK_SKIN : MASK_PROTECTED, edgeAlpha);
      }
    }

    // 5. Subtle feathered hair-to-brow shadow only (real bangs come from raw portrait_broken_man!)
    for (let y = 72; y <= 82; y++) {
      for (let x = 78; x <= 140; x++) {
        const w = smoothstep(82, 72, y) * 0.25;
        const idx = (y * S + x) * 4;
        if (out.mask[y * S + x] === MASK_SKIN) {
          out.rgb[idx] = out.rgb[idx]! * (1 - w) + 28 * w;
          out.rgb[idx + 1] = out.rgb[idx + 1]! * (1 - w) + 22 * w;
          out.rgb[idx + 2] = out.rgb[idx + 2]! * (1 - w) + 24 * w;
        }
      }
    }

    // 6. Subtle ornate outfit signature accents (kept restrained so brushwork shines!)
    if (outfit === 'acolyte') {
      // Small gleaming bronze & teal-gem throat clasp
      for (let dy = -9; dy <= 9; dy++) {
        for (let dx = -9; dx <= 9; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > 8.5) continue;
          const [cr, cg, cb] = d < 4.2 ? [124, 224, 214] : d > 7 ? [42, 28, 16] : [206, 156, 68];
          paintPx(out.rgb, out.mask, 118 + dx, 198 + dy, cr, cg, cb, MASK_PROTECTED, smoothstep(8.5, 7.2, d));
        }
      }
    } else if (outfit === 'ranger') {
      // Subtle diagonal leather strap & small brass buckle over scarf/mantle
      for (let y = 192; y < S; y++) {
        for (let x = 40; x < 180; x++) {
          const distStrap = Math.abs((x - 68) * 0.85 - (y - 196));
          if (distStrap < 7) {
            const leftLit = smoothstep(200, 50, x) * 0.45;
            const [sr, sg, sb] = shadeTone([70, 42, 26], leftLit + 0.1);
            paintPx(out.rgb, out.mask, x, y, sr, sg, sb, MASK_PROTECTED, 0.9);
          }
        }
      }
    }

    return out;
  };

  const buildWandererPortrait = (faceSrc: Float32Array, gender: GenderId): { rgb: Float32Array; mask: Uint8Array } => {
    const out = makeLayer();
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const idx = (y * S + x) * 4;
        const r = faceSrc[idx]!;
        const g = faceSrc[idx + 1]!;
        const b = faceSrc[idx + 2]!;
        out.rgb[idx] = r;
        out.rgb[idx + 1] = g;
        out.rgb[idx + 2] = b;
        out.rgb[idx + 3] = 255;

        const l = lum(r, g, b);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        const fdx = (x - 112) / 48;
        const fdy = (y - 116) / 54;
        const inFace = Math.hypot(fdx, fdy) < 0.96 && x >= 60 && x <= 172 && y >= 62 && y <= 186;
        const isWarmSkin = r > g + 6 && g > b - 4 && r - b > 18 && l > 0.22 && l < 0.92;
        const isLeatherStrap = y >= 170 && r > b + 28 && r > g + 10;

        if (l < 0.145 && sat < 24) {
          out.mask[y * S + x] = MASK_PROTECTED;
        } else if (inFace && isWarmSkin) {
          out.mask[y * S + x] = MASK_SKIN;
        } else if (y >= 64 && y <= 94 && x >= 72 && x <= 142 && l < 0.28) {
          out.mask[y * S + x] = MASK_HAIR;
        } else if (!inFace && !isLeatherStrap && (l >= 0.145 || sat >= 18)) {
          const outDist = Math.hypot((x - 124) / 104, (y - 152) / 124);
          out.mask[y * S + x] = outDist > 1.05 && l < 0.2 ? MASK_PROTECTED : MASK_OUTFIT;
        } else {
          out.mask[y * S + x] = MASK_PROTECTED;
        }
      }
    }

    // For female wanderer: softly shaded framing locks peeking inside the hood!
    if (gender === 'female') {
      const hairBase: [number, number, number] = [62, 48, 38];
      for (let y = 76; y < 168; y++) {
        for (let x = 62; x < 156; x++) {
          const lStrand = Math.exp(-((x - (76 - smoothstep(100, 166, y) * 3)) ** 2) / (2 * 5.2 * 5.2));
          const rStrand = Math.exp(-((x - (142 + smoothstep(100, 166, y) * 3)) ** 2) / (2 * 5.5 * 5.5));
          const d = Math.max(lStrand, rStrand) * smoothstep(168, 134, y) * smoothstep(74, 88, y);
          if (d > 0.18) paintHairVolume(out.rgb, out.mask, x, y, d, -0.15, hairBase);
        }
      }
    }
    return out;
  };

  // Quantize a 256x256 portrait + mask buffer down to crisp 128x128 PNG + mask slice
  const finalizePortrait = (src: { rgb: Float32Array; mask: Uint8Array }): { png: PNG; maskOut: Uint8Array } => {
    const ds = new Float32Array(OUT * OUT * 4);
    const dsMask = new Uint8Array(OUT * OUT);
    const bgSkip = new Uint8Array(OUT * OUT);

    for (let ty = 0; ty < OUT; ty++) {
      for (let tx = 0; tx < OUT; tx++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        const votes = [0, 0, 0, 0];
        for (let ky = 0; ky < 2; ky++) {
          for (let kx = 0; kx < 2; kx++) {
            const sy = ty * 2 + ky;
            const sx = tx * 2 + kx;
            const sIdx = (sy * S + sx) * 4;
            sr += src.rgb[sIdx]!;
            sg += src.rgb[sIdx + 1]!;
            sb += src.rgb[sIdx + 2]!;
            votes[src.mask[sy * S + sx]!]! += 1;
          }
        }
        const r = sr / 4;
        const g = sg / 4;
        const b = sb / 4;
        const id = ty * OUT + tx;
        const oIdx = id * 4;
        const [okL, okA, okB] = rgbToOklab(r, g, b);
        const chroma = Math.hypot(okA, okB);
        if (okL < 0.22 && chroma < 0.03 && votes[0]! >= 3) {
          bgSkip[id] = 1;
          const [br, bg, bb] = portraitBg(tx, ty, OUT);
          ds[oIdx] = br;
          ds[oIdx + 1] = bg;
          ds[oIdx + 2] = bb;
          ds[oIdx + 3] = 255;
          dsMask[id] = MASK_PROTECTED;
        } else {
          ds[oIdx] = r;
          ds[oIdx + 1] = g;
          ds[oIdx + 2] = b;
          ds[oIdx + 3] = 255;
          // Majority vote for mask channel
          let best = 0;
          for (let m = 1; m < 4; m++) if (votes[m]! > votes[best]!) best = m;
          dsMask[id] = best;
        }
      }
    }

    const sharp = sharpenBuffer(ds, OUT, OUT, bgSkip, 0.78, 28);
    const png = new PNG({ width: OUT, height: OUT });
    for (let ty = 0; ty < OUT; ty++) {
      for (let tx = 0; tx < OUT; tx++) {
        const id = ty * OUT + tx;
        const oIdx = id * 4;
        const sr = sharp[oIdx]!;
        const sg = sharp[oIdx + 1]!;
        const sb = sharp[oIdx + 2]!;
        if (bgSkip[id]) {
          png.data[oIdx] = Math.round(sr);
          png.data[oIdx + 1] = Math.round(sg);
          png.data[oIdx + 2] = Math.round(sb);
          png.data[oIdx + 3] = 255;
          continue;
        }
        const d = ((BAYER_2X2[ty % 2]![tx % 2]! - 1.5) / 2) * 7;
        const [pr, pg, pb] = nearestPaletteColor(clamp(sr + d), clamp(sg + d), clamp(sb + d));
        png.data[oIdx] = Math.round(pr * 0.65 + sr * 0.35);
        png.data[oIdx + 1] = Math.round(pg * 0.65 + sg * 0.35);
        png.data[oIdx + 2] = Math.round(pb * 0.65 + sb * 0.35);
        png.data[oIdx + 3] = 255;
      }
    }
    return { png, maskOut: dsMask };
  };

  const portraits: Record<string, PNG> = {};
  const maskAtlas = new PNG({ width: OUT * 8, height: OUT });
  maskAtlas.data.fill(0);

  let slice = 0;
  for (const outfit of OUTFIT_IDS) {
    for (const gender of GENDER_IDS) {
      const faceSrc = gender === 'female' ? smoothedFemale : baseMale;
      const hi =
        outfit === 'wanderer'
          ? buildWandererPortrait(faceSrc, gender)
          : drawUnhoodedPortrait(faceSrc, outfit, gender);
      const { png, maskOut } = finalizePortrait(hi);
      const key = `${outfit}_${gender}`;
      portraits[key] = png;
      const outPath = path.join(OUT_PORTRAITS, `portrait_hero_${key}.png`);
      fs.writeFileSync(outPath, PNG.sync.write(png));
      for (let y = 0; y < OUT; y++) {
        for (let x = 0; x < OUT; x++) {
          writeMaskColor(maskAtlas, slice * OUT + x, y, maskOut[y * OUT + x]!);
        }
      }
      console.log(`Generated portrait_hero_${key}.png (128x128)`);
      slice++;
    }
  }
  fs.writeFileSync(path.join(OUT_PORTRAITS, 'portrait_hero_masks.png'), PNG.sync.write(maskAtlas));
  console.log(`Generated portrait_hero_masks.png (${maskAtlas.width}x${maskAtlas.height})`);
  return { portraits, maskAtlas };
}

// =========================================================================
// PART 2: CRISP 64×96 MAP SPRITES (4 distinct silhouettes × 2 genders)
// =========================================================================

function buildSprites(): { sprites: Record<string, PNG>; maskAtlas: PNG } {
  const basePng = PNG.sync.read(fs.readFileSync(path.join(OUT_SPRITES, 'hero_body.png')));
  const bmPng = PNG.sync.read(fs.readFileSync(path.join(OUT_SPRITES, 'broken_man.png')));
  const W = 64;
  const H = 96;

  const setHex = (p: PNG, mask: Uint8Array, x: number, y: number, hex: string, mId: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const idx = (iy * W + ix) * 4;
    p.data[idx] = parseInt(hex.slice(1, 3), 16);
    p.data[idx + 1] = parseInt(hex.slice(3, 5), 16);
    p.data[idx + 2] = parseInt(hex.slice(5, 7), 16);
    p.data[idx + 3] = 255;
    mask[iy * W + ix] = mId;
  };

  const clearPx = (p: PNG, mask: Uint8Array, x: number, y: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const idx = (iy * W + ix) * 4;
    p.data[idx] = 0;
    p.data[idx + 1] = 0;
    p.data[idx + 2] = 0;
    p.data[idx + 3] = 0;
    mask[iy * W + ix] = MASK_PROTECTED;
  };

  const reOutline = (p: PNG, mask: Uint8Array) => {
    const copy = new Uint8Array(p.data);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = (y * W + x) * 4;
        if (copy[idx + 3]! > 128) continue;
        const adj =
          copy[((y - 1) * W + x) * 4 + 3]! > 128 ||
          copy[((y + 1) * W + x) * 4 + 3]! > 128 ||
          copy[(y * W + (x - 1)) * 4 + 3]! > 128 ||
          copy[(y * W + (x + 1)) * 4 + 3]! > 128;
        if (adj) {
          p.data[idx] = 0x14;
          p.data[idx + 1] = 0x12;
          p.data[idx + 2] = 0x1a;
          p.data[idx + 3] = 255;
          mask[y * W + x] = MASK_PROTECTED;
        }
      }
    }
  };

  const cloneHeroWithMask = (): { p: PNG; mask: Uint8Array } => {
    const p = new PNG({ width: W, height: H });
    basePng.data.copy(p.data);
    const mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (p.data[idx + 3]! < 128) continue;
        const r = p.data[idx]!;
        const g = p.data[idx + 1]!;
        const b = p.data[idx + 2]!;
        const l = lum(r, g, b);
        if (l < 0.13) {
          mask[y * W + x] = MASK_PROTECTED;
          continue;
        }
        const isFace = y >= 13 && y <= 26 && x >= 30 && x <= 44;
        const isHand = y >= 50 && y <= 66 && (x <= 24 || x >= 44);
        const isSkin = r > g + 10 && g > b + 6 && l > 0.34;
        const isBoot = y >= 74;
        if ((isFace || isHand) && isSkin) mask[y * W + x] = MASK_SKIN;
        else if (isBoot) mask[y * W + x] = MASK_PROTECTED;
        else mask[y * W + x] = MASK_OUTFIT;
      }
    }
    return { p, mask };
  };

  // Transplant REAL hand-pixelled unhooded head/hair from broken_man.png (preserving hero face & skin!)
  const replaceHoodWithHead = (p: PNG, mask: Uint8Array, gender: GenderId, outfit: OutfitId) => {
    // 1. Clear outer hood crest & sides (keep inner neck/chin area clean for blending)
    for (let y = 0; y <= 27; y++) {
      for (let x = 18; x <= 48; x++) {
        clearPx(p, mask, x, y);
      }
    }

    // 2. Transplant broken_man's real unhooded hair+head (shifted +4x, +5y so chin sits right above hero collar!)
    for (let sy = 2; sy <= 22; sy++) {
      for (let sx = 20; sx <= 41; sx++) {
        const sIdx = (sy * bmPng.width + sx) * 4;
        if (bmPng.data[sIdx + 3]! < 128) continue;
        const r = bmPng.data[sIdx]!;
        const g = bmPng.data[sIdx + 1]!;
        const b = bmPng.data[sIdx + 2]!;
        const l = lum(r, g, b);
        const dx = sx + 4;
        const dy = sy + 5;
        if (dx < 0 || dx >= W || dy < 0 || dy >= H) continue;
        const dIdx = (dy * W + dx) * 4;
        const isSkin = r > g + 8 && g > b + 4 && l > 0.28;
        if (isSkin) {
          // Soften male jaw stubble slightly on female head
          if (gender === 'female' && sy >= 16 && l < 0.52) {
            p.data[dIdx] = Math.round(r * 0.5 + 210 * 0.5);
            p.data[dIdx + 1] = Math.round(g * 0.5 + 162 * 0.5);
            p.data[dIdx + 2] = Math.round(b * 0.5 + 132 * 0.5);
          } else {
            p.data[dIdx] = r;
            p.data[dIdx + 1] = g;
            p.data[dIdx + 2] = b;
          }
          p.data[dIdx + 3] = 255;
          mask[dy * W + dx] = MASK_SKIN;
        } else {
          // Hair pixels from broken_man brightened slightly so hairColor tinting has crisp highlights & depth!
          const hr = clamp(Math.round(r * 1.65 + 24));
          const hg = clamp(Math.round(g * 1.55 + 18));
          const hb = clamp(Math.round(b * 1.48 + 14));
          p.data[dIdx] = hr;
          p.data[dIdx + 1] = hg;
          p.data[dIdx + 2] = hb;
          p.data[dIdx + 3] = 255;
          mask[dy * W + dx] = l < 0.08 ? MASK_PROTECTED : MASK_HAIR;
        }
      }
    }

    // 3. Textured, softly shaded feminine hair locks & ranger ponytail (using 4-tone dark hair palette!)
    const hDark = '#291f1b';
    const hMid = '#47362e';
    const hLit = '#6b5346';

    if (gender === 'female') {
      if (outfit === 'acolyte') {
        // Soft flowing long locks hugging broken_man's real head & shoulders (zero floating gap!)
        for (let y = 16; y <= 38; y++) {
          const jitter = Math.round(Math.sin(y * 0.5) * 0.5);
          const xL = 26 + jitter;
          setHex(p, mask, xL, y, hDark, MASK_HAIR);
          setHex(p, mask, xL + 1, y, y % 3 === 0 ? hLit : hMid, MASK_HAIR);
          setHex(p, mask, xL + 2, y, hMid, MASK_HAIR);
          if (y <= 34) {
            setHex(p, mask, 40, y, y % 3 === 1 ? hLit : hMid, MASK_HAIR);
            setHex(p, mask, 41, y, hDark, MASK_HAIR);
          }
        }
      } else if (outfit === 'ranger') {
        // Curved agile ponytail flowing naturally from back of broken_man's crown
        for (let i = 0; i < 15; i++) {
          const px = 26 - Math.floor(i * 0.48);
          const py = 14 + i;
          const thick = i < 3 ? 2 : i < 10 ? 3 : 2;
          for (let dx = 0; dx < thick; dx++) {
            setHex(p, mask, px + dx, py, dx === 0 && i % 2 === 0 ? hLit : dx === thick - 1 ? hDark : hMid, MASK_HAIR);
          }
        }
        setHex(p, mask, 25, 15, '#c48f36', MASK_PROTECTED);
        setHex(p, mask, 26, 15, '#f0c862', MASK_PROTECTED);
      } else {
        // Mercenary: layered shoulder-length swept bob hugging the head seamlessly
        for (let y = 16; y <= 29; y++) {
          setHex(p, mask, 26, y, y < 22 ? hLit : hMid, MASK_HAIR);
          setHex(p, mask, 27, y, hMid, MASK_HAIR);
          setHex(p, mask, 28, y, hDark, MASK_HAIR);
          setHex(p, mask, 40, y, y < 21 ? hMid : hDark, MASK_HAIR);
        }
      }
    }
  };

  // Gentle feminine torso taper (NEVER touches hands at (19,53) and (50,55) or boots!)
  const tailorFemaleWaist = (p: PNG, mask: Uint8Array) => {
    // Trim 1px inner waist edge on far-right torso seam (x=42..44, y=44..52) and add soft waist sash
    for (let y = 44; y <= 50; y++) {
      // Soft dark waist cinch belt with small brass clasp
      for (let x = 25; x <= 41; x++) {
        if (y === 47 || y === 48) setHex(p, mask, x, y, y === 47 ? '#4a3122' : '#2e1d14', MASK_PROTECTED);
      }
    }
    setHex(p, mask, 34, 47, '#d4a040', MASK_PROTECTED);
    setHex(p, mask, 35, 47, '#f5cc66', MASK_PROTECTED);
    setHex(p, mask, 34, 48, '#a67626', MASK_PROTECTED);
    setHex(p, mask, 35, 48, '#c49034', MASK_PROTECTED);
    // Clean chin/lip softness on tiny face (no giant pink block!)
    setHex(p, mask, 35, 23, '#b87668', MASK_PROTECTED);
    setHex(p, mask, 36, 23, '#c98574', MASK_PROTECTED);
    setHex(p, mask, 37, 23, '#a86759', MASK_PROTECTED);
  };

  // Remove sweeping back cloak tail (used for mercenary & acolyte distinct silhouettes)
  const trimBackCape = (p: PNG, mask: Uint8Array, stopY = 38) => {
    for (let y = stopY; y <= 75; y++) {
      for (let x = 4; x <= 16; x++) {
        clearPx(p, mask, x, y);
      }
    }
    // Also remove left shoulder cape drape below mid-arm
    for (let y = 34; y <= 46; y++) {
      for (let x = 4; x <= 12; x++) {
        clearPx(p, mask, x, y);
      }
    }
  };

  const sprites: Record<string, PNG> = {};
  const maskAtlas = new PNG({ width: W * 8, height: H });
  maskAtlas.data.fill(0);

  let slice = 0;
  for (const outfit of OUTFIT_IDS) {
    for (const gender of GENDER_IDS) {
      const { p, mask } = cloneHeroWithMask();

      if (outfit === 'wanderer') {
        if (gender === 'female') {
          tailorFemaleWaist(p, mask);
          // Delicate framing hair wisps inside hood
          for (let y = 16; y <= 24; y++) {
            setHex(p, mask, 31, y, '#4a372d', MASK_HAIR);
            setHex(p, mask, 32, y, '#291e1a', MASK_HAIR);
          }
        }
      } else if (outfit === 'mercenary') {
        trimBackCape(p, mask, 36);
        replaceHoodWithHead(p, mask, gender, outfit);
        if (gender === 'female') tailorFemaleWaist(p, mask);

        // Curved riveted dark-steel shoulder spaulders hugging the real torso slope
        const drawSpaulder = (sx: number, sy: number, flip: boolean) => {
          for (let dy = 0; dy <= 9; dy++) {
            const slopeX = flip ? Math.floor(dy * 0.35) : -Math.floor(dy * 0.35);
            const halfW = dy < 2 ? 3 : dy < 6 ? 4 : 3;
            for (let dx = -halfW; dx <= halfW; dx++) {
              const x = sx + slopeX + dx;
              const y = sy + dy;
              const isEdge = dy === 0 || dy === 9 || Math.abs(dx) === halfW;
              const lit = (flip ? -dx : dx) <= -1 && dy <= 4;
              const col = isEdge
                ? '#1b1b24'
                : dy === 1 || lit
                  ? '#9aa6b8'
                  : dy <= 5
                    ? '#5e6878'
                    : '#333944';
              setHex(p, mask, x, y, col, MASK_PROTECTED);
            }
          }
          // Subtle steel rivets
          setHex(p, mask, sx + (flip ? 1 : -1), sy + 3, '#d4dfed', MASK_PROTECTED);
          setHex(p, mask, sx + (flip ? 2 : -2), sy + 6, '#9aa6b8', MASK_PROTECTED);
        };
        drawSpaulder(20, 29, false);
        drawSpaulder(45, 29, true);

        // Upturned dark leather collar + diagonal cross-belt
        for (let x = 27; x <= 42; x++) {
          setHex(p, mask, x, 26, '#38251a', MASK_PROTECTED);
          setHex(p, mask, x, 27, '#593b29', MASK_PROTECTED);
          setHex(p, mask, x, 28, '#291a12', MASK_PROTECTED);
        }
        for (let i = 0; i <= 18; i++) {
          setHex(p, mask, 25 + i, 30 + i, '#4a3122', MASK_PROTECTED);
          setHex(p, mask, 26 + i, 30 + i, '#694630', MASK_PROTECTED);
        }
        setHex(p, mask, 34, 40, '#d4a040', MASK_PROTECTED);
        setHex(p, mask, 35, 40, '#f5cc66', MASK_PROTECTED);
      } else if (outfit === 'ranger') {
        replaceHoodWithHead(p, mask, gender, outfit);
        if (gender === 'female') tailorFemaleWaist(p, mask);

        // Shorter agile half-cape ending around hip (y=58)
        for (let y = 59; y <= 75; y++) {
          for (let x = 4; x <= 16; x++) {
            clearPx(p, mask, x, y);
          }
        }
        // Thick wrapped woven trail scarf around neck
        for (let y = 26; y <= 33; y++) {
          for (let x = 22; x <= 45; x++) {
            const fold = (y - 26) % 3 === 0;
            const col = fold ? '#362e26' : y < 29 && x < 34 ? '#756651' : '#574a3a';
            setHex(p, mask, x, y, col, MASK_PROTECTED);
          }
        }
        // Organic jagged 4-tone dark fur shoulder pelt draping over curved shoulders
        for (let x = 16; x <= 48; x++) {
          const shoulderDrop = x < 20 ? 31 + (20 - x) : x > 45 ? 30 + (x - 45) : 28;
          const drop = 37 + Math.round(Math.sin(x * 0.7) * 2 + (hash2(x, 3) - 0.5) * 3);
          for (let y = shoulderDrop; y <= drop; y++) {
            if (x > 26 && x < 41 && y < 32) continue; // let scarf show
            const tuft = hash2(x, Math.floor(y * 0.6));
            const col = y === drop ? '#1d1815' : tuft > 0.68 ? '#695848' : tuft > 0.32 ? '#45392f' : '#2e251f';
            setHex(p, mask, x, y, col, MASK_PROTECTED);
          }
        }
        // Small brass ring clasp on left chest
        setHex(p, mask, 28, 36, '#d4a040', MASK_PROTECTED);
        setHex(p, mask, 29, 36, '#f5cc66', MASK_PROTECTED);
      } else {
        // Acolyte: unhooded, no side cape, high standing collar, draped shawl, ornate bronze clasp, split long robe coat!
        trimBackCape(p, mask, 34);
        replaceHoodWithHead(p, mask, gender, outfit);

        // Softly draped split-front traveler coat extending organically from hero's tunic down to upper boots
        for (let y = 61; y <= 75; y++) {
          const flare = Math.floor((y - 61) * 0.14);
          for (let x = 21 - flare; x <= 44 + flare; x++) {
            if (y >= 65 && x >= 31 && x <= 37) continue; // crisp central walking split
            if (basePng.data[(y * W + x) * 4 + 3]! < 64 && y < 68) continue;
            const fold = Math.sin((x - 32) * 0.8) * 0.16 + (hash2(x, y) - 0.5) * 0.08;
            const dirLit = x < 30 ? 0.2 : x > 38 ? -0.22 : 0;
            const isHem = y === 75;
            const base: [number, number, number] = isHem ? [104, 92, 76] : [68, 62, 86];
            const m = Math.max(0.42, Math.min(1.38, 0.88 + dirLit + fold));
            const r = clamp(Math.round(base[0] * m));
            const g = clamp(Math.round(base[1] * m));
            const b = clamp(Math.round(base[2] * m));
            const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
            setHex(p, mask, x, y, hex, isHem ? MASK_PROTECTED : MASK_OUTFIT);
          }
        }
        // Softly curved draped shoulder mantle shawl + high scholar collar (tapered organically!)
        for (let y = 26; y <= 38; y++) {
          const spread = Math.round(smoothstep(26, 36, y) * 9);
          const x0 = 24 - spread;
          const x1 = 42 + spread;
          for (let x = x0; x <= x1; x++) {
            const dropY = 35 + Math.round(Math.cos(((x - 33) / 17) * 1.4) * 4);
            if (y > dropY) continue;
            const onHem = y === dropY || (y === 27 && x >= 27 && x <= 39);
            const fold = Math.sin((x - 33) * 0.55 + y * 0.25) * 0.14;
            const lit = x < 31 && y < 33 ? 0.26 : x > 41 ? -0.18 : 0.04;
            const base: [number, number, number] = onHem ? [112, 100, 82] : [80, 72, 98];
            const m = Math.max(0.45, Math.min(1.45, 0.9 + lit + fold + (hash2(x, y) - 0.5) * 0.06));
            const r = clamp(Math.round(base[0] * m));
            const g = clamp(Math.round(base[1] * m));
            const b = clamp(Math.round(base[2] * m));
            const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
            setHex(p, mask, x, y, hex, onHem ? MASK_PROTECTED : MASK_OUTFIT);
          }
        }
        // Ornate bronze & teal-gem throat clasp
        setHex(p, mask, 33, 30, '#d4932a', MASK_PROTECTED);
        setHex(p, mask, 34, 30, '#f5cc53', MASK_PROTECTED);
        setHex(p, mask, 35, 30, '#d4932a', MASK_PROTECTED);
        setHex(p, mask, 34, 31, '#7cf0e4', MASK_PROTECTED);
        setHex(p, mask, 33, 31, '#d4932a', MASK_PROTECTED);
        setHex(p, mask, 35, 31, '#d4932a', MASK_PROTECTED);

        if (gender === 'female') tailorFemaleWaist(p, mask);
      }

      reOutline(p, mask);

      const key = `${outfit}_${gender}`;
      sprites[key] = p;
      fs.writeFileSync(path.join(OUT_SPRITES, `hero_${key}.png`), PNG.sync.write(p));
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          writeMaskColor(maskAtlas, slice * W + x, y, mask[y * W + x]!);
        }
      }
      console.log(`Generated hero_${key}.png (64x96)`);
      slice++;
    }
  }
  fs.writeFileSync(path.join(OUT_SPRITES, 'hero_outfits_masks.png'), PNG.sync.write(maskAtlas));
  console.log(`Generated hero_outfits_masks.png (${maskAtlas.width}x${maskAtlas.height})`);
  return { sprites, maskAtlas };
}

// =========================================================================
// PART 3: QA CONTACT SHEET (visual check of all 8 sprites + 8 portraits!)
// =========================================================================
function writeQaSheet(portraits: Record<string, PNG>, sprites: Record<string, PNG>) {
  // 8 columns × (1 portrait row at 1× [128px] + 1 sprite row at 2× [128×192])
  const cellW = 136;
  const qaW = cellW * 8;
  const qaH = 140 + 204;
  const qa = new PNG({ width: qaW, height: qaH });
  for (let i = 0; i < qa.data.length; i += 4) {
    qa.data[i] = 18;
    qa.data[i + 1] = 16;
    qa.data[i + 2] = 24;
    qa.data[i + 3] = 255;
  }

  let col = 0;
  for (const outfit of OUTFIT_IDS) {
    for (const gender of GENDER_IDS) {
      const key = `${outfit}_${gender}`;
      const port = portraits[key]!;
      const spr = sprites[key]!;
      const ox = col * cellW + 4;
      // Portrait 1:1
      for (let y = 0; y < 128; y++) {
        for (let x = 0; x < 128; x++) {
          const sIdx = (y * 128 + x) * 4;
          const dIdx = ((y + 6) * qaW + (ox + x)) * 4;
          qa.data[dIdx] = port.data[sIdx]!;
          qa.data[dIdx + 1] = port.data[sIdx + 1]!;
          qa.data[dIdx + 2] = port.data[sIdx + 2]!;
          qa.data[dIdx + 3] = 255;
        }
      }
      // Sprite 2× nearest-neighbor
      for (let y = 0; y < 96; y++) {
        for (let x = 0; x < 64; x++) {
          const sIdx = (y * 64 + x) * 4;
          if (spr.data[sIdx + 3]! < 128) continue;
          for (let ky = 0; ky < 2; ky++) {
            for (let kx = 0; kx < 2; kx++) {
              const dIdx = ((144 + y * 2 + ky) * qaW + (ox + x * 2 + kx)) * 4;
              qa.data[dIdx] = spr.data[sIdx]!;
              qa.data[dIdx + 1] = spr.data[sIdx + 1]!;
              qa.data[dIdx + 2] = spr.data[sIdx + 2]!;
              qa.data[dIdx + 3] = 255;
            }
          }
        }
      }
      col++;
    }
  }
  fs.writeFileSync(QA_OUT, PNG.sync.write(qa));
  console.log(`QA contact sheet written -> ${QA_OUT}`);
}

const pRes = buildPortraits();
const sRes = buildSprites();
writeQaSheet(pRes.portraits, sRes.sprites);
void hexRgb;
