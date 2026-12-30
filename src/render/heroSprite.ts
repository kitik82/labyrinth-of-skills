import type { CharacterAppearance, OutfitId } from '../core/types/index.ts';
import { ITEMS } from '../content/items.ts';
import { assets } from './assets.ts';

export interface HeroGearVisual {
  activeWeaponId?: string | null;
  secondaryWeaponId?: string | null;
  offHandId?: string | null;
}

export const GENDERS: Array<{ id: CharacterAppearance['gender']; label: string }> = [
  { id: 'male', label: 'Мужской' },
  { id: 'female', label: 'Женский' },
];

export const OUTFITS: Array<{ id: OutfitId; label: string; subtitle: string }> = [
  { id: 'wanderer', label: 'Плащ путника', subtitle: 'Капюшон и плащ' },
  { id: 'mercenary', label: 'Куртка наёмника', subtitle: 'Без капюшона' },
  { id: 'ranger', label: 'Костюм следопыта', subtitle: 'Шарф и накидка' },
  { id: 'acolyte', label: 'Дорожная мантия', subtitle: 'Высокий ворот' },
];

const OUTFIT_ORDER: OutfitId[] = ['wanderer', 'mercenary', 'ranger', 'acolyte'];

const OUTFIT_NATIVE_HEX: Record<OutfitId, string> = {
  wanderer: '#4a3222',
  mercenary: '#373a42',
  ranger: '#2e4731',
  acolyte: '#2b3648',
};

export function getOutfitLabel(id?: OutfitId): string {
  return OUTFITS.find((o) => o.id === id)?.label ?? OUTFITS[0]!.label;
}

export const CLOAK_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#373a42', label: 'Сланец' },
  { hex: '#4a3222', label: 'Дорожный бурый' },
  { hex: '#2e4731', label: 'Болотный мох' },
  { hex: '#6b1d28', label: 'Багряный' },
  { hex: '#2b3648', label: 'Полуночный' },
  { hex: '#666057', label: 'Пепельный' },
];

export const SKIN_TONES: Array<{ hex: string; label: string }> = [
  { hex: '#edd3bc', label: 'Бледная' },
  { hex: '#e3bfa1', label: 'Светлая' },
  { hex: '#c99672', label: 'Обычная' },
  { hex: '#8a6f4e', label: 'Смуглая' },
];

export const HAIR_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#261b16', label: 'Вороной' },
  { hex: '#694630', label: 'Каштановый' },
  { hex: '#8f4b2c', label: 'Медный' },
  { hex: '#b89c72', label: 'Русый' },
  { hex: '#b2b6be', label: 'Седой' },
];

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#4a3222';
  const n = parseInt(clean.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function tintPreserveLum(r: number, g: number, b: number, target: RGB, strength = 0.85, baseLum = 0.27): RGB {
  const lum = luminance(r, g, b);
  const targetLum = Math.max(0.08, luminance(target[0], target[1], target[2]));
  const scale = Math.min(2.2, Math.max(0.18, (lum / Math.max(0.12, baseLum)) * (0.45 + targetLum * 0.65)));
  const nr = Math.min(255, target[0] * scale);
  const ng = Math.min(255, target[1] * scale);
  const nb = Math.min(255, target[2] * scale);
  return [
    clampByte(r * (1 - strength) + nr * strength),
    clampByte(g * (1 - strength) + ng * strength),
    clampByte(b * (1 - strength) + nb * strength),
  ];
}

function shiftSkinRgb(r: number, g: number, b: number, target: RGB, ref: RGB = [201, 150, 114]): RGB {
  const rx = Math.max(0.55, Math.min(1.45, target[0] / ref[0]));
  const gx = Math.max(0.55, Math.min(1.45, target[1] / ref[1]));
  const bx = Math.max(0.55, Math.min(1.45, target[2] / ref[2]));
  return [clampByte(r * rx), clampByte(g * gx), clampByte(b * bx)];
}

function resolveOutfit(a: CharacterAppearance): OutfitId {
  return a.outfit && OUTFIT_ORDER.includes(a.outfit) ? a.outfit : 'wanderer';
}

function sliceIndex(outfit: OutfitId, gender: CharacterAppearance['gender']): number {
  return OUTFIT_ORDER.indexOf(outfit) * 2 + (gender === 'female' ? 1 : 0);
}

function appearanceKey(a: CharacterAppearance, suffix = ''): string {
  return `${a.gender}|${resolveOutfit(a)}|${a.hairColor}|${a.cloakColor}|${a.skinTone}${suffix}`;
}

const portraitCache = new Map<string, HTMLCanvasElement>();
const spriteCache = new Map<string, HTMLCanvasElement>();
const strideCache = new Map<string, HTMLCanvasElement>();

const SPRITE_W = 64;
const SPRITE_H = 96;
const PORTRAIT_SIZE = 128;
const LEG_SPLIT_Y = 68;
const LEG_MID_X = 34;
const CLOAK_TAIL_X = 16;
const STRIDE_FRAME_ORDER = [1, 2, 3, 2] as const;

function applySemanticMaskRecolor(
  imgData: ImageData,
  maskData: Uint8ClampedArray | null,
  a: CharacterAppearance,
  outfitDefaultHex: string
) {
  const d = imgData.data;
  const cloakRgb = hexToRgb(a.cloakColor);
  const hairRgb = hexToRgb(a.hairColor);
  const skinRgb = hexToRgb(a.skinTone);
  const recolorCloak = a.cloakColor.toLowerCase() !== outfitDefaultHex.toLowerCase();
  const recolorSkin = a.skinTone.toLowerCase() !== '#c99672';
  const recolorHair = a.hairColor.toLowerCase() !== '#261b16';

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 128) continue;
    if (!maskData) break;
    const mr = maskData[i]!;
    const mg = maskData[i + 1]!;
    const mb = maskData[i + 2]!;
    const r = d[i]!;
    const g = d[i + 1]!;
    const b = d[i + 2]!;

    if (mr > 180 && recolorCloak) {
      const [nr, ng, nb] = tintPreserveLum(r, g, b, cloakRgb, 0.84, 0.27);
      d[i] = nr;
      d[i + 1] = ng;
      d[i + 2] = nb;
    } else if (mg > 180 && recolorHair) {
      const [nr, ng, nb] = tintPreserveLum(r, g, b, hairRgb, 0.86, 0.2);
      d[i] = nr;
      d[i + 1] = ng;
      d[i + 2] = nb;
    } else if (mb > 180 && recolorSkin) {
      const [nr, ng, nb] = shiftSkinRgb(r, g, b, skinRgb, [201, 150, 114]);
      d[i] = nr;
      d[i + 1] = ng;
      d[i + 2] = nb;
    }
  }
}

function readMaskSlice(maskAtlas: HTMLImageElement | null, slice: number, w: number, h: number): Uint8ClampedArray | null {
  if (!maskAtlas) return null;
  const mc = document.createElement('canvas');
  mc.width = w;
  mc.height = h;
  const mg = mc.getContext('2d');
  if (!mg) return null;
  mg.imageSmoothingEnabled = false;
  mg.drawImage(maskAtlas, slice * w, 0, w, h, 0, 0, w, h);
  return mg.getImageData(0, 0, w, h).data;
}

function buildPortraitCanvas(a: CharacterAppearance): HTMLCanvasElement | null {
  const outfit = resolveOutfit(a);
  const imgKey = `portrait_hero_${outfit}_${a.gender}`;
  const img = assets.get(imgKey) ?? assets.get('portrait_hero');
  if (!img) return null;

  const key = appearanceKey(a);
  const cached = portraitCache.get(key);
  if (cached) return cached;

  const off = document.createElement('canvas');
  off.width = PORTRAIT_SIZE;
  off.height = PORTRAIT_SIZE;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);

  const imgData = g.getImageData(0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
  const maskAtlas = assets.get('portrait_hero_masks');
  const maskData = assets.get(imgKey)
    ? readMaskSlice(maskAtlas, sliceIndex(outfit, a.gender), PORTRAIT_SIZE, PORTRAIT_SIZE)
    : null;

  applySemanticMaskRecolor(imgData, maskData, a, OUTFIT_NATIVE_HEX[outfit]);
  g.putImageData(imgData, 0, 0);

  portraitCache.set(key, off);
  return off;
}

function buildMapSpriteCanvas(a: CharacterAppearance, flash: boolean): HTMLCanvasElement | null {
  const outfit = resolveOutfit(a);
  const imgKey = `hero_${outfit}_${a.gender}`;
  const img = assets.get(imgKey) ?? assets.get('hero_body');
  if (!img) return null;

  const key = appearanceKey(a, flash ? ':f' : '');
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const off = document.createElement('canvas');
  off.width = SPRITE_W;
  off.height = SPRITE_H;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, SPRITE_W, SPRITE_H);

  const imgData = g.getImageData(0, 0, SPRITE_W, SPRITE_H);
  if (flash) {
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! > 0) {
        d[i] = 255;
        d[i + 1] = 242;
        d[i + 2] = 178;
        d[i + 3] = 255;
      }
    }
    g.putImageData(imgData, 0, 0);
    spriteCache.set(key, off);
    return off;
  }

  const maskAtlas = assets.get('hero_outfits_masks');
  const maskData = assets.get(imgKey)
    ? readMaskSlice(maskAtlas, sliceIndex(outfit, a.gender), SPRITE_W, SPRITE_H)
    : null;

  applySemanticMaskRecolor(imgData, maskData, a, OUTFIT_NATIVE_HEX[outfit]);
  g.putImageData(imgData, 0, 0);

  spriteCache.set(key, off);
  return off;
}

/**
 * Pure masked pixel-art character portrait (zero programmatic sticker overlays).
 */
export function drawHeroPortrait(ctx: CanvasRenderingContext2D, a: CharacterAppearance, size: number) {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, size, size);

  const canvas = buildPortraitCanvas(a);
  if (canvas) {
    ctx.drawImage(canvas, 0, 0, size, size);
    return;
  }

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.4, 2, size * 0.5, size * 0.5, size * 0.7);
  grad.addColorStop(0, '#221e2b');
  grad.addColorStop(1, '#14121a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
}

function buildStrideAtlasCanvas(a: CharacterAppearance, flash: boolean): HTMLCanvasElement | null {
  const key = appearanceKey(a, flash ? ':f' : '');
  const cached = strideCache.get(key);
  if (cached) return cached;

  const base = buildMapSpriteCanvas(a, flash);
  if (!base) return null;

  // Sample actual dark trouser/hem color near (32, 67) so walk seam matches any outfit dye cleanly
  let seamFill = '#231812';
  if (flash) {
    seamFill = '#fff2b2';
  } else {
    const bg = base.getContext('2d');
    if (bg) {
      const px = bg.getImageData(32, 67, 1, 1).data;
      if (px[3]! > 128) {
        seamFill = `rgb(${Math.round(px[0]! * 0.65)},${Math.round(px[1]! * 0.65)},${Math.round(px[2]! * 0.65)})`;
      }
    }
  }

  const atlas = document.createElement('canvas');
  atlas.width = SPRITE_W * 4;
  atlas.height = SPRITE_H;
  const g = atlas.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = false;

  // Frame 0: idle
  g.drawImage(base, 0, 0);

  const poses: Array<{
    frame: number;
    bodyY: number;
    cloakDx: number;
    leftDx: number;
    leftDy: number;
    rightDx: number;
    rightDy: number;
    drawRightFirst: boolean;
  }> = [
    { frame: 1, bodyY: 1, cloakDx: -1, leftDx: 4, leftDy: -3, rightDx: -4, rightDy: -1, drawRightFirst: true },
    { frame: 2, bodyY: -2, cloakDx: 0, leftDx: 2, leftDy: -1, rightDx: -2, rightDy: -1, drawRightFirst: true },
    { frame: 3, bodyY: 1, cloakDx: 1, leftDx: -2, leftDy: 0, rightDx: 2, rightDy: -4, drawRightFirst: false },
  ];

  const drawLeg = (ox: number, sx: number, sw: number, dx: number, dy: number) => {
    g.drawImage(base, sx, LEG_SPLIT_Y, sw, SPRITE_H - LEG_SPLIT_Y, ox + sx + dx, LEG_SPLIT_Y + dy, sw, SPRITE_H - LEG_SPLIT_Y);
  };

  for (const p of poses) {
    const ox = p.frame * SPRITE_W;
    g.drawImage(base, 0, LEG_SPLIT_Y - 2, 20, 12, ox + p.cloakDx, LEG_SPLIT_Y - 2 + p.bodyY, 20, 12);
    g.fillStyle = seamFill;
    g.fillRect(ox + 21, LEG_SPLIT_Y + p.bodyY - 1, 24, 5);
    if (p.drawRightFirst) {
      drawLeg(ox, LEG_MID_X, SPRITE_W - LEG_MID_X, p.rightDx, p.rightDy);
      drawLeg(ox, CLOAK_TAIL_X, LEG_MID_X - CLOAK_TAIL_X, p.leftDx, p.leftDy);
    } else {
      drawLeg(ox, CLOAK_TAIL_X, LEG_MID_X - CLOAK_TAIL_X, p.leftDx, p.leftDy);
      drawLeg(ox, LEG_MID_X, SPRITE_W - LEG_MID_X, p.rightDx, p.rightDy);
    }
    g.drawImage(base, 0, 0, SPRITE_W, LEG_SPLIT_Y + 1, ox, p.bodyY, SPRITE_W, LEG_SPLIT_Y + 1);
    g.drawImage(base, 0, LEG_SPLIT_Y, 14, 10, ox + p.cloakDx, LEG_SPLIT_Y + p.bodyY, 14, 10);
  }

  strideCache.set(key, atlas);
  return atlas;
}

/**
 * Crisp 64x96 in-world hero sprite (4 outfits x 2 genders) with pure semantic-mask recoloring
 * and cached 4-frame leg-striding walk atlas.
 */
export function drawHeroMapSprite(
  ctx: CanvasRenderingContext2D,
  a: CharacterAppearance,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  flash = false,
  walkPhase = 0,
  walking = false
) {
  ctx.imageSmoothingEnabled = false;
  const atlas = buildStrideAtlasCanvas(a, flash);
  if (atlas) {
    const normPhase = ((walkPhase % 1) + 1) % 1;
    const frameIdx = walking ? STRIDE_FRAME_ORDER[Math.floor(normPhase * 4) % 4]! : 0;
    ctx.drawImage(atlas, frameIdx * SPRITE_W, 0, SPRITE_W, SPRITE_H, dx, dy, dw, dh);
    return;
  }
  const fallback = assets.get(flash ? 'hero_body_flash' : 'hero_body');
  if (fallback) {
    ctx.drawImage(fallback, dx, dy, dw, dh);
  }
}

interface PreviewWeaponSpec {
  key: string;
  gripX: number;
  gripY: number;
  angle: number;
  isStaff: boolean;
  isSpiritWand?: boolean;
  isBow?: boolean;
  tipX?: number;
  tipY?: number;
}

function previewWeaponKey(itemId: string): PreviewWeaponSpec {
  const def = ITEMS[itemId];
  if (itemId === 'goblin_lord_glaive') {
    return { key: 'weapon_lord_glaive', gripX: 14, gripY: 21, angle: 0.35, isStaff: false };
  }
  if (itemId === 'lakiratas_sword' || itemId === 'lakiratas_relic_sword') {
    return { key: 'weapon_lakiratas_sword', gripX: 6.5, gripY: 25.5, angle: 0.22, isStaff: false };
  }
  if (itemId === 'heavy_greatsword') {
    return { key: 'weapon_heavy_greatsword', gripX: 7, gripY: 25, angle: 0.24, isStaff: false };
  }
  if (itemId === 'orc_cleaver') {
    return { key: 'weapon_orc_cleaver', gripX: 5.5, gripY: 23, angle: 0.24, isStaff: false };
  }
  if (itemId === 'orc_war_spear') {
    return { key: 'weapon_orc_war_spear', gripX: 14, gripY: 23, angle: 0.42, isStaff: false };
  }
  if (itemId === 'wand_of_random_spirits') {
    return {
      key: 'weapon_wand_spirits',
      gripX: 11.5,
      gripY: 21,
      angle: -0.06,
      isStaff: true,
      isSpiritWand: true,
      tipX: 17,
      tipY: 6,
    };
  }
  if (itemId === 'iron_spear' || itemId === 'goblin_spear' || itemId === 'clawed_spear' || def?.weaponKind === 'spear') {
    return { key: 'weapon_spear', gripX: 15, gripY: 21, angle: 0.42, isStaff: false };
  }
  if (
    itemId === 'old_dagger' ||
    itemId === 'goblin_dagger' ||
    itemId === 'assassin_dirk' ||
    itemId === 'rat_bone_dagger' ||
    def?.weaponKind === 'dagger'
  ) {
    return { key: 'weapon_dagger', gripX: 6, gripY: 18, angle: 0.34, isStaff: false };
  }
  if (itemId === 'crude_bow' || def?.weaponKind === 'bow' || def?.category === 'bow') {
    return { key: 'weapon_bow', gripX: 16, gripY: 14, angle: 0, isStaff: false, isBow: true };
  }
  if (itemId === 'staff_of_flame' || def?.weaponKind === 'staff' || def?.category === 'staff') {
    return { key: 'weapon_staff', gripX: 12.5, gripY: 21, angle: -0.08, isStaff: true, tipX: 18, tipY: 6 };
  }
  if (def?.weaponKind === 'shield' || def?.category === 'shield') {
    if (itemId === 'phalanx_war_shield') {
      return { key: 'weapon_phalanx_shield', gripX: 12, gripY: 14, angle: 0, isStaff: false };
    }
    if (itemId === 'heavy_tower_shield' || itemId === 'mine_shield') {
      return { key: 'weapon_shield_tower', gripX: 12, gripY: 14, angle: 0, isStaff: false };
    }
    return { key: 'weapon_shield_wood', gripX: 11, gripY: 11, angle: 0, isStaff: false };
  }
  return { key: 'weapon_sword', gripX: 6.5, gripY: 22, angle: 0.22, isStaff: false };
}

function drawPreviewArm(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  hx: number,
  hy: number,
  cloakColor: string,
  skinTone: string,
  s: number,
  layer: 'back' | 'hand'
) {
  const dx = hx - sx;
  const dy = hy - sy;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  // Gentle outward elbow bend
  const ex = (sx + hx) * 0.5 + nx * 1.1 * s;
  const ey = (sy + hy) * 0.5 + Math.abs(ny) * 0.5 * s + 0.8 * s;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (layer === 'back') {
    // Subtle dark outline
    ctx.strokeStyle = '#14121a';
    ctx.lineWidth = Math.max(2.2, 4.4 * s);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ex, ey, hx, hy);
    ctx.stroke();

    // Cloak sleeve fill
    ctx.strokeStyle = cloakColor || '#4a3222';
    ctx.lineWidth = Math.max(1.4, 2.8 * s);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ex, ey, (ex + hx) * 0.55, (ey + hy) * 0.55);
    ctx.stroke();

    // Leather bracer/cuff near wrist
    ctx.strokeStyle = '#3d2b20';
    ctx.lineWidth = Math.max(1.4, 2.6 * s);
    ctx.beginPath();
    ctx.moveTo((ex + hx) * 0.5, (ey + hy) * 0.5);
    ctx.lineTo(hx, hy);
    ctx.stroke();
  } else {
    // Brass bracer trim dot + clenched fist right over weapon grip
    const bx = (ex + hx) * 0.5 + (hx - ex) * 0.24;
    const by = (ey + hy) * 0.5 + (hy - ey) * 0.24;
    ctx.fillStyle = '#14121a';
    ctx.beginPath();
    ctx.arc(bx, by, 1.55 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d2b20';
    ctx.beginPath();
    ctx.arc(bx, by, 1.15 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c49b56';
    ctx.beginPath();
    ctx.arc(bx, by, 0.38 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#14121a';
    ctx.beginPath();
    ctx.arc(hx, hy, 2.05 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = skinTone || '#c99672';
    ctx.beginPath();
    ctx.arc(hx, hy, 1.3 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 244, 224, 0.35)';
    ctx.beginPath();
    ctx.arc(hx - 0.3 * s, hy - 0.35 * s, 0.5 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function previewWeaponScale(key: string): number {
  if (key === 'weapon_spear' || key === 'weapon_orc_war_spear' || key === 'weapon_lord_glaive') return 0.64;
  if (
    key === 'weapon_heavy_greatsword' ||
    key === 'weapon_lakiratas_sword' ||
    key === 'weapon_staff' ||
    key === 'weapon_wand_spirits'
  ) {
    return 0.66;
  }
  if (key === 'weapon_bow') return 0.72;
  if (key === 'weapon_phalanx_shield' || key === 'weapon_shield_tower' || key === 'weapon_shield_wood') return 0.68;
  return 0.68;
}

function previewWeaponAngle(spec: PreviewWeaponSpec): number {
  if (spec.isBow || spec.key.includes('shield')) return 0;
  if (spec.key === 'weapon_spear' || spec.key === 'weapon_orc_war_spear') return 0.38;
  if (spec.key === 'weapon_lord_glaive' || spec.key === 'weapon_dagger') return 0.36;
  if (spec.key === 'weapon_heavy_greatsword' || spec.key === 'weapon_lakiratas_sword' || spec.isStaff) return 0.32;
  return 0.34;
}

/**
 * Shared weapon/shield preview renderer for Character Creator and Inventory paper-doll.
 */
export function drawHeroPreviewWithGear(
  ctx: CanvasRenderingContext2D,
  a: CharacterAppearance,
  gear: HeroGearVisual,
  x: number,
  y: number,
  w: number,
  h: number,
  walkPhase = 0,
  walking = false
) {
  ctx.imageSmoothingEnabled = false;
  const s = w / 32;
  const bob = walking
    ? -Math.abs(Math.sin(walkPhase * Math.PI * 2)) * 1.1 * s
    : Math.sin(walkPhase * Math.PI * 2) * 0.55 * s;

  ctx.save();
  ctx.translate(x, y);

  if (gear.secondaryWeaponId) {
    const spec = previewWeaponKey(gear.secondaryWeaponId);
    const bImg = assets.get(spec.key);
    if (bImg) {
      const bScale = previewWeaponScale(spec.key) * 0.9;
      const bs = s * bScale;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.filter = 'brightness(0.86) contrast(0.90) saturate(0.88)';
      ctx.translate(15.5 * s, 21.5 * s + bob * 0.6);
      ctx.rotate(spec.isStaff ? -0.46 : -0.62);
      ctx.drawImage(bImg, -spec.gripX * bs, -spec.gripY * bs, bImg.width * bs, bImg.height * bs);
      ctx.filter = 'none';
      ctx.restore();
    }
  }

  drawHeroMapSprite(ctx, a, 0, bob, w, h, false, walkPhase, walking);

  if (gear.activeWeaponId) {
    const spec = previewWeaponKey(gear.activeWeaponId);
    const wImg = assets.get(spec.key);
    if (wImg) {
      const wScale = previewWeaponScale(spec.key);
      const ws = s * wScale;
      const shoulderX = 22.4 * s;
      const shoulderY = 20.4 * s + bob;
      const handX = 26.5 * s;
      const handY = 26.0 * s + bob;
      const drawAngle = previewWeaponAngle(spec);

      // Sleeve + forearm leading behind weapon grip
      drawPreviewArm(ctx, shoulderX, shoulderY, handX, handY, a.cloakColor, a.skinTone, s, 'back');

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(handX, handY);
      ctx.rotate(drawAngle);
      ctx.save();
      ctx.filter = 'brightness(0.90) contrast(0.92) saturate(0.90)';
      ctx.drawImage(wImg, -spec.gripX * ws, -spec.gripY * ws, wImg.width * ws, wImg.height * ws);
      ctx.filter = 'none';
      ctx.restore();

      if (spec.isBow) {
        ctx.strokeStyle = '#1e1612';
        ctx.lineWidth = Math.max(1.2, 1.2 * ws);
        ctx.beginPath();
        ctx.moveTo((8 - spec.gripX) * ws, (4 - spec.gripY) * ws);
        ctx.lineTo((8 - spec.gripX) * ws, (24 - spec.gripY) * ws);
        ctx.stroke();
        ctx.strokeStyle = '#dfd5bc';
        ctx.lineWidth = Math.max(0.7, 0.7 * ws);
        ctx.beginPath();
        ctx.moveTo((8 - spec.gripX) * ws, (4 - spec.gripY) * ws);
        ctx.lineTo((8 - spec.gripX) * ws, (24 - spec.gripY) * ws);
        ctx.stroke();
      }

      if (spec.isStaff && spec.tipX !== undefined && spec.tipY !== undefined) {
        const tipX = (spec.tipX - spec.gripX) * ws;
        const tipY = (spec.tipY - spec.gripY) * ws;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, 7.2 * ws);
        if (spec.isSpiritWand) {
          grad.addColorStop(0, 'rgba(196, 248, 255, 0.78)');
          grad.addColorStop(0.5, 'rgba(142, 130, 217, 0.42)');
        } else {
          grad.addColorStop(0, 'rgba(255, 242, 178, 0.76)');
          grad.addColorStop(0.5, 'rgba(235, 90, 55, 0.4)');
        }
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 7.2 * ws, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Clenched fist & leather cuff firmly over the grip
      drawPreviewArm(ctx, shoulderX, shoulderY, handX, handY, a.cloakColor, a.skinTone, s, 'hand');
    }
  }

  const offDef = gear.offHandId ? ITEMS[gear.offHandId] : null;
  if (gear.offHandId && offDef?.category === 'shield') {
    const shKey =
      gear.offHandId === 'phalanx_war_shield'
        ? 'weapon_phalanx_shield'
        : gear.offHandId === 'heavy_tower_shield' || gear.offHandId === 'mine_shield'
          ? 'weapon_shield_tower'
          : 'weapon_shield_wood';
    const sh = assets.get(shKey) ?? assets.get('weapon_shield');
    if (sh) {
      const shGripX = shKey === 'weapon_shield_wood' ? 11 : 12;
      const shGripY = shKey === 'weapon_shield_wood' ? 11 : 14;
      const shScale = 0.68;
      const ss = s * shScale;
      const shX = 6.5 * s;
      const shY = 26.5 * s + bob;
      // Snug forearm strap linking left shoulder flank to shield grip
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#14121a';
      ctx.lineWidth = Math.max(2, 3.8 * s);
      ctx.beginPath();
      ctx.moveTo(10.6 * s, 21.0 * s + bob);
      ctx.lineTo(shX, shY);
      ctx.stroke();
      ctx.strokeStyle = '#3d2b20';
      ctx.lineWidth = Math.max(1.2, 2.2 * s);
      ctx.beginPath();
      ctx.moveTo(10.6 * s, 21.0 * s + bob);
      ctx.lineTo(shX, shY);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.filter = 'brightness(0.90) contrast(0.92) saturate(0.90)';
      ctx.translate(shX, shY);
      ctx.rotate(-0.08);
      ctx.drawImage(sh, -shGripX * ss, -shGripY * ss, sh.width * ss, sh.height * ss);
      ctx.filter = 'none';
      ctx.restore();
    }
  }

  ctx.restore();
}
