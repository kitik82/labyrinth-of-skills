import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const OUT_SPRITES = path.resolve('public/assets/sprites');
const OUT_TILES = path.resolve('public/assets/tiles');
const OUT_PORTRAITS = path.resolve('public/assets/portraits');
fs.mkdirSync(OUT_SPRITES, { recursive: true });
fs.mkdirSync(OUT_TILES, { recursive: true });
fs.mkdirSync(OUT_PORTRAITS, { recursive: true });

type RGB = [number, number, number];
type Pt = [number, number];

function hexToRgb(hex: string): RGB {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function sampleRamp(ramp: string[], t: number): RGB {
  const k = Math.max(0, Math.min(1, t)) * (ramp.length - 1);
  const i = Math.floor(k);
  const j = Math.min(ramp.length - 1, i + 1);
  return lerpRgb(hexToRgb(ramp[i]!), hexToRgb(ramp[j]!), k - i);
}

function createPng(w: number, h: number): PNG {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

function setPx(png: PNG, x: number, y: number, hex: string, a = 255) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= png.width || iy >= png.height) return;
  if (a <= 0) return;
  const [r, g, b] = hexToRgb(hex);
  const idx = (iy * png.width + ix) * 4;
  if (a === 255 || png.data[idx + 3] === 0) {
    png.data[idx] = r;
    png.data[idx + 1] = g;
    png.data[idx + 2] = b;
    png.data[idx + 3] = a;
  } else {
    const al = a / 255;
    const dstA = png.data[idx + 3]! / 255;
    const outA = al + dstA * (1 - al);
    png.data[idx] = Math.round((r * al + png.data[idx]! * dstA * (1 - al)) / outA);
    png.data[idx + 1] = Math.round((g * al + png.data[idx + 1]! * dstA * (1 - al)) / outA);
    png.data[idx + 2] = Math.round((b * al + png.data[idx + 2]! * dstA * (1 - al)) / outA);
    png.data[idx + 3] = Math.min(255, Math.round(outA * 255));
  }
}

function setPxRgb(png: PNG, x: number, y: number, rgb: RGB, a = 255) {
  setPx(png, x, y, rgbToHex(rgb[0], rgb[1], rgb[2]), a);
}

function rect(png: PNG, x: number, y: number, w: number, h: number, hex: string, a = 255) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) setPx(png, px, py, hex, a);
  }
}

function disc(png: PNG, cx: number, cy: number, rx: number, ry: number, hex: string, a = 255) {
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
    for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
      const dx = (x - cx) / Math.max(0.5, rx);
      const dy = (y - cy) / Math.max(0.5, ry);
      if (dx * dx + dy * dy <= 1) setPx(png, x, y, hex, a);
    }
  }
}

function linePx(
  png: PNG,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorFn: string | ((t: number, i: number) => string),
  thickness = 1,
  a = 255
) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    const hex = typeof colorFn === 'string' ? colorFn : colorFn(t, i);
    for (let dy = 0; dy < thickness; dy++) {
      for (let dx = 0; dx < thickness; dx++) setPx(png, x + dx, y + dy, hex, a);
    }
  }
}

function poly(png: PNG, pts: Pt[], hex: string, a = 255) {
  let minY = png.height;
  let maxY = 0;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(png.height - 1, Math.ceil(maxY));
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!;
      const [xj, yj] = pts[j]!;
      if ((yi > sy) !== (yj > sy)) {
        xs.push(xi + ((sy - yi) * (xj - xi)) / (yj - yi));
      }
    }
    xs.sort((a0, b0) => a0 - b0);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.floor(xs[k]!));
      const x1 = Math.min(png.width - 1, Math.floor(xs[k + 1]!));
      for (let x = x0; x <= x1; x++) setPx(png, x, y, hex, a);
    }
  }
}

function applyOutline(png: PNG, hex = '#14121a') {
  const copy = new Uint8Array(png.data);
  const w = png.width;
  const h = png.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (copy[idx + 3]! > 20) continue;
      const adj =
        (y > 0 && copy[((y - 1) * w + x) * 4 + 3]! > 120) ||
        (y < h - 1 && copy[((y + 1) * w + x) * 4 + 3]! > 120) ||
        (x > 0 && copy[(y * w + x - 1) * 4 + 3]! > 120) ||
        (x < w - 1 && copy[(y * w + x + 1) * 4 + 3]! > 120);
      if (adj) setPx(png, x, y, hex);
    }
  }
}

function applySolidOutline(
  png: PNG,
  skip?: (x: number, y: number) => boolean,
  hex = '#14121a',
  solidThresh = 235
) {
  const copy = new Uint8Array(png.data);
  const w = png.width;
  const h = png.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (copy[idx + 3]! > 220) continue;
      if (skip && skip(x, y)) continue;
      const adj =
        (y > 0 && copy[((y - 1) * w + x) * 4 + 3]! > solidThresh) ||
        (y < h - 1 && copy[((y + 1) * w + x) * 4 + 3]! > solidThresh) ||
        (x > 0 && copy[(y * w + x - 1) * 4 + 3]! > solidThresh) ||
        (x < w - 1 && copy[(y * w + x + 1) * 4 + 3]! > solidThresh);
      if (adj) setPx(png, x, y, hex);
    }
  }
}

function makeFlash(src: PNG, hex = '#fff2d8'): PNG {
  const out = createPng(src.width, src.height);
  const [r, g, b] = hexToRgb(hex);
  for (let i = 0; i < src.data.length; i += 4) {
    const a = src.data[i + 3]!;
    if (a > 0) {
      out.data[i] = r;
      out.data[i + 1] = g;
      out.data[i + 2] = b;
      out.data[i + 3] = a;
    }
  }
  return out;
}

function saveSprite(png: PNG, name: string, withFlash = true) {
  fs.writeFileSync(path.join(OUT_SPRITES, `${name}.png`), PNG.sync.write(png));
  if (withFlash) {
    fs.writeFileSync(path.join(OUT_SPRITES, `${name}_flash.png`), PNG.sync.write(makeFlash(png)));
  }
}

function saveTile(png: PNG, name: string) {
  fs.writeFileSync(path.join(OUT_TILES, `${name}.png`), PNG.sync.write(png));
}

function savePortrait(png: PNG, name: string) {
  fs.writeFileSync(path.join(OUT_PORTRAITS, `${name}.png`), PNG.sync.write(png));
}

function hash2d(x: number, y: number, seed = 53): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const u = tx * tx * (3 - 2 * tx);
  const v = ty * ty * (3 - 2 * ty);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, baseScale: number, seed: number): number {
  return (
    smoothNoise(x, y, baseScale, seed) * 0.55 +
    smoothNoise(x, y, baseScale * 0.5, seed + 17) * 0.30 +
    smoothNoise(x, y, baseScale * 0.25, seed + 41) * 0.15
  );
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

// Hue-shifted Floor 5 dark-medieval palette tokens (matches Floor 4)
const PAL = {
  outline: '#14121a',
  // Muted olive-ochre orc skin
  skinDeep: '#2e331f',
  skinDark: '#424a2b',
  skinMid: '#5c6638',
  skinLight: '#7c8549',
  skinHi: '#9ea35e',
  scar: '#a86b5e',
  // Spectral bronze / pale oath-ash (Echo Bearer)
  specDark: '#4a3d2b',
  specMid: '#7d6947',
  specLight: '#b59d6e',
  specHi: '#e3d1a2',
  specGlow: '#fff4cf',
  // Wrought iron, ash-steel, blackened plate
  plateVoid: '#1c1a24',
  plateDark: '#292833',
  plateMid: '#3d3e4d',
  plateLight: '#5c6070',
  steelMid: '#747885',
  steelLight: '#a8b0bd',
  steelHi: '#dce2ea',
  // Ash, stone, ivory, bone
  ashDark: '#3d393f',
  ashMid: '#5e5960',
  ashLight: '#8a8387',
  ashHi: '#bdb6b5',
  stoneDark: '#3e3936',
  stoneMid: '#635c55',
  stoneLight: '#8f8679',
  stoneHi: '#bfb5a4',
  boneDark: '#7d6e58',
  boneMid: '#b5a282',
  boneLight: '#dcc8a2',
  boneHi: '#f5ebd0',
  // Wood, leather, bronze, gold
  woodDark: '#291c15',
  woodMid: '#4a3222',
  woodLight: '#734f36',
  leatherDark: '#3d1e19',
  leatherMid: '#632d21',
  leatherLight: '#8a4430',
  bronzeDark: '#593214',
  bronzeMid: '#94561e',
  bronzeLight: '#cc8933',
  goldDark: '#7d5318',
  goldMid: '#bd8a28',
  goldBright: '#f5cc53',
  goldWhite: '#fff2b2',
  // Plum, blood-crimson, ruby, toxic olive
  plumVoid: '#1e1324',
  plumDark: '#331d3b',
  plumMid: '#4f2854',
  plumLight: '#783b75',
  crimDark: '#380b14',
  crimMid: '#6e1624',
  crimBright: '#b81d31',
  crimHi: '#e63e4a',
  rubyGlow: '#ff5269',
  rubyCore: '#ffd4da',
  violetGlow: '#a84fd4',
  rustMid: '#73291b',
  emberDark: '#6e1911',
  emberMid: '#b83214',
  emberBright: '#eb641e',
  emberGold: '#ffaa2e',
  emberCore: '#fff0a6',
  plagueDeep: '#222b18',
  plagueMid: '#425224',
  plagueLight: '#6e8232',
  plagueHi: '#a4b851',
} as const;

// ---------------------------------------------------------------------------
// 1. orc_shieldbearer.png (32x32)
// Bulky armored orc phalanx fighter, wide riveted bronze-iron tower shield
// covering left flank, heavy war-axe/mace, iron nasal helm, muted olive skin
// & tall crimson plume.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Heavy greaves & armored boots
  rect(p, 11, 22, 5, 8, PAL.plateDark);
  rect(p, 12, 22, 2, 6, PAL.plateLight);
  rect(p, 11, 24, 5, 1, PAL.bronzeMid);
  rect(p, 10, 28, 6, 2, PAL.plateVoid);
  rect(p, 18, 22, 5, 8, PAL.plateDark);
  rect(p, 19, 22, 2, 6, PAL.plateLight);
  rect(p, 18, 24, 5, 1, PAL.bronzeMid);
  rect(p, 18, 28, 6, 2, PAL.plateVoid);

  // Crimson war-tabard hanging between legs
  poly(p, [[14, 21], [20, 21], [19, 27], [15, 27]], PAL.crimDark);
  rect(p, 15, 22, 4, 4, PAL.crimMid);
  linePx(p, 15, 26, 18, 26, PAL.bronzeLight);

  // Bulky armored torso (bronze-rimmed dark iron cuirass)
  poly(p, [[10, 11], [24, 11], [23, 21], [11, 21]], PAL.plateVoid);
  poly(p, [[11, 12], [23, 12], [22, 20], [12, 20]], PAL.plateDark);
  poly(p, [[12, 12], [21, 12], [20, 18], [13, 18]], PAL.plateMid);
  rect(p, 12, 16, 10, 1, PAL.bronzeMid);
  rect(p, 11, 20, 12, 2, PAL.bronzeDark);
  rect(p, 15, 20, 4, 2, PAL.bronzeLight);
  linePx(p, 13, 12, 20, 12, PAL.steelLight);

  // Broad right shoulder pauldron & olive arm gripping heavy war-axe
  disc(p, 23.5, 12.2, 4.0, 3.2, PAL.plateDark);
  disc(p, 23.2, 11.6, 3.0, 2.2, PAL.plateMid);
  linePx(p, 21, 10.5, 26, 11, PAL.steelLight);
  linePx(p, 21, 14, 26, 14, PAL.bronzeLight);
  rect(p, 22, 15, 4, 5, PAL.skinDark);
  rect(p, 23, 15, 2, 3, PAL.skinMid);
  rect(p, 22, 18, 4, 2, PAL.plateLight); // iron bracer
  setPx(p, 23, 18, PAL.steelHi);

  // Head: muted olive face, heavy jaw & tusks, iron nasal helm + crimson plume
  // Tall arching crimson plume (behind helm dome, 1px top margin)
  poly(p, [[13, 5], [16, 1], [20, 2], [23, 6], [20, 7], [17, 4], [14, 6]], PAL.crimDark);
  poly(p, [[15, 4], [17, 2], [20, 3], [22, 6], [19, 5], [17, 3]], PAL.crimBright);
  linePx(p, 16, 2, 20, 3, PAL.crimHi);
  setPx(p, 17, 2, PAL.rubyGlow);

  // Muted olive orc jaw & cheeks
  disc(p, 17, 8.8, 4.8, 3.8, PAL.skinDark);
  rect(p, 13, 8, 8, 4, PAL.skinMid);
  rect(p, 15, 10, 4, 2, PAL.skinDeep);
  rect(p, 14, 11, 6, 1, PAL.outline);
  // Fierce amber eyes flanking nasal bar
  rect(p, 13, 8, 2, 1, PAL.emberGold);
  setPx(p, 14, 8, PAL.goldWhite);
  rect(p, 19, 8, 2, 1, PAL.emberGold);
  setPx(p, 19, 8, PAL.goldWhite);
  // Prominent lower tusks
  rect(p, 13, 10, 1, 2, PAL.boneLight);
  setPx(p, 13, 10, PAL.boneHi);
  rect(p, 20, 10, 1, 2, PAL.boneLight);
  setPx(p, 20, 10, PAL.boneHi);

  // Iron nasal helm dome + brow rim + vertical nasal guard
  poly(p, [[12, 8], [13, 4], [17, 3], [21, 4], [22, 8]], PAL.plateDark);
  poly(p, [[13, 7], [14, 4.5], [17, 4], [20, 5], [20, 7]], PAL.plateMid);
  linePx(p, 13, 5, 18, 4, PAL.steelLight);
  rect(p, 12, 7, 10, 1, PAL.bronzeLight);
  setPx(p, 14, 7, PAL.goldBright);
  // Vertical iron nasal bar down nose
  rect(p, 16, 7, 2, 4, PAL.steelMid);
  setPx(p, 16, 7, PAL.steelHi);
  setPx(p, 16, 9, PAL.steelLight);

  // Heavy war-axe / spiked mace raised on right flank (1px margin)
  rect(p, 26, 7, 2, 19, PAL.woodDark);
  rect(p, 26, 7, 1, 18, PAL.woodLight);
  setPx(p, 26, 25, PAL.bronzeMid);
  rect(p, 25, 8, 4, 2, PAL.bronzeMid);
  // Flanged heavy axe head with back spike
  poly(p, [[26, 4], [30, 5], [30, 12], [26, 13]], PAL.plateDark);
  poly(p, [[27, 5], [29, 6], [29, 11], [27, 11]], PAL.steelMid);
  linePx(p, 29, 5, 30, 11, PAL.steelHi);
  setPx(p, 24, 9, PAL.steelLight); // back counterweight spike
  setPx(p, 29, 10, PAL.rustMid);

  // Wide riveted bronze-iron tower shield covering ENTIRE left flank!
  poly(p, [[2, 9], [12, 9], [12, 23], [10, 27], [4, 27], [2, 23]], PAL.plateVoid);
  poly(p, [[3, 10], [11, 10], [11, 22], [9, 26], [5, 26], [3, 22]], PAL.plateDark);
  rect(p, 4, 11, 6, 13, PAL.plateMid);
  // Bronze border frame & vertical steel reinforcement
  linePx(p, 3, 10, 11, 10, PAL.bronzeLight);
  linePx(p, 3, 10, 3, 22, PAL.bronzeMid);
  linePx(p, 11, 10, 11, 22, PAL.bronzeDark);
  linePx(p, 4, 25, 9, 25, PAL.bronzeMid);
  // Bold bronze phalanx chevron + boss
  linePx(p, 4, 14, 7, 17, PAL.bronzeLight);
  linePx(p, 10, 14, 7, 17, PAL.bronzeLight);
  linePx(p, 4, 20, 7, 23, PAL.bronzeMid);
  linePx(p, 10, 20, 7, 23, PAL.bronzeMid);
  disc(p, 7, 17, 1.6, 1.6, PAL.bronzeMid);
  setPx(p, 6, 16, PAL.goldBright);
  // Rivets around shield rim
  for (const [rx, ry] of [[3, 12], [11, 12], [3, 17], [11, 17], [3, 22], [11, 22], [7, 10]] as const) {
    setPx(p, rx, ry, PAL.steelHi);
  }
  // Scratched battle wear on iron face
  setPx(p, 5, 19, PAL.steelLight);
  setPx(p, 6, 18, PAL.plateVoid);
  setPx(p, 2, 16, PAL.outline);

  applyOutline(p);
  saveSprite(p, 'orc_shieldbearer');
}

// ---------------------------------------------------------------------------
// 2. orc_javelineer.png (32x32)
// Agile scarred orc skirmisher, diagonal quiver of iron-tipped javelins on
// back, raised throwing javelin in right hand, bone-studded leather harness,
// glowing amber eyes.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Diagonal quiver of iron-tipped javelins strapped across back!
  // Javelin tips peeking diagonally behind left shoulder (top-left)
  for (let i = 0; i < 3; i++) {
    const ox = i * 2;
    const oy = i === 1 ? -1 : 0;
    linePx(p, 11 + ox, 15, 4 + ox, 4 + oy, PAL.woodMid, 1);
    poly(p, [[3 + ox, 2 + oy], [5 + ox, 4 + oy], [4 + ox, 6 + oy], [2 + ox, 4 + oy]], PAL.steelMid);
    setPx(p, 3 + ox, 2 + oy, PAL.steelHi);
  }
  // Leather quiver tube strapped diagonally across upper back
  linePx(p, 6, 10, 14, 20, PAL.leatherDark, 4);
  linePx(p, 7, 10, 14, 19, PAL.leatherMid, 2);
  linePx(p, 6, 9, 9, 8, PAL.bronzeLight, 1); // quiver collar

  // Agile bent skirmisher legs & leather wraps
  poly(p, [[9, 22], [13, 22], [11, 29], [7, 29]], PAL.skinDark);
  rect(p, 9, 22, 2, 4, PAL.skinMid);
  rect(p, 8, 26, 4, 4, PAL.leatherDark);
  rect(p, 9, 26, 2, 1, PAL.boneLight);
  poly(p, [[17, 22], [21, 22], [23, 29], [19, 29]], PAL.skinDark);
  rect(p, 18, 22, 2, 4, PAL.skinMid);
  rect(p, 19, 26, 4, 4, PAL.leatherDark);
  rect(p, 20, 26, 2, 1, PAL.boneLight);

  // Ragged leather war-belt & loincloth
  rect(p, 10, 20, 11, 2, PAL.leatherDark);
  rect(p, 11, 20, 9, 1, PAL.leatherLight);
  poly(p, [[13, 21], [18, 21], [17, 27], [14, 26]], PAL.crimDark);
  rect(p, 14, 22, 3, 4, PAL.leatherMid);
  setPx(p, 15, 20, PAL.boneHi);

  // Lean muscular scarred torso
  poly(p, [[10, 12], [21, 12], [19, 20], [12, 20]], PAL.skinDark);
  poly(p, [[11, 12], [20, 12], [18, 19], [13, 19]], PAL.skinMid);
  rect(p, 12, 13, 3, 3, PAL.skinLight);
  rect(p, 16, 13, 3, 3, PAL.skinLight);
  // Chest battle scar
  linePx(p, 12, 16, 17, 13, PAL.scar);
  // Bone-studded leather harness across chest
  linePx(p, 10, 12, 19, 20, PAL.leatherDark, 2);
  linePx(p, 20, 12, 12, 20, PAL.leatherDark, 2);
  linePx(p, 11, 12, 19, 19, PAL.leatherLight, 1);
  // Bone studs along harness straps
  for (const [bx, by] of [[12, 13], [14, 15], [16, 17], [18, 14], [14, 17]] as const) {
    setPx(p, bx, by, PAL.boneHi);
  }

  // Forward left arm balancing throw
  poly(p, [[6, 14], [11, 13], [10, 19], [5, 19]], PAL.skinMid);
  rect(p, 6, 14, 2, 2, PAL.skinLight);
  rect(p, 5, 17, 3, 2, PAL.leatherDark);
  setPx(p, 6, 17, PAL.boneLight);

  // Raised right arm cocked back throwing javelin!
  poly(p, [[19, 12], [23, 9], [26, 12], [22, 16]], PAL.skinMid);
  rect(p, 21, 10, 3, 2, PAL.skinLight);
  rect(p, 23, 10, 2, 2, PAL.leatherMid);

  // Fierce scarred skirmisher head
  disc(p, 15.5, 9.2, 4.4, 3.8, PAL.skinDark);
  disc(p, 15.3, 8.6, 3.7, 3.1, PAL.skinMid);
  rect(p, 13, 6, 5, 2, PAL.skinLight);
  // Swept-back wild dark hair & leather war-band
  poly(p, [[11, 7], [14, 4], [19, 4], [20, 7]], PAL.plateVoid);
  rect(p, 11, 6, 9, 1, PAL.leatherMid);
  setPx(p, 15, 6, PAL.boneHi);
  // Face scar slicing through right brow
  linePx(p, 14, 6, 13, 11, PAL.scar);
  // Glowing amber eyes
  rect(p, 12, 8, 2, 1, PAL.emberBright);
  setPx(p, 13, 8, PAL.goldWhite);
  rect(p, 17, 8, 2, 1, PAL.emberBright);
  setPx(p, 17, 8, PAL.goldWhite);
  // Snarling jaw & tusks
  rect(p, 13, 10, 5, 1, PAL.outline);
  rect(p, 12, 9, 1, 3, PAL.boneLight);
  setPx(p, 12, 9, PAL.boneHi);
  rect(p, 18, 9, 1, 3, PAL.boneLight);
  setPx(p, 18, 9, PAL.boneHi);
  // Pointed ears
  rect(p, 9, 8, 2, 2, PAL.skinMid);
  rect(p, 20, 8, 2, 2, PAL.skinMid);

  // Raised throwing javelin tilted sharply forward (bottom-left to top-right!)
  linePx(p, 17, 13, 28, 4, PAL.woodDark, 2);
  linePx(p, 17, 13, 27, 5, PAL.woodLight, 1);
  // Cord grip wrap in throwing hand
  setPx(p, 23, 8, PAL.leatherLight);
  setPx(p, 24, 7, PAL.boneLight);
  // Sleek iron javelin tip at top-right (1px inset)
  poly(p, [[26, 6], [28, 6], [30, 2], [26, 3]], PAL.plateDark);
  linePx(p, 27, 5, 30, 2, PAL.steelHi);
  setPx(p, 27, 4, PAL.steelLight);

  applyOutline(p);
  saveSprite(p, 'orc_javelineer');
}

// ---------------------------------------------------------------------------
// 3. orc_blood_shaman.png (32x32)
// Hunched crimson-hooded orc blood-priest, horned skull headdress, bone-and-
// obsidian staff crowned with glowing blood-ruby crystal, tattered dark plum
// robes, rune glow on left palm.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Soft crimson-violet rune glow behind left palm & staff ruby (subtle aura)
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 32; x++) {
      const ds = Math.hypot(x - 26, y - 6);
      if (ds < 5.5) setPx(p, x, y, '#c91f3b', Math.round((1 - ds / 5.5) * 95));
      const dp = Math.hypot(x - 6, y - 18);
      if (dp < 4.5) setPx(p, x, y, '#a8345c', Math.round((1 - dp / 4.5) * 90));
    }
  }

  // Flowing tattered dark plum robes
  poly(p, [[9, 13], [22, 13], [24, 28], [20, 30], [16, 27], [12, 30], [8, 28]], PAL.plumVoid);
  poly(p, [[10, 14], [21, 14], [22, 27], [18, 28], [16, 26], [12, 28], [9, 27]], PAL.plumDark);
  // Lit left robe fold
  poly(p, [[10, 14], [14, 14], [13, 26], [10, 26]], PAL.plumMid);
  linePx(p, 11, 15, 11, 25, PAL.plumLight);
  // Blood-crimson ritual stole down center front
  poly(p, [[14, 13], [18, 13], [18, 26], [16, 28], [14, 26]], PAL.crimDark);
  rect(p, 15, 14, 2, 12, PAL.crimMid);
  linePx(p, 15, 15, 15, 24, PAL.crimBright);
  // Bronze/bone ritual waist rope & blood rune beads
  rect(p, 10, 19, 12, 2, PAL.boneDark);
  for (const bx of [11, 14, 17, 20]) setPx(p, bx, 19, PAL.boneLight);
  setPx(p, 16, 20, PAL.rubyGlow);

  // Hunched crimson hood & shoulder cowl
  poly(p, [[9, 13], [11, 7], [16, 5], [21, 7], [23, 13], [19, 16], [12, 16]], PAL.crimDark);
  poly(p, [[10, 12], [12, 7], [16, 6], [20, 7], [21, 12]], PAL.crimMid);
  linePx(p, 11, 8, 16, 6, PAL.crimBright);
  linePx(p, 10, 14, 14, 16, PAL.crimBright);

  // Shadowed orc face inside hood + glowing crimson-amber eyes + tusks
  rect(p, 12, 9, 7, 5, PAL.plateVoid);
  rect(p, 13, 12, 5, 2, PAL.skinDark);
  rect(p, 13, 10, 2, 1, PAL.rubyGlow);
  setPx(p, 14, 10, PAL.rubyCore);
  rect(p, 17, 10, 2, 1, PAL.rubyGlow);
  setPx(p, 17, 10, PAL.rubyCore);
  setPx(p, 13, 13, PAL.boneHi);
  setPx(p, 18, 13, PAL.boneHi);

  // Horned skull headdress resting atop crimson hood!
  disc(p, 16, 6.2, 3.8, 2.4, PAL.boneMid);
  rect(p, 13, 5, 5, 2, PAL.boneLight);
  setPx(p, 14, 5, PAL.boneHi);
  setPx(p, 14, 7, PAL.outline); // skull eye socket
  setPx(p, 17, 7, PAL.outline);
  // Sweeping curved ivory headdress horns (1px top margin, clear of staff ruby)
  linePx(p, 12, 6, 8, 2, PAL.boneMid, 2);
  setPx(p, 7, 2, PAL.boneHi);
  linePx(p, 19, 6, 21, 3, PAL.boneMid, 2);
  setPx(p, 21, 2, PAL.boneHi);

  // Left hunched sleeve & olive hand holding glowing blood-rune orb
  poly(p, [[7, 15], [11, 14], [11, 20], [6, 21]], PAL.plumDark);
  rect(p, 6, 17, 3, 2, PAL.skinMid);
  // Glowing rune spark on left palm
  disc(p, 6, 17, 1.9, 1.9, PAL.crimBright);
  setPx(p, 6, 17, PAL.rubyGlow);
  setPx(p, 5, 16, PAL.rubyCore);
  setPx(p, 7, 15, PAL.violetGlow);

  // Right arm gripping bone-and-obsidian ritual staff
  poly(p, [[20, 15], [25, 16], [25, 21], [20, 20]], PAL.plumDark);
  rect(p, 23, 17, 3, 2, PAL.skinMid);

  // Bone-and-obsidian staff crowned with glowing blood-ruby crystal
  rect(p, 25, 9, 2, 20, PAL.plateVoid);
  rect(p, 25, 9, 1, 19, PAL.plateLight); // obsidian sheen
  // Bone collar wraps along shaft
  rect(p, 24, 10, 4, 2, PAL.boneLight);
  rect(p, 24, 22, 4, 1, PAL.boneMid);
  // Curved bone cradle talons embracing floating crystal (kept clear of skull horn!)
  linePx(p, 24, 10, 23, 7, PAL.boneLight);
  linePx(p, 28, 10, 29, 7, PAL.boneMid);
  // Glowing faceted blood-ruby crystal
  poly(p, [[26, 2], [28, 5], [26, 9], [24, 5]], PAL.crimBright);
  poly(p, [[26, 3], [27, 5], [26, 8], [25, 5]], PAL.rubyGlow);
  setPx(p, 25, 4, PAL.rubyCore);
  setPx(p, 26, 5, '#ffffff');
  setPx(p, 27, 2, PAL.violetGlow);

  applySolidOutline(p, (x, y) => Math.hypot(x - 26, y - 6) < 6 || Math.hypot(x - 6, y - 18) < 5);
  saveSprite(p, 'orc_blood_shaman');
}

// ---------------------------------------------------------------------------
// 4. orc_berserker.png (32x32)
// Savage wild-eyed orc raider, bare scarred torso smeared with crimson
// warpaint, twin notched battle-axes raised high, spiked iron bracers, ragged
// fur belt.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Wide crouched berserker stance legs
  rect(p, 9, 22, 5, 8, PAL.skinDark);
  rect(p, 10, 22, 2, 5, PAL.skinMid);
  rect(p, 18, 22, 5, 8, PAL.skinDark);
  rect(p, 19, 22, 2, 5, PAL.skinMid);
  // Ragged leather foot-wraps
  rect(p, 9, 27, 5, 3, PAL.leatherDark);
  rect(p, 10, 27, 3, 1, PAL.ashLight);
  rect(p, 18, 27, 5, 3, PAL.leatherDark);
  rect(p, 19, 27, 3, 1, PAL.ashLight);

  // Ragged wolf-fur belt & tattered loincloth
  poly(p, [[8, 19], [24, 19], [23, 24], [20, 23], [16, 25], [12, 23], [9, 24]], PAL.ashDark);
  rect(p, 9, 20, 14, 2, PAL.ashMid);
  for (const fx of [10, 13, 16, 19, 22]) setPx(p, fx, 20, PAL.ashHi);
  rect(p, 13, 22, 6, 4, PAL.leatherMid);
  rect(p, 14, 20, 4, 2, PAL.bronzeMid);

  // Hulking bare scarred olive torso smeared with crimson warpaint
  poly(p, [[8, 11], [24, 11], [22, 20], [10, 20]], PAL.skinDark);
  poly(p, [[9, 11], [23, 11], [21, 19], [11, 19]], PAL.skinMid);
  disc(p, 12.5, 13.5, 3.3, 2.4, PAL.skinLight);
  disc(p, 19.5, 13.5, 3.3, 2.4, PAL.skinLight);
  rect(p, 15, 12, 2, 6, PAL.skinDeep);
  rect(p, 12, 16, 8, 1, PAL.skinDeep);
  // Jagged crimson warpaint hand-slashes & streaks!
  linePx(p, 10, 11, 13, 16, PAL.crimBright);
  linePx(p, 12, 11, 14, 15, PAL.crimHi);
  linePx(p, 21, 12, 18, 17, PAL.crimBright);
  setPx(p, 19, 14, PAL.scar);
  linePx(p, 14, 13, 18, 18, PAL.scar);

  // Wild-eyed snarling orc head with dark mohawk & crimson forehead paint
  disc(p, 16, 8.6, 4.8, 4.1, PAL.skinDark);
  disc(p, 15.8, 8.0, 4.0, 3.3, PAL.skinMid);
  rect(p, 13, 5, 6, 2, PAL.skinLight);
  // Wild spiked dark mohawk topknot
  poly(p, [[13, 5], [15, 1], [17, 1], [19, 5]], PAL.plateVoid);
  linePx(p, 15, 2, 16, 5, PAL.crimMid);
  setPx(p, 16, 2, PAL.crimHi);
  // Crimson warpaint across eyes
  rect(p, 12, 7, 8, 2, PAL.crimDark);
  rect(p, 13, 8, 2, 1, PAL.emberGold);
  setPx(p, 13, 8, '#ffffff');
  rect(p, 17, 8, 2, 1, PAL.emberGold);
  setPx(p, 18, 8, '#ffffff');
  // Wide roaring mouth & massive jagged tusks
  rect(p, 13, 10, 6, 2, PAL.crimDark);
  rect(p, 13, 10, 6, 1, PAL.outline);
  rect(p, 12, 9, 2, 3, PAL.boneLight);
  setPx(p, 12, 9, PAL.boneHi);
  rect(p, 18, 9, 2, 3, PAL.boneLight);
  setPx(p, 19, 9, PAL.boneHi);
  // Ears
  rect(p, 9, 8, 2, 2, PAL.skinMid);
  rect(p, 21, 8, 2, 2, PAL.skinMid);

  // Raised arms with spiked iron bracers!
  // Left raised arm
  poly(p, [[5, 11], [10, 11], [10, 16], [5, 15]], PAL.skinMid);
  rect(p, 5, 11, 3, 2, PAL.skinLight);
  rect(p, 4, 11, 3, 4, PAL.plateDark); // iron bracer
  setPx(p, 5, 12, PAL.steelLight);
  setPx(p, 3, 12, PAL.steelHi); // spike
  setPx(p, 3, 14, PAL.steelLight);
  // Right raised arm
  poly(p, [[22, 11], [27, 11], [27, 15], [22, 16]], PAL.skinMid);
  rect(p, 24, 11, 3, 2, PAL.skinLight);
  rect(p, 25, 11, 3, 4, PAL.plateDark);
  setPx(p, 26, 12, PAL.steelLight);
  setPx(p, 28, 12, PAL.steelHi);
  setPx(p, 28, 14, PAL.steelLight);

  // Twin notched battle-axes raised high! (Left & Right mirrored)
  // Left axe
  rect(p, 5, 5, 2, 13, PAL.woodMid);
  setPx(p, 5, 17, PAL.bronzeMid);
  poly(p, [[6, 3], [2, 4], [2, 10], [6, 10]], PAL.plateDark);
  poly(p, [[5, 4], [3, 5], [3, 9], [5, 9]], PAL.steelMid);
  linePx(p, 2, 4, 2, 9, PAL.steelHi);
  setPx(p, 2, 7, PAL.outline); // battle notch
  setPx(p, 3, 8, PAL.crimBright); // fresh blood smear

  // Right axe
  rect(p, 25, 5, 2, 13, PAL.woodMid);
  setPx(p, 26, 17, PAL.bronzeMid);
  poly(p, [[26, 3], [30, 4], [30, 10], [26, 10]], PAL.plateDark);
  poly(p, [[27, 4], [29, 5], [29, 9], [27, 9]], PAL.steelMid);
  linePx(p, 29, 4, 29, 9, PAL.steelHi);
  setPx(p, 29, 6, PAL.outline); // battle notch
  setPx(p, 28, 8, PAL.crimBright); // fresh blood smear

  applyOutline(p);
  saveSprite(p, 'orc_berserker');
}

// ---------------------------------------------------------------------------
// 5. orc_honor_guard.png (32x32)
// Elite towering chieftain guard, blackened gold-trimmed full helm with tall
// crimson crest, broad shoulder pauldrons, brutal halberd/war-axe & crimson
// banner cape.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Flowing crimson banner cape billowing behind shoulders & flanking legs
  poly(p, [[5, 11], [25, 11], [27, 29], [22, 30], [18, 27], [13, 30], [8, 29], [3, 27]], PAL.crimDark);
  poly(p, [[7, 12], [23, 12], [24, 27], [19, 28], [15, 25], [10, 28], [6, 26]], PAL.crimMid);
  linePx(p, 7, 13, 6, 25, PAL.crimBright);
  linePx(p, 22, 13, 23, 25, PAL.crimBright);
  // Gold embroidered cape hem trim
  linePx(p, 6, 26, 10, 28, PAL.goldMid);
  linePx(p, 19, 28, 24, 27, PAL.goldMid);

  // Towering blackened-iron & gold-trimmed greaves
  rect(p, 10, 22, 5, 8, PAL.plateDark);
  rect(p, 11, 22, 2, 6, PAL.plateLight);
  rect(p, 10, 24, 5, 1, PAL.goldMid);
  rect(p, 9, 28, 6, 2, PAL.plateVoid);
  rect(p, 17, 22, 5, 8, PAL.plateDark);
  rect(p, 18, 22, 2, 6, PAL.plateLight);
  rect(p, 17, 24, 5, 1, PAL.goldMid);
  rect(p, 17, 28, 6, 2, PAL.plateVoid);

  // Blackened full plate cuirass with gilded chevron trim
  poly(p, [[9, 11], [23, 11], [21, 21], [11, 21]], PAL.plateVoid);
  poly(p, [[10, 12], [22, 12], [20, 20], [12, 20]], PAL.plateDark);
  poly(p, [[11, 12], [20, 12], [19, 18], [13, 18]], PAL.plateMid);
  linePx(p, 12, 13, 16, 17, PAL.goldBright);
  linePx(p, 20, 13, 16, 17, PAL.goldMid);
  setPx(p, 16, 17, PAL.goldWhite);
  // Armored belt & noble crimson tabard
  rect(p, 10, 20, 12, 2, PAL.goldDark);
  rect(p, 14, 20, 4, 2, PAL.goldBright);
  rect(p, 13, 22, 6, 5, PAL.crimDark);
  rect(p, 14, 22, 4, 4, PAL.crimBright);
  linePx(p, 14, 26, 17, 26, PAL.goldBright);

  // Broad gold-trimmed pauldrons
  disc(p, 7.8, 12.2, 4.4, 3.4, PAL.plateVoid);
  disc(p, 7.6, 11.6, 3.5, 2.5, PAL.plateMid);
  linePx(p, 5, 10.5, 10, 10, PAL.steelLight);
  linePx(p, 4.5, 14, 10.5, 14, PAL.goldBright);

  disc(p, 23.6, 12.2, 4.4, 3.4, PAL.plateVoid);
  disc(p, 23.4, 11.6, 3.5, 2.5, PAL.plateMid);
  linePx(p, 21, 10, 26, 10.5, PAL.steelLight);
  linePx(p, 21, 14, 26.5, 14, PAL.goldBright);

  // Left gauntleted arm holding edge of cape/belt
  poly(p, [[5, 14], [9, 14], [9, 21], [5, 21]], PAL.plateDark);
  rect(p, 6, 15, 2, 4, PAL.plateLight);
  rect(p, 5, 19, 4, 2, PAL.goldMid);

  // Right gauntleted arm gripping halberd shaft
  poly(p, [[21, 14], [25, 15], [26, 21], [22, 21]], PAL.plateDark);
  rect(p, 22, 16, 2, 3, PAL.plateLight);
  rect(p, 22, 19, 4, 2, PAL.goldMid);

  // Tall sweeping crimson plume crest atop helm (1px top margin!)
  poly(p, [[13, 6], [14, 1], [18, 1], [20, 4], [19, 6]], PAL.crimDark);
  poly(p, [[14, 5], [15, 2], [18, 2], [19, 5]], PAL.crimBright);
  linePx(p, 15, 2, 17, 2, PAL.crimHi);
  rect(p, 14, 4, 4, 1, PAL.goldBright); // crest clamp

  // Blackened gold-trimmed full helm with glowing slits
  poly(p, [[11, 6], [16, 4], [21, 6], [21, 11], [16, 13], [11, 11]], PAL.plateVoid);
  poly(p, [[12, 6], [16, 5], [20, 6], [20, 10], [16, 12], [12, 10]], PAL.plateDark);
  rect(p, 15, 5, 2, 7, PAL.goldMid); // gold central ridge
  setPx(p, 15, 6, PAL.goldWhite);
  rect(p, 12, 8, 3, 1, PAL.emberGold);
  setPx(p, 13, 8, PAL.goldWhite);
  rect(p, 17, 8, 3, 1, PAL.emberGold);
  setPx(p, 18, 8, PAL.goldWhite);
  // Subtle gilded jaw-guard tusk spikes
  linePx(p, 12, 11, 14, 12, PAL.goldMid);
  linePx(p, 20, 11, 18, 12, PAL.goldMid);

  // Brutal tall halberd / war-axe upright on right flank (1px right margin!)
  rect(p, 26, 7, 2, 23, PAL.woodDark);
  rect(p, 26, 7, 1, 22, PAL.woodLight);
  setPx(p, 26, 29, PAL.goldMid);
  rect(p, 25, 8, 4, 2, PAL.goldMid);
  // Top halberd spear spike
  poly(p, [[26, 1], [28, 7], [25, 7]], PAL.steelMid);
  linePx(p, 26, 2, 26, 6, PAL.steelHi);
  // Broad crescent halberd axe blade
  poly(p, [[27, 6], [30, 8], [30, 15], [27, 16]], PAL.plateDark);
  poly(p, [[27, 7], [29, 9], [29, 14], [27, 15]], PAL.steelMid);
  linePx(p, 29, 8, 30, 14, PAL.steelHi);
  setPx(p, 24, 10, PAL.steelLight); // rear fluke

  applyOutline(p);
  saveSprite(p, 'orc_honor_guard');
}

// ---------------------------------------------------------------------------
// 6. orc_echo_bearer.png (32x32)
// Solemn spectral-bronze ancient orc oath-bearer, pale gold-ash glowing eyes,
// cracked golden-bronze lamellar armor, tattered noble ivory-crimson war-
// standard / greatspear, faint warm astral aura rim.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Faint warm astral aura rim behind silhouette (soft semi-transparent glow!)
  for (let y = 1; y < 31; y++) {
    for (let x = 1; x < 31; x++) {
      const dx = (x - 16) / 11.5;
      const dy = (y - 16) / 13.5;
      const d = Math.hypot(dx, dy);
      if (d < 1.1) {
        const ring = Math.max(0, 1 - Math.abs(d - 0.72) / 0.42);
        const core = Math.max(0, 1 - d / 1.05);
        const a = Math.round(ring * 52 + core * 36);
        if (a > 8) setPx(p, x, y, '#f5dfa0', Math.min(92, a));
      }
    }
  }

  // Flowing tattered ancient ivory-and-crimson mantle beneath lamellar skirt
  poly(p, [[10, 18], [21, 18], [22, 29], [18, 27], [15, 30], [12, 27], [9, 29]], PAL.specDark);
  poly(p, [[12, 19], [19, 19], [20, 27], [15, 28], [11, 27]], PAL.crimDark);
  rect(p, 13, 20, 5, 6, PAL.crimMid);
  linePx(p, 14, 20, 14, 26, PAL.boneLight); // ivory central stripe

  // Cracked golden-bronze lamellar boots/greaves with clear leg separation
  rect(p, 10, 22, 4, 7, PAL.specDark);
  rect(p, 11, 23, 2, 5, PAL.specMid);
  rect(p, 17, 22, 4, 7, PAL.specDark);
  rect(p, 18, 23, 2, 5, PAL.specMid);
  linePx(p, 15, 22, 15, 29, PAL.plateVoid);

  // Cracked golden-bronze lamellar armor torso (distinct horizontal scale rows!)
  poly(p, [[9, 11], [22, 11], [20, 21], [11, 21]], PAL.specDark);
  for (let row = 0; row < 4; row++) {
    const ry = 12 + row * 2;
    rect(p, 10 + (row > 2 ? 1 : 0), ry, 11 - (row > 2 ? 2 : 0), 1, row % 2 === 0 ? PAL.specLight : PAL.specMid);
  }
  // Subtle astral crack glowing down breastplate
  linePx(p, 14, 12, 16, 16, PAL.specGlow);
  setPx(p, 16, 17, PAL.specHi);
  setPx(p, 15, 19, PAL.specGlow);
  // Belt & oath seal buckle
  rect(p, 10, 19, 11, 2, PAL.bronzeDark);
  rect(p, 14, 19, 3, 2, PAL.goldBright);
  setPx(p, 15, 19, PAL.specGlow);

  // Layered bronze-lamellar shoulder pauldrons
  disc(p, 8.2, 12.2, 3.8, 2.8, PAL.specDark);
  disc(p, 8.0, 11.6, 2.8, 2.0, PAL.specLight);
  linePx(p, 6, 10.5, 10, 10, PAL.specHi);
  disc(p, 22.8, 12.2, 3.8, 2.8, PAL.specDark);
  disc(p, 22.6, 11.6, 2.8, 2.0, PAL.specLight);
  linePx(p, 21, 10, 25, 10.5, PAL.specHi);

  // Left arm resting solemnly over chest/oath-guard
  poly(p, [[6, 14], [10, 14], [10, 21], [6, 20]], PAL.specMid);
  rect(p, 7, 15, 2, 3, PAL.specLight);
  setPx(p, 8, 19, PAL.specGlow); // faint oath glow on gauntlet

  // Right arm holding tall war-standard / greatspear
  poly(p, [[21, 14], [25, 14], [25, 21], [21, 20]], PAL.specMid);
  rect(p, 22, 15, 2, 3, PAL.specLight);

  // Solemn ancient orc head & cracked bronze winged/horned crest helm
  poly(p, [[11, 5], [15.5, 3], [20, 5], [20, 11], [15.5, 12], [11, 11]], PAL.specDark);
  poly(p, [[12, 5.5], [15.5, 4], [19, 5.5], [19, 9], [15.5, 10], [12, 9]], PAL.specMid);
  linePx(p, 13, 4.5, 17, 4.5, PAL.specHi);
  // Swept ancient bronze cheek horns
  linePx(p, 11, 6, 8, 3, PAL.specLight, 2);
  setPx(p, 7, 3, PAL.specGlow);
  linePx(p, 20, 6, 23, 3, PAL.specLight, 2);
  setPx(p, 24, 3, PAL.specGlow);
  // Shadowed solemn face with pale gold-ash glowing eyes & aged ivory tusks
  rect(p, 12, 7, 7, 4, PAL.plateVoid);
  rect(p, 12, 8, 2, 1, PAL.specHi);
  setPx(p, 13, 8, PAL.specGlow);
  rect(p, 17, 8, 2, 1, PAL.specHi);
  setPx(p, 17, 8, PAL.specGlow);
  setPx(p, 13, 10, PAL.boneLight);
  setPx(p, 18, 10, PAL.boneLight);

  // Tall tattered noble ivory-crimson war-standard / greatspear upright on right
  rect(p, 25, 7, 2, 23, PAL.bronzeDark);
  rect(p, 25, 7, 1, 22, PAL.specLight);
  // Spear cross-bar & noble greatspear leaf blade
  rect(p, 23, 7, 6, 1, PAL.goldBright);
  poly(p, [[26, 1], [28, 6], [26, 8], [24, 6]], PAL.specLight);
  linePx(p, 26, 2, 26, 6, PAL.specGlow);
  // Tattered noble ivory-crimson standard banner hanging from crossbar
  poly(p, [[26, 8], [30, 8], [30, 20], [28, 18], [26, 22]], PAL.crimDark);
  poly(p, [[26, 9], [29, 9], [29, 18], [28, 17], [26, 20]], PAL.boneLight);
  rect(p, 27, 11, 2, 5, PAL.crimBright);
  setPx(p, 27, 13, PAL.goldBright); // noble oath sigil
  setPx(p, 29, 9, PAL.boneHi);

  applySolidOutline(p, (x, y) => {
    const dx = (x - 16) / 11.5;
    const dy = (y - 16) / 13.5;
    return Math.hypot(dx, dy) < 1.15;
  });
  saveSprite(p, 'orc_echo_bearer');
}

// ---------------------------------------------------------------------------
// 7. orc_chief_latran.png (64x64 Boss)
// Monumental Warchief Latran — colossal broad-shouldered orc warlord in spiked
// dark-iron & tarnished-gold warplate, massive horned war-crown, flowing
// blood-crimson fur-lined cape, colossal notched two-handed battle-axe glowing
// faintly crimson at the edge, throwing axes strapped to chest, thick tusks,
// blazing gold-crimson eyes.
// ---------------------------------------------------------------------------
{
  const p = createPng(64, 64);

  // Flowing blood-crimson cape billowing behind Warchief Latran
  poly(p, [[8, 20], [50, 20], [56, 56], [47, 60], [39, 55], [31, 61], [22, 56], [14, 60], [5, 55]], PAL.crimDark);
  poly(p, [[11, 21], [47, 21], [52, 54], [44, 57], [37, 52], [30, 58], [22, 53], [14, 56], [9, 52]], PAL.crimMid);
  // Cloth folds catching torchlight
  poly(p, [[12, 24], [21, 24], [17, 52], [10, 52]], PAL.crimBright);
  linePx(p, 14, 26, 12, 50, PAL.crimHi);
  poly(p, [[40, 24], [48, 24], [50, 52], [43, 52]], PAL.crimBright);
  linePx(p, 46, 26, 48, 50, PAL.crimHi);
  // Tarnished-gold hem trim on cape tails
  linePx(p, 10, 53, 15, 56, PAL.goldMid, 2);
  linePx(p, 29, 57, 37, 52, PAL.goldDark, 1);
  linePx(p, 44, 56, 51, 53, PAL.goldMid, 2);

  // Heavy dark-iron greaves, gilded knee-guards & monumental sabatons
  rect(p, 17, 42, 11, 16, PAL.plateVoid);
  rect(p, 18, 43, 9, 13, PAL.plateDark);
  rect(p, 19, 43, 4, 12, PAL.plateMid);
  rect(p, 20, 44, 2, 10, PAL.steelMid);
  poly(p, [[17, 44], [28, 44], [26, 49], [19, 49]], PAL.goldDark);
  rect(p, 19, 45, 7, 2, PAL.goldMid);
  linePx(p, 20, 45, 24, 45, PAL.goldBright);

  rect(p, 33, 42, 11, 16, PAL.plateVoid);
  rect(p, 34, 43, 9, 13, PAL.plateDark);
  rect(p, 35, 43, 4, 12, PAL.plateMid);
  rect(p, 36, 44, 2, 10, PAL.steelMid);
  poly(p, [[33, 44], [44, 44], [42, 49], [35, 49]], PAL.goldDark);
  rect(p, 35, 45, 7, 2, PAL.goldMid);
  linePx(p, 36, 45, 40, 45, PAL.goldBright);

  // Iron sabatons
  poly(p, [[14, 56], [28, 55], [28, 61], [14, 61]], PAL.plateVoid);
  rect(p, 15, 56, 12, 4, PAL.plateDark);
  rect(p, 16, 56, 8, 2, PAL.plateLight);
  rect(p, 15, 59, 12, 1, PAL.goldDark);
  poly(p, [[33, 55], [47, 56], [47, 61], [33, 61]], PAL.plateVoid);
  rect(p, 34, 56, 12, 4, PAL.plateDark);
  rect(p, 35, 56, 8, 2, PAL.plateLight);
  rect(p, 34, 59, 12, 1, PAL.goldDark);

  // Colossal broad dark-iron & tarnished-gold warplate cuirass
  poly(p, [[13, 19], [48, 19], [45, 43], [16, 43]], PAL.plateVoid);
  poly(p, [[15, 20], [46, 20], [43, 41], [18, 41]], PAL.plateDark);
  poly(p, [[18, 22], [43, 22], [40, 38], [21, 38]], PAL.plateMid);
  // Top-left plate specular bevel
  poly(p, [[18, 22], [30, 22], [29, 28], [19, 28]], PAL.plateLight);
  linePx(p, 19, 22, 29, 22, PAL.steelLight);
  // Tarnished-gold chest ribs & bold chevron
  rect(p, 18, 26, 25, 2, PAL.goldDark);
  rect(p, 19, 26, 23, 1, PAL.goldMid);
  linePx(p, 21, 30, 30, 37, PAL.goldMid, 2);
  linePx(p, 40, 30, 31, 37, PAL.goldMid, 2);
  linePx(p, 22, 30, 30, 36, PAL.goldBright, 1);
  setPx(p, 30, 37, PAL.goldWhite);

  // Diagonal leather baldric + TWO throwing axes strapped cleanly to chest!
  linePx(p, 18, 21, 41, 39, PAL.leatherDark, 4);
  linePx(p, 19, 21, 40, 38, PAL.leatherMid, 2);
  // Throwing axe 1 (upper left chest)
  linePx(p, 21, 29, 28, 23, PAL.woodMid, 2);
  poly(p, [[25, 21], [29, 22], [28, 27], [24, 25]], PAL.steelMid);
  linePx(p, 28, 22, 28, 26, PAL.steelHi);
  // Throwing axe 2 (lower right chest)
  linePx(p, 31, 35, 38, 29, PAL.woodMid, 2);
  poly(p, [[35, 27], [39, 28], [38, 33], [34, 31]], PAL.steelMid);
  linePx(p, 38, 28, 38, 32, PAL.steelHi);

  // Rich wolf-fur mantle lining cape collar across broad shoulders!
  poly(p, [[8, 17], [22, 16], [24, 23], [7, 25], [5, 21]], PAL.ashDark);
  poly(p, [[9, 17], [21, 16], [22, 22], [8, 23]], PAL.ashMid);
  for (let fx = 9; fx <= 20; fx += 2) {
    linePx(p, fx, 17, fx - 1, 22, fx % 4 === 0 ? PAL.ashHi : PAL.ashLight);
  }
  poly(p, [[39, 16], [53, 17], [56, 21], [54, 25], [37, 23]], PAL.ashDark);
  poly(p, [[40, 16], [52, 17], [53, 23], [39, 22]], PAL.ashMid);
  for (let fx = 41; fx <= 52; fx += 2) {
    linePx(p, fx, 17, fx + 1, 22, fx % 4 === 0 ? PAL.ashHi : PAL.ashLight);
  }

  // Heavy gold-iron warbelt & crimson-gold warlord tabard
  rect(p, 16, 39, 29, 5, PAL.goldDark);
  rect(p, 17, 40, 27, 3, PAL.goldMid);
  linePx(p, 17, 40, 43, 40, PAL.goldBright);
  poly(p, [[24, 43], [37, 43], [36, 56], [30.5, 58], [25, 56]], PAL.crimDark);
  poly(p, [[26, 44], [35, 44], [34, 54], [30.5, 56], [27, 54]], PAL.crimMid);
  linePx(p, 26, 44, 27, 54, PAL.crimBright);
  // Noble Latran crimson-gold diamond fang sigil
  poly(p, [[30.5, 46], [33.5, 49.5], [30.5, 53], [27.5, 49.5]], PAL.goldMid);
  poly(p, [[30.5, 47.5], [32.2, 49.5], [30.5, 51.5], [28.8, 49.5]], PAL.crimBright);
  setPx(p, 30.5, 49.5, PAL.rubyCore);
  // Massive belt buckle
  rect(p, 26, 38, 9, 6, PAL.plateDark);
  rect(p, 27, 39, 7, 4, PAL.goldBright);
  rect(p, 29, 40, 3, 2, PAL.crimBright);
  setPx(p, 30, 40, PAL.rubyGlow);

  // Spiked dark-iron & tarnished-gold pauldrons
  disc(p, 13, 23, 8.2, 6.2, PAL.plateVoid);
  disc(p, 12.6, 22.2, 7.2, 5.2, PAL.plateDark);
  disc(p, 12.2, 21.4, 5.4, 3.8, PAL.plateMid);
  linePx(p, 6, 20, 17, 18.5, PAL.steelLight, 2);
  linePx(p, 5, 24, 18, 25, PAL.goldMid, 2);
  poly(p, [[7, 18], [3, 11], [10, 17]], PAL.boneMid);
  linePx(p, 7, 18, 3, 11, PAL.boneHi);
  poly(p, [[12, 16], [9, 10], [15, 16]], PAL.goldMid);
  linePx(p, 12, 16, 9, 10, PAL.goldBright);

  disc(p, 48, 23, 8.2, 6.2, PAL.plateVoid);
  disc(p, 47.6, 22.2, 7.2, 5.2, PAL.plateDark);
  disc(p, 47.2, 21.4, 5.4, 3.8, PAL.plateMid);
  linePx(p, 43, 18.5, 54, 20, PAL.steelLight, 2);
  linePx(p, 42, 25, 55, 24, PAL.goldMid, 2);
  poly(p, [[53, 18], [57, 11], [50, 17]], PAL.boneMid);
  linePx(p, 53, 18, 57, 11, PAL.boneHi);

  // Powerful left arm & spiked dark-iron gauntlet
  poly(p, [[6, 26], [14, 27], [13, 38], [5, 37]], PAL.skinDark);
  rect(p, 7, 28, 5, 6, PAL.skinMid);
  rect(p, 8, 28, 3, 3, PAL.skinLight);
  linePx(p, 8, 29, 11, 33, PAL.scar);
  poly(p, [[4, 35], [13, 35], [12, 44], [3, 43]], PAL.plateDark);
  rect(p, 5, 36, 6, 4, PAL.plateMid);
  linePx(p, 4, 37, 12, 37, PAL.goldBright);
  rect(p, 4, 42, 8, 3, PAL.steelMid);
  setPx(p, 5, 42, PAL.steelHi);
  setPx(p, 8, 42, PAL.steelHi);

  // Right arm gripping colossal two-handed battle-axe shaft
  poly(p, [[45, 26], [53, 25], [55, 39], [47, 39]], PAL.skinDark);
  rect(p, 47, 27, 5, 6, PAL.skinMid);
  poly(p, [[46, 35], [55, 35], [55, 44], [46, 44]], PAL.plateDark);
  linePx(p, 47, 37, 54, 37, PAL.goldBright);
  rect(p, 47, 42, 7, 2, PAL.steelMid);

  // Monumental Warchief Latran head
  disc(p, 30.5, 14.8, 8.6, 7.5, PAL.skinDeep);
  disc(p, 30.3, 14.2, 7.6, 6.5, PAL.skinDark);
  disc(p, 30.0, 13.5, 6.2, 5.2, PAL.skinMid);
  rect(p, 26, 10, 8, 3, PAL.skinLight);
  // Ears
  poly(p, [[21, 12], [24, 12], [24, 16], [20, 15]], PAL.skinDark);
  poly(p, [[37, 12], [40, 12], [41, 15], [37, 16]], PAL.skinDark);
  // Deep war-scar down cheek
  linePx(p, 26, 10, 26, 18, PAL.scar);
  // Tarnished-gold iron chin-guard
  poly(p, [[23, 17], [38, 17], [36, 22], [25, 22]], PAL.plateDark);
  rect(p, 26, 19, 9, 2, PAL.goldMid);
  linePx(p, 26, 19, 34, 19, PAL.goldBright);
  // Blazing gold-crimson eyes under deep dark brow!
  rect(p, 23, 12, 15, 2, PAL.skinDeep);
  rect(p, 24, 13, 4, 2, PAL.crimBright);
  rect(p, 25, 13, 2, 1, PAL.goldWhite);
  rect(p, 33, 13, 4, 2, PAL.crimBright);
  rect(p, 34, 13, 2, 1, PAL.goldWhite);
  // Snarling muzzle & MASSIVE thick ivory tusks!
  rect(p, 27, 15, 7, 3, PAL.skinDeep);
  rect(p, 24, 17, 13, 2, PAL.outline);
  poly(p, [[22, 19], [25, 19], [25, 12], [23, 13]], PAL.boneMid);
  linePx(p, 23, 13, 23, 19, PAL.boneHi);
  poly(p, [[36, 19], [39, 19], [38, 13], [36, 12]], PAL.boneMid);
  linePx(p, 37, 13, 37, 19, PAL.boneHi);
  rect(p, 28, 17, 2, 1, PAL.boneLight);
  rect(p, 31, 17, 2, 1, PAL.boneLight);

  // Massive horned war-crown (gold & dark-iron with crimson ruby center!)
  poly(p, [[20, 8], [41, 8], [40, 12], [21, 12]], PAL.plateVoid);
  rect(p, 21, 7, 19, 4, PAL.goldDark);
  rect(p, 22, 8, 17, 2, PAL.goldMid);
  linePx(p, 22, 8, 38, 8, PAL.goldBright);
  // Five jagged war-crown spikes
  poly(p, [[21, 7], [22, 2], [25, 7]], PAL.goldMid);
  linePx(p, 22, 2, 22, 7, PAL.goldBright);
  poly(p, [[26, 7], [27, 4], [29, 7]], PAL.goldMid);
  poly(p, [[28, 7], [30.5, 1], [33, 7]], PAL.goldMid);
  linePx(p, 30.5, 1, 30.5, 7, PAL.goldWhite);
  rect(p, 29, 6, 3, 2, PAL.crimBright);
  setPx(p, 30, 6, PAL.rubyCore);
  poly(p, [[32, 7], [34, 4], [35, 7]], PAL.goldMid);
  poly(p, [[36, 7], [39, 2], [40, 7]], PAL.goldMid);
  linePx(p, 39, 2, 39, 7, PAL.goldBright);
  // Massive sweeping war-horns with gold collars
  linePx(p, 21, 9, 13, 4, PAL.boneDark, 4);
  linePx(p, 13, 4, 10, 2, PAL.plateDark, 2);
  linePx(p, 21, 8, 13, 3, PAL.boneLight, 2);
  rect(p, 19, 7, 3, 4, PAL.goldBright);
  linePx(p, 40, 9, 47, 4, PAL.boneDark, 4);
  linePx(p, 47, 4, 50, 2, PAL.plateDark, 2);
  linePx(p, 40, 8, 47, 3, PAL.boneLight, 2);
  rect(p, 39, 7, 3, 4, PAL.goldBright);

  // Colossal notched two-handed battle-axe glowing faintly crimson at edge!
  rect(p, 49, 15, 4, 45, PAL.woodDark);
  rect(p, 50, 15, 1, 44, PAL.woodLight);
  // Gold pommel cap & iron grip bands
  rect(p, 48, 58, 6, 3, PAL.goldMid);
  rect(p, 48, 49, 6, 2, PAL.plateLight);
  rect(p, 48, 28, 6, 2, PAL.plateLight);
  rect(p, 47, 17, 8, 4, PAL.goldDark);
  rect(p, 48, 18, 6, 2, PAL.goldBright);

  // Massive broad curved bearded notched battle-axe head (1px right margin!)
  poly(p, [
    [49, 3], [57, 2], [61, 5], [59, 9], [61, 13], [59, 17],
    [61, 21], [57, 24], [52, 21], [48, 17], [46, 12], [47, 7],
  ], PAL.plateVoid);
  poly(p, [
    [50, 4], [56, 3], [59, 6], [58, 9], [59, 13], [58, 17],
    [59, 20], [56, 22], [51, 19], [49, 16], [48, 12], [49, 7],
  ], PAL.plateDark);
  poly(p, [[50, 6], [56, 6], [57, 13], [55, 19], [50, 17], [49, 12]], PAL.steelMid);
  // Crisp battle notches carved into cutting edge
  setPx(p, 59, 9, PAL.outline);
  setPx(p, 59, 17, PAL.outline);
  // Faint crimson edge glow along sweeping notched crescent blade!
  linePx(p, 57, 3, 60, 6, PAL.crimBright);
  linePx(p, 60, 11, 61, 15, PAL.rubyGlow);
  setPx(p, 60, 13, PAL.rubyCore);
  linePx(p, 60, 19, 57, 23, PAL.crimBright);
  // Engraved gold-crimson rune line along flat
  linePx(p, 52, 8, 52, 17, PAL.crimMid);
  setPx(p, 52, 11, PAL.rubyGlow);
  setPx(p, 52, 15, PAL.rubyGlow);
  // Subtle crimson sparks around blade edge
  setPx(p, 62, 6, PAL.crimHi);
  setPx(p, 62, 14, PAL.rubyGlow);
  setPx(p, 58, 1, PAL.crimBright);

  applyOutline(p);
  saveSprite(p, 'orc_chief_latran');
}

// ---------------------------------------------------------------------------
// 8. balthazar_herald.png (32x32, NO flash!)
// Noble armored stone-and-gold winged-crest emissary standing solemnly with
// lowered greatsword and warm golden mantle.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Flowing warm golden-ochre mantle behind shoulders & down past knees
  poly(p, [[6, 11], [25, 11], [26, 28], [21, 30], [16, 28], [10, 30], [5, 28]], PAL.goldDark);
  poly(p, [[8, 12], [23, 12], [24, 27], [19, 28], [16, 26], [11, 28], [7, 26]], PAL.goldMid);
  linePx(p, 8, 13, 8, 25, PAL.goldBright);
  linePx(p, 22, 13, 23, 25, PAL.goldBright);
  // Crimson inner royal lining accent
  linePx(p, 10, 27, 21, 27, PAL.crimMid);

  // Stone-and-iron noble greaves & armored boots
  rect(p, 11, 22, 4, 8, PAL.stoneDark);
  rect(p, 12, 22, 2, 6, PAL.stoneLight);
  rect(p, 10, 28, 5, 2, PAL.plateDark);
  rect(p, 17, 22, 4, 8, PAL.stoneDark);
  rect(p, 18, 22, 2, 6, PAL.stoneLight);
  rect(p, 17, 28, 5, 2, PAL.plateDark);

  // Noble sculpted stone-and-gold cuirass
  poly(p, [[10, 11], [22, 11], [20, 21], [12, 21]], PAL.stoneDark);
  poly(p, [[11, 12], [21, 12], [19, 20], [13, 20]], PAL.stoneMid);
  rect(p, 12, 12, 8, 4, PAL.stoneLight);
  // Engraved gilded breast chevron / sun-crest
  linePx(p, 12, 13, 16, 17, PAL.goldBright);
  linePx(p, 20, 13, 16, 17, PAL.goldMid);
  setPx(p, 16, 14, PAL.goldWhite);
  rect(p, 11, 20, 10, 2, PAL.goldDark);
  rect(p, 14, 20, 4, 2, PAL.goldBright);

  // Broad golden-rimmed stone shoulder pauldrons
  disc(p, 8.8, 12.2, 3.8, 2.8, PAL.stoneDark);
  disc(p, 8.6, 11.6, 2.8, 2.0, PAL.stoneLight);
  linePx(p, 6, 10.5, 11, 10, PAL.stoneHi);
  linePx(p, 6, 14, 11, 14, PAL.goldBright);
  disc(p, 23.2, 12.2, 3.8, 2.8, PAL.stoneDark);
  disc(p, 23.0, 11.6, 2.8, 2.0, PAL.stoneLight);
  linePx(p, 21, 10, 26, 10.5, PAL.stoneHi);
  linePx(p, 21, 14, 26, 14, PAL.goldBright);

  // Symmetric solemn stone-masked head with gilded WINGED CREST!
  // Twin swept golden wings arching out from helm temples (1px top margin)
  poly(p, [[12, 7], [7, 4], [5, 1], [9, 2], [12, 5]], PAL.goldMid);
  linePx(p, 6, 2, 11, 5, PAL.goldBright);
  setPx(p, 6, 1, PAL.goldWhite);
  poly(p, [[20, 7], [25, 4], [27, 1], [23, 2], [20, 5]], PAL.goldMid);
  linePx(p, 26, 2, 21, 5, PAL.goldBright);
  setPx(p, 26, 1, PAL.goldWhite);

  // Domed stone-and-gold helm + solemn sculpted bronze visage mask
  poly(p, [[12, 5], [16, 3], [20, 5], [20, 11], [16, 12], [12, 11]], PAL.stoneDark);
  poly(p, [[13, 5.5], [16, 4], [19, 5.5], [19, 10], [16, 11], [13, 10]], PAL.goldMid);
  linePx(p, 13, 5.5, 16, 4, PAL.goldWhite);
  rect(p, 15, 4, 2, 6, PAL.goldBright); // noble nasal ridge
  // Calm glowing eye-slits
  rect(p, 13, 8, 2, 1, PAL.goldWhite);
  rect(p, 17, 8, 2, 1, PAL.goldWhite);
  // Subtle serene carved mouth crease
  linePx(p, 14, 10, 18, 10, PAL.bronzeDark);

  // Lowered greatsword planted straight solemnly down CENTER-FRONT!
  // Both armored forearms angled inward to clasp crossguard/pommel
  poly(p, [[7, 14], [11, 14], [14, 18], [10, 19]], PAL.stoneMid);
  poly(p, [[25, 14], [21, 14], [18, 18], [22, 19]], PAL.stoneMid);
  rect(p, 13, 17, 6, 2, PAL.goldBright); // gauntleted hands on hilt

  // Pommel, grip, winged crossguard & vertical gleaming steel blade
  rect(p, 15, 14, 2, 2, PAL.goldWhite);
  rect(p, 15, 16, 2, 3, PAL.leatherDark);
  linePx(p, 11, 19, 21, 19, PAL.goldMid, 2);
  linePx(p, 11, 19, 21, 19, PAL.goldBright, 1);
  // Vertical greatsword blade resting point-down at y=29
  poly(p, [[14, 20], [18, 20], [17, 28], [16, 30], [15, 28]], PAL.steelMid);
  linePx(p, 15, 20, 15, 28, PAL.steelHi);
  linePx(p, 16, 20, 16, 27, PAL.plateLight);
  setPx(p, 16, 29, PAL.steelHi);

  applyOutline(p);
  saveSprite(p, 'balthazar_herald', false);
}

// ---------------------------------------------------------------------------
// 9. weapon_phalanx_shield.png (24x28, matches weapon_shield_tower.png!)
// Ornate bronze-and-dark-iron phalanx kite/tower shield with chevron trim.
// ---------------------------------------------------------------------------
{
  const p = createPng(24, 28);

  // Tapered noble phalanx kite/tower shield body (1px outline margin!)
  poly(p, [[3, 2], [21, 2], [22, 5], [21, 18], [17, 24], [12, 26], [7, 24], [3, 18], [2, 5]], PAL.plateVoid);
  poly(p, [[4, 3], [20, 3], [21, 5], [20, 17], [16, 23], [12, 25], [8, 23], [4, 17], [3, 5]], PAL.plateDark);
  // Inner recessed dark-iron plate (top-left lit)
  poly(p, [[5, 4], [19, 4], [19, 17], [15, 22], [12, 24], [9, 22], [5, 17]], PAL.plateMid);
  poly(p, [[5, 4], [12, 4], [12, 23], [9, 22], [5, 17]], PAL.plateLight);

  // Ornate riveted bronze outer rim frame
  linePx(p, 4, 3, 20, 3, PAL.bronzeLight, 1);
  linePx(p, 3, 5, 4, 17, PAL.bronzeLight, 1);
  linePx(p, 4, 17, 8, 23, PAL.bronzeMid, 1);
  linePx(p, 8, 23, 12, 25, PAL.bronzeMid, 1);
  linePx(p, 21, 5, 20, 17, PAL.bronzeDark, 1);
  linePx(p, 20, 17, 16, 23, PAL.bronzeDark, 1);
  linePx(p, 16, 23, 12, 25, PAL.bronzeDark, 1);

  // Bold double bronze chevron trim across shield face!
  linePx(p, 6, 8, 12, 13, PAL.goldBright, 2);
  linePx(p, 18, 8, 12, 13, PAL.goldMid, 2);
  linePx(p, 6, 15, 12, 20, PAL.bronzeLight, 2);
  linePx(p, 18, 15, 12, 20, PAL.bronzeMid, 2);
  // Subtle vertical spine highlight
  linePx(p, 12, 4, 12, 23, PAL.goldDark, 1);

  // Central raised bronze boss
  disc(p, 12, 12, 2.5, 2.6, PAL.bronzeDark);
  disc(p, 12, 11.5, 1.8, 1.8, PAL.goldMid);
  setPx(p, 11, 11, PAL.goldWhite);

  // Corner iron/steel rivets
  for (const [rx, ry] of [[5, 5], [19, 5], [5, 12], [19, 12], [6, 18], [18, 18], [12, 23]] as const) {
    setPx(p, rx, ry, PAL.steelHi);
  }
  // Battle scratches
  setPx(p, 8, 16, PAL.steelHi);
  setPx(p, 15, 7, PAL.plateVoid);

  applyOutline(p);
  saveSprite(p, 'weapon_phalanx_shield', false);
}

// ---------------------------------------------------------------------------
// 10. proj_javelin.png (16x16, matches proj_arrow_reg.png!)
// Sleek iron-tipped wooden javelin, horizontal pointing RIGHT.
// ---------------------------------------------------------------------------
{
  const p = createPng(16, 16);

  // Long sleek wooden shaft with subtle butt cap (full 1px outline margin!)
  rect(p, 2, 7, 8, 2, PAL.woodDark);
  linePx(p, 3, 7, 9, 7, PAL.woodLight);
  setPx(p, 2, 7, PAL.bronzeMid); // butt ferrule
  // Leather throwing wrap near center
  rect(p, 5, 7, 2, 2, PAL.leatherLight);
  setPx(p, 6, 7, PAL.boneLight);
  // Iron socket collar
  rect(p, 9, 6, 1, 4, PAL.bronzeLight);
  // Sleek sharp iron leaf tip pointing RIGHT
  poly(p, [[10, 5], [14, 7.5], [14, 8.5], [10, 11]], PAL.plateDark);
  linePx(p, 10, 6, 13, 7, PAL.steelHi);
  linePx(p, 10, 9, 13, 8, PAL.steelMid);
  setPx(p, 13, 7, '#ffffff');

  applyOutline(p);
  saveSprite(p, 'proj_javelin', false);
}

// ---------------------------------------------------------------------------
// 11. proj_throwing_axe.png (16x16, matches proj_arrow_reg.png!)
// Spinning dark-iron throwing axe angled dynamically.
// ---------------------------------------------------------------------------
{
  const p = createPng(16, 16);

  // Faint kinetic spin trail arcs (subtle semi-transparent steel wisps)
  setPx(p, 2, 4, '#a8b0bd', 120);
  setPx(p, 3, 3, '#dce2ea', 160);
  setPx(p, 13, 12, '#a8b0bd', 120);
  setPx(p, 12, 13, '#dce2ea', 160);

  // Diagonal wooden haft from bottom-left to upper-center
  linePx(p, 3, 12, 10, 5, PAL.woodDark, 2);
  linePx(p, 3, 12, 9, 6, PAL.woodLight, 1);
  setPx(p, 3, 13, PAL.bronzeMid); // pommel cap
  setPx(p, 9, 6, PAL.bronzeLight); // collar

  // Curved bearded dark-iron throwing axe blade sweeping upper-right (1px margin)
  poly(p, [[7, 3], [12, 4], [13, 8], [9, 10], [7, 7]], PAL.plateDark);
  poly(p, [[8, 4], [11, 5], [12, 8], [9, 9]], PAL.steelMid);
  linePx(p, 11, 4, 13, 8, PAL.steelHi);
  setPx(p, 12, 6, '#ffffff');
  setPx(p, 10, 9, PAL.outline); // notch
  setPx(p, 11, 8, PAL.crimBright); // blood fleck

  applySolidOutline(p, (x, y) => (x <= 3 && y <= 4) || (x >= 12 && y >= 12));
  saveSprite(p, 'proj_throwing_axe', false);
}

// ---------------------------------------------------------------------------
// 12. proj_blood_bolt.png (20x20, matches proj_arcane_bolt.png!)
// Glowing crimson-violet blood hex orb with trailing sparks, pointing RIGHT.
// ---------------------------------------------------------------------------
{
  const p = createPng(20, 20);

  // Soft outer crimson-violet hex aura glow
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      const d = Math.hypot((x - 12.5) / 6.5, (y - 9.5) / 5.5);
      if (d < 1.1) {
        const a = Math.round((1 - d / 1.1) * 145);
        setPx(p, x, y, x < 10 ? PAL.violetGlow : PAL.crimBright, a);
      }
    }
  }

  // Sweeping dark-violet/plum hex tail streaming LEFT
  poly(p, [[2, 9], [7, 6], [12, 6], [12, 13], [7, 13]], PAL.plumDark);
  poly(p, [[3, 9], [7, 7], [11, 7], [11, 12], [7, 12]], PAL.plumLight);
  linePx(p, 4, 9, 10, 9, PAL.violetGlow);
  // Crisp trailing hex sparks
  setPx(p, 3, 5, PAL.violetGlow);
  setPx(p, 5, 14, PAL.crimHi);
  setPx(p, 1, 11, PAL.plumLight);

  // Pulsing blood-ruby hex orb head on RIGHT
  poly(p, [[9, 9], [13, 4], [18, 9], [13, 15]], PAL.crimBright);
  poly(p, [[10, 9], [13, 6], [17, 9], [13, 13]], PAL.rubyGlow);
  rect(p, 12, 8, 3, 3, PAL.rubyCore);
  setPx(p, 13, 9, '#ffffff');
  setPx(p, 17, 9, PAL.rubyCore); // leading tip glint

  saveSprite(p, 'proj_blood_bolt', false);
}

// ---------------------------------------------------------------------------
// 13. Tile: war_drum.png (32x32)
// Heavy tribal war-drum on wooden X-frame, stretched hide drumhead painted
// with crimson fang-sigil, iron studs, resting drumsticks, grounded shadow.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Soft semi-transparent ground shadow
  disc(p, 16, 27.5, 11.5, 3.2, '#100d15', 145);
  disc(p, 16, 27.5, 8.8, 2.0, '#0b090f', 180);

  // Wooden X-frame trestle legs beneath drum barrel
  linePx(p, 7, 19, 11, 28, PAL.woodDark, 3);
  linePx(p, 8, 19, 11, 27, PAL.woodMid, 1);
  linePx(p, 24, 19, 20, 28, PAL.woodDark, 3);
  linePx(p, 23, 19, 20, 27, PAL.woodMid, 1);
  linePx(p, 10, 25, 22, 25, PAL.woodDark, 2); // cross-beam
  linePx(p, 10, 25, 21, 25, PAL.woodLight, 1);

  // Heavy cylindrical wooden drum barrel (3/4 perspective)
  poly(p, [[6, 11], [26, 11], [25, 22], [22, 25], [10, 25], [7, 22]], PAL.woodDark);
  poly(p, [[7, 12], [25, 12], [24, 21], [21, 24], [11, 24], [8, 21]], PAL.woodMid);
  // Lit left curve highlight
  poly(p, [[8, 13], [13, 13], [13, 23], [9, 22]], PAL.woodLight);
  // Zigzag rawhide tension lacing around barrel!
  for (let i = 0; i < 4; i++) {
    const lx = 8 + i * 4;
    linePx(p, lx, 15, lx + 2, 22, PAL.boneDark);
    linePx(p, lx + 2, 22, lx + 4, 15, PAL.boneMid);
  }
  // Iron bottom hoop
  linePx(p, 8, 22, 11, 24, PAL.plateDark, 2);
  linePx(p, 11, 24, 21, 24, PAL.plateMid, 2);
  linePx(p, 21, 24, 24, 22, PAL.plateDark, 2);

  // Wide tilted stretched rawhide drumhead (top oval face!)
  disc(p, 16, 11.5, 10.6, 6.2, PAL.plateDark); // outer iron rim hoop
  disc(p, 16, 11.5, 9.4, 5.2, PAL.boneDark);
  disc(p, 16, 11.2, 8.8, 4.7, PAL.boneMid);
  disc(p, 15.2, 10.7, 7.2, 3.6, PAL.boneLight);
  disc(p, 14.2, 10.0, 4.2, 1.9, PAL.boneHi);

  // Iron studs around rim hoop
  for (const [sx, sy] of [
    [6, 11], [9, 7], [16, 6], [23, 7], [26, 11], [23, 15], [16, 17], [9, 15],
  ] as const) {
    setPx(p, sx, sy, PAL.steelLight);
  }

  // Painted crimson fang-sigil across drumhead!
  linePx(p, 11, 10, 14, 14, PAL.crimBright, 2);
  linePx(p, 16, 8, 16, 14, PAL.crimDark, 2);
  linePx(p, 21, 10, 18, 14, PAL.crimBright, 2);
  setPx(p, 13, 10, PAL.crimHi);
  setPx(p, 16, 9, PAL.crimBright);
  setPx(p, 19, 10, PAL.crimHi);
  linePx(p, 12, 9, 20, 9, PAL.crimMid);

  // Resting drumsticks crossed neatly on top of drumhead!
  linePx(p, 8, 6, 19, 13, PAL.woodDark, 2);
  linePx(p, 8, 6, 18, 12, PAL.woodLight, 1);
  disc(p, 19, 13, 1.2, 1.1, PAL.leatherLight); // wrapped tip

  linePx(p, 24, 5, 13, 12, PAL.woodDark, 2);
  linePx(p, 24, 5, 14, 11, PAL.woodLight, 1);
  disc(p, 13, 12, 1.2, 1.1, PAL.leatherLight);

  applySolidOutline(p);
  saveTile(p, 'war_drum');
}

// ---------------------------------------------------------------------------
// 14. Tile: blood_brazier.png (32x32)
// Monumental dark-iron bowl cauldron blazing with crimson-gold blood-fire
// flames & skull/horn rims, transparent background with soft grounded shadow.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Soft semi-transparent ground shadow
  disc(p, 16, 28, 11.2, 3.0, '#100d15', 145);
  disc(p, 16, 28, 8.2, 1.9, '#0b090f', 180);

  // Subtle crimson-gold fire aura halo around upper flames
  for (let y = 0; y < 22; y++) {
    for (let x = 2; x < 30; x++) {
      const d = Math.hypot((x - 16) / 11, (y - 9.5) / 9.5);
      if (d < 1.05) {
        const a = Math.round((1 - d / 1.05) * 82);
        if (a > 6) setPx(p, x, y, d < 0.55 ? '#ff7d30' : '#b81d31', a);
      }
    }
  }

  // Heavy clawed dark-iron cauldron pedestal, iron brace & tripod legs
  rect(p, 11, 21, 10, 6, PAL.plateVoid); // solid recessed shadow brace behind tripod
  linePx(p, 11, 21, 8, 28, PAL.plateDark, 3);
  linePx(p, 11, 21, 9, 27, PAL.plateLight, 1);
  linePx(p, 21, 21, 24, 28, PAL.plateDark, 3);
  linePx(p, 21, 21, 22, 27, PAL.plateLight, 1);
  rect(p, 14, 22, 4, 6, PAL.plateVoid);
  rect(p, 15, 22, 2, 5, PAL.plateMid);
  rect(p, 12, 26, 8, 2, PAL.plateDark);

  // Sweeping curved ivory horns flaring from cauldron rim!
  linePx(p, 8, 14, 4, 9, PAL.boneDark, 3);
  linePx(p, 8, 13, 4, 8, PAL.boneLight, 1);
  setPx(p, 4, 8, PAL.boneHi);
  linePx(p, 24, 14, 28, 9, PAL.boneDark, 3);
  linePx(p, 24, 13, 28, 8, PAL.boneLight, 1);
  setPx(p, 28, 8, PAL.boneHi);

  // Monumental dark-iron bowl cauldron
  poly(p, [[5, 13], [27, 13], [25, 20], [21, 23], [11, 23], [7, 20]], PAL.plateVoid);
  poly(p, [[6, 14], [26, 14], [24, 19], [20, 22], [12, 22], [8, 19]], PAL.plateDark);
  poly(p, [[7, 14], [17, 14], [17, 21], [11, 21], [8, 18]], PAL.plateMid);
  linePx(p, 6, 13, 26, 13, PAL.plateLight, 2);
  linePx(p, 7, 13, 18, 13, PAL.steelLight, 1);
  // Bronze rib collar
  linePx(p, 8, 17, 24, 17, PAL.bronzeMid);

  // Miniature skull bosses pinned along rim front
  for (const sx of [10, 16, 22]) {
    disc(p, sx, 16.5, 2.0, 2.0, PAL.boneMid);
    setPx(p, sx - 1, 15, PAL.boneHi);
    setPx(p, sx - 1, 17, PAL.outline);
    setPx(p, sx + 1, 17, PAL.outline);
  }

  // Glowing crimson coals brimming inside cauldron
  rect(p, 8, 12, 16, 2, PAL.crimDark);
  rect(p, 9, 12, 14, 1, PAL.crimBright);

  // Blazing crimson-gold blood-fire flames leaping high with sharp flickering tips!
  poly(p, [[9, 13], [10, 7], [13, 10], [16, 1], [18, 8], [21, 5], [23, 13]], PAL.crimBright);
  poly(p, [[11, 13], [12, 8], [14, 6], [16, 3], [18, 8], [20, 7], [21, 13]], PAL.rubyGlow);
  poly(p, [[12, 13], [13, 8], [16, 5], [19, 9], [20, 13]], PAL.emberBright);
  poly(p, [[13, 13], [14, 9], [16, 7], [18, 9], [19, 13]], PAL.goldBright);
  rect(p, 15, 10, 2, 3, PAL.goldWhite);
  setPx(p, 16, 9, PAL.goldWhite);
  // Leaping blood-ember sparks
  setPx(p, 12, 4, PAL.crimHi);
  setPx(p, 16, 1, PAL.goldWhite);
  setPx(p, 21, 3, PAL.emberGold);
  setPx(p, 24, 6, PAL.rubyGlow);

  applySolidOutline(p, (_x, y) => y < 12);
  saveTile(p, 'blood_brazier');
}

// ---------------------------------------------------------------------------
// 15. Tile: smoke_cloud.png (32x32)
// Thick billowing semi-transparent charcoal-slate siege smoke wisps with HIGH
// alpha in center so it visibly blocks LOS!
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Overlapping thick charcoal-slate billows (dense center alpha 220..248!)
  const puffs: Array<[number, number, number, number, string, number]> = [
    [16, 17, 11.5, 9.8, '#1d1d24', 225],
    [10, 18, 7.8, 6.8, '#282a34', 205],
    [22, 18, 7.6, 6.5, '#2b2d38', 200],
    [15, 13, 8.8, 7.4, '#363a47', 235],
    [12, 15, 6.2, 5.2, '#4a4f5e', 238],
    [20, 14, 5.8, 5.0, '#444957', 225],
    [16, 19, 7.5, 5.8, '#2e303b', 240],
    [14, 11, 5.2, 4.0, '#606675', 210],
    [18, 22, 5.8, 4.2, '#3d3f4d', 185],
    [8, 12, 4.8, 4.2, '#4c505e', 165],
    [24, 12, 4.5, 3.8, '#404452', 160],
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      // Soft feather at outer 3px tile border so adjacent smoke clouds fuse nicely
      const edgeDist = Math.min(x, y, 31 - x, 31 - y);
      const edgeFade = edgeDist < 3 ? (edgeDist + 0.5) / 3.5 : 1;
      const n = fbm(x, y, 4.5, 88);
      for (const [cx, cy, rx, ry, hex, maxA] of puffs) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        const falloff = Math.pow(1 - d2, 0.72) * (0.72 + n * 0.48);
        const a = Math.round(maxA * falloff * edgeFade);
        if (a > 10) setPx(p, x, y, hex, Math.min(248, a));
      }
      // Subtle high center boost to guarantee dense LOS-blocking siege cloud
      const cd = Math.hypot((x - 16) / 8.5, (y - 16) / 7.5);
      if (cd < 0.9) {
        const boost = Math.round((1 - cd / 0.9) * 185 * (0.75 + n * 0.25));
        const idx = (y * 32 + x) * 4;
        if (p.data[idx + 3]! < boost) p.data[idx + 3] = Math.min(248, boost);
      }
    }
  }

  // Sculpted upper curled slate highlights & subtle warm ember-lit underbelly!
  const highlights: Array<[number, number, number, number, string, number]> = [
    [10, 9, 15, 7, '#898e9c', 170],
    [15, 11, 21, 10, '#787e8c', 155],
    [7, 15, 11, 13, '#6e7382', 145],
    [14, 15, 19, 14, '#7d8291', 150],
    // Subtle siege firelight reflected underneath smoke billow
    [13, 22, 19, 23, '#69443e', 110],
    [10, 21, 13, 22, '#573634', 95],
  ];
  for (const [x0, y0, x1, y1, hex, a] of highlights) {
    linePx(p, x0, y0, x1, y1, hex, 1, a);
  }
  // Drifting soot edge specks
  for (const [mx, my, a] of [[5, 8, 130], [26, 7, 125], [27, 21, 135], [4, 22, 120], [16, 4, 140]] as const) {
    setPx(p, mx, my, '#6b707d', a);
  }

  saveTile(p, 'smoke_cloud');
}

// ---------------------------------------------------------------------------
// 16. Tile: plague_pool.png (32x32)
// Glistening dark-crimson-and-olive toxic blood-plague puddle with subtle
// bubbles (semi-transparent edges to blend onto floor tiles).
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Irregular multi-lobed puddle field
  const lobes: Array<[number, number, number, number]> = [
    [16, 17, 10.5, 8.2],
    [9, 14, 6.2, 5.0],
    [22, 15, 6.4, 5.2],
    [13, 22, 6.8, 4.8],
    [21, 21, 5.2, 4.2],
    [16, 11, 5.4, 4.0],
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      let field = -1;
      for (const [cx, cy, rx, ry] of lobes) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
        field = Math.max(field, 1 - d);
      }
      if (field < -0.04) continue;
      const warp = (fbm(x, y, 4.0, 211) - 0.5) * 0.24 * Math.max(0, Math.min(1, (field + 0.04) * 3.5));
      const val = field + warp;
      if (val <= 0.01) continue;

      // Soft feathered semi-transparent rim edge blending nicely onto floor
      const alpha = val < 0.22 ? Math.round(((val - 0.01) / 0.21) * 218) : Math.min(242, Math.round(218 + val * 28));
      const swirl = fbm(x + 9, y - 4, 3.2, 313);

      let hex: string;
      if (val < 0.14) hex = PAL.plagueDeep;
      else if (swirl > 0.62) hex = val > 0.42 ? PAL.plagueLight : PAL.plagueMid;
      else if (swirl > 0.46) hex = PAL.crimDark;
      else hex = val > 0.45 ? PAL.crimMid : '#4a141c';

      setPx(p, x, y, hex, alpha);
    }
  }

  // Deep glistening crimson-blood center pool & toxic olive tendrils
  linePx(p, 11, 15, 17, 17, PAL.crimBright, 1, 190);
  linePx(p, 15, 18, 22, 16, PAL.plagueLight, 1, 200);
  linePx(p, 12, 21, 18, 22, PAL.plagueLight, 1, 185);
  linePx(p, 14, 12, 19, 13, PAL.crimBright, 1, 175);

  // Subtle wet specular highlights across dark surface
  linePx(p, 9, 13, 12, 12, PAL.plagueHi, 1, 205);
  linePx(p, 20, 14, 23, 14, '#e68c96', 1, 165);
  setPx(p, 15, 20, PAL.plagueHi, 195);

  // Toxic bubbles (dark rim + highlight dot!)
  const bubbles: Array<[number, number, number]> = [
    [13, 16, 2.0],
    [20, 18, 1.8],
    [16, 13, 1.5],
    [11, 21, 1.3],
    [22, 13, 1.2],
  ];
  for (const [bx, by, r] of bubbles) {
    disc(p, bx, by, r, r, '#1a2112', 230);
    disc(p, bx, by, Math.max(0.7, r - 0.5), Math.max(0.7, r - 0.5), PAL.plagueLight, 235);
    setPx(p, bx - (r > 1.6 ? 1 : 0), by - (r > 1.6 ? 1 : 0), PAL.plagueHi, 250);
    if (r >= 1.8) setPx(p, bx - 1, by, '#e8f5b8', 255);
  }

  // Scattered tiny splatter droplets around perimeter
  for (const [dx, dy, col] of [[4, 16, PAL.crimDark], [27, 17, PAL.plagueMid], [16, 28, PAL.crimDark], [8, 9, PAL.plagueMid]] as const) {
    setPx(p, dx, dy, col, 170);
  }

  saveTile(p, 'plague_pool');
}

// ---------------------------------------------------------------------------
// 17. Portrait: portrait_balthazar_herald.png (128x128)
// Preserves the curated high-detail 128x128 portrait if already present so
// re-running this script never overwrites it; pass --force-portrait to
// regenerate the self-contained procedural fallback.
// ---------------------------------------------------------------------------
if (!fs.existsSync(path.join(OUT_PORTRAITS, 'portrait_balthazar_herald.png')) || process.argv.includes('--force-portrait')) {
  const W = 128;
  const H = 128;
  const p = createPng(W, H);

  // Palette ramps carefully matched to portrait_ainshar.png
  const R_BG: RGB = hexToRgb('#0f0d16');
  const R_BG_MID: RGB = hexToRgb('#15131d');
  const R_TORCH_WARM: RGB = hexToRgb('#38231c');
  const R_STONE = ['#201b22', '#3a3234', '#5c524c', '#84786c', '#b0a390', '#d8cbb4'];
  const R_BRONZE = ['#211510', '#4a2b14', '#7a4a1e', '#a8702b', '#d49d40', '#f5cb69', '#fff0b3'];
  const R_IRON = ['#121118', '#22212b', '#363744', '#505363', '#717687', '#9ca3b5', '#ced5e3'];
  const R_MANTLE = ['#1d1112', '#3b1d15', '#693418', '#99551e', '#c47c2b', '#e6a847', '#f7cf79'];
  const R_CRIMSON = ['#1f0b10', '#42121a', '#701b26', '#9e2832'];

  const ditherAt = (x: number, y: number, strength = 0.055) =>
    ((BAYER_4X4[y & 3]![x & 3]! / 16) - 0.5) * strength;

  const shadeNormal = (
    nx: number,
    ny: number,
    nz: number,
    specPow = 14,
    specAmt = 0.25
  ) => {
    const len = Math.hypot(nx, ny, nz) || 1;
    const x = nx / len;
    const y = ny / len;
    const z = nz / len;
    // Key warm torch light from front-left-above (matches portrait_ainshar.png!)
    const lx = -0.64;
    const ly = -0.44;
    const lz = 0.63;
    const ndl = Math.max(0, x * lx + y * ly + z * lz);
    // Warm bounce from lower-left torch
    const bx = -0.78;
    const by = 0.48;
    const bz = 0.39;
    const bounce = Math.max(0, x * bx + y * by + z * bz) * 0.28;
    // Subtle cool plum rim from right
    const rim = Math.max(0, x * 0.85 + y * -0.15 + z * -0.5) * 0.14;
    // Half-vector specular
    const hx = lx;
    const hy = ly;
    const hz = lz + 1;
    const hlen = Math.hypot(hx, hy, hz) || 1;
    const spec = Math.pow(Math.max(0, (x * hx + y * hy + z * hz) / hlen), specPow) * specAmt;
    return { lum: Math.min(1, 0.11 + ndl * 0.74 + bounce + spec), rim };
  };

  // Pass 1: Atmospheric dark charcoal-plum vignette backdrop with faint lower-left torch glow
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - 62) / 64;
      const dy = (y - 54) / 64;
      const dist = Math.hypot(dx, dy);
      const tBg = Math.max(0, Math.min(1, 1 - dist * 0.92));
      let col = lerpRgb(R_BG, R_BG_MID, tBg);
      // Warm faint torchlight washing lower-left corner / edge behind mantle
      const torchD = Math.hypot((x - 14) / 70, (y - 102) / 68);
      if (torchD < 1) {
        col = lerpRgb(col, R_TORCH_WARM, Math.pow(1 - torchD, 2.0) * 0.52);
      }
      // Faint cool-slate rim corner glow at bottom-right matching ainshar
      const brD = Math.hypot((x - 122) / 48, (y - 124) / 42);
      if (brD < 1) {
        col = lerpRgb(col, [42, 42, 50], Math.pow(1 - brD, 1.8) * 0.45);
      }
      const dth = ditherAt(x, y, 2.2);
      setPxRgb(p, x, y, [col[0] + dth, col[1] + dth, col[2] + dth]);
    }
  }

  // Pass 2: Layered Gilded Winged-Crest arching behind helm temples! (3/4 LEFT perspective)
  const drawWing = (side: 'left' | 'right') => {
    const numFeathers = 7;
    for (let f = 0; f < numFeathers; f++) {
      const t = f / (numFeathers - 1);
      // Left (far) wing slightly narrower & angled steeper; Right (near) wing grand & sweeping
      const baseX = side === 'left' ? 44 - f * 1.4 : 78 + f * 1.2;
      const baseY = 39 + f * 4.2;
      const tipX = side === 'left' ? 21 + f * 2.2 : 112 - f * 2.2;
      const tipY = side === 'left' ? 12 + f * 6.4 : 11 + f * 6.8;
      const steps = 42;
      const width = (1 - t * 0.45) * 4.6;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const cx = baseX + (tipX - baseX) * u;
        const cy = baseY + (tipY - baseY) * u - Math.sin(u * Math.PI) * (side === 'left' ? 4.5 : 5.5);
        const taper = Math.sin(u * Math.PI * 0.85 + 0.15) * width;
        for (let w = -Math.ceil(taper); w <= Math.ceil(taper); w++) {
          const px = Math.round(cx);
          const py = Math.round(cy + w);
          if (px < 2 || px >= W - 2 || py < 2 || py >= H - 2) continue;
          const wn = w / Math.max(0.5, taper);
          const isOutline = Math.abs(w) >= taper - 0.85;
          if (isOutline) {
            setPx(p, px, py, '#171217');
            continue;
          }
          const ny = wn * 0.72 - 0.35;
          const nx = side === 'left' ? -0.45 + u * -0.25 : 0.2 + u * 0.3;
          const { lum } = shadeNormal(nx, ny, 0.7, 16, 0.35);
          // Near wing slightly dimmer further back on right; far wing rim-lit on upper edge!
          const sideTone = side === 'left' ? 0.96 : 0.82;
          const featherRib = Math.abs(wn) < 0.2 ? 0.14 : 0;
          const nNoise = (fbm(px, py, 3.0, 71 + f) - 0.5) * 0.12;
          const tone = Math.max(0, Math.min(1, lum * sideTone + featherRib + u * 0.12 - t * 0.16 + nNoise + ditherAt(px, py)));
          setPxRgb(p, px, py, sampleRamp(R_BRONZE, tone));
        }
      }
    }
  };
  drawWing('left');
  drawWing('right');

  // Pass 3: Wide armored shoulders, draped warm golden-ochre mantle & crimson trim
  for (let y = 78; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Broad heroic knight silhouette curving smoothly down off bottom corners
      const shNorm = (x - 65) / 68;
      const shoulderY = 82 + Math.abs(shNorm) * Math.abs(shNorm) * 44;
      if (y < shoulderY) continue;

      const dX = x - 64;
      const dY = y - 108;

      // Determine armor zones vs draped golden mantle!
      const isLeftPauldron = x < 48 && y > 86 + (x - 20) * 0.24 && x < 45 + (y - 90) * 0.12;
      const isRightPauldron = x > 80 && y > 84 + (110 - x) * 0.28 && x > 86 - (y - 90) * 0.14;
      const isGorget = y < 107 + Math.max(0, 12 - Math.abs(x - 58) * 0.5) && Math.abs(x - 59) < 28 && y >= 87;
      const isMantleFoldLeft = x >= 22 && x < 54 && y >= 80 + (x - 32) * 0.26 && !isLeftPauldron;
      const isMantleFoldRight = x > 70 && x <= 106 && y >= 81 + (94 - x) * 0.22 && !isRightPauldron;

      // Deep collar / hood shadow under chin
      if (y >= 82 && y < 96 && Math.abs(x - 58) < 20) {
        const fold = Math.sin((x - 58) * 0.25) * 0.15;
        setPxRgb(p, x, y, sampleRamp(R_CRIMSON, Math.max(0, 0.25 + fold + (y - 82) * 0.015 + ditherAt(x, y))));
        continue;
      }

      if (isGorget) {
        const gDist = Math.abs(x - 58) / 28;
        const seam = Math.abs(y - (102 + Math.max(0, 10 - Math.abs(x - 58) * 0.45))) < 2.1;
        const innerTrim = Math.abs(y - (94 + Math.max(0, 8 - Math.abs(x - 58) * 0.35))) < 1.3;
        const { lum } = shadeNormal(dX / 36 - 0.18, (y - 96) / 24, 0.72, 18, 0.36);
        const chisel = (fbm(x, y, 2.2, 41) - 0.5) * 0.14;
        if (seam || innerTrim) {
          // Engraved tarnished-gold gorget trim!
          const ornate = ((x + y) & 3) === 0 ? 0.12 : 0;
          setPxRgb(p, x, y, sampleRamp(R_BRONZE, Math.min(1, lum * 0.95 + 0.12 + ornate + ditherAt(x, y))));
        } else {
          // Gunmetal plate gorget with carved subtle scroll highlights
          const scroll = Math.sin(x * 0.38) * Math.sin(y * 0.42) > 0.65 && gDist < 0.78 ? 0.09 : 0;
          setPxRgb(p, x, y, sampleRamp(R_IRON, Math.max(0, lum * 0.88 + chisel + scroll + ditherAt(x, y))));
        }
        // Gorget rivets
        for (const [rx, ry] of [[42, 99], [74, 99], [48, 104], [68, 104]] as const) {
          if (Math.hypot(x - rx, y - ry) < 1.6) setPx(p, x, y, Math.hypot(x - rx + 0.5, y - ry + 0.5) < 0.8 ? '#f5cb69' : '#4a2b14');
        }
        continue;
      }

      if (isLeftPauldron || isRightPauldron) {
        const px0 = isLeftPauldron ? 24 : 102;
        const nx = (x - px0) / 30 - (isLeftPauldron ? 0.18 : -0.15);
        const ny = (y - 102) / 34;
        const { lum } = shadeNormal(nx, ny, 0.68, 20, 0.42);
        const rimBorder = isLeftPauldron
          ? Math.abs(x - (44 + (y - 90) * 0.12)) < 3.6 || Math.abs(y - (87 + (x - 20) * 0.24)) < 3.2
          : Math.abs(x - (86 - (y - 90) * 0.14)) < 3.6 || Math.abs(y - (85 + (110 - x) * 0.28)) < 3.2;
        const wear = (fbm(x, y, 2.4, 99) - 0.5) * 0.18;
        // Raised gold chevron/cross filigree echoing portrait_ainshar.png!
        const localX = isLeftPauldron ? x - 20 : x - 108;
        const localY = y - 110;
        const crossArm = Math.abs(localX + (isLeftPauldron ? 4 : -4)) < 2.1 && Math.abs(localY) < 9 ||
          Math.abs(localY + 2) < 2.0 && Math.abs(localX + (isLeftPauldron ? 4 : -4)) < 7;
        if (rimBorder || crossArm) {
          setPxRgb(p, x, y, sampleRamp(R_BRONZE, Math.min(1, lum * 0.96 + 0.12 + wear * 0.5 + ditherAt(x, y))));
        } else {
          // Battle scratches on gunmetal pauldron
          const scratch = Math.abs((x * 0.7 - y * 0.9) % 14) < 0.4 && wear > 0.04 ? -0.18 : 0;
          setPxRgb(p, x, y, sampleRamp(R_IRON, Math.max(0, Math.min(1, lum * 0.85 + wear + scratch + ditherAt(x, y)))));
        }
        // Rivet bolts
        if (Math.hypot(x - (isLeftPauldron ? 30 : 98), y - 118) < 1.9) {
          setPx(p, x, y, '#ced5e3');
        }
        continue;
      }

      if (isMantleFoldLeft || isMantleFoldRight) {
        // Warm golden-ochre draped ceremonial mantle with crisp folded pleats!
        const wave = Math.sin((x - 60) * 0.29 + (y - 84) * 0.14) * 0.22;
        const { lum } = shadeNormal((x - 62) / 56, (y - 98) / 36, 0.65, 8, 0.12);
        const weave = ((x + y * 2) & 3) === 0 ? -0.04 : 0.02;
        const isCrimsonEdge = isMantleFoldLeft ? x > 50 : x < 74;
        const tone = Math.max(0, Math.min(1, lum * 0.92 + wave + weave + ditherAt(x, y)));
        setPxRgb(p, x, y, sampleRamp(isCrimsonEdge ? R_CRIMSON : R_MANTLE, tone));
        continue;
      }

      // Lower chest center plate with golden vertical Victory sun-crest!
      const centerDist = Math.abs(x - 61);
      const { lum } = shadeNormal((x - 62) / 48, (y - 112) / 30, 0.72, 18, 0.35);
      const isSwordBand = centerDist < 2.5 && y > 106;
      const isWingEmblem = Math.abs(y - (116 - centerDist * 0.38)) < 1.8 && centerDist > 2 && centerDist < 17;
      if (isSwordBand || isWingEmblem) {
        setPxRgb(p, x, y, sampleRamp(R_BRONZE, Math.min(1, lum + 0.18 + ditherAt(x, y))));
      } else {
        const chisel = (fbm(x, y, 2.5, 131) - 0.5) * 0.15;
        setPxRgb(p, x, y, sampleRamp(R_IRON, Math.max(0, Math.min(1, lum * 0.8 + chisel + ditherAt(x, y)))));
      }

      // Clean shadow along neckline where mantle meets pauldrons
      if (Math.abs(dX) < 1 && Math.abs(dY) < 1) { /* noop */ }
    }
  }

  // Pass 4: Crisp Sculpted Stone-and-Bronze Neck & Collar Guard
  for (let y = 74; y < 94; y++) {
    for (let x = 44; x < 78; x++) {
      const rx = (x - 61) / 14.5;
      if (Math.abs(rx) > 1) continue;
      const nx = rx * 0.85;
      const { lum } = shadeNormal(nx, -0.1, Math.sqrt(Math.max(0, 1 - rx * rx)), 10, 0.12);
      // Dark stone-wrapped gorget neck rings
      const ringShadow = (y % 5 === 0) ? -0.15 : 0;
      const col = sampleRamp(R_STONE, Math.max(0, Math.min(1, lum * 0.62 + ringShadow + ditherAt(x, y))));
      setPxRgb(p, x, y, col);
    }
  }

  // Pass 5: Solemn Sculpted Golden-Bronze & Stone-Masked Head facing 3/4 LEFT!
  const headCx = 59.5;
  const headCy = 52.5;
  for (let y = 21; y < 86; y++) {
    for (let x = 33; x < 87; x++) {
      // Slightly asymmetrical 3/4 LEFT silhouette: narrower left cheek, broader right temple/ear side
      const dy = (y - headCy) / 31.0;
      // Jaw tapers gracefully from brow down to solemn squared chin
      const widthScale = dy > 0.1 ? 1.0 - Math.pow((dy - 0.1) / 0.92, 1.35) * 0.34 : 1.0 - Math.pow(Math.max(0, -dy - 0.25) / 0.78, 1.7) * 0.22;
      const dxL = (x - headCx) / (21.5 * widthScale);
      const dxR = (x - headCx) / (24.5 * widthScale);
      const dx = x < headCx ? dxL : dxR;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1.0) continue;

      // Crisp dark #14121a contour around head silhouette
      if (r2 > 0.90) {
        setPx(p, x, y, '#14121a');
        continue;
      }

      const nz = Math.sqrt(Math.max(0.02, 1 - r2));
      // 3/4 LEFT facial midline shifts left to x ≈ 54!
      const midX = 53.5 + (y - 50) * 0.03;
      const fx = x - midX;
      const fy = y - 51;

      // Helm crown dome vs golden-bronze ceremonial visage mask!
      const isCrownRim = Math.abs(y - (35 + Math.abs(fx) * 0.14)) < 2.2 && y > 31;
      const isHelmCap = y < 35 + Math.abs(fx) * 0.14;
      const isCentralCrest = Math.abs(fx) < 2.8 && y < 39 && y > 22;

      // Sculpted normal perturbations for face planes (brow, nose bridge, cheekbones, chin!)
      let nx = dx * 0.85;
      let ny = dy * 0.65;

      // Carved stone/bronze brow ridge
      if (fy > -13 && fy < -6 && Math.abs(fx) < 17) {
        ny -= (1 - Math.abs(fy + 9.5) / 3.5) * 0.42;
      }
      // Prominent stately nose bridge angled 3/4 LEFT
      if (fy > -8 && fy < 11 && fx > -5.5 && fx < 4.5) {
        const noseT = 1 - Math.abs(fx + 0.5) / 4.5;
        if (noseT > 0) {
          nx += (fx < -0.5 ? -0.45 : 0.45) * noseT;
          ny += (fy > 7 ? 0.42 : -0.08);
        }
      }
      // Deep solemn eye sockets (left eye narrower/foreshortened, right eye clearer!)
      const leftEyeDist = Math.hypot((fx + 8.5) / 4.8, (fy + 4.5) / 3.0);
      const rightEyeDist = Math.hypot((fx - 7.5) / 5.5, (fy + 4.5) / 3.1);
      const inEyeSocket = leftEyeDist < 1 || rightEyeDist < 1;

      // Cheekbones & hollowed solemn stone cheeks
      if (fy > 0 && fy < 13 && Math.abs(fx) > 5 && Math.abs(fx) < 19) {
        ny -= Math.exp(-Math.pow((fy - 2.5) / 3.5, 2)) * 0.25;
      }
      // Carved serene solemn mouth seam
      const mouthDist = Math.abs(fy - 16.5);
      const inMouthLine = mouthDist < 1.3 && fx > -6.5 && fx < 7.5;

      // Aged stone chisel pitting & subtle sacred hairline crack across right cheek
      const stoneNoise = (fbm(x, y, 2.3, 157) - 0.5) * 0.14;
      const crackLine = Math.abs((fx - 9) - (fy + 2) * 0.35) < 0.65 && fy > -2 && fy < 19;

      // Right bronze ear-guard / temple scroll
      if (x > 74 && y > 43 && y < 65) {
        const { lum } = shadeNormal(0.65, ny, 0.5, 16, 0.35);
        setPxRgb(p, x, y, sampleRamp(R_BRONZE, Math.min(1, lum * 0.8 + stoneNoise + ditherAt(x, y))));
        continue;
      }

      if (inEyeSocket) {
        const eDist = Math.min(leftEyeDist, rightEyeDist);
        // Recessed shadowed socket with calm warm golden herald ember glow!
        const slitY = Math.abs(fy + 4.3);
        if (slitY < 1.05 && eDist < 0.58) {
          const glow = 1 - slitY / 1.05;
          setPxRgb(p, x, y, lerpRgb(hexToRgb('#d49d40'), hexToRgb('#fff4c4'), glow));
        } else {
          setPxRgb(p, x, y, lerpRgb(hexToRgb('#100c12'), hexToRgb('#3d2515'), Math.max(0, 1 - eDist) * 0.6));
        }
        continue;
      }

      const { lum, rim } = shadeNormal(nx, ny, nz, 18, 0.32);

      if (isCentralCrest || isCrownRim) {
        // Ornate gilded Victory helm crest & brow circlet
        const gem = Math.hypot(fx, y - 34) < 2.2;
        if (gem) {
          setPxRgb(p, x, y, lerpRgb(hexToRgb('#9e2832'), hexToRgb('#ffd4da'), 0.4 + lum * 0.6));
        } else {
          const relief = ((x & 2) === 0 && isCrownRim) ? 0.08 : 0;
          setPxRgb(p, x, y, sampleRamp(R_BRONZE, Math.max(0, Math.min(1, lum * 0.98 + 0.14 + relief + stoneNoise * 0.4 + ditherAt(x, y)))));
        }
        continue;
      }

      if (isHelmCap) {
        // Dark carved stone-and-bronze war-helm dome
        const fluting = Math.sin(fx * 0.48) * 0.08;
        setPxRgb(p, x, y, sampleRamp(R_STONE, Math.max(0, Math.min(1, lum * 0.85 + fluting + stoneNoise + rim * 0.3 + ditherAt(x, y)))));
        continue;
      }

      // Golden-bronze ceremonial visage mask blended with pale weathered stone planes!
      const bronzeMaskWeight = Math.max(0, Math.min(1, 0.72 - Math.abs(fx) / 28 + (fy > 12 ? 0.18 : 0)));
      const maskBase = lerpRgb(
        sampleRamp(R_STONE, Math.max(0, Math.min(1, lum * 0.9 + stoneNoise + ditherAt(x, y)))),
        sampleRamp(R_BRONZE, Math.max(0, Math.min(1, lum * 0.94 + 0.06 + stoneNoise * 0.7 + ditherAt(x, y)))),
        bronzeMaskWeight
      );

      let out = maskBase;
      if (inMouthLine) {
        out = lerpRgb(out, hexToRgb('#1a1213'), 0.72);
      } else if (crackLine) {
        out = lerpRgb(out, hexToRgb('#241a18'), 0.65);
      } else if (Math.abs(fy + 1) < 0.7 && Math.abs(fx) < 18) {
        // Subtle sculpted seam across cheekbones
        out = lerpRgb(out, hexToRgb('#3d2514'), 0.25);
      }
      // Subtle cool rim sheen on far right edge of mask
      if (rim > 0.04) out = lerpRgb(out, [130, 120, 145], rim * 0.45);
      setPxRgb(p, x, y, out);
    }
  }

  // Pass 6: Crisp sunlit golden catchlights on nose bridge, brow ridge, and crown tip
  for (const [cx, cy, hex] of [
    [52, 43, '#fff0b3'], [53, 44, '#f5cb69'], [53, 46, '#f5cb69'], [53, 52, '#fff0b3'],
    [53, 33, '#fff0b3'], [54, 34, '#f5cb69'], [45, 42, '#f5cb69'], [47, 42, '#d49d40'],
    [49, 49, '#fff4c4'], [66, 49, '#f5cb69'], // faint calm glow catchlights inside eyes
    [53, 27, '#fff0b3'], [53, 28, '#f5cb69'],
  ] as const) {
    setPx(p, cx, cy, hex);
  }

  savePortrait(p, 'portrait_balthazar_herald');
}

console.log('Floor 5 sprites, tiles & portrait generated successfully.');
