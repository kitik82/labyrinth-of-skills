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
  // Generous detector for JPEG-compressed #FF00FF chroma background
  return r > 155 && b > 145 && g < 115 && r + b - g * 2.2 > 160;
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

  // Fringe cleanup (1px edge despill)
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
        if (r > 130 && b > 120 && g < 120) {
          src.data[idx + 3] = 0;
        }
      }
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
        let r = sumR / countOpaque;
        let g = sumG / countOpaque;
        let bl = sumB / countOpaque;
        if (isPortrait) {
          // Suppress Bayer dithering on dark low-saturation portrait backgrounds so backdrop stays silky-clean
          const [okL, okA, okB] = rgbToOklab(r, g, bl);
          const chroma = Math.hypot(okA, okB);
          if (okL < 0.225 && chroma < 0.032) {
            // Smooth dark slate vignette backdrop
            const dx = (tx - targetW / 2) / (targetW * 0.65);
            const dy = (ty - targetH * 0.42) / (targetH * 0.65);
            const dist = Math.min(1, Math.hypot(dx, dy));
            const outIdx = (ty * targetW + tx) * 4;
            out.data[outIdx] = Math.round(30 - dist * 15);
            out.data[outIdx + 1] = Math.round(27 - dist * 14);
            out.data[outIdx + 2] = Math.round(39 - dist * 17);
            out.data[outIdx + 3] = 255;
            continue;
          }
          const d = ((BAYER_2X2[ty % 2]![tx % 2]! - 1.5) / 2) * 8;
          r = Math.max(0, Math.min(255, r + d));
          g = Math.max(0, Math.min(255, g + d));
          bl = Math.max(0, Math.min(255, bl + d));
        }
        const [pr, pg, pb] = nearestPaletteColor(r, g, bl);
        const oIdx = (ty * targetW + tx) * 4;
        out.data[oIdx] = pr;
        out.data[oIdx + 1] = pg;
        out.data[oIdx + 2] = pb;
        out.data[oIdx + 3] = 255;
      }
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
  { name: 'hero_body', w: 32, h: 48, portrait: false },
  { name: 'big_rat', w: 32, h: 32, portrait: false },
  { name: 'giant_rat_boss', w: 64, h: 64, portrait: false },
  { name: 'dwarf_king', w: 32, h: 48, portrait: false },
  { name: 'ainshar', w: 32, h: 48, portrait: false },
  { name: 'broken_man', w: 32, h: 48, portrait: false },
  { name: 'portrait_hero', w: 64, h: 64, portrait: true },
  { name: 'portrait_ainshar', w: 64, h: 64, portrait: true },
  { name: 'portrait_dwarf', w: 64, h: 64, portrait: true },
  { name: 'portrait_broken_man', w: 64, h: 64, portrait: true },
];

function generateDwarfBustPortrait(rawDwarfPath: string, outPath: string, size = 64) {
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

  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      // Soft dark-medieval portrait halo backdrop (#221e2b center -> #15131c edge)
      const dx = (tx - size / 2) / (size * 0.58);
      const dy = (ty - size * 0.42) / (size * 0.58);
      const dist = Math.min(1, Math.hypot(dx, dy));
      const bgR = Math.round(36 - dist * 16);
      const bgG = Math.round(31 - dist * 13);
      const bgB = Math.round(45 - dist * 18);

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

      const oIdx = (ty * size + tx) * 4;
      if (countOpaque > 0) {
        const cov = countOpaque / Math.max(1, total);
        const fgR = sumR / countOpaque;
        const fgG = sumG / countOpaque;
        const fgB = sumB / countOpaque;
        const r = fgR * cov + bgR * (1 - cov);
        const g = fgG * cov + bgG * (1 - cov);
        const bl = fgB * cov + bgB * (1 - cov);
        const [pr, pg, pb] = nearestPaletteColor(r, g, bl);
        out.data[oIdx] = pr;
        out.data[oIdx + 1] = pg;
        out.data[oIdx + 2] = pb;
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
    console.log(`Refined ${spec.name} -> ${outPath}`);
  } else if (spec.name === 'portrait_dwarf' && fs.existsSync(path.join(RAW_DIR, 'dwarf_king.png'))) {
    generateDwarfBustPortrait(path.join(RAW_DIR, 'dwarf_king.png'), outPath, 64);
    console.log(`Generated real bust portrait_dwarf from dwarf_king.png -> ${outPath}`);
  } else {
    console.log(`Raw missing for ${spec.name}, creating cohesive pixel fallback`);
    if (spec.name === 'ainshar') {
      makeFallbackSprite('ainshar', 32, 48, (p) => {
        // Golden Paladin Ainshar
        drawRect(p, 9, 8, 14, 10, '#14121a');
        drawRect(p, 11, 9, 10, 6, '#e3bfa1');
        drawRect(p, 10, 14, 12, 9, '#dcc8a2'); // white beard
        drawRect(p, 12, 11, 2, 2, '#14121a');
        drawRect(p, 18, 11, 2, 2, '#14121a');
        drawRect(p, 6, 18, 20, 18, '#14121a');
        drawRect(p, 7, 19, 18, 15, '#d4932a'); // golden armor
        drawRect(p, 8, 19, 16, 4, '#f5cc53'); // pauldrons highlight
        drawRect(p, 12, 23, 8, 14, '#dcc8a2'); // tabard
        drawRect(p, 15, 23, 2, 12, '#b81d31');
        drawRect(p, 8, 35, 6, 11, '#995c1c');
        drawRect(p, 18, 35, 6, 11, '#995c1c');
        drawRect(p, 25, 14, 2, 26, '#a8b0bd'); // greatsword
        drawRect(p, 23, 20, 6, 2, '#f5cc53');
      });
    } else if (spec.name === 'broken_man') {
      makeFallbackSprite('broken_man', 32, 48, (p) => {
        // Gatekeeper Broken Man
        drawRect(p, 10, 7, 12, 11, '#14121a');
        drawRect(p, 11, 9, 10, 8, '#c99672');
        drawRect(p, 10, 6, 12, 4, '#1f1c26'); // dark hair
        drawRect(p, 12, 12, 2, 1, '#14121a');
        drawRect(p, 18, 12, 2, 1, '#14121a');
        drawRect(p, 7, 18, 18, 20, '#14121a');
        drawRect(p, 8, 19, 16, 18, '#25262e'); // tattered dark coat
        drawRect(p, 10, 20, 12, 10, '#373a42');
        drawRect(p, 13, 24, 6, 2, '#994429'); // folded sash/scar
        drawRect(p, 9, 37, 5, 9, '#1f1c26');
        drawRect(p, 18, 37, 5, 9, '#1f1c26');
      });
    } else if (spec.name.startsWith('portrait_')) {
      const p = new PNG({ width: 64, height: 64 });
      p.data.fill(0);
      drawRect(p, 0, 0, 64, 64, '#14121a');
      drawRect(p, 2, 2, 60, 60, '#1f1c26');
      const accent =
        spec.name === 'portrait_ainshar'
          ? '#d4932a'
          : spec.name === 'portrait_dwarf'
            ? '#94583c'
            : spec.name === 'portrait_broken_man'
              ? '#51565e'
              : '#78543a';
      drawRect(p, 14, 38, 36, 24, accent);
      drawRect(p, 20, 14, 24, 26, '#c99672');
      if (spec.name === 'portrait_ainshar' || spec.name === 'portrait_dwarf') {
        drawRect(p, 18, 30, 28, 18, '#dcc8a2');
      } else {
        drawRect(p, 18, 10, 28, 10, '#1f1c26');
      }
      drawRect(p, 24, 24, 4, 3, '#14121a');
      drawRect(p, 36, 24, 4, 3, '#14121a');
      fs.writeFileSync(outPath, PNG.sync.write(p));
    }
  }
}
