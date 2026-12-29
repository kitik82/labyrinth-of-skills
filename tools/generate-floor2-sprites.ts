import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { PALETTE_RGB } from '../src/content/palette.ts';

const OUT_SPRITES = path.resolve('public/assets/sprites');
const OUT_PORTRAITS = path.resolve('public/assets/portraits');

fs.mkdirSync(OUT_SPRITES, { recursive: true });
fs.mkdirSync(OUT_PORTRAITS, { recursive: true });

if (PALETTE_RGB.length < 57) {
  throw new Error(`Expected Floor 2 extended palette (57+ colors), got ${PALETTE_RGB.length}`);
}

type RGB = [number, number, number];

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
  const [r, g, b] = hexToRgb(hex);
  const idx = (iy * png.width + ix) * 4;
  if (a === 255 || png.data[idx + 3] === 0) {
    png.data[idx] = r;
    png.data[idx + 1] = g;
    png.data[idx + 2] = b;
    png.data[idx + 3] = a;
  } else {
    const al = a / 255;
    png.data[idx] = Math.round(png.data[idx]! * (1 - al) + r * al);
    png.data[idx + 1] = Math.round(png.data[idx + 1]! * (1 - al) + g * al);
    png.data[idx + 2] = Math.round(png.data[idx + 2]! * (1 - al) + b * al);
    png.data[idx + 3] = Math.min(255, Math.max(png.data[idx + 3]!, a));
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
  thickness = 1
) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    const col = typeof colorFn === 'string' ? colorFn : colorFn(t, i);
    for (let dy = 0; dy < thickness; dy++) {
      for (let dx = 0; dx < thickness; dx++) setPx(png, x + dx, y + dy, col);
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
      if (adj) setPx(png, x, y, hex, 255);
    }
  }
}

/** Matches existing repo flash convention (#fff2b2 pure silhouette preserving alpha). */
function makeFlash(src: PNG, hex = '#fff2b2'): PNG {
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

function scaleNearest(src: PNG, factor: number): PNG {
  const out = createPng(src.width * factor, src.height * factor);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const sIdx = (y * src.width + x) * 4;
      const r = src.data[sIdx]!;
      const g = src.data[sIdx + 1]!;
      const b = src.data[sIdx + 2]!;
      const a = src.data[sIdx + 3]!;
      for (let dy = 0; dy < factor; dy++) {
        for (let dx = 0; dx < factor; dx++) {
          const dIdx = ((y * factor + dy) * out.width + (x * factor + dx)) * 4;
          out.data[dIdx] = r;
          out.data[dIdx + 1] = g;
          out.data[dIdx + 2] = b;
          out.data[dIdx + 3] = a;
        }
      }
    }
  }
  return out;
}

function saveSprite(png: PNG, name: string, withFlash = false) {
  fs.writeFileSync(path.join(OUT_SPRITES, `${name}.png`), PNG.sync.write(png));
  if (withFlash) {
    fs.writeFileSync(path.join(OUT_SPRITES, `${name}_flash.png`), PNG.sync.write(makeFlash(png)));
  }
}

function savePortrait(png: PNG, name: string) {
  fs.writeFileSync(path.join(OUT_PORTRAITS, `${name}.png`), PNG.sync.write(png));
}

// =========================================================================
// Shared Goblin Anatomy Helper (3-tone olive skin, pointy ears, hunched pose)
// =========================================================================
function drawGoblinLegs(p: PNG, cx: number, hipY: number, skinDark: string, skinMid: string, bootDark = '#291c15', bootMid = '#4a3222') {
  // Left bent leg
  rect(p, cx - 5, hipY, 3, 5, skinMid);
  rect(p, cx - 5, hipY, 1, 5, skinDark);
  rect(p, cx - 6, hipY + 4, 4, 3, bootMid);
  rect(p, cx - 6, hipY + 6, 4, 1, bootDark);
  // Right bent leg
  rect(p, cx + 2, hipY, 3, 5, skinMid);
  rect(p, cx + 4, hipY, 1, 5, skinDark);
  rect(p, cx + 2, hipY + 4, 4, 3, bootMid);
  rect(p, cx + 2, hipY + 6, 4, 1, bootDark);
}

function drawGoblinHead(
  p: PNG,
  cx: number,
  cy: number,
  skinDark: string,
  skinMid: string,
  skinHi: string,
  eyeHex = '#f5cc53'
) {
  // Wide pointed goblin ears
  linePx(p, cx - 4, cy, cx - 9, cy - 2, skinMid, 2);
  setPx(p, cx - 10, cy - 2, skinHi);
  setPx(p, cx - 8, cy + 1, skinDark);
  linePx(p, cx + 4, cy, cx + 9, cy - 2, skinMid, 2);
  setPx(p, cx + 10, cy - 2, skinHi);
  setPx(p, cx + 8, cy + 1, skinDark);
  // Cranium 3-tone shading
  disc(p, cx, cy, 5, 4.5, skinMid);
  disc(p, cx - 1, cy - 1.5, 3.5, 2.5, skinHi);
  disc(p, cx + 1.5, cy + 2, 3, 2, skinDark);
  // Brow shadow & fierce eyes
  rect(p, cx - 3, cy - 1, 7, 1, skinDark);
  rect(p, cx - 3, cy, 2, 1, eyeHex);
  rect(p, cx + 1, cy, 2, 1, eyeHex);
  // Sharp nose & toothy grin
  setPx(p, cx, cy + 1, skinHi);
  setPx(p, cx, cy + 2, skinDark);
  rect(p, cx - 2, cy + 3, 4, 1, '#291c15');
  setPx(p, cx - 2, cy + 3, '#dcc8a2');
  setPx(p, cx + 1, cy + 3, '#dcc8a2');
}

// =========================================================================
// 1. GOBLIN SKIRMISHER (32x32) — hunched olive raider, leather hood, dagger
// =========================================================================
{
  const p = createPng(32, 32);
  drawGoblinLegs(p, 15, 22, '#2e4731', '#496b42');
  // Hunched torso & tattered leather vest
  disc(p, 15, 19, 5.5, 4.8, '#4a3222');
  disc(p, 14, 18, 4, 3.2, '#78543a');
  rect(p, 10, 21, 10, 2, '#291c15');
  setPx(p, 15, 21, '#747885');
  // Head
  drawGoblinHead(p, 16, 12, '#2e4731', '#496b42', '#6e8c53', '#f5cc53');
  // Tattered dark leather hood draped over top/left
  disc(p, 15, 8.5, 5.5, 3.5, '#291c15');
  disc(p, 14.5, 8.5, 4.2, 2.5, '#4a3222');
  rect(p, 11, 8, 6, 1, '#78543a');
  // Hood tail flying left
  rect(p, 7, 9, 4, 3, '#291c15');
  rect(p, 8, 9, 2, 2, '#4a3222');
  // Left clawing hand
  rect(p, 9, 17, 3, 3, '#496b42');
  setPx(p, 8, 19, '#6e8c53');
  // Right hand thrusting curved dagger
  rect(p, 20, 17, 3, 3, '#496b42');
  rect(p, 22, 16, 2, 2, '#78543a');
  linePx(p, 23, 16, 28, 10, (t) => (t > 0.6 ? '#a8b0bd' : '#747885'), 1);
  linePx(p, 24, 16, 29, 11, '#474954', 1);
  setPx(p, 28, 9, '#d9fff9');
  applyOutline(p);
  saveSprite(p, 'goblin_skirmisher', true);
}

// =========================================================================
// 2. GOBLIN SHIELD (32x32) — armored mine goblin + huge iron-rimmed buckler
// =========================================================================
{
  const p = createPng(32, 32);
  drawGoblinLegs(p, 16, 22, '#1f2e24', '#2e4731', '#25262e', '#474954');
  // Torso in dark iron cuirass
  disc(p, 16, 18, 6, 5, '#2b2b33');
  disc(p, 15, 17, 4, 3.5, '#474954');
  // Short iron cleaver peeking right-top
  linePx(p, 22, 16, 27, 9, '#747885', 2);
  setPx(p, 28, 9, '#a8b0bd');
  rect(p, 21, 17, 3, 3, '#496b42');
  // Head
  drawGoblinHead(p, 17, 11, '#2e4731', '#496b42', '#6e8c53', '#eb3b49');
  // Battered iron pot-helm
  disc(p, 17, 8, 6, 3.2, '#474954');
  rect(p, 11, 8, 12, 2, '#2b2b33');
  rect(p, 12, 6, 7, 2, '#747885');
  setPx(p, 14, 5, '#a8b0bd');
  // HUGE iron-rimmed wooden tower buckler covering front-left
  rect(p, 5, 13, 13, 14, '#474954');
  rect(p, 6, 14, 11, 12, '#4a3222');
  rect(p, 6, 14, 4, 12, '#78543a');
  rect(p, 10, 14, 1, 12, '#291c15');
  rect(p, 14, 14, 1, 12, '#291c15');
  // Iron rim bevels
  rect(p, 5, 13, 13, 1, '#a8b0bd');
  rect(p, 5, 13, 1, 14, '#747885');
  rect(p, 5, 26, 13, 1, '#25262e');
  rect(p, 17, 13, 1, 14, '#25262e');
  // Central iron boss & cross band
  rect(p, 6, 19, 11, 2, '#474954');
  disc(p, 11, 20, 2.5, 2.5, '#747885');
  setPx(p, 10, 19, '#a8b0bd');
  // Rivets
  setPx(p, 7, 15, '#a8b0bd');
  setPx(p, 15, 15, '#747885');
  setPx(p, 7, 24, '#747885');
  setPx(p, 15, 24, '#474954');
  applyOutline(p);
  saveSprite(p, 'goblin_shield', true);
}

// =========================================================================
// 3. GOBLIN SPEAR (32x32) — taller yellow-green goblin thrusting long spear
// =========================================================================
{
  const p = createPng(32, 32);
  drawGoblinLegs(p, 14, 22, '#2e4731', '#496b42', '#291c15', '#4d3623');
  // Taller lean torso in ochre-brown tunic
  rect(p, 10, 14, 8, 9, '#4d3623');
  rect(p, 10, 14, 4, 8, '#755436');
  rect(p, 10, 20, 8, 2, '#291c15');
  setPx(p, 13, 20, '#8c8478');
  // Yellow-green goblin head
  drawGoblinHead(p, 14, 9, '#2e4731', '#6e8c53', '#96b362', '#f5cc53');
  // Scrap leather headband & bone feather
  rect(p, 10, 7, 8, 1, '#4a3222');
  setPx(p, 17, 5, '#8c8478');
  setPx(p, 18, 4, '#dcc8a2');
  // Arms gripping diagonal shaft
  rect(p, 8, 16, 3, 3, '#6e8c53');
  rect(p, 17, 15, 3, 3, '#6e8c53');
  // LONG iron spear spanning diagonal bottom-left -> top-right!
  linePx(p, 2, 26, 25, 7, (t) => (t < 0.5 ? '#4a3222' : '#78543a'), 1);
  linePx(p, 2, 25, 24, 6, '#997553', 1);
  // Iron socket & sharp leaf spearhead
  rect(p, 24, 6, 2, 2, '#474954');
  linePx(p, 25, 6, 30, 2, '#a8b0bd', 1);
  setPx(p, 26, 4, '#747885');
  setPx(p, 27, 5, '#474954');
  setPx(p, 29, 2, '#d9fff9');
  applyOutline(p);
  saveSprite(p, 'goblin_spear', true);
}

// =========================================================================
// 4. GOBLIN ARCHER (32x32) — hooded ranger with bent bow and quiver
// =========================================================================
{
  const p = createPng(32, 32);
  drawGoblinLegs(p, 14, 22, '#1f2e24', '#2e4731');
  // Quiver peeking over back-left shoulder
  rect(p, 6, 8, 4, 10, '#4a3222');
  rect(p, 7, 9, 2, 8, '#78543a');
  setPx(p, 6, 6, '#dcc8a2');
  setPx(p, 8, 5, '#dcc8a2');
  setPx(p, 9, 7, '#b89c74');
  // Moss-cloak torso
  disc(p, 14, 18, 5.5, 5, '#1f2e24');
  disc(p, 13.5, 17, 4.2, 3.8, '#2e4731');
  rect(p, 9, 20, 10, 2, '#4a3222');
  // Head & deep ranger hood
  drawGoblinHead(p, 14, 11, '#2e4731', '#496b42', '#6e8c53', '#f5cc53');
  disc(p, 13.5, 8, 5.8, 3.8, '#1f2e24');
  disc(p, 13, 8, 4.4, 2.8, '#2e4731');
  rect(p, 10, 7, 6, 1, '#496b42');
  // Extended bow arm
  rect(p, 18, 15, 5, 3, '#496b42');
  // Vertical bent wooden bow on right
  for (let dy = -9; dy <= 9; dy++) {
    const bx = Math.round(25 - (dy * dy) / 14);
    const by = 16 + dy;
    setPx(p, bx - 1, by, '#4a3222');
    setPx(p, bx, by, '#78543a');
  }
  // Taut bowstring
  linePx(p, 19, 7, 19, 25, '#dcc8a2', 1);
  // Nocked arrow pointing right
  linePx(p, 16, 16, 28, 16, '#b89c74', 1);
  setPx(p, 29, 16, '#a8b0bd');
  setPx(p, 28, 15, '#747885');
  setPx(p, 28, 17, '#747885');
  applyOutline(p);
  saveSprite(p, 'goblin_archer', true);
}

// =========================================================================
// 5. GOBLIN DRUMMER (32x32) — war-paint goblin, strapped bone-hide drum & mallet
// =========================================================================
{
  const p = createPng(32, 32);
  drawGoblinLegs(p, 16, 23, '#2e4731', '#496b42');
  // Torso & crimson shoulder strap
  disc(p, 16, 17, 5.2, 4, '#496b42');
  linePx(p, 11, 13, 21, 20, '#731424', 2);
  // Head with war paint & bone-feather crest
  drawGoblinHead(p, 16, 10, '#2e4731', '#496b42', '#6e8c53', '#f5cc53');
  setPx(p, 13, 12, '#eb3b49');
  setPx(p, 19, 12, '#eb3b49');
  rect(p, 12, 7, 8, 1, '#731424');
  // Feather crest
  linePx(p, 15, 6, 13, 2, '#dcc8a2', 1);
  linePx(p, 17, 6, 18, 2, '#eb3b49', 1);
  // Raised right arm swinging bone mallet overhead!
  rect(p, 21, 11, 3, 5, '#496b42');
  linePx(p, 23, 11, 26, 4, '#78543a', 1);
  disc(p, 26, 4, 2.2, 2.0, '#dcc8a2');
  setPx(p, 25, 3, '#fff2b2');
  // Left hand beating drum
  rect(p, 8, 16, 3, 3, '#6e8c53');
  // Large strapped bone-and-hide war drum across belly!
  disc(p, 16, 20, 7.2, 5.0, '#4a3222');
  rect(p, 9, 17, 14, 6, '#78543a');
  disc(p, 16, 18, 6.8, 3.2, '#b89c74');
  disc(p, 15.5, 17.6, 5.4, 2.3, '#dcc8a2');
  // Painted crimson war glyph on drum skin
  setPx(p, 16, 17, '#b81d31');
  setPx(p, 15, 18, '#b81d31');
  setPx(p, 17, 18, '#b81d31');
  // Bone tension studs along drum rim
  for (const bx of [10, 14, 18, 22]) {
    setPx(p, bx, 21, '#8c8478');
    setPx(p, bx, 22, '#dcc8a2');
  }
  applyOutline(p);
  saveSprite(p, 'goblin_drummer', true);
}

// =========================================================================
// 6. GOBLIN GUARD (32x32) — bulky scarred elite champion, pauldrons, great-axe
// =========================================================================
{
  const p = createPng(32, 32);
  // Wide heavy armored legs
  rect(p, 10, 22, 4, 6, '#2b2b33');
  rect(p, 11, 22, 1, 5, '#474954');
  rect(p, 18, 22, 4, 6, '#2b2b33');
  rect(p, 20, 22, 1, 5, '#474954');
  rect(p, 9, 26, 5, 3, '#1f1c26');
  rect(p, 18, 26, 5, 3, '#1f1c26');
  // Bulky armored torso & crimson war sash
  rect(p, 9, 13, 14, 10, '#2b2b33');
  rect(p, 10, 14, 12, 8, '#474954');
  rect(p, 11, 14, 4, 6, '#747885');
  rect(p, 13, 19, 6, 6, '#731424');
  rect(p, 14, 20, 3, 4, '#b81d31');
  // Towering spiked iron pauldrons
  disc(p, 8, 14, 4.2, 3.6, '#474954');
  disc(p, 7, 13, 2.8, 2.0, '#747885');
  setPx(p, 5, 10, '#a8b0bd');
  disc(p, 23, 14, 4.2, 3.6, '#474954');
  disc(p, 22, 13, 2.8, 2.0, '#747885');
  setPx(p, 26, 10, '#a8b0bd');
  // Scarred champion head
  drawGoblinHead(p, 16, 9, '#2e4731', '#496b42', '#6e8c53', '#eb3b49');
  // Crimson war scar across left eye
  setPx(p, 13, 8, '#994429');
  setPx(p, 14, 9, '#b81d31');
  setPx(p, 14, 10, '#994429');
  // Horned iron brow-guard
  rect(p, 11, 5, 10, 3, '#474954');
  rect(p, 12, 5, 6, 1, '#a8b0bd');
  linePx(p, 11, 6, 8, 2, '#8c8478', 1);
  linePx(p, 20, 6, 23, 2, '#8c8478', 1);
  // Heavy upright halberd / great-axe on right
  linePx(p, 26, 28, 26, 4, '#4a3222', 2);
  setPx(p, 26, 2, '#a8b0bd');
  setPx(p, 27, 3, '#d9fff9');
  // Wide crescent axe blade
  disc(p, 28, 9, 3.5, 5.2, '#747885');
  disc(p, 29, 9, 2.2, 4.2, '#a8b0bd');
  rect(p, 25, 8, 2, 3, '#474954');
  setPx(p, 30, 8, '#d9fff9');
  setPx(p, 30, 10, '#b81d31'); // dried edge stain
  applyOutline(p);
  saveSprite(p, 'goblin_guard', true);
}

// =========================================================================
// 7. GOBLIN SHAMAN (32x32) — skull-mask mystic, indigo rags, cyan-violet staff
// =========================================================================
{
  const p = createPng(32, 32);
  // Flowing tattered indigo-violet robe skirt
  rect(p, 9, 16, 13, 12, '#2d234a');
  rect(p, 10, 17, 6, 11, '#5e4b8a');
  rect(p, 12, 18, 2, 9, '#8e82d9');
  // Jagged hem
  rect(p, 8, 25, 3, 4, '#2d234a');
  rect(p, 13, 26, 4, 3, '#2d234a');
  rect(p, 19, 25, 3, 4, '#2d234a');
  // Rope belt with bone charms
  rect(p, 9, 19, 13, 2, '#8c8478');
  setPx(p, 14, 21, '#dcc8a2');
  setPx(p, 17, 21, '#dcc8a2');
  // Pointed shaman hood
  disc(p, 15, 11, 5.5, 5, '#2d234a');
  disc(p, 14, 10, 4, 3.5, '#5e4b8a');
  // Horned pale bone skull mask
  disc(p, 15, 11.5, 4.0, 4.2, '#8c8478');
  disc(p, 14.5, 10.5, 3.0, 3.0, '#dcc8a2');
  // Glowing cyan-violet eye sockets
  rect(p, 13, 11, 2, 2, '#14121a');
  rect(p, 16, 11, 2, 2, '#14121a');
  setPx(p, 13, 11, '#7cf0e4');
  setPx(p, 16, 11, '#7cf0e4');
  // Swept bone mask horns
  linePx(p, 11, 9, 7, 3, '#8c8478', 1);
  setPx(p, 6, 2, '#dcc8a2');
  linePx(p, 19, 9, 22, 3, '#8c8478', 1);
  setPx(p, 23, 2, '#dcc8a2');
  // Gnarled arcane staff on right
  rect(p, 23, 16, 3, 3, '#496b42');
  linePx(p, 25, 28, 25, 10, '#4a3222', 2);
  setPx(p, 25, 11, '#8c8478');
  // Glowing swirling astral orb
  disc(p, 26, 6, 4.2, 4.2, '#5e4b8a');
  disc(p, 26, 6, 3.0, 3.0, '#8e82d9');
  disc(p, 26, 5.5, 1.8, 1.8, '#7cf0e4');
  setPx(p, 25, 5, '#d9fff9');
  setPx(p, 29, 4, '#7cf0e4');
  setPx(p, 23, 4, '#8e82d9');
  applyOutline(p);
  saveSprite(p, 'goblin_shaman', true);
}

// =========================================================================
// 8. LAKIRATAS SERVANT (64x64 BOSS) — obsidian & crimson fallen knight sentinel
// =========================================================================
{
  const p = createPng(64, 64);

  // Flowing tattered dark-crimson cape with organic ragged folds (NO checkerboard!)
  for (let y = 16; y <= 59; y++) {
    const t = (y - 16) / 43;
    const leftEdge = Math.round(16 - t * 11 + Math.sin(t * 4.5) * 1.4);
    const rightEdge = Math.round(37 + t * 8 + Math.cos(t * 3.8) * 1.2);
    for (let x = leftEdge; x <= rightEdge; x++) {
      // Organic torn hem notches near bottom
      const wave =
        Math.sin(x * 0.65) * 2.2 +
        Math.cos(x * 1.3 + 0.7) * 1.6;
      if (y > 53 + wave) continue;
      // Soft vertical cloth fold shading
      const fold = Math.sin((x - 26) * 0.42 + t * 1.4);
      let col = '#380b14';
      if (fold > 0.45 && x < 34) col = '#731424';
      else if (fold > 0.75 && x < 29) col = '#b81d31';
      else if (fold < -0.55 || x > 36) col = '#21070d';
      if (y < 23 && x < 24) col = '#731424';
      setPx(p, x, y, col);
    }
  }

  // Colossal towering crimson-runed greatsword held CLEAR to the right side!
  // Pommel & grip angled from right hand (44,39) up-right to tip (60,4)
  disc(p, 41, 45, 2.8, 2.8, '#474954');
  disc(p, 41, 45, 1.5, 1.5, '#b81d31');
  setPx(p, 40, 44, '#ff8578');
  linePx(p, 42, 43, 46, 36, '#291c15', 3);
  linePx(p, 43, 42, 45, 37, '#4a3222', 1);
  // Swept winged dark-iron crossguard
  linePx(p, 38, 32, 54, 40, '#2b2b33', 3);
  linePx(p, 39, 31, 53, 38, '#51565e', 2);
  linePx(p, 40, 31, 52, 37, '#747885', 1);
  setPx(p, 46, 35, '#eb3b49');
  setPx(p, 38, 31, '#a8b0bd');
  setPx(p, 54, 39, '#a8b0bd');
  // Broad jagged obsidian blade rising cleanly outward (47,34 -> 59,4)
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const cx = 47 + t * 12.5;
    const cy = 34 - t * 30;
    const halfW = t < 0.78 ? 3.8 - t * 1.1 : Math.max(0.6, (1 - t) / 0.22 * 3.0);
    // Normal perpendicular to blade vector (0.38, -0.92) -> (0.92, 0.38)
    for (let d = -Math.ceil(halfW); d <= Math.ceil(halfW); d++) {
      const px = Math.round(cx + d * 0.92);
      const py = Math.round(cy + d * 0.38);
      if (Math.abs(d) > halfW) continue;
      let col = '#1f1c26';
      if (d <= -halfW + 0.9) col = t > 0.6 ? '#a8b0bd' : '#747885';
      else if (d >= halfW - 0.9) col = '#373a42';
      else if (Math.abs(d) < 0.95) col = i % 4 === 0 ? '#ff8578' : '#eb3b49';
      else col = '#380b14';
      setPx(p, px, py, col);
    }
    // Wicked jagged blade teeth along outer edge
    if (i > 4 && i < 23 && i % 6 === 0) {
      setPx(p, Math.round(cx + (halfW + 1.2) * 0.92), Math.round(cy + (halfW + 1.2) * 0.38), '#747885');
      setPx(p, Math.round(cx - (halfW + 1.2) * 0.92), Math.round(cy - (halfW + 1.2) * 0.38), '#a8b0bd');
    }
  }
  setPx(p, 60, 3, '#fff2b2');
  setPx(p, 59, 4, '#ff8578');

  // Dynamic wide-stance armored legs & contoured greaves
  // Left leg (stepped slightly outward-left)
  linePx(p, 21, 39, 17, 56, '#1f1c26', 6);
  linePx(p, 22, 39, 18, 55, '#373a42', 3);
  linePx(p, 21, 40, 17, 54, '#51565e', 1);
  // Right leg (braced back-right)
  linePx(p, 32, 39, 36, 56, '#1f1c26', 6);
  linePx(p, 33, 39, 37, 55, '#2b2b33', 3);
  linePx(p, 33, 40, 37, 53, '#474954', 1);
  // Sculpted angular knee cops with crimson rivets
  disc(p, 21, 46, 3.8, 3.2, '#474954');
  setPx(p, 20, 45, '#747885');
  setPx(p, 21, 46, '#eb3b49');
  disc(p, 36, 46, 3.8, 3.2, '#373a42');
  setPx(p, 35, 45, '#51565e');
  setPx(p, 36, 46, '#b81d31');
  // Heavy flared armored sabatons
  disc(p, 17, 58, 5.5, 2.5, '#25262e');
  rect(p, 13, 56, 7, 2, '#51565e');
  setPx(p, 14, 56, '#747885');
  disc(p, 39, 58, 5.5, 2.5, '#1f1c26');
  rect(p, 35, 56, 7, 2, '#474954');

  // Layered armored tassets flaring around narrow waist
  for (let y = 33; y <= 43; y++) {
    const t = (y - 33) / 10;
    const lx = Math.round(19 - t * 4);
    const rx = Math.round(37 + t * 4);
    for (let x = lx; x <= rx; x++) {
      let col = '#1f1c26';
      if (x < 25) col = '#373a42';
      else if (x < 27) col = '#474954';
      if (y === 37 || y === 41) col = '#0b0a0e';
      if (y === 43) col = '#731424';
      setPx(p, x, y, col);
    }
  }
  // Flowing crimson center tabard with rune stripe
  for (let y = 34; y <= 52; y++) {
    const hw = y > 48 ? Math.max(1, 5 - (y - 48)) : 4;
    for (let dx = -hw; dx <= hw; dx++) {
      let col = '#731424';
      if (dx < -1) col = '#b81d31';
      else if (dx > 2) col = '#380b14';
      if (dx === 0 && y >= 37 && y <= 48 && y % 2 === 0) col = '#eb3b49';
      setPx(p, 29 + dx, y, col);
    }
  }
  // Ornate belt buckle
  rect(p, 26, 32, 6, 4, '#51565e');
  rect(p, 27, 33, 4, 2, '#eb3b49');
  setPx(p, 28, 33, '#ff8578');

  // Tapered V-shaped obsidian plate cuirass (imposing broad chest -> narrow waist!)
  for (let y = 17; y <= 33; y++) {
    const t = (y - 17) / 16;
    const hw = Math.round(12.5 - t * 4.2);
    for (let dx = -hw; dx <= hw; dx++) {
      let col = '#1f1c26';
      if (dx < -hw + 3) col = '#51565e';
      else if (dx < 0) col = '#373a42';
      else if (dx > hw - 3) col = '#14121a';
      else col = '#25262e';
      // Horizontal plate bevel seam
      if (y === 25 && Math.abs(dx) > 2) col = '#14121a';
      setPx(p, 29 + dx, y, col);
    }
  }
  // Glowing crimson Lakiratas heart-rune slit on chest
  for (let dy = 0; dy <= 10; dy++) {
    const y = 19 + dy;
    setPx(p, 29, y, dy > 2 && dy < 8 ? '#ff8578' : '#eb3b49');
    setPx(p, 28, y, dy > 1 && dy < 9 ? '#b81d31' : '#731424');
    setPx(p, 30, y, dy > 1 && dy < 9 ? '#b81d31' : '#731424');
  }
  rect(p, 24, 22, 11, 2, '#731424');
  rect(p, 25, 22, 9, 1, '#eb3b49');
  setPx(p, 29, 23, '#fff2b2');

  // Tiered sculpted spiked obsidian pauldrons
  for (const [px, side] of [[15, -1], [42, 1]] as const) {
    disc(p, px, 20, 7.6, 6.2, '#1f1c26');
    disc(p, px + side * -0.8, 18.8, 6.2, 4.6, '#373a42');
    disc(p, px + side * -1.8, 17.8, 4.0, 2.6, '#51565e');
    // Sharp steel bevel arcs
    for (let dx = -6; dx <= 6; dx++) {
      setPx(p, px + dx, 24, '#731424');
      setPx(p, px + dx, 25, '#b81d31');
    }
    // Swept jagged shoulder spike
    linePx(p, px + side * 3, 16, px + side * 9, 8, '#373a42', 3);
    linePx(p, px + side * 3, 16, px + side * 9, 8, '#747885', 1);
    setPx(p, px + side * 10, 7, '#a8b0bd');
  }

  // Left gauntleted arm angled aggressively outward
  linePx(p, 15, 24, 11, 35, '#25262e', 5);
  linePx(p, 14, 24, 10, 34, '#474954', 2);
  disc(p, 11, 38, 4.2, 3.8, '#373a42');
  rect(p, 8, 36, 5, 2, '#747885');
  setPx(p, 9, 41, '#a8b0bd'); // clawed gauntlet knuckle

  // Right gauntleted arm reaching forward to grip greatsword hilt!
  linePx(p, 41, 25, 43, 37, '#25262e', 5);
  linePx(p, 41, 25, 42, 36, '#474954', 2);
  disc(p, 43, 39, 4.0, 3.6, '#474954');
  setPx(p, 41, 38, '#a8b0bd');

  // Towering great horned obsidian helm
  // Swept curved demonic horns (kept cleanly inside 64x64 top border)
  for (const side of [-1, 1] as const) {
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const hx = 29 + side * (5 + t * 9.5 + Math.sin(t * Math.PI) * 3.5);
      const hy = 13 - t * 6.8 - t * t * 2.2;
      const r = Math.max(0.8, 2.3 - t * 1.5);
      disc(p, hx, hy, r, r, t > 0.65 ? '#8c8478' : '#2b2b33');
      if (t > 0.5 && t < 0.9) setPx(p, hx - side, hy, '#dcc8a2');
    }
  }
  // Helmet dome & angular face-plate
  disc(p, 29, 13, 6.8, 7.2, '#1f1c26');
  disc(p, 27.8, 11.6, 4.8, 4.8, '#373a42');
  rect(p, 27, 6, 4, 13, '#51565e');
  rect(p, 28, 6, 2, 12, '#747885');
  // Chin angular taper
  rect(p, 25, 16, 8, 3, '#25262e');
  rect(p, 26, 17, 6, 2, '#373a42');
  // Sinister downturned visor slit + glowing crimson eyes
  linePx(p, 23, 12, 28, 14, '#0b0a0e', 2);
  linePx(p, 35, 12, 30, 14, '#0b0a0e', 2);
  linePx(p, 24, 12.5, 27, 13.5, '#eb3b49', 1);
  setPx(p, 26, 13, '#fff2b2');
  linePx(p, 34, 12.5, 31, 13.5, '#eb3b49', 1);
  setPx(p, 32, 13, '#fff2b2');

  applyOutline(p);
  saveSprite(p, 'lakiratas_servant', true);
}

// =========================================================================
// 9. CAPTIVE BLACKSMITH NPC (32x48) — sturdy bearded smith, leather apron, shackles
// =========================================================================
{
  const p = createPng(32, 48);
  // Wide sturdy planted boots
  disc(p, 11, 44, 3.6, 2.5, '#291c15');
  rect(p, 9, 41, 5, 4, '#4a3222');
  rect(p, 9, 41, 2, 3, '#755436');
  disc(p, 21, 44, 3.6, 2.5, '#291c15');
  rect(p, 18, 41, 5, 4, '#4a3222');
  rect(p, 18, 41, 2, 3, '#5c412b');
  // Tapered coarse dark trousers
  rect(p, 9, 32, 6, 10, '#25262e');
  rect(p, 10, 32, 2, 9, '#373a42');
  rect(p, 17, 32, 6, 10, '#25262e');
  rect(p, 18, 32, 2, 9, '#373a42');
  // Broad soot-stained linen shirt shoulders & chest
  disc(p, 16, 21, 9.5, 5.2, '#373a42');
  disc(p, 15, 20.5, 8.0, 4.2, '#51565e');
  rect(p, 12, 18, 8, 5, '#747b82');
  // Heavy contoured scorched leather smithing apron
  for (let y = 18; y <= 38; y++) {
    const hw = y < 28 ? 5.2 : 5.2 + ((y - 28) / 10) * 2.2;
    for (let dx = -Math.round(hw); dx <= Math.round(hw); dx++) {
      let col = '#4d3623';
      if (dx < -1) col = '#755436';
      else if (dx > 2) col = '#291c15';
      if (y === 37 || y === 38) col = '#291c15';
      setPx(p, 16 + dx, y, col);
    }
  }
  // Leather shoulder straps & belt buckle
  rect(p, 11, 16, 2, 4, '#291c15');
  rect(p, 19, 16, 2, 4, '#291c15');
  rect(p, 10, 29, 12, 2, '#291c15');
  rect(p, 14, 29, 4, 2, '#747885');
  setPx(p, 15, 29, '#a8b0bd');
  // Bent muscular soot-warm forearms pulled inward to shackled wrists!
  linePx(p, 7, 21, 8, 28, '#94583c', 3);
  linePx(p, 7, 21, 8, 27, '#c99672', 1);
  linePx(p, 8, 28, 12, 29, '#94583c', 3);
  linePx(p, 23, 21, 22, 28, '#6e3d2b', 3);
  linePx(p, 22, 21, 21, 27, '#94583c', 1);
  linePx(p, 22, 28, 18, 29, '#94583c', 3);
  // Subtle soot patches on biceps/forearms (soft, not stray noise dots)
  rect(p, 7, 23, 2, 2, '#474954', 110);
  rect(p, 23, 24, 2, 2, '#474954', 110);
  // Bound hands + crisp iron wrist shackles & dangling chain loop
  rect(p, 12, 27, 8, 4, '#c99672');
  rect(p, 11, 27, 3, 4, '#474954');
  setPx(p, 12, 27, '#a8b0bd');
  rect(p, 18, 27, 3, 4, '#474954');
  setPx(p, 19, 27, '#a8b0bd');
  // Dangling chain links
  setPx(p, 14, 31, '#747885');
  setPx(p, 15, 32, '#a8b0bd');
  setPx(p, 16, 32, '#51565e');
  setPx(p, 17, 31, '#747885');

  // Sculpted weathered head
  disc(p, 16, 11.2, 5.2, 5.5, '#94583c');
  disc(p, 15.2, 10.6, 4.4, 4.6, '#c99672');
  disc(p, 14.2, 9.5, 2.8, 2.8, '#e3bfa1');
  // Ears
  setPx(p, 10, 11, '#94583c');
  setPx(p, 21, 11, '#6e3d2b');
  // Weary furrowed brow & shadowed eyes
  rect(p, 12, 9, 3, 1, '#291c15');
  rect(p, 17, 9, 3, 1, '#291c15');
  setPx(p, 13, 10, '#14121a');
  setPx(p, 18, 10, '#14121a');
  // Subtle soot across cheek
  rect(p, 17, 11, 2, 1, '#51565e', 140);
  // Thick tousled dark-brown hair framing forehead
  disc(p, 16, 6.8, 5.8, 3.0, '#291c15');
  disc(p, 14.8, 6.4, 4.2, 2.0, '#4a3222');
  rect(p, 12, 5, 5, 1, '#78543a');
  rect(p, 10, 7, 2, 4, '#291c15');
  rect(p, 20, 7, 2, 4, '#291c15');
  // Contoured tapered full blacksmith beard
  disc(p, 16, 15, 5.2, 3.4, '#291c15');
  disc(p, 16, 14.6, 4.2, 2.6, '#4a3222');
  disc(p, 16, 17, 2.8, 2.2, '#291c15');
  rect(p, 13, 13, 6, 1, '#78543a');
  setPx(p, 15, 16, '#755436');
  applyOutline(p);
  saveSprite(p, 'captive_blacksmith', false);
}

// =========================================================================
// 10. PORTRAIT BLACKSMITH (128x128, drawn directly at crisp 64x64 logical -> 2x)
// =========================================================================
{
  const lo = createPng(64, 64);
  // Moody dark-slate radial backdrop matching portrait_dwarf.png / portrait_broken_man.png
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const dist = Math.hypot((x - 30) / 36, (y - 26) / 38);
      if (dist < 0.58) setPx(lo, x, y, '#25222f');
      else if (dist < 0.92) setPx(lo, x, y, '#1a1722');
      else setPx(lo, x, y, '#121018');
    }
  }
  // Subtle warm forge ember glow from bottom-left corner
  disc(lo, 6, 62, 28, 22, '#3b1919', 80);
  disc(lo, 8, 60, 18, 13, '#6b2b20', 48);

  // Sculpted broad shoulders & soot-stained linen shirt (NO floating rectangles!)
  for (let y = 44; y < 64; y++) {
    const t = (y - 44) / 19;
    const hw = Math.round(15 + Math.pow(t, 0.58) * 14);
    for (let dx = -hw; dx <= hw; dx++) {
      let col = '#25262e';
      if (dx < -hw + 2) col = '#6b422a'; // warm forge rim light hugging left shoulder!
      else if (dx < -4) col = '#373a42';
      else if (dx > 8) col = '#1a1a22';
      setPx(lo, 32 + dx, y, col);
    }
  }
  // Collar opening & linen shirt folds
  for (let y = 42; y <= 52; y++) {
    const w = Math.max(2, Math.round(11 - (y - 42) * 0.7));
    for (let dx = -w; dx <= w; dx++) {
      let col = '#474954';
      if (dx < -1) col = '#51565e';
      else if (dx > 2) col = '#373a42';
      setPx(lo, 32 + dx, y, col);
    }
  }
  // Heavy leather smithing apron + iron buckle straps
  for (let y = 48; y < 64; y++) {
    for (let x = 21; x <= 43; x++) {
      let col = x < 31 ? '#755436' : x < 37 ? '#4d3623' : '#3a2819';
      if (x === 21) col = '#99663c'; // warm left forge sheen
      setPx(lo, x, y, col);
    }
  }
  // Left & right apron straps curved smoothly over shoulders
  linePx(lo, 19, 46, 22, 63, '#4d3623', 3);
  linePx(lo, 19, 46, 21, 63, '#755436', 1);
  linePx(lo, 43, 46, 40, 63, '#291c15', 3);
  linePx(lo, 43, 46, 41, 63, '#4d3623', 1);
  // Crisp iron apron buckles
  rect(lo, 19, 50, 4, 3, '#51565e');
  setPx(lo, 20, 51, '#a8b0bd');
  rect(lo, 41, 50, 4, 3, '#474954');
  setPx(lo, 42, 51, '#a8b0bd');

  // Neck with strong shadow under jaw
  for (let y = 34; y <= 45; y++) {
    for (let x = 25; x <= 39; x++) {
      let col = x < 31 ? '#c99672' : x < 36 ? '#94583c' : '#6e3d2b';
      if (y < 38) col = '#6e3d2b';
      setPx(lo, x, y, col);
    }
  }

  // Sculpted ears
  disc(lo, 18.5, 25, 2.2, 3.6, '#94583c');
  setPx(lo, 18, 24, '#c99672');
  disc(lo, 45.5, 25, 2.2, 3.6, '#6e3d2b');

  // Sculpted 3-tone cranium & cheekbones
  for (let y = 10; y <= 38; y++) {
    for (let x = 19; x <= 45; x++) {
      const dx = (x - 32) / 13.0;
      const dy = (y - 23.5) / 14.5;
      if (dx * dx + dy * dy > 1.0) continue;
      let col = '#c99672';
      if (dx < -0.55) col = '#d9a47c';
      else if (dx > 0.35 || dy > 0.55) col = '#94583c';
      if (dx > 0.65) col = '#6e3d2b';
      // Forehead & left cheekbone warm light
      if (x >= 22 && x <= 32 && y >= 15 && y <= 20) col = '#e3bfa1';
      if (x >= 22 && x <= 28 && y >= 24 && y <= 28) col = '#e3bfa1';
      setPx(lo, x, y, col);
    }
  }
  // Soft warm forge rim light along left cheek edge
  for (let y = 20; y <= 31; y++) {
    setPx(lo, 20, y, '#bf6638');
  }
  // Natural soot smudges on right cheek & temple
  disc(lo, 38.5, 26.5, 3.4, 1.8, '#51565e', 95);
  disc(lo, 24.5, 16.5, 3.0, 1.2, '#474954', 90);
  // Subtle forehead worry lines
  linePx(lo, 26, 16, 36, 16, '#94583c', 1);
  linePx(lo, 28, 18, 35, 18, '#94583c', 1);

  // Heavy furrowed brows
  linePx(lo, 21, 20, 29, 21, '#291c15', 2);
  linePx(lo, 22, 20, 28, 20, '#4a3222', 1);
  linePx(lo, 42, 20, 35, 21, '#291c15', 2);
  linePx(lo, 41, 20, 36, 20, '#4a3222', 1);

  // Weary determined eyes with sclera, iris, and subtle glint
  rect(lo, 22, 22, 6, 3, '#3b1919');
  rect(lo, 23, 23, 4, 2, '#dcc8a2');
  rect(lo, 24, 23, 2, 2, '#14121a');
  setPx(lo, 24, 23, '#a8b0bd');
  rect(lo, 36, 22, 6, 3, '#3b1919');
  rect(lo, 37, 23, 4, 2, '#b89c74');
  rect(lo, 38, 23, 2, 2, '#14121a');
  setPx(lo, 38, 23, '#747b82');

  // Strong sculpted smith's nose with bridge highlight
  rect(lo, 30, 21, 4, 8, '#c99672');
  rect(lo, 30, 21, 2, 7, '#e3bfa1');
  rect(lo, 33, 22, 1, 6, '#94583c');
  rect(lo, 29, 28, 6, 2, '#94583c');
  rect(lo, 30, 27, 3, 2, '#e3bfa1');
  setPx(lo, 29, 29, '#6e3d2b');
  setPx(lo, 34, 29, '#6e3d2b');

  // Full sculpted dark-brown hair with natural locks & sheen
  for (let y = 5; y <= 22; y++) {
    for (let x = 17; x <= 47; x++) {
      const inTop = ((x - 32) / 14.5) ** 2 + ((y - 13) / 7.8) ** 2 <= 1;
      const inLeft = x >= 17 && x <= 21 && y >= 13 && y <= 22;
      const inRight = x >= 43 && x <= 47 && y >= 13 && y <= 22;
      if (!inTop && !inLeft && !inRight) continue;
      // Leave forehead face cutout
      if (y > 15 && x > 21 && x < 43) continue;
      let col = '#291c15';
      if (y <= 11 && x < 36) col = '#4a3222';
      if (y >= 8 && y <= 10 && x >= 22 && x <= 32) col = '#78543a';
      if (x > 41 || y > 18) col = '#1a130e';
      setPx(lo, x, y, col);
    }
  }
  setPx(lo, 24, 8, '#997553');
  setPx(lo, 25, 8, '#997553');
  // Natural hair strands over brow
  setPx(lo, 23, 15, '#291c15');
  setPx(lo, 31, 15, '#291c15');
  setPx(lo, 39, 15, '#291c15');

  // Organic layered full blacksmith beard & mustache (soft natural tufts, NO vertical bars!)
  for (let y = 30; y <= 49; y++) {
    const t = (y - 30) / 19;
    const hw = Math.round(13 * Math.sin(Math.min(1, t * 0.72 + 0.35) * Math.PI * 0.85));
    for (let dx = -hw; dx <= hw; dx++) {
      const x = 32 + dx;
      const tuft = Math.sin(dx * 0.95 + y * 0.25);
      let col = '#291c15';
      if (tuft > 0.25 && dx < 6) col = '#4a3222';
      if (tuft > 0.65 && dx < 3 && y < 44) col = '#755436';
      if (tuft > 0.82 && y > 36 && y < 45 && dx > -8 && dx < 4) col = '#8c8478';
      if (dx > 7 || y > 46) col = '#19120d';
      setPx(lo, x, y, col);
    }
  }
  // Curved full mustache & weary lip line
  linePx(lo, 24, 32, 32, 31, '#4a3222', 2);
  linePx(lo, 32, 31, 40, 32, '#291c15', 2);
  linePx(lo, 26, 31, 31, 30, '#78543a', 1);
  rect(lo, 28, 34, 8, 1, '#3b1919');
  // Subtle warm rim glow on left edge of beard
  linePx(lo, 20, 34, 22, 42, '#6b422a', 1);

  savePortrait(scaleNearest(lo, 2), 'portrait_blacksmith');
}

// =========================================================================
// 11. PROJECTILES (20x20, matching proj_fireball.png)
// =========================================================================
// proj_arcane_bolt.png — bright cyan-violet crystalline bolt pointing right
{
  const p = createPng(20, 20);
  // Trailing energy tail
  disc(p, 5, 10, 4, 2.5, '#2d234a', 190);
  linePx(p, 2, 10, 10, 10, '#5e4b8a', 3);
  linePx(p, 4, 10, 11, 10, '#8e82d9', 1);
  // Crystalline faceted diamond bolt
  for (let x = 7; x <= 17; x++) {
    const hw = x < 12 ? Math.round(((x - 7) / 5) * 4) : Math.round(((17 - x) / 5) * 4);
    for (let dy = -hw; dy <= hw; dy++) {
      let col = '#8e82d9';
      if (Math.abs(dy) === hw) col = '#7cf0e4';
      else if (x >= 11 && x <= 14 && Math.abs(dy) <= 1) col = '#d9fff9';
      else if (x > 12) col = '#7cf0e4';
      setPx(p, x, 10 + dy, col);
    }
  }
  setPx(p, 18, 10, '#d9fff9');
  setPx(p, 3, 6, '#8e82d9', 190);
  setPx(p, 6, 15, '#7cf0e4', 180);
  saveSprite(p, 'proj_arcane_bolt');
}

// proj_spirit_shard.png — pale astral-turquoise wispy shard
{
  const p = createPng(20, 20);
  // Ethereal trailing wisps
  linePx(p, 2, 12, 8, 10, '#1b6e78', 2);
  linePx(p, 4, 7, 10, 9, '#5e4b8a', 1);
  disc(p, 10, 10, 4.5, 3.2, '#32b5b8', 190);
  // Curved shard core pointing right
  for (let x = 6; x <= 17; x++) {
    const t = (x - 6) / 11;
    const hw = Math.round(Math.sin(t * Math.PI) * 3.2);
    const cy = 10 - Math.round(Math.sin(t * Math.PI) * 1.2);
    for (let dy = -hw; dy <= hw; dy++) {
      let col = '#32b5b8';
      if (dy === -hw) col = '#8e82d9';
      else if (Math.abs(dy) <= 1 && x >= 9 && x <= 15) col = '#d9fff9';
      else if (dy <= 0) col = '#7cf0e4';
      setPx(p, x, cy + dy, col);
    }
  }
  setPx(p, 18, 10, '#d9fff9');
  setPx(p, 5, 14, '#7cf0e4', 175);
  setPx(p, 8, 5, '#8e82d9', 175);
  saveSprite(p, 'proj_spirit_shard');
}

// =========================================================================
// 12. HELD WEAPONS (matching weapon_staff / weapon_sword conventions)
// =========================================================================
// weapon_wand_spirits.png (28x36, grip pivot ~12,21 matching weapon_staff.png)
{
  const w = createPng(28, 36);
  // Slender dark ashwood wand shaft from (8,33) through (12,21) to (16,10)
  for (let i = 0; i <= 23; i++) {
    const t = i / 23;
    const sx = Math.round(8 + t * 8);
    const sy = 33 - i;
    const isGrip = i >= 9 && i <= 13;
    setPx(w, sx - 1, sy, isGrip ? '#1f1c26' : '#25262e');
    setPx(w, sx, sy, isGrip ? '#4d3623' : '#51565e');
    setPx(w, sx + 1, sy, isGrip ? '#755436' : '#747b82');
  }
  // Silver-iron butt cap & collar
  rect(w, 7, 32, 3, 2, '#747885');
  setPx(w, 8, 32, '#a8b0bd');
  rect(w, 14, 9, 5, 2, '#747885');
  rect(w, 15, 9, 3, 1, '#a8b0bd');
  // Curved silver prongs cradling spirit orb
  linePx(w, 14, 9, 12, 5, '#a8b0bd', 1);
  linePx(w, 19, 9, 21, 5, '#747885', 1);
  // Swirling cyan-violet spirit orb!
  disc(w, 17, 6, 4.2, 4.2, '#5e4b8a');
  disc(w, 17, 5.8, 3.0, 3.0, '#8e82d9');
  disc(w, 16.5, 5.2, 1.8, 1.8, '#7cf0e4');
  setPx(w, 16, 5, '#d9fff9');
  setPx(w, 21, 3, '#7cf0e4');
  setPx(w, 12, 3, '#8e82d9');
  applyOutline(w);
  saveSprite(w, 'weapon_wand_spirits');
}

// weapon_lakiratas_sword.png (32x32, bold jagged crimson-runed greatsword)
{
  const s = createPng(32, 32);
  // Horned obsidian pommel
  rect(s, 3, 27, 4, 3, '#25262e');
  setPx(s, 3, 27, '#b81d31');
  setPx(s, 6, 29, '#747885');
  // Dark wrapped grip (5,26 -> 9,22)
  linePx(s, 5, 26, 9, 22, (t) => (t < 0.5 ? '#291c15' : '#4a3222'), 2);
  setPx(s, 7, 24, '#731424');
  // Wicked winged crossguard
  linePx(s, 5, 17, 15, 27, '#474954', 2);
  linePx(s, 5, 17, 14, 26, '#747885', 1);
  setPx(s, 4, 16, '#a8b0bd');
  setPx(s, 15, 27, '#a8b0bd');
  setPx(s, 10, 22, '#eb3b49');
  // Broad serrated dark-iron blade with glowing crimson rune channel (11,21 -> 26,6)
  for (let i = 0; i <= 16; i++) {
    const bx = 11 + i;
    const by = 21 - i;
    if (i < 15) {
      // Upper-left bright steel cutting edge
      setPx(s, bx - 2, by - 1, i > 11 ? '#d9fff9' : '#a8b0bd');
      setPx(s, bx - 1, by - 1, '#747885');
      // Dark-iron body flanking rune channel
      setPx(s, bx - 1, by, '#25262e');
      setPx(s, bx + 1, by, '#25262e');
      setPx(s, bx + 1, by + 1, '#474954');
      setPx(s, bx + 2, by + 1, '#373a42');
      // Glowing crimson rune fuller
      setPx(s, bx, by, i % 3 === 0 ? '#ff8578' : i % 2 === 0 ? '#eb3b49' : '#b81d31');
    }
    // Jagged sawtooth notches
    if (i === 4 || i === 9 || i === 13) {
      setPx(s, bx - 3, by - 1, '#a8b0bd');
      setPx(s, bx + 2, by + 2, '#747885');
    }
  }
  setPx(s, 27, 5, '#eb3b49');
  setPx(s, 28, 4, '#ff8578');
  applyOutline(s);
  saveSprite(s, 'weapon_lakiratas_sword');
}

console.log('Floor 2 sprites & portrait generated successfully!');
