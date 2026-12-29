import type { CharacterAppearance, FacialFeatureId, HairStyleId } from '../core/types/index.ts';
import { assets } from './assets.ts';

export interface HeroGearVisual {
  armorId?: string | null;
  wristGuardId?: string | null;
  glovesId?: string | null;
  activeWeaponId?: string | null;
  secondaryWeaponId?: string | null;
  offHandId?: string | null;
}

export const GENDERS: Array<{ id: CharacterAppearance['gender']; label: string }> = [
  { id: 'male', label: 'Мужской' },
  { id: 'female', label: 'Женский' },
];

export const HAIR_STYLES: Array<{ id: HairStyleId; label: string }> = [
  { id: 'hood', label: 'Капюшон' },
  { id: 'short', label: 'Короткая' },
  { id: 'long', label: 'Длинная' },
  { id: 'braid', label: 'Коса' },
  { id: 'shaved', label: 'Воин' },
  { id: 'scar', label: 'Повязка' },
];

export const FACIAL_FEATURES: Array<{ id: FacialFeatureId; labelMale: string; labelFemale: string }> = [
  { id: 'none', labelMale: 'Нет', labelFemale: 'Нет' },
  { id: 'stubble', labelMale: 'Щетина', labelFemale: 'Веснушки' },
  { id: 'beard', labelMale: 'Борода', labelFemale: 'Серьги' },
  { id: 'scar', labelMale: 'Шрам', labelFemale: 'Шрам' },
  { id: 'war_paint', labelMale: 'Раскраска', labelFemale: 'Раскраска' },
  { id: 'eyepatch', labelMale: 'Повязка гл.', labelFemale: 'Повязка гл.' },
];

export function getFacialFeatureLabel(id: FacialFeatureId, gender: 'male' | 'female'): string {
  const f = FACIAL_FEATURES.find((x) => x.id === id);
  if (!f) return 'Нет';
  return gender === 'female' ? f.labelFemale : f.labelMale;
}

export const EYE_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#7a8594', label: 'Серые' },
  { hex: '#5c8a47', label: 'Зелёные' },
  { hex: '#4e89b8', label: 'Голубые' },
  { hex: '#d4932a', label: 'Янтарные' },
  { hex: '#7a4c2d', label: 'Карие' },
];

export const HAIR_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#291c15', label: 'Тёмный' },
  { hex: '#78543a', label: 'Каштан' },
  { hex: '#94583c', label: 'Рыжий' },
  { hex: '#b89c74', label: 'Русый' },
  { hex: '#a8b0bd', label: 'Седой' },
  { hex: '#ded4be', label: 'Пепельный' },
];

export const CLOAK_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#373a42', label: 'Сланец' },
  { hex: '#2e4731', label: 'Мох' },
  { hex: '#731424', label: 'Багряный' },
  { hex: '#4a3222', label: 'Кожа' },
  { hex: '#2d234a', label: 'Индиго' },
  { hex: '#68645e', label: 'Пепельный' },
];

export const TUNIC_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#4a3222', label: 'Кожа' },
  { hex: '#373a42', label: 'Сланец' },
  { hex: '#2e4731', label: 'Мох' },
  { hex: '#6e232c', label: 'Бордо' },
  { hex: '#2c3b52', label: 'Синий' },
];

export const SKIN_TONES: Array<{ hex: string; label: string }> = [
  { hex: '#edd3bc', label: 'Бледная' },
  { hex: '#e3bfa1', label: 'Светлая' },
  { hex: '#c99672', label: 'Обычная' },
  { hex: '#8a6f4e', label: 'Смуглая' },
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

function shadeRgb([r, g, b]: RGB, factor: number): string {
  return `rgb(${clampByte(r * factor)},${clampByte(g * factor)},${clampByte(b * factor)})`;
}

function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function tintPreserveLum(r: number, g: number, b: number, target: RGB, strength = 0.85, baseLum = 0.28): RGB {
  const lum = luminance(r, g, b);
  const tr = target[0] / 255;
  const tg = target[1] / 255;
  const tb = target[2] / 255;
  const targetLum = Math.max(0.08, 0.299 * tr + 0.587 * tg + 0.114 * tb);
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

const portraitCache = new Map<string, HTMLCanvasElement>();
const spriteCache = new Map<string, HTMLCanvasElement>();
const strideCache = new Map<string, HTMLCanvasElement>();

const SPRITE_W = 64;
const SPRITE_H = 96;
const LEG_SPLIT_Y = 68;
const LEG_MID_X = 34;
const CLOAK_TAIL_X = 16;
const STRIDE_FRAME_ORDER = [1, 2, 3, 2] as const;

function normEyeColor(a: CharacterAppearance): string {
  return a.eyeColor && /^#[0-9a-fA-F]{6}$/.test(a.eyeColor) ? a.eyeColor : '#7a8594';
}

function normTunicColor(a: CharacterAppearance): string {
  return a.tunicColor && /^#[0-9a-fA-F]{6}$/.test(a.tunicColor) ? a.tunicColor : a.cloakColor;
}

function normFeature(a: CharacterAppearance): FacialFeatureId {
  return a.facialFeature ?? 'none';
}

function appearanceKey(a: CharacterAppearance, suffix = '', gear?: HeroGearVisual, armorOnly?: string | null): string {
  const gKey = gear
    ? `|a:${gear.armorId ?? ''}|w:${gear.wristGuardId ?? ''}|g:${gear.glovesId ?? ''}`
    : armorOnly !== undefined
      ? `|pa:${armorOnly ?? ''}`
      : '';
  return `${a.gender}|${a.hairStyle}|${a.hairColor}|${a.cloakColor}|${normTunicColor(a)}|${normEyeColor(a)}|${normFeature(a)}|${a.skinTone}${gKey}${suffix}`;
}

function buildPortraitCanvas(a: CharacterAppearance, armorId?: string | null): HTMLCanvasElement | null {
  const isHood = a.hairStyle === 'hood';
  const baseKey = isHood ? 'portrait_hero' : 'portrait_broken_man';
  const img = assets.get(baseKey);
  if (!img) return null;

  const key = appearanceKey(a, '', undefined, armorId ?? null);
  const cached = portraitCache.get(key);
  if (cached) return cached;

  const size = 128;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, size, size);

  const imgData = g.getImageData(0, 0, size, size);
  const d = imgData.data;

  const cloakRgb = hexToRgb(a.cloakColor);
  const hairRgb = hexToRgb(a.hairColor);
  const skinRgb = hexToRgb(a.skinTone);
  const eyeHex = normEyeColor(a);
  const eyeRgb = hexToRgb(eyeHex);
  const feature = normFeature(a);
  const isDefaultCloak = a.cloakColor.toLowerCase() === '#4a3222';
  const isDefaultSkin = a.skinTone.toLowerCase() === '#c99672';

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const r = d[idx]!;
      const gr = d[idx + 1]!;
      const b = d[idx + 2]!;
      const lum = luminance(r, gr, b);
      const sat = Math.max(r, gr, b) - Math.min(r, gr, b);

      // Protect silky dark portrait backdrop & crisp black outlines
      if (lum < 0.145 && sat < 24) continue;
      if (x < 14 || x > 112 || y < 6) {
        if (lum < 0.19 && sat < 26) continue;
      }

      // Central face/neck ellipse detection (2x scaled for 128x128)
      const fdx = (x - (isHood ? 56 : 54)) / 25.0;
      const fdy = (y - 56) / 27.0;
      const inFace = fdx * fdx + fdy * fdy < 1.0 && x >= 30 && x <= 88 && y >= 30 && y <= 92;
      const isWarmSkin = r > gr + 6 && gr > b - 4 && r - b > 20 && lum > 0.24 && lum < 0.9;

      if (inFace && isWarmSkin) {
        let nr = r;
        let ng = gr;
        let nb = b;
        if (!isDefaultSkin) {
          [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [201, 150, 114]);
        }
        // Female face smoothing: lift rugged stubble & jaw shadow into silky skin
        if (a.gender === 'female') {
          const inJawOrStubble = y >= 62 && y <= 84 && x >= 38 && x <= 74;
          if (inJawOrStubble && lum < 0.56) {
            nr = clampByte(nr * 0.5 + skinRgb[0] * 0.52);
            ng = clampByte(ng * 0.5 + skinRgb[1] * 0.48);
            nb = clampByte(nb * 0.5 + skinRgb[2] * 0.48);
          }
          // Warm rosy lip accent
          if (y >= 67 && y <= 71 && x >= 45 && x <= 60 && r > b + 16) {
            nr = clampByte(nr * 1.15 + 16);
            ng = clampByte(ng * 0.8 + 4);
            nb = clampByte(nb * 0.86 + 6);
          }
        }
        d[idx] = nr;
        d[idx + 1] = ng;
        d[idx + 2] = nb;
        continue;
      }

      if (isHood) {
        // Hair fringe peek just inside top of hood
        if (y >= 32 && y <= 46 && x >= 36 && x <= 68 && lum < 0.28) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.72, 0.22);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }
        if (!inFace && !isDefaultCloak && (lum >= 0.145 || sat >= 18)) {
          const outDist = Math.hypot((x - 62) / 52, (y - 76) / 62);
          if (outDist > 1.05 && lum < 0.2) continue;
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.82, 0.27);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
      } else {
        // Unhooded portrait (broken_man base)
        if (y >= 78 && (lum >= 0.145 || sat >= 14)) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.85, 0.26);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
          continue;
        }
        const inHairZone = y >= 10 && y <= 76 && x >= 28 && x <= 96 && !inFace;
        if (inHairZone && lum >= 0.12 && lum < 0.36 && sat < 38) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, hairRgb, 0.88, 0.19);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
      }
    }
  }

  g.putImageData(imgData, 0, 0);

  const hairDark = shadeRgb(hairRgb, 0.56);
  const hairHi = shadeRgb(hairRgb, 1.32);

  // Clean eye color accent on both irises
  const eyeY = isHood ? 50 : 48;
  const eyeLX = isHood ? 46 : 45;
  const eyeRX = isHood ? 60 : 60;
  for (const ex of [eyeLX, eyeRX]) {
    g.fillStyle = shadeRgb(eyeRgb, 0.65);
    g.fillRect(ex - 2, eyeY, 6, 4);
    g.fillStyle = eyeHex;
    g.fillRect(ex, eyeY, 4, 4);
    g.fillStyle = '#14121a';
    g.fillRect(ex + 2, eyeY + 1, 2, 2);
    g.fillStyle = '#f2f7ff';
    g.fillRect(ex, eyeY, 2, 2);
  }

  // Female delicate portrait refinements (lashes, arched brows, soft cheeks, chin-framing wisps)
  if (a.gender === 'female') {
    g.fillStyle = '#14121a';
    g.fillRect(eyeLX - 3, eyeY - 2, 8, 2);
    g.fillRect(eyeRX - 3, eyeY - 2, 8, 2);
    g.fillStyle = hairDark;
    g.fillRect(eyeLX - 4, eyeY - 6, 8, 2);
    g.fillRect(eyeRX - 2, eyeY - 7, 8, 2);
    // Soft blush highlight on cheekbones
    g.fillStyle = 'rgba(218, 128, 120, 0.24)';
    g.fillRect(42, eyeY + 10, 6, 4);
    g.fillRect(62, eyeY + 10, 6, 4);
    // Graceful framing strands around temples
    if (a.hairStyle === 'hood' || a.hairStyle === 'short') {
      g.fillStyle = hairDark;
      g.fillRect(34, 44, 4, 24);
      g.fillStyle = a.hairColor;
      g.fillRect(36, 44, 2, 22);
      g.fillStyle = hairDark;
      g.fillRect(72, 46, 4, 22);
      g.fillStyle = a.hairColor;
      g.fillRect(72, 46, 2, 20);
    }
    // Slight dark shadow softening around jaw corners so face reads slimmer
    g.fillStyle = 'rgba(26, 22, 34, 0.45)';
    g.fillRect(34, 72, 4, 10);
    g.fillRect(68, 72, 4, 10);
  }

  // Hair styles on portrait
  if (a.hairStyle === 'long') {
    const drawLock = (lx: number, w: number, endY: number, lightLeft: boolean) => {
      g.fillStyle = '#14121a';
      g.fillRect(lx - 2, 40, w + 4, endY - 40);
      for (let py = 40; py < endY; py++) {
        const taper = py > endY - 12 ? Math.floor((py - (endY - 12)) / 2) : 0;
        const cw = Math.max(4, w - taper);
        const cx = lightLeft ? lx : lx + taper;
        g.fillStyle = a.hairColor;
        g.fillRect(cx, py, cw, 1);
        g.fillStyle = hairHi;
        g.fillRect(cx + (lightLeft ? 2 : 0), py, Math.max(2, Math.floor(cw / 3)), 1);
        g.fillStyle = hairDark;
        g.fillRect(cx + cw - 4, py, Math.min(4, cw), 1);
      }
    };
    drawLock(28, 12, 112, true);
    drawLock(78, 12, 114, false);
  } else if (a.hairStyle === 'braid') {
    // Side woven braid draping over left shoulder with brass hair tie
    for (let i = 0; i < 6; i++) {
      const bx = 74 + (i % 2) * 3;
      const by = 48 + i * 10;
      g.fillStyle = '#14121a';
      g.fillRect(bx - 2, by - 2, 12, 12);
      g.fillStyle = i % 2 === 0 ? a.hairColor : hairDark;
      g.fillRect(bx, by, 8, 8);
      g.fillStyle = hairHi;
      g.fillRect(bx + 1, by + 1, 4, 3);
    }
    g.fillStyle = '#d4932a';
    g.fillRect(74, 102, 12, 4);
    g.fillStyle = '#f7d469';
    g.fillRect(76, 102, 6, 2);
  } else if (a.hairStyle === 'shaved') {
    // Clean closely-cropped warrior buzzcut along crown
    g.fillStyle = '#1a1722';
    g.fillRect(34, 16, 46, 18);
    g.fillStyle = shadeRgb(hairRgb, 0.72);
    g.fillRect(36, 18, 42, 14);
    g.fillStyle = 'rgba(220, 200, 175, 0.14)';
    g.fillRect(42, 18, 18, 4);
  } else if (a.hairStyle === 'scar') {
    g.fillStyle = '#14121a';
    g.fillRect(34, 30, 44, 8);
    g.fillRect(32, 32, 48, 6);
    g.fillStyle = '#5c3c27';
    g.fillRect(36, 32, 40, 4);
    g.fillRect(34, 34, 44, 2);
    g.fillStyle = '#8f6543';
    g.fillRect(38, 32, 28, 2);
    const scarPts: Array<[number, number, string]> = [
      [31, 20, '#611320'],
      [32, 21, '#9e1c2e'],
      [32, 22, '#611320'],
      [33, 25, '#9e1c2e'],
      [33, 26, '#c94957'],
      [34, 27, '#9e1c2e'],
      [34, 28, '#611320'],
    ];
    for (const [sx, sy, col] of scarPts) {
      g.fillStyle = col;
      g.fillRect(sx * 2, sy * 2, 2, 2);
    }
  }

  // Facial features (gender-adaptive stubble/freckles, beard/earrings, scar, war_paint, eyepatch)
  if (feature === 'stubble') {
    if (a.gender === 'female') {
      // Warm freckles across nose bridge & cheeks
      g.fillStyle = '#8f5a3c';
      for (const [fx, fy] of [[42, 58], [46, 60], [50, 57], [56, 58], [62, 60], [66, 58], [48, 62], [60, 62]] as const) {
        g.fillRect(fx, fy, 2, 2);
      }
    } else {
      g.fillStyle = 'rgba(28, 22, 24, 0.45)';
      for (let py = 64; py <= 82; py += 2) {
        for (let px = 40; px <= 68; px += 3) {
          if ((px + py) % 2 === 0) g.fillRect(px, py, 2, 1);
        }
      }
    }
  } else if (feature === 'beard') {
    if (a.gender === 'female') {
      // Gleaming gold drop earrings
      g.fillStyle = '#14121a';
      g.fillRect(72, 62, 6, 10);
      g.fillStyle = '#d4932a';
      g.fillRect(74, 62, 2, 6);
      g.fillStyle = '#f7d469';
      g.fillRect(73, 68, 4, 4);
      g.fillStyle = '#fff4c4';
      g.fillRect(74, 68, 2, 2);
    } else {
      // Sculpted dark-medieval beard
      g.fillStyle = '#14121a';
      g.fillRect(38, 66, 32, 18);
      g.fillRect(42, 82, 24, 6);
      g.fillStyle = a.hairColor;
      g.fillRect(40, 66, 28, 16);
      g.fillRect(44, 82, 20, 4);
      g.fillStyle = hairHi;
      g.fillRect(42, 66, 10, 6);
      g.fillStyle = hairDark;
      g.fillRect(58, 68, 10, 14);
      // Mouth parting
      g.fillStyle = '#291719';
      g.fillRect(46, 68, 14, 3);
    }
  } else if (feature === 'scar') {
    for (const [sx, sy, col] of [
      [60, 40, '#591620'],
      [61, 43, '#9e2636'],
      [62, 46, '#c94957'],
      [63, 49, '#9e2636'],
      [64, 52, '#591620'],
      [65, 55, '#9e2636'],
      [66, 58, '#591620'],
    ] as const) {
      g.fillStyle = col;
      g.fillRect(sx, sy, 3, 3);
    }
  } else if (feature === 'war_paint') {
    g.fillStyle = '#731424';
    g.fillRect(38, eyeY + 8, 32, 5);
    g.fillStyle = '#b81d31';
    g.fillRect(40, eyeY + 9, 28, 3);
    g.fillStyle = '#eb3b49';
    g.fillRect(44, eyeY + 9, 8, 2);
  } else if (feature === 'eyepatch') {
    g.fillStyle = '#14121a';
    g.fillRect(eyeRX - 5, eyeY - 3, 12, 10);
    g.fillStyle = '#3b281e';
    g.fillRect(eyeRX - 3, eyeY - 1, 8, 6);
    // Diagonal leather strap across brow
    for (let i = 0; i < 30; i += 2) {
      g.fillStyle = '#14121a';
      g.fillRect(eyeRX - 24 + i, eyeY - 12 + Math.floor(i * 0.4), 3, 4);
      g.fillStyle = '#5c3c27';
      g.fillRect(eyeRX - 24 + i, eyeY - 11 + Math.floor(i * 0.4), 3, 2);
    }
  }

  // Visible Armor Collar / Pauldrons on Portrait (y=90..128)
  if (armorId === 'worn_cloth_armor') {
    // Quilted off-white/ochre linen gambeson collar
    g.fillStyle = '#14121a';
    g.fillRect(16, 98, 96, 30);
    g.fillStyle = '#99886e';
    g.fillRect(20, 102, 88, 26);
    g.fillStyle = '#b8a88d';
    g.fillRect(24, 104, 80, 10);
    // Quilted vertical stitch grooves
    g.fillStyle = '#665845';
    for (let qx = 32; qx <= 96; qx += 12) {
      g.fillRect(qx, 102, 2, 26);
    }
    // Diagonal leather strap
    for (let i = 0; i < 28; i += 2) {
      g.fillStyle = '#4a301e';
      g.fillRect(36 + i, 96 + i, 8, 4);
    }
    g.fillStyle = '#d4932a';
    g.fillRect(50, 108, 8, 8);
    g.fillStyle = '#f7d469';
    g.fillRect(52, 110, 4, 4);
  } else if (armorId === 'leather_jerkin') {
    // Burnished dark-chestnut studded leather pauldrons & collar
    g.fillStyle = '#14121a';
    g.fillRect(14, 96, 100, 32);
    g.fillStyle = '#5c331b';
    g.fillRect(18, 100, 92, 28);
    g.fillStyle = '#7d4828';
    g.fillRect(20, 100, 28, 16);
    g.fillRect(80, 100, 28, 16);
    g.fillStyle = '#3b1f10';
    g.fillRect(52, 100, 24, 28);
    // Central laced leather placket
    g.fillStyle = '#c9a672';
    g.fillRect(56, 106, 16, 2);
    g.fillRect(56, 114, 16, 2);
    g.fillRect(56, 122, 16, 2);
    // Brass shoulder buckles & rivets
    for (const [rx, ry] of [[28, 106], [40, 106], [88, 106], [100, 106], [28, 118], [100, 118]] as const) {
      g.fillStyle = '#d4932a';
      g.fillRect(rx, ry, 4, 4);
      g.fillStyle = '#fff0b3';
      g.fillRect(rx, ry, 2, 2);
    }
  }

  portraitCache.set(key, off);
  return off;
}

/**
 * Nearest-neighbor anatomical silhouette resampler for distinct female body proportions on the 64x96 sprite.
 */
function sculptFemaleSilhouette(src: ImageData): ImageData {
  const out = new ImageData(SPRITE_W, SPRITE_H);
  const cx = 33;

  const rowScale = (y: number): number => {
    if (y < 26) return 0.96; // head
    if (y < 38) return 0.89; // narrower shoulders
    if (y < 54) return 0.82; // pinched hourglass waist
    if (y < 60) return 0.88; // waist -> hip curve
    if (y < 72) return 0.98; // fuller hips & flared tunic hem
    return 0.92; // slimmer calves/boots
  };

  for (let y = 0; y < SPRITE_H; y++) {
    const sc = rowScale(y);
    for (let x = 0; x < SPRITE_W; x++) {
      const sx = Math.round(cx + (x - cx) / sc);
      if (sx < 0 || sx >= SPRITE_W) continue;
      const sIdx = (y * SPRITE_W + sx) * 4;
      const dIdx = (y * SPRITE_W + x) * 4;
      out.data[dIdx] = src.data[sIdx]!;
      out.data[dIdx + 1] = src.data[sIdx + 1]!;
      out.data[dIdx + 2] = src.data[sIdx + 2]!;
      out.data[dIdx + 3] = src.data[sIdx + 3]!;
    }
  }

  // Re-stamp crisp 1px #14121a outer silhouette outline after sculpting
  const copy = new Uint8ClampedArray(out.data);
  for (let y = 1; y < SPRITE_H - 1; y++) {
    for (let x = 1; x < SPRITE_W - 1; x++) {
      const idx = (y * SPRITE_W + x) * 4;
      if (copy[idx + 3]! > 128) continue;
      const adj =
        copy[((y - 1) * SPRITE_W + x) * 4 + 3]! > 128 ||
        copy[((y + 1) * SPRITE_W + x) * 4 + 3]! > 128 ||
        copy[(y * SPRITE_W + (x - 1)) * 4 + 3]! > 128 ||
        copy[(y * SPRITE_W + (x + 1)) * 4 + 3]! > 128;
      if (adj) {
        out.data[idx] = 0x14;
        out.data[idx + 1] = 0x12;
        out.data[idx + 2] = 0x1a;
        out.data[idx + 3] = 255;
      }
    }
  }

  return out;
}

function buildMapSpriteCanvas(a: CharacterAppearance, flash: boolean, gear?: HeroGearVisual): HTMLCanvasElement | null {
  const img = assets.get('hero_body');
  if (!img) return null;

  const key = appearanceKey(a, flash ? ':f' : '', gear);
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const W = SPRITE_W;
  const H = SPRITE_H;
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const g = off.getContext('2d');
  if (!g) return null;

  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, W, H);

  let imgData = g.getImageData(0, 0, W, H);
  if (a.gender === 'female') {
    imgData = sculptFemaleSilhouette(imgData);
  }
  const d = imgData.data;

  const cloakRgb = hexToRgb(a.cloakColor);
  const tunicRgb = hexToRgb(normTunicColor(a));
  const hairRgb = hexToRgb(a.hairColor);
  const skinRgb = hexToRgb(a.skinTone);
  const eyeHex = normEyeColor(a);
  const feature = normFeature(a);
  const isDefaultCloak = a.cloakColor.toLowerCase() === '#4a3222';
  const isDefaultTunic = normTunicColor(a).toLowerCase() === '#4a3222';
  const isDefaultSkin = a.skinTone.toLowerCase() === '#c99672';

  if (flash) {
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

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      if (d[idx + 3]! < 128) continue;
      const r = d[idx]!;
      const gr = d[idx + 1]!;
      const b = d[idx + 2]!;
      const lum = luminance(r, gr, b);

      // Keep crisp dark #14121a outline untouched
      if (lum < 0.13) continue;

      const isFace = y >= 14 && y <= 28 && x >= 26 && x <= 44;
      const isHand = y >= 52 && y <= 66 && (x <= 24 || x >= 44);
      const isSkin = r > gr + 10 && gr > b + 6 && lum > 0.34;
      if ((isFace || isHand) && isSkin) {
        if (!isDefaultSkin) {
          const [nr, ng, nb] = shiftSkinRgb(r, gr, b, skinRgb, [201, 150, 114]);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
        continue;
      }

      // Boots remain weathered dark leather
      const isBoot = y >= 74;
      if (isBoot) continue;

      // Distinguish inner tunic torso vs outer cloak/hood/shoulders
      const isInnerTunic = y >= 34 && y <= 70 && x >= 22 && x <= 45;
      if (isInnerTunic) {
        if (!isDefaultTunic) {
          const [nr, ng, nb] = tintPreserveLum(r, gr, b, tunicRgb, 0.84, 0.27);
          d[idx] = nr;
          d[idx + 1] = ng;
          d[idx + 2] = nb;
        }
      } else if (!isDefaultCloak) {
        const [nr, ng, nb] = tintPreserveLum(r, gr, b, cloakRgb, 0.84, 0.27);
        d[idx] = nr;
        d[idx + 1] = ng;
        d[idx + 2] = nb;
      }
    }
  }

  g.putImageData(imgData, 0, 0);

  const hairDark = shadeRgb(hairRgb, 0.56);
  const hairHi = shadeRgb(hairRgb, 1.3);

  // Female waist cinch sash & face refinement
  if (a.gender === 'female') {
    g.fillStyle = '#3b2416';
    g.fillRect(23, 49, 20, 4);
    g.fillStyle = '#d4932a';
    g.fillRect(31, 49, 4, 4);
    g.fillStyle = '#f7d469';
    g.fillRect(32, 50, 2, 2);
    // Bright eyes & soft rose lip on female map face
    g.fillStyle = eyeHex;
    g.fillRect(32, 19, 2, 2);
    g.fillRect(38, 19, 2, 2);
    g.fillStyle = '#c9716e';
    g.fillRect(34, 24, 4, 2);
  } else {
    g.fillStyle = eyeHex;
    g.fillRect(33, 19, 2, 2);
    g.fillRect(39, 19, 2, 2);
  }

  // Hair styles on map sprite (64x96)
  if (a.hairStyle === 'shaved') {
    g.fillStyle = '#14121a';
    g.fillRect(26, 8, 14, 2);
    g.fillRect(24, 10, 18, 6);
    g.fillStyle = shadeRgb(hairRgb, 0.78);
    g.fillRect(26, 10, 14, 6);
    g.fillStyle = 'rgba(235, 215, 190, 0.16)';
    g.fillRect(28, 10, 8, 2);
  } else if (a.hairStyle !== 'hood') {
    g.fillStyle = '#14121a';
    g.fillRect(26, 6, 14, 2);
    g.fillRect(24, 8, 18, 10);
    g.fillRect(22, 10, 22, 8);
    g.fillStyle = a.hairColor;
    g.fillRect(26, 8, 14, 8);
    g.fillRect(24, 10, 18, 6);
    g.fillStyle = hairHi;
    g.fillRect(28, 8, 8, 2);
    g.fillRect(26, 10, 4, 2);
    g.fillStyle = hairDark;
    g.fillRect(36, 10, 6, 6);
    g.fillRect(24, 16, 4, 6);

    if (a.hairStyle === 'long') {
      g.fillStyle = '#14121a';
      g.fillRect(20, 16, 6, 20);
      g.fillRect(42, 18, 6, 18);
      g.fillStyle = a.hairColor;
      g.fillRect(22, 16, 4, 18);
      g.fillRect(42, 18, 4, 16);
      g.fillStyle = hairHi;
      g.fillRect(22, 16, 2, 8);
      g.fillStyle = hairDark;
      g.fillRect(44, 20, 2, 12);
    } else if (a.hairStyle === 'braid') {
      // Woven braid/ponytail cascading behind left shoulder with brass tie
      for (let i = 0; i < 6; i++) {
        const bx = 14 + (i % 2) * 2;
        const by = 18 + i * 5;
        g.fillStyle = '#14121a';
        g.fillRect(bx - 2, by - 2, 8, 8);
        g.fillStyle = i % 2 === 0 ? a.hairColor : hairDark;
        g.fillRect(bx, by, 4, 4);
        g.fillStyle = hairHi;
        g.fillRect(bx, by, 2, 2);
      }
      g.fillStyle = '#d4932a';
      g.fillRect(14, 46, 6, 2);
      g.fillStyle = '#f7d469';
      g.fillRect(15, 46, 3, 1);
    } else if (a.hairStyle === 'scar') {
      g.fillStyle = '#4a301e';
      g.fillRect(24, 14, 18, 2);
      g.fillStyle = '#87603e';
      g.fillRect(26, 14, 10, 2);
      g.fillStyle = '#8c2a34';
      g.fillRect(38, 20, 2, 4);
    }
  } else if (a.gender === 'female') {
    // Subtle cheek-framing hair strands peeking from hood
    g.fillStyle = a.hairColor;
    g.fillRect(27, 17, 2, 10);
    g.fillRect(41, 18, 2, 8);
  }

  // Facial features on map sprite
  if (feature === 'beard') {
    if (a.gender === 'female') {
      g.fillStyle = '#f7d469';
      g.fillRect(26, 22, 2, 4);
      g.fillRect(42, 22, 2, 4);
    } else {
      g.fillStyle = '#14121a';
      g.fillRect(30, 23, 12, 6);
      g.fillStyle = a.hairColor;
      g.fillRect(31, 24, 10, 4);
      g.fillStyle = hairHi;
      g.fillRect(32, 24, 4, 2);
    }
  } else if (feature === 'war_paint') {
    g.fillStyle = '#b81d31';
    g.fillRect(30, 21, 12, 2);
  } else if (feature === 'eyepatch') {
    g.fillStyle = '#14121a';
    g.fillRect(37, 18, 5, 4);
    g.fillStyle = '#4a301e';
    g.fillRect(28, 16, 10, 2);
  } else if (feature === 'scar') {
    g.fillStyle = '#9e2636';
    g.fillRect(38, 18, 2, 6);
  }

  // ---------- Visible Equipped Armor, Wrist Guards & Gloves on Map Sprite ----------
  const isF = a.gender === 'female';
  const torsoL = isF ? 23 : 21;
  const torsoW = isF ? 20 : 24;

  if (gear?.armorId === 'worn_cloth_armor') {
    // Quilted ochre/off-white padded linen gambeson
    g.fillStyle = '#14121a';
    g.fillRect(torsoL - 1, 33, torsoW + 2, 29);
    g.fillStyle = '#99886e';
    g.fillRect(torsoL, 34, torsoW, 27);
    g.fillStyle = '#b8a88d';
    g.fillRect(torsoL + 2, 34, torsoW - 4, 10);
    g.fillStyle = '#756651';
    g.fillRect(torsoL, 52, torsoW, 9);
    // Padded shoulder cloths
    g.fillStyle = '#a8977c';
    g.fillRect(torsoL - 3, 30, 6, 8);
    g.fillRect(torsoL + torsoW - 3, 30, 6, 8);
    // Quilting vertical seams
    g.fillStyle = '#5e503f';
    for (let qx = torsoL + 4; qx < torsoL + torsoW - 2; qx += 5) {
      g.fillRect(qx, 34, 1, 27);
    }
    // Worn waist belt & diagonal strap
    g.fillStyle = '#4a301e';
    g.fillRect(torsoL - 1, 49, torsoW + 2, 4);
    for (let i = 0; i < 14; i += 2) {
      g.fillRect(torsoL + 1 + i, 34 + i, 3, 2);
    }
    g.fillStyle = '#d4932a';
    g.fillRect(31, 49, 4, 4);
    g.fillStyle = '#f7d469';
    g.fillRect(32, 50, 2, 2);
  } else if (gear?.armorId === 'leather_jerkin') {
    // Burnished dark-chestnut studded leather cuirass + pauldrons
    const cL = isF ? 22 : 19;
    const cW = isF ? 22 : 27;
    g.fillStyle = '#14121a';
    g.fillRect(cL - 1, 32, cW + 2, 30);
    g.fillStyle = '#593118';
    g.fillRect(cL, 33, cW, 28);
    g.fillStyle = '#7a4626';
    g.fillRect(cL + 2, 33, cW - 4, 11);
    g.fillStyle = '#381d0e';
    g.fillRect(cL, 53, cW, 8);
    // Reinforced sculpted pauldrons
    g.fillStyle = '#14121a';
    g.fillRect(cL - 4, 29, 8, 11);
    g.fillRect(cL + cW - 4, 29, 8, 11);
    g.fillStyle = '#7a4626';
    g.fillRect(cL - 3, 30, 6, 9);
    g.fillRect(cL + cW - 3, 30, 6, 9);
    g.fillStyle = '#a3643b';
    g.fillRect(cL - 2, 30, 4, 3);
    g.fillRect(cL + cW - 2, 30, 4, 3);
    // Central laced placket
    g.fillStyle = '#29150b';
    g.fillRect(32, 34, 2, 26);
    g.fillStyle = '#d4b483';
    g.fillRect(30, 37, 6, 1);
    g.fillRect(30, 41, 6, 1);
    g.fillRect(30, 45, 6, 1);
    // Heavy riveted waist belt
    g.fillStyle = '#29150b';
    g.fillRect(cL - 1, 49, cW + 2, 5);
    g.fillStyle = '#d4932a';
    g.fillRect(30, 49, 6, 5);
    g.fillStyle = '#fff0b3';
    g.fillRect(31, 50, 2, 2);
    // Gleaming brass rivets
    for (const [rx, ry] of [
      [cL + 2, 35],
      [cL + cW - 4, 35],
      [cL + 2, 43],
      [cL + cW - 4, 43],
      [cL + 3, 56],
      [cL + cW - 5, 56],
    ] as const) {
      g.fillStyle = '#e0a83c';
      g.fillRect(rx, ry, 2, 2);
      g.fillStyle = '#fff0b3';
      g.fillRect(rx, ry, 1, 1);
    }
  }

  // Visible Worn Wrist Guards (metal-reinforced bracers on both forearms)
  if (gear?.wristGuardId === 'worn_wrist_guard') {
    const lx = isF ? 18 : 16;
    const rx = isF ? 42 : 44;
    for (const bx of [lx, rx]) {
      g.fillStyle = '#14121a';
      g.fillRect(bx, 47, 7, 7);
      g.fillStyle = '#785233';
      g.fillRect(bx + 1, 48, 5, 5);
      g.fillStyle = '#a8b0bd';
      g.fillRect(bx + 2, 48, 3, 5);
      g.fillStyle = '#dce6f2';
      g.fillRect(bx + 2, 48, 1, 3);
    }
  }

  // Visible Brawler Gloves (dark leather gauntlets with bone knuckle studs)
  if (gear?.glovesId === 'brawler_gloves') {
    const lx = isF ? 17 : 15;
    const rx = isF ? 44 : 46;
    for (const [gx, gy] of [[lx, 55], [rx, 53]] as const) {
      g.fillStyle = '#14121a';
      g.fillRect(gx, gy, 8, 8);
      g.fillStyle = '#52331f';
      g.fillRect(gx + 1, gy + 1, 6, 6);
      g.fillStyle = '#734a2e';
      g.fillRect(gx + 1, gy + 1, 6, 2);
      // Bone knuckle studs
      g.fillStyle = '#e0d3ba';
      g.fillRect(gx + 1, gy + 5, 1, 2);
      g.fillRect(gx + 3, gy + 5, 1, 2);
      g.fillRect(gx + 5, gy + 5, 1, 2);
    }
  }

  spriteCache.set(key, off);
  return off;
}

/**
 * Crisp 128x128 pixel-art character portrait built from refined artwork with gender, features & armor collar.
 */
export function drawHeroPortrait(
  ctx: CanvasRenderingContext2D,
  a: CharacterAppearance,
  size: number,
  armorId?: string | null
) {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, size, size);

  const canvas = buildPortraitCanvas(a, armorId ?? null);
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

function buildStrideAtlasCanvas(a: CharacterAppearance, flash: boolean, gear?: HeroGearVisual): HTMLCanvasElement | null {
  const key = appearanceKey(a, flash ? ':f' : '', gear);
  const cached = strideCache.get(key);
  if (cached) return cached;

  const base = buildMapSpriteCanvas(a, flash, gear);
  if (!base) return null;

  const atlas = document.createElement('canvas');
  atlas.width = SPRITE_W * 4;
  atlas.height = SPRITE_H;
  const g = atlas.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = false;

  // Frame 0: idle (exact unmodified base sprite)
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
    g.drawImage(
      base,
      sx,
      LEG_SPLIT_Y,
      sw,
      SPRITE_H - LEG_SPLIT_Y,
      ox + sx + dx,
      LEG_SPLIT_Y + dy,
      sw,
      SPRITE_H - LEG_SPLIT_Y
    );
  };

  for (const p of poses) {
    const ox = p.frame * SPRITE_W;
    g.drawImage(base, 0, LEG_SPLIT_Y - 2, 20, 12, ox + p.cloakDx, LEG_SPLIT_Y - 2 + p.bodyY, 20, 12);
    g.fillStyle = flash ? '#fff2b2' : '#231812';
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
 * Crisp 64x96 in-world hero sprite with gender sculpting, appearance customization, armor/gear overlays,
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
  walking = false,
  gear?: HeroGearVisual
) {
  ctx.imageSmoothingEnabled = false;
  const atlas = buildStrideAtlasCanvas(a, flash, gear);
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

function previewWeaponKey(itemId: string): { key: string; gripX: number; gripY: number; angle: number; isStaff: boolean } {
  if (itemId === 'iron_spear') return { key: 'weapon_spear', gripX: 14, gripY: 22, angle: 0.42, isStaff: false };
  if (itemId === 'old_dagger') return { key: 'weapon_dagger', gripX: 6.5, gripY: 17.5, angle: 0.34, isStaff: false };
  if (itemId === 'crude_bow') return { key: 'weapon_bow', gripX: 15, gripY: 14, angle: 0, isStaff: false };
  if (itemId === 'staff_of_flame') return { key: 'weapon_staff', gripX: 12, gripY: 21, angle: 0.1, isStaff: true };
  return { key: 'weapon_sword', gripX: 6.5, gripY: 21.5, angle: 0.22, isStaff: false };
}

/**
 * Shared try-on & Inventory paper-doll renderer: draws holstered secondary weapon, hero with armor/wrist/gloves,
 * active weapon held in front hand (with staff ember glow), and off-hand shield.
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

  ctx.save();
  ctx.translate(x, y);

  // Secondary weapon slung diagonally behind back
  if (gear.secondaryWeaponId) {
    const spec = previewWeaponKey(gear.secondaryWeaponId);
    const bImg = assets.get(spec.key);
    if (bImg) {
      ctx.save();
      ctx.translate(14 * s, 21 * s);
      ctx.rotate(-0.62);
      ctx.drawImage(bImg, -spec.gripX * s * 0.9, -spec.gripY * s * 0.9, bImg.width * s * 0.9, bImg.height * s * 0.9);
      ctx.restore();
    }
  }

  // Hero sprite with visible armor, wrist guards, gloves & gender silhouette
  drawHeroMapSprite(ctx, a, 0, 0, w, h, false, walkPhase, walking, gear);

  // Active weapon in front hand
  if (gear.activeWeaponId) {
    const spec = previewWeaponKey(gear.activeWeaponId);
    const wImg = assets.get(spec.key);
    if (wImg) {
      const handX = 25 * s;
      const handY = 27.5 * s;
      ctx.save();
      ctx.translate(handX, handY);
      ctx.rotate(spec.angle);
      ctx.drawImage(wImg, -spec.gripX * s, -spec.gripY * s, wImg.width * s, wImg.height * s);
      if (spec.isStaff) {
        const tipX = (18 - spec.gripX) * s;
        const tipY = (5 - spec.gripY) * s;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, 8 * s);
        grad.addColorStop(0, 'rgba(255, 242, 178, 0.78)');
        grad.addColorStop(0.5, 'rgba(235, 90, 55, 0.42)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 8 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      const fistColor = gear.glovesId ? '#5c3e2b' : a.skinTone;
      ctx.fillStyle = '#14121a';
      ctx.fillRect(handX - 2 * s, handY - 2 * s, 4 * s, 4 * s);
      ctx.fillStyle = fistColor;
      ctx.fillRect(handX - 1 * s, handY - 1 * s, 2 * s, 2 * s);
    }
  }

  // Off-hand shield
  if (gear.offHandId === 'heavy_tower_shield' || gear.offHandId === 'wooden_shield') {
    const shKey = gear.offHandId === 'heavy_tower_shield' ? 'weapon_shield_tower' : 'weapon_shield_wood';
    const sh = assets.get(shKey) ?? assets.get('weapon_shield');
    if (sh) {
      ctx.save();
      ctx.translate(9.5 * s, 26.5 * s);
      ctx.rotate(-0.06);
      ctx.drawImage(sh, (-sh.width / 2) * s, (-sh.height / 2) * s, sh.width * s, sh.height * s);
      ctx.restore();
    }
  }

  ctx.restore();
}
