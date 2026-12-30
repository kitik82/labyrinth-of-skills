import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const OUT_SPRITES = path.resolve('public/assets/sprites');
fs.mkdirSync(OUT_SPRITES, { recursive: true });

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

function linePx(png: PNG, x0: number, y0: number, x1: number, y1: number, hex: string, thickness = 1) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    for (let dy = 0; dy < thickness; dy++) {
      for (let dx = 0; dx < thickness; dx++) setPx(png, x + dx, y + dy, hex);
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

// 1. Goblin Assassin (32x32): crouched dark-cloaked rogue, glowing eyes, twin poisoned dirks
{
  const p = createPng(32, 32);
  // Boots & bent legs
  rect(p, 11, 24, 4, 5, '#1d1b26');
  rect(p, 17, 23, 4, 6, '#1d1b26');
  // Shadow cloak body
  disc(p, 16, 18, 7, 6.5, '#252130');
  rect(p, 10, 14, 12, 10, '#1e1b26');
  rect(p, 11, 15, 4, 7, '#342e42');
  // Tattered crimson scarf / hood trim
  rect(p, 11, 13, 10, 2, '#6e1c2b');
  rect(p, 12, 12, 8, 2, '#8c2437');
  // Hooded head & pointy ears
  disc(p, 16, 9.5, 5.8, 5, '#23202e');
  rect(p, 9, 8, 3, 2, '#3d5932');
  rect(p, 20, 8, 3, 2, '#3d5932');
  rect(p, 12, 7, 8, 5, '#131118');
  // Glowing pale-amber eyes
  rect(p, 13, 9, 2, 1, '#f5cc53');
  rect(p, 17, 9, 2, 1, '#7cf086');
  // Twin curved poisoned dirks
  linePx(p, 6, 20, 11, 16, '#8d93a1');
  setPx(p, 6, 20, '#78e05a');
  setPx(p, 7, 19, '#5db846');
  linePx(p, 21, 17, 27, 13, '#b8c0cc');
  setPx(p, 27, 13, '#78e05a');
  setPx(p, 26, 14, '#5db846');
  applyOutline(p);
  saveSprite(p, 'goblin_assassin');
}

// 2. Hobgoblin Crusher (32x32): hulking armored brute with horned helm & massive warhammer
{
  const p = createPng(32, 32);
  // Heavy iron greaves
  rect(p, 9, 23, 5, 7, '#363945');
  rect(p, 10, 23, 2, 6, '#5e6473');
  rect(p, 18, 23, 5, 7, '#363945');
  rect(p, 19, 23, 2, 6, '#5e6473');
  // Broad plated torso
  disc(p, 16, 17, 8.5, 7, '#424654');
  rect(p, 8, 12, 16, 11, '#363945');
  rect(p, 10, 13, 12, 3, '#616675');
  // Shoulder pauldrons with brass studs
  disc(p, 8, 13, 3.8, 3.2, '#4d5263');
  setPx(p, 7, 12, '#d4932a');
  disc(p, 24, 13, 3.8, 3.2, '#4d5263');
  setPx(p, 24, 12, '#d4932a');
  // Red leather war belt
  rect(p, 9, 20, 14, 3, '#6b1c26');
  rect(p, 14, 20, 4, 3, '#d4932a');
  // Olive-reddish hobgoblin head & iron helm
  disc(p, 16, 8.5, 5, 4.5, '#596b3b');
  rect(p, 11, 4, 10, 4, '#474a57');
  rect(p, 12, 4, 8, 1, '#8d93a1');
  // Short iron horns
  rect(p, 9, 3, 2, 3, '#cbbba0');
  rect(p, 21, 3, 2, 3, '#cbbba0');
  // Glowing fierce eyes & tusks
  rect(p, 13, 8, 2, 1, '#ff6644');
  rect(p, 17, 8, 2, 1, '#ff6644');
  setPx(p, 13, 11, '#efe4cc');
  setPx(p, 18, 11, '#efe4cc');
  // Massive two-handed iron maul/hammer
  linePx(p, 24, 24, 27, 6, '#5c3c28', 2);
  rect(p, 22, 3, 9, 6, '#4c5061');
  rect(p, 23, 4, 7, 2, '#8d93a1');
  rect(p, 22, 8, 9, 1, '#262933');
  applyOutline(p);
  saveSprite(p, 'hobgoblin_crusher');
}

// 3. Goblin Mage (32x32): purple-crimson hooded caster with arcane rune staff
{
  const p = createPng(32, 32);
  // Flowing dark violet robes
  rect(p, 10, 14, 12, 15, '#2b203b');
  rect(p, 11, 14, 5, 14, '#42305c');
  rect(p, 15, 14, 2, 15, '#6e1c2b');
  rect(p, 14, 18, 4, 1, '#d4932a');
  // Hood & olive face
  disc(p, 16, 9, 6, 5.5, '#3b2852');
  rect(p, 14, 2, 4, 3, '#4c346b');
  rect(p, 12, 7, 8, 5, '#191422');
  // Pointy ears poking out of hood
  rect(p, 8, 9, 3, 2, '#4f6e3a');
  rect(p, 21, 9, 3, 2, '#4f6e3a');
  // Glowing violet eyes
  rect(p, 13, 9, 2, 1, '#c98aff');
  rect(p, 17, 9, 2, 1, '#c98aff');
  // Arcane rune staff with floating crystal
  linePx(p, 24, 28, 25, 6, '#5c3c28', 2);
  disc(p, 25.5, 5, 3, 3.2, '#7d4ec7');
  disc(p, 25.5, 4.5, 1.5, 1.6, '#d9b5ff');
  setPx(p, 25, 4, '#ffffff');
  // Left hand crackling rune spark
  disc(p, 8, 17, 2.2, 2.2, '#8f5de0');
  setPx(p, 8, 17, '#e8d1ff');
  applyOutline(p);
  saveSprite(p, 'goblin_mage');
}

// 4. Goblin Lord (64x64 boss): towering warlord in dark crimson plate, horned crown, tattered cape, grand glaive
{
  const p = createPng(64, 64);
  // Flowing crimson warlord cape behind body
  rect(p, 12, 22, 34, 34, '#470d18');
  rect(p, 15, 22, 28, 32, '#6b1424');
  rect(p, 18, 24, 8, 26, '#8c1d30');
  // Tattered bottom edge
  rect(p, 13, 54, 6, 4, '#380912');
  rect(p, 24, 54, 8, 5, '#470d18');
  rect(p, 38, 54, 6, 4, '#380912');

  // Heavy greaves & armored boots
  rect(p, 19, 44, 10, 15, '#2b2e3a');
  rect(p, 21, 44, 3, 13, '#5c6275');
  rect(p, 33, 44, 10, 15, '#2b2e3a');
  rect(p, 35, 44, 3, 13, '#5c6275');
  rect(p, 18, 55, 12, 4, '#1b1d24');
  rect(p, 32, 55, 12, 4, '#1b1d24');

  // Broad black-iron breastplate with gold ribs
  disc(p, 31, 31, 15, 13, '#2f3240');
  rect(p, 17, 21, 28, 23, '#262936');
  rect(p, 20, 23, 22, 16, '#393d4f');
  rect(p, 23, 26, 16, 2, '#d4932a');
  rect(p, 25, 31, 12, 2, '#b87d21');
  rect(p, 27, 36, 8, 2, '#8f6221');
  // Crimson waist tabard
  rect(p, 25, 41, 12, 13, '#8c1d30');
  rect(p, 27, 42, 8, 10, '#b0283f');
  rect(p, 28, 41, 6, 2, '#f5cc53');

  // Massive spiked shoulder pauldrons
  disc(p, 15, 22, 7.5, 6.2, '#3d4154');
  rect(p, 9, 19, 10, 2, '#d4932a');
  linePx(p, 10, 17, 7, 11, '#cbbba0', 2);
  disc(p, 47, 22, 7.5, 6.2, '#3d4154');
  rect(p, 43, 19, 10, 2, '#d4932a');
  linePx(p, 52, 17, 55, 11, '#cbbba0', 2);

  // Head: scarred warlord olive face & horned iron crown
  disc(p, 31, 15, 8.2, 7.2, '#4e5e32');
  disc(p, 30, 14, 6, 5.2, '#62753f');
  // Long battle-scarred ears
  rect(p, 18, 13, 6, 3, '#4e5e32');
  rect(p, 38, 13, 6, 3, '#4e5e32');
  // Jagged iron-and-gold warlord crown
  rect(p, 22, 8, 18, 5, '#3b3f4f');
  rect(p, 23, 9, 16, 2, '#f5cc53');
  rect(p, 23, 5, 3, 4, '#f5cc53');
  rect(p, 30, 3, 3, 6, '#fff2b2');
  rect(p, 36, 5, 3, 4, '#f5cc53');
  // Fierce curved crown horns
  linePx(p, 22, 10, 14, 3, '#d4c9b4', 3);
  linePx(p, 40, 10, 48, 3, '#d4c9b4', 3);
  // Burning crimson eyes & white tusks
  rect(p, 26, 14, 3, 2, '#ff4d4d');
  rect(p, 33, 14, 3, 2, '#ff4d4d');
  setPx(p, 27, 14, '#fff2b2');
  setPx(p, 34, 14, '#fff2b2');
  rect(p, 25, 19, 2, 3, '#efe4cc');
  rect(p, 35, 19, 2, 3, '#efe4cc');

  // Grand warlord glaive held across the right side
  linePx(p, 48, 58, 53, 8, '#4a3020', 3);
  // Golden collar ring
  rect(p, 49, 16, 7, 3, '#f5cc53');
  // Towering curved crimson-edged glaive blade
  for (let i = 0; i < 16; i++) {
    const y = 2 + i;
    const x0 = 51 - Math.round(Math.sin((i / 15) * Math.PI) * 5);
    const w = 4 + Math.round(Math.sin((i / 15) * Math.PI) * 6);
    rect(p, x0, y, w, 1, '#9ea7b8');
    setPx(p, x0, y, '#dce2ea');
    setPx(p, x0 + w - 1, y, '#b82538');
  }
  applyOutline(p);
  saveSprite(p, 'goblin_lord');
}

// 5. Weapon overlay: weapon_lord_glaive (32x32)
{
  const p = createPng(32, 32);
  linePx(p, 5, 27, 22, 10, '#5c3c28', 2);
  rect(p, 19, 9, 4, 4, '#f5cc53');
  linePx(p, 21, 9, 27, 3, '#b8c0cc', 3);
  linePx(p, 22, 10, 28, 4, '#dce2ea', 1);
  setPx(p, 28, 3, '#ff4d4d');
  setPx(p, 27, 5, '#b82538');
  applyOutline(p);
  saveSprite(p, 'weapon_lord_glaive', false);
}

console.log('Floor 3 sprites generated in public/assets/sprites/');
