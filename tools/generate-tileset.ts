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

// Floor Traps (32x32 transparent overlays over dungeon floor tiles)
{
  // 1. Recessed Spike Trap (unarmed dark iron grate with spike holes & metallic bevels)
  const spOff = createPng(32, 32);
  rect(spOff, 5, 5, 22, 22, '#242730');
  // Outer bevel frame
  rect(spOff, 5, 5, 22, 1, '#585d70');
  rect(spOff, 5, 5, 1, 22, '#4a4e5e');
  rect(spOff, 5, 26, 22, 1, '#14121a');
  rect(spOff, 26, 5, 1, 22, '#14121a');
  // Recessed inner plate
  rect(spOff, 7, 7, 18, 18, '#303440');
  rect(spOff, 7, 7, 18, 1, '#171820');
  rect(spOff, 7, 7, 1, 18, '#171820');
  // 3x3 dark spike aperture holes with subtle iron rim + recessed tip glints
  const holes = [10, 16, 22];
  for (const hy of holes) {
    for (const hx of holes) {
      disc(spOff, hx, hy, 2.0, 2.0, '#0c0b10');
      setPx(spOff, hx - 1, hy - 1, '#1d1f28');
      setPx(spOff, hx, hy + 2, '#4e5262');
      setPx(spOff, hx, hy, '#5e6473');
    }
  }
  // Corner iron rivets
  for (const [rx, ry] of [[6, 6], [25, 6], [6, 25], [25, 25]] as const) {
    setPx(spOff, rx, ry, '#747885');
  }
  applyOutline(spOff, '#14121a');
  save(spOff, OUT_TILES, 'spike_trap');

  // 2. Armed Spike Trap (sharp protruding iron floor spears with steel edges & crimson tips)
  const spOn = createPng(32, 32);
  // Same base grate slightly darker in shadow under spikes
  rect(spOn, 5, 6, 22, 21, '#22242d');
  rect(spOn, 5, 6, 22, 1, '#585d70');
  rect(spOn, 5, 6, 1, 21, '#4a4e5e');
  rect(spOn, 5, 26, 22, 1, '#14121a');
  rect(spOn, 26, 6, 1, 21, '#14121a');
  rect(spOn, 7, 8, 18, 17, '#2c303b');
  rect(spOn, 7, 8, 18, 1, '#171820');
  // Recessed unused corner sockets so grid reads cleanly
  for (const [hx, hy] of [[10, 11], [22, 11], [10, 22], [22, 22], [16, 17]] as const) {
    disc(spOn, hx, hy, 1.8, 1.5, '#0c0b10');
  }
  // Tapered vertical iron spear helper with crisp triangular steel silhouette
  const drawSpike = (bx: number, by: number, h: number) => {
    rect(spOn, bx - 2, by - 1, 5, 2, '#0c0b10');
    for (let i = 0; i < h; i++) {
      const t = i / (h - 1);
      const sy = by - i;
      const halfW = t < 0.25 ? 2 : t < 0.65 ? 1 : 0;
      setPx(spOn, bx - halfW - 1, sy, '#14121a');
      setPx(spOn, bx + halfW + 1, sy, '#14121a');
      for (let dx = -halfW; dx <= halfW; dx++) {
        let col = '#6d7280';
        if (dx < 0) col = '#dce2ea';
        else if (dx === 0 && halfW > 0) col = '#a8b0bd';
        else if (dx > 0) col = '#3c404e';
        else col = '#c7cdd6';
        if (i === h - 1) col = '#eb3b49';
        else if (i === h - 2 && dx <= 0) col = '#9e1c2e';
        setPx(spOn, bx + dx, sy, col);
      }
    }
    setPx(spOn, bx, by - h, '#14121a');
  };
  // Back row spikes (spaced cleanly across iron plate)
  drawSpike(10, 14, 9);
  drawSpike(16, 13, 10);
  drawSpike(22, 14, 9);
  // Front row spikes (staggered between back row with clear dark silhouette)
  drawSpike(11, 24, 9);
  drawSpike(21, 24, 9);
  drawSpike(16, 25, 10);
  applyOutline(spOn, '#14121a');
  save(spOn, OUT_TILES, 'spike_trap_armed');

  // 3. Poison Vent (corroded bronze/slate vent grate with glowing toxic green fissures)
  const pv = createPng(32, 32);
  disc(pv, 16, 16, 11.5, 10.5, '#2b2e33');
  disc(pv, 16, 16, 10, 9, '#444640');
  // Corroded bronze rim highlights & verdigris speckles
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(ang) * 9.8);
    const ry = Math.round(16 + Math.sin(ang) * 8.8);
    setPx(pv, rx, ry, Math.sin(ang) < 0 ? '#6e5e46' : '#262928');
  }
  // Dark sunken grate cavity
  disc(pv, 16, 16, 7.6, 6.8, '#0c120d');
  // Glowing toxic green fissures underneath the bars
  disc(pv, 16, 16, 6.2, 5.2, '#2d6b24');
  disc(pv, 15.5, 16.5, 4.6, 3.8, '#4ea836');
  disc(pv, 15, 15.5, 2.4, 2.0, '#86e05e');
  setPx(pv, 19, 17, '#86e05e');
  setPx(pv, 13, 18, '#86e05e');
  // Crossed corroded iron grate slats
  for (const gy of [12, 16, 20]) {
    rect(pv, 9, gy, 14, 2, '#3a3d38');
    rect(pv, 10, gy, 12, 1, '#5c6157');
  }
  rect(pv, 15, 10, 2, 12, '#353833');
  setPx(pv, 15, 11, '#5c6157');
  // Verdigris patina accents on rim
  setPx(pv, 8, 12, '#4ea836');
  setPx(pv, 23, 20, '#4ea836');
  setPx(pv, 11, 23, '#3c6e46');
  setPx(pv, 21, 9, '#5e8c56');
  // Rivets around ring
  for (const [rx, ry] of [[16, 7], [16, 25], [7, 16], [25, 16]] as const) {
    setPx(pv, rx, ry, '#8c7654');
  }
  applyOutline(pv, '#14121a');
  save(pv, OUT_TILES, 'poison_vent');

  // 4. Flame Jet (charred iron circular/slotted nozzle with glowing orange/amber embers)
  const fj = createPng(32, 32);
  // Subtle scorch halo on stone edge
  disc(fj, 16, 16, 12.2, 11.2, '#1a1414', 170);
  // Charred iron casing
  disc(fj, 16, 16, 10, 9.2, '#232024');
  disc(fj, 16, 15.5, 8.6, 7.8, '#363238');
  // Metallic bevel rim
  for (let i = 0; i < 32; i++) {
    const ang = (i / 32) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(ang) * 8.4);
    const ry = Math.round(15.5 + Math.sin(ang) * 7.6);
    setPx(fj, rx, ry, Math.sin(ang) < -0.1 ? '#5c5863' : '#1b181d');
  }
  // Glowing slotted central nozzle opening
  disc(fj, 16, 15.5, 5.2, 4.4, '#140c0a');
  rect(fj, 12, 13, 8, 5, '#4f1810');
  rect(fj, 13, 14, 6, 3, '#d4622a');
  rect(fj, 14, 14, 4, 2, '#f5cc53');
  setPx(fj, 15, 15, '#fff2b2');
  setPx(fj, 16, 15, '#fff2b2');
  // Radial heat slots
  for (const [sx, sy] of [[16, 9], [16, 22], [9, 15], [22, 15]] as const) {
    rect(fj, sx - 1, sy, 3, 2, '#2a0f0c');
    setPx(fj, sx, sy, '#d4622a');
  }
  setPx(fj, 11, 11, '#d4622a');
  setPx(fj, 21, 11, '#f5cc53');
  setPx(fj, 11, 20, '#994429');
  setPx(fj, 20, 20, '#d4622a');
  applyOutline(fj, '#14121a');
  save(fj, OUT_TILES, 'flame_jet');

  // 5. Snare Trap (open serrated iron bear-trap jaws + springs + central trigger pan)
  const sn = createPng(32, 32);
  // Flat tension springs extending left and right
  rect(sn, 2, 14, 6, 4, '#3c404c');
  rect(sn, 3, 14, 4, 1, '#747885');
  rect(sn, 24, 14, 6, 4, '#3c404c');
  rect(sn, 25, 14, 4, 1, '#747885');
  // Cross brace underneath trigger pan
  rect(sn, 7, 15, 18, 2, '#3c404c');
  rect(sn, 15, 8, 2, 16, '#303440');
  // Circular trigger pan in center
  disc(sn, 16, 16, 4.2, 3.8, '#2b2d36');
  disc(sn, 16, 15.8, 3.2, 2.8, '#585d70');
  setPx(sn, 15, 15, '#8d93a1');
  setPx(sn, 16, 16, '#303440');
  // Open circular serrated steel jaws
  for (let i = 0; i < 40; i++) {
    const ang = (i / 40) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(ang) * 9.5);
    const ry = Math.round(16 + Math.sin(ang) * 8.5);
    const col = Math.sin(ang) < 0 ? '#747885' : '#4a4e5c';
    setPx(sn, rx, ry, col);
    setPx(sn, Math.round(16 + Math.cos(ang) * 10.3), Math.round(16 + Math.sin(ang) * 9.3), '#303440');
  }
  // Sharp inward-facing iron teeth along top & bottom jaw arcs
  const teeth: Array<[number, number, number, number]> = [
    [10, 10, 1, 1], [13, 8, 0, 1], [16, 8, 0, 2], [19, 8, 0, 1], [22, 10, -1, 1],
    [10, 22, 1, -1], [13, 24, 0, -1], [16, 24, 0, -2], [19, 24, 0, -1], [22, 22, -1, -1],
  ];
  for (const [tx, ty, dx, dy] of teeth) {
    setPx(sn, tx, ty, '#a8b0bd');
    setPx(sn, tx + dx, ty + dy, '#dce2ea');
    setPx(sn, tx + dx, ty, '#6d7280');
  }
  // Jaw pivot hinges at left & right
  rect(sn, 6, 14, 3, 4, '#5e6473');
  rect(sn, 23, 14, 3, 4, '#5e6473');
  setPx(sn, 7, 15, '#c7cdd6');
  setPx(sn, 24, 15, '#c7cdd6');
  applyOutline(sn, '#14121a');
  save(sn, OUT_TILES, 'snare_trap');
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

// Hero weapon & shield overlays (crisp 1:1 logical pixel scale matching hero_body 32x48)
function drawLinePx(png: PNG, x0: number, y0: number, x1: number, y1: number, colorFn: (t: number, x: number, y: number) => string, width = 1) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    for (let dy = 0; dy < width; dy++) {
      for (let dx = 0; dx < width; dx++) {
        setPx(png, x + dx, y + dy, colorFn(t, x + dx, y + dy));
      }
    }
  }
}

// Rusty Sword (28x28, grip pivot 7,21)
{
  const s = createPng(28, 28);
  // Pommel (connected to grip)
  rect(s, 3, 24, 3, 2, '#b07b26');
  rect(s, 4, 23, 2, 2, '#d4932a');
  setPx(s, 3, 24, '#f5cc53');
  // Leather grip (5,22 -> 7,20)
  drawLinePx(s, 5, 22, 8, 19, (t) => (t < 0.5 ? '#4a3222' : '#6b472d'), 2);
  setPx(s, 6, 21, '#7d5438');
  setPx(s, 7, 20, '#3a2518');
  // Angled brass crossguard (perpendicular to blade)
  drawLinePx(s, 5, 16, 12, 23, (t) => (t > 0.25 && t < 0.75 ? '#f5cc53' : '#c98828'), 1);
  drawLinePx(s, 6, 16, 12, 22, (t) => (t < 0.3 ? '#d4932a' : '#8f5e16'), 1);
  // Tapered steel blade (9,19 -> 23,5) with subtle weathered rust
  for (let i = 0; i <= 14; i++) {
    const bx = 9 + i;
    const by = 19 - i;
    // Upper-left bright cutting edge
    if (i < 13) setPx(s, bx - 1, by - 1, i > 9 ? '#dce2ea' : '#c7cdd6');
    // Core ridge
    setPx(s, bx, by, i > 10 ? '#c7cdd6' : '#9aa2b0');
    // Lower-right shaded bevel
    if (i < 12) setPx(s, bx + 1, by + 1, '#5e6473');
    // Fill diagonal gaps for solid blade silhouette
    if (i < 13) {
      setPx(s, bx, by - 1, i > 9 ? '#c7cdd6' : '#a8b0bd');
      setPx(s, bx + 1, by, '#747885');
    }
  }
  // Organic weathered rust streaks (instead of uniform dots)
  setPx(s, 11, 18, '#8c3c24');
  setPx(s, 12, 17, '#73311e');
  setPx(s, 12, 18, '#994429');
  setPx(s, 17, 12, '#8c3c24');
  setPx(s, 18, 12, '#73311e');
  setPx(s, 19, 10, '#73311e');
  // Crisp sharp point
  setPx(s, 23, 5, '#dce2ea');
  setPx(s, 24, 4, '#fff4e0');
  applyOutline(s, '#14121a');
  save(s, OUT_SPRITES, 'weapon_sword');
}

// Old Dagger (24x24, grip pivot 7,17)
{
  const dg = createPng(24, 24);
  // Compact pommel & leather grip
  rect(dg, 4, 19, 2, 2, '#6d7280');
  setPx(dg, 4, 19, '#a8b0bd');
  drawLinePx(dg, 5, 18, 8, 15, () => '#5c3b25', 2);
  setPx(dg, 6, 17, '#7d5438');
  // Slim iron guard
  drawLinePx(dg, 5, 13, 11, 19, (t) => (t > 0.3 && t < 0.7 ? '#8d93a1' : '#5e6473'), 1);
  // Short tapered blade (9,15 -> 17,7)
  for (let i = 0; i <= 8; i++) {
    const bx = 9 + i;
    const by = 15 - i;
    if (i < 7) setPx(dg, bx - 1, by - 1, '#c7cdd6');
    setPx(dg, bx, by, i === 3 ? '#8c3c24' : '#9aa2b0');
    if (i < 6) setPx(dg, bx + 1, by + 1, '#5e6473');
    if (i < 7) {
      setPx(dg, bx, by - 1, '#a8b0bd');
      setPx(dg, bx + 1, by, '#747885');
    }
  }
  setPx(dg, 17, 7, '#dce2ea');
  setPx(dg, 18, 6, '#fff4e0');
  applyOutline(dg, '#14121a');
  save(dg, OUT_SPRITES, 'weapon_dagger');
}

// Iron Spear (36x36, grip pivot 14,22)
{
  const sp = createPng(36, 36);
  // Smooth continuous wooden shaft from (4,32) to (24,12)
  for (let i = 0; i <= 20; i++) {
    const sx = 4 + i;
    const sy = 32 - i;
    const inGrip = i >= 9 && i <= 12;
    setPx(sp, sx, sy, inGrip ? '#4a3222' : '#6e4931');
    setPx(sp, sx, sy - 1, inGrip ? '#7d5438' : '#8c6244');
    setPx(sp, sx + 1, sy, inGrip ? '#3a2518' : '#593a24');
  }
  // Iron butt ferrule
  rect(sp, 3, 32, 2, 2, '#5e6473');
  setPx(sp, 3, 32, '#8d93a1');
  // Forged iron socket & collar
  rect(sp, 23, 10, 3, 3, '#5e6473');
  setPx(sp, 24, 10, '#a8b0bd');
  setPx(sp, 22, 10, '#8d93a1');
  setPx(sp, 26, 13, '#474954');
  // Sleek leaf-shaped steel spearhead (25,11 -> 33,3)
  for (let i = 0; i <= 8; i++) {
    const hx = 25 + i;
    const hy = 11 - i;
    if (i <= 1) {
      setPx(sp, hx - 1, hy - 1, '#c7cdd6');
      setPx(sp, hx, hy - 1, '#a8b0bd');
      setPx(sp, hx, hy, '#8d93a1');
      setPx(sp, hx + 1, hy, '#5e6473');
    } else if (i <= 4) {
      setPx(sp, hx - 1, hy - 2, '#dce2ea');
      setPx(sp, hx - 1, hy - 1, '#c7cdd6');
      setPx(sp, hx, hy - 1, '#a8b0bd');
      setPx(sp, hx, hy, '#8d93a1');
      setPx(sp, hx + 1, hy, '#747885');
      setPx(sp, hx + 1, hy + 1, '#5e6473');
    } else if (i <= 6) {
      setPx(sp, hx - 1, hy - 1, '#dce2ea');
      setPx(sp, hx, hy - 1, '#c7cdd6');
      setPx(sp, hx, hy, '#a8b0bd');
      setPx(sp, hx + 1, hy, '#6d7280');
    } else if (i === 7) {
      setPx(sp, hx, hy - 1, '#dce2ea');
      setPx(sp, hx, hy, '#c7cdd6');
    } else {
      setPx(sp, hx, hy, '#fff4e0');
    }
  }
  applyOutline(sp, '#14121a');
  save(sp, OUT_SPRITES, 'weapon_spear');
}

// Crude Bow (24x28, RIGHT-facing! grip pivot 15,14, string on left at x=8)
{
  const bw = createPng(24, 28);
  // Taut pale bowstring vertically on LEFT (x=8, y=4..23)
  for (let y = 4; y <= 23; y++) {
    setPx(bw, 8, y, y % 3 === 0 ? '#b89c74' : '#dcc8a2');
  }
  // Curved wooden limbs bending RIGHT (belly at x=15..16, tips back-left at x=8)
  for (let dy = -10; dy <= 10; dy++) {
    const x = Math.round(15 - (dy * dy) / 14.5);
    const y = 14 + dy;
    const isGrip = Math.abs(dy) <= 2;
    setPx(bw, x - 1, y, isGrip ? '#3a2518' : '#593a24');
    setPx(bw, x, y, isGrip ? '#4a3222' : '#78543a');
    setPx(bw, x + 1, y, isGrip ? '#6e4931' : '#8c6244');
  }
  // Tip horn caps tying string at top/bottom
  rect(bw, 7, 3, 2, 2, '#b89c74');
  rect(bw, 7, 23, 2, 2, '#b89c74');
  // Subtle leather wrap bindings on grip
  setPx(bw, 15, 12, '#8c6244');
  setPx(bw, 15, 14, '#dcc8a2');
  setPx(bw, 15, 16, '#8c6244');
  applyOutline(bw, '#14121a');
  save(bw, OUT_SPRITES, 'weapon_bow');
}

// Staff of Flame (28x36, grip pivot 12,21)
{
  const st = createPng(28, 36);
  // Gnarled wooden shaft from (8,33) through (12,21) to (17,9)
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const sx = Math.round(8 + t * 9 + Math.sin(t * Math.PI * 1.4) * 0.8);
    const sy = 33 - i;
    const isGrip = i >= 10 && i <= 14;
    setPx(st, sx - 1, sy, isGrip ? '#3a2518' : '#4a3222');
    setPx(st, sx, sy, isGrip ? '#5c3b25' : '#6e4931');
    setPx(st, sx + 1, sy, isGrip ? '#7d5438' : '#8c6244');
  }
  // Iron ferrule at bottom
  rect(st, 7, 32, 3, 2, '#5e6473');
  setPx(st, 8, 32, '#8d93a1');
  // Iron prong cradle holding the flame crystal
  setPx(st, 15, 10, '#5e6473');
  setPx(st, 14, 8, '#747885');
  setPx(st, 14, 7, '#a8b0bd');
  setPx(st, 19, 10, '#5e6473');
  setPx(st, 21, 8, '#747885');
  setPx(st, 21, 7, '#a8b0bd');
  rect(st, 15, 9, 5, 2, '#474954');
  // Faceted flame crystal gem
  setPx(st, 18, 2, '#fff2b2');
  rect(st, 17, 3, 3, 2, '#f5cc53');
  rect(st, 16, 5, 5, 3, '#eb3b49');
  setPx(st, 17, 5, '#f5cc53');
  setPx(st, 18, 4, '#fff2b2');
  setPx(st, 16, 7, '#a31b2d');
  setPx(st, 20, 7, '#731424');
  setPx(st, 17, 8, '#731424');
  setPx(st, 18, 8, '#a31b2d');
  setPx(st, 19, 8, '#731424');
  applyOutline(st, '#14121a');
  save(st, OUT_SPRITES, 'weapon_staff');
}

// Heavy Tower Shield (24x28, grip pivot 12,14) — also saved as weapon_shield fallback
{
  const sh = createPng(24, 28);
  // Dark steel rectangular plate with chamfered bottom corners
  rect(sh, 4, 2, 16, 22, '#474954');
  rect(sh, 5, 24, 14, 2, '#3b3e4a');
  // Inner face shading
  rect(sh, 6, 4, 12, 19, '#5e6473');
  rect(sh, 6, 4, 5, 18, '#747885');
  // Beveled top-left rim highlight
  rect(sh, 4, 2, 16, 1, '#a8b0bd');
  rect(sh, 4, 2, 1, 21, '#8d93a1');
  // Bottom-right rim shadow
  rect(sh, 19, 3, 1, 21, '#2b2e38');
  rect(sh, 6, 25, 12, 1, '#252730');
  // Ornate brass cross
  rect(sh, 11, 4, 2, 20, '#d4932a');
  rect(sh, 11, 4, 1, 19, '#f5cc53');
  rect(sh, 5, 12, 14, 2, '#d4932a');
  rect(sh, 5, 12, 13, 1, '#f5cc53');
  // Central boss
  rect(sh, 10, 11, 4, 4, '#b07b26');
  rect(sh, 11, 11, 2, 3, '#f5cc53');
  setPx(sh, 11, 11, '#fff2b2');
  // Corner iron rivets
  setPx(sh, 6, 5, '#c7cdd6');
  setPx(sh, 17, 5, '#a8b0bd');
  setPx(sh, 6, 22, '#a8b0bd');
  setPx(sh, 17, 22, '#8d93a1');
  applyOutline(sh, '#14121a');
  save(sh, OUT_SPRITES, 'weapon_shield_tower');
  save(sh, OUT_SPRITES, 'weapon_shield');
}

// Wooden Shield (22x22, grip pivot 11,11)
{
  const ws = createPng(22, 22);
  // Round iron outer rim
  disc(ws, 10.5, 10.5, 8.6, 8.6, '#5e6473');
  disc(ws, 10, 10, 8.0, 8.0, '#747885');
  // Vertical oak planks
  for (let y = 3; y <= 18; y++) {
    for (let x = 3; x <= 18; x++) {
      const dist = Math.hypot(x - 10.5, y - 10.5);
      if (dist <= 6.8) {
        const seam = x === 7 || x === 11 || x === 15;
        const plankCol = seam ? '#2e1d13' : x < 7 ? '#7d5438' : x < 11 ? '#6e4931' : x < 15 ? '#5c3b25' : '#4a3222';
        setPx(ws, x, y, plankCol);
      } else if (dist <= 7.8) {
        setPx(ws, x, y, x + y < 20 ? '#8d93a1' : '#474954');
      }
    }
  }
  // Central iron boss
  disc(ws, 10.5, 10.5, 2.5, 2.5, '#5e6473');
  disc(ws, 10.2, 10.2, 1.8, 1.8, '#a8b0bd');
  setPx(ws, 10, 9, '#fff4e0');
  // Rim rivets
  setPx(ws, 10, 3, '#c7cdd6');
  setPx(ws, 10, 18, '#8d93a1');
  setPx(ws, 3, 10, '#c7cdd6');
  setPx(ws, 18, 10, '#8d93a1');
  applyOutline(ws, '#14121a');
  save(ws, OUT_SPRITES, 'weapon_shield_wood');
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

// =========================================================================
// FLOOR 2 TILES: Ochre Mines, Bone Ash, Sepulcher Crypt, Obsidian & Props
// =========================================================================

// ---------- 1. MINE FLOOR (4 variants: warm ochre-brown rock slabs + iron seams/pebbles) ----------
for (let i = 0; i < 4; i++) {
  const p = createPng(32, 32);
  const rnd = makeHash(7100 + i * 107);
  const sites: Array<{ x: number; y: number; shadeIdx: number; lift: number }> = [];
  const points = i % 2 === 0 ? 4 : 5;
  const cols = Math.round(Math.sqrt(points));
  const rows = Math.ceil(points / cols);
  for (let k = 0; k < points; k++) {
    const gx = k % cols;
    const gy = Math.floor(k / cols);
    sites.push({
      x: ((gx + 0.18 + rnd() * 0.64) / cols) * 32,
      y: ((gy + 0.18 + rnd() * 0.64) / rows) * 32,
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
  const shades = ['#3a2819', '#4d3623', '#5c412b'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const wx = x + (tileNoise(x, y, 4, 7111 + i * 17) - 0.5) * 1.6;
      const wy = y + (tileNoise(x, y, 4, 7129 + i * 17) - 0.5) * 1.6;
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
      const n = tileNoise(x, y, 5, 7171 + i * 31);
      if (edge < 1.0) {
        setPx(p, x, y, '#21160e');
      } else {
        let col = shades[best.shadeIdx]!;
        const nTop = dist2Wrap(wx, wy - 1.1, best.x, best.y);
        const nLeft = dist2Wrap(wx - 1.1, wy, best.x, best.y);
        if (edge < 2.0 && (nTop > d1 * d1 + 1.5 || nLeft > d1 * d1 + 1.5) && n > 0.36) {
          col = '#755436';
        } else if (n < 0.25) {
          col = '#3a2819';
        } else if (n > 0.82 && best.lift > 0.35) {
          col = '#755436';
        }
        setPx(p, x, y, col);
      }
    }
  }
  // Subtle iron-ore vein seam
  if (i === 1 || i === 3) {
    let sx = 4 + Math.floor(rnd() * 14);
    let sy = 5 + Math.floor(rnd() * 12);
    for (let k = 0; k < 8; k++) {
      setPx(p, sx, sy, k % 3 === 0 ? '#747885' : '#474954');
      setPx(p, sx, sy + 1, '#291c15');
      sx += 1;
      sy += rnd() < 0.55 ? 1 : 0;
    }
  }
  // Small ochre pebbles & iron flecks
  for (let k = 0; k < 5; k++) {
    const px = 2 + Math.floor(rnd() * 27);
    const py = 2 + Math.floor(rnd() * 27);
    setPx(p, px, py, rnd() < 0.35 ? '#755436' : '#8c694a');
    setPx(p, px + 1, py + 1, '#21160e');
  }
  save(p, OUT_TILES, `mine_floor_${i}`);
}

// ---------- 2. ASH FLOOR (4 variants: soot & pale bone-ash cracked floor) ----------
for (let i = 0; i < 4; i++) {
  genOrganicFlagstones({
    name: `ash_floor_${i}`,
    seed: 7300 + i * 97,
    points: i % 2 === 0 ? 4 : 5,
    mortar: '#171519',
    shades: ['#262326', '#312d30', '#3e393a'],
    bevel: '#5c5652',
    crackChance: 0.75,
  });
  const p = PNG.sync.read(fs.readFileSync(path.join(OUT_TILES, `ash_floor_${i}.png`)));
  const rnd = makeHash(7350 + i * 83);
  // Subtle bone-ash drifts pooling along cracks & corners
  const drifts = 2 + (i % 2);
  for (let d = 0; d < drifts; d++) {
    const cx = 5 + Math.floor(rnd() * 22);
    const cy = 5 + Math.floor(rnd() * 22);
    disc(p, cx, cy, 3.2 + rnd() * 1.4, 2.0 + rnd(), '#57514c', 165);
    disc(p, cx - 0.5, cy - 0.5, 2.0, 1.3, '#8c8478', 130);
    if (rnd() < 0.7) setPx(p, cx, cy, '#a8a093');
  }
  // Tiny bone chips
  if (i === 1 || i === 2) {
    const bx = 6 + Math.floor(rnd() * 20);
    const by = 6 + Math.floor(rnd() * 20);
    setPx(p, bx, by, '#8c8478');
    setPx(p, bx + 1, by, '#b0a798');
    setPx(p, bx + 2, by + 1, '#57514c');
  }
  save(p, OUT_TILES, `ash_floor_${i}`);
}

// ---------- 3. CRYPT FLOOR (4 variants: aged dusty-slate sepulcher flagstones with carved borders) ----------
for (let i = 0; i < 4; i++) {
  const p = createPng(32, 32);
  const rnd = makeHash(7500 + i * 73);
  rect(p, 0, 0, 32, 32, '#171720');
  const drawCarvedSlab = (x: number, y: number, w: number, h: number, shade: string) => {
    rect(p, x, y, w, h, shade);
    // Crisp carved stone bevel border
    rect(p, x, y, w, 1, '#515666');
    rect(p, x, y, 1, h, '#494d5c');
    rect(p, x, y + h - 1, w, 1, '#1f2029');
    rect(p, x + w - 1, y, 1, h, '#22232d');
    // Inset sepulcher groove
    if (w >= 12 && h >= 12) {
      rect(p, x + 2, y + 2, w - 4, 1, '#232530');
      rect(p, x + 2, y + 2, 1, h - 4, '#232530');
      rect(p, x + 2, y + h - 3, w - 4, 1, '#484c5b');
      rect(p, x + w - 3, y + 2, 1, h - 4, '#444857');
    }
  };
  if (i % 2 === 0) {
    drawCarvedSlab(1, 1, 14, 14, '#2d303b');
    drawCarvedSlab(17, 1, 14, 14, '#343743');
    drawCarvedSlab(1, 17, 14, 14, '#333642');
    drawCarvedSlab(17, 17, 14, 14, '#2b2d38');
  } else {
    drawCarvedSlab(1, 1, 30, 14, '#2f323d');
    drawCarvedSlab(1, 17, 14, 14, '#353844');
    drawCarvedSlab(17, 17, 14, 14, '#2c2f3a');
  }
  // Subtle weathering dust & hairline crack
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 6, 7550 + i * 29);
      if (n > 0.88 && rnd() < 0.35) setPx(p, x, y, '#8c8478', 85);
    }
  }
  if (i >= 2) {
    let cx = 8 + i * 3;
    let cy = 6;
    for (let k = 0; k < 6; k++) {
      setPx(p, cx, cy, '#191922');
      cx += rnd() < 0.5 ? 1 : 0;
      cy += 1;
    }
  }
  save(p, OUT_TILES, `crypt_floor_${i}`);
}

// ---------- 4. OBSIDIAN FLOOR (2 variants: dark glossy volcanic slabs + faint crimson vein) ----------
for (let i = 0; i < 2; i++) {
  const p = createPng(32, 32);
  const rnd = makeHash(7700 + i * 113);
  rect(p, 0, 0, 32, 32, '#0b0a0e');
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 4, 7711 + i * 41);
      const band = Math.sin((x - y * 0.7) * 0.28 + i * 1.4) * 0.5 + 0.5;
      let col = '#14121a';
      if (n > 0.68 && band > 0.55) col = '#252333';
      else if (n > 0.45) col = '#1b1824';
      else if (n < 0.2) col = '#0f0e14';
      setPx(p, x, y, col);
    }
  }
  // Sharp slab seam grid with glossy bevel
  const splitY = i === 0 ? 16 : 12;
  const splitX = i === 0 ? 16 : 20;
  rect(p, 0, splitY, 32, 1, '#0b0a0e');
  rect(p, 0, splitY + 1, 32, 1, '#312f42');
  rect(p, splitX, 0, 1, 32, '#0b0a0e');
  rect(p, splitX + 1, 0, 1, 32, '#2a2838');
  // Subtle glassy sheen diagonal
  for (let k = 0; k < 6; k++) {
    setPx(p, 4 + k + i * 7, 5 + k + i * 3, '#3c3952', 170);
    setPx(p, 5 + k + i * 7, 5 + k + i * 3, '#51565e', 120);
  }
  // Faint glowing crimson volcanic vein
  let vx = i === 0 ? 2 : 29;
  let vy = i === 0 ? 22 : 4;
  for (let k = 0; k < 14; k++) {
    setPx(p, vx, vy, k % 4 === 0 ? '#b81d31' : '#731424');
    if (k % 3 === 0) setPx(p, vx, vy + 1, '#380b14');
    vx += i === 0 ? (rnd() < 0.8 ? 1 : 0) : (rnd() < 0.8 ? -1 : 0);
    vy += rnd() < 0.55 ? 1 : 0;
  }
  save(p, OUT_TILES, `obsidian_floor_${i}`);
}

// ---------- 5. MIASMA TILE (dark stone floor with sulfur-green billowing gas wisps) ----------
{
  const m = createPng(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 4, 7901);
      setPx(m, x, y, n < 0.35 ? '#1c1d18' : n < 0.7 ? '#242620' : '#2d3026');
    }
  }
  // Subtle cracked flagstone line underneath
  rect(m, 0, 15, 32, 1, '#14121a');
  rect(m, 16, 0, 1, 16, '#14121a');
  rect(m, 8, 16, 1, 16, '#14121a');
  // Layered billowing sulfur-green miasma wisps
  const puffs: Array<[number, number, number, number, string, number]> = [
    [10, 20, 8, 6, '#394f1c', 175],
    [22, 14, 9, 6, '#394f1c', 170],
    [16, 22, 10, 5, '#4c6925', 180],
    [12, 15, 7, 5, '#6d8f34', 170],
    [21, 18, 7, 4, '#6d8f34', 165],
    [16, 11, 6, 4, '#6d8f34', 145],
    [11, 13, 3.5, 2.5, '#99bf4e', 175],
    [20, 17, 3, 2, '#99bf4e', 165],
    [16, 21, 4, 2, '#8ab043', 155],
  ];
  for (const [cx, cy, rx, ry, col, a] of puffs) {
    disc(m, cx, cy, rx, ry, col, a);
  }
  // Crisp floating spore motes
  setPx(m, 9, 8, '#c2e075', 220);
  setPx(m, 24, 9, '#99bf4e', 210);
  setPx(m, 6, 24, '#6d8f34', 200);
  setPx(m, 26, 25, '#c2e075', 200);
  setPx(m, 15, 6, '#c2e075', 185);
  save(m, OUT_TILES, 'miasma_tile');
}

// ---------- 6. GOBLIN BARRICADE (spiked timber logs lashed with iron & rope) ----------
{
  const b = createPng(32, 32);
  // Contact shadow
  disc(b, 16, 26, 13, 4, '#14121a', 170);
  // Horizontal brace beam behind spikes
  rect(b, 3, 18, 26, 5, '#3d281a');
  rect(b, 3, 18, 26, 1, '#6e4931');
  rect(b, 3, 22, 26, 1, '#291c15');
  // Sharpened diagonal/upright stakes
  const drawStake = (bx: number, topY: number, lean: number, w: number) => {
    for (let y = topY; y <= 26; y++) {
      const t = (y - topY) / Math.max(1, 26 - topY);
      const sx = Math.round(bx + lean * (1 - t));
      const curW = t < 0.28 ? Math.max(1, Math.round(w * (t / 0.28))) : w;
      for (let dx = 0; dx < curW; dx++) {
        let col = dx === 0 ? '#78543a' : dx === curW - 1 ? '#291c15' : '#4a3222';
        if (t < 0.22) col = dx === 0 ? '#dcc8a2' : '#b89c74';
        setPx(b, sx + dx, y, col);
      }
    }
  };
  drawStake(5, 8, -2, 4);
  drawStake(11, 5, -1, 4);
  drawStake(17, 6, 1, 4);
  drawStake(23, 9, 2, 4);
  // Front lower cross-log
  rect(b, 2, 21, 28, 4, '#4a3222');
  rect(b, 2, 21, 28, 1, '#755436');
  rect(b, 2, 24, 28, 1, '#291c15');
  // Rope & iron band lashings
  for (const lx of [8, 15, 22]) {
    rect(b, lx, 17, 3, 8, '#b89c74');
    rect(b, lx, 18, 3, 1, '#dcc8a2');
    rect(b, lx, 20, 3, 1, '#5c4936');
    rect(b, lx, 23, 3, 1, '#5c4936');
  }
  // Iron reinforcement nails & spikes
  rect(b, 5, 19, 2, 2, '#747885');
  rect(b, 25, 19, 2, 2, '#747885');
  setPx(b, 6, 19, '#a8b0bd');
  setPx(b, 26, 19, '#a8b0bd');
  applyOutline(b, '#14121a');
  save(b, OUT_TILES, 'goblin_barricade');
}

// ---------- 7. BRAZIER (unlit & lit) ----------
function drawBrazierBase(p: PNG) {
  disc(p, 16, 27, 10, 3.2, '#14121a', 175);
  // Tripod legs
  rect(p, 9, 21, 3, 6, '#2b2b33');
  rect(p, 10, 21, 1, 5, '#474954');
  rect(p, 20, 21, 3, 6, '#2b2b33');
  rect(p, 21, 21, 1, 5, '#474954');
  rect(p, 14, 22, 4, 5, '#2b2b33');
  rect(p, 15, 22, 1, 4, '#51565e');
  // Heavy iron fire bowl
  disc(p, 16, 19, 9.5, 5.2, '#2b2b33');
  rect(p, 6, 14, 20, 5, '#373a42');
  rect(p, 6, 14, 20, 2, '#474954');
  // Left highlight & right shadow
  rect(p, 7, 15, 5, 4, '#51565e');
  rect(p, 21, 15, 4, 4, '#25262e');
  // Iron rim rivets
  for (const rx of [8, 13, 18, 23]) {
    setPx(p, rx, 16, '#747885');
  }
  // Open bowl mouth
  disc(p, 16, 14, 8.8, 3.0, '#14121a');
  // Front lip highlight
  for (let x = 8; x <= 24; x++) {
    setPx(p, x, 17, x < 16 ? '#747885' : '#474954');
  }
}

{
  const bu = createPng(32, 32);
  drawBrazierBase(bu);
  // Cold dark coals & bone ash
  disc(bu, 16, 14, 7, 2.2, '#25262e');
  disc(bu, 13, 13.5, 2.5, 1.5, '#373a42');
  disc(bu, 19, 13.8, 2.4, 1.4, '#373a42');
  disc(bu, 16, 12.8, 2.2, 1.3, '#51565e');
  setPx(bu, 14, 13, '#8c8478');
  setPx(bu, 18, 14, '#8c8478');
  setPx(bu, 16, 12, '#8c8478');
  applyOutline(bu, '#14121a');
  save(bu, OUT_TILES, 'brazier_unlit');

  const bl = createPng(32, 32);
  drawBrazierBase(bl);
  // Glowing ember bed
  disc(bl, 16, 14, 7.2, 2.4, '#731424');
  disc(bl, 16, 13.6, 5.8, 1.9, '#b81d31');
  disc(bl, 16, 13.2, 4.4, 1.5, '#d4932a');
  // Warm amber-gold flame tongues
  disc(bl, 16, 10.5, 5.2, 4.2, '#bf6638');
  disc(bl, 13, 11.5, 2.4, 2.6, '#d4932a');
  disc(bl, 19, 11.2, 2.4, 2.8, '#d4932a');
  disc(bl, 16, 9.2, 3.6, 4.2, '#d4932a');
  disc(bl, 16, 8.8, 2.4, 3.4, '#f5cc53');
  disc(bl, 16, 10.2, 1.5, 2.2, '#fff2b2');
  // Flame tips & sparks
  setPx(bl, 15, 4, '#f5cc53');
  setPx(bl, 16, 3, '#fff2b2');
  setPx(bl, 12, 6, '#f5cc53');
  setPx(bl, 20, 5, '#bf6638');
  // Warm glint reflected on iron lip
  rect(bl, 12, 17, 8, 1, '#d4932a');
  applyOutline(bl, '#14121a');
  save(bl, OUT_TILES, 'brazier_lit');
}

// ---------- 8. ALTAR OF LAKIRATAS (obsidian monolith + crimson rune slit & blood basin) ----------
{
  const al = createPng(32, 32);
  disc(al, 16, 27, 13, 3.5, '#0b0a0e', 185);
  // Stepped obsidian plinth
  rect(al, 5, 24, 22, 4, '#1f1c26');
  rect(al, 5, 24, 22, 1, '#474954');
  rect(al, 7, 20, 18, 4, '#25262e');
  rect(al, 7, 20, 18, 1, '#51565e');
  // Monolith body with beveled sides
  rect(al, 9, 5, 14, 16, '#1f1c26');
  rect(al, 9, 5, 3, 16, '#373a42');
  rect(al, 19, 5, 4, 16, '#14121a');
  // Horned obsidian crown
  rect(al, 8, 4, 3, 4, '#373a42');
  rect(al, 7, 2, 2, 3, '#51565e');
  rect(al, 21, 4, 3, 4, '#25262e');
  rect(al, 23, 2, 2, 3, '#373a42');
  rect(al, 11, 5, 10, 2, '#474954');
  // Glowing crimson vertical rune slit
  rect(al, 14, 8, 4, 9, '#380b14');
  rect(al, 15, 7, 2, 11, '#b81d31');
  rect(al, 15, 9, 2, 7, '#eb3b49');
  setPx(al, 15, 11, '#ff8578');
  setPx(al, 16, 12, '#ff8578');
  setPx(al, 12, 11, '#b81d31');
  setPx(al, 19, 11, '#b81d31');
  // Blood basin carved into altar front ledge
  rect(al, 6, 17, 20, 4, '#2b2b33');
  rect(al, 6, 17, 20, 1, '#747885');
  rect(al, 9, 18, 14, 2, '#731424');
  rect(al, 11, 18, 10, 1, '#eb3b49');
  setPx(al, 15, 18, '#ff8578');
  // Blood drip down plinth
  rect(al, 15, 20, 2, 4, '#731424');
  setPx(al, 16, 22, '#b81d31');
  applyOutline(al, '#14121a');
  save(al, OUT_TILES, 'altar_lakiratas');
}

// ---------- 9. ARCANE RUNE FLOOR (slate stone inlaid with pale violet-cyan geometric ring) ----------
{
  const rf = createPng(32, 32);
  rect(rf, 0, 0, 32, 32, '#171720');
  rect(rf, 1, 1, 30, 30, '#2a2c36');
  rect(rf, 1, 1, 30, 1, '#474954');
  rect(rf, 1, 1, 1, 30, '#414452');
  rect(rf, 2, 2, 28, 28, '#25262e');
  // Subtle indigo ambient glow under ring
  disc(rf, 16, 16, 12, 12, '#2d234a', 150);
  // Crisp geometric outer circle & inner diamond
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(a) * 11);
    const ry = Math.round(16 + Math.sin(a) * 11);
    setPx(rf, rx, ry, i % 4 === 0 ? '#7cf0e4' : '#8e82d9');
    const ix = Math.round(16 + Math.cos(a) * 7.2);
    const iy = Math.round(16 + Math.sin(a) * 7.2);
    setPx(rf, ix, iy, '#5e4b8a');
  }
  // Cardinal rune ticks
  for (const [rx, ry] of [[16, 3], [16, 29], [3, 16], [29, 16]] as const) {
    setPx(rf, rx, ry, '#d9fff9');
  }
  // Crisp inscribed inner diamond + central sigil
  for (let d = 0; d <= 6; d++) {
    setPx(rf, 16 - d, 10 + d, '#8e82d9');
    setPx(rf, 16 + d, 10 + d, '#8e82d9');
    setPx(rf, 16 - d, 22 - d, '#8e82d9');
    setPx(rf, 16 + d, 22 - d, '#8e82d9');
  }
  rect(rf, 15, 14, 2, 4, '#7cf0e4');
  rect(rf, 14, 15, 4, 2, '#7cf0e4');
  rect(rf, 15, 15, 2, 2, '#d9fff9');
  save(rf, OUT_TILES, 'arcane_rune_floor');
}

// ---------- 10. ANVIL (heavy blacksmith iron anvil on oak stump) ----------
{
  const av = createPng(32, 32);
  disc(av, 16, 27, 10, 3.2, '#14121a', 175);
  // Oak stump base
  rect(av, 8, 19, 16, 8, '#4a3222');
  rect(av, 9, 19, 5, 8, '#78543a');
  rect(av, 20, 19, 4, 8, '#291c15');
  rect(av, 9, 18, 14, 2, '#997553');
  // Iron hoop around stump
  rect(av, 8, 22, 16, 2, '#474954');
  rect(av, 8, 22, 16, 1, '#747885');
  // Heavy iron anvil flared foot
  rect(av, 9, 15, 14, 4, '#2b2b33');
  rect(av, 10, 15, 10, 1, '#51565e');
  // Narrow forged waist
  rect(av, 12, 12, 8, 4, '#373a42');
  rect(av, 12, 12, 3, 4, '#51565e');
  // Broad flat face & left tapered horn
  rect(av, 10, 7, 17, 5, '#474954');
  rect(av, 10, 7, 16, 2, '#747885');
  rect(av, 11, 7, 14, 1, '#a8b0bd');
  // Left curved horn
  rect(av, 6, 8, 4, 4, '#474954');
  rect(av, 4, 9, 3, 2, '#747885');
  setPx(av, 3, 9, '#a8b0bd');
  setPx(av, 6, 8, '#a8b0bd');
  // Right heel & hardy hole
  rect(av, 25, 8, 2, 3, '#2b2b33');
  setPx(av, 22, 8, '#14121a');
  // Bottom bevel shadow on face
  rect(av, 10, 11, 16, 1, '#25262e');
  applyOutline(av, '#14121a');
  save(av, OUT_TILES, 'anvil');
}

// ---------- 11. CAGE BARS (thick iron prison grate bars on stone rim) ----------
{
  const cg = createPng(32, 32);
  // Bottom stone curb rim
  rect(cg, 1, 25, 30, 5, '#373a42');
  rect(cg, 1, 25, 30, 1, '#747b82');
  rect(cg, 1, 29, 30, 1, '#25262e');
  // Top iron lintel rail
  rect(cg, 1, 2, 30, 4, '#373a42');
  rect(cg, 1, 2, 30, 1, '#747885');
  rect(cg, 1, 5, 30, 1, '#1f1c26');
  // Middle horizontal cross-bar
  rect(cg, 1, 14, 30, 3, '#2b2b33');
  rect(cg, 1, 14, 30, 1, '#747885');
  // 5 thick vertical wrought-iron bars
  for (const bx of [3, 9, 15, 21, 27]) {
    rect(cg, bx, 4, 3, 22, '#2b2b33');
    rect(cg, bx, 4, 1, 22, '#747885');
    rect(cg, bx + 1, 4, 1, 22, '#474954');
    // Specular glint & rivets on cross-bar
    setPx(cg, bx, 15, '#a8b0bd');
    setPx(cg, bx, 3, '#a8b0bd');
    setPx(cg, bx, 25, '#25262e');
  }
  applyOutline(cg, '#14121a');
  save(cg, OUT_TILES, 'cage_bars');
}

// ---------- 12. ENVIRONMENTAL DECOR OVERLAYS (10 transparent 32x32 PNGs) ----------

// decor_bones: scattered yellowed ribcage & skull fragment
{
  const bn = createPng(32, 32);
  // Subtle contact shadows
  disc(bn, 12, 16, 5, 3, '#14121a', 110);
  disc(bn, 22, 22, 6, 2.5, '#14121a', 100);
  // Small skull fragment (upper-left)
  disc(bn, 12, 13, 4.2, 3.6, '#b8ab8c');
  disc(bn, 11.2, 12.2, 3.0, 2.4, '#ddd1b0');
  setPx(bn, 10, 12, '#efe5ca');
  setPx(bn, 11, 11, '#efe5ca');
  // Eye socket & cracked cheek
  rect(bn, 10, 14, 2, 2, '#2d261f');
  rect(bn, 14, 14, 1, 2, '#2d261f');
  setPx(bn, 13, 16, '#877a5f');
  setPx(bn, 12, 16, '#b8ab8c');
  setPx(bn, 11, 16, '#75684e');
  // Scattered rib bones & long femur shard
  for (let i = 0; i < 6; i++) {
    setPx(bn, 18 + i, 18 + Math.floor(i * 0.5), i % 2 === 0 ? '#ddd1b0' : '#b8ab8c');
    setPx(bn, 18 + i, 19 + Math.floor(i * 0.5), '#75684e');
  }
  setPx(bn, 17, 18, '#efe5ca');
  setPx(bn, 24, 21, '#ddd1b0');
  setPx(bn, 24, 22, '#b8ab8c');
  // Curved rib pair
  setPx(bn, 19, 13, '#ddd1b0');
  setPx(bn, 20, 12, '#efe5ca');
  setPx(bn, 21, 12, '#b8ab8c');
  setPx(bn, 22, 13, '#877a5f');
  setPx(bn, 20, 15, '#c9bc99');
  setPx(bn, 21, 14, '#ddd1b0');
  setPx(bn, 22, 14, '#b8ab8c');
  setPx(bn, 23, 15, '#75684e');
  // Tiny bone splinters
  setPx(bn, 7, 22, '#b8ab8c');
  setPx(bn, 8, 22, '#ddd1b0');
  setPx(bn, 9, 23, '#75684e');
  setPx(bn, 14, 24, '#c9bc99');
  setPx(bn, 15, 24, '#877a5f');
  applyOutline(bn, '#14121a');
  save(bn, OUT_TILES, 'decor_bones');
}

// decor_rubble_small: 2-3 small slate/ochre stone chips
{
  const rb = createPng(32, 32);
  // Subtle shadows
  disc(rb, 10, 21, 4.5, 2, '#14121a', 110);
  disc(rb, 21, 16, 4, 2, '#14121a', 100);
  disc(rb, 17, 24, 3, 1.5, '#14121a', 95);
  // Left slate stone chip
  rect(rb, 7, 17, 6, 4, '#3d414d');
  rect(rb, 8, 16, 4, 2, '#5a5f70');
  setPx(rb, 8, 16, '#7a8091');
  setPx(rb, 9, 16, '#7a8091');
  rect(rb, 7, 20, 6, 1, '#262933');
  // Upper-right ochre sandstone chip
  rect(rb, 19, 12, 5, 4, '#6e5942');
  rect(rb, 19, 12, 4, 2, '#8f7455');
  setPx(rb, 20, 12, '#ab8d68');
  rect(rb, 19, 15, 5, 1, '#4a3b2c');
  // Small lower-middle slate shard
  rect(rb, 15, 22, 4, 3, '#464a57');
  setPx(rb, 16, 22, '#696f80');
  setPx(rb, 15, 24, '#2a2d36');
  // Micro pebbles
  setPx(rb, 13, 14, '#5a5f70');
  setPx(rb, 14, 15, '#30343f');
  setPx(rb, 24, 21, '#7a6248');
  setPx(rb, 25, 22, '#4a3b2c');
  setPx(rb, 6, 12, '#525766');
  save(rb, OUT_TILES, 'decor_rubble_small');
}

// decor_moss_patch: soft damp moss tuft clusters
{
  const mp = createPng(32, 32);
  disc(mp, 11, 15, 5.2, 3.6, '#1c2e20', 185);
  disc(mp, 10.5, 14.5, 4.0, 2.6, '#2a452b', 210);
  disc(mp, 9.8, 13.8, 2.6, 1.8, '#3f6338', 225);
  setPx(mp, 9, 13, '#588248');
  setPx(mp, 11, 13, '#4e7540');

  disc(mp, 21, 20, 4.6, 3.0, '#1c2e20', 180);
  disc(mp, 20.5, 19.5, 3.4, 2.1, '#2a452b', 205);
  disc(mp, 20, 19, 2.0, 1.4, '#3f6338', 220);
  setPx(mp, 19, 18, '#588248');
  setPx(mp, 21, 18, '#6c9956');

  // Tiny edge moss wisps
  disc(mp, 16, 10, 2.4, 1.6, '#223824', 175);
  setPx(mp, 15, 9, '#4e7540');
  setPx(mp, 16, 10, '#3f6338');
  setPx(mp, 7, 22, '#2a452b');
  setPx(mp, 8, 21, '#3f6338');
  setPx(mp, 24, 12, '#2a452b');
  setPx(mp, 25, 11, '#588248');
  save(mp, OUT_TILES, 'decor_moss_patch');
}

// decor_flowers: tiny meadow grass blades with white/gold/cyan blossoms
{
  const fl = createPng(32, 32);
  const drawTuft = (bx: number, by: number, blossom: string, core: string) => {
    setPx(fl, bx, by, '#1d2e1e');
    setPx(fl, bx - 1, by - 1, '#314f2d');
    setPx(fl, bx, by - 1, '#3d6136');
    setPx(fl, bx + 1, by - 1, '#314f2d');
    setPx(fl, bx - 2, by - 2, '#4f7a42');
    setPx(fl, bx, by - 2, '#4f7a42');
    setPx(fl, bx + 2, by - 2, '#5e8c4d');
    setPx(fl, bx, by - 3, '#639452');
    // Tiny cross blossom
    setPx(fl, bx, by - 4, blossom);
    setPx(fl, bx - 1, by - 4, blossom);
    setPx(fl, bx + 1, by - 4, blossom);
    setPx(fl, bx, by - 5, blossom);
    setPx(fl, bx, by - 4, core);
  };
  drawTuft(10, 16, '#efe9d5', '#e5be54'); // white daisy w/ gold center
  drawTuft(22, 22, '#f5cc53', '#fff4c2'); // golden buttercup
  drawTuft(20, 11, '#7cf0e4', '#e0fffb'); // faint cyan blossom
  // Extra loose blades
  setPx(fl, 14, 24, '#2d4a2b');
  setPx(fl, 14, 23, '#4f7a42');
  setPx(fl, 15, 22, '#639452');
  setPx(fl, 16, 24, '#314f2d');
  setPx(fl, 17, 23, '#4f7a42');
  setPx(fl, 8, 23, '#f5cc53');
  setPx(fl, 8, 24, '#3d6136');
  save(fl, OUT_TILES, 'decor_flowers');
}

// decor_barrel: small iron-hooped wooden barrel top/3-quarter
{
  const br = createPng(32, 32);
  // Ground shadow
  disc(br, 16, 24, 9.5, 4.0, '#14121a', 145);
  // Wooden body (3/4 perspective)
  rect(br, 8, 12, 16, 12, '#4a301e');
  disc(br, 16, 23, 8, 3.2, '#3a2416');
  // Curved stave highlights & shadow ribs
  rect(br, 9, 12, 3, 12, '#6e492e');
  rect(br, 12, 12, 1, 12, '#2d1c11');
  rect(br, 13, 12, 3, 12, '#5e3d26');
  rect(br, 16, 12, 1, 12, '#2d1c11');
  rect(br, 17, 12, 3, 12, '#4e321e');
  rect(br, 20, 12, 1, 12, '#26170e');
  rect(br, 21, 12, 3, 12, '#3a2416');
  // Iron hoops
  for (const hy of [14, 21]) {
    rect(br, 8, hy, 16, 2, '#353842');
    rect(br, 9, hy, 10, 1, '#686e7d');
    setPx(br, 11, hy, '#9ea6b5');
    setPx(br, 16, hy, '#787e8f');
  }
  // Barrel top lid
  disc(br, 16, 11.5, 8, 3.6, '#362114');
  disc(br, 16, 11.5, 6.8, 2.8, '#6e492e');
  rect(br, 11, 10, 10, 1, '#825838');
  rect(br, 10, 12, 12, 1, '#4a301e');
  // Plug bung hole
  setPx(br, 14, 11, '#26170e');
  setPx(br, 15, 11, '#3a2416');
  applyOutline(br, '#14121a');
  save(br, OUT_TILES, 'decor_barrel');
}

// decor_ore_vein: warm ochre/copper glinting ore pebbles embedded on rock
{
  const ov = createPng(32, 32);
  // Subtle dark rock bed
  disc(ov, 15, 17, 9, 5.5, '#25262e', 180);
  disc(ov, 14.5, 16.5, 7, 4, '#363842', 195);
  // Hairline rock veins
  for (let i = 0; i < 6; i++) {
    setPx(ov, 9 + i * 2, 18 - (i % 2), '#1a1b22');
  }
  // Embedded warm ochre & copper chunks
  const nuggets: Array<[number, number, number, number]> = [
    [11, 14, 3, 2],
    [16, 16, 4, 3],
    [21, 14, 3, 2],
    [13, 19, 3, 2],
  ];
  for (const [nx, ny, nw, nh] of nuggets) {
    rect(ov, nx, ny, nw, nh, '#8c4e2a');
    rect(ov, nx, ny, Math.max(1, nw - 1), 1, '#c97a3a');
    setPx(ov, nx, ny, '#f0b865');
  }
  // Crisp specular glint pixels
  setPx(ov, 17, 16, '#ffe5a3');
  setPx(ov, 11, 14, '#ffe5a3');
  setPx(ov, 22, 14, '#f5cc53');
  setPx(ov, 14, 19, '#d98c45');
  applyOutline(ov, '#14121a');
  save(ov, OUT_TILES, 'decor_ore_vein');
}

// decor_mine_rail: short worn wooden tie & rusty rail fragment
{
  const mr = createPng(32, 32);
  // 3 worn wooden sleepers (ties)
  for (const ty of [6, 14, 22]) {
    rect(mr, 5, ty, 22, 4, '#453020');
    rect(mr, 6, ty, 19, 1, '#664830');
    rect(mr, 5, ty + 3, 22, 1, '#261a11');
    setPx(mr, 11, ty + 2, '#2d1f14');
    setPx(mr, 19, ty + 1, '#78563a');
  }
  // Twin rusty iron rail segments
  for (const rx of [9, 20]) {
    rect(mr, rx, 2, 3, 27, '#422c24');
    rect(mr, rx, 2, 1, 27, '#7d4d34');
    rect(mr, rx + 1, 2, 1, 27, '#6c6870');
    // Subtle specular metallic sheen interrupted by rust spots
    for (let y = 3; y < 28; y += 3) {
      setPx(mr, rx + 1, y, y % 6 === 0 ? '#9ea2ad' : '#965836');
    }
    // Iron spikes at tie crossings
    for (const ty of [6, 14, 22]) {
      setPx(mr, rx - 1, ty + 1, '#2e2b33');
      setPx(mr, rx + 3, ty + 1, '#2e2b33');
    }
  }
  // Slight fade break on far ends for worn fragment look
  setPx(mr, 9, 2, '#000000', 0);
  setPx(mr, 22, 28, '#000000', 0);
  save(mr, OUT_TILES, 'decor_mine_rail');
}

// decor_tombstone: small cracked mossy grave marker
{
  const ts = createPng(32, 32);
  // Shadow & turf mound
  disc(ts, 16, 25, 9, 3, '#14121a', 150);
  disc(ts, 16, 24, 8, 2.5, '#263826', 200);
  // Base plinth
  rect(ts, 10, 21, 12, 4, '#363a45');
  rect(ts, 10, 21, 12, 1, '#585e6e');
  // Rounded upright headstone
  rect(ts, 11, 10, 10, 11, '#464b57');
  disc(ts, 16, 10, 5, 3, '#464b57');
  rect(ts, 11, 10, 3, 11, '#5d6373');
  rect(ts, 19, 10, 2, 11, '#313540');
  setPx(ts, 13, 8, '#767d8f');
  setPx(ts, 14, 7, '#767d8f');
  setPx(ts, 15, 7, '#767d8f');
  // Faint carved cross / epitaph
  rect(ts, 15, 11, 2, 6, '#262933');
  rect(ts, 13, 13, 6, 1, '#262933');
  // Weathering crack
  setPx(ts, 19, 9, '#1f222a');
  setPx(ts, 18, 10, '#1f222a');
  setPx(ts, 18, 11, '#1f222a');
  setPx(ts, 17, 12, '#1f222a');
  // Damp moss clinging to top-left & base
  setPx(ts, 11, 11, '#3a5c34');
  setPx(ts, 12, 10, '#4f7a42');
  setPx(ts, 11, 20, '#3a5c34');
  setPx(ts, 12, 21, '#4f7a42');
  setPx(ts, 19, 22, '#3a5c34');
  setPx(ts, 20, 23, '#2b4728');
  applyOutline(ts, '#14121a');
  save(ts, OUT_TILES, 'decor_tombstone');
}

// decor_candles: cluster of 2-3 melted wax candles with tiny amber glow
{
  const cn = createPng(32, 32);
  // Subtle warm radial wax pool glow
  disc(cn, 16, 17, 10, 7, '#b56e28', 48);
  disc(cn, 16, 14, 6.5, 5, '#e5a43a', 65);
  // Melted wax puddle base
  disc(cn, 16, 22, 7.5, 3, '#a8997c', 220);
  disc(cn, 15, 21.5, 5.5, 2, '#d4c6a9', 235);
  // Tall center candle
  rect(cn, 14, 12, 4, 10, '#c7b89c');
  rect(cn, 14, 12, 2, 10, '#efe5ca');
  setPx(cn, 17, 14, '#8f8167');
  setPx(cn, 15, 13, '#fff6db'); // wax drip
  setPx(cn, 15, 14, '#fff6db');
  // Left short candle
  rect(cn, 10, 16, 3, 6, '#baa98a');
  rect(cn, 10, 16, 1, 6, '#e5d9bc');
  // Right medium candle
  rect(cn, 19, 15, 3, 7, '#c7b89c');
  rect(cn, 19, 15, 1, 7, '#efe5ca');
  // Wicks
  setPx(cn, 15, 11, '#1d1610');
  setPx(cn, 11, 15, '#1d1610');
  setPx(cn, 20, 14, '#1d1610');
  // Tiny amber flames
  const flame = (fx: number, fy: number) => {
    setPx(cn, fx, fy, '#f5a535');
    setPx(cn, fx, fy - 1, '#f5cc53');
    setPx(cn, fx, fy - 2, '#fff4c2');
  };
  flame(15, 10);
  flame(11, 14);
  flame(20, 13);
  save(cn, OUT_TILES, 'decor_candles');
}

// decor_cracks: subtle dark branching hairline floor cracks
{
  const cr = createPng(32, 32);
  const drawCrack = (pts: Array<[number, number]>, col = '#14131a', a = 210) => {
    for (const [x, y] of pts) setPx(cr, x, y, col, a);
  };
  // Main diagonal hairline fracture
  drawCrack([
    [6, 7], [7, 8], [8, 9], [9, 10], [10, 10], [11, 11], [12, 12],
    [13, 13], [14, 14], [15, 15], [16, 15], [17, 16], [18, 17],
    [19, 18], [20, 18], [21, 19], [22, 20], [23, 21], [24, 22], [25, 22],
  ], '#111017', 200);
  // Secondary top-right branch
  drawCrack([
    [14, 13], [15, 12], [16, 11], [17, 10], [18, 10], [19, 9], [20, 8], [21, 8],
  ], '#14131a', 175);
  // Secondary lower-left branch
  drawCrack([
    [11, 12], [10, 13], [9, 14], [9, 15], [8, 16], [7, 17], [7, 18], [6, 19],
  ], '#14131a', 165);
  // Tiny fork near end
  drawCrack([
    [20, 19], [20, 20], [20, 21], [19, 22], [18, 23],
  ], '#14131a', 155);
  // Subtle light bevel highlight along upper edge of crack for crisp stone depth
  drawCrack([
    [7, 7], [8, 8], [12, 11], [15, 14], [19, 17], [22, 19],
    [16, 10], [19, 8],
  ], '#8d93a1', 60);
  save(cr, OUT_TILES, 'decor_cracks');
}

// oil_barrel: dark oak barrel with rusted iron bands, amber-black oil sheen & flame warning mark
{
  const ob = createPng(32, 32);
  // Soft ground contact shadow (alpha <= 120 so applyOutline ignores it)
  disc(ob, 16, 26.8, 10.2, 3.0, '#14121a', 115);
  // Bowed dark oak barrel body (wider at belly for crisp silhouette)
  for (let y = 9; y <= 26; y++) {
    const t = (y - 17.5) / 8.5; // -1..1
    const halfW = Math.round(9.3 - t * t * 1.5);
    for (let x = 16 - halfW; x <= 16 + halfW; x++) {
      const rel = x - (16 - halfW);
      const isSeam = rel === 3 || rel === 7 || rel === 11 || rel === 15;
      let col = '#3b2416';
      if (isSeam) col = '#1d120c';
      else if (x < 12) col = '#5e3e28';
      else if (x < 15) col = '#4a3222';
      else if (x < 19) col = '#3d281a';
      else if (x < 22) col = '#2e1d13';
      else col = '#241710';
      setPx(ob, x, y, col);
    }
  }
  // Curved bottom oak shadow lip
  disc(ob, 16, 25.4, 8.0, 2.0, '#241710');

  // Three rusted wrought-iron hoops (top just below lid, belly, bottom)
  const drawRustBand = (y0: number, halfW: number, rustXs: number[]) => {
    for (let dy = 0; dy < 2; dy++) {
      for (let x = 16 - halfW; x <= 16 + halfW; x++) {
        let col = dy === 0 ? '#474954' : '#2b2b33';
        if (dy === 0 && x < 14) col = x < 11 ? '#8d93a1' : '#747885';
        if (rustXs.includes(x)) col = dy === 0 ? '#994429' : '#6b2b20';
        setPx(ob, x, y0 + dy, col);
      }
    }
    setPx(ob, 16 - halfW + 2, y0, '#a8b0bd');
    setPx(ob, 16 + halfW - 2, y0, '#bf6638');
  };
  drawRustBand(12, 8, [12, 13, 20, 21]);
  drawRustBand(19, 9, [9, 10, 18, 22, 23]);
  drawRustBand(23, 8, [11, 16, 17, 21]);

  // Flame warning dab painted on front belly staves between upper & mid iron bands
  setPx(ob, 16, 14, '#fff2b2');
  setPx(ob, 15, 15, '#f5cc53');
  setPx(ob, 16, 15, '#fff2b2');
  setPx(ob, 17, 15, '#d4932a');
  setPx(ob, 14, 16, '#bf6638');
  setPx(ob, 15, 16, '#d4932a');
  setPx(ob, 16, 16, '#f5cc53');
  setPx(ob, 17, 16, '#bf6638');
  setPx(ob, 15, 17, '#994429');
  setPx(ob, 16, 17, '#d4932a');
  setPx(ob, 17, 17, '#994429');
  setPx(ob, 16, 18, '#6b2b20');

  // Dark glossy oil drip oozing down from lid lip on right side
  setPx(ob, 21, 11, '#0b0a0e');
  setPx(ob, 21, 12, '#0b0a0e');
  setPx(ob, 21, 13, '#0b0a0e');
  setPx(ob, 21, 14, '#593214');
  setPx(ob, 20, 14, '#0b0a0e');
  setPx(ob, 20, 15, '#0b0a0e');
  setPx(ob, 20, 16, '#1f1c26');
  setPx(ob, 21, 15, '#1f1c26');

  // Barrel top lid: dark oak rim + glossy crude-oil pool with amber-black sheen
  disc(ob, 16, 8.6, 8.0, 3.0, '#291c15');
  disc(ob, 16, 8.6, 7.0, 2.3, '#4a3222');
  for (let x = 10; x <= 22; x++) {
    setPx(ob, x, 6, x < 16 ? '#78543a' : '#4a3222');
  }
  disc(ob, 16, 8.7, 6.0, 1.8, '#0b0a0e');
  disc(ob, 15.5, 8.5, 4.4, 1.1, '#1f1c26');
  // Amber-black oil sheen swirl across lid
  setPx(ob, 12, 8, '#593214');
  setPx(ob, 13, 8, '#995c1c');
  setPx(ob, 14, 8, '#d4932a');
  setPx(ob, 15, 8, '#f5cc53');
  setPx(ob, 14, 9, '#593214');
  setPx(ob, 17, 9, '#995c1c');
  setPx(ob, 18, 9, '#593214');
  setPx(ob, 17, 8, '#bf6638');
  setPx(ob, 18, 8, '#d4932a');

  applyOutline(ob, '#14121a');
  save(ob, OUT_TILES, 'oil_barrel');
}

// =========================================================================
// Floor 3 Bastion Tiles: basalt_floor, iron_grate_floor, carpet_crimson, war_banner, dread_totem
// =========================================================================

// 4 dark volcanic basalt flagstone variants
for (let v = 0; v < 4; v++) {
  const bf = createPng(32, 32);
  const rand = makeHash(3100 + v * 97);
  rect(bf, 0, 0, 32, 32, '#1b1b24');
  // Staggered slate slabs
  const splitY = 16;
  const splitX1 = 12 + (v % 3) * 4;
  const splitX2 = 6 + ((v + 1) % 3) * 6;
  const slabs: Array<[number, number, number, number]> = [
    [1, 1, splitX1 - 2, splitY - 2],
    [splitX1 + 1, 1, 30 - splitX1, splitY - 2],
    [1, splitY + 1, splitX2 - 2, 30 - splitY],
    [splitX2 + 1, splitY + 1, 30 - splitX2, 30 - splitY],
  ];
  const tones = ['#2a2c38', '#303341', '#252732', '#353848'];
  for (let i = 0; i < slabs.length; i++) {
    const [sx, sy, sw, sh] = slabs[i]!;
    const base = tones[(i + v) % tones.length]!;
    rect(bf, sx, sy, sw, sh, base);
    // Crisp top-left stone bevel highlight & bottom-right recess
    rect(bf, sx, sy, sw, 1, '#44485a');
    rect(bf, sx, sy, 1, sh, '#3d4050');
    rect(bf, sx, sy + sh - 1, sw, 1, '#191a22');
    for (let y = sy + 1; y < sy + sh - 1; y++) {
      for (let x = sx + 1; x < sx + sw - 1; x++) {
        const r = rand();
        if (r < 0.08) setPx(bf, x, y, '#21222c');
        else if (r > 0.94) setPx(bf, x, y, '#474b5e');
        else if (r > 0.91 && v === 2) setPx(bf, x, y, '#3d2824'); // faint ember dust
      }
    }
  }
  save(bf, OUT_TILES, `basalt_floor_${v}`);
}

// 2 iron pit grate variants (Throne Hall reinforcement hatches)
for (let v = 0; v < 2; v++) {
  const gr = createPng(32, 32);
  rect(gr, 0, 0, 32, 32, '#0a090d');
  // Outer basalt rim
  rect(gr, 0, 0, 32, 2, '#2d303d');
  rect(gr, 0, 30, 32, 2, '#22242e');
  rect(gr, 0, 0, 2, 32, '#2d303d');
  rect(gr, 30, 0, 2, 32, '#22242e');
  // Faint abyssal crimson ember reflection underneath
  if (v === 1) {
    disc(gr, 16, 17, 7, 5, '#2a0f14', 180);
    setPx(gr, 14, 17, '#5c1a24');
    setPx(gr, 19, 15, '#47151d');
  }
  // Wrought iron bars
  for (let x = 4; x < 28; x += 4) {
    rect(gr, x, 2, 2, 28, '#363945');
    rect(gr, x, 2, 1, 28, '#585d70');
  }
  for (const y of [8, 16, 24]) {
    rect(gr, 2, y, 28, 2, '#2c2e38');
    rect(gr, 2, y, 28, 1, '#4f5466');
  }
  // Corner iron rivets
  for (const [rx, ry] of [[3, 3], [28, 3], [3, 28], [28, 28]] as const) {
    setPx(gr, rx, ry, '#8d93a1');
  }
  save(gr, OUT_TILES, `iron_grate_floor_${v}`);
}

// Royal worn crimson carpet with frayed brass border
{
  const cp = createPng(32, 32);
  const rand = makeHash(3205);
  rect(cp, 0, 0, 32, 32, '#5c1522');
  // Woven burgundy grain
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const r = rand();
      if ((x + y) % 2 === 0 && r < 0.25) setPx(cp, x, y, '#6d1a29');
      else if (r > 0.88) setPx(cp, x, y, '#47101b');
    }
  }
  // Gold embroidered borders
  rect(cp, 2, 0, 2, 32, '#b8862b');
  rect(cp, 28, 0, 2, 32, '#b8862b');
  rect(cp, 5, 0, 1, 32, '#f5cc53');
  rect(cp, 26, 0, 1, 32, '#f5cc53');
  // Subtle central diamond motif
  for (let d = -5; d <= 5; d++) {
    setPx(cp, 16 + d, 16 - (5 - Math.abs(d)), '#8f6221');
    setPx(cp, 16 + d, 16 + (5 - Math.abs(d)), '#8f6221');
  }
  disc(cp, 16, 16, 2, 2, '#d4932a');
  save(cp, OUT_TILES, 'carpet_crimson');
}

// War Banner (destructible hobgoblin tactical standard on iron pike)
{
  const wb = createPng(32, 32);
  disc(wb, 16, 28, 8, 3, '#14121a', 170);
  // Heavy iron base & vertical pike
  rect(wb, 11, 25, 10, 4, '#2f323d');
  rect(wb, 12, 25, 8, 2, '#585d70');
  rect(wb, 15, 2, 2, 24, '#6d7280');
  setPx(wb, 15, 2, '#dce2ea');
  setPx(wb, 16, 3, '#a8b0bd');
  // Crossbar bone rod
  rect(wb, 7, 7, 18, 2, '#cbbba0');
  rect(wb, 6, 6, 2, 4, '#efe4cc');
  rect(wb, 24, 6, 2, 4, '#efe4cc');
  // Tattered crimson war cloth
  rect(wb, 8, 9, 16, 12, '#7c1a27');
  rect(wb, 9, 9, 14, 10, '#a32334');
  // Notched bottom tatters
  rect(wb, 8, 21, 3, 2, '#681420');
  rect(wb, 13, 21, 5, 3, '#7c1a27');
  rect(wb, 21, 21, 3, 2, '#681420');
  // Gold crown-and-fang emblem
  rect(wb, 12, 12, 8, 2, '#f5cc53');
  rect(wb, 14, 14, 4, 4, '#d4932a');
  setPx(wb, 12, 11, '#fff2b2');
  setPx(wb, 16, 10, '#fff2b2');
  setPx(wb, 20, 11, '#fff2b2');
  setPx(wb, 15, 15, '#14121a');
  setPx(wb, 17, 15, '#14121a');
  applyOutline(wb, '#14121a');
  save(wb, OUT_TILES, 'war_banner');
}

// Dread Totem (destructible obsidian skull spire emitting mental dread)
{
  const dt = createPng(32, 32);
  disc(dt, 16, 28, 9, 3.2, '#14121a', 180);
  // Stone plinth
  rect(dt, 9, 23, 14, 6, '#2b2d38');
  rect(dt, 10, 23, 12, 2, '#4c5061');
  // Carved obsidian pillar
  rect(dt, 12, 8, 8, 16, '#1f1b29');
  rect(dt, 13, 9, 2, 14, '#38304a');
  // Glowing violet rune veins
  setPx(dt, 16, 19, '#b07cf0');
  setPx(dt, 15, 20, '#8e5cd1');
  setPx(dt, 17, 20, '#8e5cd1');
  setPx(dt, 16, 21, '#683aa3');
  // Bone horns & carved skull top
  rect(dt, 11, 5, 10, 7, '#d4c9b4');
  rect(dt, 12, 4, 8, 2, '#efe4cc');
  rect(dt, 13, 11, 6, 2, '#a89d87');
  // Side tusks/horns
  rect(dt, 7, 6, 4, 2, '#cbbba0');
  rect(dt, 6, 4, 2, 3, '#efe4cc');
  rect(dt, 21, 6, 4, 2, '#cbbba0');
  rect(dt, 24, 4, 2, 3, '#efe4cc');
  // Glowing dread eyes
  rect(dt, 13, 7, 2, 2, '#d478ff');
  rect(dt, 17, 7, 2, 2, '#d478ff');
  setPx(dt, 13, 7, '#fff2ff');
  setPx(dt, 17, 7, '#fff2ff');
  applyOutline(dt, '#14121a');
  save(dt, OUT_TILES, 'dread_totem');
}

console.log('Cohesive dark-medieval tileset & sprites generated in public/assets/');
