import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const OUT_SPRITES = path.resolve('public/assets/sprites');
const OUT_TILES = path.resolve('public/assets/tiles');
fs.mkdirSync(OUT_SPRITES, { recursive: true });
fs.mkdirSync(OUT_TILES, { recursive: true });

type RGB = [number, number, number];
type Pt = [number, number];

function hexToRgb(hex: string): RGB {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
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

function hash2d(x: number, y: number, seed = 41): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

// Hue-shifted Floor 4 dark-medieval palette tokens
const PAL = {
  outline: '#14121a',
  // Olive-ochre / burnt-sage orc skin
  skinDeep: '#2e331f',
  skinDark: '#424a2b',
  skinMid: '#5c6638',
  skinLight: '#7c8549',
  skinHi: '#9ea35e',
  scar: '#a86b5e',
  // Wrought iron, ash-steel, blackened plate
  plateVoid: '#1c1a24',
  plateDark: '#292833',
  plateMid: '#3d3e4d',
  plateLight: '#5c6070',
  steelMid: '#747885',
  steelLight: '#a8b0bd',
  steelHi: '#dce2ea',
  // Ash cloth & bone
  ashDark: '#3d393f',
  ashMid: '#5e5960',
  ashLight: '#8a8387',
  ashHi: '#bdb6b5',
  boneDark: '#7d6e58',
  boneMid: '#b5a282',
  boneLight: '#dcc8a2',
  boneHi: '#f5ebd0',
  // Leather, wood, bronze
  woodDark: '#291c15',
  woodMid: '#4a3222',
  woodLight: '#734f36',
  leatherDark: '#3d1e19',
  leatherMid: '#632d21',
  leatherLight: '#8a4430',
  bronzeDark: '#593214',
  bronzeMid: '#94561e',
  bronzeLight: '#cc8933',
  goldBright: '#f5cc53',
  goldWhite: '#fff2b2',
  // Crimson, rust, ember
  crimDark: '#380b14',
  crimMid: '#6e1624',
  crimBright: '#b81d31',
  crimHi: '#e63e4a',
  rustDark: '#3d1816',
  rustMid: '#73291b',
  emberDark: '#6e1911',
  emberMid: '#b83214',
  emberBright: '#eb641e',
  emberGold: '#ffaa2e',
  emberCore: '#fff0a6',
} as const;

// ---------------------------------------------------------------------------
// 1. Orc Swordsman (32x32)
// Muscular olive-ochre/burnt-sage orc warrior, iron shoulder plate, heavy
// curved iron falchion/cleaver, notched round iron shield, red-brown
// loincloth/warbelt, prominent lower tusks.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Heavy boots & thick bent legs
  rect(p, 10, 23, 5, 7, PAL.skinDark);
  rect(p, 11, 23, 2, 4, PAL.skinMid);
  rect(p, 17, 23, 5, 7, PAL.skinDark);
  rect(p, 18, 23, 2, 4, PAL.skinMid);
  // Leather/iron greave wraps & boots
  rect(p, 10, 26, 5, 4, PAL.leatherDark);
  rect(p, 11, 26, 3, 2, PAL.leatherMid);
  rect(p, 10, 29, 5, 1, PAL.plateDark);
  rect(p, 17, 26, 5, 4, PAL.leatherDark);
  rect(p, 18, 26, 3, 2, PAL.leatherMid);
  rect(p, 17, 29, 5, 1, PAL.plateDark);

  // Red-brown warbelt & hanging loincloth
  rect(p, 9, 20, 14, 3, PAL.leatherDark);
  rect(p, 10, 20, 12, 2, PAL.leatherMid);
  rect(p, 13, 22, 6, 6, PAL.crimDark);
  rect(p, 14, 22, 4, 5, PAL.leatherMid);
  rect(p, 14, 22, 2, 4, PAL.leatherLight);
  rect(p, 14, 20, 4, 2, PAL.bronzeMid);
  setPx(p, 15, 20, PAL.bronzeLight);

  // Broad muscular olive-ochre torso
  poly(p, [[9, 11], [23, 11], [21, 20], [11, 20]], PAL.skinDark);
  poly(p, [[10, 12], [21, 12], [19, 19], [11, 19]], PAL.skinMid);
  // Chest muscle shading (top-left lit)
  rect(p, 11, 12, 4, 4, PAL.skinLight);
  rect(p, 12, 12, 2, 2, PAL.skinHi);
  rect(p, 16, 13, 4, 3, PAL.skinLight);
  // Abdominal split & rib shadow
  rect(p, 15, 13, 1, 6, PAL.skinDeep);
  rect(p, 12, 16, 8, 1, PAL.skinDeep);
  rect(p, 12, 17, 3, 2, PAL.skinMid);
  rect(p, 17, 17, 3, 2, PAL.skinMid);
  // Diagonal leather baldric strap
  linePx(p, 11, 11, 20, 20, PAL.leatherDark, 2);
  linePx(p, 11, 11, 19, 19, PAL.leatherLight, 1);
  setPx(p, 15, 15, PAL.bronzeLight);

  // Right arm holding heavy curved falchion/cleaver
  disc(p, 23, 14, 3.2, 3.2, PAL.skinMid);
  rect(p, 21, 13, 3, 3, PAL.skinLight);
  rect(p, 23, 16, 4, 4, PAL.skinDark);
  rect(p, 24, 16, 2, 2, PAL.skinMid);
  // Iron bracer
  rect(p, 24, 18, 3, 2, PAL.plateLight);
  setPx(p, 24, 18, PAL.steelLight);

  // Heavy iron shoulder plate (left shoulder + riveted rim)
  disc(p, 9.5, 12, 4.2, 3.2, PAL.plateDark);
  disc(p, 9, 11.2, 3.4, 2.4, PAL.plateMid);
  linePx(p, 6, 11, 11, 10, PAL.steelLight, 1);
  setPx(p, 8, 12, PAL.bronzeLight);
  setPx(p, 11, 12, PAL.bronzeMid);

  // Head: strong jaw, brow ridge, short dark war-braid/hair
  disc(p, 16, 8.2, 5.2, 4.5, PAL.skinDark);
  disc(p, 15.5, 7.6, 4.5, 3.8, PAL.skinMid);
  rect(p, 12, 5, 6, 3, PAL.skinLight);
  // Dark shaved iron-cap strip / top hair
  poly(p, [[11, 6], [13, 4], [19, 4], [21, 6], [19, 6], [13, 6]], PAL.plateDark);
  linePx(p, 13, 4, 18, 4, PAL.plateLight);
  // Heavy furrowed brow & fierce amber eyes
  rect(p, 12, 7, 8, 1, PAL.skinDeep);
  rect(p, 13, 8, 2, 1, PAL.emberGold);
  rect(p, 17, 8, 2, 1, PAL.emberGold);
  setPx(p, 13, 8, PAL.goldWhite);
  setPx(p, 17, 8, PAL.goldWhite);
  // Broad orc snout/jaw & prominent lower tusks
  rect(p, 14, 9, 4, 2, PAL.skinDeep);
  rect(p, 13, 10, 6, 2, PAL.skinDark);
  rect(p, 13, 11, 6, 1, PAL.outline);
  // Upward-jutting lower tusks
  rect(p, 12, 9, 2, 3, PAL.boneLight);
  setPx(p, 12, 9, PAL.boneHi);
  rect(p, 18, 9, 2, 3, PAL.boneLight);
  setPx(p, 19, 9, PAL.boneHi);
  // Pointed orc ears
  rect(p, 9, 7, 2, 2, PAL.skinMid);
  rect(p, 21, 7, 2, 2, PAL.skinMid);

  // Heavy curved iron falchion/cleaver raised on right side
  rect(p, 25, 19, 2, 4, PAL.woodMid);
  setPx(p, 25, 22, PAL.bronzeMid);
  rect(p, 24, 18, 4, 1, PAL.plateLight);
  // Curved heavy blade with notch
  poly(p, [[25, 18], [28, 18], [30, 12], [29, 4], [26, 2], [25, 8], [24, 14]], PAL.plateMid);
  poly(p, [[27, 17], [29, 12], [28, 5], [26, 3], [26, 10]], PAL.steelMid);
  // Bright gleaming curved edge (notched at y=9)
  linePx(p, 29, 15, 30, 11, PAL.steelHi);
  linePx(p, 29, 8, 28, 4, PAL.steelHi);
  setPx(p, 29, 9, PAL.outline); // notch cut
  setPx(p, 28, 9, PAL.plateDark);
  setPx(p, 27, 14, PAL.rustMid); // dried blood stain

  // Notched round iron shield on left/off-arm
  disc(p, 6.8, 18.8, 5.2, 5.4, PAL.plateDark);
  disc(p, 6.5, 18.5, 4.3, 4.5, PAL.plateMid);
  disc(p, 6.2, 18.2, 3.3, 3.4, PAL.woodMid);
  // Iron rim highlight & vertical plank bands
  linePx(p, 4, 15, 8, 14, PAL.steelLight);
  linePx(p, 2, 18, 3, 21, PAL.plateLight);
  linePx(p, 6, 15, 6, 22, PAL.woodDark);
  // Brass/iron shield boss
  disc(p, 6.6, 18.5, 1.5, 1.5, PAL.bronzeMid);
  setPx(p, 6, 18, PAL.goldBright);
  // Battle notch carved into shield rim
  setPx(p, 2, 16, PAL.outline);
  setPx(p, 3, 16, PAL.plateVoid);

  applyOutline(p);
  saveSprite(p, 'orc_swordsman');
}

// ---------------------------------------------------------------------------
// 2. Orc Spearman (32x32)
// Lean-broad orc lancer, spiked ash-iron pauldrons, leather harness, tall
// dark-iron war spear with crimson tassel, fierce glowing amber eyes, tusks.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Lean-athletic stance legs & dark ash-iron shin guards
  rect(p, 11, 22, 4, 8, PAL.skinDark);
  rect(p, 11, 22, 2, 4, PAL.skinMid);
  rect(p, 16, 22, 4, 8, PAL.skinDark);
  rect(p, 17, 22, 2, 4, PAL.skinMid);
  // Shin guards & boots
  rect(p, 11, 25, 4, 4, PAL.plateDark);
  rect(p, 12, 25, 1, 3, PAL.ashLight);
  rect(p, 10, 29, 5, 1, PAL.leatherDark);
  rect(p, 16, 25, 4, 4, PAL.plateDark);
  rect(p, 17, 25, 1, 3, PAL.ashLight);
  rect(p, 16, 29, 5, 1, PAL.leatherDark);

  // Crimson sash & leather waist harness
  rect(p, 10, 19, 11, 3, PAL.leatherDark);
  rect(p, 11, 19, 9, 2, PAL.leatherMid);
  poly(p, [[13, 21], [18, 21], [17, 26], [14, 27]], PAL.crimDark);
  rect(p, 14, 21, 3, 4, PAL.crimBright);
  setPx(p, 15, 20, PAL.bronzeLight);

  // Lean-broad torso (V-taper, narrower waist than swordsman)
  poly(p, [[9, 11], [22, 11], [19, 19], [12, 19]], PAL.skinDark);
  poly(p, [[10, 11], [21, 11], [18, 18], [13, 18]], PAL.skinMid);
  rect(p, 11, 12, 4, 3, PAL.skinLight);
  rect(p, 16, 12, 4, 3, PAL.skinLight);
  rect(p, 15, 13, 1, 5, PAL.skinDeep);
  // Criss-cross leather harness with iron ring center
  linePx(p, 10, 11, 19, 19, PAL.leatherDark, 2);
  linePx(p, 21, 11, 12, 19, PAL.leatherDark, 2);
  linePx(p, 10, 11, 19, 19, PAL.leatherLight, 1);
  linePx(p, 21, 11, 12, 19, PAL.leatherLight, 1);
  disc(p, 15.5, 14.5, 1.5, 1.5, PAL.steelMid);
  setPx(p, 15, 14, PAL.steelHi);

  // Left arm bracing along hip / forward
  poly(p, [[6, 13], [10, 13], [10, 20], [7, 20]], PAL.skinMid);
  rect(p, 7, 17, 3, 2, PAL.leatherDark);
  rect(p, 7, 19, 3, 2, PAL.skinDark);
  // Small spiked iron buckler guard on forearm
  rect(p, 5, 17, 2, 4, PAL.plateLight);
  setPx(p, 5, 18, PAL.steelHi);

  // Right arm gripping spear shaft
  poly(p, [[21, 13], [25, 14], [26, 20], [22, 20]], PAL.skinMid);
  rect(p, 22, 17, 3, 2, PAL.ashMid);
  rect(p, 22, 19, 4, 2, PAL.skinLight);

  // Spiked ash-iron pauldrons
  disc(p, 8.5, 11.8, 3.8, 2.8, PAL.ashDark);
  disc(p, 8.2, 11.2, 2.8, 2.0, PAL.ashMid);
  linePx(p, 6, 10, 10, 9.5, PAL.ashHi);
  linePx(p, 6, 10, 4, 7, PAL.boneLight);
  linePx(p, 9, 9, 8, 6, PAL.steelLight);
  disc(p, 22.5, 11.8, 3.8, 2.8, PAL.ashDark);
  disc(p, 22.2, 11.2, 2.8, 2.0, PAL.ashMid);
  linePx(p, 21, 9.5, 25, 10, PAL.ashHi);
  linePx(p, 24, 10, 26, 7, PAL.boneLight);

  // Tall fierce orc head with iron headband & topknot plume (clean 1px top margin)
  disc(p, 15.5, 8.2, 4.5, 4.1, PAL.skinDark);
  disc(p, 15.2, 7.8, 3.8, 3.4, PAL.skinMid);
  rect(p, 12, 5, 5, 2, PAL.skinLight);
  // Swept-back dark warrior topknot
  poly(p, [[13, 4], [17, 3], [18, 6], [13, 6]], PAL.plateVoid);
  rect(p, 14, 2, 3, 2, PAL.crimMid);
  setPx(p, 15, 2, PAL.crimHi);
  // Iron brow-band
  rect(p, 11, 6, 9, 1, PAL.plateLight);
  setPx(p, 15, 6, PAL.steelHi);
  // Glowing amber eyes & snarling tusks
  rect(p, 12, 8, 2, 1, PAL.emberBright);
  setPx(p, 13, 8, PAL.goldWhite);
  rect(p, 17, 8, 2, 1, PAL.emberBright);
  setPx(p, 17, 8, PAL.goldWhite);
  rect(p, 13, 10, 5, 1, PAL.outline);
  rect(p, 12, 9, 1, 3, PAL.boneLight);
  setPx(p, 12, 9, PAL.boneHi);
  rect(p, 18, 9, 1, 3, PAL.boneLight);
  setPx(p, 18, 9, PAL.boneHi);
  // Ears
  rect(p, 9, 7, 2, 2, PAL.skinMid);
  rect(p, 20, 7, 2, 2, PAL.skinMid);

  // Tall dark-iron war spear held straight & crisp on right (no clipped bottom)
  rect(p, 25, 9, 2, 21, PAL.woodDark);
  rect(p, 25, 9, 1, 20, PAL.woodLight);
  setPx(p, 25, 29, PAL.plateLight); // iron butt ferrule
  setPx(p, 26, 29, PAL.plateMid);
  // Iron socket & cross-lugs
  rect(p, 24, 8, 4, 2, PAL.plateLight);
  setPx(p, 24, 9, PAL.steelHi);
  setPx(p, 28, 9, PAL.steelMid);
  // Crimson tassel / pennant fluttering from spear collar
  poly(p, [[24, 10], [26, 10], [24, 16], [21, 17], [22, 13]], PAL.crimDark);
  poly(p, [[25, 10], [26, 11], [24, 15], [22, 15]], PAL.crimBright);
  setPx(p, 25, 10, PAL.goldBright);
  setPx(p, 23, 13, PAL.crimHi);
  // Sharp dark-iron leaf/barbed spearhead
  poly(p, [[26, 2], [29, 6], [28, 8], [24, 8], [23, 6]], PAL.plateDark);
  poly(p, [[26, 3], [28, 6], [26, 8], [24, 6]], PAL.steelMid);
  linePx(p, 26, 3, 24, 6, PAL.steelHi);
  setPx(p, 26, 2, PAL.steelHi);

  applyOutline(p);
  saveSprite(p, 'orc_spearman');
}

// ---------------------------------------------------------------------------
// 3. Orc Brawler (32x32)
// Bare-chested hulking scarred orc pit-fighter, wrapped ash-cloth hand-wraps
// & brass knuckles, bone trophy belt, ash/crimson war-paint streaks, raised
// muscular fists.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Wide low fighter stance legs
  rect(p, 8, 22, 5, 8, PAL.skinDark);
  rect(p, 9, 22, 3, 5, PAL.skinMid);
  rect(p, 19, 22, 5, 8, PAL.skinDark);
  rect(p, 20, 22, 3, 5, PAL.skinMid);
  // Torn pit-fighter cloth ankle wraps & bare feet/boots
  rect(p, 8, 27, 5, 3, PAL.ashDark);
  rect(p, 9, 27, 3, 1, PAL.ashLight);
  rect(p, 19, 27, 5, 3, PAL.ashDark);
  rect(p, 20, 27, 3, 1, PAL.ashLight);

  // Torn crimson-brown loincloth
  poly(p, [[9, 21], [23, 21], [22, 26], [19, 25], [16, 27], [13, 25], [10, 26]], PAL.leatherDark);
  rect(p, 11, 21, 10, 3, PAL.crimDark);
  rect(p, 13, 22, 6, 3, PAL.leatherMid);

  // Bone trophy belt (skulls/fangs across leather band)
  rect(p, 8, 19, 16, 3, PAL.leatherDark);
  for (const bx of [10, 14, 18, 21]) {
    rect(p, bx, 19, 2, 3, PAL.boneMid);
    setPx(p, bx, 19, PAL.boneHi);
  }
  disc(p, 16, 20.5, 2.2, 2, PAL.boneLight);
  setPx(p, 15, 20, PAL.outline);
  setPx(p, 17, 20, PAL.outline);
  setPx(p, 16, 19, PAL.boneHi);

  // Hulking bare-chested torso & heavy hunched trapezius
  poly(p, [[6, 10], [11, 6], [21, 6], [26, 10], [23, 19], [9, 19]], PAL.skinDark);
  poly(p, [[8, 10], [12, 7], [20, 7], [24, 10], [21, 18], [11, 18]], PAL.skinMid);
  // Broad pectoral muscles
  disc(p, 12.5, 13, 3.6, 2.6, PAL.skinLight);
  disc(p, 19.5, 13, 3.6, 2.6, PAL.skinLight);
  rect(p, 11, 11, 3, 2, PAL.skinHi);
  rect(p, 18, 11, 2, 2, PAL.skinHi);
  rect(p, 15, 12, 2, 6, PAL.skinDeep);
  rect(p, 12, 16, 8, 1, PAL.skinDeep);
  rect(p, 12, 17, 3, 2, PAL.skinMid);
  rect(p, 17, 17, 3, 2, PAL.skinMid);

  // Battle scars across chest
  linePx(p, 11, 11, 16, 16, PAL.scar);
  linePx(p, 19, 11, 21, 14, PAL.scar);
  // Ash & crimson war-paint streaks on chest/shoulders
  linePx(p, 8, 10, 10, 14, PAL.crimBright);
  linePx(p, 9, 10, 11, 13, PAL.ashHi);
  linePx(p, 23, 10, 21, 14, PAL.crimBright);
  linePx(p, 22, 10, 20, 13, PAL.ashHi);

  // Hunched massive muscular head with sharp diagonal war-paint & snarling tusks
  disc(p, 16, 8.2, 5.2, 4.4, PAL.skinDark);
  disc(p, 15.8, 7.6, 4.4, 3.7, PAL.skinMid);
  rect(p, 13, 5, 6, 2, PAL.skinLight);
  // Diagonal ash & crimson war-paint streaks across brow and cheeks (keeps skin legible!)
  linePx(p, 11, 6, 13, 9, PAL.ashHi);
  setPx(p, 12, 8, PAL.crimBright);
  linePx(p, 20, 6, 18, 9, PAL.ashHi);
  setPx(p, 19, 8, PAL.crimBright);
  setPx(p, 15, 5, PAL.crimBright);
  setPx(p, 16, 5, PAL.crimBright);
  // Heavy dark brow ridge & glowing amber eyes
  rect(p, 12, 6, 8, 1, PAL.skinDeep);
  rect(p, 13, 7, 2, 1, PAL.emberGold);
  rect(p, 17, 7, 2, 1, PAL.emberGold);
  setPx(p, 13, 7, PAL.goldWhite);
  setPx(p, 17, 7, PAL.goldWhite);
  // Wide snarling jaw & crisp lower tusks
  rect(p, 13, 9, 6, 3, PAL.skinDark);
  rect(p, 14, 10, 4, 2, PAL.crimDark);
  rect(p, 14, 10, 4, 1, PAL.boneLight);
  rect(p, 12, 9, 2, 3, PAL.boneLight);
  setPx(p, 12, 9, PAL.boneHi);
  rect(p, 18, 9, 2, 3, PAL.boneLight);
  setPx(p, 19, 9, PAL.boneHi);
  // Scarred ears
  rect(p, 9, 7, 2, 2, PAL.skinMid);
  rect(p, 21, 7, 2, 2, PAL.skinMid);

  // Massive hunched arms raised in pit-fighter guard
  disc(p, 6.8, 12, 3.4, 3.0, PAL.skinMid);
  disc(p, 6.2, 11.2, 2.0, 1.6, PAL.skinHi);
  poly(p, [[4, 12], [8, 13], [8, 19], [4, 19]], PAL.skinDark);
  rect(p, 5, 13, 3, 5, PAL.skinMid);

  disc(p, 25.2, 12, 3.4, 3.0, PAL.skinMid);
  disc(p, 24.8, 11.2, 2.0, 1.6, PAL.skinHi);
  poly(p, [[24, 13], [28, 12], [28, 19], [24, 19]], PAL.skinDark);
  rect(p, 24, 13, 3, 5, PAL.skinMid);

  // Left wrapped fist + studded brass knuckles (1px inset from edge)
  disc(p, 6.2, 18.2, 3.0, 2.8, PAL.ashDark);
  rect(p, 4, 16, 5, 4, PAL.ashMid);
  linePx(p, 4, 19, 8, 19, PAL.ashLight);
  // Curled knuckle guard + distinct gold studs
  rect(p, 3, 17, 6, 1, PAL.bronzeDark);
  for (const kx of [3, 5, 7]) setPx(p, kx, 16, PAL.goldBright);
  for (const kx of [4, 6, 8]) setPx(p, kx, 17, PAL.bronzeLight);
  setPx(p, 5, 16, PAL.goldWhite);
  setPx(p, 4, 18, PAL.ashDark);
  setPx(p, 6, 18, PAL.ashDark);

  // Right wrapped fist + studded brass knuckles (raised higher!)
  disc(p, 25.8, 16.0, 3.1, 2.8, PAL.ashDark);
  rect(p, 23, 14, 5, 4, PAL.ashMid);
  linePx(p, 23, 17, 27, 17, PAL.ashLight);
  rect(p, 23, 15, 6, 1, PAL.bronzeDark);
  for (const kx of [23, 25, 27]) setPx(p, kx, 14, PAL.goldBright);
  for (const kx of [24, 26, 28]) setPx(p, kx, 15, PAL.bronzeLight);
  setPx(p, 25, 14, PAL.goldWhite);
  setPx(p, 24, 16, PAL.ashDark);
  setPx(p, 26, 16, PAL.ashDark);

  applyOutline(p);
  saveSprite(p, 'orc_brawler');
}

// ---------------------------------------------------------------------------
// 4. Orc Elite (32x32)
// Towering dark-plate orc champion, horned blackened-iron helm with glowing
// slits, ember-trimmed pauldrons, heavy iron heater shield, brutal broad
// cleaver/battleaxe, ash cape.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Billowing tattered ash cape behind shoulders & legs
  poly(p, [[6, 10], [26, 10], [28, 28], [23, 30], [18, 27], [13, 30], [8, 28], [4, 26]], PAL.ashDark);
  poly(p, [[8, 11], [24, 11], [25, 26], [20, 27], [16, 25], [10, 27], [7, 25]], PAL.ashMid);
  linePx(p, 8, 12, 8, 25, PAL.ashLight);
  linePx(p, 23, 12, 24, 25, PAL.ashLight);

  // Heavy dark-plate greaves & boots
  rect(p, 10, 22, 5, 8, PAL.plateDark);
  rect(p, 11, 22, 2, 6, PAL.plateLight);
  rect(p, 10, 28, 5, 2, PAL.plateVoid);
  rect(p, 17, 22, 5, 8, PAL.plateDark);
  rect(p, 18, 22, 2, 6, PAL.plateLight);
  rect(p, 17, 28, 5, 2, PAL.plateVoid);
  // Knee-guard ember trim
  rect(p, 10, 23, 5, 1, PAL.emberMid);
  rect(p, 17, 23, 5, 1, PAL.emberMid);

  // Broad blackened-iron plate cuirass
  poly(p, [[8, 11], [24, 11], [22, 21], [10, 21]], PAL.plateVoid);
  poly(p, [[9, 11], [23, 11], [21, 20], [11, 20]], PAL.plateDark);
  poly(p, [[11, 12], [21, 12], [19, 18], [13, 18]], PAL.plateMid);
  linePx(p, 12, 12, 18, 12, PAL.steelMid);
  // Glowing ember chest chevron
  linePx(p, 12, 14, 16, 17, PAL.emberMid);
  linePx(p, 20, 14, 16, 17, PAL.emberMid);
  setPx(p, 16, 17, PAL.emberGold);
  // Armored crimson-ash waist tabard
  rect(p, 10, 20, 12, 2, PAL.bronzeDark);
  rect(p, 14, 20, 4, 2, PAL.bronzeLight);
  rect(p, 13, 22, 6, 5, PAL.crimDark);
  rect(p, 14, 22, 4, 4, PAL.crimMid);
  linePx(p, 14, 26, 17, 26, PAL.emberBright);

  // Massive ember-trimmed pauldrons
  disc(p, 8, 11.8, 4.4, 3.6, PAL.plateVoid);
  disc(p, 7.8, 11.3, 3.6, 2.8, PAL.plateMid);
  linePx(p, 5, 10.5, 10, 10, PAL.steelLight);
  linePx(p, 5, 13.5, 10.5, 13.5, PAL.emberBright);
  setPx(p, 7, 13, PAL.emberGold);

  disc(p, 24, 11.8, 4.4, 3.6, PAL.plateVoid);
  disc(p, 23.8, 11.3, 3.6, 2.8, PAL.plateMid);
  linePx(p, 22, 10, 27, 10.5, PAL.steelLight);
  linePx(p, 21.5, 13.5, 27, 13.5, PAL.emberBright);
  setPx(p, 24, 13, PAL.emberGold);

  // Horned blackened-iron great helm with glowing ember slits (1px margin all around)
  poly(p, [[11, 4], [16, 2], [21, 4], [22, 10], [19, 12], [13, 12], [10, 10]], PAL.plateVoid);
  poly(p, [[12, 4], [16, 3], [20, 4], [21, 9], [16, 11], [11, 9]], PAL.plateDark);
  rect(p, 15, 3, 2, 7, PAL.plateLight); // center ridge
  setPx(p, 15, 4, PAL.steelHi);
  // Glowing visor slits
  rect(p, 12, 7, 3, 1, PAL.emberBright);
  setPx(p, 13, 7, PAL.emberCore);
  rect(p, 17, 7, 3, 1, PAL.emberBright);
  setPx(p, 18, 7, PAL.emberCore);
  // Subtle lower tusk spikes beneath helm cheek
  setPx(p, 12, 10, PAL.boneLight);
  setPx(p, 19, 10, PAL.boneLight);
  // Bold curved black-iron/ivory horns sweeping up
  linePx(p, 11, 5, 7, 2, PAL.boneMid, 2);
  setPx(p, 6, 2, PAL.boneHi);
  linePx(p, 21, 5, 24, 2, PAL.boneMid, 2);
  setPx(p, 25, 2, PAL.boneHi);

  // Heavy iron heater shield on left arm
  poly(p, [[2, 14], [10, 14], [10, 21], [6, 26], [2, 21]], PAL.plateVoid);
  poly(p, [[3, 15], [9, 15], [9, 20.5], [6, 24.5], [3, 20.5]], PAL.plateMid);
  linePx(p, 3, 15, 9, 15, PAL.steelLight);
  // Ember-gold chevron & boss
  linePx(p, 4, 17, 6, 20, PAL.bronzeLight);
  linePx(p, 8, 17, 6, 20, PAL.bronzeLight);
  setPx(p, 6, 19, PAL.emberGold);
  // Rivets & notched lower side
  setPx(p, 3, 16, PAL.steelHi);
  setPx(p, 9, 16, PAL.steelLight);
  setPx(p, 2, 18, PAL.outline);

  // Brutal broad cleaver/battleaxe raised on right side (1px right margin for outline)
  linePx(p, 25, 25, 26, 6, PAL.woodDark, 2);
  linePx(p, 25, 25, 26, 6, PAL.woodLight, 1);
  rect(p, 25, 7, 2, 4, PAL.bronzeMid);
  // Broad bearded axe-cleaver blade
  poly(p, [[25, 4], [29, 5], [30, 13], [27, 16], [25, 13]], PAL.plateDark);
  poly(p, [[26, 5], [28, 6], [29, 12], [27, 14], [26, 11]], PAL.steelMid);
  linePx(p, 29, 6, 30, 12, PAL.steelHi);
  setPx(p, 28, 14, PAL.emberBright); // hot forged edge notch
  setPx(p, 28, 10, PAL.outline); // battle nick

  applyOutline(p);
  saveSprite(p, 'orc_elite');
}

// ---------------------------------------------------------------------------
// 5. Orc Warrior Boss «Орк-Воитель» (64x64)
// Monumental scarred volcanic-charcoal/bronze-iron warlord armor etched with
// glowing ember cracks, horned iron crown/crest, tattered ember-rimmed
// crimson-ash cloak, massive two-handed serrated warblade/greataxe crackling
// with heat, blazing amber eyes, thick tusks, heavy iron boots.
// ---------------------------------------------------------------------------
{
  const p = createPng(64, 64);

  // Monumental tattered crimson-ash cloak billowing behind boss
  poly(p, [[11, 20], [49, 20], [54, 54], [46, 58], [39, 53], [32, 59], [23, 54], [15, 58], [7, 53]], PAL.ashDark);
  poly(p, [[14, 21], [46, 21], [50, 52], [43, 55], [36, 50], [30, 56], [22, 51], [15, 54], [11, 50]], PAL.crimDark);
  // Crimson cloth folds
  poly(p, [[15, 22], [24, 22], [20, 51], [13, 51]], PAL.crimMid);
  linePx(p, 16, 24, 14, 49, PAL.crimBright);
  poly(p, [[38, 22], [46, 22], [49, 51], [42, 52]], PAL.crimMid);
  linePx(p, 44, 24, 47, 49, PAL.crimBright);
  // Scorched ember-rimmed hem sparks
  for (const [ex, ey] of [
    [11, 52], [15, 56], [16, 56], [22, 53], [29, 57], [31, 57],
    [39, 52], [45, 56], [46, 56], [51, 53],
  ] as const) {
    setPx(p, ex, ey, PAL.emberMid);
  }
  for (const [ex, ey] of [[15, 55], [30, 56], [45, 55], [50, 52]] as const) {
    setPx(p, ex, ey, PAL.emberGold);
  }

  // Heavy volcanic-iron legs, greaves, knee-spikes & boots
  rect(p, 18, 42, 11, 16, PAL.plateVoid);
  rect(p, 19, 43, 9, 13, PAL.plateDark);
  rect(p, 20, 43, 4, 12, PAL.plateMid);
  rect(p, 21, 44, 2, 10, PAL.steelMid);
  // Knee-guard bronze plate + ember crack
  poly(p, [[18, 44], [29, 44], [27, 49], [20, 49]], PAL.bronzeDark);
  rect(p, 20, 45, 7, 2, PAL.bronzeMid);
  linePx(p, 21, 45, 25, 45, PAL.bronzeLight);
  setPx(p, 23, 47, PAL.emberBright);

  rect(p, 33, 42, 11, 16, PAL.plateVoid);
  rect(p, 34, 43, 9, 13, PAL.plateDark);
  rect(p, 35, 43, 4, 12, PAL.plateMid);
  rect(p, 36, 44, 2, 10, PAL.steelMid);
  poly(p, [[33, 44], [44, 44], [42, 49], [35, 49]], PAL.bronzeDark);
  rect(p, 35, 45, 7, 2, PAL.bronzeMid);
  linePx(p, 36, 45, 40, 45, PAL.bronzeLight);
  setPx(p, 39, 47, PAL.emberBright);

  // Heavy iron sabatons/boots
  poly(p, [[15, 56], [29, 55], [29, 61], [15, 61]], PAL.plateVoid);
  rect(p, 16, 56, 12, 4, PAL.plateDark);
  rect(p, 17, 56, 8, 2, PAL.plateLight);
  rect(p, 16, 59, 12, 1, PAL.bronzeDark);

  poly(p, [[33, 55], [47, 56], [47, 61], [33, 61]], PAL.plateVoid);
  rect(p, 34, 56, 12, 4, PAL.plateDark);
  rect(p, 35, 56, 8, 2, PAL.plateLight);
  rect(p, 34, 59, 12, 1, PAL.bronzeDark);

  // Broad monumental volcanic-charcoal & bronze-iron cuirass
  poly(p, [[14, 19], [48, 19], [45, 43], [17, 43]], PAL.plateVoid);
  poly(p, [[16, 20], [46, 20], [43, 41], [19, 41]], PAL.plateDark);
  poly(p, [[19, 22], [43, 22], [40, 38], [22, 38]], PAL.plateMid);
  // Top-left forged armor highlight plates
  poly(p, [[19, 22], [30, 22], [29, 29], [20, 28]], PAL.plateLight);
  linePx(p, 20, 22, 30, 22, PAL.steelLight);
  // Bronze rib trims across chest
  rect(p, 19, 26, 24, 2, PAL.bronzeDark);
  rect(p, 20, 26, 22, 1, PAL.bronzeLight);
  rect(p, 21, 31, 20, 2, PAL.bronzeDark);
  rect(p, 22, 31, 18, 1, PAL.bronzeLight);
  rect(p, 23, 36, 16, 2, PAL.bronzeDark);
  rect(p, 24, 36, 14, 1, PAL.bronzeMid);
  // Etched glowing ember cracks across breastplate!
  linePx(p, 26, 22, 31, 28, PAL.emberMid, 2);
  linePx(p, 26, 22, 31, 28, PAL.emberBright, 1);
  linePx(p, 31, 28, 36, 24, PAL.emberBright, 1);
  linePx(p, 31, 28, 30, 35, PAL.emberMid, 2);
  linePx(p, 31, 28, 30, 35, PAL.emberGold, 1);
  linePx(p, 30, 35, 36, 39, PAL.emberBright, 1);
  linePx(p, 24, 32, 28, 34, PAL.emberBright, 1);
  setPx(p, 31, 28, PAL.emberCore);
  setPx(p, 28, 25, PAL.emberGold);
  setPx(p, 30, 34, PAL.emberCore);
  setPx(p, 34, 25, PAL.emberGold);

  // Heavy bronze warbelt & glowing skull/rune buckle + crimson-ash tabard
  rect(p, 17, 39, 28, 5, PAL.bronzeDark);
  rect(p, 18, 40, 26, 3, PAL.bronzeMid);
  linePx(p, 18, 40, 43, 40, PAL.bronzeLight);
  poly(p, [[24, 43], [38, 43], [37, 55], [31, 57], [25, 55]], PAL.crimDark);
  poly(p, [[26, 44], [36, 44], [35, 53], [31, 55], [27, 53]], PAL.crimMid);
  linePx(p, 26, 44, 27, 53, PAL.crimBright);
  linePx(p, 27, 53, 31, 55, PAL.emberMid);
  linePx(p, 31, 55, 35, 53, PAL.emberMid);
  // War-rune diamond emblem on tabard
  poly(p, [[31, 46], [34, 49], [31, 52], [28, 49]], PAL.emberMid);
  setPx(p, 31, 49, PAL.emberCore);
  // Belt buckle
  rect(p, 27, 38, 8, 6, PAL.plateDark);
  rect(p, 28, 39, 6, 4, PAL.bronzeLight);
  rect(p, 30, 40, 2, 2, PAL.emberCore);

  // Massive spiked volcanic-iron pauldrons (left & right)
  disc(p, 14, 22, 8.6, 6.8, PAL.plateVoid);
  disc(p, 13.5, 21.2, 7.6, 5.8, PAL.plateDark);
  disc(p, 13, 20.2, 5.8, 4.2, PAL.plateMid);
  linePx(p, 7, 19, 17, 17, PAL.steelLight, 2);
  linePx(p, 6, 23, 19, 24, PAL.bronzeMid, 2);
  linePx(p, 11, 20, 14, 23, PAL.emberBright);
  setPx(p, 12, 21, PAL.emberGold);
  // Pauldron bone/iron spikes
  poly(p, [[8, 17], [4, 11], [11, 16]], PAL.boneMid);
  linePx(p, 8, 17, 4, 11, PAL.boneHi);
  poly(p, [[13, 15], [10, 9], [16, 15]], PAL.steelMid);
  linePx(p, 13, 15, 10, 9, PAL.steelHi);

  disc(p, 48, 22, 8.6, 6.8, PAL.plateVoid);
  disc(p, 47.5, 21.2, 7.6, 5.8, PAL.plateDark);
  disc(p, 47, 20.2, 5.8, 4.2, PAL.plateMid);
  linePx(p, 43, 17, 54, 19, PAL.steelLight, 2);
  linePx(p, 42, 24, 55, 23, PAL.bronzeMid, 2);
  linePx(p, 47, 20, 50, 23, PAL.emberBright);
  setPx(p, 48, 21, PAL.emberGold);
  poly(p, [[53, 17], [58, 11], [50, 16]], PAL.boneMid);
  linePx(p, 53, 17, 58, 11, PAL.boneHi);

  // Powerful left arm & iron-ember gauntlet clenched at side
  poly(p, [[7, 25], [15, 26], [14, 37], [6, 36]], PAL.skinDark);
  rect(p, 8, 27, 5, 6, PAL.skinMid);
  rect(p, 9, 27, 3, 3, PAL.skinLight);
  linePx(p, 9, 28, 12, 32, PAL.scar); // arm scar
  // Spiked volcanic gauntlet
  poly(p, [[5, 34], [14, 34], [13, 44], [4, 43]], PAL.plateDark);
  rect(p, 6, 35, 6, 4, PAL.plateMid);
  linePx(p, 5, 36, 13, 36, PAL.bronzeLight);
  linePx(p, 6, 40, 11, 40, PAL.emberBright);
  rect(p, 5, 42, 8, 3, PAL.steelMid);
  setPx(p, 6, 42, PAL.steelHi);
  setPx(p, 9, 42, PAL.steelHi);

  // Right arm gripping colossal warblade shaft
  poly(p, [[46, 26], [54, 25], [56, 38], [48, 38]], PAL.skinDark);
  rect(p, 48, 27, 5, 6, PAL.skinMid);
  poly(p, [[47, 34], [56, 34], [56, 43], [47, 43]], PAL.plateDark);
  linePx(p, 48, 36, 55, 36, PAL.bronzeLight);
  linePx(p, 49, 40, 54, 40, PAL.emberBright);

  // Monumental scarred Orc Warlord head
  disc(p, 31, 14.8, 8.6, 7.6, PAL.skinDeep);
  disc(p, 30.8, 14.2, 7.6, 6.6, PAL.skinDark);
  disc(p, 30.4, 13.5, 6.2, 5.2, PAL.skinMid);
  rect(p, 26, 10, 8, 3, PAL.skinLight);
  // Broad heavy ears
  poly(p, [[21, 12], [24, 12], [24, 16], [20, 15]], PAL.skinDark);
  poly(p, [[38, 12], [41, 12], [42, 15], [38, 16]], PAL.skinDark);
  // Vertical battle scar down right brow
  linePx(p, 27, 10, 26, 18, PAL.scar);
  // Heavy iron chin-guard & grim jaw shadow
  poly(p, [[23, 17], [39, 17], [36, 22], [26, 22]], PAL.plateDark);
  rect(p, 27, 19, 8, 2, PAL.bronzeMid);
  linePx(p, 27, 19, 34, 19, PAL.bronzeLight);
  // Blazing amber warlord eyes under deep brow
  rect(p, 24, 12, 14, 2, PAL.skinDeep);
  rect(p, 25, 13, 4, 2, PAL.emberBright);
  rect(p, 26, 13, 2, 1, PAL.goldWhite);
  rect(p, 33, 13, 4, 2, PAL.emberBright);
  rect(p, 34, 13, 2, 1, PAL.goldWhite);
  // Snarling grim snout & massive thick ivory tusks!
  rect(p, 28, 15, 6, 3, PAL.skinDeep);
  rect(p, 25, 17, 12, 2, PAL.outline);
  poly(p, [[23, 18], [26, 18], [26, 13], [24, 14]], PAL.boneMid);
  linePx(p, 24, 14, 24, 18, PAL.boneHi);
  poly(p, [[36, 18], [39, 18], [38, 14], [36, 13]], PAL.boneMid);
  linePx(p, 37, 14, 37, 18, PAL.boneHi);
  // Smaller inner lower teeth
  rect(p, 28, 17, 2, 1, PAL.boneLight);
  rect(p, 32, 17, 2, 1, PAL.boneLight);

  // Horned blackened-iron crown/crest (1px margin at top)
  poly(p, [[21, 9], [41, 9], [40, 12], [22, 12]], PAL.plateVoid);
  rect(p, 22, 8, 18, 3, PAL.plateDark);
  rect(p, 22, 9, 18, 1, PAL.bronzeLight);
  // Jagged iron/gold crown spikes
  poly(p, [[22, 8], [23, 3], [26, 8]], PAL.plateLight);
  linePx(p, 23, 3, 23, 8, PAL.goldBright);
  poly(p, [[28, 8], [31, 2], [34, 8]], PAL.plateLight);
  linePx(p, 31, 2, 31, 8, PAL.goldWhite);
  rect(p, 30, 6, 2, 2, PAL.emberCore); // glowing crown gem
  poly(p, [[36, 8], [39, 3], [40, 8]], PAL.plateLight);
  linePx(p, 39, 3, 39, 8, PAL.goldBright);
  // Massive curved warlord horns with bronze collars
  linePx(p, 22, 9, 15, 4, PAL.boneDark, 4);
  linePx(p, 15, 4, 12, 2, PAL.plateDark, 2);
  linePx(p, 22, 8, 15, 3, PAL.boneLight, 2);
  rect(p, 20, 7, 3, 4, PAL.bronzeLight);

  linePx(p, 40, 9, 46, 4, PAL.boneDark, 4);
  linePx(p, 46, 4, 49, 2, PAL.plateDark, 2);
  linePx(p, 40, 8, 46, 3, PAL.boneLight, 2);
  rect(p, 39, 7, 3, 4, PAL.bronzeLight);

  // Massive two-handed serrated warblade/greataxe crackling with heat (unclipped!)
  rect(p, 50, 16, 4, 44, PAL.woodDark);
  rect(p, 51, 16, 1, 43, PAL.woodLight);
  // Iron pommel cap & bronze grip bands
  rect(p, 49, 58, 6, 3, PAL.bronzeMid);
  rect(p, 49, 50, 6, 2, PAL.plateLight);
  rect(p, 49, 28, 6, 2, PAL.plateLight);
  // Glowing ember weapon collar
  rect(p, 48, 17, 9, 4, PAL.bronzeDark);
  rect(p, 49, 18, 7, 2, PAL.bronzeLight);
  rect(p, 51, 18, 3, 2, PAL.emberCore);

  // Colossal serrated curved warblade/greataxe head (1px right margin for outline)
  poly(p, [
    [51, 3], [57, 5], [60, 10], [59, 17], [61, 20],
    [58, 25], [55, 22], [51, 22], [48, 18], [46, 12], [48, 6],
  ], PAL.plateVoid);
  poly(p, [
    [51, 4], [56, 6], [58, 10], [57, 17], [59, 20],
    [57, 23], [53, 20], [49, 17], [48, 12], [49, 6],
  ], PAL.plateDark);
  poly(p, [[51, 5], [55, 6], [55, 17], [50, 17], [49, 12]], PAL.steelMid);
  // Smooth molten heat fuller glowing through blade core!
  rect(p, 51, 6, 3, 11, PAL.emberMid);
  rect(p, 52, 7, 1, 9, PAL.emberGold);
  setPx(p, 52, 10, PAL.emberCore);
  setPx(p, 52, 14, PAL.emberCore);
  // Crackling heated serrated teeth along outer right edge
  linePx(p, 56, 5, 59, 10, PAL.steelHi);
  setPx(p, 59, 8, PAL.emberGold);
  setPx(p, 60, 10, PAL.emberCore);
  setPx(p, 59, 13, PAL.emberBright);
  setPx(p, 58, 16, PAL.emberGold);
  setPx(p, 61, 20, PAL.emberCore);
  setPx(p, 58, 24, PAL.emberBright);
  // Tiny heat sparks leaping from the serrated blade
  setPx(p, 61, 6, PAL.emberGold);
  setPx(p, 62, 15, PAL.emberBright);
  setPx(p, 45, 9, PAL.emberGold);

  applyOutline(p);
  saveSprite(p, 'orc_warrior_boss');
}

// ---------------------------------------------------------------------------
// 6. Weapon: weapon_heavy_greatsword.png (32x32, matches weapon_lakiratas_sword.png)
// Massive dark-steel two-handed greatsword with crossguard, ash-wrapped grip,
// gleaming chipped bevels. Diagonal bottom-left grip (7,23) to tip (29,3).
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Heavy faceted iron pommel
  poly(p, [[2, 27], [4, 25], [7, 28], [5, 30], [2, 29]], PAL.plateDark);
  setPx(p, 4, 26, PAL.steelLight);
  setPx(p, 3, 27, PAL.steelMid);
  setPx(p, 5, 28, PAL.bronzeLight);

  // Two-handed ash-wrapped grip
  linePx(p, 5, 26, 11, 20, PAL.ashDark, 3);
  linePx(p, 5, 26, 10, 21, PAL.ashMid, 2);
  // Crisscross ash-cloth wrap bands
  setPx(p, 6, 24, PAL.ashLight);
  setPx(p, 7, 23, PAL.ashHi);
  setPx(p, 8, 22, PAL.ashLight);
  setPx(p, 9, 21, PAL.ashHi);
  setPx(p, 7, 25, PAL.ashDark);
  setPx(p, 9, 23, PAL.ashDark);

  // Massive broad dark-steel blade (bottom-left base to top-right tip)
  poly(p, [[9, 18], [13, 22], [27, 8], [29, 3], [24, 5]], PAL.plateDark);
  // Upper-left bright gleaming bevel
  poly(p, [[10, 18], [11, 19], [26, 5], [29, 3], [24, 5]], PAL.steelLight);
  linePx(p, 11, 17, 27, 4, PAL.steelHi);
  // Lower-right cool shaded bevel
  poly(p, [[12, 21], [27, 8], [29, 3], [26, 6], [11, 20]], PAL.steelMid);
  // Deep dark central fuller
  linePx(p, 12, 19, 23, 8, PAL.plateVoid, 2);
  linePx(p, 13, 19, 22, 10, PAL.plateMid, 1);
  // Chipped edge nicks for brutal battle-worn feel
  setPx(p, 16, 12, PAL.plateDark);
  setPx(p, 21, 7, PAL.plateDark);
  setPx(p, 24, 11, PAL.outline);
  setPx(p, 29, 3, PAL.steelHi);

  // Wide flanged dark-steel crossguard with bronze center rivet
  linePx(p, 5, 16, 15, 26, PAL.plateDark, 3);
  linePx(p, 6, 16, 15, 25, PAL.plateLight, 2);
  setPx(p, 5, 16, PAL.steelHi);
  setPx(p, 15, 26, PAL.steelMid);
  setPx(p, 10, 21, PAL.bronzeLight);
  setPx(p, 11, 21, PAL.bronzeDark);

  applyOutline(p);
  saveSprite(p, 'weapon_heavy_greatsword', false);
}

// ---------------------------------------------------------------------------
// 7. Weapon: weapon_orc_cleaver.png (28x28, matches weapon_sword.png)
// Notched brutal iron orc cleaver. Diagonal bottom-left grip (6.5,21.5) to tip.
// ---------------------------------------------------------------------------
{
  const p = createPng(28, 28);

  // Crude iron ring pommel
  rect(p, 2, 23, 3, 3, PAL.plateDark);
  setPx(p, 3, 24, PAL.steelMid);
  setPx(p, 2, 23, PAL.plateLight);

  // Leather-wrapped short orc grip
  linePx(p, 4, 23, 9, 18, PAL.woodDark, 3);
  linePx(p, 4, 23, 9, 18, PAL.leatherMid, 2);
  setPx(p, 6, 21, PAL.leatherLight);
  setPx(p, 8, 19, PAL.boneLight); // bone binding cord

  // Crude iron handguard / bolster
  linePx(p, 6, 16, 11, 21, PAL.plateDark, 2);
  setPx(p, 7, 17, PAL.steelLight);
  setPx(p, 9, 19, PAL.bronzeMid);

  // Broad curved brutal cleaver blade widening toward clipped heavy tip
  poly(p, [[8, 17], [11, 20], [18, 15], [24, 9], [25, 4], [21, 3], [16, 9]], PAL.plateDark);
  poly(p, [[9, 17], [11, 19], [18, 14], [23, 8], [24, 5], [21, 5], [16, 10]], PAL.plateMid);
  // Spine highlight on top-left
  linePx(p, 9, 16, 21, 4, PAL.steelMid);
  setPx(p, 12, 13, PAL.steelLight);
  // Wide gleaming lower cutting bevel with brutal notches
  linePx(p, 12, 19, 18, 15, PAL.steelLight);
  linePx(p, 18, 15, 24, 9, PAL.steelHi);
  linePx(p, 24, 9, 25, 4, PAL.steelHi);
  setPx(p, 25, 4, PAL.steelHi);
  // Deep battle notches cut into cleaver belly
  setPx(p, 16, 16, PAL.outline);
  setPx(p, 21, 11, PAL.outline);
  setPx(p, 22, 10, PAL.plateDark);
  // Dried rust/blood smear along belly
  setPx(p, 15, 14, PAL.rustMid);
  setPx(p, 19, 11, PAL.rustMid);
  setPx(p, 20, 11, PAL.crimDark);
  // Rivets near collar
  setPx(p, 11, 16, PAL.bronzeLight);

  applyOutline(p);
  saveSprite(p, 'weapon_orc_cleaver', false);
}

// ---------------------------------------------------------------------------
// 8. Weapon: weapon_orc_war_spear.png (36x36, matches weapon_spear.png)
// Dark-iron war spear with crimson pennant. Diagonal bottom-left butt to tip.
// ---------------------------------------------------------------------------
{
  const p = createPng(36, 36);

  // Iron butt spike / cap
  rect(p, 2, 31, 3, 3, PAL.plateDark);
  setPx(p, 2, 32, PAL.steelMid);

  // Tall scorched-ash shaft running bottom-left to top-right
  linePx(p, 4, 31, 24, 11, PAL.woodDark, 3);
  linePx(p, 4, 31, 23, 12, PAL.woodLight, 1);
  // Dark iron grip bands
  linePx(p, 12, 22, 14, 24, PAL.plateLight, 1);
  linePx(p, 15, 19, 17, 21, PAL.plateLight, 1);

  // Tattered crimson pennant/tassel draping below socket
  poly(p, [[22, 13], [24, 14], [25, 22], [22, 25], [20, 21], [19, 16]], PAL.crimDark);
  poly(p, [[22, 14], [24, 15], [24, 21], [22, 23], [21, 19]], PAL.crimBright);
  linePx(p, 23, 15, 23, 20, PAL.crimHi);
  setPx(p, 22, 24, PAL.crimDark);
  setPx(p, 24, 22, PAL.crimMid);
  // Gold cord binding at pennant top
  linePx(p, 21, 12, 24, 15, PAL.bronzeMid, 1);
  setPx(p, 22, 13, PAL.goldBright);

  // Dark-iron barbed socket & swept side-lugs
  poly(p, [[20, 11], [25, 16], [26, 13], [23, 10]], PAL.plateDark);
  linePx(p, 21, 10, 20, 13, PAL.steelLight); // upper barb lug
  linePx(p, 26, 15, 23, 16, PAL.steelMid);   // lower barb lug

  // Long dark-iron leaf/war spearhead from (23,13) to tip (33,3)
  poly(p, [[23, 12], [24, 13], [30, 9], [33, 3], [27, 6]], PAL.plateDark);
  poly(p, [[24, 12], [29, 8], [33, 3], [28, 6]], PAL.plateMid);
  // Gleaming upper-left cutting edge & bright ridge
  linePx(p, 24, 11, 33, 3, PAL.steelHi);
  linePx(p, 27, 6, 32, 3, PAL.steelLight);
  setPx(p, 33, 3, PAL.steelHi);
  setPx(p, 28, 10, PAL.crimDark);

  applyOutline(p);
  saveSprite(p, 'weapon_orc_war_spear', false);
}

// ---------------------------------------------------------------------------
// 9. Tile: choking_ash.png (32x32, semi-transparent overlay!)
// Drifting volcanic ash wisps & pale soot particles to overlay on ash_floor
// or basalt_floor.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Soft layered diagonal volcanic ash clouds (feathered semi-transparent discs)
  const puffs: Array<[number, number, number, number, string, number]> = [
    [9, 10, 7.5, 4.2, '#4a464f', 75],
    [13, 12, 6.2, 3.8, '#6e6a73', 82],
    [10, 11, 4.0, 2.2, '#9e9a9e', 88],
    [22, 16, 7.2, 4.5, '#504c54', 78],
    [20, 18, 5.4, 3.1, '#807b82', 85],
    [22, 17, 3.2, 2.0, '#b8b2b0', 90],
    [12, 23, 8.0, 4.0, '#4d4952', 70],
    [15, 22, 5.2, 2.8, '#878288', 80],
    [14, 21, 3.0, 1.6, '#c7c1bc', 88],
    [24, 8, 4.6, 2.6, '#6e6a73', 62],
    [6, 20, 4.2, 2.6, '#5c5861', 64],
  ];

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      // Gently fade right at tile outer edge so adjacent tiles merge organically
      const edgeDist = Math.min(x, y, 31 - x, 31 - y);
      const edgeFade = edgeDist < 3 ? (edgeDist + 1) / 4 : 1;
      for (const [cx, cy, rx, ry, hex, maxA] of puffs) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        // Organic edge breakup with deterministic noise
        const n = hash2d(x, y, 101);
        const falloff = Math.pow(1 - d2, 1.35) * (0.65 + n * 0.5);
        const a = Math.round(maxA * falloff * edgeFade);
        if (a > 12) setPx(p, x, y, hex, Math.min(180, a));
      }
    }
  }

  // Drifting curled soot wisps (thin pixel trails)
  const wisps: Array<[number, number, number, number, string, number]> = [
    [5, 8, 12, 6, '#cbc5c0', 115],
    [12, 6, 17, 7, '#a39e9e', 95],
    [17, 14, 25, 11, '#d6d0c9', 120],
    [7, 19, 15, 17, '#bab4b0', 110],
    [15, 25, 24, 23, '#aba5a4', 100],
  ];
  for (const [x0, y0, x1, y1, hex, a] of wisps) {
    linePx(p, x0, y0, x1, y1, hex, 1, a);
  }

  // Crisp drifting pale soot motes & faint fading cinder flecks
  const motes: Array<[number, number, string, number]> = [
    [4, 13, '#e3ddd3', 195],
    [8, 6, '#d4cec6', 175],
    [15, 9, '#ebe5db', 210],
    [26, 6, '#cfc9c2', 165],
    [27, 13, '#e6dfd5', 190],
    [19, 12, '#f0e9dd', 200],
    [11, 16, '#dad4cc', 180],
    [24, 20, '#e3ddd3', 205],
    [9, 25, '#cfc9c2', 160],
    [18, 27, '#e3ddd3', 185],
    [28, 24, '#c7c1ba', 155],
    [6, 22, '#ebe5db', 170],
    // Sparse warm fading ash-embers
    [13, 14, '#e07b38', 155],
    [21, 19, '#cc5524', 140],
    [16, 24, '#f09e42', 150],
    [25, 10, '#d96929', 135],
  ];
  for (const [mx, my, hex, a] of motes) setPx(p, mx, my, hex, a);

  saveTile(p, 'choking_ash');
}

// ---------------------------------------------------------------------------
// 10. Tile: ember_bed.png (32x32, opaque tile)
// Cracked dark basalt/charcoal floor fissured with glowing volcanic
// orange-gold embers and red-hot cinders (high contrast vs ash_floor!).
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Dark basalt / cooled charcoal plate base with subtle texture
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = hash2d(x, y, 77);
      let hex = '#211d26';
      if (n < 0.25) hex = '#17141c';
      else if (n < 0.58) hex = '#242029';
      else if (n < 0.85) hex = '#2f2a36';
      else hex = '#3d3645';
      setPx(p, x, y, hex);
    }
  }

  // Sculpted cooled basalt slabs (subtle warm-rim bevels facing fissures)
  const slabs: Pt[][] = [
    [[1, 1], [13, 1], [11, 9], [2, 11]],
    [[17, 1], [30, 1], [30, 10], [21, 12], [15, 7]],
    [[1, 15], [9, 13], [14, 21], [8, 29], [1, 30]],
    [[17, 14], [27, 14], [30, 21], [23, 28], [16, 23]],
    [[11, 29], [22, 30], [29, 28], [30, 31], [10, 31]],
  ];
  for (const s of slabs) {
    poly(p, s, '#29242f');
    // Slight top-left slab ridge highlight
    if (s[0] && s[1]) linePx(p, s[0][0], s[0][1], s[1][0] - 1, s[1][1], '#423a4a');
  }

  // Interconnected volcanic fissure cracks (3-pass glow: crimson -> orange -> gold)
  const cracks: Array<[number, number, number, number]> = [
    // Major diagonal & forked magma channels
    [14, 0, 12, 10],
    [12, 10, 16, 14],
    [16, 14, 15, 22],
    [15, 22, 10, 31],
    [12, 10, 1, 13],
    [16, 14, 28, 12],
    [28, 12, 31, 15],
    [15, 22, 24, 29],
    [24, 29, 31, 26],
    [21, 12, 22, 5],
    [22, 5, 26, 0],
    [8, 21, 4, 26],
  ];

  // Pass 1: symmetric scorched crimson-ember rim heating adjacent basalt
  for (const [x0, y0, x1, y1] of cracks) {
    linePx(p, x0 - 1, y0, x1 - 1, y1, '#4f1214', 2);
    linePx(p, x0 + 1, y0, x1 + 1, y1, '#4f1214', 2);
    linePx(p, x0, y0 - 1, x1, y1 - 1, '#4f1214', 2);
    linePx(p, x0, y0 + 1, x1, y1 + 1, '#4f1214', 2);
  }
  // Pass 2: magma red-orange inner crack wall
  for (const [x0, y0, x1, y1] of cracks) linePx(p, x0, y0, x1, y1, '#b82914', 2);
  // Pass 3: crisp bright volcanic orange-gold vein
  for (const [x0, y0, x1, y1] of cracks) linePx(p, x0, y0, x1, y1, '#f0681e', 1);
  // Pass 4: narrow gold highlights along fissure center segments
  for (const [x0, y0, x1, y1] of cracks) {
    const mx = Math.round((x0 + x1) / 2);
    const my = Math.round((y0 + y1) / 2);
    setPx(p, mx, my, '#ffaa2e');
  }

  // Hot glowing magma junctions & radiant gold/white-hot cores
  const hotSpots: Array<[number, number, number]> = [
    [12, 10, 2.2],
    [16, 14, 2.6],
    [15, 22, 2.4],
    [24, 28, 1.8],
    [22, 6, 1.6],
    [28, 12, 1.5],
    [6, 12, 1.4],
  ];
  for (const [hx, hy, r] of hotSpots) {
    disc(p, hx, hy, r, r, '#ff9c24', 230);
    disc(p, hx, hy, Math.max(0.8, r * 0.55), Math.max(0.8, r * 0.55), '#ffd959', 255);
    setPx(p, hx, hy, '#fff4bf');
  }

  // Scattered red-hot cinders & glowing ash flecks on basalt slabs
  const cinders: Array<[number, number, string]> = [
    [5, 5, '#eb5b1e'], [6, 5, '#ffaa2e'],
    [26, 4, '#d93818'],
    [19, 8, '#ffaa2e'],
    [4, 19, '#eb5b1e'], [5, 19, '#ffd959'],
    [21, 18, '#d93818'], [22, 18, '#ffaa2e'],
    [25, 22, '#f0681e'],
    [12, 27, '#ff9c24'],
    [28, 28, '#ffaa2e'],
    [3, 29, '#c92e14'],
    [18, 25, '#ffd959'],
    [9, 6, '#a62614'],
  ];
  for (const [cx, cy, hex] of cinders) setPx(p, cx, cy, hex);

  // Subtle soot specks to keep dark contrast punchy
  for (const [sx, sy] of [[3, 3], [8, 4], [25, 7], [28, 17], [3, 23], [20, 20], [18, 29]] as const) {
    setPx(p, sx, sy, '#120f17');
  }

  saveTile(p, 'ember_bed');
}

// ---------------------------------------------------------------------------
// 11. Tile: altar_balthazar.png (32x32, transparent background like altar_lakiratas.png)
// Monumental dark-stone war shrine / pedestal with carved winged-blade emblem,
// crossed iron swords, and glowing noble golden-crimson brazier bowl in center.
// ---------------------------------------------------------------------------
{
  const p = createPng(32, 32);

  // Soft semi-transparent ground shadow (matches altar_lakiratas.png grounded feel)
  disc(p, 16, 28.5, 12.8, 3.0, '#100d15', 145);
  disc(p, 16, 28.5, 9.8, 2.0, '#0b090f', 180);

  // Warm golden-crimson ambient brazier aura (subtle semi-transparent glow behind bowl)
  for (let y = 0; y < 20; y++) {
    for (let x = 4; x < 28; x++) {
      const dx = x - 16;
      const dy = y - 10.5;
      const d = Math.hypot(dx, dy);
      if (d < 10.5) {
        const a = Math.round((1 - d / 10.5) * 62);
        if (a > 6) setPx(p, x, y, d < 5.5 ? '#ff9c38' : '#b8222a', a);
      }
    }
  }

  // Symmetrical crossed iron swords rising cleanly behind the war shrine!
  // Sword 1 (bottom-left to top-right)
  linePx(p, 7, 13, 24, 2, PAL.plateDark, 2);
  linePx(p, 8, 12, 23, 2, PAL.steelMid, 1);
  linePx(p, 9, 11, 22, 2, PAL.steelHi, 1);
  // Pommel & crossguard 1
  setPx(p, 6, 12, PAL.bronzeLight);
  setPx(p, 8, 11, PAL.bronzeLight);
  setPx(p, 9, 12, PAL.bronzeMid);

  // Sword 2 (bottom-right to top-left)
  linePx(p, 24, 13, 7, 2, PAL.plateDark, 2);
  linePx(p, 23, 12, 8, 2, PAL.steelMid, 1);
  linePx(p, 22, 11, 9, 2, PAL.steelHi, 1);
  // Pommel & crossguard 2
  setPx(p, 25, 12, PAL.bronzeLight);
  setPx(p, 23, 11, PAL.bronzeLight);
  setPx(p, 22, 12, PAL.bronzeMid);

  // Monumental dark-stone stepped pedestal / war shrine
  // Stepped wide base
  rect(p, 5, 25, 22, 4, PAL.plateVoid);
  rect(p, 6, 25, 20, 3, PAL.plateDark);
  linePx(p, 6, 25, 25, 25, PAL.plateLight);
  // Main stone altar body
  rect(p, 7, 16, 18, 9, PAL.plateVoid);
  rect(p, 8, 17, 16, 8, PAL.plateDark);
  rect(p, 9, 17, 14, 6, PAL.plateMid);
  // Altar stone top cornice
  rect(p, 5, 14, 22, 3, PAL.plateDark);
  rect(p, 6, 14, 20, 2, PAL.plateLight);
  linePx(p, 6, 14, 25, 14, PAL.steelMid);
  // Noble bronze corner studs & top trim
  rect(p, 7, 16, 18, 1, PAL.bronzeMid);
  setPx(p, 6, 15, PAL.bronzeLight);
  setPx(p, 25, 15, PAL.bronzeLight);
  setPx(p, 8, 24, PAL.bronzeDark);
  setPx(p, 23, 24, PAL.bronzeDark);

  // Twin side stone pillar horns framing the central brazier
  rect(p, 6, 11, 3, 4, PAL.plateDark);
  rect(p, 6, 11, 2, 3, PAL.plateMid);
  setPx(p, 6, 11, PAL.steelLight);
  rect(p, 23, 11, 3, 4, PAL.plateDark);
  rect(p, 23, 11, 2, 3, PAL.plateMid);
  setPx(p, 23, 11, PAL.steelLight);

  // Carved winged-blade emblem on pedestal front!
  // Wings spreading left & right
  linePx(p, 10, 19, 14, 21, PAL.bronzeLight);
  linePx(p, 11, 21, 14, 22, PAL.goldBright);
  linePx(p, 21, 19, 17, 21, PAL.bronzeLight);
  linePx(p, 20, 21, 17, 22, PAL.goldBright);
  // Central vertical emblem blade
  rect(p, 15, 18, 2, 6, PAL.steelLight);
  setPx(p, 15, 18, PAL.steelHi);
  rect(p, 14, 19, 4, 1, PAL.goldBright);
  setPx(p, 15, 24, PAL.steelHi);

  // Noble golden-crimson brazier bowl perched in center
  poly(p, [[11, 11], [21, 11], [19, 15], [13, 15]], PAL.bronzeDark);
  rect(p, 12, 11, 8, 2, PAL.bronzeMid);
  linePx(p, 11, 11, 20, 11, PAL.goldBright);
  setPx(p, 15, 13, PAL.bronzeLight);
  setPx(p, 16, 13, PAL.bronzeLight);

  // Glowing golden-crimson sacrificial war-flame inside brazier
  poly(p, [[12, 11], [13, 7], [16, 3], [19, 7], [20, 11]], PAL.crimBright);
  poly(p, [[13, 11], [14, 8], [16, 5], [18, 8], [19, 11]], PAL.emberBright);
  poly(p, [[14, 11], [15, 8], [16, 6], [17, 8], [18, 11]], PAL.goldBright);
  rect(p, 15, 9, 2, 2, PAL.goldWhite);
  setPx(p, 16, 8, PAL.goldWhite);
  // Rising ember sparks
  setPx(p, 14, 4, PAL.emberGold);
  setPx(p, 18, 5, PAL.crimHi);
  setPx(p, 16, 2, PAL.goldWhite);

  // Crisp outer outline only around solid opaque pixels (preserving soft shadow & aura alpha)
  const copy = new Uint8Array(p.data);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const idx = (y * 32 + x) * 4;
      if (copy[idx + 3]! > 220) continue;
      const adj =
        (y > 0 && copy[((y - 1) * 32 + x) * 4 + 3]! > 235) ||
        (y < 31 && copy[((y + 1) * 32 + x) * 4 + 3]! > 235) ||
        (x > 0 && copy[(y * 32 + x - 1) * 4 + 3]! > 235) ||
        (x < 31 && copy[(y * 32 + x + 1) * 4 + 3]! > 235);
      // Keep flame & floating sparks vivid (outline stone/bronze/swords only, y >= 10 or outside flame x=12..19)
      const inFlame = y < 11 && x >= 11 && x <= 21;
      if (adj && !inFlame) {
        setPx(p, x, y, PAL.outline);
      }
    }
  }
  saveTile(p, 'altar_balthazar');
}

console.log('Floor 4 sprites & tiles generated in public/assets/sprites/ and public/assets/tiles/');
