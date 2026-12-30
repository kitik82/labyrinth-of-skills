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

function refineSprite(inputPath: string, outPath: string, targetW: number, targetH: number, isPortrait = false, withFlash = true) {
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
            downscaled[oIdx] = Math.round(30 - dist * 15);
            downscaled[oIdx + 1] = Math.round(27 - dist * 14);
            downscaled[oIdx + 2] = Math.round(39 - dist * 17);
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
        // Silky smooth dark slate vignette backdrop untouched by dithering or quantization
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

  // Add 1px #14121a outline on sprites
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
          out.data[idx] = 0x14;
          out.data[idx + 1] = 0x12;
          out.data[idx + 2] = 0x1a;
          out.data[idx + 3] = 255;
        }
      }
    }
  }

  fs.writeFileSync(outPath, PNG.sync.write(out));

  // Generate white hit-flash mask for combat sprites only
  if (!isPortrait && withFlash) {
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
function makeFallbackSprite(name: string, w: number, h: number, draw: (p: PNG) => void, withFlash = true) {
  const outPath = path.join(OUT_SPRITES, `${name}.png`);
  const p = new PNG({ width: w, height: h });
  p.data.fill(0);
  draw(p);
  fs.writeFileSync(outPath, PNG.sync.write(p));
  if (!withFlash) return;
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
      // Soft dark-medieval portrait halo backdrop (#221e2b center -> #15131c edge)
      const dx = (tx - size / 2) / (size * 0.58);
      const dy = (ty - size * 0.42) / (size * 0.58);
      const dist = Math.min(1, Math.hypot(dx, dy));
      const bgR = Math.round(36 - dist * 16);
      const bgG = Math.round(31 - dist * 13);
      const bgB = Math.round(45 - dist * 18);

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
  const skipFlash = spec.name === 'broken_man' || spec.name === 'dwarf_king';
  if (fs.existsSync(rawPath)) {
    refineSprite(rawPath, outPath, spec.w, spec.h, spec.portrait, !skipFlash);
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
      }, false);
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

// ---------- Contour-aware distinct rat archetype sprites ----------
function generateRatVariants(bigRatPath: string, outSpritesDir: string) {
  const basePng = PNG.sync.read(fs.readFileSync(bigRatPath));
  const W = basePng.width;
  const H = basePng.height;

  // Compute per-column silhouette bounds of the base rat
  const topY = new Int32Array(W).fill(H);
  const botY = new Int32Array(W).fill(-1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      if (basePng.data[(y * W + x) * 4 + 3]! > 128) {
        if (y < topY[x]!) topY[x] = y;
        if (y > botY[x]!) botY[x] = y;
      }
    }
  }

  const cloneBase = (): PNG => {
    const p = new PNG({ width: W, height: H });
    basePng.data.copy(p.data);
    return p;
  };

  const isOpaqueBase = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    return basePng.data[(y * W + x) * 4 + 3]! > 128;
  };

  const lum = (r: number, g: number, b: number) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

  const tintPixel = (
    r: number,
    g: number,
    b: number,
    target: [number, number, number],
    strength: number,
    baseLum = 0.24
  ): [number, number, number] => {
    const l = lum(r, g, b);
    if (l < 0.125) return [r, g, b]; // Preserve crisp #14121a outlines
    const tr = target[0] / 255;
    const tg = target[1] / 255;
    const tb = target[2] / 255;
    const tLum = Math.max(0.08, 0.299 * tr + 0.587 * tg + 0.114 * tb);
    const scale = Math.min(2.2, Math.max(0.2, (l / Math.max(0.12, baseLum)) * (0.45 + tLum * 0.68)));
    const nr = Math.min(255, target[0] * scale);
    const ng = Math.min(255, target[1] * scale);
    const nb = Math.min(255, target[2] * scale);
    return [
      clampByte(r * (1 - strength) + nr * strength),
      clampByte(g * (1 - strength) + ng * strength),
      clampByte(b * (1 - strength) + nb * strength),
    ];
  };

  const setPx = (p: PNG, x: number, y: number, r: number, g: number, b: number, a = 255) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const idx = (iy * W + ix) * 4;
    p.data[idx] = clampByte(r);
    p.data[idx + 1] = clampByte(g);
    p.data[idx + 2] = clampByte(b);
    p.data[idx + 3] = a;
  };

  const setHex = (p: PNG, x: number, y: number, hex: string) => {
    setPx(
      p,
      x,
      y,
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16)
    );
  };

  const applyOutline = (p: PNG) => {
    const copy = new Uint8Array(p.data);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = (y * W + x) * 4;
        if (copy[idx + 3]! > 0) continue;
        const adj =
          copy[((y - 1) * W + x) * 4 + 3]! > 0 ||
          copy[((y + 1) * W + x) * 4 + 3]! > 0 ||
          copy[(y * W + (x - 1)) * 4 + 3]! > 0 ||
          copy[(y * W + (x + 1)) * 4 + 3]! > 0;
        if (adj) {
          p.data[idx] = 0x14;
          p.data[idx + 1] = 0x12;
          p.data[idx + 2] = 0x1a;
          p.data[idx + 3] = 255;
        }
      }
    }
  };

  const writeWithFlash = (p: PNG, name: string) => {
    const outPath = path.join(outSpritesDir, `${name}.png`);
    fs.writeFileSync(outPath, PNG.sync.write(p));
    const flash = new PNG({ width: W, height: H });
    for (let i = 0; i < p.data.length; i += 4) {
      if (p.data[i + 3]! > 0) {
        flash.data[i] = 255;
        flash.data[i + 1] = 242;
        flash.data[i + 2] = 178;
        flash.data[i + 3] = 255;
      }
    }
    fs.writeFileSync(path.join(outSpritesDir, `${name}_flash.png`), PNG.sync.write(flash));
    console.log(`Generated rat variant ${name} (${W}x${H}) -> ${outPath}`);
  };

  const paintLine = (p: PNG, x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number) => void) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      fn(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t));
    }
  };

  // 1. mature_rat (Матёрая крыса — rugged scarred umber-brown veteran)
  {
    const p = cloneBase();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (p.data[idx + 3]! < 128) continue;
        const r = p.data[idx]!;
        const g = p.data[idx + 1]!;
        const b = p.data[idx + 2]!;
        const isTail = x >= 50;
        const [nr, ng, nb] = isTail
          ? tintPixel(r, g, b, [132, 86, 62], 0.38, 0.3)
          : tintPixel(r, g, b, [118, 82, 58], 0.58, 0.22);
        p.data[idx] = nr;
        p.data[idx + 1] = ng;
        p.data[idx + 2] = nb;
      }
    }
    // Fierce orange-amber eyes
    for (const [ex, ey] of [[14, 39], [8, 38]] as const) {
      setHex(p, ex - 1, ey, '#f58a2e');
      setHex(p, ex + 1, ey, '#f58a2e');
      setHex(p, ex, ey - 1, '#c9621c');
      setHex(p, ex, ey, '#ffe891');
    }
    // Organic jagged battle scars across back/flank + brow notch
    const drawScar = (x0: number, y0: number, x1: number, y1: number) => {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= steps; i++) {
        const t = steps === 0 ? 0 : i / steps;
        const jitter = i % 3 === 1 ? 1 : 0;
        const x = Math.round(x0 + (x1 - x0) * t);
        const y = Math.round(y0 + (y1 - y0) * t) + (i > 0 && i < steps ? (jitter ? 0 : 0) : 0);
        const isTip = i === 0 || i === steps;
        if (isOpaqueBase(x, y)) setHex(p, x, y, isTip ? '#42201b' : '#5e2324');
        if (!isTip && i % 2 === 0 && isOpaqueBase(x, y - 1)) setHex(p, x, y - 1, '#9e6858');
        if (!isTip && i === Math.floor(steps / 2) && isOpaqueBase(x + 1, y)) setHex(p, x + 1, y, '#7a3434');
      }
    };
    drawScar(27, 31, 33, 37);
    drawScar(38, 30, 42, 35);
    drawScar(11, 34, 14, 36);
    // Sharper ivory fangs
    setHex(p, 7, 46, '#f2e6c9');
    setHex(p, 7, 47, '#f2e6c9');
    setHex(p, 7, 48, '#d9caa7');
    setHex(p, 8, 47, '#f2e6c9');
    setHex(p, 10, 46, '#f2e6c9');
    setHex(p, 10, 47, '#f2e6c9');
    setHex(p, 10, 48, '#d9caa7');
    applyOutline(p);
    writeWithFlash(p, 'mature_rat');
  }

  // 2. plague_rat (Чумная крыса — toxic moss-green, glowing pustules & venom drool)
  {
    const p = cloneBase();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (p.data[idx + 3]! < 128) continue;
        const r = p.data[idx]!;
        const g = p.data[idx + 1]!;
        const b = p.data[idx + 2]!;
        const isWarmPawOrTail = x >= 50 || y >= 52 || (x <= 12 && y >= 40);
        const [nr, ng, nb] = isWarmPawOrTail
          ? tintPixel(r, g, b, [112, 122, 62], 0.62, 0.3)
          : tintPixel(r, g, b, [76, 138, 48], 0.78, 0.22);
        p.data[idx] = nr;
        p.data[idx + 1] = ng;
        p.data[idx + 2] = nb;
      }
    }
    // Glowing neon-acid green eyes
    for (const [ex, ey] of [[14, 39], [8, 38]] as const) {
      setHex(p, ex - 1, ey, '#2d7a1e');
      setHex(p, ex + 1, ey, '#7ef53b');
      setHex(p, ex, ey - 1, '#2d7a1e');
      setHex(p, ex, ey + 1, '#2d7a1e');
      setHex(p, ex, ey, '#e4ff8a');
    }
    // 5 glowing toxic pustules/boils along back & flank
    const pustules: Array<[number, number, boolean]> = [
      [24, 30, false],
      [31, 26, true],
      [38, 28, false],
      [34, 36, true],
      [43, 34, false],
    ];
    for (const [cx, cy, wide] of pustules) {
      const rx = wide ? 2 : 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          if (!isOpaqueBase(cx + dx, cy + dy)) continue;
          const isRim = Math.abs(dx) === rx && Math.abs(dy) === 1;
          setHex(p, cx + dx, cy + dy, isRim ? '#1e4a18' : '#5ce034');
        }
      }
      setHex(p, cx, cy - 1, '#9dff59');
      setHex(p, cx, cy, '#e8ff8c');
    }
    // Dripping neon-acid venom drool from mouth/fangs
    setHex(p, 7, 48, '#6be635');
    setHex(p, 7, 49, '#6be635');
    setHex(p, 7, 50, '#d6ff7a');
    setHex(p, 7, 51, '#6be635');
    setHex(p, 7, 52, '#d6ff7a');
    setHex(p, 8, 50, '#6be635');
    setHex(p, 8, 51, '#d6ff7a');
    setHex(p, 8, 52, '#6be635');
    setHex(p, 8, 53, '#d6ff7a');
    setHex(p, 9, 48, '#6be635');
    setHex(p, 9, 49, '#d6ff7a');
    setHex(p, 9, 50, '#6be635');
    setHex(p, 9, 51, '#d6ff7a');
    applyOutline(p);
    writeWithFlash(p, 'plague_rat');
  }

  // 3. armored_rat (Панцирная крыса — heavy segmented iron-plated barding)
  {
    const p = cloneBase();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (p.data[idx + 3]! < 128) continue;
        const [nr, ng, nb] = tintPixel(p.data[idx]!, p.data[idx + 1]!, p.data[idx + 2]!, [58, 64, 74], 0.55, 0.22);
        p.data[idx] = nr;
        p.data[idx + 1] = ng;
        p.data[idx + 2] = nb;
      }
    }
    // 3 overlapping curved segmented iron armor plates across x=18..47
    for (let x = 18; x <= 47; x++) {
      const ty = topY[x]!;
      if (ty >= H) continue;
      for (let dy = 1; dy <= 13; dy++) {
        const y = ty + dy;
        if (!isOpaqueBase(x, y)) continue;
        const slant = Math.floor(dy / 4);
        const sx = x - slant;
        const isSeam = sx === 27 || sx === 36 || sx === 44;
        if (isSeam || dy === 13) {
          setHex(p, x, y, '#14121a');
        } else if (sx === 26 || sx === 35 || sx === 43) {
          setHex(p, x, y, '#363d4a');
        } else if (dy <= 2) {
          setHex(p, x, y, '#cad6e6');
        } else if (dy <= 5) {
          setHex(p, x, y, '#8c99ab');
        } else if (dy <= 9) {
          setHex(p, x, y, '#636e80');
        } else {
          setHex(p, x, y, '#363d4a');
        }
      }
    }
    // Bright steel rivets flanking plate seams
    for (const seamX of [21, 29, 38, 45]) {
      const ty = topY[seamX]!;
      if (ty < H) {
        if (isOpaqueBase(seamX, ty + 3)) setHex(p, seamX, ty + 3, '#e8f1fa');
        if (isOpaqueBase(seamX, ty + 8)) setHex(p, seamX, ty + 8, '#e8f1fa');
      }
    }
    // 3 pointed iron dorsal ridge studs protruding above spine
    for (const rx of [23, 32, 40]) {
      const ty = topY[rx]!;
      if (ty >= H) continue;
      setHex(p, rx - 1, ty, '#636e80');
      setHex(p, rx, ty, '#9ba8ba');
      setHex(p, rx + 1, ty, '#636e80');
      setHex(p, rx - 1, ty - 1, '#9ba8ba');
      setHex(p, rx, ty - 1, '#dce6f2');
      setHex(p, rx, ty - 2, '#dce6f2');
    }
    // Iron brow/forehead helm plate sitting cleanly between ears (preserves ear silhouette)
    for (let x = 10; x <= 16; x++) {
      const browY = 33 + Math.round(Math.abs(x - 13) * 0.5);
      for (let dy = 0; dy <= 3; dy++) {
        const y = browY + dy;
        if (!isOpaqueBase(x, y)) continue;
        if (dy === 3) setHex(p, x, y, '#14121a');
        else if (dy === 0) setHex(p, x, y, '#dce6f2');
        else if (dy === 1) setHex(p, x, y, '#9ba8ba');
        else setHex(p, x, y, '#586375');
      }
    }
    // Small iron nose-guard ridge between eyes
    if (isOpaqueBase(11, 38)) setHex(p, 11, 38, '#9ba8ba');
    if (isOpaqueBase(11, 39)) setHex(p, 11, 39, '#636e80');
    if (isOpaqueBase(11, 40)) setHex(p, 11, 40, '#363d4a');
    // Cold icy-blue glinting eyes
    for (const [ex, ey] of [[14, 39], [8, 38]] as const) {
      setHex(p, ex - 1, ey, '#3b7396');
      setHex(p, ex, ey, '#9ee3ff');
      setHex(p, ex + 1, ey, '#e8f8ff');
    }
    applyOutline(p);
    writeWithFlash(p, 'armored_rat');
  }

  // 4. alpha_rat (Вожак стаи — obsidian-crimson spiked pack leader)
  {
    const p = cloneBase();
    // Smoothly blended crimson-obsidian mane gradient (no hard cutoffs)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (p.data[idx + 3]! < 128) continue;
        const r = p.data[idx]!;
        const g = p.data[idx + 1]!;
        const b = p.data[idx + 2]!;
        const ty = topY[x]!;
        const yFade = Math.max(0, Math.min(1, 1 - (y - ty) / 18));
        const xFadeL = Math.max(0, Math.min(1, (x - 10) / 8));
        const xFadeR = Math.max(0, Math.min(1, (50 - x) / 6));
        const maneBlend = yFade * xFadeL * xFadeR;
        const tr = Math.round(44 + (118 - 44) * maneBlend);
        const tg = Math.round(24 + (26 - 24) * maneBlend);
        const tb = Math.round(32 + (38 - 32) * maneBlend);
        const [nr, ng, nb] = tintPixel(r, g, b, [tr, tg, tb], 0.68 + maneBlend * 0.1, 0.22);
        p.data[idx] = nr;
        p.data[idx + 1] = ng;
        p.data[idx + 2] = nb;
      }
    }
    // 5 wide jagged triangular bone-and-crimson dorsal spikes fused into the mane
    const spikes: Array<[number, number, number]> = [
      [20, 4, 2],
      [26, 5, 2],
      [32, 6, 3],
      [38, 5, 2],
      [43, 4, 2],
    ];
    for (const [sx, sh, baseHalf] of spikes) {
      const ty = topY[sx]!;
      if (ty >= H) continue;
      for (let dy = -1; dy < sh; dy++) {
        const progress = Math.max(0, dy / Math.max(1, sh - 1));
        const halfW = Math.round(baseHalf * (1 - progress));
        const lean = Math.floor(progress * 2);
        const y = ty - dy;
        const col = dy <= 1 ? '#591220' : dy <= 2 ? '#9c1c30' : dy < sh - 1 ? '#c9283b' : '#e6d7be';
        for (let dx = -halfW; dx <= halfW; dx++) {
          setHex(p, sx + dx + lean, y, dx === -halfW && dy >= 2 ? '#e6d7be' : col);
        }
      }
    }
    // Organic dark-crimson war scars across flank
    const drawWarScar = (x0: number, y0: number, x1: number, y1: number) => {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= steps; i++) {
        const t = steps === 0 ? 0 : i / steps;
        const x = Math.round(x0 + (x1 - x0) * t);
        const y = Math.round(y0 + (y1 - y0) * t);
        const isTip = i === 0 || i === steps;
        if (isOpaqueBase(x, y)) setHex(p, x, y, isTip ? '#591220' : '#9c1f33');
        if (!isTip && i % 2 === 0 && isOpaqueBase(x, y - 1)) setHex(p, x, y - 1, '#c97b84');
      }
    };
    drawWarScar(29, 34, 35, 40);
    drawWarScar(38, 33, 42, 38);
    // Blazing crimson-gold predator eyes
    for (const [ex, ey] of [[14, 39], [8, 38]] as const) {
      setHex(p, ex - 1, ey, '#ff263d');
      setHex(p, ex + 1, ey, '#ff263d');
      setHex(p, ex, ey - 1, '#ff263d');
      setHex(p, ex, ey + 1, '#b8142a');
      setHex(p, ex, ey, '#fff2b2');
    }
    // Longer blood-stained curved fangs
    for (const fx of [7, 10]) {
      setHex(p, fx, 46, '#f2e5c9');
      setHex(p, fx, 47, '#f2e5c9');
      setHex(p, fx, 48, '#f2e5c9');
      setHex(p, fx, 49, '#c41d31');
      setHex(p, fx, 50, '#c41d31');
    }
    applyOutline(p);
    writeWithFlash(p, 'alpha_rat');
  }
}

const bigRatSpritePath = path.join(OUT_SPRITES, 'big_rat.png');
if (fs.existsSync(bigRatSpritePath)) {
  generateRatVariants(bigRatSpritePath, OUT_SPRITES);
}
