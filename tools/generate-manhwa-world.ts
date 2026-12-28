import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const OUT_TILES = path.resolve('public/assets/tiles');
const OUT_SPRITES = path.resolve('public/assets/sprites');

fs.mkdirSync(OUT_TILES, { recursive: true });
fs.mkdirSync(OUT_SPRITES, { recursive: true });

// ============================================================================
// Color & Math Helpers
// ============================================================================

type RGBA = [number, number, number, number];
type RGB = [number, number, number];

function hexRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

/** Tileable smooth 2D value noise over normalized [0, 1) domain. */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const gx = u * period;
  const gy = v * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function tileFbm(u: number, v: number, basePeriod: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, p, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function sdRoundedBox(px: number, py: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdEllipse(px: number, py: number, cx: number, cy: number, rx: number, ry: number): number {
  const nx = (px - cx) / rx;
  const ny = (py - cy) / ry;
  const k0 = Math.hypot(nx, ny);
  if (k0 < 1e-6) return -Math.min(rx, ry);
  return (k0 - 1) * Math.min(rx, ry);
}

function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / Math.max(1e-6, bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): number {
  const e0x = bx - ax, e0y = by - ay;
  const e1x = cx - bx, e1y = cy - by;
  const e2x = ax - cx, e2y = ay - cy;
  const v0x = px - ax, v0y = py - ay;
  const v1x = px - bx, v1y = py - by;
  const v2x = px - cx, v2y = py - cy;
  const pq0 = clamp((v0x * e0x + v0y * e0y) / Math.max(1e-6, e0x * e0x + e0y * e0y), 0, 1);
  const pq1 = clamp((v1x * e1x + v1y * e1y) / Math.max(1e-6, e1x * e1x + e1y * e1y), 0, 1);
  const pq2 = clamp((v2x * e2x + v2y * e2y) / Math.max(1e-6, e2x * e2x + e2y * e2y), 0, 1);
  const d0 = Math.hypot(v0x - e0x * pq0, v0y - e0y * pq0);
  const d1 = Math.hypot(v1x - e1x * pq1, v1y - e1y * pq1);
  const d2 = Math.hypot(v2x - e2x * pq2, v2y - e2y * pq2);
  const s = Math.sign(e0x * e2y - e0y * e2x) || 1;
  const c0 = s * (v0x * e0y - v0y * e0x);
  const c1 = s * (v1x * e1y - v1y * e1x);
  const c2 = s * (v2x * e2y - v2y * e2x);
  const minD = Math.min(d0, d1, d2);
  return Math.min(c0, c1, c2) >= 0 ? -minD : minD;
}

type Pt = [number, number];

function sdPolygon(px: number, py: number, pts: Pt[]): number {
  const n = pts.length;
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = pts[i]!;
    const pj = pts[j]!;
    const segD = sdSegment(px, py, pj[0], pj[1], pi[0], pi[1]);
    if (segD < d) d = segD;
    const cond = (pi[1] > py) !== (pj[1] > py) && px < ((pj[0] - pi[0]) * (py - pi[1])) / (pj[1] - pi[1] + 1e-9) + pi[0];
    if (cond) inside = !inside;
  }
  return inside ? -d : d;
}

// ============================================================================
// Supersampled Anti-Aliased Canvas (logical coords -> 2x RGBA -> smooth PNG)
// ============================================================================

const INK = hexRgb('#0b0c10');

class AACanvas {
  public readonly outW: number;
  public readonly outH: number;
  public readonly ss: number;
  public readonly w: number;
  public readonly h: number;
  private readonly buf: Float32Array;

  /**
   * outW x outH is final PNG size; logical coordinates match [0..outW, 0..outH]
   * and are rendered internally at ss x resolution then premultiplied-box downsampled.
   */
  constructor(outW: number, outH: number, ss = 2) {
    this.outW = outW;
    this.outH = outH;
    this.ss = ss;
    this.w = outW * ss;
    this.h = outH * ss;
    this.buf = new Float32Array(this.w * this.h * 4);
  }

  public blend(ix: number, iy: number, r: number, g: number, b: number, a: number): void {
    if (a <= 0.001 || ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const al = clamp(a, 0, 1);
    const idx = (iy * this.w + ix) * 4;
    const da = this.buf[idx + 3] ?? 0;
    const outA = al + da * (1 - al);
    if (outA <= 1e-6) return;
    const sr = r / 255;
    const sg = g / 255;
    const sb = b / 255;
    const dr = this.buf[idx] ?? 0;
    const dg = this.buf[idx + 1] ?? 0;
    const db = this.buf[idx + 2] ?? 0;
    this.buf[idx] = (sr * al + dr * da * (1 - al)) / outA;
    this.buf[idx + 1] = (sg * al + dg * da * (1 - al)) / outA;
    this.buf[idx + 2] = (sb * al + db * da * (1 - al)) / outA;
    this.buf[idx + 3] = outA;
  }

  public addGlow(ix: number, iy: number, r: number, g: number, b: number, a: number): void {
    if (a <= 0.001 || ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const idx = (iy * this.w + ix) * 4;
    const da = this.buf[idx + 3] ?? 0;
    const k = clamp(a, 0, 1);
    // Keep straight (un-premultiplied) RGB so transparent halos stay pure luminous color!
    const sr = r / 255;
    const sg = g / 255;
    const sb = b / 255;
    if (da < 0.005) {
      this.buf[idx] = sr;
      this.buf[idx + 1] = sg;
      this.buf[idx + 2] = sb;
      this.buf[idx + 3] = k;
    } else {
      const dr = this.buf[idx] ?? 0;
      const dg = this.buf[idx + 1] ?? 0;
      const db = this.buf[idx + 2] ?? 0;
      const outA = Math.min(1, da + k * (1 - da));
      const nr = (dr * da + sr * k * (1 - da)) / outA;
      const ng = (dg * da + sg * k * (1 - da)) / outA;
      const nb = (db * da + sb * k * (1 - da)) / outA;
      // Add luminous lift on opaque pixels
      this.buf[idx] = Math.min(1, nr * (1 - da * 0.5) + Math.min(1, dr + sr * k) * (da * 0.5));
      this.buf[idx + 1] = Math.min(1, ng * (1 - da * 0.5) + Math.min(1, dg + sg * k) * (da * 0.5));
      this.buf[idx + 2] = Math.min(1, nb * (1 - da * 0.5) + Math.min(1, db + sb * k) * (da * 0.5));
      this.buf[idx + 3] = outA;
    }
  }

  public fillAll(fn: (x: number, y: number, u: number, v: number) => RGBA): void {
    const invSS = 1 / this.ss;
    for (let iy = 0; iy < this.h; iy++) {
      const y = (iy + 0.5) * invSS;
      const v = y / this.outH;
      for (let ix = 0; ix < this.w; ix++) {
        const x = (ix + 0.5) * invSS;
        const u = x / this.outW;
        const [r, g, b, a] = fn(x, y, u, v);
        this.blend(ix, iy, r, g, b, a);
      }
    }
  }

  public shadeRegion(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    fn: (x: number, y: number) => RGBA | null,
    additive = false
  ): void {
    const sx0 = clamp(Math.floor(x0 * this.ss), 0, this.w - 1);
    const sy0 = clamp(Math.floor(y0 * this.ss), 0, this.h - 1);
    const sx1 = clamp(Math.ceil(x1 * this.ss), 0, this.w - 1);
    const sy1 = clamp(Math.ceil(y1 * this.ss), 0, this.h - 1);
    const invSS = 1 / this.ss;
    for (let iy = sy0; iy <= sy1; iy++) {
      const y = (iy + 0.5) * invSS;
      for (let ix = sx0; ix <= sx1; ix++) {
        const x = (ix + 0.5) * invSS;
        const res = fn(x, y);
        if (!res || res[3] <= 0.001) continue;
        if (additive) this.addGlow(ix, iy, res[0], res[1], res[2], res[3]);
        else this.blend(ix, iy, res[0], res[1], res[2], res[3]);
      }
    }
  }

  public fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    colorFn: RGB | ((px: number, py: number, d: number) => RGBA),
    alpha = 1
  ): void {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const hw = w / 2;
    const hh = h / 2;
    const aa = 0.75;
    this.shadeRegion(x - 2, y - 2, x + w + 2, y + h + 2, (px, py) => {
      const d = sdRoundedBox(px, py, cx, cy, hw, hh, r);
      const cov = 1 - smoothstep(-aa, aa, d);
      if (cov <= 0.001) return null;
      if (typeof colorFn === 'function') {
        const c = colorFn(px, py, d);
        return [c[0], c[1], c[2], c[3] * cov * alpha];
      }
      return [colorFn[0], colorFn[1], colorFn[2], cov * alpha];
    });
  }

  public strokeRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    strokeW: number,
    col: RGB,
    alpha = 1
  ): void {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const hw = w / 2;
    const hh = h / 2;
    const half = strokeW / 2;
    const aa = 0.75;
    this.shadeRegion(x - strokeW - 2, y - strokeW - 2, x + w + strokeW + 2, y + h + strokeW + 2, (px, py) => {
      const d = Math.abs(sdRoundedBox(px, py, cx, cy, hw, hh, r)) - half;
      const cov = 1 - smoothstep(-aa, aa, d);
      if (cov <= 0.001) return null;
      return [col[0], col[1], col[2], cov * alpha];
    });
  }

  public fillEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    colorFn: RGB | ((px: number, py: number, d: number) => RGBA),
    alpha = 1,
    additive = false
  ): void {
    const aa = 0.75;
    this.shadeRegion(
      cx - rx - 3,
      cy - ry - 3,
      cx + rx + 3,
      cy + ry + 3,
      (px, py) => {
        const d = sdEllipse(px, py, cx, cy, rx, ry);
        const cov = 1 - smoothstep(-aa, aa, d);
        if (cov <= 0.001) return null;
        if (typeof colorFn === 'function') {
          const c = colorFn(px, py, d);
          return [c[0], c[1], c[2], c[3] * cov * alpha];
        }
        return [colorFn[0], colorFn[1], colorFn[2], cov * alpha];
      },
      additive
    );
  }

  public strokeEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    strokeW: number,
    col: RGB,
    alpha = 1,
    additive = false
  ): void {
    const half = strokeW / 2;
    const aa = 0.75;
    this.shadeRegion(
      cx - rx - strokeW - 3,
      cy - ry - strokeW - 3,
      cx + rx + strokeW + 3,
      cy + ry + strokeW + 3,
      (px, py) => {
        const d = Math.abs(sdEllipse(px, py, cx, cy, rx, ry)) - half;
        const cov = 1 - smoothstep(-aa, aa, d);
        if (cov <= 0.001) return null;
        return [col[0], col[1], col[2], cov * alpha];
      },
      additive
    );
  }

  public glowDisc(cx: number, cy: number, radius: number, col: RGB, strength = 0.55): void {
    this.shadeRegion(
      cx - radius - 2,
      cy - radius - 2,
      cx + radius + 2,
      cy + radius + 2,
      (px, py) => {
        const dist = Math.hypot(px - cx, py - cy);
        if (dist >= radius) return null;
        const t = 1 - dist / radius;
        const a = t * t * strength;
        return [col[0], col[1], col[2], a];
      },
      true
    );
  }

  public fillPolygon(
    pts: Pt[],
    colorFn: RGB | ((px: number, py: number, d: number) => RGBA),
    strokeCol?: RGB,
    strokeW = 0,
    alpha = 1
  ): void {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const pad = strokeW + 3;
    const aa = 0.75;
    this.shadeRegion(minX - pad, minY - pad, maxX + pad, maxY + pad, (px, py) => {
      const d = sdPolygon(px, py, pts);
      const fillCov = 1 - smoothstep(-aa, aa, d);
      if (strokeCol && strokeW > 0) {
        const stCov = 1 - smoothstep(-aa, aa, Math.abs(d) - strokeW / 2);
        if (fillCov <= 0.001 && stCov <= 0.001) return null;
        if (fillCov <= 0.001) return [strokeCol[0], strokeCol[1], strokeCol[2], stCov * alpha];
        const base: RGBA = typeof colorFn === 'function' ? colorFn(px, py, d) : [colorFn[0], colorFn[1], colorFn[2], 1];
        const outA = stCov + fillCov * base[3] * (1 - stCov);
        if (outA <= 0.001) return null;
        const r = (strokeCol[0] * stCov + base[0] * fillCov * base[3] * (1 - stCov)) / outA;
        const g = (strokeCol[1] * stCov + base[1] * fillCov * base[3] * (1 - stCov)) / outA;
        const b = (strokeCol[2] * stCov + base[2] * fillCov * base[3] * (1 - stCov)) / outA;
        return [r, g, b, outA * alpha];
      }
      if (fillCov <= 0.001) return null;
      if (typeof colorFn === 'function') {
        const c = colorFn(px, py, d);
        return [c[0], c[1], c[2], c[3] * fillCov * alpha];
      }
      return [colorFn[0], colorFn[1], colorFn[2], fillCov * alpha];
    });
  }

  public fillTriangle(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    colorFn: RGB | ((px: number, py: number, d: number) => RGBA),
    strokeCol?: RGB,
    strokeW = 0
  ): void {
    const pad = strokeW + 3;
    const minX = Math.min(ax, bx, cx) - pad;
    const minY = Math.min(ay, by, cy) - pad;
    const maxX = Math.max(ax, bx, cx) + pad;
    const maxY = Math.max(ay, by, cy) + pad;
    const aa = 0.75;
    this.shadeRegion(minX, minY, maxX, maxY, (px, py) => {
      const d = sdTriangle(px, py, ax, ay, bx, by, cx, cy);
      const fillCov = 1 - smoothstep(-aa, aa, d);
      if (strokeCol && strokeW > 0) {
        const stCov = 1 - smoothstep(-aa, aa, Math.abs(d) - strokeW / 2);
        if (fillCov <= 0.001 && stCov <= 0.001) return null;
        if (fillCov <= 0.001) return [strokeCol[0], strokeCol[1], strokeCol[2], stCov];
        const base: RGBA = typeof colorFn === 'function' ? colorFn(px, py, d) : [colorFn[0], colorFn[1], colorFn[2], 1];
        const outA = stCov + fillCov * base[3] * (1 - stCov);
        if (outA <= 0.001) return null;
        return [
          (strokeCol[0] * stCov + base[0] * fillCov * base[3] * (1 - stCov)) / outA,
          (strokeCol[1] * stCov + base[1] * fillCov * base[3] * (1 - stCov)) / outA,
          (strokeCol[2] * stCov + base[2] * fillCov * base[3] * (1 - stCov)) / outA,
          outA,
        ];
      }
      if (fillCov <= 0.001) return null;
      if (typeof colorFn === 'function') {
        const c = colorFn(px, py, d);
        return [c[0], c[1], c[2], c[3] * fillCov];
      }
      return [colorFn[0], colorFn[1], colorFn[2], fillCov];
    });
  }

  public line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    col: RGB,
    alpha = 1,
    additive = false
  ): void {
    const half = width / 2;
    const pad = half + 2;
    const aa = 0.7;
    this.shadeRegion(
      Math.min(x0, x1) - pad,
      Math.min(y0, y1) - pad,
      Math.max(x0, x1) + pad,
      Math.max(y0, y1) + pad,
      (px, py) => {
        const d = sdSegment(px, py, x0, y0, x1, y1) - half;
        const cov = 1 - smoothstep(-aa, aa, d);
        if (cov <= 0.001) return null;
        return [col[0], col[1], col[2], cov * alpha];
      },
      additive
    );
  }

  public curve(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    width: number,
    col: RGB,
    alpha = 1,
    segments = 20,
    additive = false
  ): void {
    const pts: Pt[] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const omt = 1 - t;
      const nx = omt * omt * x0 + 2 * omt * t * cx + t * t * x1;
      const ny = omt * omt * y0 + 2 * omt * t * cy + t * t * y1;
      pts.push([nx, ny]);
      if (nx < minX) minX = nx;
      if (ny < minY) minY = ny;
      if (nx > maxX) maxX = nx;
      if (ny > maxY) maxY = ny;
    }
    const half = width / 2;
    const pad = half + 2;
    const aa = 0.7;
    this.shadeRegion(
      minX - pad,
      minY - pad,
      maxX + pad,
      maxY + pad,
      (px, py) => {
        let minD = Infinity;
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          const d = sdSegment(px, py, a[0], a[1], b[0], b[1]);
          if (d < minD) minD = d;
        }
        const cov = 1 - smoothstep(-aa, aa, minD - half);
        if (cov <= 0.001) return null;
        return [col[0], col[1], col[2], cov * alpha];
      },
      additive
    );
  }

  /** Smooth tapered grass/leaf blade curving from base (x0,y0) to razor tip (x1,y1). */
  public blade(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    baseWidth: number,
    colBase: RGB,
    colTip: RGB,
    alpha = 0.92
  ): void {
    const segs = 8;
    const leftPts: Pt[] = [];
    const rightPts: Pt[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const omt = 1 - t;
      const bx = omt * omt * x0 + 2 * omt * t * cx + t * t * x1;
      const by = omt * omt * y0 + 2 * omt * t * cy + t * t * y1;
      const tx = 2 * omt * (cx - x0) + 2 * t * (x1 - cx);
      const ty = 2 * omt * (cy - y0) + 2 * t * (y1 - cy);
      const len = Math.max(1e-4, Math.hypot(tx, ty));
      const nx = -ty / len;
      const ny = tx / len;
      const w = baseWidth * (1 - t * t) * 0.5;
      leftPts.push([bx + nx * w, by + ny * w]);
      rightPts.push([bx - nx * w, by - ny * w]);
    }
    const poly: Pt[] = [...leftPts, ...rightPts.reverse()];
    this.fillPolygon(poly, (px, py) => {
      const t = clamp(Math.hypot(px - x0, py - y0) / Math.max(1, Math.hypot(x1 - x0, y1 - y0)), 0, 1);
      const c = lerpRgb(colBase, colTip, t);
      return [c[0], c[1], c[2], alpha];
    });
  }

  public hatching(
    x: number,
    y: number,
    w: number,
    h: number,
    spacing: number,
    strokeW: number,
    col: RGB,
    alpha: number
  ): void {
    for (let off = -h; off < w + h; off += spacing) {
      const x0 = x + off;
      const y0 = y;
      const x1 = x + off - h * 0.72;
      const y1 = y + h;
      this.line(x0, y0, x1, y1, strokeW, col, alpha);
    }
  }

  /** Smooth anti-aliased #090c16 dark ink contour underneath transparent-edged sprites. */
  public applyInkOutline(radiusPx = 2.0, col: RGB = INK): void {
    const r = Math.max(1, Math.round(radiusPx * this.ss));
    const snap = new Float32Array(this.buf);
    const w = this.w;
    const h = this.h;
    const sr = col[0] / 255;
    const sg = col[1] / 255;
    const sb = col[2] / 255;

    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h - 1, y + r);
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const curA = snap[idx + 3] ?? 0;
        if (curA > 0.96) continue;
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w - 1, x + r);
        let best = 0;
        for (let ny = y0; ny <= y1; ny++) {
          const dy = ny - y;
          for (let nx = x0; nx <= x1; nx++) {
            const dx = nx - x;
            const d2 = dx * dx + dy * dy;
            if (d2 > (r + 0.5) * (r + 0.5)) continue;
            const na = snap[(ny * w + nx) * 4 + 3] ?? 0;
            if (na < 0.05) continue;
            const falloff = 1 - smoothstep(Math.max(0, r - 1.2), r + 0.5, Math.sqrt(d2));
            const val = na * falloff;
            if (val > best) best = val;
          }
        }
        if (best <= 0.02) continue;
        const outA = curA + best * (1 - curA);
        this.buf[idx] = ((snap[idx] ?? 0) * curA + sr * best * (1 - curA)) / outA;
        this.buf[idx + 1] = ((snap[idx + 1] ?? 0) * curA + sg * best * (1 - curA)) / outA;
        this.buf[idx + 2] = ((snap[idx + 2] ?? 0) * curA + sb * best * (1 - curA)) / outA;
        this.buf[idx + 3] = outA;
      }
    }
  }

  public toPng(): PNG {
    const png = new PNG({ width: this.outW, height: this.outH });
    const ss = this.ss;
    const area = ss * ss;
    for (let oy = 0; oy < this.outH; oy++) {
      for (let ox = 0; ox < this.outW; ox++) {
        let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
        for (let dy = 0; dy < ss; dy++) {
          const iy = oy * ss + dy;
          for (let dx = 0; dx < ss; dx++) {
            const ix = ox * ss + dx;
            const idx = (iy * this.w + ix) * 4;
            const a = this.buf[idx + 3] ?? 0;
            rSum += (this.buf[idx] ?? 0) * a;
            gSum += (this.buf[idx + 1] ?? 0) * a;
            bSum += (this.buf[idx + 2] ?? 0) * a;
            aSum += a;
          }
        }
        const di = (oy * this.outW + ox) * 4;
        if (aSum > 1e-6) {
          png.data[di] = clamp(Math.round((rSum / aSum) * 255), 0, 255);
          png.data[di + 1] = clamp(Math.round((gSum / aSum) * 255), 0, 255);
          png.data[di + 2] = clamp(Math.round((bSum / aSum) * 255), 0, 255);
          png.data[di + 3] = clamp(Math.round((aSum / area) * 255), 0, 255);
        }
      }
    }
    return png;
  }

  public save(dir: string, name: string): void {
    fs.writeFileSync(path.join(dir, `${name}.png`), PNG.sync.write(this.toPng()));
  }
}

// ============================================================================
// Seamless Tileable Stone/Floor/Ground Generators (128x128 smooth HD)
// ============================================================================

const C = {
  ink: hexRgb('#0b0c10'),
  void: hexRgb('#050608'),
  // Soot-charcoal & wet obsidian-ash basalt
  obs0: hexRgb('#0d0f14'),
  obs1: hexRgb('#13161d'),
  obs2: hexRgb('#191d26'),
  obs3: hexRgb('#21252e'),
  obs4: hexRgb('#2b313d'),
  obs5: hexRgb('#3a414f'),
  obsHi: hexRgb('#535b6b'),
  obsSpec: hexRgb('#7b8494'),
  // Nocturnal indigo-jade sacred spring accents
  cyanDeep: hexRgb('#061c22'),
  cyanMid: hexRgb('#103b44'),
  cyan: hexRgb('#226a6e'),
  cyanHi: hexRgb('#429492'),
  cyanCore: hexRgb('#64b5b0'),
  // Bruised twilight amethyst
  violetDark: hexRgb('#191224'),
  violet: hexRgb('#423057'),
  violetHi: hexRgb('#725b8a'),
  // Dried crimson & smoldering gore-rust
  crimsonDark: hexRgb('#1e0b0e'),
  crimsonMid: hexRgb('#47161c'),
  crimson: hexRgb('#701e26'),
  crimsonHi: hexRgb('#9e352e'),
  crimsonSpec: hexRgb('#cc8272'),
  // Rot-moss venom tones
  venomDark: hexRgb('#0d1710'),
  venomMid: hexRgb('#1e3821'),
  venom: hexRgb('#3b692e'),
  venomHi: hexRgb('#649444'),
  venomSpec: hexRgb('#a9bd8c'),
  // Tarnished bronze & brooding ember-orange candlelight
  goldDark: hexRgb('#361f10'),
  goldMid: hexRgb('#6e4220'),
  gold: hexRgb('#a35e27'),
  goldHi: hexRgb('#b86f2c'),
  goldCore: hexRgb('#e0a360'),
  // Blackened forged steel & tarnished iron
  steelDark: hexRgb('#181b21'),
  steelMid: hexRgb('#343944'),
  steel: hexRgb('#5e6670'),
  steelHi: hexRgb('#848d99'),
  steelSpec: hexRgb('#adb6c0'),
  // Grim midnight-cypress / moorland dark-olive meadow
  meadow0: hexRgb('#0c1511'),
  meadow1: hexRgb('#121e18'),
  meadow2: hexRgb('#192820'),
  meadow3: hexRgb('#223326'),
  meadowHi: hexRgb('#314635'),
  meadowRim: hexRgb('#465f48'),
  // Mud-charcoal earth & grim dirt road
  earth0: hexRgb('#181513'),
  earth1: hexRgb('#201c19'),
  earth2: hexRgb('#28221e'),
  earth3: hexRgb('#302924'),
  earthHi: hexRgb('#4c4138'),
  // Nocturnal pale weathered bone-stone sand
  sand0: hexRgb('#302e2a'),
  sand1: hexRgb('#47443e'),
  sand2: hexRgb('#5e5a52'),
  sand3: hexRgb('#736f65'),
  sandHi: hexRgb('#8c877b'),
  // Charred aged oak & worn dark leather
  wood0: hexRgb('#17110d'),
  wood1: hexRgb('#241a13'),
  wood2: hexRgb('#38281e'),
  woodHi: hexRgb('#543d2d'),
  // Gothic dark-fantasy detail accents
  mossOlive: hexRgb('#19261e'),
  mossBright: hexRgb('#2d4033'),
  rust: hexRgb('#5c2618'),
  parchment: hexRgb('#b39f7d'),
  parchmentShadow: hexRgb('#786548'),
  parchmentInk: hexRgb('#2a1e15'),
  ivoryPetal: hexRgb('#c9c2b2'),
  amberPetal: hexRgb('#a86a32'),
  leather0: hexRgb('#14100e'),
  leather1: hexRgb('#261d18'),
  leather2: hexRgb('#3d2f27'),
  plasterLight: hexRgb('#2c2927'),
  plasterDark: hexRgb('#191715'),
};

function genVoronoiSlabTile(opts: {
  name: string;
  seed: number;
  cols: number;
  rows: number;
  mortarCol: RGB;
  shades: [RGB, RGB, RGB];
  bevelHi: RGB;
  bevelLo: RGB;
  seamWidth: number;
  warpAmp: number;
  moss?: boolean;
  runeVeins?: boolean;
  crackCount?: number;
  warrenPebbles?: boolean;
}): void {
  const c = new AACanvas(128, 128, 2);
  const rnd = makeRng(opts.seed);
  const sites: Array<{ u: number; v: number; shade: number; tint: number }> = [];

  for (let gy = 0; gy < opts.rows; gy++) {
    for (let gx = 0; gx < opts.cols; gx++) {
      const stagger = (gy % 2) * 0.48;
      const u = ((gx + stagger + 0.18 + rnd() * 0.64) / opts.cols) % 1;
      const v = ((gy + 0.18 + rnd() * 0.64) / opts.rows) % 1;
      sites.push({ u, v, shade: Math.floor(rnd() * 3), tint: rnd() });
    }
  }

  const wrapDist = (au: number, av: number, bu: number, bv: number): number => {
    let du = Math.abs(au - bu);
    let dv = Math.abs(av - bv);
    if (du > 0.5) du = 1 - du;
    if (dv > 0.5) dv = 1 - dv;
    return Math.hypot(du, dv);
  };

  c.fillAll((_x, _y, u, v) => {
    const wu = (u + (tileFbm(u, v, 4, opts.seed + 11, 2) - 0.5) * opts.warpAmp + 1) % 1;
    const wv = (v + (tileFbm(u, v, 4, opts.seed + 29, 2) - 0.5) * opts.warpAmp + 1) % 1;

    let d1 = Infinity;
    let d2 = Infinity;
    let s1 = sites[0]!;
    for (const s of sites) {
      const d = wrapDist(wu, wv, s.u, s.v);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        s1 = s;
      } else if (d < d2) {
        d2 = d;
      }
    }

    const edge = d2 - d1;
    const tex = tileFbm(u, v, 6, opts.seed + 71, 3);
    const fine = tileNoise(u, v, 16, opts.seed + 109);
    const grain = tileNoise(u, v, 32, opts.seed + 211);
    const damp = tileFbm(u, v, 3, opts.seed + 307, 2);

    if (edge < opts.seamWidth) {
      const edgeT = smoothstep(0, opts.seamWidth, edge);
      let col = lerpRgb(C.void, opts.mortarCol, edgeT * 0.72);
      if (opts.moss && tex > 0.42) {
        const mt = smoothstep(0.42, 0.72, tex);
        col = lerpRgb(col, lerpRgb(C.mossOlive, C.mossBright, fine), mt * 0.9);
      } else if (opts.runeVeins && edge < opts.seamWidth * 0.68 && tex > 0.54) {
        // Subtle damp iron-rust / soot mineral seepage in select mortar trenches
        const mt = smoothstep(0.54, 0.82, tex);
        const seepageCol = damp > 0.55 ? lerpRgb(C.rust, C.void, 0.35) : lerpRgb(C.mossOlive, C.obs3, fine);
        col = lerpRgb(col, seepageCol, mt * 0.52);
      }
      return [col[0], col[1], col[2], 1];
    }

    // Slab interior with heavier mineral grain, soot-damp patches & realistic chipped bevel
    const base = opts.shades[s1.shade]!;
    const slabShade = 0.84 + s1.tint * 0.24;
    let col: RGB = [base[0] * slabShade, base[1] * slabShade, base[2] * slabShade];

    // Mineral grain speckle, subtle rust/soot flecks & brushed surface variation
    const diag = Math.sin((u * 1.4 + v * 1.1) * Math.PI * 2 + s1.tint * 6) * 0.5 + 0.5;
    col = lerpRgb(col, opts.bevelHi, Math.max(0, tex - 0.44) * 0.22 + diag * 0.04);
    col = lerpRgb(col, opts.bevelLo, Math.max(0, 0.54 - tex) * 0.28);
    col = lerpRgb(col, grain > 0.5 ? opts.bevelHi : C.void, Math.abs(grain - 0.5) * 0.24);
    if (damp > 0.58) {
      col = lerpRgb(col, C.void, smoothstep(0.58, 0.9, damp) * 0.26);
    }
    if (!opts.moss && damp > 0.68 && fine > 0.72) {
      col = lerpRgb(col, C.rust, smoothstep(0.68, 0.92, damp) * 0.14);
    }

    // Directional bevel with subtle weathered chip modulation along slab edges
    const chipNoise = (fine - 0.5) * 0.012;
    const edgeBand = smoothstep(opts.seamWidth, opts.seamWidth + 0.048 + chipNoise, edge);
    const bevelMask = 1 - edgeBand;
    if (bevelMask > 0.001) {
      const eps = 0.006;
      const dTL = wrapDist(wu - eps, wv - eps, s1.u, s1.v) - d1;
      const dBR = wrapDist(wu + eps, wv + eps, s1.u, s1.v) - d1;
      if (dTL > 0.001) {
        col = lerpRgb(col, opts.bevelHi, bevelMask * 0.4);
      } else if (dBR > 0.001) {
        col = lerpRgb(col, opts.bevelLo, bevelMask * 0.66);
      }
      // Deeper soot-dark mortar trench rim
      const inkRim = 1 - smoothstep(opts.seamWidth, opts.seamWidth + 0.016, edge);
      col = lerpRgb(col, C.void, inkRim * 0.88);
    }

    if (opts.moss) {
      const nearSeam = 1 - smoothstep(opts.seamWidth, opts.seamWidth + 0.095, edge);
      const mossVal = nearSeam * smoothstep(0.38, 0.76, tex);
      if (mossVal > 0.02) {
        col = lerpRgb(col, lerpRgb(C.mossOlive, C.mossBright, fine), mossVal * 0.88);
      }
    }

    if (opts.warrenPebbles && tex < 0.38) {
      col = lerpRgb(col, C.earth0, smoothstep(0.38, 0.14, tex) * 0.55);
    }

    return [col[0], col[1], col[2], 1];
  });

  // Painterly weathered cracks & chipped micro-fissures (no glowing neon lines)
  if (opts.crackCount && opts.crackCount > 0) {
    for (let i = 0; i < opts.crackCount; i++) {
      let cx = 18 + rnd() * 92;
      let cy = 18 + rnd() * 92;
      let ang = rnd() * Math.PI * 2;
      const segs = 3 + Math.floor(rnd() * 3);
      for (let s = 0; s < segs; s++) {
        const len = 9 + rnd() * 16;
        const nx = clamp(cx + Math.cos(ang) * len, 6, 122);
        const ny = clamp(cy + Math.sin(ang) * len, 6, 122);
        c.line(cx + 0.8, cy + 0.8, nx + 0.8, ny + 0.8, 1.1, opts.bevelHi, 0.24);
        c.line(cx, cy, nx, ny, 1.4, C.ink, 0.82);
        cx = nx;
        cy = ny;
        ang += (rnd() - 0.5) * 1.1;
      }
    }
  }

  // Subtle mineral flecks & occasional tarnished bronze rivet pin on select stone variants
  for (let p = 0; p < 12; p++) {
    const px = 8 + rnd() * 112;
    const py = 8 + rnd() * 112;
    const rad = 0.7 + rnd() * 1.4;
    c.fillEllipse(px, py, rad, rad * 0.8, rnd() > 0.45 ? opts.bevelHi : C.void, 0.2 + rnd() * 0.18);
  }
  if (opts.runeVeins && opts.seed % 2 === 1) {
    c.fillEllipse(64, 64, 2.2, 2.2, C.ink, 0.65);
    c.fillEllipse(63.6, 63.6, 1.5, 1.5, C.goldMid, 0.55);
  }

  c.save(OUT_TILES, opts.name);
}

// ============================================================================
// Generate Labyrinth Floor Variants
// ============================================================================

for (let i = 0; i < 4; i++) {
  genVoronoiSlabTile({
    name: `stone_${i}`,
    seed: 100 + i * 37,
    cols: i % 2 === 0 ? 2 : 3,
    rows: 2,
    mortarCol: C.void,
    shades: [C.obs0, C.obs2, C.obs3],
    bevelHi: C.obs5,
    bevelLo: C.ink,
    seamWidth: 0.028,
    warpAmp: 0.058,
    runeVeins: i === 1 || i === 3,
    crackCount: i >= 2 ? 2 : 1,
  });

  genVoronoiSlabTile({
    name: `moss_${i}`,
    seed: 200 + i * 43,
    cols: 2,
    rows: i % 2 === 0 ? 2 : 3,
    mortarCol: C.meadow0,
    shades: [C.obs1, C.mossOlive, C.obs2],
    bevelHi: C.meadowHi,
    bevelLo: C.ink,
    seamWidth: 0.032,
    warpAmp: 0.075,
    moss: true,
    crackCount: 2,
  });

  genVoronoiSlabTile({
    name: `warren_${i}`,
    seed: 300 + i * 53,
    cols: 3,
    rows: 3,
    mortarCol: C.void,
    shades: [C.earth0, C.earth1, C.earth2],
    bevelHi: C.earth3,
    bevelLo: C.ink,
    seamWidth: 0.038,
    warpAmp: 0.11,
    warrenPebbles: true,
    crackCount: 2,
  });

  genVoronoiSlabTile({
    name: `cobble_${i}`,
    seed: 400 + i * 29,
    cols: 4,
    rows: 4,
    mortarCol: C.void,
    shades: [C.obs1, C.obs3, C.obs4],
    bevelHi: C.obsHi,
    bevelLo: C.ink,
    seamWidth: 0.034,
    warpAmp: 0.06,
    moss: i === 2,
  });
}

// Twilight-Emerald Painterly Meadow (grass_0..3) — seamless shared base, muted-sage blades & ivory/amber specks
for (let i = 0; i < 4; i++) {
  const c = new AACanvas(128, 128, 2);
  const rnd = makeRng(500 + i * 61);
  c.fillAll((_x, _y, u, v) => {
    // Shared periodic noise seed across variants so adjacent tiles meet seamlessly
    const f = tileFbm(u, v, 3, 500, 3);
    const wave = Math.sin((u * 2 + v * 1.0) * Math.PI * 2) * 0.045;
    const fine = tileNoise(u, v, 24, 519);
    const t = clamp(f + wave, 0, 1);
    let col = lerpRgb(C.meadow0, C.meadow1, smoothstep(0.18, 0.52, t));
    col = lerpRgb(col, C.meadow2, smoothstep(0.48, 0.82, t));
    col = lerpRgb(col, C.meadow3, smoothstep(0.76, 0.98, t));
    col = lerpRgb(col, fine > 0.5 ? C.meadow3 : C.meadow0, Math.abs(fine - 0.5) * 0.14);
    return [col[0], col[1], col[2], 1];
  });

  // Soft interior mossy foliage pools (kept away from edges to prevent seams)
  for (let p = 0; p < 8; p++) {
    const px = 22 + rnd() * 84;
    const py = 22 + rnd() * 84;
    c.fillEllipse(px, py, 10 + rnd() * 14, 6 + rnd() * 9, p % 2 === 0 ? C.meadow0 : C.meadow2, 0.24);
  }

  // Painted tapered curving muted-sage grass blade fans
  const tuftCount = 18 + (i % 2) * 5;
  for (let t = 0; t < tuftCount; t++) {
    const bx = 8 + rnd() * 112;
    const by = 18 + rnd() * 102;
    c.fillEllipse(bx, by + 1, 6, 2.5, C.meadow0, 0.45);
    const blades = 3 + Math.floor(rnd() * 2);
    for (let b = 0; b < blades; b++) {
      const spread = (b / Math.max(1, blades - 1) - 0.5) * 18 + (rnd() - 0.5) * 5;
      const h = 8 + rnd() * 12;
      const colTip = b % 2 === 0 ? C.meadowRim : C.meadowHi;
      c.blade(bx + (b - 1) * 1.6, by, bx + spread * 0.45, by - h * 0.65, bx + spread, by - h, 2.6, C.meadow1, colTip, 0.85);
    }
  }

  // Subtle pale-ivory & warm-amber wildflower specks on select variants (no neon cyan!)
  if (i === 1 || i === 3) {
    const fc = i === 1 ? 5 : 4;
    for (let f = 0; f < fc; f++) {
      const fx = 16 + rnd() * 96;
      const fy = 18 + rnd() * 92;
      const col = f % 2 === 0 ? C.ivoryPetal : C.amberPetal;
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + f * 0.5;
        c.fillEllipse(fx + Math.cos(a) * 1.9, fy + Math.sin(a) * 1.7, 1.35, 1.05, col, 0.82);
      }
      c.fillEllipse(fx, fy, 0.85, 0.8, C.goldCore, 0.9);
    }
  }
  c.save(OUT_TILES, `grass_${i}`);
}

// Weathered Earthy Charcoal-Umber Path (dirt_path_0..3) with irregular gray-slate flagstones
for (let i = 0; i < 4; i++) {
  const c = new AACanvas(128, 128, 2);
  const rnd = makeRng(620 + i * 73);
  c.fillAll((_x, _y, u, v) => {
    // Shared periodic noise seed so adjacent road tiles have zero grid seams
    const f = tileFbm(u, v, 4, 620, 3);
    const fine = tileNoise(u, v, 14, 680);
    const grit = tileNoise(u, v, 32, 691);
    let earth = lerpRgb(C.earth0, C.earth1, smoothstep(0.2, 0.54, f));
    earth = lerpRgb(earth, C.earth2, smoothstep(0.5, 0.84, f));
    earth = lerpRgb(earth, C.earth3, smoothstep(0.78, 0.98, fine) * 0.36);
    earth = lerpRgb(earth, grit > 0.5 ? C.earthHi : C.void, Math.abs(grit - 0.5) * 0.14);
    return [earth[0], earth[1], earth[2], 1];
  });

  // Irregular sculpted flat stepping gray-slate flagstones
  const stones = 4 + (i % 2);
  for (let s = 0; s < stones; s++) {
    const sx = 24 + rnd() * 80;
    const sy = 22 + rnd() * 84;
    const rx = 12 + rnd() * 14;
    const ry = 8 + rnd() * 9;
    const sides = 6;
    const poly: Pt[] = [];
    const shadowPoly: Pt[] = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
      const rad = 0.78 + rnd() * 0.34;
      const px = clamp(sx + Math.cos(ang) * rx * rad, 4, 124);
      const py = clamp(sy + Math.sin(ang) * ry * rad, 4, 124);
      poly.push([px, py]);
      shadowPoly.push([px + 1.5, py + 2.5]);
    }
    c.fillPolygon(shadowPoly, C.ink, undefined, 0, 0.48);
    c.fillPolygon(
      poly,
      (px, py) => {
        const t = clamp(((py - (sy - ry)) / (ry * 2) + (px - (sx - rx)) / (rx * 2)) * 0.5, 0, 1);
        const col = lerpRgb(C.obs4, C.obs2, t);
        return [col[0], col[1], col[2], 0.94];
      },
      C.ink,
      1.5
    );
    // Subtle worn top-left slate facet highlight
    const p0 = poly[3]!;
    const p1 = poly[4]!;
    const p2 = poly[5]!;
    c.line(p0[0], p0[1], p1[0], p1[1], 1.2, C.obsSpec, 0.32);
    c.line(p1[0], p1[1], p2[0], p2[1], 1.1, C.obsSpec, 0.22);
  }
  // Fine gravel flecks
  for (let g = 0; g < 24; g++) {
    c.fillEllipse(8 + rnd() * 112, 8 + rnd() * 112, 1.1 + rnd() * 1.4, 0.9 + rnd() * 0.9, rnd() > 0.5 ? C.earthHi : C.earth0, 0.52);
  }
  c.save(OUT_TILES, `dirt_path_${i}`);
}

// Life Spring Nocturnal Pale Bone-Stone Sand (sand_0..1) — serene seamless shared base
const SAND_SHADOW = hexRgb('#47443e');
const SAND_MID = hexRgb('#5e5a52');
const SAND_LIT = hexRgb('#736f65');
const SAND_CREST = hexRgb('#8c877b');
const SAND_INK = hexRgb('#302e2a');
const SAND_FLECK = hexRgb('#64b5b0');

for (let i = 0; i < 2; i++) {
  const c = new AACanvas(128, 128, 2);
  const rnd = makeRng(740 + i * 97);
  c.fillAll((_x, _y, u, v) => {
    const warp = tileFbm(u, v, 2, 700, 2);
    const broad = tileFbm(u, v, 4, 706, 2);
    const dune = Math.sin((v * 2 + (warp - 0.5) * 0.48 + Math.sin(u * Math.PI * 2) * 0.08) * Math.PI * 2) * 0.5 + 0.5;
    const h = clamp(dune * 0.48 + broad * 0.36 + warp * 0.16, 0, 1);
    let col = lerpRgb(SAND_SHADOW, SAND_MID, smoothstep(0.12, 0.52, h));
    col = lerpRgb(col, SAND_LIT, smoothstep(0.45, 0.82, h));
    col = lerpRgb(col, SAND_CREST, smoothstep(0.76, 0.98, h) * 0.65);
    const grain = tileNoise(u, v, 32, 715);
    col = lerpRgb(col, grain > 0.5 ? SAND_CREST : SAND_SHADOW, Math.abs(grain - 0.5) * 0.2);
    return [col[0], col[1], col[2], 1];
  });

  // Subtle grounded pebbles
  const pebbles = i === 0 ? 4 : 6;
  for (let p = 0; p < pebbles; p++) {
    const px = 18 + rnd() * 92;
    const py = 18 + rnd() * 92;
    const rx = 1.6 + rnd() * 1.9;
    const ry = 1.1 + rnd() * 1.2;
    c.fillEllipse(px + 0.6, py + 0.9, rx, ry, SAND_SHADOW, 0.42);
    c.fillEllipse(px, py, rx, ry, SAND_CREST, 0.85, true);
    c.strokeEllipse(px, py, rx, ry, 0.65, SAND_INK, 0.48);
  }
  // Tiny subtle jade-mineral flecks
  const flecks = i === 0 ? 3 : 2;
  for (let k = 0; k < flecks; k++) {
    const fx = 20 + rnd() * 88;
    const fy = 20 + rnd() * 88;
    c.fillEllipse(fx, fy, 1.0, 0.85, SAND_FLECK, 0.32, true);
  }

  c.save(OUT_TILES, `sand_${i}`);
}

// Seamless Domain-Warped Organic Water Caustics (flowing liquid light, zero geometric web or bullseyes!)
function periodicCaustic(u: number, v: number, period: number, phase: number, seed: number): number {
  const gx = u * period;
  const gy = v * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let d1 = 99;
  let d2 = 99;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = (((ix + ox) % period) + period) % period;
      const cy = (((iy + oy) % period) + period) % period;
      const h1 = hash2D(cx, cy, seed);
      const h2 = hash2D(cx, cy, seed + 53);
      const a0 = h1 * Math.PI * 2;
      const px = ix + ox + 0.5 + Math.sin(phase + a0) * (0.22 + h2 * 0.12);
      const py = iy + oy + 0.5 + Math.cos(phase + a0 * 1.2 + h2) * (0.22 + h1 * 0.12);
      const dist = Math.hypot(gx - px, gy - py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return d2 - d1;
}

// Nocturnal Indigo-Jade Sacred Spring Water (water_shallow_0..2) & Deep Sacred Core (water_deep_0..2)
const WS_DEEP = hexRgb('#061c22');
const WS_MID = hexRgb('#103b44');
const WS_BRIGHT = hexRgb('#226a6e');
const WS_CAUST = hexRgb('#429492');
const WS_SPEC = hexRgb('#64b5b0');

const WD_VOID = hexRgb('#061c22');
const WD_MID = hexRgb('#103b44');
const WD_GLOW = hexRgb('#226a6e');
const WD_CORE = hexRgb('#64b5b0');

for (let f = 0; f < 3; f++) {
  const phase = (f / 3) * Math.PI * 2;
  for (const deep of [false, true]) {
    const c = new AACanvas(128, 128, 2);
    c.fillAll((_x, _y, u, v) => {
      const wu = u + Math.sin(v * Math.PI * 2 + phase) * 0.085 + Math.cos((u + v) * Math.PI * 2 - phase) * 0.04;
      const wv = v + Math.cos(u * Math.PI * 2 - phase) * 0.085 + Math.sin((u - v) * Math.PI * 2 + phase) * 0.04;

      const edge1 = periodicCaustic(wu, wv, 3, phase, deep ? 830 : 810);
      const edge2 = periodicCaustic(wu + 0.17, wv + 0.29, 3, -phase, deep ? 890 : 860);
      const web1 = 1 - smoothstep(0.0, 0.26, edge1);
      const web2 = (1 - smoothstep(0.0, 0.24, edge2)) * 0.45;
      const web = clamp(web1 * 0.65 + web2 * 0.55, 0, 1);
      const swell = (Math.sin((u * 2 + v * 1) * Math.PI * 2 + phase) * 0.5 + 0.5) * 0.55 +
        tileFbm(u, v, 3, deep ? 840 : 820, 2) * 0.45;

      if (deep) {
        let col = lerpRgb(WD_VOID, WD_MID, smoothstep(0.18, 0.85, swell));
        col = lerpRgb(col, WD_GLOW, smoothstep(0.28, 0.78, web) * 0.58);
        col = lerpRgb(col, WD_CORE, smoothstep(0.68, 0.98, web) * 0.36);
        return [col[0], col[1], col[2], 1];
      }

      let col = lerpRgb(WS_DEEP, WS_MID, smoothstep(0.15, 0.82, swell));
      col = lerpRgb(col, WS_BRIGHT, smoothstep(0.22, 0.68, web) * 0.6);
      col = lerpRgb(col, WS_CAUST, smoothstep(0.58, 0.92, web) * 0.44);
      col = lerpRgb(col, WS_SPEC, smoothstep(0.84, 1.0, web) * 0.28);
      return [col[0], col[1], col[2], 1];
    });

    if (deep) {
      // Soft serene jade-teal shimmer deep under the surface
      const pulse = 0.2 + Math.sin(phase) * 0.06;
      c.glowDisc(64, 64, 48, WD_GLOW, pulse * 0.75);
      c.glowDisc(64, 64, 24, WD_CORE, pulse * 0.82);
    }

    c.save(OUT_TILES, `${deep ? 'water_deep' : 'water_shallow'}_${f}`);
  }
}

// ============================================================================
// Walls, Caps & Medieval-Gothic Townhouse Architecture
// ============================================================================

function drawMonolithWallCap(name: string, accent?: RGB, crackSeed?: number): void {
  const c = new AACanvas(128, 64, 2);
  c.fillAll((x, y, u, v) => {
    const f = tileFbm(u, v, 4, (crackSeed ?? 12) + 900, 2);
    const grain = tileNoise(u, v, 24, (crackSeed ?? 12) + 941);
    let col = lerpRgb(C.void, C.obs1, v * 0.55 + f * 0.38);
    col = lerpRgb(col, grain > 0.5 ? C.obs2 : C.void, Math.abs(grain - 0.5) * 0.14);
    if (y < 8) col = lerpRgb(col, C.obs3, 0.42);
    return [col[0], col[1], col[2], 1];
  });
  // Weathered charcoal-basalt cornice at bottom front edge
  c.fillRoundedRect(0, 44, 128, 20, 0, (px, py) => {
    const t = clamp((py - 44) / 20, 0, 1);
    const n = tileNoise(px / 128, py / 64, 16, (crackSeed ?? 12) + 977);
    let col = lerpRgb(C.obs4, C.obs1, t);
    col = lerpRgb(col, n > 0.5 ? C.obs5 : C.void, Math.abs(n - 0.5) * 0.18);
    return [col[0], col[1], col[2], 1];
  });
  c.line(0, 44, 128, 44, 2.0, C.obsHi, 0.42);
  c.line(0, 62.5, 128, 62.5, 2.4, C.ink, 0.95);
  for (const jx of [42, 86]) {
    c.line(jx, 44, jx, 64, 2.0, C.ink, 0.78);
  }
  if (accent) {
    // Muted carved inlay accent (no bright additive laser glow)
    c.line(0, 50, 128, 50, 1.3, accent, 0.48);
  }
  c.save(OUT_TILES, name);
}

function drawMonolithWallFace(
  name: string,
  opts: {
    seed: number;
    bronzeTrim?: boolean;
    mural?: boolean;
    arrowSlit?: boolean;
    secret?: boolean;
    houseStyle?: boolean;
  }
): void {
  const c = new AACanvas(128, 128, 2);
  const rnd = makeRng(opts.seed);

  // Weathered charcoal-basalt & damp slate ashlar masonry background
  c.fillAll((_x, _y, u, v) => {
    const f = tileFbm(u, v, 4, opts.seed + 19, 3);
    const topLight = 1 - smoothstep(0, 0.9, v);
    let col = lerpRgb(C.obs0, C.obs2, topLight * 0.6 + f * 0.38);
    if (opts.houseStyle) col = lerpRgb(col, C.obs3, 0.3);
    return [col[0], col[1], col[2], 1];
  });

  // Courses of beveled weathered ashlar blocks with mineral speckle
  const rows = [0, 26, 56, 86, 114];
  for (let r = 0; r < rows.length; r++) {
    const y0 = rows[r]!;
    const y1 = r + 1 < rows.length ? rows[r + 1]! : 128;
    const h = y1 - y0;
    const cols = r % 2 === 0 ? [0, 44, 90, 128] : [0, 24, 68, 108, 128];
    for (let k = 0; k < cols.length - 1; k++) {
      const x0 = cols[k]!;
      const x1 = cols[k + 1]!;
      const shade = 0.84 + rnd() * 0.3;
      const base = opts.houseStyle ? C.obs3 : C.obs2;
      c.fillRoundedRect(x0 + 1.5, y0 + 1.5, x1 - x0 - 3, h - 3, 2, (px, py) => {
        const ty = (py - y0) / h;
        const g = tileNoise(px / 128, py / 128, 24, opts.seed + r * 17 + k * 7);
        let col = lerpRgb(
          [base[0] * 1.18 * shade, base[1] * 1.18 * shade, base[2] * 1.18 * shade],
          [C.obs0[0] * shade, C.obs0[1] * shade, C.obs0[2] * shade],
          ty
        );
        col = lerpRgb(col, g > 0.5 ? C.obs5 : C.void, Math.abs(g - 0.5) * 0.18);
        return [col[0], col[1], col[2], 1];
      });
      // Subtle weathered top bevel highlight
      c.line(x0 + 3, y0 + 2.5, x1 - 3, y0 + 2.5, 1.2, C.obsHi, 0.3);
      // Dark mortar seam
      c.strokeRoundedRect(x0 + 1.5, y0 + 1.5, x1 - x0 - 3, h - 3, 2, 1.8, C.ink, 0.85);
    }
  }

  // Vertical damp seepage streaks along mortar joints
  for (let s = 0; s < 3; s++) {
    const sx = 14 + rnd() * 100;
    const sy = 10 + rnd() * 28;
    const len = 32 + rnd() * 52;
    c.line(sx, sy, sx + (rnd() - 0.5) * 3, sy + len, 2.2 + rnd() * 2.5, C.void, 0.18);
  }

  // Subtle cross-hatch grounding in lower shadow plane
  c.hatching(0, 78, 128, 50, 9, 1.0, C.ink, 0.22);

  // Top & bottom architectural trim bands
  c.fillRoundedRect(0, 0, 128, 8, 0, C.obs3, 0.94);
  c.line(0, 8, 128, 8, 2.2, C.ink, 0.92);
  c.fillRoundedRect(0, 118, 128, 10, 0, C.obs0, 0.94);
  c.line(0, 118, 128, 118, 1.4, C.obs5, 0.38);

  if (opts.bronzeTrim) {
    // Subtle tarnished bronze molding & rivets (no neon cyan!)
    c.line(0, 26, 128, 26, 1.6, C.goldMid, 0.42);
    for (const rx of [22, 64, 106]) {
      c.fillEllipse(rx, 26, 2.0, 2.0, C.goldMid, 0.65);
      c.fillEllipse(rx - 0.5, 25.5, 0.8, 0.8, C.goldHi, 0.45);
    }
  }

  if (opts.mural) {
    // Aged gold & jade fresco pigment medallion carved into weathered basalt
    c.fillEllipse(64, 60, 36, 36, C.obs0, 0.52);
    c.strokeEllipse(64, 60, 32, 32, 2.4, C.goldMid, 0.72);
    c.strokeEllipse(64, 60, 22, 22, 1.5, C.cyan, 0.62);
    c.fillPolygon(
      [
        [64, 31],
        [78, 60],
        [64, 89],
        [50, 60],
      ],
      C.cyanDeep,
      C.gold,
      2.0,
      0.72
    );
    c.fillEllipse(64, 60, 5.5, 5.5, C.goldHi, 0.78);
    c.fillEllipse(63, 59, 2.2, 2.2, C.goldCore, 0.75);
    c.line(18, 60, 40, 60, 1.8, C.goldMid, 0.62);
    c.line(88, 60, 110, 60, 1.8, C.goldMid, 0.62);
    // Subtle weathering over fresco
    c.line(50, 42, 74, 78, 1.0, C.obs1, 0.35);
    c.line(76, 38, 56, 82, 0.9, C.obs1, 0.3);
  }

  if (opts.arrowSlit) {
    // Forged dark-iron recessed arrow slit
    c.fillRoundedRect(50, 26, 28, 68, 6, C.obs0, 0.96);
    c.strokeRoundedRect(50, 26, 28, 68, 6, 2.2, C.ink, 0.95);
    c.fillRoundedRect(59, 32, 10, 56, 3, C.void, 1);
    c.fillRoundedRect(46, 56, 36, 8, 2, C.void, 1);
    c.line(59, 32, 59, 88, 1.3, C.obsHi, 0.3);
    c.glowDisc(64, 60, 12, C.crimsonHi, 0.16);
  }

  if (opts.secret) {
    // Subtle weathered fracture with faint tarnished gold & moss hint
    const pts: Pt[] = [
      [58, 18],
      [66, 40],
      [55, 62],
      [70, 86],
      [60, 112],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      c.line(a[0], a[1], b[0], b[1], 4.0, C.ink, 0.9);
      c.line(a[0] + 0.8, a[1], b[0] + 0.8, b[1], 1.2, i % 2 === 0 ? C.goldMid : C.mossBright, 0.48);
    }
    c.fillEllipse(58, 62, 5, 3, C.mossOlive, 0.45);
  }

  if (opts.houseStyle) {
    // Dark timber & wrought-iron pilasters flanking medieval-gothic townhouse facade
    c.fillRoundedRect(4, 0, 16, 128, 2, C.wood1, 0.98);
    c.fillRoundedRect(108, 0, 16, 128, 2, C.wood1, 0.98);
    c.line(18, 0, 18, 128, 1.6, C.woodHi, 0.42);
    c.line(110, 0, 110, 128, 1.6, C.woodHi, 0.42);
    for (const by of [24, 96]) {
      c.fillRoundedRect(2, by, 20, 6, 1, C.steelDark, 1);
      c.fillRoundedRect(106, by, 20, 6, 1, C.steelDark, 1);
    }
  }

  c.save(OUT_TILES, name);
}

for (let i = 0; i < 4; i++) {
  drawMonolithWallFace(`wall_face_${i}`, { seed: 1000 + i * 31, bronzeTrim: i === 2 });
}
drawMonolithWallFace('wall_face', { seed: 1000, bronzeTrim: true });
drawMonolithWallFace('secret_wall_face', { seed: 1060, secret: true });
drawMonolithWallFace('mural_wall_face', { seed: 1090, mural: true });
drawMonolithWallFace('arrow_slit_wall_face', { seed: 1120, arrowSlit: true });
drawMonolithWallFace('house_wall_face', { seed: 1150, houseStyle: true });

drawMonolithWallCap('wall_cap');
drawMonolithWallCap('secret_wall_cap', C.goldDark);
drawMonolithWallCap('mural_wall_cap', C.goldMid);
drawMonolithWallCap('arrow_slit_wall_cap', C.crimsonMid);

// Solid wall top (128x128 deep charcoal-basalt cutaway roof)
{
  const c = new AACanvas(128, 128, 2);
  c.fillAll((_x, _y, u, v) => {
    const f = tileFbm(u, v, 3, 1200, 2);
    const grain = tileNoise(u, v, 24, 1217);
    let col = lerpRgb(C.void, C.obs0, f * 0.65);
    col = lerpRgb(col, grain > 0.5 ? C.obs1 : C.void, Math.abs(grain - 0.5) * 0.14);
    return [col[0], col[1], col[2], 1];
  });
  c.hatching(0, 0, 128, 128, 14, 1.0, C.obs1, 0.16);
  c.save(OUT_TILES, 'wall_top_solid');
}

// Weathered Slate-Shingle Roof Tiles (house_roof_0..2, house_roof_ridge, house_roof_eave)
for (let r = 0; r < 3; r++) {
  const c = new AACanvas(128, 128, 2);
  c.fillAll((_x, y, u, v) => {
    const row = Math.floor(y / 22);
    const ry = (y % 22) / 22;
    const f = tileNoise(u, v, 8, 1300 + r * 37);
    const mossPatch = tileFbm(u, v, 3, 1340 + r * 19, 2);
    let col = lerpRgb(C.obs1, C.obs4, (1 - ry) * 0.68 + f * 0.28);
    if (r === 2 && mossPatch > 0.6 && row % 2 === 0) {
      col = lerpRgb(col, C.mossOlive, smoothstep(0.6, 0.85, mossPatch) * 0.55);
    }
    return [col[0], col[1], col[2], 1];
  });
  for (let row = 0; row < 6; row++) {
    const y0 = row * 22;
    const offset = (row % 2) * 16;
    c.line(0, y0 + 21, 128, y0 + 21, 2.2, C.ink, 0.88);
    c.line(0, y0 + 2.5, 128, y0 + 2.5, 1.1, C.obsSpec, 0.22);
    for (let x = -16 + offset; x < 144; x += 32) {
      c.line(x, y0, x, y0 + 22, 1.8, C.ink, 0.72);
    }
  }
  c.save(OUT_TILES, `house_roof_${r}`);
}

{
  const ridge = new AACanvas(128, 128, 2);
  ridge.fillAll((_x, y) => {
    const d = Math.abs(y - 64) / 64;
    const col = lerpRgb(C.obs4, C.obs0, smoothstep(0, 0.85, d));
    return [col[0], col[1], col[2], 1];
  });
  ridge.fillRoundedRect(0, 48, 128, 32, 0, (_x, y) => {
    const t = Math.abs(y - 64) / 16;
    const col = lerpRgb(C.steel, C.obs2, t);
    return [col[0], col[1], col[2], 1];
  });
  ridge.line(0, 64, 128, 64, 2.0, C.goldMid, 0.65);
  ridge.line(0, 48, 128, 48, 2.5, C.ink, 0.92);
  ridge.line(0, 80, 128, 80, 2.5, C.ink, 0.92);
  ridge.save(OUT_TILES, 'house_roof_ridge');

  // Dark-timber & weathered-iron roof eave (128x64)
  const eave = new AACanvas(128, 64, 2);
  eave.fillRoundedRect(0, 0, 128, 52, 0, (_x, y) => {
    const t = y / 52;
    const col = lerpRgb(C.obs4, C.obs0, t);
    return [col[0], col[1], col[2], 1];
  });
  for (let x = 0; x < 128; x += 24) {
    eave.line(x, 0, x, 50, 1.8, C.ink, 0.78);
  }
  eave.fillRoundedRect(0, 43, 128, 9, 0, C.wood1, 1);
  eave.line(0, 43, 128, 43, 1.6, C.woodHi, 0.55);
  eave.line(0, 52, 128, 52, 3.0, C.ink, 0.98);
  for (const bx of [16, 64, 112]) {
    eave.fillRoundedRect(bx - 3, 42, 6, 10, 1, C.steelDark, 1);
    eave.fillEllipse(bx, 47, 1.2, 1.2, C.goldMid, 0.75);
  }
  eave.save(OUT_TILES, 'house_roof_eave');
  eave.save(OUT_TILES, 'house_wall_cap');
}

// Medieval-Gothic Townhouse facades: plaster/timber, warm amber-gold leaded window, iron-bound oak door
{
  const pl = new AACanvas(128, 128, 2);
  pl.fillAll((_x, y, u, v) => {
    const f = tileFbm(u, v, 3, 1400, 2);
    const grain = tileNoise(u, v, 24, 1409);
    let col = lerpRgb(C.plasterLight, C.plasterDark, smoothstep(0.1, 0.95, y / 128) * 0.7 + (1 - f) * 0.3);
    col = lerpRgb(col, grain > 0.5 ? C.plasterLight : C.void, Math.abs(grain - 0.5) * 0.14);
    return [col[0], col[1], col[2], 1];
  });
  pl.fillRoundedRect(0, 0, 14, 128, 0, C.wood0, 1);
  pl.fillRoundedRect(114, 0, 14, 128, 0, C.wood0, 1);
  pl.fillRoundedRect(14, 52, 100, 9, 0, C.wood1, 1);
  pl.fillRoundedRect(0, 108, 128, 20, 0, C.obs1, 1);
  pl.line(14, 0, 14, 128, 2.2, C.ink, 0.9);
  pl.line(114, 0, 114, 128, 2.2, C.ink, 0.9);
  pl.line(14, 52, 114, 52, 1.3, C.woodHi, 0.42);
  pl.line(14, 61, 114, 61, 1.8, C.ink, 0.85);
  pl.line(0, 108, 128, 108, 2.0, C.obsHi, 0.35);
  pl.save(OUT_TILES, 'house_wall_plaster');

  // Warm amber-gold leaded gothic lancet window (candlelight glow!)
  const win = new AACanvas(128, 128, 2);
  win.fillAll((_x, y, u, v) => {
    const f = tileFbm(u, v, 3, 1420, 2);
    const col = lerpRgb(C.plasterLight, C.plasterDark, (y / 128) * 0.72 + (1 - f) * 0.28);
    return [col[0], col[1], col[2], 1];
  });
  win.fillRoundedRect(0, 0, 14, 128, 0, C.wood0, 1);
  win.fillRoundedRect(114, 0, 14, 128, 0, C.wood0, 1);
  win.fillRoundedRect(0, 108, 128, 20, 0, C.obs1, 1);
  // Subtle moody ember-orange candlelight bloom onto timber/stone
  win.glowDisc(64, 58, 52, C.goldHi, 0.22);
  win.glowDisc(64, 58, 30, C.goldCore, 0.12);
  // Pointed gothic lancet arch frame
  win.fillPolygon(
    [
      [34, 96],
      [34, 46],
      [64, 18],
      [94, 46],
      [94, 96],
    ],
    (px, py) => {
      const t = clamp((py - 18) / 78, 0, 1);
      const centerGlow = 1 - Math.abs(px - 64) / 34;
      let col = lerpRgb(C.goldHi, C.goldMid, t * 0.65);
      col = lerpRgb(col, C.goldCore, clamp(centerGlow * 0.42 - t * 0.25, 0, 0.42));
      col = lerpRgb(col, C.goldDark, clamp(t * 0.72 - centerGlow * 0.3, 0, 0.82));
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    4.5
  );
  // Dark wrought-iron leaded mullions & diamond lattice
  win.line(64, 20, 64, 95, 2.8, C.ink, 0.92);
  win.line(36, 62, 92, 62, 2.8, C.ink, 0.92);
  win.line(36, 46, 64, 62, 1.3, C.ink, 0.65);
  win.line(92, 46, 64, 62, 1.3, C.ink, 0.65);
  win.line(36, 78, 64, 62, 1.3, C.ink, 0.65);
  win.line(92, 78, 64, 62, 1.3, C.ink, 0.65);
  // Weathered stone sill
  win.fillRoundedRect(26, 94, 76, 10, 2, C.obs4, 1);
  win.strokeRoundedRect(26, 94, 76, 10, 2, 2.2, C.ink, 0.95);
  win.line(28, 95.5, 100, 95.5, 1.3, C.obsSpec, 0.45);
  win.save(OUT_TILES, 'house_wall_window');

  // House facade with weathered iron-bound dark oak door & subtle warm sconce glow
  const hd = new AACanvas(128, 128, 2);
  hd.fillAll((_x, y, u, v) => {
    const f = tileFbm(u, v, 3, 1440, 2);
    const col = lerpRgb(C.plasterLight, C.plasterDark, (y / 128) * 0.72 + (1 - f) * 0.28);
    return [col[0], col[1], col[2], 1];
  });
  hd.fillRoundedRect(0, 0, 14, 128, 0, C.wood0, 1);
  hd.fillRoundedRect(114, 0, 14, 128, 0, C.wood0, 1);
  hd.fillPolygon(
    [
      [26, 128],
      [26, 38],
      [64, 16],
      [102, 38],
      [102, 128],
    ],
    C.obs3,
    C.ink,
    4.0
  );
  hd.fillPolygon(
    [
      [34, 128],
      [34, 42],
      [64, 24],
      [94, 42],
      [94, 128],
    ],
    (px, py) => {
      const grain = Math.sin(px * 0.9) * 0.08;
      const col = lerpRgb(C.wood2, C.wood0, clamp((py - 24) / 104 + grain, 0, 1));
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    3.0
  );
  hd.line(64, 26, 64, 128, 2.5, C.ink, 0.92);
  hd.line(34, 68, 94, 68, 3.2, C.steelDark, 0.95);
  hd.line(34, 102, 94, 102, 3.2, C.steelDark, 0.95);
  for (const rx of [42, 56, 72, 86]) {
    hd.fillEllipse(rx, 68, 1.5, 1.5, C.goldMid, 0.8);
    hd.fillEllipse(rx, 102, 1.5, 1.5, C.goldMid, 0.8);
  }
  // Tarnished brass ring handles
  hd.strokeEllipse(54, 84, 4.2, 4.2, 1.8, C.gold, 0.9);
  hd.strokeEllipse(74, 84, 4.2, 4.2, 1.8, C.gold, 0.9);
  // Small brooding ember-orange peep/transom glow above door
  hd.glowDisc(64, 46, 15, C.goldHi, 0.2);
  hd.fillEllipse(64, 46, 5, 6, C.goldHi, 0.86);
  hd.fillEllipse(64, 45, 2.2, 2.8, C.goldCore, 0.82);
  hd.strokeEllipse(64, 46, 5, 6, 1.8, C.ink, 0.92);
  hd.save(OUT_TILES, 'house_wall_door');
}

// ============================================================================
// Doors, Stairs, Cave Mouth, Well, Pillar, Rubble, Chests, Crate
// ============================================================================

function genDoorTile(name: string, base: RGB, hi: RGB, trim: RGB, accent: RGB, opts?: { bars?: boolean; glow?: RGB; grain?: boolean }): void {
  const c = new AACanvas(128, 128, 2);
  c.fillAll(() => [C.obs0[0], C.obs0[1], C.obs0[2], 1]);
  // Weathered basalt arch frame
  c.fillRoundedRect(10, 4, 108, 124, 12, (px, py) => {
    const g = tileNoise(px / 128, py / 128, 20, 1501);
    let col = lerpRgb(C.obs4, C.obs0, py / 128);
    col = lerpRgb(col, g > 0.5 ? C.obs5 : C.void, Math.abs(g - 0.5) * 0.16);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(10, 4, 108, 124, 12, 3.2, C.ink, 0.95);
  // Door leaves
  c.fillRoundedRect(22, 16, 84, 112, 8, (px, py) => {
    let grad = lerpRgb(hi, base, smoothstep(16, 124, py));
    if (opts?.grain) {
      const plank = Math.sin(px * 0.72) * 0.08 + Math.sin(py * 0.18 + px * 0.35) * 0.04;
      grad = lerpRgb(grad, C.wood0, clamp(0.18 + plank, 0, 0.45));
    }
    const side = Math.abs(px - 64) / 42;
    const col = lerpRgb(grad, C.ink, side * 0.28);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(22, 16, 84, 112, 8, 3.0, C.ink, 0.95);
  if (opts?.bars) {
    // Forged iron vertical bars / plates
    for (const bx of [36, 50, 78, 92]) {
      c.line(bx, 18, bx, 126, 4.5, C.ink, 0.85);
      c.line(bx, 18, bx, 126, 2.2, C.steelMid, 0.9);
      c.line(bx - 0.6, 18, bx - 0.6, 126, 0.9, C.steelSpec, 0.38);
    }
  }
  // Center seam & reinforced horizontal straps with forged rivets
  c.line(64, 16, 64, 128, 2.8, C.ink, 0.92);
  for (const sy of [46, 94]) {
    c.fillRoundedRect(22, sy, 84, 10, 2, trim, 1);
    c.strokeRoundedRect(22, sy, 84, 10, 2, 1.8, C.ink, 0.88);
    c.line(24, sy + 2, 104, sy + 2, 1.2, C.steelHi, 0.35);
    for (const rx of [30, 46, 82, 98]) {
      c.fillEllipse(rx, sy + 5, 1.8, 1.8, C.ink, 0.8);
      c.fillEllipse(rx - 0.4, sy + 4.6, 1.1, 1.1, accent, 0.72);
    }
  }
  // Ornate lock seal & handle
  if (opts?.glow) {
    c.glowDisc(64, 72, 22, opts.glow, 0.24);
  }
  c.fillPolygon(
    [
      [64, 58],
      [76, 72],
      [64, 86],
      [52, 72],
    ],
    C.obs0,
    accent,
    2.4
  );
  c.fillEllipse(64, 72, 4.8, 4.8, opts?.glow ?? accent, 0.92);
  c.fillEllipse(63.2, 71.2, 2.0, 2.0, C.goldCore, 0.72);
  c.save(OUT_TILES, name);
}

genDoorTile('door_wood', C.wood0, C.wood2, C.steelDark, C.gold, { grain: true });
genDoorTile('door_iron', C.steelDark, C.steelMid, C.obs4, C.goldMid, { bars: true });
genDoorTile('door_shortcut', C.obs1, C.obs3, C.goldDark, C.goldHi, { glow: C.gold });

// Boss Door (imposing gothic crimson-iron & tarnished-gold gate)
{
  const c = new AACanvas(128, 128, 2);
  c.fillAll(() => [C.void[0], C.void[1], C.void[2], 1]);
  c.fillRoundedRect(6, 4, 116, 124, 10, (_x, py) => {
    const col = lerpRgb(C.crimsonMid, C.crimsonDark, py / 128);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(6, 4, 116, 124, 10, 3.5, C.ink, 1);
  c.fillRoundedRect(18, 16, 92, 112, 6, (px, py) => {
    const col = lerpRgb(C.crimson, C.crimsonDark, smoothstep(16, 124, py) * 0.75 + Math.abs(px - 64) / 84);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(18, 16, 92, 112, 6, 3.0, C.ink, 0.95);
  // Heavy iron diagonal cross-bracing
  c.line(22, 20, 106, 124, 4.5, C.steelDark, 0.55);
  c.line(106, 20, 22, 124, 4.5, C.steelDark, 0.55);
  c.line(64, 16, 64, 128, 3.6, C.ink, 0.96);
  for (const sy of [42, 92]) {
    c.fillRoundedRect(18, sy, 92, 11, 2, C.steelDark, 1);
    c.strokeRoundedRect(18, sy, 92, 11, 2, 1.8, C.ink, 0.92);
    c.line(20, sy + 5.5, 108, sy + 5.5, 1.4, C.goldMid, 0.72);
    for (const rx of [28, 48, 80, 100]) {
      c.fillEllipse(rx, sy + 5.5, 2.0, 2.0, C.gold, 0.85);
    }
  }
  // Muted glowing ember-crimson vertical ward sigils
  for (const rx of [40, 88]) {
    c.glowDisc(rx, 70, 18, C.crimsonHi, 0.28);
    c.line(rx, 56, rx, 84, 3.0, C.crimsonHi, 0.85, true);
    c.line(rx, 58, rx, 82, 1.2, C.goldCore, 0.72, true);
  }
  // Central tarnished-gold & crimson boss crest
  c.glowDisc(64, 70, 26, C.crimsonHi, 0.34);
  c.fillPolygon(
    [
      [64, 49],
      [83, 70],
      [64, 91],
      [45, 70],
    ],
    C.crimsonDark,
    C.gold,
    3.2
  );
  c.fillEllipse(64, 70, 7, 7, C.crimsonHi, 0.95);
  c.fillEllipse(63, 69, 3.0, 3.0, C.goldCore, 0.92);
  c.save(OUT_TILES, 'door_boss');
}

// Stairs Down
{
  const c = new AACanvas(128, 128, 2);
  c.fillAll(() => [C.obs0[0], C.obs0[1], C.obs0[2], 1]);
  c.fillRoundedRect(8, 8, 112, 112, 8, C.void, 1);
  c.strokeRoundedRect(8, 8, 112, 112, 8, 3.0, C.obs4, 0.92);
  for (let i = 0; i < 6; i++) {
    const pad = 12 + i * 7;
    const y = 14 + i * 16;
    const w = 128 - pad * 2;
    const t = i / 5;
    const col = lerpRgb(C.obs5, C.obs1, t);
    c.fillRoundedRect(pad, y, w, 12, 2, col, 1);
    c.line(pad + 2, y + 1.5, pad + w - 2, y + 1.5, 1.4, C.obsSpec, (1 - t) * 0.44);
    c.strokeRoundedRect(pad, y, w, 12, 2, 1.8, C.ink, 0.95);
  }
  // Subtle warm amber torchlight glow rising from depths below
  c.glowDisc(64, 108, 34, C.gold, 0.28);
  c.fillEllipse(64, 110, 12, 5, C.goldHi, 0.4, true);
  c.save(OUT_TILES, 'stairs_down');
}

// Cave Mouth
{
  const c = new AACanvas(128, 128, 2);
  c.fillAll(() => [C.meadow0[0], C.meadow0[1], C.meadow0[2], 0]);
  c.fillPolygon(
    [
      [4, 128],
      [6, 52],
      [26, 18],
      [64, 6],
      [102, 20],
      [122, 54],
      [124, 128],
    ],
    (px, py) => {
      const g = tileNoise(px / 128, py / 128, 20, 1671);
      let col = lerpRgb(C.obs4, C.obs0, py / 128);
      col = lerpRgb(col, g > 0.5 ? C.obs5 : C.void, Math.abs(g - 0.5) * 0.16);
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    4.0
  );
  // Damp olive-emerald moss crest
  c.fillEllipse(42, 26, 22, 9, C.mossOlive, 0.94);
  c.fillEllipse(84, 30, 18, 8, C.meadow2, 0.94);
  c.curve(26, 26, 52, 10, 88, 24, 2.2, C.meadowHi, 0.62, 12);
  // Dark abyssal archway opening
  c.fillPolygon(
    [
      [24, 128],
      [28, 66],
      [46, 38],
      [64, 30],
      [82, 38],
      [100, 66],
      [104, 128],
    ],
    C.void,
    C.obs4,
    2.6
  );
  // Faint subterranean amber-jade mist inside
  c.glowDisc(64, 94, 36, C.cyanMid, 0.28);
  c.glowDisc(64, 100, 20, C.goldMid, 0.18);
  c.save(OUT_TILES, 'cave_mouth');
}

// Well
{
  const c = new AACanvas(128, 128, 2);
  c.fillEllipse(64, 110, 44, 14, C.ink, 0.52);
  // Weathered masonry cylinder
  c.fillRoundedRect(26, 62, 76, 38, 12, (px, py) => {
    const shade = 1 - Math.abs(px - 52) / 60;
    const col = lerpRgb(C.obs0, C.obs4, shade * 0.68 + (1 - (py - 62) / 38) * 0.24);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(26, 62, 76, 38, 12, 3.0, C.ink, 0.95);
  // Mortar lines on well base
  c.line(28, 80, 100, 80, 1.5, C.ink, 0.6);
  c.line(48, 62, 48, 80, 1.5, C.ink, 0.55);
  c.line(80, 62, 80, 80, 1.5, C.ink, 0.55);
  c.line(64, 80, 64, 100, 1.5, C.ink, 0.55);
  // Crystal jade-teal spring water opening
  c.fillEllipse(64, 64, 34, 14, C.obs0, 1);
  c.strokeEllipse(64, 64, 34, 14, 2.5, C.obsHi, 0.55);
  c.glowDisc(64, 64, 26, C.cyan, 0.26);
  c.fillEllipse(64, 65, 26, 10, C.cyanMid, 1);
  c.fillEllipse(60, 64, 15, 5.5, C.cyanHi, 0.72, true);
  c.fillEllipse(58, 63, 6.5, 2.4, C.cyanCore, 0.78, true);
  // Twin dark-oak support pillars
  c.fillRoundedRect(24, 24, 10, 46, 2, C.wood1, 1);
  c.fillRoundedRect(94, 24, 10, 46, 2, C.wood1, 1);
  c.strokeRoundedRect(24, 24, 10, 46, 2, 2.0, C.ink, 0.92);
  c.strokeRoundedRect(94, 24, 10, 46, 2, 2.0, C.ink, 0.92);
  // Weathered slate-shingle roof
  c.fillPolygon(
    [
      [10, 32],
      [64, 6],
      [118, 32],
    ],
    (_x, py) => {
      const col = lerpRgb(C.obs4, C.obs1, (py - 6) / 26);
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    3.5
  );
  c.line(14, 31, 114, 31, 2.0, C.woodHi, 0.65);
  c.save(OUT_TILES, 'well');
}

// Pillar & Rubble
{
  const p = new AACanvas(128, 128, 2);
  p.fillEllipse(64, 112, 36, 11, C.ink, 0.55);
  // Plinth base
  p.fillRoundedRect(24, 94, 80, 20, 4, C.obs2, 1);
  p.strokeRoundedRect(24, 94, 80, 20, 4, 3.0, C.ink, 0.95);
  // Fluted basalt shaft
  p.fillRoundedRect(34, 16, 60, 82, 4, (px) => {
    const t = Math.abs(px - 52) / 42;
    const col = lerpRgb(C.obs5, C.obs1, t);
    return [col[0], col[1], col[2], 1];
  });
  p.strokeRoundedRect(34, 16, 60, 82, 4, 3.0, C.ink, 0.95);
  p.line(48, 22, 48, 92, 1.6, C.obsSpec, 0.3);
  p.line(64, 22, 64, 92, 1.4, C.ink, 0.38);
  p.line(80, 22, 80, 92, 1.8, C.ink, 0.55);
  // Tarnished bronze collar band & carved diamond emblem
  p.fillRoundedRect(34, 51, 60, 10, 1, C.goldDark, 0.95);
  p.line(34, 51, 94, 51, 1.3, C.goldMid, 0.75);
  p.fillPolygon(
    [
      [64, 46],
      [71, 56],
      [64, 66],
      [57, 56],
    ],
    C.obs1,
    C.gold,
    1.8
  );
  // Capital crown
  p.fillRoundedRect(22, 6, 84, 16, 4, C.obs3, 1);
  p.strokeRoundedRect(22, 6, 84, 16, 4, 3.0, C.ink, 0.95);
  p.line(26, 8.5, 102, 8.5, 1.6, C.obsSpec, 0.48);
  p.save(OUT_TILES, 'pillar');

  const rb = new AACanvas(128, 128, 2);
  rb.fillEllipse(64, 98, 46, 16, C.ink, 0.48);
  rb.fillPolygon(
    [
      [18, 94],
      [26, 66],
      [54, 62],
      [62, 92],
      [34, 104],
    ],
    C.obs2,
    C.ink,
    3.0
  );
  rb.fillPolygon(
    [
      [58, 98],
      [72, 70],
      [104, 74],
      [112, 96],
      [82, 106],
    ],
    C.obs1,
    C.ink,
    3.0
  );
  rb.fillPolygon(
    [
      [42, 70],
      [54, 46],
      [78, 50],
      [82, 74],
    ],
    C.obs3,
    C.ink,
    2.8
  );
  rb.line(54, 48, 76, 52, 1.8, C.obsSpec, 0.42);
  rb.line(28, 68, 52, 64, 1.6, C.obsSpec, 0.36);
  rb.save(OUT_TILES, 'rubble');
}

// Chests & Crate
for (const open of [false, true]) {
  const c = new AACanvas(128, 128, 2);
  c.fillEllipse(64, 108, 44, 12, C.ink, 0.5);
  // Dark-oak body
  c.fillRoundedRect(22, 58, 84, 48, 6, (_x, py) => {
    const col = lerpRgb(C.wood2, C.wood0, (py - 58) / 48);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(22, 58, 84, 48, 6, 3.2, C.ink, 0.95);
  // Forged iron & tarnished bronze straps
  c.fillRoundedRect(32, 58, 10, 48, 2, C.steelDark, 1);
  c.fillRoundedRect(86, 58, 10, 48, 2, C.steelDark, 1);
  c.fillRoundedRect(22, 58, 84, 8, 2, C.goldMid, 1);
  c.strokeRoundedRect(22, 58, 84, 8, 2, 1.8, C.ink, 0.85);
  if (open) {
    c.fillRoundedRect(24, 30, 80, 30, 6, C.obs0, 1);
    c.strokeRoundedRect(24, 30, 80, 30, 6, 3.0, C.ink, 0.95);
    c.glowDisc(64, 56, 34, C.gold, 0.38);
    c.fillEllipse(64, 58, 28, 10, C.gold, 0.92);
    c.fillEllipse(64, 56, 14, 6, C.goldCore, 0.85, true);
  } else {
    c.fillRoundedRect(22, 36, 84, 24, 8, (_x, py) => {
      const col = lerpRgb(C.woodHi, C.wood0, (py - 36) / 24);
      return [col[0], col[1], col[2], 1];
    });
    c.strokeRoundedRect(22, 36, 84, 24, 8, 3.2, C.ink, 0.95);
    c.fillRoundedRect(54, 54, 20, 22, 4, C.gold, 1);
    c.strokeRoundedRect(54, 54, 20, 22, 4, 2.2, C.ink, 0.95);
    c.fillEllipse(64, 65, 3.4, 3.4, C.ink, 0.9);
  }
  c.save(OUT_TILES, open ? 'chest_open' : 'chest_closed');
}

{
  const cr = new AACanvas(128, 128, 2);
  cr.fillEllipse(64, 110, 42, 10, C.ink, 0.48);
  cr.fillRoundedRect(24, 26, 80, 80, 5, (_x, py) => {
    const col = lerpRgb(C.woodHi, C.wood0, (py - 26) / 80);
    return [col[0], col[1], col[2], 1];
  });
  cr.strokeRoundedRect(24, 26, 80, 80, 5, 3.2, C.ink, 0.95);
  cr.fillRoundedRect(36, 38, 56, 56, 3, C.wood1, 1);
  cr.strokeRoundedRect(36, 38, 56, 56, 3, 2.2, C.ink, 0.9);
  cr.line(38, 40, 90, 92, 6, C.wood2, 1);
  cr.line(38, 40, 90, 92, 1.4, C.woodHi, 0.45);
  cr.fillRoundedRect(24, 62, 80, 8, 2, C.steelDark, 1);
  cr.strokeRoundedRect(24, 62, 80, 8, 2, 1.6, C.ink, 0.85);
  cr.save(OUT_TILES, 'crate');
}

// Carved Basalt Stele & Guild Notice Plinth (`board_post`) — aged parchment & wax seal (NO sci-fi hologram!)
{
  const st = new AACanvas(128, 128, 2);
  st.fillEllipse(64, 112, 34, 10, C.ink, 0.55);
  st.fillPolygon(
    [
      [38, 110],
      [44, 24],
      [64, 10],
      [84, 24],
      [90, 110],
    ],
    (_x, py) => {
      const col = lerpRgb(C.obs4, C.obs0, (py - 10) / 100);
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    3.2
  );
  // Chiseled aged-gold & jade inscriptions
  st.line(52, 40, 76, 40, 3.0, C.goldMid, 0.82);
  st.line(56, 56, 72, 56, 3.0, C.cyan, 0.78);
  st.line(52, 72, 76, 72, 3.0, C.goldMid, 0.82);
  st.fillEllipse(64, 90, 4.2, 4.2, C.gold, 0.88);
  st.save(OUT_TILES, 'stele');

  // Weathered dark-iron & carved-stone guild notice plinth with aged parchment & wax seal
  const bp = new AACanvas(128, 128, 2);
  bp.fillEllipse(64, 114, 38, 10, C.ink, 0.55);
  // Carved stone base plinth
  bp.fillRoundedRect(38, 96, 52, 18, 4, C.obs3, 1);
  bp.strokeRoundedRect(38, 96, 52, 18, 4, 2.8, C.ink, 0.95);
  bp.line(42, 99, 86, 99, 1.5, C.obsSpec, 0.42);
  // Twin dark-iron support posts
  bp.fillRoundedRect(46, 72, 10, 28, 2, C.steelDark, 1);
  bp.strokeRoundedRect(46, 72, 10, 28, 2, 2.2, C.ink, 0.95);
  bp.fillRoundedRect(72, 72, 10, 28, 2, C.steelDark, 1);
  bp.strokeRoundedRect(72, 72, 10, 28, 2, 2.2, C.ink, 0.95);
  // Heavy dark-oak & wrought-iron framed guild notice board
  bp.fillRoundedRect(12, 14, 104, 66, 6, (_x, py) => {
    const col = lerpRgb(C.wood2, C.wood0, (py - 14) / 66);
    return [col[0], col[1], col[2], 1];
  });
  bp.strokeRoundedRect(12, 14, 104, 66, 6, 3.2, C.ink, 0.96);
  // Small peaked iron hood cornice
  bp.fillPolygon(
    [
      [8, 20],
      [64, 6],
      [120, 20],
    ],
    C.obs3,
    C.ink,
    2.6
  );
  // Recessed dark cork/oak backing
  bp.fillRoundedRect(20, 24, 88, 48, 3, C.wood0, 1);
  bp.strokeRoundedRect(20, 24, 88, 48, 3, 1.8, C.goldDark, 0.8);
  // Left pinned aged parchment bounty notice
  bp.fillPolygon(
    [
      [26, 29],
      [62, 28],
      [63, 66],
      [27, 67],
    ],
    (_x, py) => {
      const col = lerpRgb(C.parchment, C.parchmentShadow, (py - 28) / 40);
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    1.8
  );
  bp.line(31, 37, 57, 37, 2.0, C.parchmentInk, 0.78);
  bp.line(31, 45, 54, 45, 1.5, C.parchmentInk, 0.65);
  bp.line(31, 52, 56, 52, 1.5, C.parchmentInk, 0.65);
  bp.line(31, 59, 46, 59, 1.5, C.parchmentInk, 0.55);
  // Crimson wax seal on parchment
  bp.fillEllipse(53, 59, 4.2, 4.2, C.crimson, 0.96);
  bp.strokeEllipse(53, 59, 4.2, 4.2, 1.0, C.crimsonDark, 0.9);
  // Right pinned smaller quest notice with gold rune crest
  bp.fillPolygon(
    [
      [69, 30],
      [101, 32],
      [99, 64],
      [68, 62],
    ],
    (_x, py) => {
      const col = lerpRgb(C.parchment, C.parchmentShadow, (py - 30) / 36);
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    1.8
  );
  bp.line(73, 40, 95, 41, 1.8, C.parchmentInk, 0.72);
  bp.line(73, 48, 93, 49, 1.5, C.parchmentInk, 0.6);
  bp.fillPolygon(
    [
      [84, 52],
      [89, 57],
      [84, 62],
      [79, 57],
    ],
    C.gold,
    C.ink,
    1.0
  );
  // Brass tacks
  bp.fillEllipse(44, 30, 2.2, 2.2, C.goldHi, 0.95);
  bp.fillEllipse(85, 32, 2.2, 2.2, C.goldHi, 0.95);
  // Corner iron brackets
  for (const [bx, by] of [
    [13, 15],
    [107, 15],
    [13, 71],
    [107, 71],
  ] as Pt[]) {
    bp.fillRoundedRect(bx, by, 8, 8, 1, C.steelMid, 1);
  }
  bp.save(OUT_TILES, 'board_post');
}

// Pressure Plate & Levers
{
  const pp = new AACanvas(128, 128, 2);
  pp.fillRoundedRect(22, 22, 84, 84, 8, (_x, py) => {
    const col = lerpRgb(C.obs4, C.obs1, (py - 22) / 84);
    return [col[0], col[1], col[2], 1];
  });
  pp.strokeRoundedRect(22, 22, 84, 84, 8, 3.2, C.ink, 0.95);
  pp.strokeRoundedRect(29, 29, 70, 70, 5, 1.8, C.steel, 0.48);
  for (const [rx, ry] of [
    [32, 32],
    [96, 32],
    [32, 96],
    [96, 96],
  ] as Pt[]) {
    pp.fillEllipse(rx, ry, 3.8, 3.8, C.ink, 0.85);
    pp.fillEllipse(rx - 0.5, ry - 0.5, 2.6, 2.6, C.rust, 0.92);
  }
  pp.save(OUT_TILES, 'pressure_plate');

  for (const on of [false, true]) {
    const lv = new AACanvas(128, 128, 2);
    lv.fillEllipse(64, 108, 30, 8, C.ink, 0.5);
    lv.fillRoundedRect(38, 82, 52, 28, 6, C.obs3, 1);
    lv.strokeRoundedRect(38, 82, 52, 28, 6, 3.0, C.ink, 0.95);
    const tx = on ? 88 : 40;
    lv.line(64, 88, tx, 38, 8, C.ink, 0.95);
    lv.line(64, 88, tx, 38, 5, C.steel, 1);
    const orb = on ? C.goldHi : C.crimson;
    lv.glowDisc(tx, 34, 18, orb, 0.3);
    lv.fillEllipse(tx, 34, 10, 10, orb, 1);
    lv.strokeEllipse(tx, 34, 10, 10, 2.5, C.ink, 0.92);
    lv.fillEllipse(tx - 2.6, 31.2, 3.0, 3.0, C.goldCore, 0.78);
    lv.save(OUT_TILES, on ? 'lever_on' : 'lever_off');
  }
}

// ============================================================================
// Forged Iron & Weathered Dungeon Traps (128x128)
// ============================================================================

// Recessed Spike Trap
{
  const c = new AACanvas(128, 128, 2);
  c.fillRoundedRect(18, 18, 92, 92, 10, (_x, py) => {
    const col = lerpRgb(C.steelMid, C.obs0, (py - 18) / 92);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(18, 18, 92, 92, 10, 3.2, C.ink, 0.95);
  c.fillRoundedRect(28, 28, 72, 72, 6, C.obs0, 1);
  c.strokeRoundedRect(28, 28, 72, 72, 6, 2.2, C.steel, 0.42);
  const pos = [42, 64, 86];
  for (const hy of pos) {
    for (const hx of pos) {
      c.fillEllipse(hx, hy, 7.5, 7.5, C.void, 1);
      c.strokeEllipse(hx, hy, 7.5, 7.5, 1.8, C.steel, 0.6);
      c.fillEllipse(hx, hy + 1, 2.8, 2.8, C.steelHi, 0.7);
    }
  }
  for (const [rx, ry] of [
    [24, 24],
    [104, 24],
    [24, 104],
    [104, 104],
  ] as Pt[]) {
    c.fillEllipse(rx, ry, 3.0, 3.0, C.rust, 0.85);
  }
  c.save(OUT_TILES, 'spike_trap');
}

// Armed Spike Trap (brushed forged steel spikes + muted rust/dried-crimson tips)
{
  const c = new AACanvas(128, 128, 2);
  c.fillRoundedRect(18, 22, 92, 88, 10, C.obs1, 1);
  c.strokeRoundedRect(18, 22, 92, 88, 10, 3.2, C.ink, 0.95);
  c.fillRoundedRect(28, 32, 72, 68, 6, C.obs0, 1);
  const spikes: Array<[number, number, number]> = [
    [40, 58, 36],
    [64, 54, 42],
    [88, 58, 36],
    [42, 94, 38],
    [86, 94, 38],
    [64, 98, 44],
  ];
  for (const [sx, sy, h] of spikes) {
    c.fillEllipse(sx, sy + 2, 9.5, 4.5, C.void, 0.94);
    c.fillEllipse(sx, sy + 1, 7.5, 3.0, C.crimsonDark, 0.45);
    // Blackened forged steel left lit facet
    c.fillTriangle(sx - 8, sy, sx, sy - h, sx, sy + 2, C.steelSpec, C.ink, 1.8);
    // Tarnished dark-iron right shadow facet
    c.fillTriangle(sx, sy + 2, sx, sy - h, sx + 8, sy, C.steelMid, C.ink, 1.8);
    // Dried-blood / rust patina on tips & lower collar
    c.fillTriangle(sx - 3.6, sy - h + 14, sx, sy - h, sx + 3.6, sy - h + 14, C.crimsonMid, C.ink, 0.8);
    c.fillTriangle(sx - 1.9, sy - h + 7, sx, sy - h, sx + 1.9, sy - h + 7, C.rust);
  }
  c.save(OUT_TILES, 'spike_trap_armed');
}

// Poison Vent (moss-bronze venom grate)
{
  const c = new AACanvas(128, 128, 2);
  c.glowDisc(64, 64, 42, C.venom, 0.22);
  c.fillEllipse(64, 64, 46, 42, C.goldDark, 1);
  c.strokeEllipse(64, 64, 46, 42, 3.5, C.ink, 0.95);
  c.strokeEllipse(64, 64, 40, 36, 3.0, C.goldMid, 0.6);
  c.fillEllipse(64, 64, 33, 29, C.venomDark, 1);
  c.fillEllipse(64, 64, 24, 20, C.venomMid, 0.92);
  c.fillEllipse(60, 62, 13, 10, C.venom, 0.78);
  c.fillEllipse(58, 60, 5, 4, C.venomHi, 0.68);
  // Weathered bronze grate bars
  for (const gy of [48, 64, 80]) {
    c.fillRoundedRect(32, gy - 3.5, 64, 7, 2, C.steelDark, 1);
    c.line(34, gy - 1.5, 94, gy - 1.5, 1.3, C.goldMid, 0.55);
  }
  c.fillRoundedRect(60.5, 36, 7, 56, 2, C.steelDark, 1);
  c.line(62.5, 38, 62.5, 90, 1.3, C.goldMid, 0.5);
  for (const [rx, ry] of [
    [64, 26],
    [64, 102],
    [24, 64],
    [104, 64],
  ] as Pt[]) {
    c.fillEllipse(rx, ry, 3.2, 3.2, C.goldMid, 0.85);
  }
  c.save(OUT_TILES, 'poison_vent');
}

// Flame Jet (soot-charred brass nozzle + deep ember core)
{
  const c = new AACanvas(128, 128, 2);
  c.glowDisc(64, 64, 44, C.crimsonHi, 0.24);
  c.fillEllipse(64, 64, 46, 42, C.obs1, 1);
  c.strokeEllipse(64, 64, 46, 42, 3.5, C.ink, 0.95);
  c.strokeEllipse(64, 64, 38, 34, 3.0, C.goldDark, 0.72);
  c.fillEllipse(64, 64, 24, 21, C.crimsonDark, 1);
  c.fillEllipse(64, 64, 15, 13, C.crimson, 0.92);
  c.fillEllipse(64, 64, 9, 8, C.goldHi, 0.9, true);
  c.fillEllipse(64, 64, 4.2, 3.8, C.goldCore, 0.92, true);
  for (const [vx, vy] of [
    [64, 34],
    [64, 94],
    [32, 64],
    [96, 64],
  ] as Pt[]) {
    c.fillEllipse(vx, vy, 6, 5, C.obs0, 1);
    c.strokeEllipse(vx, vy, 6, 5, 1.8, C.goldDark, 0.88);
    c.fillEllipse(vx, vy, 2.5, 2.1, C.gold, 0.8);
  }
  c.save(OUT_TILES, 'flame_jet');
}

// Snare Trap (rusted toothed forged-iron bear-trap jaws + bronze trigger pan)
{
  const c = new AACanvas(128, 128, 2);
  // Forged spring arms
  c.fillRoundedRect(8, 56, 26, 16, 4, C.steelDark, 1);
  c.strokeRoundedRect(8, 56, 26, 16, 4, 2.5, C.ink, 0.95);
  c.fillRoundedRect(94, 56, 26, 16, 4, C.steelDark, 1);
  c.strokeRoundedRect(94, 56, 26, 16, 4, 2.5, C.ink, 0.95);
  // Crossbar
  c.line(28, 64, 100, 64, 6, C.obs1, 1);
  c.line(64, 32, 64, 96, 5, C.obs1, 1);
  // Outer rusted-iron jaw ring
  c.strokeEllipse(64, 64, 38, 34, 8, C.steelDark, 1);
  c.strokeEllipse(64, 64, 38, 34, 3.6, C.rust, 0.62);
  c.strokeEllipse(64, 64, 42, 38, 2.2, C.ink, 0.95);
  // Sharp inward forged teeth
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    if (Math.abs(Math.sin(ang)) < 0.25) continue;
    const ox = 64 + Math.cos(ang) * 38;
    const oy = 64 + Math.sin(ang) * 34;
    const tx = 64 + Math.cos(ang) * 24;
    const ty = 64 + Math.sin(ang) * 21;
    const px = -Math.sin(ang) * 5;
    const py = Math.cos(ang) * 5;
    c.fillTriangle(ox - px, oy - py, tx, ty, ox + px, oy + py, i % 3 === 0 ? C.rust : C.steelHi, C.ink, 1.8);
  }
  // Weathered bronze trigger pan
  c.fillEllipse(64, 64, 14, 12, C.steelDark, 1);
  c.strokeEllipse(64, 64, 14, 12, 2.4, C.ink, 0.95);
  c.fillEllipse(64, 64, 6, 5, C.rust, 0.92);
  c.save(OUT_TILES, 'snare_trap');
}

// ============================================================================
// Nature, Fences, Props, Trees, Lanterns, Torches, Dummy, Blood
// ============================================================================

// Bushes (128x128) — rich twilight-emerald / pine painterly foliage
for (let v = 0; v < 2; v++) {
  const c = new AACanvas(128, 128, 2);
  c.fillEllipse(64, 98, 44, 16, C.ink, 0.5);
  const clusters: Array<[number, number, number, number, RGB]> = [
    [64, 72, 42, 30, C.meadow0],
    [42, 76, 26, 22, C.meadow1],
    [86, 76, 26, 22, C.meadow1],
    [62, 64, 30, 22, C.meadow2],
    [52, 56, 20, 14, C.meadow3],
    [76, 58, 16, 12, C.meadow3],
    [48, 50, 12, 8, C.meadowHi],
  ];
  for (const [cx, cy, rx, ry, col] of clusters) {
    c.fillEllipse(cx, cy, rx, ry, col, 1);
  }
  if (v === 1) {
    // Muted wild crimson & ivory berries (no neon cyan!)
    for (const [bx, by, col] of [
      [42, 70, C.crimson],
      [68, 58, C.ivoryPetal],
      [84, 72, C.crimson],
      [56, 78, C.amberPetal],
    ] as Array<[number, number, RGB]>) {
      c.fillEllipse(bx, by, 3.6, 3.6, col, 0.96);
      c.fillEllipse(bx - 1, by - 1, 1.3, 1.3, C.goldCore, 0.72);
    }
  }
  c.applyInkOutline(1.8);
  c.save(OUT_TILES, `bush_${v}`);
}

// Fences (128x128) — weathered dark oak & forged iron caps
{
  const fh = new AACanvas(128, 128, 2);
  fh.fillRoundedRect(0, 44, 128, 16, 2, C.wood2, 1);
  fh.strokeRoundedRect(0, 44, 128, 16, 2, 2.2, C.ink, 0.92);
  fh.line(0, 47, 128, 47, 1.8, C.woodHi, 0.58);
  fh.fillRoundedRect(0, 80, 128, 16, 2, C.wood2, 1);
  fh.strokeRoundedRect(0, 80, 128, 16, 2, 2.2, C.ink, 0.92);
  fh.line(0, 83, 128, 83, 1.8, C.woodHi, 0.58);
  for (const px of [16, 92]) {
    fh.fillRoundedRect(px, 24, 20, 88, 3, C.wood1, 1);
    fh.strokeRoundedRect(px, 24, 20, 88, 3, 2.6, C.ink, 0.95);
    fh.line(px + 4, 28, px + 4, 108, 2.2, C.woodHi, 0.45);
  }
  fh.save(OUT_TILES, 'fence_h');

  const fv = new AACanvas(128, 128, 2);
  fv.fillRoundedRect(52, 0, 24, 128, 2, C.wood1, 1);
  fv.strokeRoundedRect(52, 0, 24, 128, 2, 2.6, C.ink, 0.95);
  fv.line(58, 0, 58, 128, 2.6, C.woodHi, 0.45);
  for (const ry of [32, 86]) {
    fv.fillRoundedRect(46, ry, 36, 12, 2, C.wood2, 1);
    fv.strokeRoundedRect(46, ry, 36, 12, 2, 2.2, C.ink, 0.92);
  }
  fv.save(OUT_TILES, 'fence_v');

  const fp = new AACanvas(128, 128, 2);
  fp.fillEllipse(64, 112, 22, 7, C.ink, 0.45);
  fp.fillRoundedRect(48, 28, 32, 86, 4, C.wood1, 1);
  fp.strokeRoundedRect(48, 28, 32, 86, 4, 2.8, C.ink, 0.95);
  fp.line(54, 32, 54, 110, 2.6, C.woodHi, 0.48);
  fp.fillRoundedRect(42, 24, 44, 10, 3, C.steelDark, 1);
  fp.strokeRoundedRect(42, 24, 44, 10, 3, 2.2, C.ink, 0.95);
  fp.save(OUT_TILES, 'fence_post');
}

// Oak Tree (`tree_0`, 192x256) — sculpted gnarled dark-bark trunk & twilight-emerald painterly canopy
{
  const c = new AACanvas(192, 256, 2);
  const rnd = makeRng(3400);
  c.fillEllipse(96, 232, 46, 13, C.ink, 0.52);
  c.fillPolygon(
    [
      [62, 232],
      [78, 206],
      [82, 142],
      [72, 118],
      [120, 118],
      [110, 142],
      [114, 206],
      [130, 232],
      [108, 224],
      [96, 234],
      [84, 224],
    ],
    (px) => {
      const col = lerpRgb(C.woodHi, C.wood0, smoothstep(74, 122, px));
      return [col[0], col[1], col[2], 1];
    },
    C.ink,
    3.0
  );
  c.curve(88, 140, 86, 182, 82, 218, 2.0, C.ink, 0.7, 10);
  c.curve(98, 144, 101, 184, 98, 222, 1.8, C.ink, 0.6, 10);
  c.curve(106, 146, 110, 188, 118, 222, 1.8, C.ink, 0.7, 10);

  const drawFoliageCluster = (cx: number, cy: number, rx: number, ry: number, baseCol: RGB, rimCol?: RGB) => {
    const pts: Pt[] = [];
    const n = 14;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2;
      const lobe = 0.78 + Math.sin(ang * 5 + cx * 0.1) * 0.14 + rnd() * 0.14;
      pts.push([cx + Math.cos(ang) * rx * lobe, cy + Math.sin(ang) * ry * lobe]);
    }
    c.fillPolygon(pts, baseCol);
    if (rimCol) {
      for (let k = 0; k < 5; k++) {
        const ang = Math.PI * (0.95 + k * 0.22);
        const lx = cx + Math.cos(ang) * rx * 0.78;
        const ly = cy + Math.sin(ang) * ry * 0.78;
        c.blade(lx, ly + 4, lx - 5, ly - 5, lx - 2, ly - 10, 6.2, baseCol, rimCol, 0.82);
      }
    }
  };

  drawFoliageCluster(96, 128, 72, 48, C.meadow0);
  drawFoliageCluster(54, 112, 42, 34, C.meadow0);
  drawFoliageCluster(138, 114, 42, 34, C.meadow0);
  drawFoliageCluster(96, 74, 58, 44, C.meadow0);
  drawFoliageCluster(96, 106, 62, 42, C.meadow1);
  drawFoliageCluster(58, 98, 34, 28, C.meadow1);
  drawFoliageCluster(132, 100, 32, 26, C.meadow1);
  drawFoliageCluster(96, 68, 50, 36, C.meadow1);
  drawFoliageCluster(82, 86, 44, 30, C.meadow2);
  drawFoliageCluster(114, 78, 32, 24, C.meadow2);
  drawFoliageCluster(62, 82, 26, 20, C.meadow2);
  drawFoliageCluster(76, 62, 32, 20, C.meadow3, C.meadowHi);
  drawFoliageCluster(106, 56, 24, 16, C.meadow3, C.meadowHi);
  drawFoliageCluster(56, 76, 18, 13, C.meadowHi, C.meadowRim);
  drawFoliageCluster(82, 46, 20, 12, C.meadowHi, C.meadowRim);

  c.applyInkOutline(2.0);
  c.save(OUT_SPRITES, 'tree_0');
}

// Pine Tree (`tree_1`, 192x256)
{
  const c = new AACanvas(192, 256, 2);
  c.fillEllipse(96, 234, 34, 11, C.ink, 0.5);
  c.fillRoundedRect(82, 178, 28, 56, 3, (px) => {
    const col = lerpRgb(C.woodHi, C.wood0, (px - 82) / 28);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(82, 178, 28, 56, 3, 2.8, C.ink, 0.95);
  const tiers: Array<[number, number, number]> = [
    [194, 72, 58],
    [152, 60, 54],
    [110, 48, 50],
    [68, 34, 48],
  ];
  for (const [by, hw, h] of tiers) {
    c.fillPolygon(
      [
        [96 - hw, by],
        [96, by - h],
        [96 + hw, by],
        [96 + hw * 0.45, by - 6],
        [96, by + 6],
        [96 - hw * 0.45, by - 6],
      ],
      (px, py) => {
        const left = clamp((96 - px) / hw, -1, 1);
        const top = clamp((by - py) / h, 0, 1);
        let col = lerpRgb(C.meadow0, C.meadow2, top * 0.7 + left * 0.35);
        if (left > 0.25 && top > 0.4) col = lerpRgb(col, C.meadowHi, 0.62);
        return [col[0], col[1], col[2], 1];
      },
      C.ink,
      2.6
    );
  }
  c.applyInkOutline(1.8);
  c.save(OUT_SPRITES, 'tree_1');
}

// Wrought-Iron Street Lantern with Moody Ember-Orange Candlelight (`lantern_0`, `lantern_1`, 128x192)
for (let f = 0; f < 2; f++) {
  const c = new AACanvas(128, 192, 2);
  const haloR = 38 + f * 7;
  c.glowDisc(92, 72, haloR, C.goldHi, 0.28 + f * 0.1);
  c.glowDisc(92, 72, 18 + f * 3, C.goldCore, 0.16 + f * 0.06);
  c.fillEllipse(64, 178, 22, 7, C.ink, 0.62);
  // Ornate wrought-iron post & bracket
  c.fillRoundedRect(48, 166, 32, 14, 3, C.steelDark, 1);
  c.strokeRoundedRect(48, 166, 32, 14, 3, 2.5, C.ink, 0.95);
  c.fillRoundedRect(56, 36, 16, 134, 3, (px) => {
    const col = lerpRgb(C.steel, C.steelDark, (px - 56) / 16);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(56, 36, 16, 134, 3, 2.6, C.ink, 0.95);
  c.curve(64, 42, 78, 20, 92, 46, 7, C.steelDark, 1, 14);
  c.curve(64, 42, 78, 20, 92, 46, 2.0, C.steelHi, 0.42, 14);
  // Lantern cage & brooding ember-orange glass flame
  c.fillRoundedRect(76, 48, 32, 46, 6, (_x, py) => {
    const col = lerpRgb(C.goldHi, C.goldDark, (py - 48) / 46);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(76, 48, 32, 46, 6, 3.0, C.ink, 0.95);
  c.fillEllipse(92, 72 + f * 1.2, 8.2, 13.5, C.goldHi, 0.88, true);
  c.fillEllipse(92, 70 + f * 1.2, 4.2, 7.8, C.goldCore, 0.9, true);
  // Vertical iron cage bar
  c.line(92, 48, 92, 94, 1.8, C.ink, 0.75);
  c.fillRoundedRect(72, 44, 40, 8, 3, C.steelDark, 1);
  c.fillRoundedRect(72, 92, 40, 8, 3, C.steelDark, 1);
  c.save(OUT_SPRITES, `lantern_${f}`);
}

// Wall Sconce Torch (`torch_0`, `torch_1`, 128x128)
for (let f = 0; f < 2; f++) {
  const c = new AACanvas(128, 128, 2);
  c.glowDisc(64, 42, 42 + f * 6, C.goldHi, 0.36 + f * 0.1);
  c.fillRoundedRect(56, 58, 16, 46, 3, C.steelDark, 1);
  c.strokeRoundedRect(56, 58, 16, 46, 3, 2.6, C.ink, 0.95);
  c.fillPolygon(
    [
      [44, 52],
      [84, 52],
      [74, 66],
      [54, 66],
    ],
    C.steelMid,
    C.ink,
    2.6
  );
  // Painterly amber-crimson flame
  const sway = f === 0 ? -4 : 4;
  c.fillPolygon(
    [
      [46, 52],
      [52, 30],
      [64 + sway, 10 - f * 4],
      [76, 30],
      [82, 52],
    ],
    C.crimsonHi,
    C.ink,
    1.6
  );
  c.fillPolygon(
    [
      [52, 52],
      [56, 34],
      [64 + sway * 0.6, 20 - f * 2],
      [72, 34],
      [76, 52],
    ],
    C.goldHi
  );
  c.fillEllipse(64, 44, 7, 10, C.goldCore, 0.98, true);
  c.save(OUT_SPRITES, `torch_${f}`);
}

// Training Dummy (`dummy`, 128x192) — worn leather/linen & dark oak
{
  const c = new AACanvas(128, 192, 2);
  c.fillEllipse(64, 178, 34, 9, C.ink, 0.5);
  c.fillRoundedRect(34, 166, 60, 14, 4, C.wood1, 1);
  c.strokeRoundedRect(34, 166, 60, 14, 4, 2.8, C.ink, 0.95);
  c.fillRoundedRect(56, 130, 16, 42, 3, C.wood2, 1);
  c.strokeRoundedRect(56, 130, 16, 42, 3, 2.6, C.ink, 0.95);
  c.fillRoundedRect(24, 80, 80, 14, 4, C.wood2, 1);
  c.strokeRoundedRect(24, 80, 80, 14, 4, 2.8, C.ink, 0.95);
  // Padded dark-leather / canvas torso
  c.fillRoundedRect(40, 66, 48, 70, 10, (px) => {
    const col = lerpRgb(C.parchmentShadow, C.leather1, (px - 40) / 48);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeRoundedRect(40, 66, 48, 70, 10, 2.8, C.ink, 0.95);
  // Head
  c.fillEllipse(64, 46, 20, 22, (px, py) => {
    const t = clamp(((px - 44) / 40) * 0.65 + ((py - 24) / 44) * 0.35, 0, 1);
    const col = lerpRgb(C.parchment, C.leather1, t);
    return [col[0], col[1], col[2], 1];
  });
  c.strokeEllipse(64, 46, 20, 22, 2.8, C.ink, 0.95);
  // Faded painted crimson target ring
  c.fillEllipse(64, 96, 15, 15, C.parchment, 0.92);
  c.strokeEllipse(64, 96, 15, 15, 2.0, C.ink, 0.9);
  c.fillEllipse(64, 96, 9.5, 9.5, C.crimson, 0.92);
  c.fillEllipse(64, 96, 4.0, 4.0, C.parchment, 0.95);
  c.save(OUT_SPRITES, 'dummy');
}

// Grounded Dried-Crimson Blood Splatters (`blood_1..3`, 128x128)
for (let v = 1; v <= 3; v++) {
  const c = new AACanvas(128, 128, 2);
  const rnd = makeRng(2100 + v * 131);
  const count = 6 + v * 4;
  for (let i = 0; i < count; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = rnd() * (24 + v * 8);
    const bx = 64 + Math.cos(ang) * dist;
    const by = 64 + Math.sin(ang) * dist * 0.78;
    const rx = 4 + rnd() * (7 + v * 2);
    const ry = rx * (0.6 + rnd() * 0.45);
    const col = rnd() < 0.35 ? C.crimson : C.crimsonDark;
    c.fillEllipse(bx, by, rx, ry, col, 0.82);
    if (rnd() < 0.32) {
      c.fillEllipse(bx - 1, by - 1, rx * 0.38, ry * 0.32, C.crimsonMid, 0.5);
    }
  }
  c.save(OUT_SPRITES, `blood_${v}`);
}

// ============================================================================
// Realistic Forged-Steel Weapons & Shields (EXACT 4x dimensions matching WEAPON_SPECS!)
// ============================================================================

const WEAPON_OUTLINE = hexRgb('#090a0e');
const BLADE_EDGE = hexRgb('#adb6c0');
const BLADE_MID = hexRgb('#707884');
const BLADE_DARK = hexRgb('#3e444f');
const FULLER_COL = hexRgb('#1d2129');

// Sword (112x112, 4x of 28x28, grip pivot 26,86)
{
  const c = new AACanvas(112, 112, 2);
  // Aged brass pommel
  c.fillEllipse(16, 98, 6.8, 6.3, C.gold, 1);
  c.fillEllipse(14.5, 96.5, 2.6, 2.2, C.goldCore, 0.55);
  c.strokeEllipse(16, 98, 6.8, 6.3, 2.0, WEAPON_OUTLINE, 0.95);
  // Worn dark-leather wrapped grip
  c.line(20, 93, 35, 78, 9.2, C.leather0, 1);
  c.line(20, 93, 35, 78, 4.4, C.leather2, 0.85);
  for (const t of [0.22, 0.48, 0.74]) {
    const gx = lerp(20, 35, t);
    const gy = lerp(93, 78, t);
    c.line(gx - 3.6, gy - 3.6, gx + 3.6, gy + 3.6, 1.5, C.leather0, 0.92);
    c.line(gx - 2.6, gy - 2.6, gx + 2.6, gy + 2.6, 0.9, C.goldMid, 0.55);
  }
  // Weathered dark-iron crossguard
  c.fillPolygon(
    [
      [21, 65],
      [26, 62],
      [50, 86],
      [47, 91],
    ],
    C.steelDark,
    WEAPON_OUTLINE,
    2.0
  );
  c.line(24, 64, 48, 88, 1.5, C.steelHi, 0.55);
  // Brushed forged-steel longsword blade
  c.fillPolygon(
    [
      [33, 72],
      [88, 17],
      [98, 14],
      [95, 24],
      [40, 79],
    ],
    BLADE_MID,
    WEAPON_OUTLINE,
    2.0
  );
  // Bright honed upper-left cutting edge bevel
  c.fillPolygon(
    [
      [33, 72],
      [88, 17],
      [98, 14],
      [36.5, 75.5],
    ],
    BLADE_EDGE
  );
  // Dark shadow lower-right edge facet
  c.fillPolygon(
    [
      [40, 79],
      [95, 24],
      [98, 14],
      [37.2, 76.2],
    ],
    BLADE_DARK,
    undefined,
    0,
    0.58
  );
  // Realistic dark gunmetal fuller channel (NO cyan glow blob!)
  c.line(42, 70, 86, 26, 2.8, FULLER_COL, 0.9);
  c.line(43, 69, 85, 27, 0.9, BLADE_EDGE, 0.42);
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_sword');
}

// Dagger (96x96, 4x of 24x24, grip pivot 26,70)
{
  const c = new AACanvas(96, 96, 2);
  // Aged brass pommel
  c.fillEllipse(18, 78, 5.2, 5.2, C.gold, 1);
  c.strokeEllipse(18, 78, 5.2, 5.2, 1.8, WEAPON_OUTLINE, 0.95);
  // Dark-leather wrapped grip
  c.line(22, 74, 34, 62, 7.6, C.leather0, 1);
  c.line(22, 74, 34, 62, 3.4, C.leather2, 0.85);
  // Weathered dark-iron crossguard
  c.fillPolygon(
    [
      [21, 52],
      [26, 49],
      [47, 70],
      [44, 75],
    ],
    C.steelDark,
    WEAPON_OUTLINE,
    1.8
  );
  c.line(24, 51, 45, 72, 1.2, C.steelHi, 0.5);
  // Brushed forged-steel dagger blade
  c.fillPolygon(
    [
      [33, 56],
      [68, 21],
      [78, 18],
      [75, 28],
      [40, 63],
    ],
    BLADE_MID,
    WEAPON_OUTLINE,
    1.9
  );
  c.fillPolygon(
    [
      [33, 56],
      [68, 21],
      [78, 18],
      [36.5, 59.5],
    ],
    BLADE_EDGE
  );
  // Gunmetal fuller ridge (NO cyan glow blob!)
  c.line(40, 56, 68, 28, 2.2, FULLER_COL, 0.88);
  c.line(41, 55, 67, 29, 0.8, BLADE_EDGE, 0.4);
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_dagger');
}

// Spear (144x144, 4x of 36x36, grip pivot 56,88)
{
  const c = new AACanvas(144, 144, 2);
  // Dark ash / ironwood shaft
  c.line(14, 130, 102, 42, 8.2, WEAPON_OUTLINE, 0.95);
  c.line(14, 130, 102, 42, 5.4, C.wood2, 1);
  c.line(13, 129, 101, 41, 1.6, C.woodHi, 0.55);
  // Worn dark-leather grip wrap near pivot (56,88)
  c.line(45, 99, 66, 78, 7.6, C.leather0, 1);
  c.line(45, 99, 66, 78, 2.8, C.leather2, 0.72);
  // Forged iron butt cap
  c.fillEllipse(14, 130, 4.8, 4.8, C.steelMid, 1);
  c.strokeEllipse(14, 130, 4.8, 4.8, 1.5, WEAPON_OUTLINE, 0.92);
  // Aged brass socket collar
  c.fillEllipse(100, 44, 7.2, 7.2, C.goldMid, 1);
  c.strokeEllipse(100, 44, 7.2, 7.2, 1.8, WEAPON_OUTLINE, 0.95);
  // Brushed forged-steel leaf spearhead (NO cyan glow blob!)
  c.fillPolygon(
    [
      [96, 40],
      [112, 16],
      [136, 8],
      [128, 32],
      [104, 48],
    ],
    BLADE_MID,
    WEAPON_OUTLINE,
    2.0
  );
  c.fillPolygon(
    [
      [96, 40],
      [112, 16],
      [136, 8],
      [100, 44],
    ],
    BLADE_EDGE
  );
  c.line(102, 42, 128, 16, 2.2, FULLER_COL, 0.85);
  c.line(103, 41, 127, 17, 0.8, BLADE_EDGE, 0.45);
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_spear');
}

// Bow (96x112, 4x of 24x28, RIGHT-facing! grip pivot 60,56, string at x=32)
{
  const c = new AACanvas(96, 112, 2);
  // Natural taut hemp/sinew bowstring on left
  c.line(32, 14, 32, 98, 2.2, C.parchmentShadow, 0.92);
  c.line(32, 14, 32, 98, 0.9, C.parchment, 0.85);
  // Dark laminated yew/ironwood recurve limbs curving right to x=60 at center y=56
  c.curve(32, 14, 88, 56, 32, 98, 10.5, WEAPON_OUTLINE, 0.95, 28);
  c.curve(32, 14, 88, 56, 32, 98, 6.2, C.wood2, 1, 28);
  c.curve(34, 16, 89, 56, 34, 96, 2.2, C.woodHi, 0.65, 28);
  // Aged brass tip nocks
  c.fillEllipse(32, 14, 4.6, 4.6, C.gold, 1);
  c.strokeEllipse(32, 14, 4.6, 4.6, 1.4, WEAPON_OUTLINE, 0.9);
  c.fillEllipse(32, 98, 4.6, 4.6, C.gold, 1);
  c.strokeEllipse(32, 98, 4.6, 4.6, 1.4, WEAPON_OUTLINE, 0.9);
  // Worn dark-leather grip wrap at center (60,56)
  c.fillRoundedRect(54, 46, 12, 20, 4, C.leather1, 1);
  c.strokeRoundedRect(54, 46, 12, 20, 4, 1.8, WEAPON_OUTLINE, 0.95);
  c.line(55, 52, 65, 52, 1.2, C.leather0, 0.9);
  c.line(55, 60, 65, 60, 1.2, C.leather0, 0.9);
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_bow');
}

// Staff of Flame (112x144, 4x of 28x36, grip pivot 48,84, crystal tip ~72,20)
{
  const c = new AACanvas(112, 144, 2);
  // Gnarled dark ironwood shaft
  c.curve(30, 134, 50, 82, 68, 38, 9.6, WEAPON_OUTLINE, 0.95, 24);
  c.curve(30, 134, 50, 82, 68, 38, 6.0, C.wood2, 1, 24);
  c.curve(29, 133, 49, 81, 67, 37, 1.9, C.woodHi, 0.55, 24);
  // Dark-leather & brass grip band near pivot (48,84)
  c.line(43, 94, 53, 74, 8.2, C.leather0, 1);
  c.line(43, 94, 53, 74, 1.8, C.goldMid, 0.8);
  // Forged blackened-iron prongs cradling crystal
  c.curve(68, 42, 48, 32, 54, 14, 5.6, C.steelDark, 1, 12);
  c.curve(68, 42, 88, 36, 86, 16, 5.6, C.steelDark, 1, 12);
  c.curve(68, 42, 48, 32, 54, 14, 1.8, C.steelHi, 0.6, 12);
  c.curve(68, 42, 88, 36, 86, 16, 1.8, C.steelHi, 0.6, 12);
  // Ruby-amber crystal with subtle warm ember glint
  c.glowDisc(72, 20, 24, C.crimsonHi, 0.34);
  c.fillPolygon(
    [
      [72, 4],
      [84, 20],
      [72, 36],
      [60, 20],
    ],
    C.crimson,
    WEAPON_OUTLINE,
    2.0
  );
  c.fillPolygon(
    [
      [72, 8],
      [79, 20],
      [72, 30],
      [65, 20],
    ],
    C.goldHi
  );
  c.fillEllipse(71, 17, 4.0, 5.0, C.goldCore, 0.92, true);
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_staff');
}

// Heavy Tower Shield (96x112, 4x of 24x28, center 48,56)
{
  const c = new AACanvas(96, 112, 2);
  const pts: Pt[] = [
    [16, 10],
    [80, 10],
    [82, 70],
    [48, 104],
    [14, 70],
  ];
  c.fillPolygon(
    pts,
    (px, py) => {
      const col = lerpRgb(BLADE_MID, C.steelDark, ((px - 14) / 68) * 0.55 + ((py - 10) / 94) * 0.45);
      return [col[0], col[1], col[2], 1];
    },
    WEAPON_OUTLINE,
    2.6
  );
  // Inner recessed dark gunmetal armor panel
  const inner: Pt[] = [
    [24, 18],
    [72, 18],
    [74, 66],
    [48, 92],
    [22, 66],
  ];
  c.fillPolygon(inner, C.obs2, BLADE_MID, 1.6);
  // Tarnished brass cross crest
  c.fillRoundedRect(43, 18, 10, 74, 2, C.goldMid, 1);
  c.fillRoundedRect(22, 47, 52, 10, 2, C.goldMid, 1);
  c.line(45, 20, 45, 90, 1.6, C.goldHi, 0.55);
  // Forged steel & antique bronze central boss (no neon cyan!)
  c.fillPolygon(
    [
      [48, 38],
      [60, 52],
      [48, 66],
      [36, 52],
    ],
    C.gold,
    WEAPON_OUTLINE,
    2.0
  );
  c.fillPolygon(
    [
      [48, 43],
      [55, 52],
      [48, 61],
      [41, 52],
    ],
    C.goldCore,
    undefined,
    0,
    0.72
  );
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_shield_tower');
  c.save(OUT_SPRITES, 'weapon_shield');
}

// Round Shield (88x88, 4x of 22x22, center 44,44)
{
  const c = new AACanvas(88, 88, 2);
  c.fillEllipse(44, 44, 36, 36, C.steelDark, 1);
  c.strokeEllipse(44, 44, 36, 36, 2.8, WEAPON_OUTLINE, 0.95);
  c.fillEllipse(44, 44, 30, 30, (px) => {
    const col = lerpRgb(C.woodHi, C.wood0, (px - 14) / 60);
    return [col[0], col[1], col[2], 1];
  });
  for (const sx of [28, 44, 60]) {
    c.line(sx, 16, sx, 72, 1.8, WEAPON_OUTLINE, 0.72);
  }
  c.strokeEllipse(44, 44, 31, 31, 5.0, C.steelMid, 1);
  c.strokeEllipse(44, 44, 32, 32, 1.4, BLADE_EDGE, 0.48);
  c.fillEllipse(44, 44, 11, 11, BLADE_MID, 1);
  c.strokeEllipse(44, 44, 11, 11, 2.0, WEAPON_OUTLINE, 0.95);
  c.fillEllipse(41, 41, 3.6, 3.6, BLADE_EDGE, 0.78);
  c.applyInkOutline(0.9, WEAPON_OUTLINE);
  c.save(OUT_SPRITES, 'weapon_shield_wood');
}

// ============================================================================
// Projectiles (EXACT 4x dimensions)
// ============================================================================

for (const [name, tip, fletch, glow] of [
  ['proj_arrow_reg', BLADE_EDGE, C.parchment, undefined],
  ['proj_arrow_poison', C.venomHi, C.mossBright, C.venom],
  ['proj_arrow_para', C.goldHi, C.ivoryPetal, C.gold],
] as Array<[string, RGB, RGB, RGB | undefined]>) {
  const c = new AACanvas(64, 64, 2);
  if (glow) c.glowDisc(48, 32, 14, glow, 0.25);
  // Dark wooden shaft
  c.line(6, 32, 48, 32, 4.8, WEAPON_OUTLINE, 0.95);
  c.line(6, 32, 48, 32, 2.6, C.woodHi, 1);
  // Feather fletching
  c.fillPolygon(
    [
      [6, 32],
      [18, 22],
      [14, 32],
      [18, 42],
    ],
    fletch,
    WEAPON_OUTLINE,
    1.4
  );
  // Forged steel broadhead
  c.fillPolygon(
    [
      [42, 22],
      [60, 32],
      [42, 42],
      [46, 32],
    ],
    tip,
    WEAPON_OUTLINE,
    1.6
  );
  c.save(OUT_SPRITES, name);
}

// Fireball (80x80, 4x of 20x20)
{
  const c = new AACanvas(80, 80, 2);
  c.glowDisc(40, 40, 38, C.crimsonHi, 0.48);
  c.fillEllipse(40, 40, 28, 26, C.crimsonMid, 0.92);
  c.fillEllipse(40, 40, 22, 21, C.crimsonHi, 0.96, true);
  c.fillEllipse(40, 40, 15, 14, C.goldHi, 0.98, true);
  c.fillEllipse(39, 39, 8.5, 8.5, C.goldCore, 1, true);
  c.save(OUT_SPRITES, 'proj_fireball');
}

console.log('Dark-Fantasy × Modern Manhwa painterly world tiles, traps, props & weapons generated!');
