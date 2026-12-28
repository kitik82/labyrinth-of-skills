import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const cliSourceArg = process.argv[2]?.trim();
const RAW_DIR = path.resolve(cliSourceArg && cliSourceArg.length > 0 ? cliSourceArg : 'raw-assets/dark-fantasy');
const FALLBACK_RAW_DIR = path.resolve('raw-assets/manhwa');
const OUT_SPRITES = path.resolve('public/assets/sprites');
const OUT_PORTRAITS = path.resolve('public/assets/portraits');
const OUT_ASSETS = path.resolve('public/assets');

const CONTOUR_RGB: RGB = [11, 12, 16]; // #0b0c10 deep gothic dark-fantasy edge

interface SpriteJob {
  src: string;
  fallbackSrc: string;
  out: string;
  flashOut: string;
  width: number;
  height: number;
  marginTopRatio: number;
  marginBottomRatio: number;
  marginSideRatio: number;
  alignBottom: boolean;
}

interface PortraitJob {
  src: string;
  fallbackSrc: string;
  out: string;
  size: number;
}

const SPRITE_JOBS: SpriteJob[] = [
  {
    src: 'hero_df.png',
    fallbackSrc: 'hero_manhwa.png',
    out: 'hero_body.png',
    flashOut: 'hero_body_flash.png',
    width: 128,
    height: 192,
    marginTopRatio: 0.04,
    marginBottomRatio: 0.02,
    marginSideRatio: 0.05,
    alignBottom: true,
  },
  {
    src: 'broken_man_df.png',
    fallbackSrc: 'broken_man_manhwa.png',
    out: 'broken_man.png',
    flashOut: 'broken_man_flash.png',
    width: 128,
    height: 192,
    marginTopRatio: 0.04,
    marginBottomRatio: 0.02,
    marginSideRatio: 0.05,
    alignBottom: true,
  },
  {
    src: 'dwarf_king_df.png',
    fallbackSrc: 'dwarf_king_manhwa.png',
    out: 'dwarf_king.png',
    flashOut: 'dwarf_king_flash.png',
    width: 128,
    height: 192,
    marginTopRatio: 0.06,
    marginBottomRatio: 0.02,
    marginSideRatio: 0.05,
    alignBottom: true,
  },
  {
    src: 'ainshar_df.png',
    fallbackSrc: 'ainshar_manhwa.png',
    out: 'ainshar.png',
    flashOut: 'ainshar_flash.png',
    width: 128,
    height: 192,
    marginTopRatio: 0.04,
    marginBottomRatio: 0.02,
    marginSideRatio: 0.05,
    alignBottom: true,
  },
  {
    src: 'big_rat_df.png',
    fallbackSrc: 'big_rat_manhwa.png',
    out: 'big_rat.png',
    flashOut: 'big_rat_flash.png',
    width: 128,
    height: 128,
    marginTopRatio: 0.08,
    marginBottomRatio: 0.03,
    marginSideRatio: 0.04,
    alignBottom: true,
  },
  {
    src: 'giant_rat_boss_df.png',
    fallbackSrc: 'giant_rat_boss_manhwa.png',
    out: 'giant_rat_boss.png',
    flashOut: 'giant_rat_boss_flash.png',
    width: 256,
    height: 256,
    marginTopRatio: 0.05,
    marginBottomRatio: 0.02,
    marginSideRatio: 0.04,
    alignBottom: true,
  },
];

const PORTRAIT_JOBS: PortraitJob[] = [
  { src: 'portrait_hero_df.png', fallbackSrc: 'portrait_hero_manhwa.png', out: 'portrait_hero.png', size: 256 },
  { src: 'portrait_broken_man_df.png', fallbackSrc: 'portrait_broken_man_manhwa.png', out: 'portrait_broken_man.png', size: 256 },
  { src: 'portrait_dwarf_df.png', fallbackSrc: 'portrait_dwarf_manhwa.png', out: 'portrait_dwarf.png', size: 256 },
  { src: 'portrait_ainshar_df.png', fallbackSrc: 'portrait_ainshar_manhwa.png', out: 'portrait_ainshar.png', size: 256 },
];

function resolveSourceFile(primary: string, fallback: string): { filePath: string; fileName: string; fromFallback: boolean } | null {
  const primaryPath = path.join(RAW_DIR, primary);
  if (fs.existsSync(primaryPath)) {
    return { filePath: primaryPath, fileName: primary, fromFallback: false };
  }
  const sameDirFallback = path.join(RAW_DIR, fallback);
  if (fs.existsSync(sameDirFallback)) {
    return { filePath: sameDirFallback, fileName: fallback, fromFallback: true };
  }
  const globalFallback = path.join(FALLBACK_RAW_DIR, fallback);
  if (fs.existsSync(globalFallback)) {
    return { filePath: globalFallback, fileName: `manhwa/${fallback}`, fromFallback: true };
  }
  return null;
}

/**
 * Cohesive painterly dark-fantasy color-grade pass for fallback webtoon sources:
 * tones down glossy neon cyan toward tarnished gold / aged jade / smoky slate & adds gentle grain.
 */
function applyDarkFantasyGrade(png: PNG, isTitleArt = false): void {
  const w = png.width;
  const h = png.height;
  const d = png.data;
  const satKeep = isTitleArt ? 0.52 : 0.72;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = d[idx + 3] ?? 0;
      if (a === 0) continue;

      let r = d[idx] ?? 0;
      let g = d[idx + 1] ?? 0;
      let b = d[idx + 2] ?? 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Shift bright neon cyan/electric blue hues into moody silver-gold / aged-slate
      const cyanExcess = Math.min(g, b) - r;
      if (cyanExcess > 14) {
        const k = clamp((cyanExcess - 14) / 100, 0, 1);
        if (isTitleArt) {
          // Glowing cyan runes & shafts -> eerie pale antique-gold / moonlight silver
          const nr = lum * 1.12;
          const ng = lum * 1.02;
          const nb = lum * 0.84;
          r = r * (1 - k * 0.85) + nr * (k * 0.85);
          g = g * (1 - k * 0.85) + ng * (k * 0.85);
          b = b * (1 - k * 0.85) + nb * (k * 0.85);
        } else {
          // Soften cyan rim highlights into cool smoky slate-silver
          const nr = lum * 0.96;
          const ng = lum * 1.0;
          const nb = lum * 1.02;
          r = r * (1 - k * 0.68) + nr * (k * 0.68);
          g = g * (1 - k * 0.68) + ng * (k * 0.68);
          b = b * (1 - k * 0.68) + nb * (k * 0.68);
        }
      }

      // Desaturate slightly for grounded dark-fantasy palette
      r = lum + (r - lum) * satKeep;
      g = lum + (g - lum) * satKeep;
      b = lum + (b - lum) * satKeep;

      // Deeper gothic shadow crush with cold ash-silver & smoky ember undertones
      const normL = lum / 255;
      const shadowW = Math.pow(1 - clamp(normL, 0, 1), 2.2);
      r = r * 0.86 + shadowW * 7;
      g = g * 0.84 + shadowW * 4;
      b = b * 0.82 + shadowW * 5;

      // Subtle fine painterly canvas grain
      let hash = Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 0;
      hash = (hash ^ (hash >>> 13)) >>> 0;
      const grain = ((hash & 0xff) / 255 - 0.5) * (isTitleArt ? 8.5 : 6.0);

      d[idx] = clampByte(r + grain);
      d[idx + 1] = clampByte(g + grain);
      d[idx + 2] = clampByte(b + grain);
    }
  }
}

/**
 * Generates a crisp 256x256 bust portrait directly from a fresh dark-fantasy full-body sprite
 * composited over a smoky charcoal-slate gradient with subtle amber/silver dust motes.
 */
function buildBustPortraitFromSprite(
  spriteFileName: string,
  outName: string,
  size: number,
  seedOffset: number
): boolean {
  const spritePath = path.join(RAW_DIR, spriteFileName);
  if (!fs.existsSync(spritePath)) return false;

  const raw = readPngFile(spritePath);
  const { png: keyed } = removeChromaBackground(raw);
  pruneStraySpecks(keyed);
  const bbox = getOpaqueBBox(keyed, 20);
  if (!bbox) return false;

  // Estimate head horizontal center using top 14% of sprite opaque pixels
  const headEndY = bbox.minY + Math.max(10, Math.round(bbox.height * 0.14));
  let sumX = 0;
  let cnt = 0;
  for (let y = bbox.minY; y < headEndY; y++) {
    for (let x = bbox.minX; x <= bbox.maxX; x++) {
      const a = keyed.data[(y * keyed.width + x) * 4 + 3] ?? 0;
      if (a > 120) {
        sumX += x;
        cnt++;
      }
    }
  }
  const headCenterX = cnt > 0 ? sumX / cnt : bbox.minX + bbox.width * 0.5;

  // Tight square bust framing (head + collar + upper shoulders)
  const cropSide = Math.round(bbox.height * 0.34);
  const half = Math.floor(cropSide / 2);
  const sx = Math.round(headCenterX - half);
  const sy = Math.max(0, bbox.minY - Math.round(cropSide * 0.1));

  const bust = createPng(cropSide, cropSide);
  for (let y = 0; y < cropSide; y++) {
    const srcY = sy + y;
    if (srcY < 0 || srcY >= keyed.height) continue;
    for (let x = 0; x < cropSide; x++) {
      const srcX = sx + x;
      if (srcX < 0 || srcX >= keyed.width) continue;
      const si = (srcY * keyed.width + srcX) * 4;
      const di = (y * cropSide + x) * 4;
      bust.data[di] = keyed.data[si] ?? 0;
      bust.data[di + 1] = keyed.data[si + 1] ?? 0;
      bust.data[di + 2] = keyed.data[si + 2] ?? 0;
      bust.data[di + 3] = keyed.data[si + 3] ?? 0;
    }
  }

  const fg = resizeSmooth(bust, size, size);
  const out = createPng(size, size);

  // Deep soot dark-fantasy backdrop (#18171c -> #050608) behind bust
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / size - 0.5) * 2;
      const ny = (y / size - 0.42) * 2;
      const dist = Math.hypot(nx * 0.95, ny * 0.95);
      const t = clamp(dist / 1.38, 0, 1);
      const bgR = 24 * (1 - t) + 5 * t;
      const bgG = 23 * (1 - t) + 6 * t;
      const bgB = 28 * (1 - t) + 8 * t;
      const di = (y * size + x) * 4;
      out.data[di] = clampByte(bgR);
      out.data[di + 1] = clampByte(bgG);
      out.data[di + 2] = clampByte(bgB);
      out.data[di + 3] = 255;
    }
  }

  // Faint drifting smoldering ember (#a85c28) & cold ash-silver dust motes in backdrop
  let rng = (seedOffset * 2654435761) >>> 0;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 0x100000000;
  };
  for (let i = 0; i < 16; i++) {
    const mx = Math.floor(nextRand() * size);
    const my = Math.floor(nextRand() * size);
    const mr = 2 + Math.floor(nextRand() * 4);
    const isWarm = i % 3 !== 0;
    const er = isWarm ? 168 : 136;
    const eg = isWarm ? 92 : 146;
    const eb = isWarm ? 40 : 158;
    for (let dy = -mr; dy <= mr; dy++) {
      const py = my + dy;
      if (py < 0 || py >= size) continue;
      for (let dx = -mr; dx <= mr; dx++) {
        const px = mx + dx;
        if (px < 0 || px >= size) continue;
        const dd = Math.hypot(dx, dy) / mr;
        if (dd >= 1) continue;
        const alpha = (1 - dd) * (1 - dd) * 0.24;
        const di = (py * size + px) * 4;
        out.data[di] = clampByte((out.data[di] ?? 0) + er * alpha);
        out.data[di + 1] = clampByte((out.data[di + 1] ?? 0) + eg * alpha);
        out.data[di + 2] = clampByte((out.data[di + 2] ?? 0) + eb * alpha);
      }
    }
  }

  // Composite foreground bust smoothly over smoky backdrop
  for (let i = 0; i < size * size * 4; i += 4) {
    const fa = (fg.data[i + 3] ?? 0) / 255;
    if (fa <= 0) continue;
    const inv = 1 - fa;
    out.data[i] = clampByte((fg.data[i] ?? 0) * fa + (out.data[i] ?? 0) * inv);
    out.data[i + 1] = clampByte((fg.data[i + 1] ?? 0) * fa + (out.data[i + 1] ?? 0) * inv);
    out.data[i + 2] = clampByte((fg.data[i + 2] ?? 0) * fa + (out.data[i + 2] ?? 0) * inv);
    out.data[i + 3] = 255;
  }

  writePngFile(path.join(OUT_PORTRAITS, outName), out);
  console.log(`[OK] ${outName} (bust crop from ${spriteFileName}) -> out ${size}x${size}`);
  return true;
}

type RGB = [number, number, number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function colorDist(r: number, g: number, b: number, ref: RGB): number {
  const dr = r - ref[0];
  const dg = g - ref[1];
  const db = b - ref[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function magentaScore(r: number, g: number, b: number): number {
  return Math.min(r, b) - g;
}

function isStronglyMagenta(r: number, g: number, b: number): boolean {
  return r > 180 && b > 180 && g < 110 && magentaScore(r, g, b) > 75;
}

function readPngFile(filePath: string): PNG {
  const buf = fs.readFileSync(filePath);
  return PNG.sync.read(buf);
}

function writePngFile(filePath: string, png: PNG): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function createPng(w: number, h: number): PNG {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

/**
 * Detects corner chroma-key background color from the 4 corners,
 * falling back to pure #FF00FF if corners are inconsistent or non-magenta.
 */
function detectCornerKeyColor(png: PNG): RGB {
  const w = png.width;
  const h = png.height;
  const d = png.data;
  const patch = Math.max(1, Math.min(6, Math.floor(Math.min(w, h) * 0.02)));

  const corners: Array<[number, number]> = [
    [0, 0],
    [w - patch, 0],
    [0, h - patch],
    [w - patch, h - patch],
  ];

  const samples: RGB[] = [];
  for (const [cx, cy] of corners) {
    let rs = 0;
    let gs = 0;
    let bs = 0;
    let cnt = 0;
    for (let y = cy; y < cy + patch; y++) {
      for (let x = cx; x < cx + patch; x++) {
        const idx = (y * w + x) * 4;
        const a = d[idx + 3] ?? 0;
        if (a < 16) continue;
        rs += d[idx] ?? 0;
        gs += d[idx + 1] ?? 0;
        bs += d[idx + 2] ?? 0;
        cnt++;
      }
    }
    if (cnt > 0) {
      const avg: RGB = [rs / cnt, gs / cnt, bs / cnt];
      if (magentaScore(avg[0], avg[1], avg[2]) > 55) {
        samples.push(avg);
      }
    }
  }

  if (samples.length === 0) {
    return [255, 0, 255];
  }

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const s of samples) {
    rSum += s[0];
    gSum += s[1];
    bSum += s[2];
  }
  return [
    Math.round(rSum / samples.length),
    Math.round(gSum / samples.length),
    Math.round(bSum / samples.length),
  ];
}

function isBgCandidate(r: number, g: number, b: number, a: number, key: RGB): boolean {
  if (a < 16) return true;
  const dist = colorDist(r, g, b, key);
  const mag = magentaScore(r, g, b);
  if (dist < 78) return true;
  if (mag > 82 && r > 145 && b > 145 && g < 135) return true;
  if (dist < 118 && mag > 52 && Math.abs(r - b) < 75) return true;
  return false;
}

/**
 * Flood-fill chroma-key removal from image borders + enclosed strongly-magenta pockets,
 * followed by anti-aliased edge despill and feathering.
 */
function removeChromaBackground(src: PNG): { png: PNG; keyColor: RGB; removedPct: number } {
  const w = src.width;
  const h = src.height;
  const total = w * h;
  const out = createPng(w, h);
  out.data.set(src.data);
  const d = out.data;

  const keyColor = detectCornerKeyColor(src);
  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const tryPush = (x: number, y: number, allowInteriorStrict: boolean): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (removed[p] !== 0) return;
    const idx = p * 4;
    const r = d[idx] ?? 0;
    const g = d[idx + 1] ?? 0;
    const b = d[idx + 2] ?? 0;
    const a = d[idx + 3] ?? 0;
    const hit = allowInteriorStrict
      ? isStronglyMagenta(r, g, b) || a < 16
      : isBgCandidate(r, g, b, a, keyColor);
    if (hit) {
      removed[p] = 1;
      queue[qTail++] = p;
    }
  };

  // Seed flood-fill from all four borders
  for (let x = 0; x < w; x++) {
    tryPush(x, 0, false);
    tryPush(x, h - 1, false);
  }
  for (let y = 1; y < h - 1; y++) {
    tryPush(0, y, false);
    tryPush(w - 1, y, false);
  }

  // BFS outward across border-connected background
  while (qHead < qTail) {
    const p = queue[qHead++]!;
    const x = p % w;
    const y = (p / w) | 0;
    if (x > 0) tryPush(x - 1, y, false);
    if (x + 1 < w) tryPush(x + 1, y, false);
    if (y > 0) tryPush(x, y - 1, false);
    if (y + 1 < h) tryPush(x, y + 1, false);
  }

  // Seed enclosed interior pockets (gaps between legs, arms, tail) where strongly magenta
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (removed[p] !== 0) continue;
      const idx = p * 4;
      const r = d[idx] ?? 0;
      const g = d[idx + 1] ?? 0;
      const b = d[idx + 2] ?? 0;
      if (isStronglyMagenta(r, g, b)) {
        removed[p] = 1;
        queue[qTail++] = p;
      }
    }
  }

  // Expand slightly from interior pockets with soft candidate check
  while (qHead < qTail) {
    const p = queue[qHead++]!;
    const x = p % w;
    const y = (p / w) | 0;
    if (x > 0) tryPush(x - 1, y, false);
    if (x + 1 < w) tryPush(x + 1, y, false);
    if (y > 0) tryPush(x, y - 1, false);
    if (y + 1 < h) tryPush(x, y + 1, false);
  }

  // Zero out removed pixels
  let removedCount = 0;
  for (let p = 0; p < total; p++) {
    if (removed[p] !== 0) {
      const idx = p * 4;
      d[idx] = 0;
      d[idx + 1] = 0;
      d[idx + 2] = 0;
      d[idx + 3] = 0;
      removedCount++;
    }
  }

  // Build distance-to-background flag (1..2 px boundary) for anti-aliased despill
  const nearBg = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (removed[p] !== 0) continue;
      let distFlag = 0;
      if (
        (x > 0 && removed[p - 1] !== 0) ||
        (x + 1 < w && removed[p + 1] !== 0) ||
        (y > 0 && removed[p - w] !== 0) ||
        (y + 1 < h && removed[p + w] !== 0)
      ) {
        distFlag = 1;
      } else {
        outer: for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            if (removed[ny * w + nx] !== 0) {
              distFlag = 2;
              break outer;
            }
          }
        }
      }
      nearBg[p] = distFlag;
    }
  }

  // Edge despill & smooth alpha feathering against subtle #101116 dark-fantasy edge
  const [inkR, inkG, inkB] = CONTOUR_RGB;

  for (let p = 0; p < total; p++) {
    const flag = nearBg[p] ?? 0;
    if (flag === 0) continue;
    const idx = p * 4;
    const r = d[idx] ?? 0;
    const g = d[idx + 1] ?? 0;
    const b = d[idx + 2] ?? 0;
    const a = d[idx + 3] ?? 0;
    if (a === 0) continue;

    const spill = magentaScore(r, g, b);
    const dist = colorDist(r, g, b, keyColor);

    if (spill > 10) {
      // Remove excess red/blue magenta spill relative to green channel
      const strength = flag === 1 ? 0.92 : 0.6;
      const neutralFloor = Math.min(r, b) - spill * strength;
      const targetMax = Math.max(g + 8, neutralFloor);
      const despR = Math.min(r, targetMax + (r > b ? Math.min(24, (r - b) * 0.35) : 0));
      const despB = Math.min(b, targetMax + (b > r ? Math.min(24, (b - r) * 0.35) : 0));

      // Gently blend despilled edge pixels toward #101116 when strongly fringe-tinted
      const inkMix = clamp((spill - 20) / 100, 0, flag === 1 ? 0.48 : 0.22);
      d[idx] = clampByte(despR * (1 - inkMix) + inkR * inkMix);
      d[idx + 1] = clampByte(g * (1 - inkMix) + inkG * inkMix);
      d[idx + 2] = clampByte(despB * (1 - inkMix) + inkB * inkMix);

      // Smooth alpha feather on outer 1px semi-magenta pixels
      if (flag === 1 && (dist < 165 || spill > 36)) {
        const feather = clamp((dist - 70) / 95, 0, 1) * clamp(1 - (spill - 42) / 110, 0.08, 1);
        d[idx + 3] = clampByte(a * feather);
      } else if (flag === 2 && spill > 55 && dist < 145) {
        d[idx + 3] = clampByte(a * clamp((dist - 65) / 85, 0.4, 1));
      }
    }
  }

  return { png: out, keyColor, removedPct: (removedCount / total) * 100 };
}

/**
 * Removes tiny detached stray specks (AI dust artifacts) before computing tight bounds.
 */
function pruneStraySpecks(png: PNG): void {
  const w = png.width;
  const h = png.height;
  const total = w * h;
  const d = png.data;

  const visited = new Uint8Array(total);
  const components: number[][] = [];
  let maxSize = 0;

  const stack: number[] = [];
  for (let p = 0; p < total; p++) {
    if (visited[p] !== 0) continue;
    if ((d[p * 4 + 3] ?? 0) < 28) continue;

    const comp: number[] = [];
    visited[p] = 1;
    stack.push(p);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      const x = cur % w;
      const y = (cur / w) | 0;
      const neighbors: number[] = [];
      if (x > 0) neighbors.push(cur - 1);
      if (x + 1 < w) neighbors.push(cur + 1);
      if (y > 0) neighbors.push(cur - w);
      if (y + 1 < h) neighbors.push(cur + w);
      for (const np of neighbors) {
        if (visited[np] === 0 && (d[np * 4 + 3] ?? 0) >= 28) {
          visited[np] = 1;
          stack.push(np);
        }
      }
    }
    components.push(comp);
    if (comp.length > maxSize) maxSize = comp.length;
  }

  const minKeep = Math.max(12, Math.floor(maxSize * 0.004));
  for (const comp of components) {
    if (comp.length < minKeep) {
      for (const p of comp) {
        const idx = p * 4;
        d[idx] = 0;
        d[idx + 1] = 0;
        d[idx + 2] = 0;
        d[idx + 3] = 0;
      }
    }
  }
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

function getOpaqueBBox(png: PNG, alphaThreshold = 20): BBox | null {
  const w = png.width;
  const h = png.height;
  const d = png.data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = d[(y * w + x) * 4 + 3] ?? 0;
      if (a >= alphaThreshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function cropPng(src: PNG, sx: number, sy: number, sw: number, sh: number): PNG {
  const out = createPng(sw, sh);
  for (let y = 0; y < sh; y++) {
    const srcY = clamp(sy + y, 0, src.height - 1);
    for (let x = 0; x < sw; x++) {
      const srcX = clamp(sx + x, 0, src.width - 1);
      const sIdx = (srcY * src.width + srcX) * 4;
      const dIdx = (y * sw + x) * 4;
      out.data[dIdx] = src.data[sIdx] ?? 0;
      out.data[dIdx + 1] = src.data[sIdx + 1] ?? 0;
      out.data[dIdx + 2] = src.data[sIdx + 2] ?? 0;
      out.data[dIdx + 3] = src.data[sIdx + 3] ?? 0;
    }
  }
  return out;
}

/**
 * Smooth premultiplied-alpha resampler:
 * - Uses exact fractional box/area averaging when downscaling (keeps ink lines razor crisp without aliasing).
 * - Uses smooth bilinear filtering when upscaling.
 */
function resizeSmooth(src: PNG, dstW: number, dstH: number): PNG {
  const out = createPng(dstW, dstH);
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;
  const dd = out.data;

  const scaleX = sw / dstW;
  const scaleY = sh / dstH;

  if (scaleX >= 1 && scaleY >= 1) {
    // Premultiplied area-average downscale
    for (let dy = 0; dy < dstH; dy++) {
      const y0 = dy * scaleY;
      const y1 = Math.min(sh, (dy + 1) * scaleY);
      const iy0 = Math.floor(y0);
      const iy1 = Math.min(sh - 1, Math.ceil(y1) - 1);

      for (let dx = 0; dx < dstW; dx++) {
        const x0 = dx * scaleX;
        const x1 = Math.min(sw, (dx + 1) * scaleX);
        const ix0 = Math.floor(x0);
        const ix1 = Math.min(sw - 1, Math.ceil(x1) - 1);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let aSum = 0;
        let wSum = 0;

        for (let sy = iy0; sy <= iy1; sy++) {
          const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
          if (wy <= 0) continue;
          for (let sx = ix0; sx <= ix1; sx++) {
            const wx = Math.min(x1, sx + 1) - Math.max(x0, sx);
            if (wx <= 0) continue;
            const weight = wx * wy;
            const sIdx = (sy * sw + sx) * 4;
            const al = (sd[sIdx + 3] ?? 0) / 255;
            rSum += (sd[sIdx] ?? 0) * al * weight;
            gSum += (sd[sIdx + 1] ?? 0) * al * weight;
            bSum += (sd[sIdx + 2] ?? 0) * al * weight;
            aSum += al * weight;
            wSum += weight;
          }
        }

        const dIdx = (dy * dstW + dx) * 4;
        if (wSum > 0 && aSum > 1e-6) {
          const avgA = aSum / wSum;
          dd[dIdx] = clampByte(rSum / aSum);
          dd[dIdx + 1] = clampByte(gSum / aSum);
          dd[dIdx + 2] = clampByte(bSum / aSum);
          dd[dIdx + 3] = clampByte(avgA * 255);
        }
      }
    }
    return out;
  }

  // Smooth premultiplied bilinear interpolation (upscale or mixed scale)
  for (let dy = 0; dy < dstH; dy++) {
    const syf = clamp((dy + 0.5) * scaleY - 0.5, 0, sh - 1);
    const y0 = Math.floor(syf);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = syf - y0;

    for (let dx = 0; dx < dstW; dx++) {
      const sxf = clamp((dx + 0.5) * scaleX - 0.5, 0, sw - 1);
      const x0 = Math.floor(sxf);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sxf - x0;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      const a00 = (sd[i00 + 3] ?? 0) / 255;
      const a10 = (sd[i10 + 3] ?? 0) / 255;
      const a01 = (sd[i01 + 3] ?? 0) / 255;
      const a11 = (sd[i11 + 3] ?? 0) / 255;

      const aSum = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      const dIdx = (dy * dstW + dx) * 4;
      if (aSum > 1e-6) {
        const r =
          (sd[i00] ?? 0) * a00 * w00 +
          (sd[i10] ?? 0) * a10 * w10 +
          (sd[i01] ?? 0) * a01 * w01 +
          (sd[i11] ?? 0) * a11 * w11;
        const g =
          (sd[i00 + 1] ?? 0) * a00 * w00 +
          (sd[i10 + 1] ?? 0) * a10 * w10 +
          (sd[i01 + 1] ?? 0) * a01 * w01 +
          (sd[i11 + 1] ?? 0) * a11 * w11;
        const b =
          (sd[i00 + 2] ?? 0) * a00 * w00 +
          (sd[i10 + 2] ?? 0) * a10 * w10 +
          (sd[i01 + 2] ?? 0) * a01 * w01 +
          (sd[i11 + 2] ?? 0) * a11 * w11;
        dd[dIdx] = clampByte(r / aSum);
        dd[dIdx + 1] = clampByte(g / aSum);
        dd[dIdx + 2] = clampByte(b / aSum);
        dd[dIdx + 3] = clampByte(aSum * 255);
      }
    }
  }
  return out;
}

/**
 * Adds a refined, subtle anti-aliased #101116 edge contour underneath painterly silhouettes.
 */
function applySubtleInkContour(png: PNG): void {
  const w = png.width;
  const h = png.height;
  const orig = new Uint8Array(png.data);
  const d = png.data;
  const [inkR, inkG, inkB] = CONTOUR_RGB;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const curA = (orig[idx + 3] ?? 0) / 255;
      if (curA > 0.88) continue;

      let maxCardinal = 0;
      if (x > 0) maxCardinal = Math.max(maxCardinal, (orig[idx - 4 + 3] ?? 0) / 255);
      if (x + 1 < w) maxCardinal = Math.max(maxCardinal, (orig[idx + 4 + 3] ?? 0) / 255);
      if (y > 0) maxCardinal = Math.max(maxCardinal, (orig[idx - w * 4 + 3] ?? 0) / 255);
      if (y + 1 < h) maxCardinal = Math.max(maxCardinal, (orig[idx + w * 4 + 3] ?? 0) / 255);

      let maxDiag = 0;
      if (x > 0 && y > 0) maxDiag = Math.max(maxDiag, (orig[idx - w * 4 - 4 + 3] ?? 0) / 255);
      if (x + 1 < w && y > 0) maxDiag = Math.max(maxDiag, (orig[idx - w * 4 + 4 + 3] ?? 0) / 255);
      if (x > 0 && y + 1 < h) maxDiag = Math.max(maxDiag, (orig[idx + w * 4 - 4 + 3] ?? 0) / 255);
      if (x + 1 < w && y + 1 < h) maxDiag = Math.max(maxDiag, (orig[idx + w * 4 + 4 + 3] ?? 0) / 255);

      const underA = clamp(Math.max(maxCardinal * 0.44, maxDiag * 0.2), 0, 0.52);
      if (underA <= 0.04) continue;

      // Porter-Duff source-over: original pixel over subtle dark contour
      const outA = curA + underA * (1 - curA);
      if (outA <= 1e-6) continue;
      const r = ((orig[idx] ?? 0) * curA + inkR * underA * (1 - curA)) / outA;
      const g = ((orig[idx + 1] ?? 0) * curA + inkG * underA * (1 - curA)) / outA;
      const b = ((orig[idx + 2] ?? 0) * curA + inkB * underA * (1 - curA)) / outA;
      d[idx] = clampByte(r);
      d[idx + 1] = clampByte(g);
      d[idx + 2] = clampByte(b);
      d[idx + 3] = clampByte(outA * 255);
    }
  }
}

/**
 * Generates a pure-white hit-flash silhouette preserving smooth anti-aliased alpha.
 */
function buildFlashSilhouette(src: PNG): PNG {
  const out = createPng(src.width, src.height);
  const sd = src.data;
  const dd = out.data;
  for (let i = 0; i < sd.length; i += 4) {
    const a = sd[i + 3] ?? 0;
    if (a > 0) {
      dd[i] = 255;
      dd[i + 1] = 255;
      dd[i + 2] = 255;
      dd[i + 3] = a;
    }
  }
  return out;
}

function processSprite(job: SpriteJob): boolean {
  const resolved = resolveSourceFile(job.src, job.fallbackSrc);
  if (!resolved) {
    console.warn(`[WARN] Missing sprite source: ${job.src} (fallback: ${job.fallbackSrc}) in ${RAW_DIR}`);
    return false;
  }

  const raw = readPngFile(resolved.filePath);
  const { png: keyed, keyColor, removedPct } = removeChromaBackground(raw);
  pruneStraySpecks(keyed);

  const bbox = getOpaqueBBox(keyed, 20);
  if (!bbox) {
    console.warn(`[WARN] Entire image became transparent for ${resolved.fileName} — skipped`);
    return false;
  }

  const cropped = cropPng(keyed, bbox.minX, bbox.minY, bbox.width, bbox.height);

  const padSide = Math.round(job.width * job.marginSideRatio);
  const padTop = Math.round(job.height * job.marginTopRatio);
  const padBottom = Math.round(job.height * job.marginBottomRatio);
  const availW = Math.max(1, job.width - padSide * 2);
  const availH = Math.max(1, job.height - padTop - padBottom);

  const fitScale = Math.min(availW / cropped.width, availH / cropped.height);
  const scaledW = Math.max(1, Math.round(cropped.width * fitScale));
  const scaledH = Math.max(1, Math.round(cropped.height * fitScale));

  const scaled = resizeSmooth(cropped, scaledW, scaledH);
  const canvas = createPng(job.width, job.height);

  const offsetX = Math.floor((job.width - scaledW) / 2);
  const offsetY = job.alignBottom
    ? job.height - padBottom - scaledH
    : Math.floor((job.height - scaledH) / 2);

  for (let y = 0; y < scaledH; y++) {
    const dy = offsetY + y;
    if (dy < 0 || dy >= job.height) continue;
    for (let x = 0; x < scaledW; x++) {
      const dx = offsetX + x;
      if (dx < 0 || dx >= job.width) continue;
      const sIdx = (y * scaledW + x) * 4;
      const dIdx = (dy * job.width + dx) * 4;
      canvas.data[dIdx] = scaled.data[sIdx] ?? 0;
      canvas.data[dIdx + 1] = scaled.data[sIdx + 1] ?? 0;
      canvas.data[dIdx + 2] = scaled.data[sIdx + 2] ?? 0;
      canvas.data[dIdx + 3] = scaled.data[sIdx + 3] ?? 0;
    }
  }

  applySubtleInkContour(canvas);
  if (resolved.fromFallback) {
    applyDarkFantasyGrade(canvas, false);
  }
  const flash = buildFlashSilhouette(canvas);

  writePngFile(path.join(OUT_SPRITES, job.out), canvas);
  writePngFile(path.join(OUT_SPRITES, job.flashOut), flash);

  const finalBox = getOpaqueBBox(canvas, 20);
  const covPct = finalBox
    ? (((finalBox.width * finalBox.height) / (job.width * job.height)) * 100).toFixed(1)
    : '0.0';
  const boxStr = finalBox
    ? `${finalBox.minX},${finalBox.minY}..${finalBox.maxX},${finalBox.maxY} (${finalBox.width}x${finalBox.height})`
    : 'empty';

  console.log(
    `[OK] ${job.out} (+flash) <- ${resolved.fileName} | src ${raw.width}x${raw.height} key=(${keyColor.join(',')}) bg=${removedPct.toFixed(1)}% -> out ${job.width}x${job.height} bbox=${boxStr} cov=${covPct}%`
  );
  return true;
}

const PORTRAIT_AUTO_CROP: Record<string, string> = {
  'portrait_hero.png': 'hero_df.png',
  'portrait_broken_man.png': 'broken_man_df.png',
};

function processPortrait(job: PortraitJob): boolean {
  const primaryPath = path.join(RAW_DIR, job.src);
  if (!fs.existsSync(primaryPath)) {
    const autoSrc = PORTRAIT_AUTO_CROP[job.out];
    if (autoSrc && buildBustPortraitFromSprite(autoSrc, job.out, job.size, job.out.length * 17)) {
      return true;
    }
  }

  const resolved = resolveSourceFile(job.src, job.fallbackSrc);
  if (!resolved) {
    console.warn(`[WARN] Missing portrait source: ${job.src} (fallback: ${job.fallbackSrc}) in ${RAW_DIR}`);
    return false;
  }

  const raw = readPngFile(resolved.filePath);
  const sq = Math.min(raw.width, raw.height);
  const sx = Math.floor((raw.width - sq) / 2);
  const sy = Math.floor((raw.height - sq) / 2);

  const cropped = cropPng(raw, sx, sy, sq, sq);
  const resized = resizeSmooth(cropped, job.size, job.size);
  if (resolved.fromFallback) {
    applyDarkFantasyGrade(resized, false);
  }
  writePngFile(path.join(OUT_PORTRAITS, job.out), resized);

  const box = getOpaqueBBox(resized, 20);
  const covPct = box
    ? (((box.width * box.height) / (job.size * job.size)) * 100).toFixed(1)
    : '0.0';
  console.log(
    `[OK] ${job.out} <- ${resolved.fileName}${resolved.fromFallback ? ' [graded]' : ''} | src ${raw.width}x${raw.height} crop=${sq}x${sq} -> out ${job.size}x${job.size} cov=${covPct}%`
  );
  return true;
}

function copyTitleArt(): boolean {
  const resolved = resolveSourceFile('title_bg_df.png', 'title_bg_manhwa.png');
  if (!resolved) {
    console.warn(`[WARN] Missing title art source: title_bg_df.png (fallback: title_bg_manhwa.png) in ${RAW_DIR}`);
    return false;
  }
  const destPath = path.join(OUT_ASSETS, 'title_bg_manhwa.png');
  fs.mkdirSync(OUT_ASSETS, { recursive: true });
  if (resolved.fromFallback) {
    const img = readPngFile(resolved.filePath);
    applyDarkFantasyGrade(img, true);
    writePngFile(destPath, img);
  } else {
    fs.copyFileSync(resolved.filePath, destPath);
  }
  const info = readPngFile(destPath);
  const stats = fs.statSync(destPath);
  console.log(
    `[OK] title_bg_manhwa.png <- ${resolved.fileName}${resolved.fromFallback ? ' [graded]' : ''} | ${info.width}x${info.height} (${(stats.size / 1024).toFixed(1)} KB)`
  );
  return true;
}

function main(): void {
  console.log(`Processing dark-fantasy painterly sprites & portraits from ${RAW_DIR}`);
  if (!fs.existsSync(RAW_DIR)) {
    console.warn(`[WARN] Source directory does not exist yet: ${RAW_DIR}`);
    console.warn('       Place raw dark-fantasy PNGs there (or pass a directory arg) and re-run this script.');
    return;
  }

  let okCount = 0;
  let missCount = 0;

  for (const job of SPRITE_JOBS) {
    if (processSprite(job)) okCount++;
    else missCount++;
  }
  for (const job of PORTRAIT_JOBS) {
    if (processPortrait(job)) okCount++;
    else missCount++;
  }
  if (copyTitleArt()) okCount++;
  else missCount++;

  console.log(`Done: ${okCount} processed, ${missCount} missing/skipped.`);
}

main();
