import * as THREE from 'three';
import type { PBRTextureSet } from './types.ts';

export type PBRTextureKey =
  | 'cobble'
  | 'dirt'
  | 'grass'
  | 'stone'
  | 'moss'
  | 'warren'
  | 'wall'
  | 'wall_top'
  | 'mural'
  | 'roof_tile'
  | 'plaster'
  | 'wood'
  | 'wood_dark'
  | 'iron'
  | 'bark'
  | 'foliage'
  | 'brass'
  | 'cloth_red'
  | 'cloth_green'
  | 'cloth_blue'
  | 'hay'
  | 'leather';

const TEX_SIZE = 512;
const TEX_MASK = TEX_SIZE - 1;
const TEX_PIXELS = TEX_SIZE * TEX_SIZE;
const DEFAULT_ANISOTROPY = 4;

/** Shared deep inky-indigo mortar/cavity hue for Ravenswatch-style graphic cohesion. */
const INK_R = 14;
const INK_G = 16;
const INK_B = 26;
const INK_CSS = 'rgb(14,16,26)';

interface RawTextureMaps {
  color: HTMLCanvasElement;
  height: Float32Array;
  rough: HTMLCanvasElement;
  normalStrength: number;
  emissive?: HTMLCanvasElement;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG, math & seamless painterly noise helpers
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function smoothRange(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function wrapMod(n: number, m: number): number {
  const r = n % m;
  return r < 0 ? r + m : r;
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  if (a >= 1) return `rgb(${clamp255(r)},${clamp255(g)},${clamp255(b)})`;
  return `rgba(${clamp255(r)},${clamp255(g)},${clamp255(b)},${clamp01(a).toFixed(3)})`;
}

function grayStr(v: number, a = 1): string {
  const c = clamp255(v * 255);
  if (a >= 1) return `rgb(${c},${c},${c})`;
  return `rgba(${c},${c},${c},${clamp01(a).toFixed(3)})`;
}

/**
 * Tileable low/mid-frequency periodic value-noise FBM for broad gouache washes
 * (intentionally kept smooth to avoid high-frequency static/grain).
 */
function createPeriodicFbm(
  octaves: number,
  basePeriodX: number,
  basePeriodY: number,
  seed: number,
  persistence = 0.5
): Float32Array {
  const out = new Float32Array(TEX_PIXELS);
  let amp = 1;
  let norm = 0;

  const ixArr = new Int32Array(TEX_SIZE);
  const ix1Arr = new Int32Array(TEX_SIZE);
  const fxArr = new Float32Array(TEX_SIZE);
  const iyArr = new Int32Array(TEX_SIZE);
  const iy1Arr = new Int32Array(TEX_SIZE);
  const fyArr = new Float32Array(TEX_SIZE);

  for (let o = 0; o < octaves; o++) {
    const px = Math.max(1, Math.round(basePeriodX * (1 << o)));
    const py = Math.max(1, Math.round(basePeriodY * (1 << o)));
    const lattice = new Float32Array(px * py);
    const s = seed + o * 1013;

    for (let ly = 0; ly < py; ly++) {
      const row = ly * px;
      for (let lx = 0; lx < px; lx++) {
        lattice[row + lx] = hash2i(lx, ly, s);
      }
    }

    const sx = px / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const fx = x * sx;
      const i0 = Math.floor(fx) % px;
      ixArr[x] = i0;
      ix1Arr[x] = (i0 + 1) % px;
      fxArr[x] = smoothstep(fx - Math.floor(fx));
    }

    const sy = py / TEX_SIZE;
    for (let y = 0; y < TEX_SIZE; y++) {
      const fy = y * sy;
      const j0 = Math.floor(fy) % py;
      iyArr[y] = j0;
      iy1Arr[y] = (j0 + 1) % py;
      fyArr[y] = smoothstep(fy - Math.floor(fy));
    }

    for (let y = 0; y < TEX_SIZE; y++) {
      const r0 = (iyArr[y] ?? 0) * px;
      const r1 = (iy1Arr[y] ?? 0) * px;
      const wy = fyArr[y] ?? 0;
      const dst = y * TEX_SIZE;
      for (let x = 0; x < TEX_SIZE; x++) {
        const i0 = ixArr[x] ?? 0;
        const i1 = ix1Arr[x] ?? 0;
        const wx = fxArr[x] ?? 0;
        const n00 = lattice[r0 + i0] ?? 0;
        const n10 = lattice[r0 + i1] ?? 0;
        const n01 = lattice[r1 + i0] ?? 0;
        const n11 = lattice[r1 + i1] ?? 0;
        const nx0 = n00 + (n10 - n00) * wx;
        const nx1 = n01 + (n11 - n01) * wx;
        out[dst + x] = (out[dst + x] ?? 0) + (nx0 + (nx1 - nx0) * wy) * amp;
      }
    }

    norm += amp;
    amp *= persistence;
  }

  const invNorm = norm > 0 ? 1 / norm : 1;
  for (let i = 0; i < TEX_PIXELS; i++) {
    out[i] = (out[i] ?? 0) * invNorm;
  }
  return out;
}

/**
 * Tileable periodic cellular Voronoi field for sculpted facets (hammered metal,
 * subtle leather grain). Kept clean and low-cell-count for painterly readability.
 */
function createPeriodicVoronoi(
  cellsX: number,
  cellsY: number,
  jitter: number,
  seed: number
): { f1: Float32Array; edge: Float32Array; cellId: Float32Array } {
  const count = cellsX * cellsY;
  const ptsX = new Float32Array(count);
  const ptsY = new Float32Array(count);
  const ptsId = new Float32Array(count);

  for (let cy = 0; cy < cellsY; cy++) {
    for (let cx = 0; cx < cellsX; cx++) {
      const idx = cy * cellsX + cx;
      ptsX[idx] = cx + 0.5 + (hash2i(cx, cy, seed) - 0.5) * jitter;
      ptsY[idx] = cy + 0.5 + (hash2i(cx, cy, seed + 371) - 0.5) * jitter;
      ptsId[idx] = hash2i(cx, cy, seed + 919);
    }
  }

  const f1 = new Float32Array(TEX_PIXELS);
  const edge = new Float32Array(TEX_PIXELS);
  const cellId = new Float32Array(TEX_PIXELS);

  const sx = cellsX / TEX_SIZE;
  const sy = cellsY / TEX_SIZE;

  for (let y = 0; y < TEX_SIZE; y++) {
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const p = row + x;
      const gx = x * sx;
      const gy = y * sy;
      const bx = Math.floor(gx);
      const by = Math.floor(gy);

      let d1 = 1e9;
      let d2 = 1e9;
      let bestId = 0;

      for (let oy = -1; oy <= 1; oy++) {
        const ny = wrapMod(by + oy, cellsY);
        const shiftY = by + oy - ny;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = wrapMod(bx + ox, cellsX);
          const shiftX = bx + ox - nx;
          const cIdx = ny * cellsX + nx;
          const dx = (ptsX[cIdx] ?? 0) + shiftX - gx;
          const dy = (ptsY[cIdx] ?? 0) + shiftY - gy;
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            d1 = d;
            bestId = ptsId[cIdx] ?? 0;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }

      const sd1 = Math.sqrt(d1);
      const sd2 = Math.sqrt(d2);
      f1[p] = sd1;
      edge[p] = sd2 - sd1;
      cellId[p] = bestId;
    }
  }

  return { f1, edge, cellId };
}

function createCanvas(size = TEX_SIZE): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for procedural PBR texture');
  }
  return { canvas, ctx };
}

function readRedToHeight(canvas: HTMLCanvasElement): Float32Array {
  const ctx = canvas.getContext('2d');
  const out = new Float32Array(TEX_PIXELS);
  if (!ctx) return out;
  const data = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
  for (let i = 0; i < TEX_PIXELS; i++) {
    out[i] = (data[i * 4] ?? 0) / 255;
  }
  return out;
}

/** Smooths a tileable heightfield with wrapping separable 1-2-1 blur passes. */
function smoothHeightField(height: Float32Array, passes = 1): Float32Array {
  let src = height;
  let tmp = new Float32Array(TEX_PIXELS);

  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < TEX_SIZE; y++) {
      const row = y * TEX_SIZE;
      for (let x = 0; x < TEX_SIZE; x++) {
        const l = src[row + ((x - 1) & TEX_MASK)] ?? 0;
        const c = src[row + x] ?? 0;
        const r = src[row + ((x + 1) & TEX_MASK)] ?? 0;
        tmp[row + x] = l * 0.25 + c * 0.5 + r * 0.25;
      }
    }
    const next = src === height ? new Float32Array(TEX_PIXELS) : src;
    for (let y = 0; y < TEX_SIZE; y++) {
      const ym = ((y - 1) & TEX_MASK) * TEX_SIZE;
      const y0 = y * TEX_SIZE;
      const yp = ((y + 1) & TEX_MASK) * TEX_SIZE;
      for (let x = 0; x < TEX_SIZE; x++) {
        const t = tmp[ym + x] ?? 0;
        const c = tmp[y0 + x] ?? 0;
        const b = tmp[yp + x] ?? 0;
        next[y0 + x] = t * 0.25 + c * 0.5 + b * 0.25;
      }
    }
    src = next;
  }
  return src;
}

/** Invokes cb only at wrapped offsets overlapping [0, 512) for a shape centered at (x, y). */
function wrapAt(x: number, y: number, pad: number, cb: (wx: number, wy: number) => void): void {
  const xs: number[] = [x];
  if (x - pad < 0) xs.push(x + TEX_SIZE);
  if (x + pad > TEX_SIZE) xs.push(x - TEX_SIZE);
  const ys: number[] = [y];
  if (y - pad < 0) ys.push(y + TEX_SIZE);
  if (y + pad > TEX_SIZE) ys.push(y - TEX_SIZE);
  for (let i = 0; i < xs.length; i++) {
    const wx = xs[i] ?? x;
    for (let j = 0; j < ys.length; j++) {
      cb(wx, ys[j] ?? y);
    }
  }
}

/** Paints seamless broad curved gouache brush strokes (zero static/speckle). */
function paintGouacheWashes(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  count: number,
  lenMin: number,
  lenMax: number,
  widthMin: number,
  widthMax: number,
  angleBase: number,
  angleSpread: number,
  palette: ReadonlyArray<[number, number, number]>,
  alphaMin: number,
  alphaMax: number,
  hCtx?: CanvasRenderingContext2D,
  hValue = 0.5
): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (hCtx) {
    hCtx.lineCap = 'round';
    hCtx.lineJoin = 'round';
  }
  for (let i = 0; i < count; i++) {
    const x = rng() * TEX_SIZE;
    const y = rng() * TEX_SIZE;
    const len = lenMin + rng() * (lenMax - lenMin);
    const w = widthMin + rng() * (widthMax - widthMin);
    const a = angleBase + (rng() - 0.5) * angleSpread;
    const bend = (rng() - 0.5) * len * 0.28;
    const ex = Math.cos(a) * len;
    const ey = Math.sin(a) * len;
    const nx = -Math.sin(a) * bend;
    const ny = Math.cos(a) * bend;
    const col = palette[Math.floor(rng() * palette.length)] ?? [60, 60, 60];
    const alpha = alphaMin + rng() * (alphaMax - alphaMin);
    const strokeCol = rgbStr(col[0], col[1], col[2], alpha);

    wrapAt(x + ex * 0.5, y + ey * 0.5, len * 0.65 + w, (wx, wy) => {
      const sx = wx - ex * 0.5;
      const sy = wy - ey * 0.5;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(wx + nx, wy + ny, sx + ex, sy + ey);
      ctx.stroke();

      if (hCtx) {
        hCtx.strokeStyle = grayStr(hValue, alpha * 0.45);
        hCtx.lineWidth = w * 0.9;
        hCtx.beginPath();
        hCtx.moveTo(sx, sy);
        hCtx.quadraticCurveTo(wx + nx, wy + ny, sx + ex, sy + ey);
        hCtx.stroke();
      }
    });
  }
}

/**
 * Hand-inked graphic-novel crack: crisp dark indigo cavity plus subtle painted
 * upper-left bevel highlight lip so cracks read like bold illustration.
 */
function drawGraphicCrack(
  rng: () => number,
  x0: number,
  y0: number,
  steps: number,
  stepLen: number,
  angle: number,
  width: number,
  cCtx: CanvasRenderingContext2D,
  hCtx: CanvasRenderingContext2D,
  rCtx?: CanvasRenderingContext2D,
  lipCol = 'rgba(195,204,224,0.28)'
): void {
  let x = x0;
  let y = y0;
  let a = angle;
  for (let s = 0; s < steps; s++) {
    a += (rng() - 0.5) * 0.72;
    const dx = Math.cos(a) * stepLen;
    const dy = Math.sin(a) * stepLen;
    const w = Math.max(0.9, width * (1 - (s / steps) * 0.62));
    const mx = wrapMod(x, TEX_SIZE);
    const my = wrapMod(y, TEX_SIZE);

    wrapAt(mx, my, stepLen + w + 4, (wx, wy) => {
      // Subtle bright lip offset slightly up-left
      cCtx.strokeStyle = lipCol;
      cCtx.lineWidth = w * 0.85;
      cCtx.lineCap = 'round';
      cCtx.beginPath();
      cCtx.moveTo(wx - 1.1, wy - 1.1);
      cCtx.lineTo(wx + dx - 1.1, wy + dy - 1.1);
      cCtx.stroke();

      // Bold inked indigo cavity
      cCtx.strokeStyle = 'rgba(14,16,26,0.92)';
      cCtx.lineWidth = w;
      cCtx.beginPath();
      cCtx.moveTo(wx, wy);
      cCtx.lineTo(wx + dx, wy + dy);
      cCtx.stroke();

      hCtx.strokeStyle = 'rgba(0,0,0,0.88)';
      hCtx.lineWidth = w + 1.4;
      hCtx.lineCap = 'round';
      hCtx.beginPath();
      hCtx.moveTo(wx, wy);
      hCtx.lineTo(wx + dx, wy + dy);
      hCtx.stroke();

      if (rCtx) {
        rCtx.strokeStyle = grayStr(0.95, 0.85);
        rCtx.lineWidth = w + 1.8;
        rCtx.lineCap = 'round';
        rCtx.beginPath();
        rCtx.moveTo(wx, wy);
        rCtx.lineTo(wx + dx, wy + dy);
        rCtx.stroke();
      }
    });

    x = wrapMod(x + dx, TEX_SIZE);
    y = wrapMod(y + dy, TEX_SIZE);
  }
}

/**
 * Clean, zero-noise cavity AO pass: deepens recessed grooves toward deep
 * inky-indigo (Ravenswatch aesthetic) instead of flat muddy grey or pixel static.
 */
function applyInkyCavityAO(
  colorCanvas: HTMLCanvasElement,
  height: Float32Array,
  aoStrength = 0.34
): void {
  const ctx = colorCanvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const d = img.data;

  for (let y = 0; y < TEX_SIZE; y++) {
    const row = y * TEX_SIZE;
    const rowU = ((y - 5) & TEX_MASK) * TEX_SIZE;
    const rowD = ((y + 5) & TEX_MASK) * TEX_SIZE;
    const rowU2 = ((y - 10) & TEX_MASK) * TEX_SIZE;
    const rowD2 = ((y + 10) & TEX_MASK) * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = row + x;
      const h = height[idx] ?? 0.5;
      const hAvg =
        ((height[rowU + x] ?? 0.5) +
          (height[rowD + x] ?? 0.5) +
          (height[row + ((x - 5) & TEX_MASK)] ?? 0.5) +
          (height[row + ((x + 5) & TEX_MASK)] ?? 0.5) +
          (height[rowU2 + x] ?? 0.5) +
          (height[rowD2 + x] ?? 0.5) +
          (height[row + ((x - 10) & TEX_MASK)] ?? 0.5) +
          (height[row + ((x + 10) & TEX_MASK)] ?? 0.5)) *
        0.125;
      const cavity = clamp01((hAvg - h) * aoStrength * 3.1);
      if (cavity > 0.005) {
        const o = idx * 4;
        d[o] = clamp255(lerp(d[o] ?? 0, INK_R, cavity));
        d[o + 1] = clamp255(lerp(d[o + 1] ?? 0, INK_G, cavity));
        d[o + 2] = clamp255(lerp(d[o + 2] ?? 0, INK_B, cavity));
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Derives a seamless OpenGL tangent-space normal map (+X right, +Y up) via 3x3 Sobel filter.
 */
function buildSobelNormalCanvas(height: Float32Array, strength: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(TEX_SIZE);
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const out = img.data;

  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = ((y - 1) & TEX_MASK) * TEX_SIZE;
    const y0 = y * TEX_SIZE;
    const yp = ((y + 1) & TEX_MASK) * TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1) & TEX_MASK;
      const xp = (x + 1) & TEX_MASK;

      const tl = height[ym + xm] ?? 0;
      const tc = height[ym + x] ?? 0;
      const tr = height[ym + xp] ?? 0;
      const ml = height[y0 + xm] ?? 0;
      const mr = height[y0 + xp] ?? 0;
      const bl = height[yp + xm] ?? 0;
      const bc = height[yp + x] ?? 0;
      const br = height[yp + xp] ?? 0;

      // In Three.js CanvasTexture (flipY = true), image +y is UV -v.
      const dX = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const dY = bl + 2 * bc + br - (tl + 2 * tc + tr);

      let nx = -dX * strength;
      let ny = dY * strength;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      const nzn = nz * invLen;

      const o = (y0 + x) * 4;
      out[o] = clamp255((nx * 0.5 + 0.5) * 255);
      out[o + 1] = clamp255((ny * 0.5 + 0.5) * 255);
      out[o + 2] = clamp255((nzn * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Traces a hand-sculpted asymmetric polygonal-rounded medieval stone contour
 * (feels chiseled & hand-drawn instead of rigid rounded boxes).
 */
function traceSculptedStone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bevel: number,
  rng: () => number
): void {
  const b = Math.min(bevel, w * 0.28, h * 0.28);
  const j = (s: number) => (rng() - 0.5) * s;
  const pts: Array<[number, number]> = [
    [x + b * (0.85 + rng() * 0.35), y + j(3.5)],
    [x + w * 0.5 + j(10), y + j(3.0)],
    [x + w - b * (0.85 + rng() * 0.35), y + j(3.5)],
    [x + w + j(3.5), y + b * (0.85 + rng() * 0.35)],
    [x + w + j(3.0), y + h * 0.5 + j(10)],
    [x + w + j(3.5), y + h - b * (0.85 + rng() * 0.35)],
    [x + w - b * (0.85 + rng() * 0.35), y + h + j(3.5)],
    [x + w * 0.5 + j(10), y + h + j(3.0)],
    [x + b * (0.85 + rng() * 0.35), y + h + j(3.5)],
    [x + j(3.5), y + h - b * (0.85 + rng() * 0.35)],
    [x + j(3.0), y + h * 0.5 + j(10)],
    [x + j(3.5), y + b * (0.85 + rng() * 0.35)],
  ];

  ctx.beginPath();
  const last = pts[pts.length - 1] ?? [x, y];
  const first = pts[0] ?? [x, y];
  ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i] ?? [x, y];
    const nxt = pts[(i + 1) % pts.length] ?? [x, y];
    ctx.quadraticCurveTo(cur[0], cur[1], (cur[0] + nxt[0]) * 0.5, (cur[1] + nxt[1]) * 0.5);
  }
  ctx.closePath();
}

/** Paints broad diagonal gouache chisel planes inside an already-clipped stone face. */
function paintStonePlanes(
  ctx: CanvasRenderingContext2D,
  dx: number,
  dy: number,
  sw: number,
  sh: number,
  r: number,
  g: number,
  b: number,
  rng: () => number
): void {
  // Top-left sunlit gouache facet wash
  const fg = ctx.createLinearGradient(dx, dy, dx + sw, dy + sh);
  fg.addColorStop(0, rgbStr(r + 22, g + 22, b + 26, 0.96));
  fg.addColorStop(0.42, rgbStr(r + 4, g + 4, b + 6, 0.92));
  fg.addColorStop(1, rgbStr(r - 22, g - 22, b - 18, 0.96));
  ctx.fillStyle = fg;
  ctx.fillRect(dx - 8, dy - 8, sw + 16, sh + 16);

  // 4-6 broad hand-painted diagonal chisel planes inside the stone
  const strokes = 5;
  ctx.lineCap = 'round';
  for (let i = 0; i < strokes; i++) {
    const sx = dx + rng() * sw * 0.85;
    const sy = dy + rng() * sh * 0.85;
    const len = Math.min(sw, sh) * (0.45 + rng() * 0.5);
    const a = -0.58 + (rng() - 0.5) * 0.35;
    const bright = rng() < 0.55;
    ctx.strokeStyle = bright
      ? rgbStr(r + 28, g + 28, b + 32, 0.16)
      : rgbStr(r - 28, g - 28, b - 24, 0.18);
    ctx.lineWidth = 10 + rng() * 14;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    ctx.stroke();
  }
}

/** Paints crisp upper-left highlight rim + deep lower-right shadow rim tracing the stone contour. */
function paintChiseledBevelRim(
  ctx: CanvasRenderingContext2D,
  dx: number,
  dy: number,
  sw: number,
  sh: number,
  bevelR: number,
  stoneSeed: number,
  highlightCss: string,
  shadowCss: string,
  rimWidth = 3.2
): void {
  // Inner crisp bevel light biased toward upper-left
  ctx.save();
  ctx.translate(2.0, 2.0);
  traceSculptedStone(ctx, dx, dy, sw, sh, bevelR, mulberry32(stoneSeed));
  ctx.strokeStyle = highlightCss;
  ctx.lineWidth = rimWidth;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // Inner deeper shadow bevel biased toward bottom-right
  ctx.save();
  ctx.translate(-2.2, -2.2);
  traceSculptedStone(ctx, dx, dy, sw, sh, bevelR, mulberry32(stoneSeed));
  ctx.strokeStyle = shadowCss;
  ctx.lineWidth = rimWidth * 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** Draws a lush cluster of stylized nocturnal moss brush dabs inside mortar corners. */
function paintMossCluster(
  cCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rng: () => number
): void {
  const layers: Array<[number, number, number, number]> = [
    [14, 34, 32, 1.0], // midnight-teal shadow cushion
    [26, 68, 52, 0.78], // deep forest-jade body
    [48, 102, 74, 0.48], // muted emerald crown
  ];
  const blobs: Array<{ ox: number; oy: number; r: number }> = [];
  const count = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const dist = rng() * radius * 0.55;
    blobs.push({ ox: Math.cos(a) * dist, oy: Math.sin(a) * dist, r: radius * (0.4 + rng() * 0.35) });
  }

  wrapAt(x, y, radius * 1.5, (wx, wy) => {
    for (const [lr, lg, lb, scale] of layers) {
      cCtx.fillStyle = rgbStr(lr, lg, lb, 0.9);
      for (const b of blobs) {
        cCtx.beginPath();
        cCtx.arc(wx + b.ox * scale, wy + b.oy * scale - (1 - scale) * 2.2, b.r * scale, 0, Math.PI * 2);
        cCtx.fill();
      }
    }
    rCtx.fillStyle = grayStr(0.95, 0.8);
    for (const b of blobs) {
      rCtx.beginPath();
      rCtx.arc(wx + b.ox, wy + b.oy, b.r, 0, Math.PI * 2);
      rCtx.fill();
    }
  });
}

function makeTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = DEFAULT_ANISOTROPY;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function cloneTextureWithRepeat(
  base: THREE.CanvasTexture,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const cloned = base.clone();
  cloned.source = base.source;
  cloned.image = base.image;
  cloned.colorSpace = base.colorSpace;
  cloned.wrapS = THREE.RepeatWrapping;
  cloned.wrapT = THREE.RepeatWrapping;
  cloned.minFilter = THREE.LinearMipmapLinearFilter;
  cloned.magFilter = THREE.LinearFilter;
  cloned.generateMipmaps = true;
  cloned.anisotropy = DEFAULT_ANISOTROPY;
  cloned.repeat.set(repeatX, repeatY);
  cloned.needsUpdate = true;
  return cloned;
}

// ---------------------------------------------------------------------------
// Hand-painted Ravenswatch-style PBR texture generators (512x512, seamless)
// ---------------------------------------------------------------------------

/**
 * Large hand-sculpted rounded/polygonal medieval cobblestones with WIDE, DEEP
 * inky-indigo mortar crevices, warm-vs-cool stone variation & crisp bevel rims.
 */
function buildCobble(): RawTextureMaps {
  const rng = mulberry32(1101);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  // Wide deep inky-indigo mortar bed
  cCtx.fillStyle = INK_CSS;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.06);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.95);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle painted indigo-slate wash inside mortar seams so cavities feel rich
  paintGouacheWashes(
    cCtx,
    rng,
    28,
    40,
    90,
    14,
    28,
    0,
    Math.PI,
    [
      [22, 26, 40],
      [18, 22, 34],
      [24, 34, 36],
    ],
    0.35,
    0.55
  );

  const rows = 5;
  const rowH = TEX_SIZE / rows;
  const mortar = 11.5;

  // Palette mixes warm weathered ochre/taupe stones with cool moonlight slate-blue/indigo
  const stonePalettes: ReadonlyArray<[number, number, number]> = [
    [126, 108, 86], // warm weathered taupe
    [138, 114, 82], // warm ochre sandstone
    [88, 100, 126], // cool moonlight slate-blue
    [76, 86, 114], // deep indigo-slate
    [102, 98, 116], // dusty violet-granite
    [98, 104, 114], // neutral silver-slate
  ];

  for (let row = 0; row < rows; row++) {
    const cols = row % 2 === 0 ? 4 : 5;
    const xOffset = (row % 2) * (TEX_SIZE / (cols * 2)) + (rng() - 0.5) * 14;

    const weights: number[] = [];
    let wSum = 0;
    for (let c = 0; c < cols; c++) {
      const wt = 0.8 + rng() * 0.44;
      weights.push(wt);
      wSum += wt;
    }

    let cursorX = xOffset;
    for (let c = 0; c < cols; c++) {
      const w = ((weights[c] ?? 1) / wSum) * TEX_SIZE;
      const sx = cursorX + mortar * 0.5;
      const sy = row * rowH + mortar * 0.5 + (rng() - 0.5) * 3.0;
      const sw = w - mortar;
      const sh = rowH - mortar;
      const bevelR = 16 + rng() * 10;

      const base = stonePalettes[Math.floor(rng() * stonePalettes.length)] ?? [96, 102, 118];
      const lum = (rng() - 0.5) * 20;
      const r = base[0] + lum;
      const g = base[1] + lum * 0.95;
      const b = base[2] + lum * 0.9;
      const stoneSeed = Math.floor(rng() * 100000);
      const roughVal = 0.56 + rng() * 0.16;
      const plateauH = 0.80 + (rng() - 0.5) * 0.12;

      for (const ox of [-TEX_SIZE, 0, TEX_SIZE]) {
        const dx = sx + ox;
        if (dx + sw < -16 || dx > TEX_SIZE + 16) continue;
        for (const oy of [-TEX_SIZE, 0, TEX_SIZE]) {
          const dy = sy + oy;
          if (dy + sh < -16 || dy > TEX_SIZE + 16) continue;

          // Deep sculpted bevel skirt in color & height
          const sr1 = mulberry32(stoneSeed);
          traceSculptedStone(cCtx, dx, dy, sw, sh, bevelR, sr1);
          cCtx.save();
          cCtx.clip();
          const prng = mulberry32(stoneSeed + 77);
          paintStonePlanes(cCtx, dx, dy, sw, sh, r, g, b, prng);
          paintChiseledBevelRim(
            cCtx,
            dx,
            dy,
            sw,
            sh,
            bevelR,
            stoneSeed,
            rgbStr(r + 48, g + 48, b + 54, 0.44),
            'rgba(14,16,26,0.52)',
            5.0
          );
          cCtx.restore();

          // Bold hand-inked bevel contour
          const srInk = mulberry32(stoneSeed);
          traceSculptedStone(cCtx, dx, dy, sw, sh, bevelR, srInk);
          cCtx.strokeStyle = 'rgba(14,16,26,0.92)';
          cCtx.lineWidth = 3.2;
          cCtx.stroke();

          // Smooth inner stone rim highlight (top-left stroke)
          const srHi = mulberry32(stoneSeed);
          traceSculptedStone(cCtx, dx + 2.4, dy + 2.4, sw - 4.8, sh - 4.8, Math.max(8, bevelR - 2), srHi);
          cCtx.strokeStyle = rgbStr(r + 56, g + 54, b + 60, 0.28);
          cCtx.lineWidth = 1.6;
          cCtx.stroke();

          // Smooth domed-plateau height: sharp beveled drop into deep mortar, calm interior!
          const srH = mulberry32(stoneSeed);
          traceSculptedStone(hCtx, dx, dy, sw, sh, bevelR, srH);
          hCtx.fillStyle = grayStr(plateauH);
          hCtx.fill();
          hCtx.strokeStyle = grayStr(0.36);
          hCtx.lineWidth = 11;
          hCtx.stroke();
          hCtx.strokeStyle = grayStr(0.18);
          hCtx.lineWidth = 5;
          hCtx.stroke();

          // Worn smooth stone roughness
          const srR = mulberry32(stoneSeed);
          traceSculptedStone(rCtx, dx, dy, sw, sh, bevelR, srR);
          rCtx.fillStyle = grayStr(roughVal);
          rCtx.fill();
        }
      }

      // Sparse nocturnal emerald-jade moss tucked into mortar corners
      if (rng() < 0.36) {
        const mx = wrapMod(sx + rng() * sw, TEX_SIZE);
        const my = wrapMod(sy + (rng() < 0.5 ? -2 : sh + 2), TEX_SIZE);
        paintMossCluster(cCtx, rCtx, mx, my, 9 + rng() * 9, rng);
      }

      cursorX += w;
    }
  }

  // Hand-inked occasional hairline cracks
  for (let i = 0; i < 6; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      7 + Math.floor(rng() * 6),
      8.5,
      rng() * Math.PI * 2,
      2.0,
      cCtx,
      hCtx,
      rCtx
    );
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.36);
  return { color: cCan, height, rough: rCan, normalStrength: 3.4 };
}

/**
 * Large gothic sculpted dungeon slate flagstones (stone & mossy variant).
 * Wide deep inky-indigo cavities, crisp bright bevel highlights, silky interiors.
 */
function buildDungeonStone(mossy: boolean): RawTextureMaps {
  const rng = mulberry32(mossy ? 2505 : 2404);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  // Wide deep inky-indigo cavity background
  cCtx.fillStyle = INK_CSS;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.06);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.94);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 3;
  const rowH = TEX_SIZE / rows;
  const gap = 10.5;

  const palettes: ReadonlyArray<[number, number, number]> = mossy
    ? [
        [54, 68, 84],
        [48, 62, 76],
        [62, 72, 82],
        [52, 60, 78],
      ]
    : [
        [68, 80, 108], // cool moonlight slate-indigo
        [78, 88, 114], // slate-blue
        [94, 86, 82], // warm weathered ash-taupe accent
        [62, 72, 96], // deep gothic slate
      ];

  for (let row = 0; row < rows; row++) {
    const cols = row % 2 === 0 ? 3 : 2;
    const xOff = (row % 2) * 116;
    const weights: number[] = [];
    let wSum = 0;
    for (let c = 0; c < cols; c++) {
      const wt = 0.86 + rng() * 0.30;
      weights.push(wt);
      wSum += wt;
    }

    let cx = xOff;
    for (let c = 0; c < cols; c++) {
      const w = ((weights[c] ?? 1) / wSum) * TEX_SIZE;
      const sx = cx + gap * 0.5;
      const sy = row * rowH + gap * 0.5;
      const sw = w - gap;
      const sh = rowH - gap;
      const pal = palettes[Math.floor(rng() * palettes.length)] ?? [72, 82, 108];
      const shift = (rng() - 0.5) * 16;
      const r = pal[0] + shift;
      const g = pal[1] + shift;
      const b = pal[2] + shift;
      const seed = Math.floor(rng() * 99999);
      const dampBase = mossy ? 0.38 + rng() * 0.24 : 0.52 + rng() * 0.22;
      const slabH = 0.82 + (rng() - 0.5) * 0.08;

      for (const ox of [-TEX_SIZE, 0, TEX_SIZE]) {
        const dx = sx + ox;
        if (dx + sw < -12 || dx > TEX_SIZE + 12) continue;
        for (const oy of [-TEX_SIZE, 0, TEX_SIZE]) {
          const dy = sy + oy;
          if (dy + sh < -12 || dy > TEX_SIZE + 12) continue;

          const sr1 = mulberry32(seed);
          traceSculptedStone(cCtx, dx, dy, sw, sh, 10, sr1);
          cCtx.save();
          cCtx.clip();
          const prng = mulberry32(seed + 41);
          paintStonePlanes(cCtx, dx, dy, sw, sh, r, g, b, prng);

          // Crisp painted bevel light edge & cool shadow edge
          paintChiseledBevelRim(
            cCtx,
            dx,
            dy,
            sw,
            sh,
            10,
            seed,
            rgbStr(r + 52, g + 56, b + 66, 0.40),
            'rgba(14,16,26,0.56)',
            6.5
          );
          cCtx.restore();

          // Bold hand-inked outer groove
          const srInk = mulberry32(seed);
          traceSculptedStone(cCtx, dx, dy, sw, sh, 10, srInk);
          cCtx.strokeStyle = INK_CSS;
          cCtx.lineWidth = 3.4;
          cCtx.stroke();

          // Crisp bevel height profile (flat smooth interior for clean torchlight sheen!)
          const srH = mulberry32(seed);
          traceSculptedStone(hCtx, dx, dy, sw, sh, 10, srH);
          hCtx.fillStyle = grayStr(slabH);
          hCtx.fill();
          hCtx.strokeStyle = grayStr(0.32);
          hCtx.lineWidth = 10;
          hCtx.stroke();

          const srR = mulberry32(seed);
          traceSculptedStone(rCtx, dx, dy, sw, sh, 10, srR);
          rCtx.fillStyle = grayStr(dampBase);
          rCtx.fill();
        }
      }

      if (mossy) {
        // Rich creeping nocturnal moss clusters along seams & corners
        const clusters = 3 + Math.floor(rng() * 2);
        for (let m = 0; m < clusters; m++) {
          const edge = rng() < 0.5;
          const mx = wrapMod(edge ? sx + rng() * sw : sx + (rng() < 0.5 ? 2 : sw - 2), TEX_SIZE);
          const my = wrapMod(edge ? sy + (rng() < 0.5 ? 2 : sh - 2) : sy + rng() * sh, TEX_SIZE);
          paintMossCluster(cCtx, rCtx, mx, my, 18 + rng() * 22, rng);
        }
      }

      cx += w;
    }
  }

  // Broad painterly damp sheen pools (zero sandpaper static!)
  const nMacro = createPeriodicFbm(3, 3, 3, mossy ? 2521 : 2423, 0.5);
  const rImg = rCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const rd = rImg.data;
  const cImg = cCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  for (let i = 0; i < TEX_PIXELS; i++) {
    const nm = nMacro[i] ?? 0.5;
    const pool = smoothRange(0.58, 0.78, nm);
    if (pool > 0.01) {
      const o = i * 4;
      const curR = (rd[o] ?? 180) / 255;
      const nextR = lerp(curR, mossy ? 0.28 : 0.34, pool * 0.65);
      const rv = clamp255(nextR * 255);
      rd[o] = rv;
      rd[o + 1] = rv;
      rd[o + 2] = rv;
      cd[o] = clamp255((cd[o] ?? 0) * (1 - pool * 0.14));
      cd[o + 1] = clamp255((cd[o + 1] ?? 0) * (1 - pool * 0.12));
      cd[o + 2] = clamp255((cd[o + 2] ?? 0) * (1 - pool * 0.06));
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Sparse hand-inked gothic fracture cracks
  const crackCount = mossy ? 6 : 8;
  for (let i = 0; i < crackCount; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      8 + Math.floor(rng() * 8),
      10,
      rng() * Math.PI * 2,
      2.2,
      cCtx,
      hCtx,
      rCtx
    );
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.38);
  return { color: cCan, height, rough: rCan, normalStrength: 3.1 };
}

/**
 * Heavy gothic cut-stone ashlar masonry with wide dark recessed mortar grooves,
 * crisp bright upper bevel highlights, diagonal chisel planes & moss/soot washes.
 */
function buildWall(): RawTextureMaps {
  const rng = mulberry32(2707);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  // Deep inky-indigo mortar bed
  cCtx.fillStyle = INK_CSS;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.08);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.94);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 5 bold tall gothic ashlar courses summing cleanly to 512
  const courseHeights = [108, 96, 106, 98, 104];
  const mortar = 9.5;
  let ry = 0;

  const blockPalettes: ReadonlyArray<[number, number, number]> = [
    [82, 92, 114], // cool gothic slate-blue
    [72, 80, 102], // deep indigo ashlar
    [102, 92, 84], // weathered warm limestone-taupe
    [86, 86, 100], // charcoal-lavender stone
  ];

  for (let row = 0; row < courseHeights.length; row++) {
    const ch = courseHeights[row] ?? 102;
    const cols = row % 2 === 0 ? 4 : 3;
    const xOff = (row % 2) * 76 + (rng() - 0.5) * 14;
    const weights: number[] = [];
    let wSum = 0;
    for (let c = 0; c < cols; c++) {
      const wt = 0.78 + rng() * 0.44;
      weights.push(wt);
      wSum += wt;
    }

    let cx = xOff;
    for (let c = 0; c < cols; c++) {
      const bw = ((weights[c] ?? 1) / wSum) * TEX_SIZE;
      const sx = cx + mortar * 0.5;
      const sy = ry + mortar * 0.5;
      const sw = bw - mortar;
      const sh = ch - mortar;

      const pal = blockPalettes[Math.floor(rng() * blockPalettes.length)] ?? [80, 90, 110];
      const shift = (rng() - 0.5) * 18;
      const r = pal[0] + shift;
      const g = pal[1] + shift;
      const b = pal[2] + shift;
      const seed = Math.floor(rng() * 99999);
      const rough = 0.64 + rng() * 0.16;
      const blockH = 0.80 + (rng() - 0.5) * 0.12;

      for (const ox of [-TEX_SIZE, 0, TEX_SIZE]) {
        const dx = sx + ox;
        if (dx + sw < -12 || dx > TEX_SIZE + 12) continue;

        const sr1 = mulberry32(seed);
        traceSculptedStone(cCtx, dx, sy, sw, sh, 7, sr1);
        cCtx.save();
        cCtx.clip();

        const prng = mulberry32(seed + 19);
        paintStonePlanes(cCtx, dx, sy, sw, sh, r, g, b, prng);

        // Bold crisp chiseled upper bevel highlight (reads super clearly on dungeon walls!)
        const topGrad = cCtx.createLinearGradient(dx, sy, dx, sy + 18);
        topGrad.addColorStop(0, rgbStr(r + 62, g + 64, b + 72, 0.55));
        topGrad.addColorStop(1, rgbStr(r + 62, g + 64, b + 72, 0));
        cCtx.fillStyle = topGrad;
        cCtx.fillRect(dx - 4, sy - 4, sw + 8, 22);

        // Deep lower overhang shadow
        const botGrad = cCtx.createLinearGradient(dx, sy + sh - 18, dx, sy + sh);
        botGrad.addColorStop(0, 'rgba(14,16,26,0)');
        botGrad.addColorStop(1, 'rgba(14,16,26,0.58)');
        cCtx.fillStyle = botGrad;
        cCtx.fillRect(dx - 4, sy + sh - 20, sw + 8, 26);

        cCtx.restore();

        // Hand-inked crisp mortar border
        const srInk = mulberry32(seed);
        traceSculptedStone(cCtx, dx, sy, sw, sh, 7, srInk);
        cCtx.strokeStyle = INK_CSS;
        cCtx.lineWidth = 3.2;
        cCtx.stroke();

        // Clean stepped bevel height profile
        const srH = mulberry32(seed);
        traceSculptedStone(hCtx, dx, sy, sw, sh, 7, srH);
        hCtx.fillStyle = grayStr(blockH);
        hCtx.fill();
        hCtx.strokeStyle = grayStr(0.32);
        hCtx.lineWidth = 9;
        hCtx.stroke();

        const srR = mulberry32(seed);
        traceSculptedStone(rCtx, dx, sy, sw, sh, 7, srR);
        rCtx.fillStyle = grayStr(rough);
        rCtx.fill();
      }
      cx += bw;
    }
    ry += ch;
  }

  // Soft periodic moss/damp wash along lower half + charcoal-indigo soot wash along upper half
  const sootGrad = cCtx.createLinearGradient(0, 0, 0, TEX_SIZE);
  sootGrad.addColorStop(0, 'rgba(14,16,26,0.34)');
  sootGrad.addColorStop(0.28, 'rgba(14,16,26,0)');
  sootGrad.addColorStop(0.66, 'rgba(16,44,38,0)');
  sootGrad.addColorStop(0.90, 'rgba(16,48,40,0.28)');
  sootGrad.addColorStop(1, 'rgba(14,16,26,0.34)');
  cCtx.fillStyle = sootGrad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Sparse moss accents clinging inside mortar joints
  for (let i = 0; i < 8; i++) {
    paintMossCluster(cCtx, rCtx, rng() * TEX_SIZE, rng() * TEX_SIZE, 12 + rng() * 14, rng);
  }

  // Bold hand-inked cracks
  for (let i = 0; i < 6; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      7 + Math.floor(rng() * 7),
      9.5,
      rng() * Math.PI * 2,
      2.1,
      cCtx,
      hCtx,
      rCtx
    );
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.36);
  return { color: cCan, height, rough: rCan, normalStrength: 3.5 };
}

/**
 * Heavy gothic rough-hewn capstone slate for cutaway wall tops.
 * Oversized charcoal-indigo slabs with crisp painted silver-slate rims.
 */
function buildWallTop(): RawTextureMaps {
  const rng = mulberry32(2808);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  cCtx.fillStyle = 'rgb(12,13,22)';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.08);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.92);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 3;
  const rowH = TEX_SIZE / rows;
  const gap = 11;

  for (let row = 0; row < rows; row++) {
    const cols = row % 2 === 0 ? 3 : 2;
    const xOff = (row % 2) * 90;
    const colW = TEX_SIZE / cols;

    for (let c = 0; c < cols; c++) {
      const sx = xOff + c * colW + gap * 0.5;
      const sy = row * rowH + gap * 0.5;
      const sw = colW - gap;
      const sh = rowH - gap;
      const seed = Math.floor(rng() * 99999);
      const base = 42 + rng() * 16;
      const r = base;
      const g = base + 3;
      const b = base + 14;
      const slabH = 0.78 + (rng() - 0.5) * 0.10;

      for (const ox of [-TEX_SIZE, 0, TEX_SIZE]) {
        const dx = sx + ox;
        if (dx + sw < -12 || dx > TEX_SIZE + 12) continue;

        const sr1 = mulberry32(seed);
        traceSculptedStone(cCtx, dx, sy, sw, sh, 9, sr1);
        cCtx.save();
        cCtx.clip();
        const prng = mulberry32(seed + 13);
        paintStonePlanes(cCtx, dx, sy, sw, sh, r, g, b, prng);
        paintChiseledBevelRim(
          cCtx,
          dx,
          sy,
          sw,
          sh,
          9,
          seed,
          'rgba(116,130,162,0.44)',
          'rgba(10,12,20,0.62)',
          6.0
        );
        cCtx.restore();

        const srInk = mulberry32(seed);
        traceSculptedStone(cCtx, dx, sy, sw, sh, 9, srInk);
        cCtx.strokeStyle = 'rgb(12,13,22)';
        cCtx.lineWidth = 3.6;
        cCtx.stroke();

        const srH = mulberry32(seed);
        traceSculptedStone(hCtx, dx, sy, sw, sh, 9, srH);
        hCtx.fillStyle = grayStr(slabH);
        hCtx.fill();
        hCtx.strokeStyle = grayStr(0.28);
        hCtx.lineWidth = 10;
        hCtx.stroke();

        const srR = mulberry32(seed);
        traceSculptedStone(rCtx, dx, sy, sw, sh, 9, srR);
        rCtx.fillStyle = grayStr(0.76 + (rng() - 0.5) * 0.1);
        rCtx.fill();
      }
    }
  }

  for (let i = 0; i < 5; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      7,
      10,
      rng() * Math.PI * 2,
      2.3,
      cCtx,
      hCtx,
      rCtx,
      'rgba(128,140,172,0.22)'
    );
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.36);
  return { color: cCan, height, rough: rCan, normalStrength: 3.4 };
}

/**
 * Rich nocturnal dark-fantasy meadow grass: sweeping gouache brush washes &
 * grouped emerald, forest-jade, and deep midnight-teal blade tufts (zero neon/dots!).
 */
function buildGrass(): RawTextureMaps {
  const rng = mulberry32(2303);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const nMacro = createPeriodicFbm(3, 3, 3, 2307, 0.52);

  // Deep midnight-teal & forest-jade ground wash
  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  for (let i = 0; i < TEX_PIXELS; i++) {
    const nm = nMacro[i] ?? 0.5;
    const o = i * 4;
    cd[o] = clamp255(lerp(13, 28, nm));
    cd[o + 1] = clamp255(lerp(30, 58, nm));
    cd[o + 2] = clamp255(lerp(32, 46, nm));
    cd[o + 3] = 255;

    const hv = clamp255((0.28 + nm * 0.22) * 255);
    hd[o] = hv;
    hd[o + 1] = hv;
    hd[o + 2] = hv;
    hd[o + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.fillStyle = grayStr(0.84);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Broad sweeping gouache shadow & jade patches
  paintGouacheWashes(
    cCtx,
    rng,
    95,
    46,
    98,
    20,
    38,
    -Math.PI * 0.44,
    0.7,
    [
      [14, 34, 38], // deep midnight-teal
      [20, 52, 44], // forest-jade
      [28, 66, 50], // dark emerald
      [38, 76, 56], // muted woodland sage
    ],
    0.45,
    0.72,
    hCtx,
    0.48
  );

  // Grouped hand-painted sweeping grass tufts (bold tapered clusters!)
  const tufts = 90;
  for (let t = 0; t < tufts; t++) {
    const tx = rng() * TEX_SIZE;
    const ty = rng() * TEX_SIZE;
    const blades = 4 + Math.floor(rng() * 4);
    const tint = rng();
    const spec: Array<{ dx: number; len: number; tilt: number; bend: number; w: number; shade: number }> = [];
    for (let b = 0; b < blades; b++) {
      spec.push({
        dx: (b - (blades - 1) * 0.5) * (4.5 + rng() * 3.0),
        len: 18 + rng() * 20,
        tilt: (b / Math.max(1, blades - 1) - 0.5) * 0.95 + (rng() - 0.5) * 0.25,
        bend: (rng() - 0.5) * 14,
        w: 3.2 + rng() * 2.4,
        shade: b / blades,
      });
    }

    wrapAt(tx, ty, 44, (wx, wy) => {
      // Soft dark teal base shadow grounding the tuft
      cCtx.fillStyle = 'rgba(10,20,26,0.44)';
      cCtx.beginPath();
      cCtx.ellipse(wx, wy + 2, 16, 7, 0, 0, Math.PI * 2);
      cCtx.fill();

      for (const bl of spec) {
        const bx = wx + bl.dx;
        const ex = bx + Math.sin(bl.tilt) * bl.len + bl.bend * 0.5;
        const ey = wy - Math.cos(bl.tilt) * bl.len;
        const cx = bx + Math.sin(bl.tilt) * bl.len * 0.45;
        const cy = wy - Math.cos(bl.tilt) * bl.len * 0.55;

        const r = lerp(tint < 0.45 ? 18 : 28, tint < 0.45 ? 48 : 66, bl.shade);
        const g = lerp(tint < 0.45 ? 54 : 62, tint < 0.45 ? 96 : 114, bl.shade);
        const b = lerp(tint < 0.45 ? 50 : 44, tint < 0.45 ? 82 : 76, bl.shade);

        cCtx.strokeStyle = rgbStr(r, g, b, 0.92);
        cCtx.lineWidth = bl.w;
        cCtx.lineCap = 'round';
        cCtx.beginPath();
        cCtx.moveTo(bx, wy);
        cCtx.quadraticCurveTo(cx, cy, ex, ey);
        cCtx.stroke();

        // Subtle cool moonlit edge stroke on upper tip
        if (bl.shade > 0.65) {
          cCtx.strokeStyle = rgbStr(r + 22, g + 28, b + 20, 0.55);
          cCtx.lineWidth = bl.w * 0.45;
          cCtx.beginPath();
          cCtx.moveTo(cx, cy);
          cCtx.lineTo(ex, ey);
          cCtx.stroke();
        }

        hCtx.strokeStyle = grayStr(0.54 + bl.shade * 0.34, 0.85);
        hCtx.lineWidth = bl.w + 1.0;
        hCtx.lineCap = 'round';
        hCtx.beginPath();
        hCtx.moveTo(bx, wy);
        hCtx.quadraticCurveTo(cx, cy, ex, ey);
        hCtx.stroke();
      }
    });
  }

  const height = smoothHeightField(readRedToHeight(hCan), 3);
  applyInkyCavityAO(cCan, height, 0.24);
  return { color: cCan, height, rough: rCan, normalStrength: 2.1 };
}

/**
 * Hand-painted warm umber, burnt-sienna, and cool slate-earth dirt path
 * with soft sweeping wheel-rut brush streaks and sparse smooth painted stones.
 */
function buildDirt(): RawTextureMaps {
  const rng = mulberry32(2202);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();

  const nMacro = createPeriodicFbm(3, 3, 3, 2211, 0.52);

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const rd = rImg.data;
  const hd = hImg.data;

  const twoPi = Math.PI * 2;
  for (let y = 0; y < TEX_SIZE; y++) {
    const t = (y / TEX_SIZE) * twoPi;
    const meander = Math.sin(t) * 16 + Math.sin(t * 2 + 0.9) * 5;
    const track1 = 152 + meander;
    const track2 = 360 + meander;
    const row = y * TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = row + x;
      const nm = nMacro[idx] ?? 0.5;
      const dTrack = Math.min(Math.abs(x - track1), Math.abs(x - track2));
      const rut = Math.exp(-(dTrack * dTrack) / (2 * 26 * 26));
      const shoulder = Math.exp(-((dTrack - 38) * (dTrack - 38)) / (2 * 18 * 18)) * 0.5;

      // Warm umber / burnt-sienna blended with cool slate-earth shadows
      let r = lerp(70, 122, nm);
      let g = lerp(52, 84, nm);
      let b = lerp(46, 62, nm);

      // Cool damp slate-brown inside wheel ruts
      r = lerp(r, 46, rut * 0.55) + shoulder * 14;
      g = lerp(g, 42, rut * 0.52) + shoulder * 9;
      b = lerp(b, 50, rut * 0.42) + shoulder * 6;

      const h = clamp01(0.5 + (nm - 0.5) * 0.20 - rut * 0.22 + shoulder * 0.12);
      const rough = clamp01(lerp(0.84, 0.46, rut * 0.8));

      const o = idx * 4;
      cd[o] = clamp255(r);
      cd[o + 1] = clamp255(g);
      cd[o + 2] = clamp255(b);
      cd[o + 3] = 255;

      const rv = clamp255(rough * 255);
      rd[o] = rv;
      rd[o + 1] = rv;
      rd[o + 2] = rv;
      rd[o + 3] = 255;

      const hv = clamp255(h * 255);
      hd[o] = hv;
      hd[o + 1] = hv;
      hd[o + 2] = hv;
      hd[o + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);

  // Broad directional gouache earth washes & soft wheel-rut brush streaks
  paintGouacheWashes(
    cCtx,
    rng,
    80,
    56,
    130,
    14,
    30,
    Math.PI * 0.5,
    0.45,
    [
      [118, 76, 52], // burnt sienna
      [96, 68, 48], // warm umber
      [66, 58, 64], // cool slate earth
      [134, 102, 70], // warm ochre dust
    ],
    0.18,
    0.36,
    hCtx,
    0.55
  );

  // Sparse smooth hand-painted stones (instead of noisy pebble static!)
  for (let i = 0; i < 30; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const rx = 5 + rng() * 10;
    const ry = rx * (0.62 + rng() * 0.32);
    const rot = rng() * Math.PI;
    const warm = rng() < 0.5;
    const baseR = warm ? 128 + rng() * 24 : 88 + rng() * 22;
    const baseG = warm ? 108 + rng() * 20 : 94 + rng() * 20;
    const baseB = warm ? 86 + rng() * 16 : 112 + rng() * 22;

    wrapAt(px, py, rx + 6, (wx, wy) => {
      cCtx.save();
      cCtx.translate(wx, wy);
      cCtx.rotate(rot);

      // Soft inky contact shadow
      cCtx.fillStyle = 'rgba(18,16,24,0.52)';
      cCtx.beginPath();
      cCtx.ellipse(1.6, 2.2, rx * 1.08, ry * 1.08, 0, 0, Math.PI * 2);
      cCtx.fill();

      // Smooth painted stone body
      const pg = cCtx.createLinearGradient(-rx, -ry, rx, ry);
      pg.addColorStop(0, rgbStr(baseR + 28, baseG + 26, baseB + 26));
      pg.addColorStop(0.65, rgbStr(baseR, baseG, baseB));
      pg.addColorStop(1, rgbStr(baseR - 32, baseG - 30, baseB - 28));
      cCtx.fillStyle = pg;
      cCtx.beginPath();
      cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      cCtx.fill();

      cCtx.strokeStyle = 'rgba(14,16,26,0.72)';
      cCtx.lineWidth = 1.6;
      cCtx.stroke();
      cCtx.restore();

      hCtx.save();
      hCtx.translate(wx, wy);
      hCtx.rotate(rot);
      hCtx.fillStyle = grayStr(0.78);
      hCtx.beginPath();
      hCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      hCtx.fill();
      hCtx.restore();

      rCtx.save();
      rCtx.translate(wx, wy);
      rCtx.rotate(rot);
      rCtx.fillStyle = grayStr(0.58);
      rCtx.beginPath();
      rCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      rCtx.fill();
      rCtx.restore();
    });
  }

  const height = smoothHeightField(readRedToHeight(hCan), 3);
  applyInkyCavityAO(cCan, height, 0.28);
  return { color: cCan, height, rough: rCan, normalStrength: 2.3 };
}

/**
 * Damp subterranean warren earth: smooth umber, burnt-sienna, and cool slate-earth
 * washes with bold inked beast claw scrapes & sparse sculpted stones.
 */
function buildWarren(): RawTextureMaps {
  const rng = mulberry32(2606);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const nMacro = createPeriodicFbm(3, 3, 3, 2609, 0.52);

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  for (let i = 0; i < TEX_PIXELS; i++) {
    const nm = nMacro[i] ?? 0.5;
    const wet = smoothRange(0.55, 0.78, nm);
    let r = lerp(54, 88, nm);
    let g = lerp(40, 62, nm);
    let b = lerp(42, 48, nm);

    // Cool nocturnal damp seepage in hollows
    r = lerp(r, 30, wet * 0.55);
    g = lerp(g, 42, wet * 0.40);
    b = lerp(b, 48, wet * 0.55);

    const h = clamp01(0.5 + (nm - 0.5) * 0.26 - wet * 0.18);
    const rough = lerp(0.86, 0.28, wet);

    const o = i * 4;
    cd[o] = clamp255(r);
    cd[o + 1] = clamp255(g);
    cd[o + 2] = clamp255(b);
    cd[o + 3] = 255;

    const hv = clamp255(h * 255);
    hd[o] = hv;
    hd[o + 1] = hv;
    hd[o + 2] = hv;
    hd[o + 3] = 255;

    const rv = clamp255(rough * 255);
    rd[o] = rv;
    rd[o + 1] = rv;
    rd[o + 2] = rv;
    rd[o + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  paintGouacheWashes(
    cCtx,
    rng,
    72,
    44,
    110,
    16,
    34,
    0,
    Math.PI,
    [
      [88, 52, 36], // burnt sienna mud
      [42, 38, 48], // cool slate-plum shadow
      [30, 54, 48], // deep teal-moss dampness
      [68, 50, 38], // warm umber
    ],
    0.22,
    0.42,
    hCtx,
    0.55
  );

  // Bold hand-inked parallel beast claw gouges with raised painted clay rims
  for (let i = 0; i < 10; i++) {
    const sx = rng() * TEX_SIZE;
    const sy = rng() * TEX_SIZE;
    const angle = rng() * Math.PI * 2;
    const len = 34 + rng() * 38;
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const claws = 3 + (rng() < 0.45 ? 1 : 0);
    const bends = Array.from({ length: claws }, () => (rng() - 0.5) * 12);

    wrapAt(sx, sy, len + 22, (wx, wy) => {
      for (let c = 0; c < claws; c++) {
        const off = (c - (claws - 1) * 0.5) * 7.2;
        const x0 = wx + nx * off;
        const y0 = wy + ny * off;
        const x1 = x0 + Math.cos(angle) * len;
        const y1 = y0 + Math.sin(angle) * len;
        const bend = bends[c] ?? 0;

        // Displaced mud rim highlight
        cCtx.strokeStyle = 'rgba(132,96,68,0.42)';
        cCtx.lineWidth = 6.2;
        cCtx.lineCap = 'round';
        cCtx.beginPath();
        cCtx.moveTo(x0, y0);
        cCtx.quadraticCurveTo((x0 + x1) * 0.5 + nx * bend, (y0 + y1) * 0.5 + ny * bend, x1, y1);
        cCtx.stroke();

        // Deep inky claw furrow
        cCtx.strokeStyle = 'rgba(14,16,26,0.88)';
        cCtx.lineWidth = 3.0;
        cCtx.stroke();

        hCtx.strokeStyle = grayStr(0.76, 0.5);
        hCtx.lineWidth = 6.5;
        hCtx.lineCap = 'round';
        hCtx.beginPath();
        hCtx.moveTo(x0, y0);
        hCtx.quadraticCurveTo((x0 + x1) * 0.5 + nx * bend, (y0 + y1) * 0.5 + ny * bend, x1, y1);
        hCtx.stroke();

        hCtx.strokeStyle = grayStr(0.10, 0.9);
        hCtx.lineWidth = 2.8;
        hCtx.stroke();
      }
    });
  }

  // Sparse smooth pebbles & a few stylized pale bone chips
  for (let i = 0; i < 24; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const rx = 4 + rng() * 7;
    const ry = rx * (0.55 + rng() * 0.3);
    const rot = rng() * Math.PI;
    const bone = rng() < 0.18;
    const col = bone ? 'rgb(168,156,136)' : 'rgb(78,72,78)';
    wrapAt(px, py, rx + 5, (wx, wy) => {
      cCtx.save();
      cCtx.translate(wx, wy);
      cCtx.rotate(rot);
      cCtx.fillStyle = col;
      cCtx.strokeStyle = 'rgba(14,16,26,0.75)';
      cCtx.lineWidth = 1.6;
      cCtx.beginPath();
      cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      cCtx.fill();
      cCtx.stroke();
      cCtx.restore();

      hCtx.save();
      hCtx.translate(wx, wy);
      hCtx.rotate(rot);
      hCtx.fillStyle = grayStr(0.78);
      hCtx.beginPath();
      hCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      hCtx.fill();
      hCtx.restore();
    });
  }

  const height = smoothHeightField(readRedToHeight(hCan), 3);
  applyInkyCavityAO(cCan, height, 0.34);
  return { color: cCan, height, rough: rCan, normalStrength: 2.8 };
}

/**
 * Hand-painted gothic weathered sandstone mural frieze (Levinenof hint)
 * with clean gouache sandstone planes and luminous gold/teal emissive filigree.
 */
function buildMural(): RawTextureMaps {
  const rng = mulberry32(2909);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();
  const { canvas: eCan, ctx: eCtx } = createCanvas();

  const bg = cCtx.createLinearGradient(0, 0, 0, TEX_SIZE);
  bg.addColorStop(0, '#464144');
  bg.addColorStop(0.2, '#756454');
  bg.addColorStop(0.5, '#86725b');
  bg.addColorStop(0.8, '#65564a');
  bg.addColorStop(1, '#39343b');
  cCtx.fillStyle = bg;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle broad painterly washes on the sandstone
  paintGouacheWashes(
    cCtx,
    rng,
    46,
    48,
    110,
    18,
    36,
    0,
    0.5,
    [
      [148, 126, 98],
      [92, 78, 66],
      [68, 68, 84],
    ],
    0.16,
    0.28
  );

  hCtx.fillStyle = grayStr(0.54);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.82);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  for (const py of [76, 436]) {
    cCtx.fillStyle = 'rgba(14,16,26,0.72)';
    cCtx.fillRect(0, py - 3, TEX_SIZE, 6);
    hCtx.fillStyle = grayStr(0.18);
    hCtx.fillRect(0, py - 4, TEX_SIZE, 8);
  }
  for (const px of [0, 256]) {
    cCtx.fillStyle = 'rgba(14,16,26,0.42)';
    cCtx.fillRect(px - 2, 76, 4, 360);
    hCtx.fillStyle = grayStr(0.30);
    hCtx.fillRect(px - 3, 76, 6, 360);
  }

  const drawBorderBand = (yTop: number, bandH: number) => {
    const cg = cCtx.createLinearGradient(0, yTop, 0, yTop + bandH);
    cg.addColorStop(0, '#a8926e');
    cg.addColorStop(0.5, '#786550');
    cg.addColorStop(1, '#3b3334');
    cCtx.fillStyle = cg;
    cCtx.fillRect(0, yTop, TEX_SIZE, bandH);

    hCtx.fillStyle = grayStr(0.78);
    hCtx.fillRect(0, yTop, TEX_SIZE, bandH);

    for (let x = 16; x < TEX_SIZE; x += 32) {
      const cy = yTop + bandH * 0.5;
      cCtx.strokeStyle = 'rgba(14,16,26,0.8)';
      cCtx.lineWidth = 2.4;
      cCtx.beginPath();
      cCtx.moveTo(x, cy - 12);
      cCtx.lineTo(x + 11, cy);
      cCtx.lineTo(x, cy + 12);
      cCtx.lineTo(x - 11, cy);
      cCtx.closePath();
      cCtx.stroke();

      cCtx.fillStyle = '#c4a66a';
      cCtx.beginPath();
      cCtx.arc(x, cy, 3.6, 0, Math.PI * 2);
      cCtx.fill();

      hCtx.strokeStyle = grayStr(0.24);
      hCtx.lineWidth = 3;
      hCtx.beginPath();
      hCtx.moveTo(x, cy - 12);
      hCtx.lineTo(x + 11, cy);
      hCtx.lineTo(x, cy + 12);
      hCtx.lineTo(x - 11, cy);
      hCtx.closePath();
      hCtx.stroke();

      hCtx.fillStyle = grayStr(0.92);
      hCtx.beginPath();
      hCtx.arc(x, cy, 4.0, 0, Math.PI * 2);
      hCtx.fill();

      if ((x / 32) % 2 === 0.5) {
        eCtx.fillStyle = 'rgba(255,214,120,0.72)';
        eCtx.beginPath();
        eCtx.arc(x, cy, 3.0, 0, Math.PI * 2);
        eCtx.fill();
      }
    }
  };
  drawBorderBand(24, 44);
  drawBorderBand(444, 44);

  for (const px of [0, 512]) {
    cCtx.fillStyle = '#685948';
    cCtx.fillRect(px - 22, 68, 44, 376);
    cCtx.strokeStyle = INK_CSS;
    cCtx.lineWidth = 2.6;
    cCtx.strokeRect(px - 20, 70, 40, 372);
    hCtx.fillStyle = grayStr(0.76);
    hCtx.fillRect(px - 22, 68, 44, 376);
    for (const flute of [-10, 0, 10]) {
      hCtx.fillStyle = grayStr(0.42);
      hCtx.fillRect(px + flute - 2, 82, 4, 348);
    }
  }

  const cx = 256;
  const cy = 258;
  cCtx.fillStyle = 'rgba(22,20,30,0.56)';
  cCtx.beginPath();
  cCtx.arc(cx, cy - 32, 118, Math.PI, 0, false);
  cCtx.lineTo(cx + 118, 424);
  cCtx.lineTo(cx - 118, 424);
  cCtx.closePath();
  cCtx.fill();

  hCtx.fillStyle = grayStr(0.28);
  hCtx.beginPath();
  hCtx.arc(cx, cy - 32, 118, Math.PI, 0, false);
  hCtx.lineTo(cx + 118, 424);
  hCtx.lineTo(cx - 118, 424);
  hCtx.closePath();
  hCtx.fill();

  const haloY = 204;
  for (const r of [98, 76, 56]) {
    cCtx.strokeStyle = '#c4a86e';
    cCtx.lineWidth = r === 98 ? 5.2 : 2.8;
    cCtx.beginPath();
    cCtx.arc(cx, haloY, r, 0, Math.PI * 2);
    cCtx.stroke();

    hCtx.strokeStyle = grayStr(0.86);
    hCtx.lineWidth = r === 98 ? 6 : 3.4;
    hCtx.beginPath();
    hCtx.arc(cx, haloY, r, 0, Math.PI * 2);
    hCtx.stroke();
  }

  eCtx.strokeStyle = '#ffd573';
  eCtx.lineWidth = 3.4;
  eCtx.beginPath();
  eCtx.arc(cx, haloY, 98, 0, Math.PI * 2);
  eCtx.stroke();

  eCtx.strokeStyle = 'rgba(98,238,228,0.92)';
  eCtx.lineWidth = 2.2;
  eCtx.beginPath();
  eCtx.arc(cx, haloY, 76, 0, Math.PI * 2);
  eCtx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
    const x0 = cx + Math.cos(a) * 58;
    const y0 = haloY + Math.sin(a) * 58;
    const x1 = cx + Math.cos(a) * 95;
    const y1 = haloY + Math.sin(a) * 95;
    cCtx.strokeStyle = 'rgba(206,178,116,0.9)';
    cCtx.lineWidth = i % 3 === 0 ? 3.6 : 1.8;
    cCtx.beginPath();
    cCtx.moveTo(x0, y0);
    cCtx.lineTo(x1, y1);
    cCtx.stroke();

    hCtx.strokeStyle = grayStr(0.88);
    hCtx.lineWidth = 3.0;
    hCtx.beginPath();
    hCtx.moveTo(x0, y0);
    hCtx.lineTo(x1, y1);
    hCtx.stroke();

    if (i % 2 === 0) {
      eCtx.strokeStyle = i % 4 === 0 ? 'rgba(255,222,128,0.92)' : 'rgba(92,232,222,0.80)';
      eCtx.lineWidth = 2.0;
      eCtx.beginPath();
      eCtx.moveTo(x0, y0);
      eCtx.lineTo(x1, y1);
      eCtx.stroke();
    }
  }

  for (const side of [-1, 1]) {
    cCtx.fillStyle = '#9e8868';
    cCtx.beginPath();
    cCtx.moveTo(cx + side * 20, 260);
    cCtx.quadraticCurveTo(cx + side * 94, 240, cx + side * 102, 316);
    cCtx.quadraticCurveTo(cx + side * 74, 344, cx + side * 66, 418);
    cCtx.lineTo(cx + side * 8, 418);
    cCtx.closePath();
    cCtx.fill();
    cCtx.strokeStyle = 'rgba(14,16,26,0.82)';
    cCtx.lineWidth = 2.6;
    cCtx.stroke();

    hCtx.fillStyle = grayStr(0.78);
    hCtx.beginPath();
    hCtx.moveTo(cx + side * 20, 260);
    hCtx.quadraticCurveTo(cx + side * 94, 240, cx + side * 102, 316);
    hCtx.quadraticCurveTo(cx + side * 74, 344, cx + side * 66, 418);
    hCtx.lineTo(cx + side * 8, 418);
    hCtx.closePath();
    hCtx.fill();

    eCtx.strokeStyle = 'rgba(92,224,214,0.72)';
    eCtx.lineWidth = 1.8;
    eCtx.beginPath();
    eCtx.moveTo(cx + side * 26, 266);
    eCtx.quadraticCurveTo(cx + side * 86, 250, cx + side * 93, 312);
    eCtx.stroke();

    for (let f = 0; f < 3; f++) {
      cCtx.strokeStyle = 'rgba(20,18,28,0.62)';
      cCtx.lineWidth = 2.2;
      cCtx.beginPath();
      cCtx.moveTo(cx + side * (16 + f * 16), 278 + f * 6);
      cCtx.quadraticCurveTo(cx + side * (28 + f * 18), 342, cx + side * (18 + f * 16), 412);
      cCtx.stroke();
    }
  }

  const drawHead = (ctx: CanvasRenderingContext2D, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx, 152);
    ctx.bezierCurveTo(cx + 36, 156, cx + 40, 214, cx + 32, 260);
    ctx.lineTo(cx - 32, 260);
    ctx.bezierCurveTo(cx - 40, 214, cx - 36, 156, cx, 152);
    ctx.closePath();
    ctx.fill();
  };
  drawHead(cCtx, '#a89474');
  cCtx.strokeStyle = 'rgba(14,16,26,0.75)';
  cCtx.lineWidth = 2.4;
  cCtx.stroke();
  drawHead(hCtx, grayStr(0.86));

  cCtx.fillStyle = '#c8b48e';
  cCtx.beginPath();
  cCtx.ellipse(cx, 206, 19, 25, 0, 0, Math.PI * 2);
  cCtx.fill();
  hCtx.fillStyle = grayStr(0.95);
  hCtx.beginPath();
  hCtx.ellipse(cx, 206, 19, 25, 0, 0, Math.PI * 2);
  hCtx.fill();

  for (const side of [-1, 1]) {
    eCtx.fillStyle = '#92fff4';
    eCtx.beginPath();
    eCtx.ellipse(cx + side * 7.5, 203, 3.8, 1.7, side * 0.14, 0, Math.PI * 2);
    eCtx.fill();
  }
  eCtx.strokeStyle = '#ffe28e';
  eCtx.lineWidth = 2.8;
  eCtx.beginPath();
  eCtx.arc(cx, 166, 12, 0.25, Math.PI - 0.25);
  eCtx.stroke();

  const diamond = (ctx: CanvasRenderingContext2D, r: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx, 314 - r * 1.45);
    ctx.lineTo(cx + r, 314);
    ctx.lineTo(cx, 314 + r * 1.45);
    ctx.lineTo(cx - r, 314);
    ctx.closePath();
    ctx.fill();
  };
  diamond(cCtx, 15, '#c8ac72');
  diamond(hCtx, 15, grayStr(0.98));
  diamond(eCtx, 10, '#6cf6ea');
  diamond(eCtx, 4.5, '#fff3c4');

  const stars: Array<[number, number, number]> = [
    [68, 134, 4.2], [96, 178, 2.8], [58, 232, 3.2], [88, 304, 3.8], [72, 372, 2.6],
    [444, 134, 4.2], [416, 178, 2.8], [454, 232, 3.2], [424, 304, 3.8], [440, 372, 2.6],
  ];
  eCtx.strokeStyle = 'rgba(255,212,118,0.32)';
  eCtx.lineWidth = 1.4;
  eCtx.beginPath();
  eCtx.moveTo(68, 134); eCtx.lineTo(96, 178); eCtx.lineTo(58, 232); eCtx.lineTo(88, 304); eCtx.lineTo(72, 372);
  eCtx.moveTo(444, 134); eCtx.lineTo(416, 178); eCtx.lineTo(454, 232); eCtx.lineTo(424, 304); eCtx.lineTo(440, 372);
  eCtx.stroke();

  for (const [sx, sy, sr] of stars) {
    cCtx.fillStyle = '#c8ae74';
    cCtx.beginPath();
    cCtx.arc(sx, sy, sr, 0, Math.PI * 2);
    cCtx.fill();
    hCtx.fillStyle = grayStr(0.9);
    hCtx.beginPath();
    hCtx.arc(sx, sy, sr, 0, Math.PI * 2);
    hCtx.fill();
    eCtx.fillStyle = sr > 3.5 ? '#ffe394' : '#7cf3e9';
    eCtx.beginPath();
    eCtx.arc(sx, sy, sr * 0.85, 0, Math.PI * 2);
    eCtx.fill();
  }

  rCtx.drawImage(eCan, 0, 0);
  const rImg = rCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const rd = rImg.data;
  for (let i = 0; i < TEX_PIXELS; i++) {
    const o = i * 4;
    const glow = Math.max(rd[o] ?? 0, rd[o + 1] ?? 0, rd[o + 2] ?? 0) / 255;
    const rv = clamp255(lerp(0.80, 0.28, glow) * 255);
    rd[o] = rv;
    rd[o + 1] = rv;
    rd[o + 2] = rv;
    rd[o + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);

  for (let i = 0; i < 6; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      8 + Math.floor(rng() * 7),
      9,
      rng() * Math.PI * 2,
      1.9,
      cCtx,
      hCtx,
      rCtx,
      'rgba(210,192,160,0.22)'
    );
  }

  const height = smoothHeightField(readRedToHeight(hCan), 1);
  applyInkyCavityAO(cCan, height, 0.30);
  return { color: cCan, height, rough: rCan, normalStrength: 3.2, emissive: eCan };
}

/**
 * Overlapping scalloped dark-slate & weathered burgundy-terracotta shingles
 * with bold dark row-underneath AO drop shadows and crisp painted lip highlights.
 */
function buildRoofTile(): RawTextureMaps {
  const rng = mulberry32(3009);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  cCtx.fillStyle = INK_CSS;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.10);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.82);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Bold 6x6 shingles for readable graphic-novel silhouettes
  const rows = 6;
  const cols = 6;
  const rowH = TEX_SIZE / rows;
  const tileW = TEX_SIZE / cols;
  const tileH = rowH * 1.28;

  const traceScallop = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h * 0.56);
    ctx.quadraticCurveTo(x + w * 0.5, y + h * 1.12, x, y + h * 0.56);
    ctx.closePath();
  };

  const palettes: ReadonlyArray<[number, number, number]> = [
    [118, 46, 42], // weathered burgundy-terracotta
    [102, 42, 46], // dark plum-russet
    [134, 58, 44], // warm clay-rust accent
    [54, 62, 82], // dark slate-indigo
    [66, 72, 92], // weathered moonlight slate
  ];

  for (let row = -1; row <= rows; row++) {
    const ry = row * rowH;
    const xOff = wrapMod(row, 2) === 1 ? tileW * 0.5 : 0;

    for (let col = -1; col <= cols; col++) {
      const rx = col * tileW + xOff;
      const keyR = wrapMod(row, rows);
      const keyC = wrapMod(col, cols);
      const h1 = hash2i(keyC, keyR, 3021);
      const h2 = hash2i(keyC, keyR, 3037);
      const pal = palettes[Math.floor(h1 * palettes.length)] ?? [112, 48, 44];
      const shift = (h2 - 0.5) * 18;
      const r = pal[0] + shift;
      const g = pal[1] + shift * 0.7;
      const b = pal[2] + shift * 0.6;
      const rough = 0.64 + (h2 - 0.5) * 0.16;

      // Bold dark inky row-underneath AO drop shadow
      traceScallop(cCtx, rx + 2, ry + 11, tileW - 3, tileH);
      cCtx.fillStyle = 'rgba(10,12,22,0.74)';
      cCtx.fill();

      // Main shingle body with smooth gouache top-to-bottom ramp
      traceScallop(cCtx, rx + 1.5, ry, tileW - 3, tileH);
      const tg = cCtx.createLinearGradient(rx, ry, rx, ry + tileH);
      tg.addColorStop(0, rgbStr(r - 30, g - 24, b - 18));
      tg.addColorStop(0.55, rgbStr(r, g, b));
      tg.addColorStop(0.88, rgbStr(r + 24, g + 18, b + 16));
      tg.addColorStop(1, rgbStr(r + 36, g + 26, b + 24));
      cCtx.fillStyle = tg;
      cCtx.fill();

      // Subtle painted center ridge wash
      cCtx.strokeStyle = rgbStr(r + 34, g + 26, b + 22, 0.24);
      cCtx.lineWidth = 4.5;
      cCtx.lineCap = 'round';
      cCtx.beginPath();
      cCtx.moveTo(rx + tileW * 0.5, ry + tileH * 0.22);
      cCtx.lineTo(rx + tileW * 0.5, ry + tileH * 0.74);
      cCtx.stroke();

      // Crisp painted lower-lip highlight rim
      cCtx.strokeStyle = rgbStr(r + 56, g + 44, b + 40, 0.55);
      cCtx.lineWidth = 2.6;
      cCtx.beginPath();
      cCtx.moveTo(rx + 6, ry + tileH * 0.57);
      cCtx.quadraticCurveTo(rx + tileW * 0.5, ry + tileH * 1.07, rx + tileW - 6, ry + tileH * 0.57);
      cCtx.stroke();

      // Bold hand-inked shingle contour
      traceScallop(cCtx, rx + 1.5, ry, tileW - 3, tileH);
      cCtx.strokeStyle = 'rgba(14,16,26,0.9)';
      cCtx.lineWidth = 3.0;
      cCtx.stroke();

      // Crisp overlapping wedge height profile
      traceScallop(hCtx, rx + 1.5, ry, tileW - 3, tileH);
      const hg = hCtx.createLinearGradient(rx, ry, rx, ry + tileH);
      hg.addColorStop(0, grayStr(0.24));
      hg.addColorStop(0.75, grayStr(0.84 + (h1 - 0.5) * 0.08));
      hg.addColorStop(1, grayStr(0.94));
      hCtx.fillStyle = hg;
      hCtx.fill();

      traceScallop(rCtx, rx + 1.5, ry, tileW - 3, tileH);
      rCtx.fillStyle = grayStr(rough);
      rCtx.fill();
    }
  }

  // Sparse nocturnal jade-moss dabs tucked along overhanging rows
  for (let i = 0; i < 10; i++) {
    paintMossCluster(cCtx, rCtx, rng() * TEX_SIZE, rng() * TEX_SIZE, 10 + rng() * 12, rng);
  }

  const height = smoothHeightField(readRedToHeight(hCan), 1);
  applyInkyCavityAO(cCan, height, 0.32);
  return { color: cCan, height, rough: rCan, normalStrength: 3.8 };
}

/**
 * Warm aged parchment-grey wattle-and-daub plaster with smooth gouache trowel
 * planes, soft vertical weathering washes & crisp hairline graphic cracks.
 */
function buildPlaster(): RawTextureMaps {
  const rng = mulberry32(3103);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const nMacro = createPeriodicFbm(3, 3, 3, 3109, 0.52);

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  for (let i = 0; i < TEX_PIXELS; i++) {
    const nm = nMacro[i] ?? 0.5;
    const stain = smoothRange(0.55, 0.85, nm);
    // Warm aged parchment-grey (muted medieval tone, never sterile pure white)
    const r = lerp(164, 198, nm) - stain * 18;
    const g = lerp(154, 186, nm) - stain * 20;
    const b = lerp(140, 166, nm) - stain * 14;

    const o = i * 4;
    cd[o] = clamp255(r);
    cd[o + 1] = clamp255(g);
    cd[o + 2] = clamp255(b);
    cd[o + 3] = 255;

    const hv = clamp255((0.46 + nm * 0.16) * 255);
    hd[o] = hv;
    hd[o + 1] = hv;
    hd[o + 2] = hv;
    hd[o + 3] = 255;

    const rv = clamp255((0.84 + stain * 0.08) * 255);
    rd[o] = rv;
    rd[o + 1] = rv;
    rd[o + 2] = rv;
    rd[o + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Broad painterly trowel gouache sweeps
  paintGouacheWashes(
    cCtx,
    rng,
    52,
    46,
    108,
    18,
    36,
    0,
    Math.PI,
    [
      [208, 196, 174],
      [152, 144, 134],
      [176, 162, 142],
    ],
    0.16,
    0.28,
    hCtx,
    0.58
  );

  // Soft vertical rainwater & timber weathering washes (seamless vertically via wrapAt)
  for (let i = 0; i < 12; i++) {
    const sx = rng() * TEX_SIZE;
    const sy = rng() * TEX_SIZE;
    const w = 18 + rng() * 34;
    const h = 120 + rng() * 160;
    const cool = rng() < 0.5;
    wrapAt(sx, sy + h * 0.5, h * 0.55 + w, (wx, wy) => {
      const wg = cCtx.createLinearGradient(wx, wy - h * 0.5, wx, wy + h * 0.5);
      const col = cool ? '88,88,104' : '112,92,72';
      wg.addColorStop(0, `rgba(${col},0)`);
      wg.addColorStop(0.28, `rgba(${col},0.22)`);
      wg.addColorStop(1, `rgba(${col},0)`);
      cCtx.fillStyle = wg;
      cCtx.fillRect(wx - w * 0.5, wy - h * 0.5, w, h);
    });
  }

  // Sparse crisp inked settlement cracks
  for (let i = 0; i < 5; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      8 + Math.floor(rng() * 8),
      9,
      Math.PI * 0.5 + (rng() - 0.5) * 1.2,
      1.7,
      cCtx,
      hCtx,
      rCtx,
      'rgba(222,212,192,0.34)'
    );
  }

  const height = smoothHeightField(readRedToHeight(hCan), 3);
  applyInkyCavityAO(cCan, height, 0.16);
  return { color: cCan, height, rough: rCan, normalStrength: 1.6 };
}

/**
 * Bold hand-painted oak timber planks with deep inky plank seams, sweeping
 * gouache wood-grain brush curves, oval knots & forged iron nail studs.
 */
function buildWood(dark: boolean): RawTextureMaps {
  const rng = mulberry32(dark ? 3303 : 3201);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  // 5 wide sturdy hand-painted planks
  const planks = 5;
  const plankH = TEX_SIZE / planks;

  cCtx.fillStyle = INK_CSS;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.10);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(dark ? 0.72 : 0.64);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  for (let p = 0; p < planks; p++) {
    const py = p * plankH;
    const joint = Math.floor(rng() * TEX_SIZE);
    const shift = (rng() - 0.5) * (dark ? 14 : 22);
    const baseR = (dark ? 62 : 128) + shift;
    const baseG = (dark ? 44 : 84) + shift * 0.7;
    const baseB = (dark ? 40 : 52) + shift * 0.45;
    const hasKnot = rng() < 0.75;
    const knotX = 76 + rng() * (TEX_SIZE - 152);
    const knotY = py + plankH * (0.34 + rng() * 0.32);

    // Plank interior
    cCtx.save();
    cCtx.beginPath();
    cCtx.rect(0, py + 3.5, TEX_SIZE, plankH - 7);
    cCtx.clip();

    const pg = cCtx.createLinearGradient(0, py, 0, py + plankH);
    pg.addColorStop(0, rgbStr(baseR + 22, baseG + 18, baseB + 14));
    pg.addColorStop(0.28, rgbStr(baseR + 4, baseG + 2, baseB));
    pg.addColorStop(0.84, rgbStr(baseR - 14, baseG - 12, baseB - 8));
    pg.addColorStop(1, rgbStr(baseR - 30, baseG - 26, baseB - 20));
    cCtx.fillStyle = pg;
    cCtx.fillRect(0, py, TEX_SIZE, plankH);

    // Sweeping hand-painted gouache wood-grain brush curves (seamless horizontally!)
    const curves = 7;
    for (let g = 0; g < curves; g++) {
      const cyBase = py + 12 + (g / (curves - 1)) * (plankH - 24);
      const amp = 3 + rng() * 5.5;
      const phase = rng() * Math.PI * 2;
      const freq = rng() < 0.5 ? 1 : 2;
      const light = rng() < 0.42;
      cCtx.strokeStyle = light
        ? rgbStr(baseR + 30, baseG + 24, baseB + 18, 0.34)
        : rgbStr(baseR - 34, baseG - 28, baseB - 22, 0.46);
      cCtx.lineWidth = light ? 4.5 + rng() * 3.5 : 3.2 + rng() * 3.0;
      cCtx.lineCap = 'round';
      cCtx.beginPath();
      for (let x = 0; x <= TEX_SIZE; x += 16) {
        const t = (x / TEX_SIZE) * Math.PI * 2 * freq;
        let y = cyBase + Math.sin(t + phase) * amp;
        if (hasKnot) {
          const dx = x - knotX;
          const push = Math.exp(-(dx * dx) / (2 * 44 * 44));
          y += (cyBase >= knotY ? 1 : -1) * push * 14;
        }
        if (x === 0) cCtx.moveTo(x, y);
        else cCtx.lineTo(x, y);
      }
      cCtx.stroke();

      hCtx.strokeStyle = grayStr(light ? 0.80 : 0.48, 0.55);
      hCtx.lineWidth = 4.0;
      hCtx.beginPath();
      for (let x = 0; x <= TEX_SIZE; x += 16) {
        const t = (x / TEX_SIZE) * Math.PI * 2 * freq;
        let y = cyBase + Math.sin(t + phase) * amp;
        if (hasKnot) {
          const dx = x - knotX;
          const push = Math.exp(-(dx * dx) / (2 * 44 * 44));
          y += (cyBase >= knotY ? 1 : -1) * push * 14;
        }
        if (x === 0) hCtx.moveTo(x, y);
        else hCtx.lineTo(x, y);
      }
      hCtx.stroke();
    }

    // Crisp hand-painted oval oak knot
    if (hasKnot) {
      cCtx.fillStyle = rgbStr(baseR - 36, baseG - 30, baseB - 22);
      cCtx.beginPath();
      cCtx.ellipse(knotX, knotY, 18, 9, 0.08, 0, Math.PI * 2);
      cCtx.fill();
      cCtx.strokeStyle = 'rgba(14,14,22,0.8)';
      cCtx.lineWidth = 2.0;
      cCtx.stroke();

      cCtx.strokeStyle = rgbStr(baseR + 26, baseG + 20, baseB + 14, 0.42);
      cCtx.lineWidth = 1.6;
      cCtx.beginPath();
      cCtx.ellipse(knotX, knotY, 11, 5, 0.08, 0, Math.PI * 2);
      cCtx.stroke();

      hCtx.fillStyle = grayStr(0.32);
      hCtx.beginPath();
      hCtx.ellipse(knotX, knotY, 16, 8, 0.08, 0, Math.PI * 2);
      hCtx.fill();
    }

    // Top bevel highlight strip along each plank
    cCtx.fillStyle = rgbStr(baseR + 48, baseG + 40, baseB + 32, dark ? 0.24 : 0.34);
    cCtx.fillRect(0, py + 3.5, TEX_SIZE, 4.5);

    cCtx.restore();

    // Plank height slab
    hCtx.fillStyle = grayStr(0.76 + (rng() - 0.5) * 0.08);
    hCtx.fillRect(0, py + 5, TEX_SIZE, plankH - 10);

    // Bold horizontal inky seam + staggered butt joint
    cCtx.fillStyle = INK_CSS;
    cCtx.fillRect(0, py - 3, TEX_SIZE, 6.5);
    hCtx.fillStyle = grayStr(0.08);
    hCtx.fillRect(0, py - 4, TEX_SIZE, 8);

    wrapAt(joint, py + plankH * 0.5, 24, (wx) => {
      cCtx.fillStyle = INK_CSS;
      cCtx.fillRect(wx - 2.6, py, 5.2, plankH);
      hCtx.fillStyle = grayStr(0.10);
      hCtx.fillRect(wx - 3.2, py, 6.4, plankH);

      // Forged iron nail studs flanking butt joint
      for (const sx of [-13, 13]) {
        for (const sy of [py + plankH * 0.28, py + plankH * 0.72]) {
          cCtx.fillStyle = 'rgba(14,14,22,0.58)';
          cCtx.beginPath();
          cCtx.arc(wx + sx, sy + 1, 5.2, 0, Math.PI * 2);
          cCtx.fill();

          cCtx.fillStyle = '#393c4a';
          cCtx.beginPath();
          cCtx.arc(wx + sx, sy, 3.8, 0, Math.PI * 2);
          cCtx.fill();
          cCtx.fillStyle = 'rgba(160,172,196,0.55)';
          cCtx.beginPath();
          cCtx.arc(wx + sx - 1.1, sy - 1.1, 1.4, 0, Math.PI * 2);
          cCtx.fill();

          hCtx.fillStyle = grayStr(0.95);
          hCtx.beginPath();
          hCtx.arc(wx + sx, sy, 4.0, 0, Math.PI * 2);
          hCtx.fill();

          rCtx.fillStyle = grayStr(0.32);
          rCtx.beginPath();
          rCtx.arc(wx + sx, sy, 4.0, 0, Math.PI * 2);
          rCtx.fill();
        }
      }
    });
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.30);
  return { color: cCan, height, rough: rCan, normalStrength: 2.8 };
}

/**
 * Hand-painted forged hammered iron: bold 7x7 hammer facets, crisp silver-blue
 * edge gleams & smooth painted rust washes (zero noisy speckle!).
 */
function buildIron(): RawTextureMaps {
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const vor = createPeriodicVoronoi(7, 7, 0.78, 3409);
  const nBrush = createPeriodicFbm(2, 2, 10, 3423, 0.5);
  const nRust = createPeriodicFbm(3, 4, 4, 3427, 0.5);

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  for (let i = 0; i < TEX_PIXELS; i++) {
    const f1 = vor.f1[i] ?? 0.5;
    const ed = vor.edge[i] ?? 0.2;
    const nb = nBrush[i] ?? 0.5;
    const nr = nRust[i] ?? 0.5;

    const dimple = Math.min(1, f1 * 1.4);
    const rim = 1 - smoothRange(0.0, 0.11, ed);
    const rustMask = smoothRange(0.68, 0.84, nr);

    let r = 64 + dimple * 18 + rim * 28 + (nb - 0.5) * 14;
    let g = 70 + dimple * 20 + rim * 30 + (nb - 0.5) * 14;
    let b = 86 + dimple * 24 + rim * 36 + (nb - 0.5) * 16;

    r = lerp(r, 118, rustMask * 0.72);
    g = lerp(g, 58, rustMask * 0.72);
    b = lerp(b, 38, rustMask * 0.72);

    const h = clamp01(0.45 + dimple * 0.36 + (nb - 0.5) * 0.06 - rustMask * 0.08);
    const rough = clamp01(lerp(0.30 + (1 - nb) * 0.10 - rim * 0.08, 0.84, rustMask));

    const o = i * 4;
    cd[o] = clamp255(r);
    cd[o + 1] = clamp255(g);
    cd[o + 2] = clamp255(b);
    cd[o + 3] = 255;

    const hv = clamp255(h * 255);
    hd[o] = hv;
    hd[o + 1] = hv;
    hd[o + 2] = hv;
    hd[o + 3] = 255;

    const rv = clamp255(rough * 255);
    rd[o] = rv;
    rd[o + 1] = rv;
    rd[o + 2] = rv;
    rd[o + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  return { color: cCan, height, rough: rCan, normalStrength: 2.3 };
}

/**
 * Hand-painted deeply furrowed oak bark: bold sinuous vertical bark plates,
 * crisp inky cavities & sparse midnight-teal/jade lichen brush dabs.
 */
function buildBark(): RawTextureMaps {
  const rng = mulberry32(3511);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  // Deep inky-umber bark cavity base
  cCtx.fillStyle = 'rgb(20,18,24)';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.10);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.92);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 10 sweeping vertical hand-painted bark ridge strips (100% seamless vertically)
  const strips = 10;
  const stripW = TEX_SIZE / strips;
  for (let s = 0; s < strips; s++) {
    const baseX = (s + 0.5) * stripW;
    const phase = rng() * Math.PI * 2;
    const amp = 8 + rng() * 10;
    const shade = (rng() - 0.5) * 18;
    const r = 74 + shade;
    const g = 54 + shade * 0.8;
    const b = 44 + shade * 0.65;
    const w = stripW * (0.68 + rng() * 0.22);

    const drawStrip = (ox: number) => {
      cCtx.lineCap = 'round';
      hCtx.lineCap = 'round';
      // Broad outer bark plate shadow
      cCtx.strokeStyle = rgbStr(r - 24, g - 20, b - 18);
      cCtx.lineWidth = w;
      cCtx.beginPath();
      for (let y = -16; y <= TEX_SIZE + 16; y += 24) {
        const x = baseX + ox + Math.sin((y / TEX_SIZE) * Math.PI * 2 + phase) * amp;
        if (y === -16) cCtx.moveTo(x, y);
        else cCtx.lineTo(x, y);
      }
      cCtx.stroke();

      // Raised gouache mid ridge
      cCtx.strokeStyle = rgbStr(r + 8, g + 6, b + 4);
      cCtx.lineWidth = w * 0.68;
      cCtx.stroke();

      // Crisp pale painted crest highlight
      cCtx.strokeStyle = rgbStr(r + 36, g + 30, b + 24, 0.45);
      cCtx.lineWidth = w * 0.22;
      cCtx.stroke();

      hCtx.strokeStyle = grayStr(0.72);
      hCtx.lineWidth = w * 0.82;
      hCtx.beginPath();
      for (let y = -16; y <= TEX_SIZE + 16; y += 24) {
        const x = baseX + ox + Math.sin((y / TEX_SIZE) * Math.PI * 2 + phase) * amp;
        if (y === -16) hCtx.moveTo(x, y);
        else hCtx.lineTo(x, y);
      }
      hCtx.stroke();

      hCtx.strokeStyle = grayStr(0.92);
      hCtx.lineWidth = w * 0.34;
      hCtx.stroke();
    };

    drawStrip(0);
    if (baseX - w < 0) drawStrip(TEX_SIZE);
    if (baseX + w > TEX_SIZE) drawStrip(-TEX_SIZE);
  }

  // Occasional horizontal cross-fissures & teal-jade lichen dabs
  for (let i = 0; i < 16; i++) {
    drawGraphicCrack(
      rng,
      rng() * TEX_SIZE,
      rng() * TEX_SIZE,
      4,
      8,
      (rng() - 0.5) * 0.5,
      2.6,
      cCtx,
      hCtx,
      rCtx,
      'rgba(148,126,108,0.22)'
    );
  }
  for (let i = 0; i < 9; i++) {
    paintMossCluster(cCtx, rCtx, rng() * TEX_SIZE, rng() * TEX_SIZE, 10 + rng() * 11, rng);
  }

  const height = smoothHeightField(readRedToHeight(hCan), 3);
  applyInkyCavityAO(cCan, height, 0.34);
  return { color: cCan, height, rough: rCan, normalStrength: 4.2 };
}

/**
 * Hand-painted nocturnal dark-fantasy oak/laurel canopy: bold overlapping
 * painted leaf clusters in deep midnight-teal, forest-jade & muted emerald.
 */
function buildFoliage(): RawTextureMaps {
  const rng = mulberry32(3601);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  // Deep midnight-teal inner canopy shadow
  cCtx.fillStyle = '#0b191d';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.10);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.84);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Larger bold graphic-novel leaf clusters (zero bright neon lime!)
  const tiers = [
    { count: 140, lenMin: 28, lenMax: 44, col: [14, 38, 40], h: 0.30, r: 0.80 },
    { count: 180, lenMin: 24, lenMax: 38, col: [22, 58, 50], h: 0.52, r: 0.72 },
    { count: 150, lenMin: 20, lenMax: 32, col: [34, 78, 60], h: 0.72, r: 0.64 },
    { count: 78, lenMin: 16, lenMax: 26, col: [58, 106, 78], h: 0.90, r: 0.56 },
  ];

  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const x = rng() * TEX_SIZE;
      const y = rng() * TEX_SIZE;
      const len = tier.lenMin + rng() * (tier.lenMax - tier.lenMin);
      const wid = len * (0.50 + rng() * 0.22);
      const angle = rng() * Math.PI * 2;
      const jit = (rng() - 0.5) * 14;
      const lr = (tier.col[0] ?? 24) + jit * 0.7;
      const lg = (tier.col[1] ?? 58) + jit;
      const lb = (tier.col[2] ?? 48) + jit * 0.8;

      wrapAt(x, y, len + 6, (wx, wy) => {
        cCtx.save();
        cCtx.translate(wx, wy);
        cCtx.rotate(angle);

        // Bold dark-teal contact shadow underneath leaf
        cCtx.fillStyle = 'rgba(8,14,20,0.54)';
        cCtx.beginPath();
        cCtx.moveTo(-len * 0.55 + 2.5, 3);
        cCtx.quadraticCurveTo(2.5, -wid * 0.95 + 3, len * 0.55 + 2.5, 3);
        cCtx.quadraticCurveTo(2.5, wid * 0.95 + 3, -len * 0.55 + 2.5, 3);
        cCtx.closePath();
        cCtx.fill();

        const lgd = cCtx.createLinearGradient(-len * 0.5, 0, len * 0.5, 0);
        lgd.addColorStop(0, rgbStr(lr - 14, lg - 14, lb - 10));
        lgd.addColorStop(0.65, rgbStr(lr + 8, lg + 10, lb + 6));
        lgd.addColorStop(1, rgbStr(lr + 26, lg + 28, lb + 18));
        cCtx.fillStyle = lgd;
        cCtx.beginPath();
        cCtx.moveTo(-len * 0.55, 0);
        cCtx.quadraticCurveTo(0, -wid * 0.92, len * 0.55, 0);
        cCtx.quadraticCurveTo(0, wid * 0.92, -len * 0.55, 0);
        cCtx.closePath();
        cCtx.fill();

        // Crisp subtle ink outline
        cCtx.strokeStyle = 'rgba(10,18,24,0.68)';
        cCtx.lineWidth = 1.6;
        cCtx.stroke();

        // Painted midrib highlight
        cCtx.strokeStyle = rgbStr(lr + 34, lg + 38, lb + 26, 0.42);
        cCtx.lineWidth = 1.6;
        cCtx.beginPath();
        cCtx.moveTo(-len * 0.36, 0);
        cCtx.lineTo(len * 0.40, 0);
        cCtx.stroke();
        cCtx.restore();

        hCtx.save();
        hCtx.translate(wx, wy);
        hCtx.rotate(angle);
        hCtx.fillStyle = grayStr(tier.h);
        hCtx.beginPath();
        hCtx.moveTo(-len * 0.55, 0);
        hCtx.quadraticCurveTo(0, -wid * 0.9, len * 0.55, 0);
        hCtx.quadraticCurveTo(0, wid * 0.9, -len * 0.55, 0);
        hCtx.closePath();
        hCtx.fill();
        hCtx.restore();

        rCtx.save();
        rCtx.translate(wx, wy);
        rCtx.rotate(angle);
        rCtx.fillStyle = grayStr(tier.r);
        rCtx.beginPath();
        rCtx.ellipse(0, 0, len * 0.5, wid * 0.5, 0, 0, Math.PI * 2);
        rCtx.fill();
        rCtx.restore();
      });
    }
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.28);
  return { color: cCan, height, rough: rCan, normalStrength: 2.9 };
}

/** Smooth burnished antique brass with painted verdigris patina washes. */
function buildBrass(): RawTextureMaps {
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const nBrush = createPeriodicFbm(2, 2, 10, 3709, 0.5);
  const nPatina = createPeriodicFbm(3, 4, 4, 3721, 0.5);
  const vor = createPeriodicVoronoi(6, 6, 0.72, 3723);

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  for (let i = 0; i < TEX_PIXELS; i++) {
    const nb = nBrush[i] ?? 0.5;
    const np = nPatina[i] ?? 0.5;
    const f1 = vor.f1[i] ?? 0.4;

    const tarnish = smoothRange(0.58, 0.80, np);
    const verdigris = smoothRange(0.76, 0.90, np);

    let r = 192 + (nb - 0.5) * 26 - tarnish * 64;
    let g = 148 + (nb - 0.5) * 22 - tarnish * 50;
    let b = 68 + (nb - 0.5) * 14 - tarnish * 20;

    r = lerp(r, 48, verdigris * 0.72);
    g = lerp(g, 106, verdigris * 0.72);
    b = lerp(b, 96, verdigris * 0.72);

    const h = clamp01(0.55 + Math.min(0.18, f1 * 0.14) + (nb - 0.5) * 0.05 - verdigris * 0.05);
    const rough = clamp01(lerp(0.24 + (1 - nb) * 0.10, 0.78, tarnish * 0.55 + verdigris * 0.75));

    const o = i * 4;
    cd[o] = clamp255(r);
    cd[o + 1] = clamp255(g);
    cd[o + 2] = clamp255(b);
    cd[o + 3] = 255;

    const hv = clamp255(h * 255);
    hd[o] = hv;
    hd[o + 1] = hv;
    hd[o + 2] = hv;
    hd[o + 3] = 255;

    const rv = clamp255(rough * 255);
    rd[o] = rv;
    rd[o + 1] = rv;
    rd[o + 2] = rv;
    rd[o + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  return { color: cCan, height, rough: rCan, normalStrength: 1.8 };
}

/**
 * Hand-painted gothic market awning linen stripes with soft draped fold shading,
 * gentle tactile fabric weave & crisp running stitches.
 */
function buildCloth(variant: 'red' | 'green' | 'blue'): RawTextureMaps {
  const seed = variant === 'red' ? 3801 : variant === 'green' ? 3811 : 3823;
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const dyed: [number, number, number] =
    variant === 'red'
      ? [116, 36, 40] // weathered burgundy-crimson
      : variant === 'green'
        ? [30, 74, 56] // nocturnal forest-jade
        : [30, 52, 92]; // heraldic midnight-blue
  const cream: [number, number, number] = [198, 184, 156];

  const nWear = createPeriodicFbm(3, 3, 3, seed, 0.5);
  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  const stripeW = 64;
  for (let y = 0; y < TEX_SIZE; y++) {
    // Softer 64-cycle weave avoids harsh high-frequency moiré shimmer
    const weft = Math.sin((y / TEX_SIZE) * Math.PI * 2 * 64);
    const foldY = Math.sin((y / TEX_SIZE) * Math.PI * 2 * 2) * 0.08;
    const row = y * TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = row + x;
      const nw = nWear[idx] ?? 0.5;
      const warp = Math.sin((x / TEX_SIZE) * Math.PI * 2 * 64);
      const weave = 0.5 + 0.16 * (warp + weft);

      const stripePos = x % (stripeW * 2);
      const isDyed = stripePos < stripeW;
      const edgeDist = Math.min(stripePos, Math.abs(stripePos - stripeW), stripeW * 2 - stripePos);
      const isPinstripe = edgeDist >= 5 && edgeDist <= 7;
      const isStitch = edgeDist < 2.0 && y % 14 < 8;

      const base = isDyed ? dyed : cream;
      let r = base[0];
      let g = base[1];
      let b = base[2];

      if (isPinstripe) {
        r = isDyed ? cream[0] : dyed[0];
        g = isDyed ? cream[1] : dyed[1];
        b = isDyed ? cream[2] : dyed[2];
      }

      const fold = Math.sin((x / TEX_SIZE) * Math.PI * 2 * 4) * 0.10 + foldY;
      const shade = 0.88 + weave * 0.10 + fold + (nw - 0.5) * 0.12;
      r *= shade;
      g *= shade;
      b *= shade;

      if (isStitch) {
        r = lerp(r, 220, 0.78);
        g = lerp(g, 206, 0.78);
        b = lerp(b, 180, 0.78);
      }

      const h = clamp01(0.46 + weave * 0.16 + fold * 0.9 + (isStitch ? 0.16 : 0));
      const rv = clamp255((0.88 + (1 - weave) * 0.06) * 255);

      const o = idx * 4;
      cd[o] = clamp255(r);
      cd[o + 1] = clamp255(g);
      cd[o + 2] = clamp255(b);
      cd[o + 3] = 255;

      const hv = clamp255(h * 255);
      hd[o] = hv;
      hd[o + 1] = hv;
      hd[o + 2] = hv;
      hd[o + 3] = 255;

      rd[o] = rv;
      rd[o + 1] = rv;
      rd[o + 2] = rv;
      rd[o + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return { color: cCan, height: smoothHeightField(readRedToHeight(hCan), 1), rough: rCan, normalStrength: 1.5 };
}

/** Bold hand-painted crisscrossed golden straw bundles (clean readable stalks). */
function buildHay(): RawTextureMaps {
  const rng = mulberry32(3901);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  cCtx.fillStyle = '#48321c';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = grayStr(0.16);
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = grayStr(0.88);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const layers = [
    { count: 220, lenMin: 52, lenMax: 94, w: 6.2, r: 108, g: 78, b: 36, h: 0.34 },
    { count: 260, lenMin: 46, lenMax: 86, w: 5.0, r: 148, g: 112, b: 48, h: 0.56 },
    { count: 220, lenMin: 42, lenMax: 78, w: 4.0, r: 186, g: 146, b: 64, h: 0.78 },
    { count: 120, lenMin: 34, lenMax: 66, w: 3.0, r: 214, g: 176, b: 84, h: 0.92 },
  ];

  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const x = rng() * TEX_SIZE;
      const y = rng() * TEX_SIZE;
      const baseAngle = rng() < 0.5 ? 0.16 : -0.22;
      const a = baseAngle + (rng() - 0.5) * 1.05;
      const len = layer.lenMin + rng() * (layer.lenMax - layer.lenMin);
      const bend = (rng() - 0.5) * 16;
      const ex = Math.cos(a) * len;
      const ey = Math.sin(a) * len;
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      const jit = (rng() - 0.5) * 20;
      const col = rgbStr(layer.r + jit, layer.g + jit * 0.85, layer.b + jit * 0.45);

      wrapAt(x, y, len + 12, (wx, wy) => {
        cCtx.strokeStyle = 'rgba(20,16,20,0.44)';
        cCtx.lineWidth = layer.w + 2.2;
        cCtx.lineCap = 'round';
        cCtx.beginPath();
        cCtx.moveTo(wx + 1.4, wy + 1.8);
        cCtx.quadraticCurveTo(wx + ex * 0.5 + nx * bend + 1.4, wy + ey * 0.5 + ny * bend + 1.8, wx + ex + 1.4, wy + ey + 1.8);
        cCtx.stroke();

        cCtx.strokeStyle = col;
        cCtx.lineWidth = layer.w;
        cCtx.beginPath();
        cCtx.moveTo(wx, wy);
        cCtx.quadraticCurveTo(wx + ex * 0.5 + nx * bend, wy + ey * 0.5 + ny * bend, wx + ex, wy + ey);
        cCtx.stroke();

        hCtx.strokeStyle = grayStr(layer.h);
        hCtx.lineWidth = layer.w;
        hCtx.beginPath();
        hCtx.moveTo(wx, wy);
        hCtx.quadraticCurveTo(wx + ex * 0.5 + nx * bend, wy + ey * 0.5 + ny * bend, wx + ex, wy + ey);
        hCtx.stroke();
      });
    }
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.24);
  return { color: cCan, height, rough: rCan, normalStrength: 2.7 };
}

/** Smooth hand-painted worn saddle leather with inked seams & crisp flax stitches. */
function buildLeather(): RawTextureMaps {
  const rng = mulberry32(4003);
  const { canvas: cCan, ctx: cCtx } = createCanvas();
  const { canvas: hCan, ctx: hCtx } = createCanvas();
  const { canvas: rCan, ctx: rCtx } = createCanvas();

  const vor = createPeriodicVoronoi(10, 10, 0.8, 4011);
  const nWear = createPeriodicFbm(3, 3, 3, 4017, 0.52);

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const hImg = hCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const cd = cImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  for (let i = 0; i < TEX_PIXELS; i++) {
    const f1 = vor.f1[i] ?? 0.4;
    const nw = nWear[i] ?? 0.5;
    const pebble = Math.max(0, 1 - f1 * 1.45);

    const r = lerp(70, 118, nw) + pebble * 10;
    const g = lerp(40, 68, nw) + pebble * 7;
    const b = lerp(28, 44, nw) + pebble * 4;

    const h = clamp01(0.48 + pebble * 0.20 + (nw - 0.5) * 0.14);
    const rough = clamp01(0.46 + (1 - nw) * 0.16);

    const o = i * 4;
    cd[o] = clamp255(r);
    cd[o + 1] = clamp255(g);
    cd[o + 2] = clamp255(b);
    cd[o + 3] = 255;

    const hv = clamp255(h * 255);
    hd[o] = hv;
    hd[o + 1] = hv;
    hd[o + 2] = hv;
    hd[o + 3] = 255;

    const rv = clamp255(rough * 255);
    rd[o] = rv;
    rd[o + 1] = rv;
    rd[o + 2] = rv;
    rd[o + 3] = 255;
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle broad oil-rubbed scuff strokes
  paintGouacheWashes(
    cCtx,
    rng,
    24,
    24,
    60,
    8,
    18,
    0,
    Math.PI,
    [
      [142, 92, 58],
      [54, 30, 22],
    ],
    0.16,
    0.26
  );

  // Seamless inked double-row saddle-stitch seam bands
  for (const seamY of [20, 492]) {
    hCtx.fillStyle = grayStr(0.24);
    hCtx.fillRect(0, seamY - 2, TEX_SIZE, 4);
    cCtx.fillStyle = 'rgba(14,14,22,0.72)';
    cCtx.fillRect(0, seamY - 1.5, TEX_SIZE, 3);

    for (let x = 4; x < TEX_SIZE; x += 16) {
      cCtx.strokeStyle = '#dfd0a8';
      cCtx.lineWidth = 2.4;
      cCtx.lineCap = 'round';
      cCtx.beginPath();
      cCtx.moveTo(x, seamY);
      cCtx.lineTo(x + 9, seamY);
      cCtx.stroke();

      hCtx.strokeStyle = grayStr(0.92);
      hCtx.lineWidth = 2.6;
      hCtx.beginPath();
      hCtx.moveTo(x, seamY);
      hCtx.lineTo(x + 9, seamY);
      hCtx.stroke();

      rCtx.strokeStyle = grayStr(0.86);
      rCtx.lineWidth = 2.6;
      rCtx.beginPath();
      rCtx.moveTo(x, seamY);
      rCtx.lineTo(x + 9, seamY);
      rCtx.stroke();
    }
  }

  const height = smoothHeightField(readRedToHeight(hCan), 2);
  applyInkyCavityAO(cCan, height, 0.22);
  return { color: cCan, height, rough: rCan, normalStrength: 2.0 };
}

function generateMaps(key: PBRTextureKey): RawTextureMaps {
  switch (key) {
    case 'cobble':
      return buildCobble();
    case 'dirt':
      return buildDirt();
    case 'grass':
      return buildGrass();
    case 'stone':
      return buildDungeonStone(false);
    case 'moss':
      return buildDungeonStone(true);
    case 'warren':
      return buildWarren();
    case 'wall':
      return buildWall();
    case 'wall_top':
      return buildWallTop();
    case 'mural':
      return buildMural();
    case 'roof_tile':
      return buildRoofTile();
    case 'plaster':
      return buildPlaster();
    case 'wood':
      return buildWood(false);
    case 'wood_dark':
      return buildWood(true);
    case 'iron':
      return buildIron();
    case 'bark':
      return buildBark();
    case 'foliage':
      return buildFoliage();
    case 'brass':
      return buildBrass();
    case 'cloth_red':
      return buildCloth('red');
    case 'cloth_green':
      return buildCloth('green');
    case 'cloth_blue':
      return buildCloth('blue');
    case 'hay':
      return buildHay();
    case 'leather':
      return buildLeather();
  }
}

// ---------------------------------------------------------------------------
// Cached lazy PBRTextureBank
// ---------------------------------------------------------------------------

export class PBRTextureBank {
  private readonly cache = new Map<string, PBRTextureSet>();
  private readonly allTextures = new Set<THREE.CanvasTexture>();

  get(key: PBRTextureKey, repeatX = 1, repeatY = 1): PBRTextureSet {
    const cacheKey = `${key}:${repeatX}x${repeatY}`;
    const existing = this.cache.get(cacheKey);
    if (existing) return existing;

    const baseKey = `${key}:1x1`;
    let base = this.cache.get(baseKey);
    if (!base) {
      const maps = generateMaps(key);
      const normalCanvas = buildSobelNormalCanvas(maps.height, maps.normalStrength);
      base = {
        map: makeTexture(maps.color, THREE.SRGBColorSpace, 1, 1),
        normalMap: makeTexture(normalCanvas, THREE.NoColorSpace, 1, 1),
        roughnessMap: makeTexture(maps.rough, THREE.NoColorSpace, 1, 1),
      };
      this.allTextures.add(base.map);
      this.allTextures.add(base.normalMap);
      this.allTextures.add(base.roughnessMap);

      if (maps.emissive) {
        base.emissiveMap = makeTexture(maps.emissive, THREE.SRGBColorSpace, 1, 1);
        this.allTextures.add(base.emissiveMap);
      }

      this.cache.set(baseKey, base);
      if (repeatX === 1 && repeatY === 1) {
        return base;
      }
    }

    const cloned: PBRTextureSet = {
      map: cloneTextureWithRepeat(base.map, repeatX, repeatY),
      normalMap: cloneTextureWithRepeat(base.normalMap, repeatX, repeatY),
      roughnessMap: cloneTextureWithRepeat(base.roughnessMap, repeatX, repeatY),
    };
    this.allTextures.add(cloned.map);
    this.allTextures.add(cloned.normalMap);
    this.allTextures.add(cloned.roughnessMap);

    if (base.emissiveMap) {
      cloned.emissiveMap = cloneTextureWithRepeat(base.emissiveMap, repeatX, repeatY);
      this.allTextures.add(cloned.emissiveMap);
    }

    this.cache.set(cacheKey, cloned);
    return cloned;
  }

  dispose(): void {
    for (const tex of this.allTextures) {
      tex.dispose();
    }
    this.allTextures.clear();
    this.cache.clear();
  }
}
