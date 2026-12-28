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

function applyOutline(png: PNG, hex = '#090c16') {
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
 * Tileable organic Voronoi monolith flagstone generator — calm, large hand-hewn slabs
 * with optional faint cyan/violet rune hairline seams.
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
  runeSeamColor?: string;
  runeSeamAlpha?: number;
  runeCrackColor?: string;
}) {
  const p = createPng(32, 32);
  const rnd = makeHash(opts.seed);
  const sites: Array<{ x: number; y: number; shadeIdx: number; lift: number }> = [];
  for (let i = 0; i < opts.points; i++) {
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
        // Subtle bioluminescent teal moss creeping in mortar seams
        if (opts.moss && opts.mossColors && n > 0.53) {
          setPx(p, x, y, n > 0.7 ? opts.mossColors[2] : n > 0.6 ? opts.mossColors[1] : opts.mossColors[0]);
        } else if (opts.runeSeamColor && edge < 0.55 && n > 0.58) {
          // Faint hairline cyan rune vein along monolith mortar
          setPx(p, x, y, opts.runeSeamColor, opts.runeSeamAlpha ?? 110);
        }
      } else {
        let col = opts.shades[best.shadeIdx]!;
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

  // Delicate weathered cracks (or faint violet rune fissures in warrens)
  const cracks = (opts.crackChance ?? 0.5) > rnd() ? 1 : 0;
  for (let i = 0; i < cracks; i++) {
    let cx = 6 + Math.floor(rnd() * 20);
    let cy = 6 + Math.floor(rnd() * 20);
    for (let k = 0; k < 5; k++) {
      setPx(p, cx, cy, opts.mortar);
      if (opts.runeCrackColor && k >= 1 && k <= 3) {
        setPx(p, cx, cy, opts.runeCrackColor, k === 2 ? 155 : 95);
      }
      cx += Math.floor(rnd() * 3) - 1;
      cy += rnd() < 0.6 ? 1 : 0;
    }
  }

  // Bioluminescent teal-emerald moss cushions
  if (opts.moss && opts.mossColors) {
    const patches = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < patches; i++) {
      const mx = 4 + Math.floor(rnd() * 24);
      const my = 4 + Math.floor(rnd() * 24);
      disc(p, mx, my, 2.4 + rnd() * 1.4, 1.8 + rnd(), opts.mossColors[0]);
      disc(p, mx - 0.5, my - 0.5, 1.8, 1.3, opts.mossColors[1]);
      if (rnd() < 0.7) setPx(p, mx - 1, my - 1, opts.mossColors[2]);
      if (rnd() < 0.32) setPx(p, mx, my - 1, '#5ce8ff', 140);
    }
  }

  // Abyssal slate shards & faint violet rune motes for Deep Warrens
  if (opts.warren) {
    for (let i = 0; i < 6; i++) {
      const px = Math.floor(rnd() * 30) + 1;
      const py = Math.floor(rnd() * 30) + 1;
      const pick = rnd();
      setPx(p, px, py, pick < 0.2 ? '#6c3ce0' : pick < 0.48 ? '#433563' : '#120e1c', pick < 0.2 ? 140 : 255);
      if (rnd() < 0.4) setPx(p, px + 1, py, '#31274a');
    }
  }

  save(p, OUT_TILES, opts.name);
}

// ---------- COLD ABYSSAL BLUE-STEEL MONOLITH FLAGSTONES ----------
for (let i = 0; i < 4; i++) {
  genOrganicFlagstones({
    name: `stone_${i}`,
    seed: 1100 + i * 97,
    points: i % 2 === 0 ? 4 : 5,
    mortar: '#111829',
    shades: ['#1a2338', '#202b44', '#273452'],
    bevel: '#36486b',
    crackChance: 0.45,
    runeSeamColor: i === 1 || i === 3 ? '#1cb5e0' : undefined,
    runeSeamAlpha: i === 3 ? 115 : 80,
  });
  genOrganicFlagstones({
    name: `moss_${i}`,
    seed: 1500 + i * 113,
    points: 4 + (i % 2),
    mortar: '#0f1c20',
    shades: ['#162430', '#1d2d3d', '#24374b'],
    bevel: '#324a63',
    moss: true,
    mossColors: ['#132a2c', '#1f4745', '#36756b'],
    crackChance: 0.55,
  });
  genOrganicFlagstones({
    name: `warren_${i}`,
    seed: 1900 + i * 131,
    points: 4,
    mortar: '#120e1c',
    shades: ['#1e182e', '#271f3b', '#31274a'],
    bevel: '#433563',
    warren: true,
    crackChance: 0.85,
    runeCrackColor: '#6c3ce0',
  });
}

// ---------- MOONLIT SANCTUARY COBBLESTONES (4 variants) ----------
for (let i = 0; i < 4; i++) {
  genOrganicFlagstones({
    name: `cobble_${i}`,
    seed: 2400 + i * 83,
    points: i === 3 ? 5 : 4,
    mortar: '#1a2233',
    shades: ['#2a364f', '#32405e', '#3c4c6e'],
    bevel: '#50648f',
    moss: i === 3,
    mossColors: ['#132a2c', '#1f4745', '#36756b'],
    crackChance: 0.25,
  });
}

// ---------- COOL DARK SLATE-EARTH VILLAGE ROAD (4 variants) ----------
for (let v = 0; v < 4; v++) {
  const p = createPng(32, 32);
  const rnd = makeHash(2800 + v * 79);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n1 = tileNoise(x, y, 2, 2810 + v * 17);
      const n2 = tileNoise(x, y, 4, 2890 + v * 23);
      const grain = hash2D(x, y, 2930 + v * 31);
      const val = n1 * 0.55 + n2 * 0.35 + grain * 0.1;
      if (val < 0.3) setPx(p, x, y, '#1f2433');
      else if (val < 0.62) setPx(p, x, y, '#262c3d');
      else if (val < 0.86) setPx(p, x, y, '#2e364a');
      else setPx(p, x, y, '#364057');
    }
  }
  const pebbles = 2 + (v % 2);
  for (let i = 0; i < pebbles; i++) {
    const px = 4 + Math.floor(rnd() * 24);
    const py = 4 + Math.floor(rnd() * 24);
    setPx(p, px, py, '#5a6885');
    setPx(p, px + 1, py, '#454f69');
    setPx(p, px, py + 1, '#171b28');
  }
  if (v === 2) {
    setPx(p, 8, 19, '#1a3b3b');
    setPx(p, 8, 18, '#29615b');
  }
  save(p, OUT_TILES, `dirt_path_${v}`);
}

// ---------- MOONLIT DEEP INDIGO-TEAL NIGHT MEADOW GRASS (4 variants) ----------
for (let v = 0; v < 4; v++) {
  const g = createPng(32, 32);
  const rnd = makeHash(3200 + v * 67);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n1 = tileNoise(x, y, 3, 3201 + v * 19);
      const n2 = tileNoise(x, y, 6, 3251 + v * 13);
      const val = n1 * 0.72 + n2 * 0.28;
      if (val < 0.26) setPx(g, x, y, '#0e1b22');
      else if (val < 0.56) setPx(g, x, y, '#13262c');
      else if (val < 0.82) setPx(g, x, y, '#193338');
      else setPx(g, x, y, '#214246');
    }
  }
  // Crisp dark-teal grass blade tufts
  const tufts = 3 + (v % 2);
  for (let i = 0; i < tufts; i++) {
    const tx = 4 + Math.floor(rnd() * 24);
    const ty = 6 + Math.floor(rnd() * 22);
    setPx(g, tx, ty, '#091318');
    setPx(g, tx + 1, ty, '#091318');
    setPx(g, tx - 1, ty - 1, '#193338');
    setPx(g, tx - 1, ty - 2, '#29615b');
    setPx(g, tx, ty - 1, '#1f4745');
    setPx(g, tx, ty - 2, '#29615b');
    setPx(g, tx + (rnd() < 0.5 ? 0 : 1), ty - 3, '#428778');
    setPx(g, tx + 1, ty - 1, '#193338');
    setPx(g, tx + 2, ty - 2, '#29615b');
  }
  // Pale moon-white & soft cyan tiny blossoms on variant 2
  if (v === 2) {
    setPx(g, 11, 14, '#b8d0e8');
    setPx(g, 12, 14, '#718aa8');
    setPx(g, 23, 21, '#5ce8ff');
    setPx(g, 22, 22, '#29615b');
  }
  // Moonstone shard / blue petal on variant 3
  if (v === 3) {
    setPx(g, 9, 22, '#4a5d78');
    setPx(g, 10, 22, '#b8d0e8');
    setPx(g, 21, 10, '#5a6885');
    setPx(g, 22, 10, '#2a364f');
  }
  save(g, OUT_TILES, `grass_${v}`);
}

// ---------- CONTEXTUAL 2.5D BLUE-OBSIDIAN MONOLITH WALLS ----------
function genWallFace(
  name: string,
  seed: number,
  variant: 'normal' | 'secret' | 'mural' | 'arrow_slit',
  runeLine = false,
) {
  const face = createPng(32, 32);
  const rnd = makeHash(seed);
  rect(face, 0, 0, 32, 32, '#090c16');

  // 4 dressed cold blue-steel monolith courses
  const brickH = 8;
  for (let row = 0; row < 4; row++) {
    const y0 = row * brickH;
    const offset = row % 2 === 0 ? 0 : 8;
    for (let c = -1; c < 3; c++) {
      const x0 = c * 16 + offset;
      const pick = rnd();
      const body = pick < 0.28 ? '#182138' : pick < 0.72 ? '#202d4a' : '#2a3a5e';
      for (let y = y0 + 1; y < y0 + brickH; y++) {
        for (let x = x0 + 1; x < x0 + 16; x++) {
          const wx = ((x % 32) + 32) % 32;
          const n = tileNoise(wx, y, 6, seed + row * 19);
          let col = body;
          if (y === y0 + 1) col = row === 0 ? '#3f5682' : '#32456b';
          else if (y === y0 + brickH - 1) col = '#111829';
          else if (n < 0.28) col = '#182138';
          else if (n > 0.78) col = '#2a3a5e';
          setPx(face, wx, y, col);
        }
      }
      const lx = ((x0 + 1) % 32 + 32) % 32;
      for (let y = y0 + 2; y < y0 + brickH - 1; y++) setPx(face, lx, y, '#304369');
    }
  }

  // Crisp cold-steel cornice highlight strip
  rect(face, 0, 0, 32, 1, '#445d8a');

  // Subtle etched glowing cyan rune line on selected normal wall variants
  if (runeLine) {
    rect(face, 2, 15, 28, 1, '#106380', 180);
    for (let x = 5; x < 28; x += 6) {
      setPx(face, x, 15, '#5ce8ff', 220);
      setPx(face, x + 1, 14, '#1cb5e0', 150);
    }
    if (name.endsWith('_3')) {
      setPx(face, 15, 16, '#5ce8ff', 190);
      setPx(face, 16, 17, '#1cb5e0', 150);
      setPx(face, 16, 18, '#5ce8ff', 170);
    }
  }

  // Bioluminescent teal moss drips along bottom base
  for (let x = 0; x < 32; x++) {
    const n = tileNoise(x, 28, 6, seed + 501);
    if (n > 0.58) {
      const drip = 1 + Math.floor((n - 0.58) * 13);
      for (let dy = 0; dy < Math.min(5, drip); dy++) {
        setPx(face, x, 31 - dy, dy < 2 ? '#132a2c' : '#1f4745');
      }
    }
  }
  // Crisp manhwa ink ambient occlusion seam along floor edge
  for (let x = 0; x < 32; x++) {
    setPx(face, x, 31, '#090c16');
  }

  if (variant === 'secret') {
    // Displaced pale-dusted monolith stone cue with subtle cyan hairline peek
    rect(face, 9, 9, 14, 8, '#090c16');
    rect(face, 10, 10, 12, 6, '#36486b');
    rect(face, 10, 10, 12, 1, '#738db8');
    rect(face, 10, 15, 12, 1, '#1a2338');
    setPx(face, 9, 12, '#1cb5e0', 170);
    setPx(face, 22, 12, '#1cb5e0', 170);
    setPx(face, 11, 14, '#4f6791');
    setPx(face, 19, 14, '#5ce8ff', 120);
  } else if (variant === 'arrow_slit') {
    rect(face, 12, 7, 8, 18, '#060810');
    rect(face, 11, 6, 10, 1, '#1a2338');
    rect(face, 11, 25, 10, 1, '#4f6791');
    rect(face, 14, 9, 4, 14, '#05070e');
    // Razor-bright cold-steel arrowhead glint
    setPx(face, 15, 15, '#d9fbff');
    setPx(face, 16, 15, '#5ce8ff');
    setPx(face, 15, 16, '#6d7e9e');
  } else if (variant === 'mural') {
    // Dramatic glowing LitRPG System rune glyph recessed into obsidian
    rect(face, 4, 3, 24, 24, '#090c16');
    rect(face, 5, 4, 22, 22, '#121830');
    for (let x = 5; x < 27; x++) {
      setPx(face, x, 4, '#1cb5e0');
      setPx(face, x, 25, '#106380');
    }
    for (let y = 4; y < 26; y++) {
      setPx(face, 5, y, '#1cb5e0');
      setPx(face, 26, y, '#106380');
    }
    // Diamond arcane rune frame & radiant cyan core glyph
    for (let i = 0; i <= 5; i++) {
      setPx(face, 16 - i, 9 + i, '#6c3ce0');
      setPx(face, 16 + i, 9 + i, '#6c3ce0');
      setPx(face, 16 - i, 20 - i, '#6c3ce0');
      setPx(face, 16 + i, 20 - i, '#6c3ce0');
    }
    rect(face, 15, 8, 2, 14, '#1cb5e0');
    rect(face, 11, 14, 10, 2, '#1cb5e0');
    rect(face, 14, 13, 4, 4, '#5ce8ff');
    rect(face, 15, 14, 2, 2, '#d9fbff');
    // Corner rune stars
    setPx(face, 8, 7, '#5ce8ff');
    setPx(face, 23, 7, '#5ce8ff');
    setPx(face, 8, 22, '#6c3ce0');
    setPx(face, 23, 22, '#6c3ce0');
  }

  save(face, OUT_TILES, name);
}

for (let i = 0; i < 4; i++) {
  genWallFace(`wall_face_${i}`, 4000 + i * 71, 'normal', i === 2 || i === 3);
}
genWallFace('wall_face', 4000, 'normal', false);
genWallFace('secret_wall_face', 4301, 'secret');
genWallFace('mural_wall_face', 4401, 'mural');
genWallFace('arrow_slit_wall_face', 4501, 'arrow_slit');

// Deep obsidian-navy interior wall top
{
  const top = createPng(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 4, 4600);
      setPx(top, x, y, n > 0.62 ? '#0e1324' : '#090c16');
    }
  }
  save(top, OUT_TILES, 'wall_top_solid');
}

// Legacy caps kept for fallback safety
function genWallCap(name: string) {
  const cap = createPng(32, 16);
  rect(cap, 0, 0, 32, 16, '#090c16');
  rect(cap, 0, 1, 32, 13, '#131a2e');
  rect(cap, 0, 14, 32, 1, '#445d8a');
  rect(cap, 0, 15, 32, 1, '#060810');
  save(cap, OUT_TILES, name);
}
for (const w of ['wall', 'secret_wall', 'mural_wall', 'arrow_slit_wall']) {
  genWallCap(`${w}_cap`);
}

// ---------- MOONLIT SANCTUARY VILLAGE COTTAGES ----------
for (let v = 0; v < 3; v++) {
  const roof = createPng(32, 32);
  const rnd = makeHash(5000 + v * 97);
  rect(roof, 0, 0, 32, 32, '#0f1322');
  // Staggered curved dark indigo-slate shingle courses
  for (let y = 0; y < 32; y += 6) {
    const off = (y / 6) % 2 === 0 ? 0 : 4;
    for (let x = -4; x < 36; x += 8) {
      const r = rnd();
      const base = r < 0.28 ? '#1a2033' : r < 0.72 ? '#222a42' : '#2c3654';
      for (let dy = 0; dy < 5; dy++) {
        for (let dx = 1; dx < 7; dx++) {
          const px = ((x + off + dx) % 32 + 32) % 32;
          let col = base;
          if (dy === 0) col = '#3c4a70';
          else if (dy === 4) col = '#131826';
          setPx(roof, px, y + dy, col);
        }
      }
      // Subtle teal-emerald moonlit moss accent on variant 2
      if (v === 2 && rnd() < 0.22) {
        const mx = ((x + off + 2) % 32 + 32) % 32;
        setPx(roof, mx, y + 3, '#1f4745');
        setPx(roof, mx + 1, y + 3, '#36756b');
      }
    }
    rect(roof, 0, y + 5, 32, 1, '#090c16');
  }
  save(roof, OUT_TILES, `house_roof_${v}`);
}

{
  const ridge = createPng(32, 32);
  rect(ridge, 0, 0, 32, 32, '#1a2033');
  rect(ridge, 0, 0, 32, 4, '#0f1322');
  rect(ridge, 0, 4, 32, 2, '#4f6791');
  rect(ridge, 0, 6, 32, 2, '#131826');
  save(ridge, OUT_TILES, 'house_roof_ridge');

  // Roof overhanging eave (32x16)
  const eave = createPng(32, 16);
  rect(eave, 0, 0, 32, 16, '#0f1322');
  for (let y = 0; y < 12; y += 4) {
    const off = (y / 4) % 2 === 0 ? 0 : 4;
    for (let x = -4; x < 36; x += 8) {
      rect(eave, x + off + 1, y, 6, 3, y === 0 ? '#2c3654' : '#222a42');
      rect(eave, x + off + 1, y, 6, 1, '#4f6791');
    }
  }
  for (let x = 0; x < 32; x++) {
    setPx(eave, x, 12, '#222738');
    setPx(eave, x, 13, '#181c29');
    setPx(eave, x, 14, x % 4 < 2 ? '#090c16' : '#2a3247');
    setPx(eave, x, 15, '#090c16');
  }
  save(eave, OUT_TILES, 'house_roof_eave');
}

function paintTimberPlasterBase(p: PNG, seed: number) {
  for (let y = 0; y < 26; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 6, seed);
      setPx(p, x, y, n < 0.3 ? '#2f374d' : n < 0.72 ? '#3b455e' : '#485470');
    }
  }
  // Overhang shadow under roof
  rect(p, 0, 0, 32, 3, '#131724');
  rect(p, 0, 3, 32, 2, '#242b3d');
  // Dark-timber framing beams
  rect(p, 0, 0, 3, 26, '#131724');
  rect(p, 1, 0, 1, 26, '#262d40');
  rect(p, 29, 0, 3, 26, '#131724');
  rect(p, 30, 0, 1, 26, '#262d40');
  rect(p, 0, 22, 32, 4, '#131724');
  rect(p, 0, 22, 32, 1, '#313a52');
  // Cold blue-slate foundation base
  rect(p, 0, 26, 32, 6, '#182138');
  for (let x = 0; x < 32; x += 8) {
    rect(p, x + 1, 27, 6, 4, x % 16 === 0 ? '#2b3854' : '#222e47');
    rect(p, x + 1, 27, 6, 1, '#445d8a');
  }
  rect(p, 0, 31, 32, 1, '#090c16');
}

{
  const pl = createPng(32, 32);
  paintTimberPlasterBase(pl, 5201);
  for (let i = 0; i < 16; i++) {
    setPx(pl, 3 + i, 5 + i, '#131724');
    setPx(pl, 4 + i, 5 + i, '#262d40');
  }
  for (let i = 0; i < 16; i++) {
    setPx(pl, 28 - i, 5 + i, '#131724');
    setPx(pl, 27 - i, 5 + i, '#262d40');
  }
  rect(pl, 15, 3, 2, 20, '#131724');
  save(pl, OUT_TILES, 'house_wall_plaster');

  // Arched leaded cottage window with dramatic electric-cyan & warm-amber glow contrast
  const win = createPng(32, 32);
  paintTimberPlasterBase(win, 5301);
  rect(win, 6, 8, 4, 11, '#1a2033');
  rect(win, 7, 9, 2, 9, '#2c3654');
  rect(win, 22, 8, 4, 11, '#1a2033');
  rect(win, 23, 9, 2, 9, '#2c3654');
  rect(win, 10, 7, 12, 13, '#090c16');
  disc(win, 16, 9, 5, 3, '#090c16');
  // Luminous glowing window glass (warm golden hearth with cool cyan leaded top arch!)
  rect(win, 11, 9, 10, 9, '#e0981b');
  disc(win, 16, 9, 4, 2, '#38e8ff');
  rect(win, 12, 10, 8, 6, '#ffd04a');
  rect(win, 14, 11, 4, 3, '#fff4c2');
  rect(win, 11, 9, 10, 2, '#5ce8ff', 130);
  // Lead muntin cross
  rect(win, 15, 7, 2, 12, '#131724');
  rect(win, 11, 13, 10, 1, '#131724');
  // Sill
  rect(win, 8, 19, 16, 2, '#2a334a');
  rect(win, 8, 21, 16, 1, '#090c16');
  save(win, OUT_TILES, 'house_wall_window');

  // Sturdy arched dark-timber cottage door with cold-steel hinges & electric-cyan spirit sconce
  const dr = createPng(32, 32);
  paintTimberPlasterBase(dr, 5401);
  rect(dr, 9, 8, 14, 22, '#090c16');
  disc(dr, 16, 10, 6.5, 4, '#090c16');
  rect(dr, 11, 10, 10, 20, '#222738');
  disc(dr, 16, 11, 4.8, 3, '#2f374d');
  rect(dr, 14, 9, 1, 21, '#131724');
  rect(dr, 18, 9, 1, 21, '#131724');
  rect(dr, 11, 14, 4, 1, '#6d7e9e');
  rect(dr, 11, 24, 4, 1, '#6d7e9e');
  setPx(dr, 19, 20, '#1cb5e0');
  setPx(dr, 20, 20, '#5ce8ff');
  // Spirit sconce beside door
  rect(dr, 24, 12, 3, 4, '#1cb5e0');
  setPx(dr, 25, 13, '#d9fbff');
  // Cold stone threshold step
  rect(dr, 8, 29, 16, 3, '#445d8a');
  rect(dr, 8, 31, 16, 1, '#090c16');
  save(dr, OUT_TILES, 'house_wall_door');

  save(win, OUT_TILES, 'house_wall_face');
  const legacyEave = PNG.sync.read(fs.readFileSync(path.join(OUT_TILES, 'house_roof_eave.png')));
  save(legacyEave, OUT_TILES, 'house_wall_cap');
}

// ---------- NOCTURNAL MOONLIT VILLAGE NATURE & STREET PROPS ----------
// Moonlit nocturnal oak tree (tree_0, 48x64)
{
  const tr = createPng(48, 64);
  disc(tr, 24, 57, 7, 3, '#090c16');
  rect(tr, 20, 38, 8, 19, '#1a1e2e');
  rect(tr, 21, 38, 3, 18, '#2d354d');
  rect(tr, 25, 40, 2, 16, '#111521');
  rect(tr, 17, 54, 4, 3, '#1a1e2e');
  rect(tr, 27, 54, 4, 3, '#111521');
  // Deep canopy base shadow
  disc(tr, 24, 32, 19, 15, '#091418');
  disc(tr, 15, 29, 11, 10, '#091418');
  disc(tr, 33, 30, 11, 10, '#091418');
  disc(tr, 24, 19, 14, 12, '#091418');
  const clusters: Array<[number, number, number, number, string]> = [
    [24, 31, 16, 12, '#0d1e24'],
    [14, 28, 9, 8, '#0d1e24'],
    [34, 29, 9, 8, '#0d1e24'],
    [24, 18, 12, 10, '#142e33'],
    [15, 24, 8, 7, '#142e33'],
    [32, 24, 8, 7, '#142e33'],
    [21, 20, 9, 7, '#1f4748'],
    [14, 21, 6, 5, '#1f4748'],
    [29, 19, 6, 5, '#1f4748'],
    // Moonlit rim highlights
    [19, 14, 6, 4, '#306964'],
    [13, 19, 4, 3, '#306964'],
    [25, 13, 4, 3, '#428778'],
  ];
  for (const [cx, cy, rx, ry, col] of clusters) {
    disc(tr, cx, cy, rx, ry, col);
  }
  applyOutline(tr, '#090c16');
  save(tr, OUT_SPRITES, 'tree_0');
}

// Moonlit nocturnal pine tree (tree_1, 48x64)
{
  const pt = createPng(48, 64);
  rect(pt, 21, 46, 6, 12, '#1a1e2e');
  rect(pt, 22, 46, 2, 11, '#2d354d');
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
        let col = '#0d1e24';
        if (dy < 2) col = '#091418';
        else if (dx < -hw * 0.25 && dy > t.h * 0.35) col = '#1f4748';
        else if (dx < 0) col = '#142e33';
        else if (dx > hw * 0.45) col = '#091418';
        if (dx < -hw * 0.5 && dy > t.h * 0.55) col = '#306964';
        setPx(pt, px, py, col);
      }
    }
  }
  applyOutline(pt, '#090c16');
  save(pt, OUT_SPRITES, 'tree_1');
}

// Nocturnal blue-teal bushes (bush_0, bush_1 with glowing berries)
for (let v = 0; v < 2; v++) {
  const b = createPng(32, 32);
  disc(b, 16, 24, 11, 4, '#090c16', 180);
  disc(b, 16, 18, 10, 8, '#091418');
  disc(b, 11, 19, 6, 5, '#0d1e24');
  disc(b, 21, 19, 6, 5, '#0d1e24');
  disc(b, 15, 16, 7, 5, '#142e33');
  disc(b, 13, 14, 4, 3, '#1f4748');
  setPx(b, 12, 13, '#306964');
  setPx(b, 13, 12, '#428778');
  if (v === 1) {
    // Vivid crimson/cyan spirit berries
    setPx(b, 10, 18, '#bd1c45');
    setPx(b, 17, 15, '#ff2e5f');
    setPx(b, 21, 17, '#bd1c45');
    setPx(b, 14, 19, '#5ce8ff', 170);
  }
  applyOutline(b, '#090c16');
  save(b, OUT_TILES, `bush_${v}`);
}

// Dark charcoal-indigo timber fences (h, v, post)
{
  const fh = createPng(32, 32);
  rect(fh, 0, 11, 32, 4, '#24293b');
  rect(fh, 0, 11, 32, 1, '#454f69');
  rect(fh, 0, 20, 32, 4, '#24293b');
  rect(fh, 0, 20, 32, 1, '#454f69');
  rect(fh, 4, 6, 5, 22, '#1a1e2e');
  rect(fh, 5, 6, 2, 21, '#343c54');
  rect(fh, 23, 6, 5, 22, '#1a1e2e');
  rect(fh, 24, 6, 2, 21, '#343c54');
  applyOutline(fh, '#090c16');
  save(fh, OUT_TILES, 'fence_h');

  const fv = createPng(32, 32);
  rect(fv, 13, 0, 6, 32, '#1a1e2e');
  rect(fv, 14, 0, 2, 32, '#343c54');
  rect(fv, 12, 8, 8, 3, '#24293b');
  rect(fv, 12, 22, 8, 3, '#24293b');
  applyOutline(fv, '#090c16');
  save(fv, OUT_TILES, 'fence_v');

  const fp = createPng(32, 32);
  rect(fp, 12, 7, 8, 21, '#1a1e2e');
  rect(fp, 13, 7, 3, 20, '#343c54');
  rect(fp, 11, 6, 10, 2, '#454f69');
  applyOutline(fp, '#090c16');
  save(fp, OUT_TILES, 'fence_post');
}

// Sleek wrought-iron spirit lamp post glowing ELECTRIC CYAN (lantern_0, lantern_1, 32x48)
for (let f = 0; f < 2; f++) {
  const lt = createPng(32, 48);
  // Subtle ambient cyan halo behind glass
  disc(lt, 23, 18, 7 + f, 7 + f, '#1cb5e0', f === 0 ? 45 : 65);
  // Base & post
  rect(lt, 12, 42, 8, 4, '#202738');
  rect(lt, 14, 10, 4, 34, '#202738');
  rect(lt, 15, 10, 1, 33, '#6d7e9e');
  // Sleek bracket arm
  rect(lt, 14, 8, 10, 2, '#202738');
  rect(lt, 15, 8, 8, 1, '#4f6791');
  rect(lt, 22, 9, 2, 4, '#202738');
  // Lantern cage & radiant electric-cyan spirit glass
  rect(lt, 19, 13, 8, 2, '#202738');
  rect(lt, 20, 15, 6, 7, f === 0 ? '#1cb5e0' : '#32c8f2');
  rect(lt, 21, 16, 4, 5, '#5ce8ff');
  setPx(lt, 22 + f, 17, '#d9fbff');
  setPx(lt, 23 - f, 18, '#d9fbff');
  rect(lt, 19, 22, 8, 2, '#202738');
  applyOutline(lt, '#090c16');
  save(lt, OUT_SPRITES, `lantern_${f}`);
}

// ---------- LIFE SPRING SILVER-SAND & ELECTRIC-CYAN GLOWING WATER ----------
for (let v = 0; v < 2; v++) {
  const s = createPng(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const n = tileNoise(x, y, 4, 6100 + v * 41);
      const wave = Math.sin((x + y * 0.4) * 0.25 + v * 2.1) * 0.14;
      const val = n + wave;
      if (val < 0.34) setPx(s, x, y, '#323f54');
      else if (val < 0.68) setPx(s, x, y, '#4a5d78');
      else if (val < 0.88) setPx(s, x, y, '#718aa8');
      else setPx(s, x, y, '#a6c0de');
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
          if (caust > 0.72) setPx(w, x, y, '#1cb5e0');
          else if (caust > 0.3) setPx(w, x, y, '#106380');
          else if (caust > -0.3) setPx(w, x, y, '#0c435c');
          else setPx(w, x, y, '#0a2d42');
        } else {
          if (caust > 0.82) setPx(w, x, y, '#d9fbff');
          else if (caust > 0.48) setPx(w, x, y, '#5ce8ff');
          else if (caust > 0.1) setPx(w, x, y, '#1cb5e0');
          else setPx(w, x, y, '#106380');
        }
      }
    }
    if (deep) {
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2 + f * 0.45;
        setPx(w, Math.round(16 + Math.cos(ang) * 8), Math.round(16 + Math.sin(ang) * 6), '#5ce8ff');
      }
      disc(w, 16, 16, 2, 1.5, '#d9fbff');
    }
    save(w, OUT_TILES, `${deep ? 'water_deep' : 'water_shallow'}_${f}`);
  }
}

// ---------- DOORS, STAIRS, PROPS ----------
function genDoor(name: string, main: string, trim: string, accent: string, runeGlow?: string) {
  const d = createPng(32, 32);
  rect(d, 0, 0, 32, 32, '#111829');
  // Monolith stone archway
  rect(d, 2, 1, 28, 31, '#2a3a5e');
  rect(d, 2, 1, 28, 1, '#4f6791');
  rect(d, 4, 3, 24, 29, '#090c16');
  rect(d, 6, 4, 20, 28, main);
  disc(d, 16, 7, 9, 4, main);
  rect(d, 6, 13, 20, 2, trim);
  rect(d, 6, 24, 20, 2, trim);
  rect(d, 11, 5, 1, 27, '#090c16');
  rect(d, 20, 5, 1, 27, '#090c16');
  rect(d, 21, 16, 3, 3, accent);
  if (runeGlow) {
    // Glowing cyan lock rune across center seam
    rect(d, 14, 16, 4, 4, '#0a2d42');
    rect(d, 15, 17, 2, 2, runeGlow);
    setPx(d, 15, 15, runeGlow, 170);
    setPx(d, 16, 20, runeGlow, 170);
  }
  save(d, OUT_TILES, name);
}
genDoor('door_wood', '#2a2c3b', '#454a61', '#ffd04a');
genDoor('door_iron', '#24324f', '#6d7e9e', '#5ce8ff', '#5ce8ff');
genDoor('door_shortcut', '#1a2338', '#4f6791', '#5ce8ff', '#1cb5e0');

// Blazing Neon-Crimson Boss Door
{
  const bd = createPng(32, 32);
  rect(bd, 0, 0, 32, 32, '#090c16');
  rect(bd, 1, 1, 30, 31, '#380a19');
  rect(bd, 3, 3, 26, 29, '#59162a');
  rect(bd, 5, 5, 22, 25, '#78122f');
  rect(bd, 15, 3, 2, 29, '#090c16');
  rect(bd, 3, 11, 26, 2, '#2e0d1d');
  rect(bd, 3, 22, 26, 2, '#2e0d1d');
  // Blazing neon-crimson vertical sigils
  rect(bd, 8, 13, 3, 7, '#bd1c45');
  rect(bd, 21, 13, 3, 7, '#bd1c45');
  rect(bd, 9, 14, 1, 5, '#ff2e5f');
  rect(bd, 22, 14, 1, 5, '#ff2e5f');
  setPx(bd, 9, 16, '#ff8fa8');
  setPx(bd, 22, 16, '#ff8fa8');
  // Central locked crimson-gold seal
  rect(bd, 12, 15, 8, 4, '#2e0d1d');
  rect(bd, 13, 16, 6, 2, '#ff2e5f');
  setPx(bd, 15, 16, '#ffd04a');
  setPx(bd, 16, 17, '#ff8fa8');
  save(bd, OUT_TILES, 'door_boss');
}

// Stairs Down (abyssal monolith descent with faint cyan beckon)
{
  const st = createPng(32, 32);
  rect(st, 0, 0, 32, 32, '#060810');
  rect(st, 2, 2, 28, 28, '#1a2338');
  for (let i = 0; i < 6; i++) {
    const y = 4 + i * 4;
    const tone = i < 2 ? '#4f6791' : i < 4 ? '#34466b' : '#24324f';
    rect(st, 4 + i, y, 24 - i * 2, 3, tone);
    rect(st, 4 + i, y + 3, 24 - i * 2, 1, '#090c16');
  }
  rect(st, 10, 25, 12, 5, '#060810');
  setPx(st, 15, 27, '#1cb5e0');
  setPx(st, 16, 27, '#5ce8ff');
  save(st, OUT_TILES, 'stairs_down');
}

// Dramatic blue-steel rocky cave mouth with bioluminescent teal moss & cyan portal glint
{
  const cm = createPng(32, 32);
  rect(cm, 0, 0, 32, 32, '#1a2338');
  disc(cm, 16, 18, 15, 14, '#24324f');
  disc(cm, 16, 17, 13, 12, '#34466b');
  disc(cm, 10, 7, 5, 3, '#1a3b3b');
  disc(cm, 22, 8, 5, 3, '#112426');
  disc(cm, 14, 5, 4, 2, '#29615b');
  for (let y = 8; y < 32; y++) {
    for (let x = 6; x < 26; x++) {
      const dx = (x - 16) / 9.5;
      const dy = (y - 30) / 20;
      if (dx * dx + dy * dy <= 0.85) setPx(cm, x, y, '#060810');
      else if (dx * dx + dy * dy <= 1.05) setPx(cm, x, y, '#090c16');
    }
  }
  setPx(cm, 15, 22, '#1cb5e0');
  setPx(cm, 17, 20, '#5ce8ff');
  setPx(cm, 16, 24, '#106380');
  save(cm, OUT_TILES, 'cave_mouth');
}

// Moonlit blue-slate village well with radiant cyan water
{
  const wl = createPng(32, 32);
  disc(wl, 16, 28, 12, 4, '#090c16', 160);
  disc(wl, 16, 22, 10, 6, '#2a3a5e');
  rect(wl, 6, 16, 20, 7, '#34466b');
  rect(wl, 7, 17, 18, 2, '#4f6791');
  rect(wl, 12, 17, 1, 6, '#1a2338');
  rect(wl, 20, 17, 1, 6, '#1a2338');
  disc(wl, 16, 16, 8, 3.5, '#090c16');
  disc(wl, 16, 16.5, 6.5, 2.5, '#106380');
  rect(wl, 13, 16, 5, 1, '#5ce8ff');
  setPx(wl, 15, 16, '#d9fbff');
  rect(wl, 6, 6, 2, 12, '#1a1e2e');
  rect(wl, 24, 6, 2, 12, '#1a1e2e');
  rect(wl, 8, 11, 16, 1, '#454f69');
  // Dark slate shingle roof
  rect(wl, 3, 4, 26, 5, '#222a42');
  rect(wl, 4, 2, 24, 3, '#2c3654');
  rect(wl, 6, 1, 20, 1, '#4f6791');
  rect(wl, 3, 8, 26, 1, '#0f1322');
  applyOutline(wl, '#090c16');
  save(wl, OUT_TILES, 'well');
}

// Monolith Pillar & Rubble
{
  const pl = createPng(32, 32);
  rect(pl, 8, 23, 16, 7, '#090c16');
  rect(pl, 9, 4, 14, 24, '#24324f');
  rect(pl, 10, 4, 4, 24, '#4f6791');
  rect(pl, 19, 4, 4, 24, '#1a2338');
  rect(pl, 7, 2, 18, 4, '#34466b');
  rect(pl, 7, 2, 18, 1, '#738db8');
  rect(pl, 7, 25, 18, 4, '#34466b');
  // Subtle vertical cyan rune mark
  setPx(pl, 15, 12, '#1cb5e0');
  setPx(pl, 15, 14, '#5ce8ff');
  setPx(pl, 15, 16, '#1cb5e0');
  applyOutline(pl, '#090c16');
  save(pl, OUT_TILES, 'pillar');

  const rb = createPng(32, 32);
  disc(rb, 16, 24, 11, 4, '#090c16', 160);
  rect(rb, 6, 18, 8, 7, '#34466b');
  rect(rb, 7, 18, 6, 2, '#738db8');
  rect(rb, 16, 20, 9, 6, '#24324f');
  rect(rb, 12, 14, 6, 5, '#34466b');
  applyOutline(rb, '#090c16');
  save(rb, OUT_TILES, 'rubble');
}

// Pressure plate & Levers
{
  const pp = createPng(32, 32);
  rect(pp, 6, 6, 20, 20, '#090c16');
  rect(pp, 7, 7, 18, 18, '#34466b');
  rect(pp, 8, 8, 16, 2, '#738db8');
  rect(pp, 8, 23, 16, 1, '#1a2338');
  setPx(pp, 8, 8, '#ff2e5f');
  setPx(pp, 23, 8, '#ff2e5f');
  setPx(pp, 8, 23, '#ff2e5f');
  setPx(pp, 23, 23, '#ff2e5f');
  save(pp, OUT_TILES, 'pressure_plate');

  for (const on of [false, true]) {
    const lv = createPng(32, 32);
    rect(lv, 10, 20, 12, 8, '#090c16');
    rect(lv, 11, 21, 10, 6, '#3a465e');
    if (on) {
      rect(lv, 18, 10, 3, 12, '#6d7e9e');
      rect(lv, 17, 7, 5, 5, '#5ce8ff');
      setPx(lv, 19, 8, '#d9fbff');
    } else {
      rect(lv, 11, 10, 3, 12, '#6d7e9e');
      rect(lv, 10, 7, 5, 5, '#ff2e5f');
      setPx(lv, 12, 8, '#ff8fa8');
    }
    save(lv, OUT_TILES, on ? 'lever_on' : 'lever_off');
  }
}

// Floor Traps (32x32 crisp manhwa ink outlines & vivid energy accents)
{
  // 1. Recessed Spike Trap
  const spOff = createPng(32, 32);
  rect(spOff, 5, 5, 22, 22, '#1a2338');
  rect(spOff, 5, 5, 22, 1, '#4f6791');
  rect(spOff, 5, 5, 1, 22, '#3a465e');
  rect(spOff, 5, 26, 22, 1, '#090c16');
  rect(spOff, 26, 5, 1, 22, '#090c16');
  rect(spOff, 7, 7, 18, 18, '#202738');
  rect(spOff, 7, 7, 18, 1, '#090c16');
  rect(spOff, 7, 7, 1, 18, '#090c16');
  const holes = [10, 16, 22];
  for (const hy of holes) {
    for (const hx of holes) {
      disc(spOff, hx, hy, 2.0, 2.0, '#060810');
      setPx(spOff, hx - 1, hy - 1, '#1a2338');
      setPx(spOff, hx, hy + 2, '#4f6791');
      setPx(spOff, hx, hy, '#6d7e9e');
    }
  }
  for (const [rx, ry] of [[6, 6], [25, 6], [6, 25], [25, 25]] as const) {
    setPx(spOff, rx, ry, '#a6b8d6');
  }
  applyOutline(spOff, '#090c16');
  save(spOff, OUT_TILES, 'spike_trap');

  // 2. Armed Spike Trap (razor-bright cold steel + vivid crimson tips)
  const spOn = createPng(32, 32);
  rect(spOn, 5, 6, 22, 21, '#1a2338');
  rect(spOn, 5, 6, 22, 1, '#4f6791');
  rect(spOn, 5, 6, 1, 21, '#3a465e');
  rect(spOn, 5, 26, 22, 1, '#090c16');
  rect(spOn, 26, 6, 1, 21, '#090c16');
  rect(spOn, 7, 8, 18, 17, '#202738');
  rect(spOn, 7, 8, 18, 1, '#090c16');
  for (const [hx, hy] of [[10, 11], [22, 11], [10, 22], [22, 22], [16, 17]] as const) {
    disc(spOn, hx, hy, 1.8, 1.5, '#060810');
  }
  const drawSpike = (bx: number, by: number, h: number) => {
    rect(spOn, bx - 2, by - 1, 5, 2, '#060810');
    for (let i = 0; i < h; i++) {
      const t = i / (h - 1);
      const sy = by - i;
      const halfW = t < 0.25 ? 2 : t < 0.65 ? 1 : 0;
      setPx(spOn, bx - halfW - 1, sy, '#090c16');
      setPx(spOn, bx + halfW + 1, sy, '#090c16');
      for (let dx = -halfW; dx <= halfW; dx++) {
        let col = '#6d7e9e';
        if (dx < 0) col = '#d6e6ff';
        else if (dx === 0 && halfW > 0) col = '#a6b8d6';
        else if (dx > 0) col = '#3a465e';
        else col = '#d6e6ff';
        if (i === h - 1) col = '#ff2e5f';
        else if (i === h - 2 && dx <= 0) col = '#bd1c45';
        setPx(spOn, bx + dx, sy, col);
      }
    }
    setPx(spOn, bx, by - h, '#090c16');
  };
  drawSpike(10, 14, 9);
  drawSpike(16, 13, 10);
  drawSpike(22, 14, 9);
  drawSpike(11, 24, 9);
  drawSpike(21, 24, 9);
  drawSpike(16, 25, 10);
  applyOutline(spOn, '#090c16');
  save(spOn, OUT_TILES, 'spike_trap_armed');

  // 3. Poison Vent (dark cold steel grate with vivid toxic green #3fe065 fissures)
  const pv = createPng(32, 32);
  disc(pv, 16, 16, 11.5, 10.5, '#1a2338');
  disc(pv, 16, 16, 10, 9, '#34466b');
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(ang) * 9.8);
    const ry = Math.round(16 + Math.sin(ang) * 8.8);
    setPx(pv, rx, ry, Math.sin(ang) < 0 ? '#6d7e9e' : '#182138');
  }
  disc(pv, 16, 16, 7.6, 6.8, '#08140d');
  disc(pv, 16, 16, 6.2, 5.2, '#165229');
  disc(pv, 15.5, 16.5, 4.6, 3.8, '#28a84b');
  disc(pv, 15, 15.5, 2.4, 2.0, '#3fe065');
  setPx(pv, 19, 17, '#3fe065');
  setPx(pv, 13, 18, '#3fe065');
  for (const gy of [12, 16, 20]) {
    rect(pv, 9, gy, 14, 2, '#202738');
    rect(pv, 10, gy, 12, 1, '#4f6791');
  }
  rect(pv, 15, 10, 2, 12, '#202738');
  setPx(pv, 15, 11, '#4f6791');
  setPx(pv, 8, 12, '#3fe065');
  setPx(pv, 23, 20, '#3fe065');
  setPx(pv, 11, 23, '#29615b');
  setPx(pv, 21, 9, '#428778');
  for (const [rx, ry] of [[16, 7], [16, 25], [7, 16], [25, 16]] as const) {
    setPx(pv, rx, ry, '#a6b8d6');
  }
  applyOutline(pv, '#090c16');
  save(pv, OUT_TILES, 'poison_vent');

  // 4. Flame Jet (obsidian steel nozzle with blazing neon-crimson/amber core)
  const fj = createPng(32, 32);
  disc(fj, 16, 16, 12.2, 11.2, '#090c16', 180);
  disc(fj, 16, 16, 10, 9.2, '#1a2338');
  disc(fj, 16, 15.5, 8.6, 7.8, '#2a364f');
  for (let i = 0; i < 32; i++) {
    const ang = (i / 32) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(ang) * 8.4);
    const ry = Math.round(15.5 + Math.sin(ang) * 7.6);
    setPx(fj, rx, ry, Math.sin(ang) < -0.1 ? '#6d7e9e' : '#0f1624');
  }
  disc(fj, 16, 15.5, 5.2, 4.4, '#14080e');
  rect(fj, 12, 13, 8, 5, '#59162a');
  rect(fj, 13, 14, 6, 3, '#ff2e5f');
  rect(fj, 14, 14, 4, 2, '#ffd04a');
  setPx(fj, 15, 15, '#fff4c2');
  setPx(fj, 16, 15, '#fff4c2');
  for (const [sx, sy] of [[16, 9], [16, 22], [9, 15], [22, 15]] as const) {
    rect(fj, sx - 1, sy, 3, 2, '#380a19');
    setPx(fj, sx, sy, '#ff2e5f');
  }
  setPx(fj, 11, 11, '#ff2e5f');
  setPx(fj, 21, 11, '#ffd04a');
  setPx(fj, 11, 20, '#bd1c45');
  setPx(fj, 20, 20, '#ff2e5f');
  applyOutline(fj, '#090c16');
  save(fj, OUT_TILES, 'flame_jet');

  // 5. Snare Trap (razor cold-steel jaws with subtle crimson warning core)
  const sn = createPng(32, 32);
  rect(sn, 2, 14, 6, 4, '#34466b');
  rect(sn, 3, 14, 4, 1, '#a6b8d6');
  rect(sn, 24, 14, 6, 4, '#34466b');
  rect(sn, 25, 14, 4, 1, '#a6b8d6');
  rect(sn, 7, 15, 18, 2, '#34466b');
  rect(sn, 15, 8, 2, 16, '#202738');
  disc(sn, 16, 16, 4.2, 3.8, '#1a2338');
  disc(sn, 16, 15.8, 3.2, 2.8, '#4f6791');
  setPx(sn, 15, 15, '#ff2e5f');
  setPx(sn, 16, 16, '#202738');
  for (let i = 0; i < 40; i++) {
    const ang = (i / 40) * Math.PI * 2;
    const rx = Math.round(16 + Math.cos(ang) * 9.5);
    const ry = Math.round(16 + Math.sin(ang) * 8.5);
    const col = Math.sin(ang) < 0 ? '#6d7e9e' : '#3a465e';
    setPx(sn, rx, ry, col);
    setPx(sn, Math.round(16 + Math.cos(ang) * 10.3), Math.round(16 + Math.sin(ang) * 9.3), '#202738');
  }
  const teeth: Array<[number, number, number, number]> = [
    [10, 10, 1, 1], [13, 8, 0, 1], [16, 8, 0, 2], [19, 8, 0, 1], [22, 10, -1, 1],
    [10, 22, 1, -1], [13, 24, 0, -1], [16, 24, 0, -2], [19, 24, 0, -1], [22, 22, -1, -1],
  ];
  for (const [tx, ty, dx, dy] of teeth) {
    setPx(sn, tx, ty, '#a6b8d6');
    setPx(sn, tx + dx, ty + dy, '#d6e6ff');
    setPx(sn, tx + dx, ty, '#6d7e9e');
  }
  rect(sn, 6, 14, 3, 4, '#4f6791');
  rect(sn, 23, 14, 3, 4, '#4f6791');
  setPx(sn, 7, 15, '#d6e6ff');
  setPx(sn, 24, 15, '#d6e6ff');
  applyOutline(sn, '#090c16');
  save(sn, OUT_TILES, 'snare_trap');
}

// Chests & Crates (dark steel-bound dungeon relic coffers)
{
  for (const open of [false, true]) {
    const ch = createPng(32, 32);
    rect(ch, 6, 12, 20, 16, '#090c16');
    rect(ch, 7, 16, 18, 11, '#24324f');
    rect(ch, 7, 16, 18, 2, '#ffd04a');
    if (open) {
      rect(ch, 7, 8, 18, 7, '#131a2e');
      rect(ch, 9, 13, 14, 4, '#ffd04a');
      rect(ch, 13, 14, 6, 2, '#5ce8ff');
    } else {
      rect(ch, 7, 11, 18, 6, '#34466b');
      rect(ch, 7, 11, 18, 1, '#738db8');
      rect(ch, 14, 15, 4, 5, '#e0981b');
      setPx(ch, 15, 17, '#5ce8ff');
    }
    save(ch, OUT_TILES, open ? 'chest_open' : 'chest_closed');
  }

  const cr = createPng(32, 32);
  rect(cr, 6, 8, 20, 20, '#090c16');
  rect(cr, 7, 9, 18, 18, '#2a2c3b');
  rect(cr, 7, 9, 18, 3, '#454a61');
  rect(cr, 9, 12, 14, 12, '#181822');
  for (let i = 0; i < 12; i++) setPx(cr, 9 + i, 12 + i, '#454a61');
  rect(cr, 7, 16, 18, 2, '#3a465e');
  save(cr, OUT_TILES, 'crate');
}

// Stele (System Rune Obelisk), Holographic Cyan System Board Post & Training Dummy
{
  const st = createPng(32, 32);
  rect(st, 9, 5, 14, 24, '#090c16');
  rect(st, 10, 6, 12, 22, '#24324f');
  rect(st, 11, 6, 10, 2, '#738db8');
  rect(st, 13, 10, 6, 2, '#1cb5e0');
  rect(st, 14, 14, 4, 2, '#5ce8ff');
  setPx(st, 15, 14, '#d9fbff');
  rect(st, 13, 18, 6, 2, '#1cb5e0');
  setPx(st, 16, 22, '#6c3ce0');
  save(st, OUT_TILES, 'stele');

  // Sleek holographic CYAN System plinth/monolith with glowing rune screen
  const bp = createPng(32, 32);
  disc(bp, 16, 29, 8, 2.5, '#090c16', 170);
  // Obsidian monolith pedestal
  rect(bp, 11, 24, 10, 4, '#202738');
  rect(bp, 12, 24, 8, 1, '#6d7e9e');
  rect(bp, 13, 19, 6, 6, '#1a2338');
  // Floating holographic screen frame
  rect(bp, 4, 4, 24, 16, '#090c16');
  rect(bp, 5, 5, 22, 14, '#0c1b2e');
  // Glowing cyan frame border
  rect(bp, 5, 5, 22, 1, '#1cb5e0');
  rect(bp, 5, 18, 22, 1, '#1cb5e0');
  rect(bp, 5, 5, 1, 14, '#1cb5e0');
  rect(bp, 26, 5, 1, 14, '#1cb5e0');
  // Corner highlights
  setPx(bp, 5, 5, '#d9fbff');
  setPx(bp, 26, 5, '#d9fbff');
  setPx(bp, 5, 18, '#5ce8ff');
  setPx(bp, 26, 18, '#5ce8ff');
  // Holographic System UI text bars & alert glyph
  rect(bp, 8, 8, 12, 1, '#5ce8ff');
  rect(bp, 8, 11, 15, 1, '#1cb5e0');
  rect(bp, 8, 14, 9, 1, '#1cb5e0');
  rect(bp, 21, 8, 3, 2, '#ff2e5f');
  rect(bp, 20, 14, 4, 2, '#5ce8ff');
  // Projection beam at base
  rect(bp, 13, 20, 6, 1, '#5ce8ff', 170);
  applyOutline(bp, '#090c16');
  save(bp, OUT_TILES, 'board_post');

  // Training Dummy (charcoal-slate armor stand with crisp crimson target)
  const dm = createPng(32, 48);
  rect(dm, 14, 34, 4, 12, '#2a2c3b');
  rect(dm, 9, 43, 14, 3, '#181822');
  rect(dm, 7, 20, 18, 3, '#454a61');
  rect(dm, 10, 16, 12, 19, '#6d7591');
  rect(dm, 11, 16, 6, 18, '#9aa5c2');
  disc(dm, 16, 12, 5, 5, '#9aa5c2');
  disc(dm, 15, 11, 3, 3, '#d6dcf0');
  rect(dm, 10, 29, 12, 2, '#2a2c3b');
  disc(dm, 16, 23, 3.5, 3.5, '#d6dcf0');
  disc(dm, 16, 23, 2, 2, '#ff2e5f');
  applyOutline(dm, '#090c16');
  save(dm, OUT_SPRITES, 'dummy');
}

// ---------- TORCH (high-contrast warm amber pop against cold obsidian!), BLOOD DECALS ----------
for (let f = 0; f < 2; f++) {
  const t = createPng(32, 32);
  disc(t, 16, 10, 6 + f, 6 + f, '#e0981b', f === 0 ? 45 : 65);
  rect(t, 14, 15, 4, 11, '#202738');
  rect(t, 12, 13, 8, 3, '#3a465e');
  rect(t, 13, 13, 6, 1, '#6d7e9e');
  disc(t, 16, 10 + f * 0.5, 3.5, 4.5, '#e0981b');
  disc(t, 16, 9 + (1 - f) * 0.5, 2.5, 3.5, '#ffd04a');
  disc(t, 16, 10, 1.4, 2, '#fff4c2');
  save(t, OUT_SPRITES, `torch_${f}`);
}

for (let v = 1; v <= 3; v++) {
  const b = createPng(32, 32);
  const rnd = makeHash(3000 + v * 111);
  for (let i = 0; i < 12 + v * 5; i++) {
    const x = 16 + Math.round((rnd() - 0.5) * 20);
    const y = 16 + Math.round((rnd() - 0.5) * 16);
    setPx(b, x, y, rnd() < 0.35 ? '#bd1c45' : '#59162a', 200);
    if (rnd() < 0.5) setPx(b, x + 1, y, '#2e0d1d', 175);
  }
  save(b, OUT_SPRITES, `blood_${v}`);
}

// ---------- HERO WEAPON & SHIELD OVERLAYS (crisp #090c16 ink, cold steel #d6e6ff, vivid accents) ----------
function drawLinePx(
  png: PNG,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorFn: (t: number, x: number, y: number) => string,
  width = 1,
) {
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

// Sword (28x28, grip pivot 7,21)
{
  const s = createPng(28, 28);
  rect(s, 3, 24, 3, 2, '#996414');
  rect(s, 4, 23, 2, 2, '#e0981b');
  setPx(s, 3, 24, '#ffd04a');
  drawLinePx(s, 5, 22, 8, 19, (t) => (t < 0.5 ? '#202738' : '#3a465e'), 2);
  setPx(s, 6, 21, '#4f6791');
  setPx(s, 7, 20, '#131a2e');
  drawLinePx(s, 5, 16, 12, 23, (t) => (t > 0.25 && t < 0.75 ? '#ffd04a' : '#e0981b'), 1);
  drawLinePx(s, 6, 16, 12, 22, (t) => (t < 0.3 ? '#ffd04a' : '#996414'), 1);
  for (let i = 0; i <= 14; i++) {
    const bx = 9 + i;
    const by = 19 - i;
    if (i < 13) setPx(s, bx - 1, by - 1, i > 9 ? '#d6e6ff' : '#a6b8d6');
    setPx(s, bx, by, i > 10 ? '#d6e6ff' : '#6d7e9e');
    if (i < 12) setPx(s, bx + 1, by + 1, '#3a465e');
    if (i < 13) {
      setPx(s, bx, by - 1, i > 9 ? '#d6e6ff' : '#a6b8d6');
      setPx(s, bx + 1, by, '#4f6791');
    }
  }
  // Subtle crimson/cyan rune notches on blade core
  setPx(s, 11, 17, '#5ce8ff');
  setPx(s, 12, 16, '#1cb5e0');
  setPx(s, 16, 12, '#1cb5e0');
  setPx(s, 23, 5, '#d6e6ff');
  setPx(s, 24, 4, '#d9fbff');
  applyOutline(s, '#090c16');
  save(s, OUT_SPRITES, 'weapon_sword');
}

// Dagger (24x24, grip pivot 7,17)
{
  const dg = createPng(24, 24);
  rect(dg, 4, 19, 2, 2, '#6d7e9e');
  setPx(dg, 4, 19, '#d6e6ff');
  drawLinePx(dg, 5, 18, 8, 15, () => '#2a2c3b', 2);
  setPx(dg, 6, 17, '#4f6791');
  drawLinePx(dg, 5, 13, 11, 19, (t) => (t > 0.3 && t < 0.7 ? '#a6b8d6' : '#4f6791'), 1);
  for (let i = 0; i <= 8; i++) {
    const bx = 9 + i;
    const by = 15 - i;
    if (i < 7) setPx(dg, bx - 1, by - 1, '#d6e6ff');
    setPx(dg, bx, by, i === 3 ? '#5ce8ff' : '#6d7e9e');
    if (i < 6) setPx(dg, bx + 1, by + 1, '#3a465e');
    if (i < 7) {
      setPx(dg, bx, by - 1, '#a6b8d6');
      setPx(dg, bx + 1, by, '#4f6791');
    }
  }
  setPx(dg, 17, 7, '#d6e6ff');
  setPx(dg, 18, 6, '#d9fbff');
  applyOutline(dg, '#090c16');
  save(dg, OUT_SPRITES, 'weapon_dagger');
}

// Spear (36x36, grip pivot 14,22)
{
  const sp = createPng(36, 36);
  for (let i = 0; i <= 20; i++) {
    const sx = 4 + i;
    const sy = 32 - i;
    const inGrip = i >= 9 && i <= 12;
    setPx(sp, sx, sy, inGrip ? '#1a2338' : '#2a2c3b');
    setPx(sp, sx, sy - 1, inGrip ? '#4f6791' : '#6d7591');
    setPx(sp, sx + 1, sy, inGrip ? '#090c16' : '#181822');
  }
  rect(sp, 3, 32, 2, 2, '#4f6791');
  setPx(sp, 3, 32, '#a6b8d6');
  rect(sp, 23, 10, 3, 3, '#3a465e');
  setPx(sp, 24, 10, '#a6b8d6');
  setPx(sp, 22, 10, '#5ce8ff');
  setPx(sp, 26, 13, '#202738');
  for (let i = 0; i <= 8; i++) {
    const hx = 25 + i;
    const hy = 11 - i;
    if (i <= 1) {
      setPx(sp, hx - 1, hy - 1, '#d6e6ff');
      setPx(sp, hx, hy - 1, '#a6b8d6');
      setPx(sp, hx, hy, '#6d7e9e');
      setPx(sp, hx + 1, hy, '#3a465e');
    } else if (i <= 4) {
      setPx(sp, hx - 1, hy - 2, '#d6e6ff');
      setPx(sp, hx - 1, hy - 1, '#d6e6ff');
      setPx(sp, hx, hy - 1, '#a6b8d6');
      setPx(sp, hx, hy, '#6d7e9e');
      setPx(sp, hx + 1, hy, '#4f6791');
      setPx(sp, hx + 1, hy + 1, '#3a465e');
    } else if (i <= 6) {
      setPx(sp, hx - 1, hy - 1, '#d6e6ff');
      setPx(sp, hx, hy - 1, '#a6b8d6');
      setPx(sp, hx, hy, '#a6b8d6');
      setPx(sp, hx + 1, hy, '#4f6791');
    } else if (i === 7) {
      setPx(sp, hx, hy - 1, '#d6e6ff');
      setPx(sp, hx, hy, '#a6b8d6');
    } else {
      setPx(sp, hx, hy, '#d9fbff');
    }
  }
  applyOutline(sp, '#090c16');
  save(sp, OUT_SPRITES, 'weapon_spear');
}

// Bow (24x28, RIGHT-facing! grip pivot 15,14, string on left at x=8)
{
  const bw = createPng(24, 28);
  for (let y = 4; y <= 23; y++) {
    setPx(bw, 8, y, y % 3 === 0 ? '#5ce8ff' : '#d6dcf0');
  }
  for (let dy = -10; dy <= 10; dy++) {
    const x = Math.round(15 - (dy * dy) / 14.5);
    const y = 14 + dy;
    const isGrip = Math.abs(dy) <= 2;
    setPx(bw, x - 1, y, isGrip ? '#131a2e' : '#2a2c3b');
    setPx(bw, x, y, isGrip ? '#24324f' : '#454a61');
    setPx(bw, x + 1, y, isGrip ? '#4f6791' : '#6d7e9e');
  }
  rect(bw, 7, 3, 2, 2, '#a6b8d6');
  rect(bw, 7, 23, 2, 2, '#a6b8d6');
  setPx(bw, 15, 12, '#6d7e9e');
  setPx(bw, 15, 14, '#5ce8ff');
  setPx(bw, 15, 16, '#6d7e9e');
  applyOutline(bw, '#090c16');
  save(bw, OUT_SPRITES, 'weapon_bow');
}

// Staff of Flame (28x36, grip pivot 12,21)
{
  const st = createPng(28, 36);
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const sx = Math.round(8 + t * 9 + Math.sin(t * Math.PI * 1.4) * 0.8);
    const sy = 33 - i;
    const isGrip = i >= 10 && i <= 14;
    setPx(st, sx - 1, sy, isGrip ? '#131a2e' : '#202738');
    setPx(st, sx, sy, isGrip ? '#3a465e' : '#454a61');
    setPx(st, sx + 1, sy, isGrip ? '#6d7e9e' : '#738db8');
  }
  rect(st, 7, 32, 3, 2, '#4f6791');
  setPx(st, 8, 32, '#a6b8d6');
  setPx(st, 15, 10, '#4f6791');
  setPx(st, 14, 8, '#6d7e9e');
  setPx(st, 14, 7, '#d6e6ff');
  setPx(st, 19, 10, '#4f6791');
  setPx(st, 21, 8, '#6d7e9e');
  setPx(st, 21, 7, '#d6e6ff');
  rect(st, 15, 9, 5, 2, '#3a465e');
  // Vivid crimson-amber flame crystal gem
  setPx(st, 18, 2, '#fff4c2');
  rect(st, 17, 3, 3, 2, '#ffd04a');
  rect(st, 16, 5, 5, 3, '#ff2e5f');
  setPx(st, 17, 5, '#ffd04a');
  setPx(st, 18, 4, '#fff4c2');
  setPx(st, 16, 7, '#bd1c45');
  setPx(st, 20, 7, '#78122f');
  setPx(st, 17, 8, '#78122f');
  setPx(st, 18, 8, '#bd1c45');
  setPx(st, 19, 8, '#78122f');
  applyOutline(st, '#090c16');
  save(st, OUT_SPRITES, 'weapon_staff');
}

// Heavy Tower Shield (24x28, grip pivot 12,14)
{
  const sh = createPng(24, 28);
  rect(sh, 4, 2, 16, 22, '#24324f');
  rect(sh, 5, 24, 14, 2, '#1a2338');
  rect(sh, 6, 4, 12, 19, '#3a465e');
  rect(sh, 6, 4, 5, 18, '#6d7e9e');
  rect(sh, 4, 2, 16, 1, '#d6e6ff');
  rect(sh, 4, 2, 1, 21, '#a6b8d6');
  rect(sh, 19, 3, 1, 21, '#1a2338');
  rect(sh, 6, 25, 12, 1, '#131a2e');
  // Ornate gold & electric-cyan cross crest
  rect(sh, 11, 4, 2, 20, '#e0981b');
  rect(sh, 11, 4, 1, 19, '#ffd04a');
  rect(sh, 5, 12, 14, 2, '#e0981b');
  rect(sh, 5, 12, 13, 1, '#ffd04a');
  rect(sh, 10, 11, 4, 4, '#1cb5e0');
  rect(sh, 11, 11, 2, 3, '#5ce8ff');
  setPx(sh, 11, 11, '#d9fbff');
  setPx(sh, 6, 5, '#d6e6ff');
  setPx(sh, 17, 5, '#a6b8d6');
  setPx(sh, 6, 22, '#a6b8d6');
  setPx(sh, 17, 22, '#6d7e9e');
  applyOutline(sh, '#090c16');
  save(sh, OUT_SPRITES, 'weapon_shield_tower');
  save(sh, OUT_SPRITES, 'weapon_shield');
}

// Round Shield (22x22, grip pivot 11,11)
{
  const ws = createPng(22, 22);
  disc(ws, 10.5, 10.5, 8.6, 8.6, '#3a465e');
  disc(ws, 10, 10, 8.0, 8.0, '#6d7e9e');
  for (let y = 3; y <= 18; y++) {
    for (let x = 3; x <= 18; x++) {
      const dist = Math.hypot(x - 10.5, y - 10.5);
      if (dist <= 6.8) {
        const seam = x === 7 || x === 11 || x === 15;
        const plankCol = seam ? '#131a2e' : x < 7 ? '#454a61' : x < 11 ? '#34466b' : x < 15 ? '#2a364f' : '#202738';
        setPx(ws, x, y, plankCol);
      } else if (dist <= 7.8) {
        setPx(ws, x, y, x + y < 20 ? '#d6e6ff' : '#3a465e');
      }
    }
  }
  disc(ws, 10.5, 10.5, 2.5, 2.5, '#4f6791');
  disc(ws, 10.2, 10.2, 1.8, 1.8, '#a6b8d6');
  setPx(ws, 10, 9, '#d6e6ff');
  setPx(ws, 10, 3, '#d6e6ff');
  setPx(ws, 10, 18, '#6d7e9e');
  setPx(ws, 3, 10, '#d6e6ff');
  setPx(ws, 18, 10, '#6d7e9e');
  applyOutline(ws, '#090c16');
  save(ws, OUT_SPRITES, 'weapon_shield_wood');
}

// Projectiles
for (const [name, tip] of [
  ['proj_arrow_reg', '#d6e6ff'],
  ['proj_arrow_poison', '#3fe065'],
  ['proj_arrow_para', '#5ce8ff'],
] as const) {
  const a = createPng(16, 16);
  rect(a, 2, 7, 11, 2, '#9aa5c2');
  rect(a, 11, 6, 4, 4, tip);
  setPx(a, 15, 7, tip);
  setPx(a, 15, 8, tip);
  rect(a, 1, 5, 3, 2, '#d6dcf0');
  rect(a, 1, 9, 3, 2, '#d6dcf0');
  applyOutline(a, '#090c16');
  save(a, OUT_SPRITES, name);
}
{
  const fb = createPng(20, 20);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      const d = Math.hypot(x - 10, y - 10);
      if (d < 3.2) setPx(fb, x, y, '#fff4c2');
      else if (d < 5.5) setPx(fb, x, y, '#ffd04a');
      else if (d < 7.8) setPx(fb, x, y, '#ff2e5f');
      else if (d < 9.2) setPx(fb, x, y, '#78122f', 210);
    }
  }
  save(fb, OUT_SPRITES, 'proj_fireball');
}

console.log('Korean Dark-Fantasy Manhwa tileset & sprites generated in public/assets/');
