import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { PALETTE_RGB } from '../src/content/palette.ts';

const OUT_TILES = path.resolve('public/assets/tiles');
const OUT_SPRITES = path.resolve('public/assets/sprites');

fs.mkdirSync(OUT_TILES, { recursive: true });
fs.mkdirSync(OUT_SPRITES, { recursive: true });

if (PALETTE_RGB.length < 40) throw new Error('Palette unexpectedly small');

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function makeHash(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

/** Tileable smooth 2D value noise in [0, 1]. */
function tileNoise(x: number, y: number, period: number, seed: number): number {
  const gx = (x / 32) * period;
  const gy = (y / 32) * period;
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

function createPng(w: number, h: number): PNG {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

function setPx(png: PNG, x: number, y: number, hex: string, a = 255) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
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

function getAlpha(png: PNG, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return 0;
  return png.data[(y * png.width + x) * 4 + 3]!;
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

function save(png: PNG, dir: string, name: string) {
  fs.writeFileSync(path.join(dir, `${name}.png`), PNG.sync.write(png));
}

/**
 * Tileable organic Voronoi flagstone generator — calm, large natural slabs, NO harsh checkerboard!
 */
function genOrganicFlagstones(opts: {
  name: string;
  seed: number;
  points: number;
  mortar: string;
  shades: [string, string, string];
  bevel: string;
  moss?: boolean;
  mossColors?: [string, string, string];
  warren?: boolean;
  crackChance?: number;
}) {
  const p = createPng(32, 32);
  const rnd = makeHash(opts.seed);
  const sites: Array<{ x: number; y: number; shadeIdx: number; lift: number }> = [];
  for (let i = 0; i < opts.points; i++) {
    // Stratified jittered placement for natural slab sizes
    const cols = Math.round(Math.sqrt(opts.points));
    const rows = Math.ceil(opts.points / cols);
    const gx = i % cols;
    const gy = Math.floor(i / cols);
    sites.push({
      x: ((gx + 0.2 + rnd() * 0.6) / cols) * 32,
      y: ((gy + 0.2 + rnd() * 0.6) / rows) * 32,
      shadeIdx: Math.floor(rnd() * 3),
      lift: rnd(),
    });
  }

  const dist2Wrap = (ax: number, ay: number, bx: number, by: number) => {
    let dx = Math.abs(ax - bx);
    let dy = Math.abs(ay - by);
    if (dx > 16) dx = 32 - dx;
    if (dy > 16) dy = 32 - dy;
    return dx * dx + dy * dy;
  };

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      // Subtle domain warp so edges feel hand-hewn
      const wx = x + (tileNoise(x, y, 4, opts.seed + 11) - 0.5) * 1.4;
      const wy = y + (tileNoise(x, y, 4, opts.seed + 29) - 0.5) * 1.4;
      let d1 = Infinity;
      let d2 = Infinity;
      let best = sites[0]!;
      for (const s of sites) {
        const d = Math.sqrt(dist2Wrap(wx, wy, s.x, s.y));
        if (d < d1) {
          d2 = d1;
          d1 = d;
          best = s;
        } else if (d < d2) {
          d2 = d;
        }
      }
      const edge = d2 - d1;
      const n = tileNoise(x, y, 6, opts.seed + 71);
      if (edge < 0.95) {
        setPx(p, x, y, opts.mortar);
        // Subtle moss creeping in mortar seams
        if (opts.moss && opts.mossColors && n > 0.54) {
          setPx(p, x, y, n > 0.7 ? opts.mossColors[2] : n > 0.61 ? opts.mossColors[1] : opts.mossColors[0]);
        }
      } else {
        let col = opts.shades[best.shadeIdx]!;
        // Gentle top-left light bevel inside slab rim
        const nTop = dist2Wrap(wx, wy - 1.1, best.x, best.y);
        const nLeft = dist2Wrap(wx - 1.1, wy, best.x, best.y);
        if (edge < 1.9 && (nTop > d1 * d1 + 1.5 || nLeft > d1 * d1 + 1.5) && n > 0.35) {
          col = opts.bevel;
        } else if (n < 0.24) {
          col = opts.shades[0]!;
        } else if (n > 0.8 && best.lift > 0.35) {
          col = opts.shades[2]!;
        }
        setPx(p, x, y, col);
      }
    }
  }

  // Delicate weathered cracks
  const cracks = (opts.crackChance ?? 0.5) > rnd() ? 1 : 0;
  for (let i = 0; i < cracks; i++) {
    let cx = 6 + Math.floor(rnd() * 20);
    let cy = 6 + Math.floor(rnd() * 20);
    for (let k = 0; k < 5; k++) {
      setPx(p, cx, cy, opts.mortar);
      cx += Math.floor(rnd() * 3) - 1;
      cy += rnd() < 0.6 ? 1 : 0;
    }
  }

  // Organic mossy cushions
  if (opts.moss && opts.mossColors) {
    const patches = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < patches; i++) {
      const mx = 4 + Math.floor(rnd() * 24);
      const my = 4 + Math.floor(rnd() * 24);
      disc(p, mx, my, 2.4 + rnd() * 1.4, 1.8 + rnd(), opts.mossColors[0]);
      disc(p, mx - 0.5, my - 0.5, 1.8, 1.3, opts.mossColors[1]);
      if (rnd() < 0.65) setPx(p, mx - 1, my - 1, opts.mossColors[2]);
    }
  }

  // Tiny earthy pebbles / bone chips for Deep Warrens
  if (opts.warren) {
    for (let i = 0; i < 6; i++) {
      const px = Math.floor(rnd() * 30) + 1;
      const py = Math.floor(rnd() * 30) + 1;
      setPx(p, px, py, rnd() < 0.3 ? '#6b5a46' : '#241a14');
      if (rnd() < 0.4) setPx(p, px + 1, py, '#4c3b2c');
    }
  }

  save(p, OUT_TILES, opts.name);
}

// ---------- CALM DUNGEON FLAGSTONES ----------
for (let i = 0; i < 4; i++) {
  genOrganicFlagstones({
    name: `stone_${i}`,
    seed: 1100 + i * 97,
    points: i % 2 === 0 ? 4 : 5,
    mortar: '#171820',
    shades: ['#22242c', '#292c35', '#30343f'],
    bevel: '#3b3f4c',
    crackChance: 0.45,
  });
  genOrganicFlagstones({
    name: `moss_${i}`,
    seed: 1500 + i * 113,
    points: 4 + (i % 2),
    mortar: '#161a19',
    shades: ['#21252a', '#282d33', '#2f353b'],
    bevel: '#394048',
    moss: true,
    mossColors: ['#243829', '#345235', '#4f7046'],
    crackChance: 0.55,
  });
  genOrganicFlagstones({
    name: `warren_${i}`,
    seed: 1900 + i * 131,
    points: 4,
    mortar: '#1c1410',
    shades: ['#2c211a', '#36281f', '#413125'],
    bevel: '#4e3c2e',
    warren: true,
    crackChance: 0.7,
  });
}

// ---------- CALM VILLAGE COBBLESTONES (4 variants, large warm slabs!) ----------
for (let i = 0; i < 4; i++) {
  genOrganicFlagstones({
    name: `cobble_${i}`,
    seed: 2400 + i * 83,
    points: i === 3 ? 5 : 4,
    mortar: '#27252c',
    shades: ['#37353d', '#3e3c45', '#46434c'],
    bevel: '#545059',
    moss: i === 3,
    mossColors: ['#263a26', '#385233', '#4f6d42'],
    crackChance: 0.25,
  });
}

// ---------- WARM PACKED-EARTH VILLAGE PATH (4 variants, smooth low-contrast) ----------
for (let v = 0; v < 4; v++) {
  const p = createPng(32, 32);
  const rnd = makeHash(2800 + v * 79);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n1 = tileNoise(x, y, 2, 2810 + v * 17);
      const n2 = tileNoise(x, y, 4, 2890 + v * 23);
      const grain = hash2D(x, y, 2930 + v * 31);
      const val = n1 * 0.55 + n2 * 0.35 + grain * 0.1;
      if (val < 0.3) setPx(p, x, y, '#4a3d31');
      else if (val < 0.62) setPx(p, x, y, '#524436');
      else if (val < 0.86) setPx(p, x, y, '#5a4a3b');
      else setPx(p, x, y, '#615040');
    }
  }
  // Tiny subtle smooth pebbles (no blotches)
  const pebbles = 2 + (v % 2);
  for (let i = 0; i < pebbles; i++) {
    const px = 4 + Math.floor(rnd() * 24);
    const py = 4 + Math.floor(rnd() * 24);
    setPx(p, px, py, '#6c655c');
    setPx(p, px + 1, py, '#5d574f');
    setPx(p, px, py + 1, '#3e3328');
  }
  if (v === 2) {
    setPx(p, 8, 19, '#2a3f28');
    setPx(p, 8, 18, '#466139');
  }
  save(p, OUT_TILES, `dirt_path_${v}`);
}

// ---------- PAINTERLY DARK-MEDIEVAL MEADOW GRASS (4 variants) ----------
for (let v = 0; v < 4; v++) {
  const g = createPng(32, 32);
  const rnd = makeHash(3200 + v * 67);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n1 = tileNoise(x, y, 3, 3201 + v * 19);
      const n2 = tileNoise(x, y, 6, 3251 + v * 13);
      const val = n1 * 0.72 + n2 * 0.28;
      if (val < 0.26) setPx(g, x, y, '#1d2b1e');
      else if (val < 0.56) setPx(g, x, y, '#223322');
      else if (val < 0.82) setPx(g, x, y, '#2a3f28');
      else setPx(g, x, y, '#31492c');
    }
  }
  // Curved hand-crafted grass blade tufts
  const tufts = 3 + (v % 2);
  for (let i = 0; i < tufts; i++) {
    const tx = 4 + Math.floor(rnd() * 24);
    const ty = 6 + Math.floor(rnd() * 22);
    // Root shadow
    setPx(g, tx, ty, '#162217');
    setPx(g, tx + 1, ty, '#162217');
    // Left blade
    setPx(g, tx - 1, ty - 1, '#31492c');
    setPx(g, tx - 1, ty - 2, '#4c693e');
    // Center blade
    setPx(g, tx, ty - 1, '#3c5733');
    setPx(g, tx, ty - 2, '#4c693e');
    setPx(g, tx + (rnd() < 0.5 ? 0 : 1), ty - 3, '#5e7b47');
    // Right blade
    setPx(g, tx + 1, ty - 1, '#31492c');
    setPx(g, tx + 2, ty - 2, '#4c693e');
  }
  // Muted wildflowers / clover on variant 2
  if (v === 2) {
    setPx(g, 11, 14, '#c7b88d');
    setPx(g, 12, 14, '#a6966b');
    setPx(g, 23, 21, '#c4a668');
    setPx(g, 22, 22, '#4c693e');
  }
  // Fallen autumn leaves / pebble on variant 3
  if (v === 3) {
    setPx(g, 9, 22, '#6b472d');
    setPx(g, 10, 22, '#825737');
    setPx(g, 21, 10, '#5a554f');
    setPx(g, 22, 10, '#443f3a');
  }
  save(g, OUT_TILES, `grass_${v}`);
}

// ---------- CONTEXTUAL 2.5D DUNGEON WALLS ----------
function genWallFace(name: string, seed: number, variant: 'normal' | 'secret' | 'mural' | 'arrow_slit') {
  const face = createPng(32, 32);
  const rnd = makeHash(seed);
  rect(face, 0, 0, 32, 32, '#16161e');

  // 4 dressed ancient masonry courses
  const brickH = 8;
  for (let row = 0; row < 4; row++) {
    const y0 = row * brickH;
    const offset = row % 2 === 0 ? 0 : 8;
    for (let c = -1; c < 3; c++) {
      const x0 = c * 16 + offset;
      const pick = rnd();
      const body = pick < 0.28 ? '#2b2d36' : pick < 0.72 ? '#353844' : '#3f4352';
      for (let y = y0 + 1; y < y0 + brickH; y++) {
        for (let x = x0 + 1; x < x0 + 16; x++) {
          const wx = ((x % 32) + 32) % 32;
          const n = tileNoise(wx, y, 6, seed + row * 19);
          let col = body;
          if (y === y0 + 1) col = row === 0 ? '#505466' : '#454958';
          else if (y === y0 + brickH - 1) col = '#23252d';
          else if (n < 0.28) col = '#2b2d36';
          else if (n > 0.78) col = '#3f4352';
          setPx(face, wx, y, col);
        }
      }
      // Subtle vertical stone bevel
      const lx = ((x0 + 1) % 32 + 32) % 32;
      for (let y = y0 + 2; y < y0 + brickH - 1; y++) setPx(face, lx, y, '#434756');
    }
  }

  // Top cornice highlight strip
  rect(face, 0, 0, 32, 1, '#585d70');
  // Damp moss drips along bottom base
  for (let x = 0; x < 32; x++) {
    const n = tileNoise(x, 28, 6, seed + 501);
    if (n > 0.56) {
      const drip = 1 + Math.floor((n - 0.56) * 14);
      for (let dy = 0; dy < Math.min(6, drip); dy++) {
        setPx(face, x, 31 - dy, dy < 2 ? '#213524' : '#345235');
      }
    }
  }
  // Soft ambient occlusion strip along bottom seam
  for (let x = 0; x < 32; x++) {
    setPx(face, x, 31, '#14131a');
  }

  if (variant === 'secret') {
    // Displaced dry dusty stone brick cue
    rect(face, 9, 9, 14, 8, '#16161e');
    rect(face, 10, 10, 12, 6, '#484b58');
    rect(face, 10, 10, 12, 1, '#6f7484');
    rect(face, 10, 15, 12, 1, '#272933');
    setPx(face, 9, 12, '#78543a');
    setPx(face, 22, 12, '#78543a');
    setPx(face, 11, 14, '#7d6346');
  } else if (variant === 'arrow_slit') {
    rect(face, 12, 7, 8, 18, '#100f16');
    rect(face, 11, 6, 10, 1, '#272933');
    rect(face, 11, 25, 10, 1, '#585d70');
    rect(face, 14, 9, 4, 14, '#08070c');
    setPx(face, 15, 15, '#a8b0bd');
    setPx(face, 16, 15, '#686d7a');
  } else if (variant === 'mural') {
    rect(face, 4, 3, 24, 24, '#21222c');
    rect(face, 5, 4, 22, 22, '#292044');
    for (let x = 5; x < 27; x++) {
      setPx(face, x, 4, '#a66b24');
      setPx(face, x, 25, '#8c5619');
    }
    for (let y = 4; y < 26; y++) {
      setPx(face, 5, y, '#a66b24');
      setPx(face, 26, y, '#8c5619');
    }
    for (let a = -4; a <= 4; a++) {
      setPx(face, 16 + a, 9, '#d4932a');
      setPx(face, 16 + a, 10, a % 2 === 0 ? '#f5cc53' : '#d4932a');
    }
    rect(face, 14, 11, 4, 4, '#dcc8a2');
    rect(face, 12, 15, 8, 7, '#5e4b8a');
    rect(face, 15, 15, 2, 7, '#d4932a');
    setPx(face, 8, 7, '#7cf0e4');
    setPx(face, 23, 8, '#7cf0e4');
    setPx(face, 9, 20, '#d4932a');
    setPx(face, 22, 19, '#d4932a');
  }

  save(face, OUT_TILES, name);
}

for (let i = 0; i < 4; i++) {
  genWallFace(`wall_face_${i}`, 4000 + i * 71, 'normal');
}
genWallFace('wall_face', 4000, 'normal');
genWallFace('secret_wall_face', 4301, 'secret');
genWallFace('mural_wall_face', 4401, 'mural');
genWallFace('arrow_slit_wall_face', 4501, 'arrow_slit');

// Quiet deep stone interior wall top (edges beveled dynamically by renderer!)
{
  const top = createPng(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 4, 4600);
      setPx(top, x, y, n > 0.62 ? '#181721' : '#13121a');
    }
  }
  save(top, OUT_TILES, 'wall_top_solid');
}

// Legacy caps kept for fallback safety
function genWallCap(name: string) {
  const cap = createPng(32, 16);
  rect(cap, 0, 0, 32, 16, '#13121a');
  rect(cap, 0, 1, 32, 13, '#1f202a');
  rect(cap, 0, 14, 32, 1, '#484c5a');
  rect(cap, 0, 15, 32, 1, '#14131a');
  save(cap, OUT_TILES, name);
}
for (const w of ['wall', 'secret_wall', 'mural_wall', 'arrow_slit_wall']) {
  genWallCap(`${w}_cap`);
}

// ---------- MULTI-TILE MEDIEVAL COTTAGES ----------
for (let v = 0; v < 3; v++) {
  const roof = createPng(32, 32);
  const rnd = makeHash(5000 + v * 97);
  rect(roof, 0, 0, 32, 32, '#381d18');
  // Staggered curved terracotta/dark-shingle courses
  for (let y = 0; y < 32; y += 6) {
    const off = (y / 6) % 2 === 0 ? 0 : 4;
    for (let x = -4; x < 36; x += 8) {
      const r = rnd();
      const base = r < 0.28 ? '#5a3125' : r < 0.72 ? '#6e3d2d' : '#824a36';
      for (let dy = 0; dy < 5; dy++) {
        for (let dx = 1; dx < 7; dx++) {
          const px = ((x + off + dx) % 32 + 32) % 32;
          let col = base;
          if (dy === 0) col = '#8c533e';
          else if (dy === 4) col = '#4a261d';
          setPx(roof, px, y + dy, col);
        }
      }
      // Mossy weathered shingle accent on variant 2
      if (v === 2 && rnd() < 0.22) {
        const mx = ((x + off + 2) % 32 + 32) % 32;
        setPx(roof, mx, y + 3, '#385233');
        setPx(roof, mx + 1, y + 3, '#4f6d42');
      }
    }
    // Soft course shadow line
    rect(roof, 0, y + 5, 32, 1, '#311914');
  }
  save(roof, OUT_TILES, `house_roof_${v}`);
}

{
  // Roof ridge cap
  const ridge = createPng(32, 32);
  rect(ridge, 0, 0, 32, 32, '#5a3125');
  rect(ridge, 0, 0, 32, 4, '#2e1a16');
  rect(ridge, 0, 4, 32, 2, '#995c42');
  rect(ridge, 0, 6, 32, 2, '#3d211b');
  save(ridge, OUT_TILES, 'house_roof_ridge');

  // Roof overhanging eave (32x16) above cottage front facade
  const eave = createPng(32, 16);
  rect(eave, 0, 0, 32, 16, '#311914');
  for (let y = 0; y < 12; y += 4) {
    const off = (y / 4) % 2 === 0 ? 0 : 4;
    for (let x = -4; x < 36; x += 8) {
      rect(eave, x + off + 1, y, 6, 3, y === 0 ? '#824a36' : '#6e3d2d');
      rect(eave, x + off + 1, y, 6, 1, '#995c42');
    }
  }
  // Scalloped dark timber overhang fringe
  for (let x = 0; x < 32; x++) {
    setPx(eave, x, 12, '#3d2b1f');
    setPx(eave, x, 13, '#2e2017');
    setPx(eave, x, 14, x % 4 < 2 ? '#1f1510' : '#3d2b1f');
    setPx(eave, x, 15, '#14121a');
  }
  save(eave, OUT_TILES, 'house_roof_eave');
}

function paintTimberPlasterBase(p: PNG, seed: number) {
  for (let y = 0; y < 26; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 6, seed);
      setPx(p, x, y, n < 0.3 ? '#5c5042' : n < 0.72 ? '#6e6150' : '#7c6e5b');
    }
  }
  // Overhang shadow under roof
  rect(p, 0, 0, 32, 3, '#2e2017');
  rect(p, 0, 3, 32, 2, '#473d32');
  // Oak corner & horizontal framing beams
  rect(p, 0, 0, 3, 26, '#2e2017');
  rect(p, 1, 0, 1, 26, '#3d2b1f');
  rect(p, 29, 0, 3, 26, '#2e2017');
  rect(p, 30, 0, 1, 26, '#3d2b1f');
  rect(p, 0, 22, 32, 4, '#2e2017');
  rect(p, 0, 22, 32, 1, '#4a3526');
  // Solid stone foundation base
  rect(p, 0, 26, 32, 6, '#2a2b33');
  for (let x = 0; x < 32; x += 8) {
    rect(p, x + 1, 27, 6, 4, x % 16 === 0 ? '#3e404a' : '#353740');
    rect(p, x + 1, 27, 6, 1, '#50525e');
  }
  rect(p, 0, 31, 32, 1, '#14121a');
}

{
  // Plain plaster bay with diagonal timber brace
  const pl = createPng(32, 32);
  paintTimberPlasterBase(pl, 5201);
  for (let i = 0; i < 16; i++) {
    setPx(pl, 3 + i, 5 + i, '#2e2017');
    setPx(pl, 4 + i, 5 + i, '#3d2b1f');
  }
  for (let i = 0; i < 16; i++) {
    setPx(pl, 28 - i, 5 + i, '#2e2017');
    setPx(pl, 27 - i, 5 + i, '#3d2b1f');
  }
  rect(pl, 15, 3, 2, 20, '#2e2017');
  save(pl, OUT_TILES, 'house_wall_plaster');

  // Cozy arched leaded cottage window with shutters & warm amber glow
  const win = createPng(32, 32);
  paintTimberPlasterBase(win, 5301);
  // Shutters
  rect(win, 6, 8, 4, 11, '#3d2b1f');
  rect(win, 7, 9, 2, 9, '#573c29');
  rect(win, 22, 8, 4, 11, '#3d2b1f');
  rect(win, 23, 9, 2, 9, '#573c29');
  // Window frame & arch
  rect(win, 10, 7, 12, 13, '#1f1510');
  disc(win, 16, 9, 5, 3, '#1f1510');
  // Warm amber panes
  rect(win, 11, 9, 10, 9, '#e8a236');
  disc(win, 16, 9, 4, 2, '#ffd978');
  rect(win, 12, 10, 8, 6, '#ffd978');
  rect(win, 14, 11, 4, 3, '#fff3bd');
  // Lead muntin cross
  rect(win, 15, 7, 2, 12, '#2e2017');
  rect(win, 11, 13, 10, 1, '#2e2017');
  // Timber sill
  rect(win, 8, 19, 16, 2, '#4a3526');
  rect(win, 8, 21, 16, 1, '#1f1510');
  save(win, OUT_TILES, 'house_wall_window');

  // Sturdy arched oak cottage door with iron hinges & stone step
  const dr = createPng(32, 32);
  paintTimberPlasterBase(dr, 5401);
  rect(dr, 9, 8, 14, 22, '#1f1510');
  disc(dr, 16, 10, 6.5, 4, '#1f1510');
  rect(dr, 11, 10, 10, 20, '#4a3020');
  disc(dr, 16, 11, 4.8, 3, '#573a27');
  // Plank seams
  rect(dr, 14, 9, 1, 21, '#2e1d13');
  rect(dr, 18, 9, 1, 21, '#2e1d13');
  // Iron hinges & ring handle
  rect(dr, 11, 14, 4, 1, '#747885');
  rect(dr, 11, 24, 4, 1, '#747885');
  setPx(dr, 19, 20, '#d4932a');
  setPx(dr, 20, 20, '#f5cc53');
  // Warm sconce lantern beside door
  rect(dr, 24, 12, 3, 4, '#e8a236');
  setPx(dr, 25, 13, '#fff3bd');
  // Stone threshold step
  rect(dr, 8, 29, 16, 3, '#50525e');
  rect(dr, 8, 31, 16, 1, '#14121a');
  save(dr, OUT_TILES, 'house_wall_door');

  // Legacy aliases
  save(win, OUT_TILES, 'house_wall_face');
  const legacyEave = PNG.sync.read(fs.readFileSync(path.join(OUT_TILES, 'house_roof_eave.png')));
  save(legacyEave, OUT_TILES, 'house_wall_cap');
}

// ---------- LUSH VILLAGE NATURE & STREET PROPS ----------
// Dark-medieval oak tree (tree_0, 48x64)
{
  const tr = createPng(48, 64);
  // Gnarled roots & bark trunk
  disc(tr, 24, 57, 7, 3, '#1f1510');
  rect(tr, 20, 38, 8, 19, '#38251a');
  rect(tr, 21, 38, 3, 18, '#523928');
  rect(tr, 25, 40, 2, 16, '#261811');
  // Roots flaring
  rect(tr, 17, 54, 4, 3, '#38251a');
  rect(tr, 27, 54, 4, 3, '#261811');
  // Deep canopy base shadow
  disc(tr, 24, 32, 19, 15, '#152219');
  disc(tr, 15, 29, 11, 10, '#152219');
  disc(tr, 33, 30, 11, 10, '#152219');
  disc(tr, 24, 19, 14, 12, '#152219');
  // Layered scalloped foliage clusters
  const clusters: Array<[number, number, number, number, string]> = [
    [24, 31, 16, 12, '#1f3323'],
    [14, 28, 9, 8, '#1f3323'],
    [34, 29, 9, 8, '#1f3323'],
    [24, 18, 12, 10, '#2d4a2e'],
    [15, 24, 8, 7, '#2d4a2e'],
    [32, 24, 8, 7, '#2d4a2e'],
    [21, 20, 9, 7, '#42633a'],
    [14, 21, 6, 5, '#42633a'],
    [29, 19, 6, 5, '#42633a'],
    // Sunlit upper-left highlights
    [19, 14, 6, 4, '#5f8048'],
    [13, 19, 4, 3, '#5f8048'],
    [25, 13, 4, 3, '#5f8048'],
  ];
  for (const [cx, cy, rx, ry, col] of clusters) {
    disc(tr, cx, cy, rx, ry, col);
  }
  applyOutline(tr, '#111612');
  save(tr, OUT_SPRITES, 'tree_0');
}

// Dark-medieval pine tree (tree_1, 48x64)
{
  const pt = createPng(48, 64);
  rect(pt, 21, 46, 6, 12, '#38251a');
  rect(pt, 22, 46, 2, 11, '#523928');
  // 4 tiered boughs (bottom -> top)
  const tiers = [
    { y: 48, halfW: 18, h: 14 },
    { y: 38, halfW: 15, h: 13 },
    { y: 28, halfW: 12, h: 12 },
    { y: 18, halfW: 8, h: 12 },
  ];
  for (const t of tiers) {
    for (let dy = 0; dy < t.h; dy++) {
      const ratio = 1 - dy / t.h;
      const hw = Math.max(1, Math.round(t.halfW * ratio));
      for (let dx = -hw; dx <= hw; dx++) {
        const px = 24 + dx;
        const py = t.y - dy;
        let col = '#1f3323';
        if (dy < 2) col = '#152219';
        else if (dx < -hw * 0.25 && dy > t.h * 0.35) col = '#42633a';
        else if (dx < 0) col = '#2d4a2e';
        else if (dx > hw * 0.45) col = '#152219';
        if (dx < -hw * 0.5 && dy > t.h * 0.55) col = '#5f8048';
        setPx(pt, px, py, col);
      }
    }
  }
  applyOutline(pt, '#111612');
  save(pt, OUT_SPRITES, 'tree_1');
}

// Leafy bushes (bush_0, bush_1)
for (let v = 0; v < 2; v++) {
  const b = createPng(32, 32);
  disc(b, 16, 24, 11, 4, '#141914', 180); // shadow
  disc(b, 16, 18, 10, 8, '#152219');
  disc(b, 11, 19, 6, 5, '#1f3323');
  disc(b, 21, 19, 6, 5, '#1f3323');
  disc(b, 15, 16, 7, 5, '#2d4a2e');
  disc(b, 13, 14, 4, 3, '#42633a');
  setPx(b, 12, 13, '#5f8048');
  setPx(b, 13, 12, '#5f8048');
  if (v === 1) {
    // Muted red forest berries
    setPx(b, 10, 18, '#a6333f');
    setPx(b, 17, 15, '#c44551');
    setPx(b, 21, 17, '#a6333f');
  }
  applyOutline(b, '#111612');
  save(b, OUT_TILES, `bush_${v}`);
}

// Weathered timber fences (h, v, post)
{
  const fh = createPng(32, 32);
  // Horizontal rails
  rect(fh, 0, 11, 32, 4, '#4a3526');
  rect(fh, 0, 11, 32, 1, '#6e523d');
  rect(fh, 0, 20, 32, 4, '#4a3526');
  rect(fh, 0, 20, 32, 1, '#6e523d');
  // Posts
  rect(fh, 4, 6, 5, 22, '#3d2b1f');
  rect(fh, 5, 6, 2, 21, '#5e4532');
  rect(fh, 23, 6, 5, 22, '#3d2b1f');
  rect(fh, 24, 6, 2, 21, '#5e4532');
  applyOutline(fh, '#14121a');
  save(fh, OUT_TILES, 'fence_h');

  const fv = createPng(32, 32);
  rect(fv, 13, 0, 6, 32, '#3d2b1f');
  rect(fv, 14, 0, 2, 32, '#5e4532');
  rect(fv, 12, 8, 8, 3, '#4a3526');
  rect(fv, 12, 22, 8, 3, '#4a3526');
  applyOutline(fv, '#14121a');
  save(fv, OUT_TILES, 'fence_v');

  const fp = createPng(32, 32);
  rect(fp, 12, 7, 8, 21, '#3d2b1f');
  rect(fp, 13, 7, 3, 20, '#5e4532');
  rect(fp, 11, 6, 10, 2, '#6e523d');
  applyOutline(fp, '#14121a');
  save(fp, OUT_TILES, 'fence_post');
}

// Ornate wrought-iron village lamp post (lantern_0, lantern_1, 32x48)
for (let f = 0; f < 2; f++) {
  const lt = createPng(32, 48);
  // Base & post
  rect(lt, 12, 42, 8, 4, '#2a2b33');
  rect(lt, 14, 10, 4, 34, '#2a2b33');
  rect(lt, 15, 10, 1, 33, '#585d70');
  // Curved bracket arm
  rect(lt, 14, 8, 10, 2, '#2a2b33');
  rect(lt, 22, 9, 2, 4, '#2a2b33');
  // Lantern cage & warm flickering glass
  rect(lt, 19, 13, 8, 2, '#2a2b33');
  rect(lt, 20, 15, 6, 7, f === 0 ? '#e8a236' : '#f5b847');
  rect(lt, 21, 16, 4, 5, '#ffd978');
  setPx(lt, 22 + f, 17, '#fff3bd');
  setPx(lt, 23 - f, 18, '#fff3bd');
  rect(lt, 19, 22, 8, 2, '#2a2b33');
  applyOutline(lt, '#14121a');
  save(lt, OUT_SPRITES, `lantern_${f}`);
}

// ---------- LIFE SPRING SAND & LUMINOUS TURQUOISE WATER ----------
for (let v = 0; v < 2; v++) {
  const s = createPng(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 4, 6100 + v * 41);
      const wave = Math.sin((x + y * 0.4) * 0.25 + v * 2.1) * 0.14;
      const val = n + wave;
      if (val < 0.34) setPx(s, x, y, '#6e573e');
      else if (val < 0.68) setPx(s, x, y, '#8a6f4e');
      else if (val < 0.88) setPx(s, x, y, '#a88960');
      else setPx(s, x, y, '#c4a476');
    }
  }
  save(s, OUT_TILES, `sand_${v}`);
}

for (let f = 0; f < 3; f++) {
  for (const deep of [false, true]) {
    const w = createPng(32, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const caust =
          Math.sin(x * 0.32 + f * 2.1) * 0.5 +
          Math.cos(y * 0.36 - f * 1.6) * 0.5 +
          (tileNoise(x, y, 4, 6400) - 0.5) * 0.9;
        if (deep) {
          if (caust > 0.72) setPx(w, x, y, '#32b5b8');
          else if (caust > 0.3) setPx(w, x, y, '#1b6e78');
          else if (caust > -0.3) setPx(w, x, y, '#144c59');
          else setPx(w, x, y, '#0e333d');
        } else {
          if (caust > 0.82) setPx(w, x, y, '#b2fff5');
          else if (caust > 0.48) setPx(w, x, y, '#7cf0e4');
          else if (caust > 0.1) setPx(w, x, y, '#32b5b8');
          else setPx(w, x, y, '#1b6e78');
        }
      }
    }
    if (deep) {
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2 + f * 0.45;
        setPx(w, Math.round(16 + Math.cos(ang) * 8), Math.round(16 + Math.sin(ang) * 6), '#7cf0e4');
      }
      disc(w, 16, 16, 2, 1.5, '#d9fff9');
    }
    save(w, OUT_TILES, `${deep ? 'water_deep' : 'water_shallow'}_${f}`);
  }
}

// ---------- DOORS, STAIRS, PROPS ----------
function genDoor(name: string, main: string, trim: string, accent: string) {
  const d = createPng(32, 32);
  rect(d, 0, 0, 32, 32, '#23252d');
  // Stone archway
  rect(d, 2, 1, 28, 31, '#3b3e4a');
  rect(d, 4, 3, 24, 29, '#14121a');
  rect(d, 6, 4, 20, 28, main);
  disc(d, 16, 7, 9, 4, main);
  rect(d, 6, 13, 20, 2, trim);
  rect(d, 6, 24, 20, 2, trim);
  rect(d, 11, 5, 1, 27, '#14121a');
  rect(d, 20, 5, 1, 27, '#14121a');
  rect(d, 21, 16, 3, 3, accent);
  save(d, OUT_TILES, name);
}
genDoor('door_wood', '#6e4931', '#3d281a', '#d4932a');
genDoor('door_iron', '#454854', '#6d7280', '#a8b0bd');
genDoor('door_shortcut', '#4a3222', '#6d7280', '#32b5b8');

// Crimson Boss Door
{
  const bd = createPng(32, 32);
  rect(bd, 0, 0, 32, 32, '#1a151c');
  rect(bd, 1, 1, 30, 31, '#47101b');
  rect(bd, 3, 3, 26, 29, '#731424');
  rect(bd, 5, 5, 22, 25, '#a31b2d');
  rect(bd, 15, 3, 2, 29, '#14121a');
  rect(bd, 3, 11, 26, 2, '#300a12');
  rect(bd, 3, 22, 26, 2, '#300a12');
  rect(bd, 8, 14, 3, 5, '#eb3b49');
  rect(bd, 21, 14, 3, 5, '#eb3b49');
  setPx(bd, 9, 16, '#ff8578');
  setPx(bd, 22, 16, '#ff8578');
  rect(bd, 11, 16, 3, 2, '#d4932a');
  rect(bd, 18, 16, 3, 2, '#d4932a');
  save(bd, OUT_TILES, 'door_boss');
}

// Stairs Down
{
  const st = createPng(32, 32);
  rect(st, 0, 0, 32, 32, '#0f0e14');
  rect(st, 2, 2, 28, 28, '#292c35');
  for (let i = 0; i < 6; i++) {
    const y = 4 + i * 4;
    const tone = i < 2 ? '#616675' : i < 4 ? '#454954' : '#2d3038';
    rect(st, 4 + i, y, 24 - i * 2, 3, tone);
    rect(st, 4 + i, y + 3, 24 - i * 2, 1, '#14121a');
  }
  rect(st, 10, 25, 12, 5, '#09080c');
  setPx(st, 16, 27, '#7cf0e4');
  save(st, OUT_TILES, 'stairs_down');
}

// Dramatic mossy rocky cave mouth
{
  const cm = createPng(32, 32);
  rect(cm, 0, 0, 32, 32, '#292c35');
  disc(cm, 16, 18, 15, 14, '#3a3d47');
  disc(cm, 16, 17, 13, 12, '#4b4e5a');
  // Moss on arch top
  disc(cm, 10, 7, 5, 3, '#2d4a2e');
  disc(cm, 22, 8, 5, 3, '#243829');
  disc(cm, 14, 5, 4, 2, '#42633a');
  // Deep cavern arch opening
  for (let y = 8; y < 32; y++) {
    for (let x = 6; x < 26; x++) {
      const dx = (x - 16) / 9.5;
      const dy = (y - 30) / 20;
      if (dx * dx + dy * dy <= 0.85) setPx(cm, x, y, '#09080c');
      else if (dx * dx + dy * dy <= 1.05) setPx(cm, x, y, '#17151f');
    }
  }
  setPx(cm, 15, 22, '#32b5b8');
  setPx(cm, 17, 20, '#7cf0e4');
  save(cm, OUT_TILES, 'cave_mouth');
}

// Detailed medieval stone village well
{
  const wl = createPng(32, 32);
  // Shadow
  disc(wl, 16, 28, 12, 4, '#14121a', 150);
  // Stone masonry ring
  disc(wl, 16, 22, 10, 6, '#3f424e');
  rect(wl, 6, 16, 20, 7, '#4e5260');
  rect(wl, 7, 17, 18, 2, '#626675');
  rect(wl, 12, 17, 1, 6, '#272933');
  rect(wl, 20, 17, 1, 6, '#272933');
  // Water opening
  disc(wl, 16, 16, 8, 3.5, '#17151f');
  disc(wl, 16, 16.5, 6.5, 2.5, '#1b6e78');
  rect(wl, 13, 16, 5, 1, '#7cf0e4');
  // Timber posts & windlass
  rect(wl, 6, 6, 2, 12, '#3d2b1f');
  rect(wl, 24, 6, 2, 12, '#3d2b1f');
  rect(wl, 8, 11, 16, 1, '#6e523d');
  // Shingled little pitched roof
  rect(wl, 3, 4, 26, 5, '#6e3d2d');
  rect(wl, 4, 2, 24, 3, '#824a36');
  rect(wl, 6, 1, 20, 1, '#995c42');
  rect(wl, 3, 8, 26, 1, '#311914');
  applyOutline(wl, '#14121a');
  save(wl, OUT_TILES, 'well');
}

// Pillar & Rubble
{
  const pl = createPng(32, 32);
  rect(pl, 8, 23, 16, 7, '#14121a');
  rect(pl, 9, 4, 14, 24, '#393d4a');
  rect(pl, 10, 4, 4, 24, '#5a5f70');
  rect(pl, 19, 4, 4, 24, '#262933');
  rect(pl, 7, 2, 18, 4, '#505466');
  rect(pl, 7, 25, 18, 4, '#454958');
  applyOutline(pl, '#14121a');
  save(pl, OUT_TILES, 'pillar');

  const rb = createPng(32, 32);
  disc(rb, 16, 24, 11, 4, '#14121a', 150);
  rect(rb, 6, 18, 8, 7, '#4e5260');
  rect(rb, 7, 18, 6, 2, '#6c7080');
  rect(rb, 16, 20, 9, 6, '#393d4a');
  rect(rb, 12, 14, 6, 5, '#4e5260');
  applyOutline(rb, '#14121a');
  save(rb, OUT_TILES, 'rubble');
}

// Pressure plate & Levers
{
  const pp = createPng(32, 32);
  rect(pp, 6, 6, 20, 20, '#14121a');
  rect(pp, 7, 7, 18, 18, '#454958');
  rect(pp, 8, 8, 16, 2, '#686d80');
  rect(pp, 8, 23, 16, 1, '#3b1919');
  setPx(pp, 8, 8, '#994429');
  setPx(pp, 23, 8, '#994429');
  setPx(pp, 8, 23, '#994429');
  setPx(pp, 23, 23, '#994429');
  save(pp, OUT_TILES, 'pressure_plate');

  for (const on of [false, true]) {
    const lv = createPng(32, 32);
    rect(lv, 10, 20, 12, 8, '#14121a');
    rect(lv, 11, 21, 10, 6, '#474954');
    if (on) {
      rect(lv, 18, 10, 3, 12, '#747885');
      rect(lv, 17, 7, 5, 5, '#32b5b8');
    } else {
      rect(lv, 11, 10, 3, 12, '#747885');
      rect(lv, 10, 7, 5, 5, '#eb3b49');
    }
    save(lv, OUT_TILES, on ? 'lever_on' : 'lever_off');
  }
}

// Chests & Crates
{
  for (const open of [false, true]) {
    const ch = createPng(32, 32);
    rect(ch, 6, 12, 20, 16, '#14121a');
    rect(ch, 7, 16, 18, 11, '#4a3222');
    rect(ch, 7, 16, 18, 2, '#d4932a');
    if (open) {
      rect(ch, 7, 8, 18, 7, '#291c15');
      rect(ch, 9, 13, 14, 4, '#f5cc53');
      rect(ch, 13, 14, 6, 2, '#eb3b49');
    } else {
      rect(ch, 7, 11, 18, 6, '#78543a');
      rect(ch, 14, 15, 4, 5, '#d4932a');
      setPx(ch, 15, 17, '#14121a');
    }
    save(ch, OUT_TILES, open ? 'chest_open' : 'chest_closed');
  }

  const cr = createPng(32, 32);
  rect(cr, 6, 8, 20, 20, '#14121a');
  rect(cr, 7, 9, 18, 18, '#6e4d34');
  rect(cr, 7, 9, 18, 3, '#8c6548');
  rect(cr, 9, 12, 14, 12, '#4a3222');
  for (let i = 0; i < 12; i++) setPx(cr, 9 + i, 12 + i, '#6e4d34');
  rect(cr, 7, 16, 18, 2, '#291c15');
  save(cr, OUT_TILES, 'crate');
}

// Stele, Community Board Post & Detailed Training Dummy
{
  const st = createPng(32, 32);
  rect(st, 9, 5, 14, 24, '#14121a');
  rect(st, 10, 6, 12, 22, '#454958');
  rect(st, 11, 6, 10, 2, '#6c7080');
  rect(st, 13, 11, 6, 2, '#32b5b8');
  rect(st, 14, 15, 4, 1, '#7cf0e4');
  rect(st, 13, 18, 6, 1, '#32b5b8');
  save(st, OUT_TILES, 'stele');

  const bp = createPng(32, 32);
  disc(bp, 16, 29, 8, 2.5, '#14121a', 150);
  rect(bp, 14, 18, 4, 12, '#3d2b1f');
  rect(bp, 5, 6, 22, 14, '#2e2017');
  rect(bp, 6, 7, 20, 12, '#573c29');
  // Little roof cap
  rect(bp, 4, 4, 24, 3, '#6e3d2d');
  rect(bp, 5, 4, 22, 1, '#8c533e');
  // Parchment notices
  rect(bp, 8, 9, 6, 7, '#dcc8a2');
  rect(bp, 16, 9, 7, 6, '#c7b085');
  rect(bp, 10, 17, 5, 2, '#b89c74');
  setPx(bp, 10, 10, '#32b5b8');
  setPx(bp, 19, 10, '#b81d31');
  applyOutline(bp, '#14121a');
  save(bp, OUT_TILES, 'board_post');

  const dm = createPng(32, 48);
  rect(dm, 14, 34, 4, 12, '#4a3222');
  rect(dm, 9, 43, 14, 3, '#2e2017');
  rect(dm, 7, 20, 18, 3, '#6e4d34');
  rect(dm, 10, 16, 12, 19, '#a6875f');
  rect(dm, 11, 16, 6, 18, '#c2a478');
  disc(dm, 16, 12, 5, 5, '#c7b085');
  disc(dm, 15, 11, 3, 3, '#dcc8a2');
  // Rope belt
  rect(dm, 10, 29, 12, 2, '#4a3222');
  // Painted target ring
  disc(dm, 16, 23, 3.5, 3.5, '#dcc8a2');
  disc(dm, 16, 23, 2, 2, '#b81d31');
  applyOutline(dm, '#14121a');
  save(dm, OUT_SPRITES, 'dummy');
}

// ---------- TORCH, BLOOD DECALS, WEAPON OVERLAYS ----------
for (let f = 0; f < 2; f++) {
  const t = createPng(32, 32);
  rect(t, 14, 15, 4, 11, '#3d2b1f');
  rect(t, 12, 13, 8, 3, '#474954');
  disc(t, 16, 10 + f * 0.5, 3.5, 4.5, '#d4622a');
  disc(t, 16, 9 + (1 - f) * 0.5, 2.5, 3.5, '#f5b847');
  disc(t, 16, 10, 1.4, 2, '#fff3bd');
  save(t, OUT_SPRITES, `torch_${f}`);
}

for (let v = 1; v <= 3; v++) {
  const b = createPng(32, 32);
  const rnd = makeHash(3000 + v * 111);
  for (let i = 0; i < 12 + v * 5; i++) {
    const x = 16 + Math.round((rnd() - 0.5) * 20);
    const y = 16 + Math.round((rnd() - 0.5) * 16);
    setPx(b, x, y, rnd() < 0.35 ? '#a31b2d' : '#631120', 200);
    if (rnd() < 0.5) setPx(b, x + 1, y, '#300a12', 170);
  }
  save(b, OUT_SPRITES, `blood_${v}`);
}

// Hero weapon overlays
{
  const s = createPng(24, 24);
  for (let i = 0; i < 12; i++) {
    setPx(s, 7 + i, 16 - i, '#a8b0bd');
    setPx(s, 8 + i, 16 - i, i % 3 === 0 ? '#994429' : '#747885');
    setPx(s, 7 + i, 15 - i, '#14121a');
  }
  rect(s, 4, 15, 6, 2, '#d4932a');
  rect(s, 3, 18, 4, 3, '#4a3222');
  save(s, OUT_SPRITES, 'weapon_sword');
}
{
  const sh = createPng(24, 24);
  rect(sh, 5, 3, 14, 18, '#14121a');
  rect(sh, 6, 4, 12, 16, '#474954');
  rect(sh, 7, 5, 10, 14, '#747885');
  rect(sh, 11, 4, 2, 16, '#d4932a');
  rect(sh, 6, 10, 12, 2, '#d4932a');
  rect(sh, 10, 9, 4, 4, '#f5cc53');
  save(sh, OUT_SPRITES, 'weapon_shield');
}
{
  const bw = createPng(24, 24);
  for (let i = -7; i <= 7; i++) {
    const x = 14 - Math.round((i * i) / 8);
    setPx(bw, x, 12 + i, '#78543a');
    setPx(bw, x - 1, 12 + i, '#14121a');
    setPx(bw, 14, 12 + i, '#dcc8a2');
  }
  save(bw, OUT_SPRITES, 'weapon_bow');
}
{
  const st = createPng(24, 24);
  for (let i = 0; i < 16; i++) {
    setPx(st, 6 + Math.round(i * 0.6), 20 - i, '#4a3222');
    setPx(st, 7 + Math.round(i * 0.6), 20 - i, '#78543a');
  }
  rect(st, 14, 2, 6, 6, '#eb3b49');
  rect(st, 15, 3, 4, 4, '#f5cc53');
  setPx(st, 16, 4, '#fff2b2');
  save(st, OUT_SPRITES, 'weapon_staff');
}
for (const [name, tip] of [
  ['proj_arrow_reg', '#a8b0bd'],
  ['proj_arrow_poison', '#5d9e3e'],
  ['proj_arrow_para', '#f5cc53'],
] as const) {
  const a = createPng(16, 16);
  rect(a, 2, 7, 11, 2, '#b89c74');
  rect(a, 11, 6, 4, 4, tip);
  setPx(a, 15, 7, tip);
  setPx(a, 15, 8, tip);
  rect(a, 1, 5, 3, 2, '#dcc8a2');
  rect(a, 1, 9, 3, 2, '#dcc8a2');
  save(a, OUT_SPRITES, name);
}
{
  const fb = createPng(20, 20);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      const d = Math.hypot(x - 10, y - 10);
      if (d < 3.2) setPx(fb, x, y, '#fff2b2');
      else if (d < 5.5) setPx(fb, x, y, '#f5cc53');
      else if (d < 7.8) setPx(fb, x, y, '#eb3b49');
      else if (d < 9.2) setPx(fb, x, y, '#731424', 200);
    }
  }
  save(fb, OUT_SPRITES, 'proj_fireball');
}

console.log('Cohesive dark-medieval tileset & sprites generated in public/assets/');
