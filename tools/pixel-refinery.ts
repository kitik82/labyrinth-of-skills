import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { PALETTE_RGB } from '../src/content/palette.ts';

const RAW_DIR = path.resolve('raw-assets');
const OUT_SPRITES = path.resolve('public/assets/sprites');
const OUT_PORTRAITS = path.resolve('public/assets/portraits');

fs.mkdirSync(RAW_DIR, { recursive: true });
fs.mkdirSync(OUT_SPRITES, { recursive: true });
fs.mkdirSync(OUT_PORTRAITS, { recursive: true });

// Approximate perceptual RGB->Lab conversion for OKLab-like distance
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

const BAYER_2X2 = [
  [0, 2],
  [3, 1],
];

function isMagentaLike(r: number, g: number, b: number): boolean {
  // Generous detector for JPEG-compressed #FF00FF chroma background & dark purple fringe
  if (r > 155 && b > 145 && g < 115 && r + b - g * 2.2 > 160) return true;
  // Slightly darker compressed magenta along tight hair/arm crevices
  return r > 75 && b > 70 && g < 75 && r - g > 38 && b - g > 34;
}

function isStrongMagentaPocket(r: number, g: number, b: number): boolean {
  // Enclosed neon magenta gaps (wrists, armpits, claws, hair spikes) — none of the sprites wear magenta
  return r > 125 && b > 110 && g < 95 && r - g > 55 && b - g > 50;
}

function stripMagentaBackground(src: PNG) {
  const w = src.width;
  const h = src.height;
  const visited = new Uint8Array(w * h);
  const queue: number[] = [];

  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const id = y * w + x;
    if (visited[id]) return;
    const idx = id * 4;
    if (isMagentaLike(src.data[idx]!, src.data[idx + 1]!, src.data[idx + 2]!)) {
      visited[id] = 1;
      queue.push(id);
    }
  };

  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }

  // Also seed interior enclosed magenta chroma pockets
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const id = y * w + x;
      if (visited[id]) continue;
      const idx = id * 4;
      if (isStrongMagentaPocket(src.data[idx]!, src.data[idx + 1]!, src.data[idx + 2]!)) {
        visited[id] = 1;
        queue.push(id);
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const id = queue[head++]!;
    const idx = id * 4;
    src.data[idx + 3] = 0;
    const x = id % w;
    const y = (id - x) / w;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }

  // Fringe cleanup (2 passes of 1px edge removal + purple despill)
  for (let pass = 0; pass < 2; pass++) {
    const toClear: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const id = y * w + x;
        const idx = id * 4;
        if (src.data[idx + 3] === 0) continue;
        const adjTransparent =
          src.data[((y - 1) * w + x) * 4 + 3] === 0 ||
          src.data[((y + 1) * w + x) * 4 + 3] === 0 ||
          src.data[(y * w + (x - 1)) * 4 + 3] === 0 ||
          src.data[(y * w + (x + 1)) * 4 + 3] === 0;
        if (adjTransparent) {
          const r = src.data[idx]!;
          const g = src.data[idx + 1]!;
          const b = src.data[idx + 2]!;
          if (r > g + 22 && b > g + 18 && g < 130) {
            toClear.push(idx);
          } else if (pass === 1 && r > g + 10 && b > g + 10) {
            // Neutralize remaining faint magenta spill on outer edge pixels
            const avg = Math.min(r, b);
            const spill = Math.min(avg - g, 36);
            src.data[idx] = Math.max(0, r - spill);
            src.data[idx + 2] = Math.max(0, b - spill);
          }
        }
      }
    }
    for (const idx of toClear) {
      src.data[idx + 3] = 0;
    }
  }
}

function getBounds(src: PNG): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = src.width;
  let minY = src.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (src.data[(y * src.width + x) * 4 + 3]! > 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return { minX: 0, minY: 0, maxX: src.width - 1, maxY: src.height - 1 };
  return { minX, minY, maxX, maxY };
}

/**
 * Edge-safe 3x3 luminance unsharp mask on a downscaled RGBA buffer (alpha 0 or 255).
 * Only averages opaque neighbor pixels so transparent sprite edges never bleed dark halos.
 */
function sharpenBuffer(buf: Float32Array, w: number, h: number, skipMask?: Uint8Array, amount = 0.8, maxDelta = 32): Float32Array {
  const out = new Float32Array(buf.length);
  const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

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

      // 3x3 Gaussian blur kernel (1 2 1 / 2 4 2 / 1 2 1) over valid opaque neighbors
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
          sumLum += lum(buf[nIdx]!, buf[nIdx + 1]!, buf[nIdx + 2]!) * kw;
          sumW += kw;
        }
      }

      if (sumW > 0) {
        const curLum = lum(r, g, b);
        const blurLum = sumLum / sumW;
        const rawDiff = curLum - blurLum;
        // Subtle coring to avoid amplifying flat noise; clamp to prevent ringing
        let delta = Math.abs(rawDiff) < 1.5 ? 0 : rawDiff * amount;
        if (delta > maxDelta) delta = maxDelta;
        else if (delta < -maxDelta) delta = -maxDelta;
        out[idx] = Math.max(0, Math.min(255, r + delta));
        out[idx + 1] = Math.max(0, Math.min(255, g + delta));
        out[idx + 2] = Math.max(0, Math.min(255, b + delta));
      } else {
        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
      }
    }
  }
  return out;
}

function blendQuantizedWithSource(sr: number, sg: number, sb: number, pr: number, pg: number, pb: number, quantWeight = 0.65): [number, number, number] {
  const srcWeight = 1 - quantWeight;
  return [
    Math.max(0, Math.min(255, Math.round(pr * quantWeight + sr * srcWeight))),
    Math.max(0, Math.min(255, Math.round(pg * quantWeight + sg * srcWeight))),
    Math.max(0, Math.min(255, Math.round(pb * quantWeight + sb * srcWeight))),
  ];
}

function refineSprite(inputPath: string, outPath: string, targetW: number, targetH: number, isPortrait = false) {
  const raw = fs.readFileSync(inputPath);
  const src = PNG.sync.read(raw);
  if (!isPortrait) {
    stripMagentaBackground(src);
  }
  const b = isPortrait
    ? { minX: 0, minY: 0, maxX: src.width - 1, maxY: src.height - 1 }
    : getBounds(src);
  const bw = b.maxX - b.minX + 1;
  const bh = b.maxY - b.minY + 1;

  const out = new PNG({ width: targetW, height: targetH });
  out.data.fill(0);

  const availW = isPortrait ? targetW : targetW - 4;
  const availH = isPortrait ? targetH : targetH - 4;
  const scale = isPortrait ? Math.max(availW / bw, availH / bh) : Math.min(availW / bw, availH / bh);
  const drawW = Math.round(bw * scale);
  const drawH = Math.round(bh * scale);
  const offX = Math.floor((targetW - drawW) / 2);
  const offY = isPortrait ? Math.floor((targetH - drawH) / 2) : targetH - 2 - drawH;

  const downscaled = new Float32Array(targetW * targetH * 4);
  const backdropMask = isPortrait ? new Uint8Array(targetW * targetH) : undefined;

  for (let ty = 0; ty < targetH; ty++) {
    for (let tx = 0; tx < targetW; tx++) {
      const lx = tx - offX;
      const ly = ty - offY;
      if (lx < 0 || ly < 0 || lx >= drawW || ly >= drawH) continue;

      // Area sample average inside source cell for crisp downscale
      const sx0 = Math.floor(b.minX + (lx / drawW) * bw);
      const sx1 = Math.max(sx0 + 1, Math.floor(b.minX + ((lx + 1) / drawW) * bw));
      const sy0 = Math.floor(b.minY + (ly / drawH) * bh);
      const sy1 = Math.max(sy0 + 1, Math.floor(b.minY + ((ly + 1) / drawH) * bh));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let countOpaque = 0;
      let total = 0;

      for (let sy = sy0; sy < sy1 && sy < src.height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < src.width; sx++) {
          const idx = (sy * src.width + sx) * 4;
          const a = src.data[idx + 3]!;
          total++;
          if (a > 128) {
            sumR += src.data[idx]!;
            sumG += src.data[idx + 1]!;
            sumB += src.data[idx + 2]!;
            countOpaque++;
          }
        }
      }

      if (countOpaque > 0 && (isPortrait || countOpaque / Math.max(1, total) >= 0.42)) {
        const r = sumR / countOpaque;
        const g = sumG / countOpaque;
        const bl = sumB / countOpaque;
        const id = ty * targetW + tx;
        const oIdx = id * 4;
        if (isPortrait && backdropMask) {
          // Suppress Bayer dithering on dark low-saturation portrait backgrounds so backdrop stays silky-clean
          const [okL, okA, okB] = rgbToOklab(r, g, bl);
          const chroma = Math.hypot(okA, okB);
          if (okL < 0.225 && chroma < 0.032) {
            backdropMask[id] = 1;
            const dx = (tx - targetW / 2) / (targetW * 0.65);
            const dy = (ty - targetH * 0.42) / (targetH * 0.65);
            const dist = Math.min(1, Math.hypot(dx, dy));
            downscaled[oIdx] = Math.round(14 - dist * 7);
            downscaled[oIdx + 1] = Math.round(22 - dist * 12);
            downscaled[oIdx + 2] = Math.round(42 - dist * 22);
            downscaled[oIdx + 3] = 255;
            continue;
          }
        }
        downscaled[oIdx] = r;
        downscaled[oIdx + 1] = g;
        downscaled[oIdx + 2] = bl;
        downscaled[oIdx + 3] = 255;
      }
    }
  }

  // Local unsharp-mask pass BEFORE quantization for razor-sharp eyes, beards, armor edges & claws
  const sharpened = sharpenBuffer(downscaled, targetW, targetH, backdropMask, isPortrait ? 0.78 : 0.85, 30);

  for (let ty = 0; ty < targetH; ty++) {
    for (let tx = 0; tx < targetW; tx++) {
      const id = ty * targetW + tx;
      const oIdx = id * 4;
      if (sharpened[oIdx + 3]! <= 0) continue;

      const sr = sharpened[oIdx]!;
      const sg = sharpened[oIdx + 1]!;
      const sb = sharpened[oIdx + 2]!;

      if (isPortrait && backdropMask && backdropMask[id]) {
        // Silky smooth deep abyssal navy vignette backdrop untouched by dithering or quantization
        out.data[oIdx] = Math.round(sr);
        out.data[oIdx + 1] = Math.round(sg);
        out.data[oIdx + 2] = Math.round(sb);
        out.data[oIdx + 3] = 255;
        continue;
      }

      let qr = sr;
      let qg = sg;
      let qb = sb;
      if (isPortrait) {
        const d = ((BAYER_2X2[ty % 2]![tx % 2]! - 1.5) / 2) * 8;
        qr = Math.max(0, Math.min(255, sr + d));
        qg = Math.max(0, Math.min(255, sg + d));
        qb = Math.max(0, Math.min(255, sb + d));
      }

      const [pr, pg, pb] = nearestPaletteColor(qr, qg, qb);
      const [fr, fg, fb] = blendQuantizedWithSource(sr, sg, sb, pr, pg, pb, 0.65);
      out.data[oIdx] = fr;
      out.data[oIdx + 1] = fg;
      out.data[oIdx + 2] = fb;
      out.data[oIdx + 3] = 255;
    }
  }

  // Add 1px crisp manhwa ink #090c16 outline on sprites
  if (!isPortrait) {
    const copy = new Uint8Array(out.data);
    for (let y = 1; y < targetH - 1; y++) {
      for (let x = 1; x < targetW - 1; x++) {
        const idx = (y * targetW + x) * 4;
        if (copy[idx + 3]! > 0) continue;
        const adj =
          copy[((y - 1) * targetW + x) * 4 + 3]! > 0 ||
          copy[((y + 1) * targetW + x) * 4 + 3]! > 0 ||
          copy[(y * targetW + (x - 1)) * 4 + 3]! > 0 ||
          copy[(y * targetW + (x + 1)) * 4 + 3]! > 0;
        if (adj) {
          out.data[idx] = 0x09;
          out.data[idx + 1] = 0x0c;
          out.data[idx + 2] = 0x16;
          out.data[idx + 3] = 255;
        }
      }
    }
  }

  fs.writeFileSync(outPath, PNG.sync.write(out));

  // Generate white hit-flash mask for sprites
  if (!isPortrait) {
    const flash = new PNG({ width: targetW, height: targetH });
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3]! > 0) {
        flash.data[i] = 255;
        flash.data[i + 1] = 242;
        flash.data[i + 2] = 178;
        flash.data[i + 3] = 255;
      }
    }
    const flashPath = outPath.replace(/\.png$/, '_flash.png');
    fs.writeFileSync(flashPath, PNG.sync.write(flash));
  }
}

// ---------- Fallback procedural sprites (for cohesive backup if any raw AI asset is absent) ----------
function makeFallbackSprite(name: string, w: number, h: number, draw: (p: PNG) => void) {
  const outPath = path.join(OUT_SPRITES, `${name}.png`);
  const p = new PNG({ width: w, height: h });
  p.data.fill(0);
  draw(p);
  fs.writeFileSync(outPath, PNG.sync.write(p));
  const flash = new PNG({ width: w, height: h });
  for (let i = 0; i < p.data.length; i += 4) {
    if (p.data[i + 3]! > 0) {
      flash.data[i] = 255;
      flash.data[i + 1] = 242;
      flash.data[i + 2] = 178;
      flash.data[i + 3] = 255;
    }
  }
  fs.writeFileSync(outPath.replace(/\.png$/, '_flash.png'), PNG.sync.write(flash));
}

function drawRect(p: PNG, x: number, y: number, w: number, h: number, hex: string) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      if (px < 0 || py < 0 || px >= p.width || py >= p.height) continue;
      const idx = (py * p.width + px) * 4;
      p.data[idx] = r;
      p.data[idx + 1] = g;
      p.data[idx + 2] = b;
      p.data[idx + 3] = 255;
    }
  }
}

const spriteSpecs = [
  { name: 'hero_body', w: 64, h: 96, portrait: false },
  { name: 'big_rat', w: 64, h: 64, portrait: false },
  { name: 'giant_rat_boss', w: 128, h: 128, portrait: false },
  { name: 'dwarf_king', w: 64, h: 96, portrait: false },
  { name: 'ainshar', w: 64, h: 96, portrait: false },
  { name: 'broken_man', w: 64, h: 96, portrait: false },
  { name: 'portrait_hero', w: 128, h: 128, portrait: true },
  { name: 'portrait_ainshar', w: 128, h: 128, portrait: true },
  { name: 'portrait_dwarf', w: 128, h: 128, portrait: true },
  { name: 'portrait_broken_man', w: 128, h: 128, portrait: true },
];

function generateDwarfBustPortrait(rawDwarfPath: string, outPath: string, size = 128) {
  const raw = fs.readFileSync(rawDwarfPath);
  const src = PNG.sync.read(raw);
  stripMagentaBackground(src);
  const b = getBounds(src);
  const bw = b.maxX - b.minX + 1;
  const bh = b.maxY - b.minY + 1;

  // Upper bust crop centered on crown, face, pipe, beard & pauldrons
  const cropX0 = Math.round(b.minX + bw * 0.12);
  const cropX1 = Math.round(b.maxX - bw * 0.12);
  const cropY0 = Math.max(0, Math.round(b.minY - bh * 0.04));
  const cropY1 = Math.min(src.height - 1, Math.round(b.minY + bh * 0.64));
  const cw = Math.max(1, cropX1 - cropX0 + 1);
  const ch = Math.max(1, cropY1 - cropY0 + 1);
  const side = Math.max(cw, ch);
  const sqX0 = Math.round((cropX0 + cropX1) / 2 - side / 2);
  const sqY0 = Math.round((cropY0 + cropY1) / 2 - side / 2);

  const out = new PNG({ width: size, height: size });
  out.data.fill(0);

  const fgBuf = new Float32Array(size * size * 4);
  const covBuf = new Float32Array(size * size);

  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      const sx0 = Math.floor(sqX0 + (tx / size) * side);
      const sx1 = Math.max(sx0 + 1, Math.floor(sqX0 + ((tx + 1) / size) * side));
      const sy0 = Math.floor(sqY0 + (ty / size) * side);
      const sy1 = Math.max(sy0 + 1, Math.floor(sqY0 + ((ty + 1) / size) * side));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let countOpaque = 0;
      let total = 0;

      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          total++;
          if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
          const idx = (sy * src.width + sx) * 4;
          if (src.data[idx + 3]! > 128) {
            sumR += src.data[idx]!;
            sumG += src.data[idx + 1]!;
            sumB += src.data[idx + 2]!;
            countOpaque++;
          }
        }
      }

      if (countOpaque > 0) {
        const id = ty * size + tx;
        const oIdx = id * 4;
        fgBuf[oIdx] = sumR / countOpaque;
        fgBuf[oIdx + 1] = sumG / countOpaque;
        fgBuf[oIdx + 2] = sumB / countOpaque;
        fgBuf[oIdx + 3] = 255;
        covBuf[id] = countOpaque / Math.max(1, total);
      }
    }
  }

  // Sharpen only foreground pixels before compositing onto the silky vignette backdrop
  const sharpenedFg = sharpenBuffer(fgBuf, size, size, undefined, 0.8, 30);

  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      // Deep abyssal navy portrait halo backdrop (rgb(14, 22, 42) center -> rgb(7, 10, 20) edge)
      const dx = (tx - size / 2) / (size * 0.58);
      const dy = (ty - size * 0.42) / (size * 0.58);
      const dist = Math.min(1, Math.hypot(dx, dy));
      const bgR = Math.round(14 - dist * 7);
      const bgG = Math.round(22 - dist * 12);
      const bgB = Math.round(42 - dist * 22);

      const id = ty * size + tx;
      const oIdx = id * 4;
      const cov = covBuf[id]!;
      if (cov > 0) {
        const fgR = sharpenedFg[oIdx]!;
        const fgG = sharpenedFg[oIdx + 1]!;
        const fgB = sharpenedFg[oIdx + 2]!;
        const sr = fgR * cov + bgR * (1 - cov);
        const sg = fgG * cov + bgG * (1 - cov);
        const sb = fgB * cov + bgB * (1 - cov);
        const [pr, pg, pb] = nearestPaletteColor(sr, sg, sb);
        const [fr, fg, fb] = blendQuantizedWithSource(sr, sg, sb, pr, pg, pb, 0.65);
        out.data[oIdx] = fr;
        out.data[oIdx + 1] = fg;
        out.data[oIdx + 2] = fb;
        out.data[oIdx + 3] = 255;
      } else {
        out.data[oIdx] = bgR;
        out.data[oIdx + 1] = bgG;
        out.data[oIdx + 2] = bgB;
        out.data[oIdx + 3] = 255;
      }
    }
  }

  fs.writeFileSync(outPath, PNG.sync.write(out));
}

for (const spec of spriteSpecs) {
  const rawPath = path.join(RAW_DIR, `${spec.name}.png`);
  const outDir = spec.portrait ? OUT_PORTRAITS : OUT_SPRITES;
  const outPath = path.join(outDir, `${spec.name}.png`);
  if (fs.existsSync(rawPath)) {
    refineSprite(rawPath, outPath, spec.w, spec.h, spec.portrait);
    console.log(`Refined ${spec.name} (${spec.w}x${spec.h}) -> ${outPath}`);
  } else if (spec.name === 'portrait_dwarf' && fs.existsSync(path.join(RAW_DIR, 'dwarf_king.png'))) {
    generateDwarfBustPortrait(path.join(RAW_DIR, 'dwarf_king.png'), outPath, 128);
    console.log(`Generated real bust portrait_dwarf (128x128) from dwarf_king.png -> ${outPath}`);
  } else {
    console.log(`Raw missing for ${spec.name}, creating cohesive pixel fallback`);
    if (spec.name === 'ainshar') {
      makeFallbackSprite('ainshar', 64, 96, (p) => {
        // Golden Paladin Ainshar (2x scaled)
        drawRect(p, 18, 16, 28, 20, '#14121a');
        drawRect(p, 22, 18, 20, 12, '#e3bfa1');
        drawRect(p, 20, 28, 24, 18, '#dcc8a2'); // white beard
        drawRect(p, 24, 22, 4, 4, '#14121a');
        drawRect(p, 36, 22, 4, 4, '#14121a');
        drawRect(p, 12, 36, 40, 36, '#14121a');
        drawRect(p, 14, 38, 36, 30, '#d4932a'); // golden armor
        drawRect(p, 16, 38, 32, 8, '#f5cc53'); // pauldrons highlight
        drawRect(p, 24, 46, 16, 28, '#dcc8a2'); // tabard
        drawRect(p, 30, 46, 4, 24, '#b81d31');
        drawRect(p, 16, 70, 12, 22, '#995c1c');
        drawRect(p, 36, 70, 12, 22, '#995c1c');
        drawRect(p, 50, 28, 4, 52, '#a8b0bd'); // greatsword
        drawRect(p, 46, 40, 12, 4, '#f5cc53');
      });
    } else if (spec.name === 'broken_man') {
      makeFallbackSprite('broken_man', 64, 96, (p) => {
        // Gatekeeper Broken Man (2x scaled)
        drawRect(p, 20, 14, 24, 22, '#14121a');
        drawRect(p, 22, 18, 20, 16, '#c99672');
        drawRect(p, 20, 12, 24, 8, '#1f1c26'); // dark hair
        drawRect(p, 24, 24, 4, 2, '#14121a');
        drawRect(p, 36, 24, 4, 2, '#14121a');
        drawRect(p, 14, 36, 36, 40, '#14121a');
        drawRect(p, 16, 38, 32, 36, '#25262e'); // tattered dark coat
        drawRect(p, 20, 40, 24, 20, '#373a42');
        drawRect(p, 26, 48, 12, 4, '#994429'); // folded sash/scar
        drawRect(p, 18, 74, 10, 18, '#1f1c26');
        drawRect(p, 36, 74, 10, 18, '#1f1c26');
      });
    } else if (spec.name.startsWith('portrait_')) {
      const p = new PNG({ width: 128, height: 128 });
      p.data.fill(0);
      drawRect(p, 0, 0, 128, 128, '#14121a');
      drawRect(p, 4, 4, 120, 120, '#1f1c26');
      const accent =
        spec.name === 'portrait_ainshar'
          ? '#d4932a'
          : spec.name === 'portrait_dwarf'
            ? '#94583c'
            : spec.name === 'portrait_broken_man'
              ? '#51565e'
              : '#78543a';
      drawRect(p, 28, 76, 72, 48, accent);
      drawRect(p, 40, 28, 48, 52, '#c99672');
      if (spec.name === 'portrait_ainshar' || spec.name === 'portrait_dwarf') {
        drawRect(p, 36, 60, 56, 36, '#dcc8a2');
      } else {
        drawRect(p, 36, 20, 56, 20, '#1f1c26');
      }
      drawRect(p, 48, 48, 8, 6, '#14121a');
      drawRect(p, 72, 48, 8, 6, '#14121a');
      fs.writeFileSync(outPath, PNG.sync.write(p));
    }
  }
}
