/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react';
import { ITEMS } from '../content/items.ts';
import { BLACKSMITH_RECIPES } from '../content/recipes.ts';
import { SKILLS, TITLES } from '../content/skills.ts';
import { BODY_ZONE_LABELS, BODY_ZONES, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, EQUIP_SLOT_LABELS, getActiveWeapon, getPlayerMagicResistPct } from '../core/combat/stats.ts';
import { computeItemSellPrice } from '../core/combat/inventory.ts';
import { getDialogueNodeFiltered, TEMP_REWIND_ON_DEATH } from '../core/engine/engine.ts';
import {
  computeReachedFloor,
  isDefaultNickname,
  normalizeLeaderboardKey,
} from '../core/narrative/leaderboard.ts';
import {
  getChatWebSocketUrl,
  isOnlineApiConfigured,
  sanitizeChatHistory,
} from '../core/narrative/onlineApi.ts';
import { useGameStore } from '../store/gameStore.ts';
import { getOutfitLabel } from '../render/heroSprite.ts';
import { HeroPortraitCanvas, HeroSpritePreview } from './CharacterCreationModal.tsx';
import { SkillIcon } from './SkillIcon.tsx';
import type { EquipmentSlot, GameState, ItemCategory, ItemDef, ItemInstance } from '../core/types/index.ts';

const ASSETS_BASE = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');

const KNOWN_ITEM_SPRITES = new Set([
  'weapon_bow',
  'weapon_dagger',
  'weapon_heavy_greatsword',
  'weapon_lakiratas_sword',
  'weapon_lord_glaive',
  'weapon_orc_cleaver',
  'weapon_orc_war_spear',
  'weapon_phalanx_shield',
  'weapon_shield',
  'weapon_shield_tower',
  'weapon_shield_wood',
  'weapon_spear',
  'weapon_staff',
  'weapon_sword',
  'weapon_wand_spirits',
  'proj_arrow_reg',
  'proj_arrow_poison',
  'proj_arrow_para',
]);

function resolveItemIconSprite(def: ItemDef): string | null {
  if (KNOWN_ITEM_SPRITES.has(def.spriteKey)) {
    return `${ASSETS_BASE}assets/sprites/${def.spriteKey}.png`;
  }
  if (def.category === 'arrow') {
    const key =
      def.arrowType === 'poison'
        ? 'proj_arrow_poison'
        : def.arrowType === 'paralysis'
          ? 'proj_arrow_para'
          : 'proj_arrow_reg';
    return `${ASSETS_BASE}assets/sprites/${key}.png`;
  }
  if (def.id === 'heavy_tower_shield' || def.id === 'mine_shield') return `${ASSETS_BASE}assets/sprites/weapon_shield_tower.png`;
  if (def.id === 'phalanx_war_shield') return `${ASSETS_BASE}assets/sprites/weapon_phalanx_shield.png`;
  if (def.id === 'wooden_shield' || def.id === 'goblin_buckler') return `${ASSETS_BASE}assets/sprites/weapon_shield_wood.png`;
  if (def.category === 'shield') return `${ASSETS_BASE}assets/sprites/weapon_shield.png`;
  if (def.id === 'heavy_greatsword') return `${ASSETS_BASE}assets/sprites/weapon_heavy_greatsword.png`;
  if (def.id === 'lakiratas_sword' || def.id === 'lakiratas_relic_sword') return `${ASSETS_BASE}assets/sprites/weapon_lakiratas_sword.png`;
  if (def.id === 'goblin_lord_glaive') return `${ASSETS_BASE}assets/sprites/weapon_lord_glaive.png`;
  if (def.id === 'orc_cleaver') return `${ASSETS_BASE}assets/sprites/weapon_orc_cleaver.png`;
  if (def.id === 'orc_war_spear') return `${ASSETS_BASE}assets/sprites/weapon_orc_war_spear.png`;
  if (def.id === 'wand_of_random_spirits') return `${ASSETS_BASE}assets/sprites/weapon_wand_spirits.png`;
  if (def.weaponKind === 'bow' || def.category === 'bow') return `${ASSETS_BASE}assets/sprites/weapon_bow.png`;
  if (def.weaponKind === 'staff' || def.category === 'staff') return `${ASSETS_BASE}assets/sprites/weapon_staff.png`;
  if (def.weaponKind === 'dagger') return `${ASSETS_BASE}assets/sprites/weapon_dagger.png`;
  if (def.weaponKind === 'spear') return `${ASSETS_BASE}assets/sprites/weapon_spear.png`;
  if (def.weaponKind === 'sword' || def.category === 'weapon') return `${ASSETS_BASE}assets/sprites/weapon_sword.png`;
  return null;
}

const VAULT_STONE_STYLE: React.CSSProperties = {
  borderRadius: 12,
  border: '1px solid rgba(198, 154, 78, 0.44)',
  background:
    'radial-gradient(ellipse at 50% 0%, rgba(212, 154, 68, 0.1) 0%, transparent 56%), linear-gradient(180deg, rgba(24, 20, 30, 0.98) 0%, rgba(11, 9, 15, 0.99) 100%)',
  boxShadow: '0 26px 68px rgba(0, 0, 0, 0.88), inset 0 1px 0 rgba(255, 228, 168, 0.18)',
};

const VAULT_SYSTEM_STYLE: React.CSSProperties = {
  borderRadius: 12,
  border: '1px solid rgba(82, 188, 196, 0.44)',
  background:
    'radial-gradient(ellipse at 50% 0%, rgba(62, 182, 192, 0.12) 0%, transparent 58%), linear-gradient(180deg, rgba(14, 22, 32, 0.98) 0%, rgba(8, 11, 18, 0.99) 100%)',
  boxShadow: '0 26px 68px rgba(0, 0, 0, 0.88), 0 0 36px rgba(50, 181, 184, 0.1), inset 0 1px 0 rgba(140, 242, 232, 0.22)',
};

const VAULT_GOLD_STYLE: React.CSSProperties = {
  borderRadius: 14,
  border: '1px solid rgba(235, 184, 82, 0.62)',
  background:
    'radial-gradient(ellipse at 50% 0%, rgba(245, 198, 86, 0.16) 0%, transparent 58%), linear-gradient(180deg, rgba(30, 22, 16, 0.98) 0%, rgba(12, 9, 9, 0.99) 100%)',
  boxShadow: '0 28px 72px rgba(0, 0, 0, 0.9), 0 0 42px rgba(212, 152, 54, 0.18), inset 0 1px 0 rgba(255, 234, 170, 0.28)',
};

const HEADER_BAR_STYLE: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 12,
  padding: '14px 20px',
  borderBottom: '1px solid rgba(212, 162, 78, 0.24)',
  background: 'linear-gradient(180deg, rgba(255, 228, 168, 0.05) 0%, transparent 100%)',
  flexShrink: 0,
};

const SYSTEM_HEADER_BAR_STYLE: React.CSSProperties = {
  ...HEADER_BAR_STYLE,
  borderBottom: '1px solid rgba(82, 188, 196, 0.24)',
  background: 'linear-gradient(180deg, rgba(112, 226, 230, 0.06) 0%, transparent 100%)',
};

const MODAL_TITLE_STYLE: React.CSSProperties = {
  fontSize: 19,
  fontWeight: 700,
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  color: '#f7dfa0',
  lineHeight: 1.15,
  textShadow: '0 2px 10px rgba(0, 0, 0, 0.85)',
};

const CLOSE_BTN_STYLE: React.CSSProperties = {
  padding: '6px 13px',
  borderRadius: 7,
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  flexShrink: 0,
};

function ModalBackdrop({
  children,
  onClose,
  zIndex = 50,
  maxWidth = 900,
}: {
  children: React.ReactNode;
  onClose?: () => void;
  zIndex?: number;
  maxWidth?: number;
}) {
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'radial-gradient(ellipse at 50% 42%, rgba(20, 15, 26, 0.7) 0%, rgba(4, 3, 7, 0.9) 100%)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth, width: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
      >
        {children}
      </div>
    </div>
  );
}

function GoldCrestPill({ gold }: { gold: number }) {
  return (
    <span
      className="font-ui"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 13.5,
        fontWeight: 700,
        color: '#ffe08a',
        background: 'linear-gradient(180deg, rgba(132, 94, 34, 0.34) 0%, rgba(46, 32, 14, 0.78) 100%)',
        border: '1px solid rgba(226, 178, 78, 0.62)',
        borderRadius: 999,
        padding: '3px 11px',
        boxShadow: 'inset 0 1px 0 rgba(255, 238, 176, 0.24), 0 2px 10px rgba(0, 0, 0, 0.45)',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <span
        style={{
          width: 9,
          height: 9,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 30%, #fff4b8 0%, #f0b63e 55%, #8f5a12 100%)',
          boxShadow: '0 0 6px rgba(247, 212, 105, 0.7)',
        }}
      />
      {gold} G
    </span>
  );
}

const ITEM_CATEGORY_META: Record<ItemCategory, { label: string; border: string; glow: string; tint: string }> = {
  weapon: { label: 'Оружие', border: '#c49648', glow: 'rgba(196, 150, 72, 0.32)', tint: 'rgba(182, 134, 58, 0.2)' },
  shield: { label: 'Щит', border: '#c49648', glow: 'rgba(196, 150, 72, 0.32)', tint: 'rgba(182, 134, 58, 0.2)' },
  bow: { label: 'Лук', border: '#c49648', glow: 'rgba(196, 150, 72, 0.32)', tint: 'rgba(182, 134, 58, 0.2)' },
  staff: { label: 'Посох', border: '#b894eb', glow: 'rgba(164, 126, 232, 0.34)', tint: 'rgba(136, 96, 206, 0.2)' },
  armor: { label: 'Броня', border: '#c49648', glow: 'rgba(196, 150, 72, 0.3)', tint: 'rgba(168, 128, 62, 0.19)' },
  wrist: { label: 'Наручи', border: '#c49648', glow: 'rgba(196, 150, 72, 0.28)', tint: 'rgba(168, 128, 62, 0.18)' },
  gloves: { label: 'Перчатки', border: '#c49648', glow: 'rgba(196, 150, 72, 0.28)', tint: 'rgba(168, 128, 62, 0.18)' },
  belt: { label: 'Пояс', border: '#e2a63a', glow: 'rgba(226, 166, 58, 0.38)', tint: 'rgba(212, 147, 42, 0.22)' },
  ring: { label: 'Кольцо', border: '#dfb252', glow: 'rgba(223, 178, 82, 0.36)', tint: 'rgba(202, 152, 58, 0.2)' },
  medical: { label: 'Медицина', border: '#4ab87e', glow: 'rgba(74, 184, 126, 0.32)', tint: 'rgba(60, 154, 104, 0.2)' },
  consumable: { label: 'Зелье', border: '#4dc2cc', glow: 'rgba(77, 194, 204, 0.34)', tint: 'rgba(60, 154, 166, 0.2)' },
  food: { label: 'Провизия', border: '#55b0b5', glow: 'rgba(85, 176, 181, 0.26)', tint: 'rgba(60, 146, 152, 0.18)' },
  throwable: { label: 'Метательное', border: '#db6348', glow: 'rgba(219, 99, 72, 0.34)', tint: 'rgba(196, 81, 56, 0.2)' },
  arrow: { label: 'Стрелы', border: '#d96e4c', glow: 'rgba(217, 110, 76, 0.28)', tint: 'rgba(196, 81, 56, 0.18)' },
  loot: { label: 'Трофей', border: '#9c8c78', glow: 'rgba(156, 140, 120, 0.24)', tint: 'rgba(132, 116, 98, 0.18)' },
};

function getItemVisualMeta(
  def: ItemDef,
  inst?: ItemInstance | null
): { label: string; border: string; glow: string; tint: string; isRelic: boolean } {
  const base = ITEM_CATEGORY_META[def.category];
  if (inst?.spoiled) {
    return {
      label: `${base.label} • Испорчено`,
      border: '#eb3b49',
      glow: 'rgba(235, 59, 73, 0.42)',
      tint: 'rgba(235, 59, 73, 0.2)',
      isRelic: false,
    };
  }
  const isRelic = def.tags.includes('relic') || def.tags.includes('secret_reward') || def.tags.includes('ash_relic');
  if (isRelic) {
    return {
      ...base,
      label: `${base.label} • Реликвия`,
      border: '#f0be52',
      glow: 'rgba(245, 198, 86, 0.42)',
      tint: 'rgba(218, 162, 52, 0.22)',
      isRelic: true,
    };
  }
  return { ...base, isRelic: false };
}

function getShortSlotName(name: string): string {
  if (name.length <= 14) return name;
  const words = name.split(' ');
  const first = words[0] ?? name;
  if (first.length >= 12) return `${first.slice(0, 11)}…`;
  if (words.length >= 2) {
    const second = words[1] ?? '';
    const pair = `${first} ${second}`;
    if (pair.length <= 14) return pair;
    return `${first} ${second.slice(0, Math.max(1, 12 - first.length))}…`;
  }
  return `${name.slice(0, 12)}…`;
}

function ItemGlyph({ def, color, size = 22 }: { def: ItemDef; color: string; size?: number }) {
  const cat = def.category;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, filter: 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.72))' }}
    >
      {(cat === 'weapon' || cat === 'staff') && def.weaponKind === 'staff' ? (
        <>
          <path d="M6 20L15.5 7.5" stroke="#8a6c48" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M6 20L15.5 7.5" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="17" cy="5.8" r="3.4" fill={color} fillOpacity="0.3" stroke={color} strokeWidth="1.5" />
          <circle cx="17" cy="5.8" r="1.5" fill="#fff8d6" />
        </>
      ) : cat === 'weapon' ? (
        <>
          <path d="M6 18L18.5 5.5" stroke="#eef3f8" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M6 18L18.5 5.5" stroke={color} strokeWidth="0.9" strokeLinecap="round" strokeOpacity="0.65" />
          <path d="M7.5 13.5L11.5 17.5" stroke="#f0be52" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M4.8 19.2L7 17" stroke="#8a5e32" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="4.5" cy="19.5" r="1.2" fill="#f7d469" />
        </>
      ) : cat === 'shield' ? (
        <>
          <path
            d="M12 3.2L19 6.2V12.2C19 16.5 16 19.3 12 21C8 19.3 5 16.5 5 12.2V6.2L12 3.2Z"
            stroke={color}
            strokeWidth="1.8"
            fill={color}
            fillOpacity="0.24"
          />
          <path d="M12 6.5V17.8M8 10.8H16" stroke="#fff2d0" strokeWidth="1.1" strokeOpacity="0.55" strokeLinecap="round" />
          <circle cx="12" cy="10.8" r="1.5" fill="#f7d469" />
        </>
      ) : cat === 'bow' ? (
        <>
          <path d="M7 19C13.5 16 17.5 10.2 17.5 4.8" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M7 19L17.5 4.8" stroke="#efe4cc" strokeWidth="1" strokeOpacity="0.7" />
          <path d="M5.5 13.2L19 10.5" stroke="#f0be52" strokeWidth="1.4" strokeLinecap="round" />
        </>
      ) : cat === 'armor' ? (
        <>
          <path
            d="M7.5 4.2L12 6.8L16.5 4.2L20 8.2L17 10.8V19.6H7V10.8L4 8.2L7.5 4.2Z"
            stroke={color}
            strokeWidth="1.7"
            fill={color}
            fillOpacity="0.24"
            strokeLinejoin="round"
          />
          <path d="M12 7V19" stroke="#fff0c8" strokeWidth="1" strokeOpacity="0.45" />
          <path d="M7.5 11.5H16.5" stroke={color} strokeWidth="1" strokeOpacity="0.7" />
        </>
      ) : cat === 'wrist' ? (
        <>
          <path d="M7.5 6.5H16.5L18 17.5H6L7.5 6.5Z" stroke={color} strokeWidth="1.8" fill={color} fillOpacity="0.24" strokeLinejoin="round" />
          <path d="M7.2 10.5H16.8M6.6 14H17.4" stroke="#f7d469" strokeWidth="1.2" strokeOpacity="0.7" />
        </>
      ) : cat === 'gloves' ? (
        <>
          <path
            d="M8.5 12V6.5C8.5 5.4 10.2 5.4 10.2 6.5V10M10.2 10V5.2C10.2 4.1 12.2 4.1 12.2 5.2V10M12.2 10V5.8C12.2 4.7 14.2 4.7 14.2 5.8V10.5M14.2 10.5V7.5C14.2 6.4 16 6.4 16 7.5V14.5C16 17.6 14 19.6 11.5 19.6H9.8C7.8 19.6 6.2 17.8 6.2 15.8V13.2C6.2 12 7.5 11.4 8.5 12Z"
            stroke={color}
            strokeWidth="1.6"
            fill={color}
            fillOpacity="0.24"
            strokeLinejoin="round"
          />
          <path d="M7.5 16.5H14.8" stroke="#f7d469" strokeWidth="1.2" strokeLinecap="round" />
        </>
      ) : cat === 'belt' ? (
        <>
          <rect x="2.8" y="9" width="18.4" height="6" rx="2" stroke={color} strokeWidth="1.7" fill={color} fillOpacity="0.24" />
          <rect x="9" y="7.2" width="6" height="9.6" rx="1.6" stroke="#f7d469" strokeWidth="1.7" fill="rgba(247,212,105,0.22)" />
          <circle cx="12" cy="12" r="1.4" fill="#fff5cc" />
        </>
      ) : cat === 'ring' ? (
        <>
          <circle cx="12" cy="14" r="5.5" stroke={color} strokeWidth="2.1" fill="none" />
          <path d="M9.4 7.8L12 4.2L14.6 7.8L12 9.8L9.4 7.8Z" fill="#fff0a8" stroke={color} strokeWidth="1" />
        </>
      ) : cat === 'medical' ? (
        <>
          <rect x="4.5" y="4.5" width="15" height="15" rx="3.2" stroke={color} strokeWidth="1.7" fill={color} fillOpacity="0.22" />
          <path d="M12 8V16M8 12H16" stroke="#d8ffe6" strokeWidth="2.4" strokeLinecap="round" />
        </>
      ) : cat === 'consumable' ? (
        <>
          <path
            d="M9.8 4H14.2V7.8L18.2 15.2C18.9 17 17.6 19.6 15.4 19.6H8.6C6.4 19.6 5.1 17 5.8 15.2L9.8 7.8V4Z"
            stroke={color}
            strokeWidth="1.7"
            fill={color}
            fillOpacity="0.28"
            strokeLinejoin="round"
          />
          <path d="M8.8 3.6H15.2" stroke="#efe4cc" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M8 14.5H16" stroke="#b6fff9" strokeWidth="1.4" strokeOpacity="0.85" />
          <circle cx="10.2" cy="16.4" r="1.1" fill="#e6fffc" opacity="0.85" />
        </>
      ) : cat === 'food' ? (
        <>
          <path
            d="M5.5 14.8C5.5 10 8.8 6.5 13.8 6.5C16.8 6.5 19 8.4 19 11.2C19 16 14.8 18.5 9.6 18.5C7 18.5 5.5 16.9 5.5 14.8Z"
            stroke={color}
            strokeWidth="1.7"
            fill={color}
            fillOpacity="0.26"
          />
          <path d="M10.5 10.5C12 9.5 14 9.5 15.2 10.5" stroke="#e4fdff" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
        </>
      ) : cat === 'throwable' ? (
        <>
          <circle cx="11" cy="14" r="5.8" stroke={color} strokeWidth="1.7" fill={color} fillOpacity="0.3" />
          <path d="M14.8 8.8L18 5.4" stroke="#f7d469" strokeWidth="2" strokeLinecap="round" />
          <circle cx="18.6" cy="4.8" r="1.8" fill="#ff9478" />
          <circle cx="8.8" cy="12" r="1.2" fill="#ffe4cc" opacity="0.6" />
        </>
      ) : cat === 'arrow' ? (
        <>
          <path d="M5 19L17.5 6.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
          <path d="M13 6.5H17.5V11" stroke="#efe4cc" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.6 15.6L8 19M6.6 13.6L10 17" stroke="#d4c6b0" strokeWidth="1.4" />
        </>
      ) : (
        <>
          <path
            d="M12 3.8L18.8 10L12 20.2L5.2 10L12 3.8Z"
            stroke={color}
            strokeWidth="1.7"
            fill={color}
            fillOpacity="0.26"
            strokeLinejoin="round"
          />
          <path d="M8.5 10L12 16.5L15.5 10" stroke="#fff0d2" strokeWidth="1" strokeOpacity="0.55" />
        </>
      )}
    </svg>
  );
}

function ItemIcon({
  def,
  color,
  size = 30,
}: {
  def: ItemDef;
  color: string;
  size?: number;
}) {
  const spriteSrc = resolveItemIconSprite(def);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [spriteSrc]);

  if (spriteSrc && !broken) {
    return (
      <img
        src={spriteSrc}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          flexShrink: 0,
          filter: 'drop-shadow(0 3px 5px rgba(0, 0, 0, 0.82))',
          pointerEvents: 'none',
        }}
      />
    );
  }
  return <ItemGlyph def={def} color={color} size={Math.round(size * 0.86)} />;
}

function formatPrimaryStatChip(def: ItemDef): string | null {
  if (def.attackBonus > 0) return `+${def.attackBonus} АТК`;
  if (def.defenseBonus > 0) return `+${def.defenseBonus} ЗАЩ`;
  if (def.hpBonus > 0) return `+${def.hpBonus} HP`;
  if (def.mpBonus > 0) return `+${def.mpBonus} MP`;
  if (def.magicResistPct && def.magicResistPct > 0) return `+${def.magicResistPct}% МАГ`;
  return null;
}

function renderEquipDelta(player: GameState['player'], itemId: string, large = false) {
  const def = ITEMS[itemId];
  if (!def?.slot) return null;
  const curInst = player.equipment[def.slot];
  const curDef = curInst ? ITEMS[curInst.itemId] : null;
  const isSlotEmpty = !curDef;
  const diffs: Array<{ label: string; val: number; suffix?: string }> = [
    { label: 'АТК', val: def.attackBonus - (curDef?.attackBonus ?? 0) },
    { label: 'ЗАЩ', val: def.defenseBonus - (curDef?.defenseBonus ?? 0) },
    { label: 'HP', val: def.hpBonus - (curDef?.hpBonus ?? 0) },
    { label: 'MP', val: def.mpBonus - (curDef?.mpBonus ?? 0) },
    { label: 'ПРБ', val: (def.armorPierce ?? 0) - (curDef?.armorPierce ?? 0) },
    { label: '2Р', val: (def.twoHandedBonusAtk ?? 0) - (curDef?.twoHandedBonusAtk ?? 0) },
    { label: 'ДАЛ', val: (def.range ?? 1) - (curDef?.range ?? 1) },
    { label: 'СОПР. МАГ', val: (def.magicResistPct ?? 0) - (curDef?.magicResistPct ?? 0), suffix: '%' },
  ].filter((x) => x.val !== 0);
  if (diffs.length === 0 && !isSlotEmpty) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: large ? 7 : 5, flexWrap: 'wrap', fontSize: large ? 12 : 10.5, fontWeight: 700, marginTop: large ? 6 : 3 }}>
      {diffs.map((x) => (
        <span
          key={x.label}
          className="font-ui"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            color: x.val > 0 ? '#69e097' : '#ff8e96',
            background: x.val > 0 ? 'rgba(42, 168, 102, 0.2)' : 'rgba(235, 59, 73, 0.18)',
            border: `1px solid ${x.val > 0 ? 'rgba(105, 224, 151, 0.52)' : 'rgba(255, 130, 138, 0.48)'}`,
            borderRadius: 999,
            padding: large ? '2px 9px' : '1px 6px',
          }}
        >
          <span aria-hidden="true" style={{ fontSize: large ? 9.5 : 8.5, lineHeight: 1 }}>
            {x.val > 0 ? '▲' : '▼'}
          </span>
          {x.label} {x.val > 0 ? `+${x.val}` : x.val}{x.suffix ?? ''}
        </span>
      ))}
      {isSlotEmpty && (
        <span
          className="font-ui"
          style={{
            fontSize: large ? 11.5 : 10,
            fontWeight: 600,
            color: 'rgba(105, 224, 151, 0.88)',
            letterSpacing: '0.01em',
          }}
        >
          в пустой слот
        </span>
      )}
    </div>
  );
}

function needsDestroyConfirm(def: ItemDef): boolean {
  return (
    Boolean(def.slot) ||
    def.price >= 120 ||
    def.tags.includes('relic') ||
    def.tags.includes('rare') ||
    def.tags.includes('secret_reward') ||
    Boolean(def.grantsWeaponSkill) ||
    Boolean(def.grantsSkill)
  );
}

const LEFT_PAPER_DOLL_SLOTS: EquipmentSlot[] = ['mainHand', 'offHand', 'beltQuick', 'gloves'];
const RIGHT_PAPER_DOLL_SLOTS: EquipmentSlot[] = ['armor', 'wristGuard', 'ring1', 'ring2'];

const SHORT_EQUIP_LABELS: Record<EquipmentSlot, string> = {
  mainHand: 'Осн. рука',
  offHand: 'Лев. рука',
  beltQuick: 'Зап. ор. [Q]',
  belt: 'Пояс',
  armor: 'Броня',
  wristGuard: 'Наручи',
  gloves: 'Перчатки',
  ring1: 'Кольцо I',
  ring2: 'Кольцо II',
};

function EmptySlotIcon({ slot }: { slot: EquipmentSlot }) {
  const stroke = 'rgba(176, 156, 124, 0.28)';
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {slot === 'mainHand' || slot === 'beltQuick' ? (
        <path d="M6 18L18 6M8 13L11 16" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
      ) : slot === 'offHand' ? (
        <path d="M12 4L18 6.8V12.2C18 16 15.4 18.6 12 20C8.6 18.6 6 16 6 12.2V6.8L12 4Z" stroke={stroke} strokeWidth="1.6" />
      ) : slot === 'belt' ? (
        <>
          <rect x="3.5" y="9.5" width="17" height="5" rx="1.6" stroke={stroke} strokeWidth="1.5" />
          <rect x="9.5" y="8" width="5" height="8" rx="1.2" stroke={stroke} strokeWidth="1.5" />
        </>
      ) : slot === 'armor' ? (
        <path d="M7.5 4.8L12 7L16.5 4.8L19.5 8.5L16.8 11V19H7.2V11L4.5 8.5L7.5 4.8Z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
      ) : slot === 'wristGuard' ? (
        <path d="M8 7H16L17.2 17H6.8L8 7Z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
      ) : slot === 'gloves' ? (
        <path d="M9 12V6.5C9 5.5 11 5.5 11 6.5V10M11 10V5.5C11 4.5 13 4.5 13 5.5V10M13 10V6.5C13 5.5 15 5.5 15 6.5V14.5C15 17 13.5 19 11 19H10C8 19 7 17.5 7 15.5V13Z" stroke={stroke} strokeWidth="1.4" />
      ) : (
        <>
          <circle cx="12" cy="14" r="5" stroke={stroke} strokeWidth="1.6" />
          <path d="M10 8.5L12 5.5L14 8.5Z" stroke={stroke} strokeWidth="1.3" />
        </>
      )}
    </svg>
  );
}

function PaperDollTile({
  slot,
  item,
  onUnequip,
  isActiveWeaponSlot,
  layout = 'vertical',
}: {
  slot: EquipmentSlot;
  item: ItemInstance | null;
  onUnequip: (slot: EquipmentSlot) => void;
  isActiveWeaponSlot?: boolean;
  layout?: 'vertical' | 'horizontal';
}) {
  const [hovered, setHovered] = useState(false);
  const def = item ? ITEMS[item.itemId] ?? null : null;
  const meta = def ? getItemVisualMeta(def, item) : null;
  const statChip = def ? formatPrimaryStatChip(def) : null;
  const isHorizontal = layout === 'horizontal';

  return (
    <button
      type="button"
      data-testid={`equip-slot-${slot}`}
      disabled={!def}
      onClick={() => def && onUnequip(slot)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      title={
        def
          ? `${EQUIP_SLOT_LABELS[slot]}: ${def.name}\n${def.description}\n\nНажмите, чтобы снять.`
          : `${EQUIP_SLOT_LABELS[slot]}: пусто`
      }
      style={{
        position: 'relative',
        width: '100%',
        height: isHorizontal ? 48 : 68,
        padding: isHorizontal ? '6px 10px' : '6px 6px 5px',
        borderRadius: 9,
        cursor: def ? 'pointer' : 'default',
        display: 'flex',
        flexDirection: isHorizontal ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: isHorizontal ? 8 : 2,
        textAlign: isHorizontal ? 'left' : 'center',
        background: meta
          ? hovered
            ? `radial-gradient(ellipse at 50% 25%, ${meta.glow} 0%, rgba(28, 22, 30, 0.98) 85%)`
            : `linear-gradient(180deg, ${meta.tint} 0%, rgba(16, 13, 22, 0.97) 100%)`
          : 'linear-gradient(180deg, rgba(16, 14, 22, 0.72) 0%, rgba(10, 9, 15, 0.85) 100%)',
        border: `1.5px solid ${
          hovered && def
            ? '#f7d469'
            : meta
              ? meta.border
              : 'rgba(130, 114, 96, 0.24)'
        }`,
        boxShadow:
          hovered && def
            ? `0 0 14px rgba(247, 212, 105, 0.36), inset 0 1px 0 rgba(255, 240, 198, 0.28)`
            : meta
              ? `0 0 10px ${meta.glow}, inset 0 1px 0 rgba(255, 238, 196, 0.14)`
              : 'inset 0 2px 6px rgba(0, 0, 0, 0.5)',
        transition: 'border-color 140ms ease, box-shadow 140ms ease, transform 120ms ease',
        transform: hovered && def ? 'translateY(-1px)' : 'none',
      }}
    >
      {isActiveWeaponSlot && def && (
        <span
          title="Активно в руках"
          style={{
            position: 'absolute',
            top: 4,
            left: 5,
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#f7d469',
            boxShadow: '0 0 6px #f7d469',
          }}
        />
      )}

      {hovered && def && (
        <span
          className="font-ui"
          style={{
            position: 'absolute',
            top: 2,
            right: 5,
            fontSize: 10,
            fontWeight: 700,
            color: '#ffe0a0',
            opacity: 0.9,
          }}
        >
          ×
        </span>
      )}

      {isHorizontal ? (
        def && meta ? (
          <>
            <ItemIcon def={def} color={meta.border} size={24} />
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1, gap: 1 }}>
              <span
                className="font-ui"
                style={{
                  fontSize: 9.5,
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                  color: '#b8a688',
                  lineHeight: 1.05,
                }}
              >
                {SHORT_EQUIP_LABELS[slot]}
              </span>
              <span
                className="font-ui"
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: '#efe4cc',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  lineHeight: 1.12,
                }}
              >
                {statChip ? `${statChip} · ${def.name}` : def.name}
              </span>
            </div>
          </>
        ) : (
          <>
            <EmptySlotIcon slot={slot} />
            <span
              className="font-ui"
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: 'rgba(166, 152, 130, 0.62)',
                lineHeight: 1.1,
              }}
            >
              {SHORT_EQUIP_LABELS[slot]}
            </span>
          </>
        )
      ) : def && meta ? (
        <>
          <ItemIcon def={def} color={meta.border} size={28} />
          <span
            className="font-ui"
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              letterSpacing: '0.02em',
              color: '#b8a688',
              lineHeight: 1.05,
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {SHORT_EQUIP_LABELS[slot]}
          </span>
          {statChip ? (
            <span
              className="font-ui"
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                color: '#fff2cc',
                background: 'rgba(10, 9, 14, 0.72)',
                border: `1px solid ${meta.border}`,
                borderRadius: 999,
                padding: '0 5px',
                lineHeight: '13px',
              }}
            >
              {statChip}
            </span>
          ) : (
            <span
              className="font-ui"
              style={{
                fontSize: 9.5,
                color: '#efe4cc',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                lineHeight: 1.1,
              }}
            >
              {getShortSlotName(def.name)}
            </span>
          )}
        </>
      ) : (
        <>
          <EmptySlotIcon slot={slot} />
          <span
            className="font-ui"
            style={{
              fontSize: 9.5,
              fontWeight: 600,
              color: 'rgba(166, 152, 130, 0.56)',
              lineHeight: 1.1,
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {SHORT_EQUIP_LABELS[slot]}
          </span>
        </>
      )}
    </button>
  );
}

function BackpackSlotButton({
  idx,
  item,
  isSelected,
  onSelect,
}: {
  idx: number;
  item: ItemInstance | null;
  isSelected: boolean;
  onSelect: (idx: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const def = item ? ITEMS[item.itemId] ?? null : null;
  const meta = def && item ? getItemVisualMeta(def, item) : null;

  return (
    <button
      type="button"
      data-testid={`inv-slot-${idx}`}
      onClick={() => onSelect(idx)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      title={
        def && item
          ? `${def.name}${item.count > 1 ? ` ×${item.count}` : ''}${item.quality !== undefined ? ` (${item.quality}%)` : ''}${item.spoiled ? ' — ИСПОРЧЕНО!' : ''}`
          : 'Пустой слот'
      }
      style={{
        position: 'relative',
        height: 82,
        padding: '6px 5px 5px',
        borderRadius: 9,
        cursor: 'pointer',
        textAlign: 'center',
        background: isSelected
          ? 'radial-gradient(ellipse at 50% 25%, rgba(245, 200, 82, 0.34) 0%, rgba(36, 28, 18, 0.98) 85%)'
          : meta
            ? hovered
              ? `radial-gradient(ellipse at 50% 28%, ${meta.glow} 0%, rgba(24, 20, 30, 0.97) 88%)`
              : `linear-gradient(180deg, ${meta.tint} 0%, rgba(15, 13, 21, 0.97) 100%)`
            : hovered
              ? 'rgba(26, 22, 34, 0.88)'
              : 'rgba(12, 10, 17, 0.78)',
        border: `1.5px solid ${
          isSelected
            ? '#f7d469'
            : hovered && meta
              ? '#e5bc66'
              : meta
                ? meta.border
                : hovered
                  ? 'rgba(164, 142, 106, 0.34)'
                  : 'rgba(92, 82, 78, 0.28)'
        }`,
        boxShadow: isSelected
          ? '0 0 16px rgba(245, 204, 83, 0.45), inset 0 0 12px rgba(245, 204, 83, 0.16)'
          : meta
            ? `0 0 8px ${meta.glow.replace(/0\.\d+/, '0.18')}, inset 0 1px 0 rgba(255, 240, 200, 0.1)`
            : 'inset 0 2px 6px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        minWidth: 0,
        transform: isSelected || (hovered && meta) ? 'translateY(-1px)' : 'none',
        transition: 'border-color 130ms ease, box-shadow 130ms ease, transform 120ms ease, background 130ms ease',
      }}
    >
      {def && item && meta ? (
        <>
          {/* Quality % dot/chip (top-right) */}
          {item.quality !== undefined && (
            <span
              className="font-ui"
              style={{
                position: 'absolute',
                top: 3,
                right: 3,
                fontSize: 9,
                fontWeight: 700,
                lineHeight: '11px',
                padding: '0 4px',
                borderRadius: 999,
                background: 'rgba(8, 7, 12, 0.9)',
                color: item.quality >= 80 ? '#f7d469' : item.quality >= 50 ? '#d8c9b0' : '#ff948b',
                border: '1px solid rgba(255, 255, 255, 0.14)',
              }}
            >
              {item.quality}%
            </span>
          )}

          {/* Spoiled warning dot (top-left) */}
          {item.spoiled && (
            <span
              title="Испорчено"
              style={{
                position: 'absolute',
                top: 4,
                left: 4,
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#eb3b49',
                boxShadow: '0 0 8px #eb3b49',
              }}
            />
          )}

          <ItemIcon def={def} color={item.spoiled ? '#ff8288' : meta.border} size={28} />

          <span
            className="font-ui"
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              lineHeight: 1.15,
              color: item.spoiled ? '#ff948b' : '#f2e6cf',
              maxWidth: '100%',
              maxHeight: '2.3em',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflowWrap: 'anywhere',
              wordBreak: 'break-word',
            }}
          >
            {def.name}
          </span>

          {/* Stack count pill (bottom-right) */}
          {item.count > 1 && (
            <span
              className="font-ui"
              style={{
                position: 'absolute',
                bottom: 3,
                right: 3,
                fontSize: 10,
                fontWeight: 800,
                lineHeight: '13px',
                padding: '0 5px',
                borderRadius: 999,
                background: 'rgba(8, 7, 12, 0.94)',
                color: '#fff4d0',
                border: `1px solid ${meta.border}`,
                boxShadow: '0 2px 5px rgba(0, 0, 0, 0.65)',
              }}
            >
              ×{item.count}
            </span>
          )}
        </>
      ) : (
        <span style={{ color: 'rgba(130, 118, 108, 0.24)', fontSize: 14 }}>✦</span>
      )}
    </button>
  );
}

export function InventoryModal({ game }: { game: GameState }) {
  const { sendCommand, setModal, setTargetingMode } = useGameStore();
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [confirmDestroySlot, setConfirmDestroySlot] = useState<number | null>(null);
  const p = game.player;
  const d = computeDerivedStats(p);

  useEffect(() => {
    setConfirmDestroySlot(null);
  }, [selectedSlot]);

  useEffect(() => {
    if (selectedSlot !== null && !p.inventory[selectedSlot]) {
      setSelectedSlot(null);
      setConfirmDestroySlot(null);
    }
  }, [selectedSlot, p.inventory]);

  const usedCount = p.inventory.reduce((acc, it) => acc + (it ? 1 : 0), 0);
  const selItem = selectedSlot !== null ? (p.inventory[selectedSlot] ?? null) : null;
  const selDef = selItem ? (ITEMS[selItem.itemId] ?? null) : null;
  const selMeta = selDef ? getItemVisualMeta(selDef, selItem) : null;
  const mrPct = getPlayerMagicResistPct(p);

  const statCrests: Array<{ label: string; value: string; accent: string }> = [
    { label: 'HP', value: `${Math.round(p.hp)}/${d.maxHp}`, accent: '#ff7d88' },
    { label: 'MP', value: `${Math.round(p.mp)}/${d.maxMp}`, accent: '#7cf0e4' },
    { label: 'АТК', value: `${d.attackPower}`, accent: '#f7d469' },
    { label: 'ЗАЩ', value: `${d.defense}`, accent: '#c9d6e6' },
    { label: 'СИЛ', value: `${d.strength}`, accent: '#f0a65a' },
    { label: 'ЛОВ', value: `${d.agility}`, accent: '#8ad880' },
    { label: 'ИНТ', value: `${d.intelligence}`, accent: '#9cc8ff' },
    { label: 'СОПР. МАГ', value: `${mrPct}%`, accent: '#c7a4f7' },
  ];

  const handleUnequip = (slot: EquipmentSlot) => {
    sendCommand({ type: 'UNEQUIP_ITEM', slot });
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={1020}>
      <div
        className="panel-stone"
        style={{
          ...VAULT_STONE_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          overflow: 'hidden',
        }}
        data-testid="inventory-modal"
      >
        {/* Pinned Sleek Header */}
        <div style={HEADER_BAR_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 13, flexWrap: 'wrap' }}>
            <span className="font-ui" style={MODAL_TITLE_STYLE}>
              Рюкзак и экипировка
            </span>
            <GoldCrestPill gold={p.gold} />
            <span
              className="font-ui"
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: '#b8a890',
                background: 'rgba(16, 14, 22, 0.78)',
                border: '1px solid rgba(164, 142, 108, 0.28)',
                borderRadius: 999,
                padding: '2px 10px',
              }}
            >
              Ур. {p.level} • {usedCount}/20 слотов
            </span>
          </div>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={CLOSE_BTN_STYLE}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Scrollable Inner Vault */}
        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 18px' }}>
          <div
            className="modal-grid-inv"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(330px, 46fr) minmax(0, 54fr)',
              gap: 18,
              alignItems: 'start',
            }}
          >
            {/* LEFT COLUMN (46%): Symmetrical Paper-Doll Altar + Hero Stat Crests + Attack Breakdown */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  borderRadius: 12,
                  padding: '13px 11px 11px',
                  border: '1px solid rgba(196, 152, 74, 0.34)',
                  background:
                    'radial-gradient(ellipse at 50% 34%, rgba(226, 168, 76, 0.16) 0%, rgba(16, 13, 22, 0.96) 68%)',
                  boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.14), 0 10px 26px rgba(0, 0, 0, 0.5)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 9,
                    padding: '0 4px',
                  }}
                >
                  <span
                    className="font-ui"
                    style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#dcc496' }}
                  >
                    СНАРЯЖЕНИЕ ГЕРОЯ
                  </span>
                  <span
                    className="font-ui"
                    style={{
                      fontSize: 10.5,
                      color: '#a89a84',
                    }}
                  >
                    Нажмите на слот, чтобы снять
                  </span>
                </div>

                {/* Symmetrical 3-Column Paper-Doll Altar */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(74px, 1fr) 152px minmax(74px, 1fr)',
                    gap: 8,
                    alignItems: 'start',
                  }}
                >
                  {/* Left Wing (4 equipment tiles) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    {LEFT_PAPER_DOLL_SLOTS.map((slot) => (
                      <PaperDollTile
                        key={slot}
                        slot={slot}
                        item={p.equipment[slot]}
                        onUnequip={handleUnequip}
                        isActiveWeaponSlot={
                          (p.activeWeaponSet === 'main' && slot === 'mainHand') ||
                          (p.activeWeaponSet === 'belt' && slot === 'beltQuick')
                        }
                      />
                    ))}
                  </div>

                  {/* Center Sculpted Obsidian & Brass Pedestal + Belt */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <div
                      style={{
                        position: 'relative',
                        borderRadius: 12,
                        padding: '8px 4px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        border: '1px solid rgba(212, 162, 78, 0.36)',
                        background:
                          'radial-gradient(ellipse at 50% 34%, rgba(232, 174, 80, 0.24) 0%, rgba(74, 48, 22, 0.14) 48%, rgba(8, 7, 12, 0.94) 84%)',
                        boxShadow:
                          'inset 0 1px 0 rgba(255, 232, 176, 0.2), inset 0 -16px 28px rgba(0, 0, 0, 0.7), 0 8px 20px rgba(0, 0, 0, 0.6)',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Subtle etched rune circle */}
                      <svg
                        viewBox="0 0 150 150"
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          width: 140,
                          height: 140,
                          top: 10,
                          left: '50%',
                          transform: 'translateX(-50%)',
                          opacity: 0.28,
                          pointerEvents: 'none',
                        }}
                      >
                        <circle cx="75" cy="75" r="64" fill="none" stroke="#e5ba68" strokeWidth="0.9" strokeDasharray="3 5" />
                        <circle cx="75" cy="75" r="49" fill="none" stroke="#c89238" strokeWidth="0.7" />
                        <path d="M75 6 L75 18 M75 132 L75 144 M6 75 L18 75 M132 75 L144 75" stroke="#f0c86e" strokeWidth="0.8" />
                      </svg>

                      <HeroSpritePreview
                        appearance={p.appearance}
                        width={142}
                        height={162}
                        embedded
                        gear={{
                          activeWeaponId: getActiveWeapon(p)?.itemId ?? null,
                          secondaryWeaponId:
                            (p.activeWeaponSet === 'main' ? p.equipment.beltQuick?.itemId : p.equipment.mainHand?.itemId) ?? null,
                          offHandId: p.equipment.offHand?.itemId ?? null,
                        }}
                      />

                      {/* Engraved Brass Nameplate */}
                      <div
                        style={{
                          marginTop: 2,
                          textAlign: 'center',
                          maxWidth: '94%',
                          padding: '3px 9px',
                          borderRadius: 999,
                          border: '1px solid rgba(212, 162, 78, 0.34)',
                          background: 'rgba(10, 8, 14, 0.85)',
                        }}
                      >
                        <div
                          className="font-ui"
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: '#fff2d2',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.name}
                        </div>
                        <div className="font-ui" style={{ fontSize: 10, color: '#bfb094', lineHeight: 1.1 }}>
                          {getOutfitLabel(p.appearance.outfit)}
                        </div>
                      </div>

                      <div
                        className="font-ui"
                        style={{
                          marginTop: 5,
                          fontSize: 9.5,
                          fontWeight: 700,
                          letterSpacing: '0.06em',
                          color: p.activeWeaponSet === 'main' ? '#f7d469' : '#84f0e6',
                        }}
                      >
                        {p.activeWeaponSet === 'main' ? 'АКТИВНО: ОСНОВНОЕ' : 'АКТИВНО: ЗАПАСНОЕ [Q]'}
                      </div>
                    </div>

                    <PaperDollTile
                      slot="belt"
                      item={p.equipment.belt}
                      onUnequip={handleUnequip}
                      layout="horizontal"
                    />
                  </div>

                  {/* Right Wing (4 equipment tiles) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    {RIGHT_PAPER_DOLL_SLOTS.map((slot) => (
                      <PaperDollTile
                        key={slot}
                        slot={slot}
                        item={p.equipment[slot]}
                        onUnequip={handleUnequip}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Hero Stat Crest Grid (4×2) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {statCrests.map((st) => (
                  <div
                    key={st.label}
                    style={{
                      padding: '6px 7px',
                      borderRadius: 8,
                      textAlign: 'center',
                      background: 'linear-gradient(180deg, rgba(24, 20, 32, 0.9) 0%, rgba(12, 10, 17, 0.95) 100%)',
                      border: `1px solid ${st.accent}3d`,
                      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
                    }}
                  >
                    <div
                      className="font-ui"
                      style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.06em', color: '#a89a84' }}
                    >
                      {st.label}
                    </div>
                    <div
                      className="font-ui"
                      style={{ fontSize: 13.5, fontWeight: 800, color: st.accent, lineHeight: 1.25 }}
                    >
                      {st.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Sleek Attack Breakdown Strip */}
              <details
                style={{
                  borderRadius: 9,
                  border: `1px solid ${d.iyrakActive ? 'rgba(245, 204, 83, 0.45)' : 'rgba(82, 188, 196, 0.32)'}`,
                  background: 'linear-gradient(180deg, rgba(16, 22, 32, 0.88) 0%, rgba(10, 12, 19, 0.95) 100%)',
                  padding: '8px 12px',
                }}
              >
                <summary
                  className="font-ui"
                  style={{
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    color: d.iyrakActive ? '#f7d469' : '#84f0e6',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    listStyle: 'none',
                  }}
                >
                  <span>
                    РАСЧЁТ АТАКИ: <strong style={{ color: '#fff3d4' }}>{d.attackPower}</strong>
                    {d.iyrakActive && <span style={{ color: '#f7d469', marginLeft: 7 }}>★ Айрак</span>}
                  </span>
                  <span style={{ fontSize: 11, color: '#9e9382', fontWeight: 600 }}>подробнее ▾</span>
                </summary>
                <div style={{ marginTop: 8, paddingTop: 7, borderTop: '1px solid rgba(255,255,255,0.08)', display: 'grid', gap: 3 }}>
                  {d.attackBreakdown.map((part, i) => (
                    <div
                      key={i}
                      className="font-ui"
                      style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#d0c0a6' }}
                    >
                      <span>{part.source}</span>
                      <span style={{ color: '#f7d469', fontWeight: 700 }}>+{part.bonus}</span>
                    </div>
                  ))}
                  {!d.iyrakActive && (
                    <div className="font-ui" style={{ fontSize: 11, color: '#948876', marginTop: 3 }}>
                      Без Техники Айрак учитывается только активное оружие.
                    </div>
                  )}
                </div>
              </details>
            </div>

            {/* RIGHT COLUMN (54%): 5×4 Backpack Grid + Rich Inspector Card + 6-Zone Anatomy */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
              {/* Legend Row */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#84f0e6' }}>
                  ХРАНИЛИЩЕ РЮКЗАКА <span style={{ color: '#9e917d', fontWeight: 500, letterSpacing: '0.02em' }}>• стак до 20</span>
                </span>
                <div className="font-ui" style={{ display: 'flex', gap: 9, fontSize: 10.5, color: '#b8ab95', flexWrap: 'wrap' }}>
                  {[
                    { c: '#c49648', l: 'Снаряж.' },
                    { c: '#4ab87e', l: 'Мед.' },
                    { c: '#4dc2cc', l: 'Расходн.' },
                    { c: '#db6348', l: 'Брос.' },
                    { c: '#9c8c78', l: 'Трофеи' },
                  ].map((it) => (
                    <span key={it.l} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <i style={{ width: 7, height: 7, borderRadius: '50%', background: it.c, boxShadow: `0 0 6px ${it.c}` }} />
                      {it.l}
                    </span>
                  ))}
                </div>
              </div>

              {/* 5×4 Backpack Grid (20 slots) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                  gap: 7,
                  padding: 9,
                  borderRadius: 11,
                  background: 'rgba(10, 8, 15, 0.72)',
                  border: '1px solid rgba(164, 134, 82, 0.22)',
                  boxShadow: 'inset 0 2px 10px rgba(0, 0, 0, 0.6)',
                }}
              >
                {p.inventory.map((it, idx) => (
                  <BackpackSlotButton
                    key={`${idx}-${it?.uid ?? 'empty'}`}
                    idx={idx}
                    item={it}
                    isSelected={selectedSlot === idx && Boolean(it)}
                    onSelect={(slot) => setSelectedSlot(p.inventory[slot] ? slot : null)}
                  />
                ))}
              </div>

              {/* Rich Item Inspector Card */}
              <div
                data-testid="inv-inspector"
                style={{
                  minHeight: 152,
                  padding: '13px 15px',
                  borderRadius: 11,
                  background: selMeta
                    ? `radial-gradient(ellipse at 12% 18%, ${selMeta.glow.replace(/0\.\d+/, '0.2')} 0%, rgba(15, 13, 21, 0.98) 65%)`
                    : 'linear-gradient(180deg, rgba(20, 17, 27, 0.92) 0%, rgba(12, 10, 17, 0.96) 100%)',
                  border: `1px solid ${selMeta ? selMeta.border : 'rgba(130, 118, 108, 0.28)'}`,
                  boxShadow: selMeta
                    ? `0 0 20px ${selMeta.glow.replace(/0\.\d+/, '0.18')}, inset 0 1px 0 rgba(255, 240, 200, 0.14)`
                    : 'inset 0 1px 0 rgba(255, 255, 255, 0.04)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                {selItem && selDef && selMeta && selectedSlot !== null ? (
                  <>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                          <div
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: 10,
                              background: `radial-gradient(circle at 50% 35%, ${selMeta.glow} 0%, rgba(12, 10, 18, 0.96) 90%)`,
                              border: `1.5px solid ${selMeta.border}`,
                              boxShadow: `0 4px 14px rgba(0, 0, 0, 0.55), 0 0 12px ${selMeta.glow.replace(/0\.\d+/, '0.22')}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <ItemIcon def={selDef} color={selItem.spoiled ? '#ff8288' : selMeta.border} size={38} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div
                              className="font-ui"
                              style={{
                                fontSize: 17.5,
                                fontWeight: 700,
                                color: selItem.spoiled ? '#ff948b' : '#fff3d4',
                                lineHeight: 1.18,
                              }}
                            >
                              {selDef.name}
                              {selItem.count > 1 && (
                                <span style={{ fontSize: 13.5, color: '#f7d469', marginLeft: 7 }}>×{selItem.count}</span>
                              )}
                            </div>
                            <div
                              className="font-ui"
                              style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}
                            >
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  padding: '1px 8px',
                                  borderRadius: 999,
                                  color: selMeta.isRelic ? '#fff2b8' : '#efe4cc',
                                  border: `1px solid ${selMeta.border}`,
                                  background: selMeta.tint,
                                }}
                              >
                                {selMeta.label}
                              </span>
                              {selItem.quality !== undefined && (
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 700,
                                    padding: '1px 8px',
                                    borderRadius: 999,
                                    color: selItem.quality >= 80 ? '#f7d469' : '#d8c9b0',
                                    background: 'rgba(12, 10, 18, 0.72)',
                                    border: '1px solid rgba(255, 255, 255, 0.14)',
                                  }}
                                >
                                  Качество: {selItem.quality}%
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {selDef.sellPrice > 0 && (
                          <span
                            className="font-ui"
                            style={{
                              fontSize: 12.5,
                              color: '#f5cc66',
                              fontWeight: 700,
                              flexShrink: 0,
                              padding: '3px 9px',
                              borderRadius: 999,
                              background: 'rgba(132, 94, 34, 0.24)',
                              border: '1px solid rgba(212, 162, 78, 0.45)',
                            }}
                          >
                            ~{selDef.sellPrice} G
                          </span>
                        )}
                      </div>

                      <p className="font-ui" style={{ fontSize: 13, lineHeight: 1.48, color: '#d4c5ac', margin: '9px 0 0' }}>
                        {selDef.description}
                      </p>

                      {selItem.spoiled && (
                        <div
                          className="font-ui"
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#ff8a92',
                            marginTop: 7,
                            padding: '4px 10px',
                            borderRadius: 6,
                            background: 'rgba(196, 36, 48, 0.18)',
                            border: '1px solid rgba(235, 59, 73, 0.4)',
                          }}
                        >
                          Испорчено — употребление опасно для здоровья!
                        </div>
                      )}

                      {selDef.slot && renderEquipDelta(p, selDef.id, true)}
                    </div>

                    {/* Action Buttons */}
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                        paddingTop: 10,
                      }}
                    >
                      {selDef.slot && (
                        <button
                          type="button"
                          className="btn-stone font-ui"
                          data-testid="inv-btn-equip"
                          onClick={() => {
                            sendCommand({ type: 'EQUIP_ITEM', slotIndex: selectedSlot });
                            setSelectedSlot(null);
                          }}
                          style={{
                            padding: '7px 16px',
                            borderRadius: 7,
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: 'linear-gradient(180deg, rgba(118, 86, 36, 0.65) 0%, rgba(48, 34, 18, 0.94) 100%)',
                            borderColor: '#e5b85c',
                            color: '#fff4d6',
                          }}
                        >
                          Надеть
                        </button>
                      )}
                      {(selDef.category === 'consumable' || selDef.category === 'food' || selDef.category === 'medical') && (
                        <button
                          type="button"
                          className="btn-stone font-ui"
                          data-testid="inv-btn-use"
                          onClick={() => sendCommand({ type: 'USE_ITEM', slotIndex: selectedSlot })}
                          style={{
                            padding: '7px 16px',
                            borderRadius: 7,
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: 'linear-gradient(180deg, rgba(32, 112, 118, 0.65) 0%, rgba(18, 48, 54, 0.94) 100%)',
                            borderColor: '#58d2d8',
                            color: '#e0fffc',
                          }}
                        >
                          Использовать
                        </button>
                      )}
                      {selDef.category === 'throwable' && (
                        <button
                          type="button"
                          className="btn-stone font-ui"
                          data-testid="inv-btn-throw"
                          onClick={() => {
                            setModal('none');
                            setTargetingMode({ kind: 'throw', slotIndex: selectedSlot });
                          }}
                          style={{
                            padding: '7px 16px',
                            borderRadius: 7,
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: 'linear-gradient(180deg, rgba(132, 48, 32, 0.65) 0%, rgba(56, 22, 16, 0.94) 100%)',
                            borderColor: '#e06c4c',
                            color: '#ffe0d4',
                          }}
                        >
                          Бросить
                        </button>
                      )}
                      {(() => {
                        const requiresConfirm = needsDestroyConfirm(selDef);
                        const isConfirming = requiresConfirm && confirmDestroySlot === selectedSlot;
                        return (
                          <button
                            type="button"
                            className="btn-stone font-ui"
                            data-testid="inv-btn-destroy"
                            onClick={() => {
                              if (requiresConfirm && confirmDestroySlot !== selectedSlot) {
                                setConfirmDestroySlot(selectedSlot);
                                return;
                              }
                              sendCommand({ type: 'DESTROY_ITEM', slotIndex: selectedSlot });
                              setConfirmDestroySlot(null);
                              setSelectedSlot(null);
                            }}
                            title={
                              isConfirming
                                ? 'Нажмите ещё раз, чтобы безвозвратно уничтожить предмет'
                                : 'Безвозвратно уничтожить предмет (весь стак)'
                            }
                            style={{
                              marginLeft: 'auto',
                              padding: '7px 13px',
                              borderRadius: 7,
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              background: isConfirming
                                ? 'linear-gradient(180deg, rgba(206, 36, 52, 0.92) 0%, rgba(122, 18, 28, 0.96) 100%)'
                                : 'rgba(130, 24, 34, 0.42)',
                              borderColor: isConfirming ? '#ff7d86' : '#d63b48',
                              color: isConfirming ? '#fff5f2' : '#ffa4ab',
                              boxShadow: isConfirming ? '0 0 14px rgba(235, 59, 73, 0.55)' : undefined,
                            }}
                          >
                            {isConfirming ? 'Точно уничтожить?' : 'Уничтожить'}
                          </button>
                        );
                      })()}
                    </div>
                  </>
                ) : (
                  <div
                    className="font-ui"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flex: 1,
                      fontSize: 13,
                      color: '#918678',
                      textAlign: 'center',
                      padding: '20px 12px',
                    }}
                  >
                    Выберите ячейку рюкзака, чтобы осмотреть предмет, сравнить характеристики, использовать его или уничтожить.
                  </div>
                )}
              </div>

              {/* Refined 6-Zone Anatomy Bar */}
              <div
                style={{
                  padding: '10px 12px 11px',
                  borderRadius: 10,
                  background: 'rgba(13, 11, 19, 0.85)',
                  border: '1px solid rgba(154, 134, 110, 0.24)',
                }}
              >
                <div
                  className="font-ui"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    color: '#d4c2a2',
                    marginBottom: 7,
                  }}
                >
                  СОСТОЯНИЕ ЧАСТЕЙ ТЕЛА
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  {BODY_ZONES.map((z) => {
                    const zs = p.anatomy[z];
                    const sev = getZoneSeverity(zs.integrity);
                    const pct = Math.max(0, Math.min(100, Math.round(zs.integrity)));
                    const accent =
                      sev === 'severe'
                        ? '#ff6b74'
                        : sev === 'moderate'
                          ? '#e88248'
                          : sev === 'mild'
                            ? '#e6b242'
                            : '#5ec97e';
                    const fillGrad =
                      sev === 'severe'
                        ? 'linear-gradient(90deg, #991a26 0%, #ff5c66 100%)'
                        : sev === 'moderate'
                          ? 'linear-gradient(90deg, #a8421d 0%, #f09446 100%)'
                          : sev === 'mild'
                            ? 'linear-gradient(90deg, #9e721a 0%, #f5cb52 100%)'
                            : 'linear-gradient(90deg, #2b7c54 0%, #6ee08e 100%)';
                    return (
                      <div
                        key={z}
                        style={{
                          padding: '5px 8px 6px',
                          borderRadius: 7,
                          background: 'rgba(18, 16, 26, 0.92)',
                          border: `1px solid ${zs.bleeding > 0 ? 'rgba(235, 59, 73, 0.72)' : `${accent}44`}`,
                          boxShadow: zs.bleeding > 0 ? '0 0 10px rgba(235, 59, 73, 0.25)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                          <span
                            className="font-ui"
                            style={{ fontSize: 11, fontWeight: 600, color: '#e6d8c0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            {BODY_ZONE_LABELS[z]}
                          </span>
                          <span className="font-ui" style={{ fontSize: 11, fontWeight: 800, color: accent }}>
                            {pct}%
                          </span>
                        </div>
                        <div
                          style={{
                            height: 5,
                            borderRadius: 999,
                            background: 'rgba(0, 0, 0, 0.65)',
                            overflow: 'hidden',
                            border: '1px solid rgba(255, 255, 255, 0.06)',
                          }}
                        >
                          <div style={{ width: `${pct}%`, height: '100%', background: fillGrad, borderRadius: 999 }} />
                        </div>
                        {zs.bleeding > 0 && (
                          <div
                            className="font-ui"
                            style={{
                              marginTop: 4,
                              fontSize: 9.5,
                              fontWeight: 700,
                              color: '#ff969e',
                              letterSpacing: '0.03em',
                              textShadow: '0 0 6px rgba(235, 59, 73, 0.7)',
                            }}
                          >
                            Кровоточит
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function SkillsModal({ game }: { game: GameState }) {
  const { setModal, sendCommand } = useGameStore();
  const entries = Object.entries(game.player.skills);
  const unlocked = entries.filter(([, s]) => s.status === 'unlocked' || s.status === 'absorbed');
  const budding = entries.filter(([, s]) => s.status === 'budding');

  const rawSlots = game.player.equippedActiveSkills ?? [null, null, null];
  const equippedSlots: [string | null, string | null, string | null] = [
    rawSlots[0] ?? null,
    rawSlots[1] ?? null,
    rawSlots[2] ?? null,
  ];

  const activeUnlocked = unlocked.filter(([id]) => {
    const def = SKILLS[id];
    return def && (def.skillMode === 'active' || def.skillMode === 'hybrid');
  });
  const passiveUnlocked = unlocked.filter(([id]) => {
    const def = SKILLS[id];
    return def && def.skillMode === 'passive';
  });

  const getModeMeta = (mode: 'passive' | 'active' | 'hybrid') => {
    if (mode === 'active') {
      return { label: 'Активный', color: '#84f4ea', border: '#48b8c0', bg: 'rgba(27, 110, 120, 0.32)' };
    }
    if (mode === 'hybrid') {
      return { label: 'Пассивный + Активный', color: '#f7d469', border: '#d8a23c', bg: 'rgba(212, 147, 42, 0.2)' };
    }
    return { label: 'Пассивный', color: '#9de0b4', border: '#54916f', bg: 'rgba(62, 118, 86, 0.24)' };
  };

  const renderSkillCard = ([id, prog]: (typeof unlocked)[number]) => {
    const def = SKILLS[id];
    if (!def) return null;
    const modeMeta = getModeMeta(def.skillMode);
    const isWeaponBound = id === 'random_spirit_attack' || id === 'crimson_cleave' || id === 'heavy_sweep';
    const isSlottable = !isWeaponBound && (def.skillMode === 'active' || def.skillMode === 'hybrid');
    const sourceCount =
      prog.status === 'unlocked'
        ? Object.keys(prog.masterySources ?? {}).filter((k) => !k.startsWith('__')).length
        : 0;
    const masteryPct = prog.status === 'absorbed' ? 100 : Math.max(0, Math.min(100, Math.round(prog.mastery)));
    const borderCol =
      def.category === 'supreme'
        ? 'rgba(245, 204, 83, 0.68)'
        : isSlottable
          ? 'rgba(72, 182, 190, 0.48)'
          : 'rgba(130, 142, 152, 0.32)';

    return (
      <div
        key={id}
        style={{
          padding: 13,
          borderRadius: 10,
          background:
            def.category === 'supreme'
              ? 'radial-gradient(ellipse at 0% 0%, rgba(245, 196, 78, 0.14) 0%, rgba(16, 15, 24, 0.96) 72%)'
              : 'linear-gradient(180deg, rgba(20, 24, 34, 0.94) 0%, rgba(12, 13, 21, 0.97) 100%)',
          border: `1px solid ${borderCol}`,
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 8px 20px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 11 }}>
          <SkillIcon skillId={id} size={42} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <span
                className="font-ui"
                style={{
                  fontSize: 15.5,
                  fontWeight: 700,
                  color: def.category === 'supreme' ? '#ffe086' : '#fff4d4',
                }}
              >
                {def.name}
              </span>
              <span
                className="font-ui"
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: prog.status === 'absorbed' ? '#f0b848' : '#84f0e6',
                  flexShrink: 0,
                }}
              >
                {prog.status === 'absorbed' ? 'Интегрирован' : `${masteryPct}%`}
              </span>
            </div>

            {/* Smooth Mastery Shimmer Bar */}
            <div
              style={{
                marginTop: 5,
                height: 5,
                borderRadius: 999,
                background: 'rgba(0, 0, 0, 0.62)',
                overflow: 'hidden',
                border: '1px solid rgba(255, 255, 255, 0.06)',
              }}
            >
              <div
                style={{
                  width: `${masteryPct}%`,
                  height: '100%',
                  borderRadius: 999,
                  background:
                    def.category === 'supreme' || prog.status === 'absorbed'
                      ? 'linear-gradient(90deg, #b87c18 0%, #ffe078 100%)'
                      : 'linear-gradient(90deg, #257d8a 0%, #86f7ee 100%)',
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 7, flexWrap: 'wrap' }}>
              <span
                className="font-ui"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  color: modeMeta.color,
                  border: `1px solid ${modeMeta.border}`,
                  background: modeMeta.bg,
                }}
              >
                {modeMeta.label}
              </span>
              {prog.status === 'unlocked' && (
                <span
                  className="font-ui"
                  title="Разные враги и ловушки ускоряют рост мастерства — один и тот же противник быстро перестаёт давать опыт."
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    color: '#d8c8ad',
                    border: '1px solid rgba(180, 166, 146, 0.34)',
                    background: 'rgba(16, 14, 22, 0.85)',
                    cursor: 'help',
                  }}
                >
                  Источников освоено: {sourceCount}
                </span>
              )}
              {isSlottable && def.manaCost > 0 && (
                <span className="font-ui" style={{ fontSize: 11.5, color: '#8cf2e8', fontWeight: 700 }}>
                  {def.manaCost} MP
                </span>
              )}
              {isSlottable && def.cooldownTurns > 0 && (
                <span className="font-ui" style={{ fontSize: 11.5, color: '#c4b59d' }}>
                  КД {def.cooldownTurns} х.
                </span>
              )}
            </div>
          </div>
        </div>

        <p className="font-ui" style={{ fontSize: 13, lineHeight: 1.48, color: '#d4c6ae', margin: 0 }}>
          {def.description}
        </p>

        {def.activeDescription && (
          <div
            className="font-ui"
            style={{
              fontSize: 12,
              lineHeight: 1.42,
              color: '#98f6ee',
              padding: '6px 10px',
              background: 'rgba(27, 110, 120, 0.18)',
              borderLeft: '2.5px solid #56d4de',
              borderRadius: '0 6px 6px 0',
            }}
          >
            {def.activeDescription}
          </div>
        )}

        {isSlottable && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 3 }}>
            <span className="font-ui" style={{ fontSize: 11.5, color: '#bfa98c', marginRight: 2 }}>
              Слот:
            </span>
            {([0, 1, 2] as const).map((sIdx) => {
              const isEquippedHere = equippedSlots[sIdx] === id;
              return (
                <button
                  key={sIdx}
                  type="button"
                  className="btn-stone font-ui"
                  onClick={() =>
                    sendCommand({
                      type: 'SET_ACTIVE_SKILL_SLOT',
                      slotIndex: sIdx,
                      skillId: isEquippedHere ? null : id,
                    })
                  }
                  title={isEquippedHere ? `Снять со слота [${sIdx + 1}]` : `Поместить в слот [${sIdx + 1}]`}
                  style={{
                    padding: '3px 11px',
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    color: isEquippedHere ? '#fff4d0' : '#cbbba0',
                    borderColor: isEquippedHere ? '#f5cc53' : 'rgba(130, 120, 118, 0.42)',
                    background: isEquippedHere
                      ? 'linear-gradient(180deg, rgba(212, 147, 42, 0.48) 0%, rgba(27, 110, 120, 0.5) 100%)'
                      : 'rgba(22, 20, 30, 0.9)',
                    boxShadow: isEquippedHere ? '0 0 10px rgba(245, 204, 83, 0.36)' : undefined,
                  }}
                >
                  [{sIdx + 1}]
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={940}>
      <div
        className="panel-system"
        style={{
          ...VAULT_SYSTEM_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          overflow: 'hidden',
        }}
        data-testid="skills-modal"
      >
        {/* Pinned Header */}
        <div style={SYSTEM_HEADER_BAR_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="font-ui" style={{ ...MODAL_TITLE_STYLE, color: '#9cf5ec' }}>
              Навыки и зачатки
            </span>
            <span
              className="font-ui"
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#d8fffb',
                background: 'rgba(27, 110, 120, 0.32)',
                border: '1px solid rgba(90, 210, 216, 0.48)',
                borderRadius: 999,
                padding: '2px 10px',
              }}
            >
              Открыто: {unlocked.length}
            </span>
          </div>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={CLOSE_BTN_STYLE}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px' }}>
          {/* Active Quick-Slot Altar [1] [2] [3] */}
          <div
            style={{
              marginBottom: 18,
              padding: '13px 15px',
              borderRadius: 12,
              background:
                'radial-gradient(ellipse at 50% 0%, rgba(226, 174, 72, 0.14) 0%, rgba(12, 16, 26, 0.96) 72%)',
              border: '1px solid rgba(218, 168, 72, 0.46)',
              boxShadow: 'inset 0 1px 0 rgba(255, 232, 172, 0.18), 0 10px 24px rgba(0, 0, 0, 0.45)',
            }}
          >
            <div
              className="font-ui"
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.1em',
                color: '#f7d469',
                marginBottom: 10,
              }}
            >
              АКТИВНАЯ ПАНЕЛЬ БЫСТРОГО ДОСТУПА
            </div>
            <div className="modal-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              {([0, 1, 2] as const).map((slotIndex) => {
                const slotSkillId = equippedSlots[slotIndex];
                const slotDef = slotSkillId ? SKILLS[slotSkillId] : null;
                return (
                  <button
                    key={slotIndex}
                    type="button"
                    disabled={!slotDef}
                    onClick={() =>
                      slotDef && sendCommand({ type: 'SET_ACTIVE_SKILL_SLOT', slotIndex, skillId: null })
                    }
                    title={slotDef ? `Нажмите, чтобы снять «${slotDef.name}»` : `Слот [${slotIndex + 1}] пуст`}
                    style={{
                      minHeight: 62,
                      padding: '8px 11px',
                      borderRadius: 10,
                      cursor: slotDef ? 'pointer' : 'default',
                      textAlign: 'left',
                      background: slotDef
                        ? 'linear-gradient(135deg, rgba(64, 48, 22, 0.44) 0%, rgba(16, 20, 30, 0.96) 100%)'
                        : 'rgba(10, 12, 19, 0.55)',
                      border: slotDef
                        ? '1.5px solid rgba(232, 182, 82, 0.72)'
                        : '1px dashed rgba(98, 122, 140, 0.45)',
                      boxShadow: slotDef ? '0 0 14px rgba(212, 152, 54, 0.22)' : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <span
                      className="font-ui"
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        fontWeight: 800,
                        color: slotDef ? '#fff4cc' : '#8a97a6',
                        border: `1.5px solid ${slotDef ? '#f5cc53' : 'rgba(110, 126, 140, 0.45)'}`,
                        background: slotDef ? 'rgba(112, 74, 24, 0.6)' : 'rgba(18, 22, 32, 0.7)',
                        flexShrink: 0,
                      }}
                    >
                      {slotIndex + 1}
                    </span>
                    {slotDef && slotSkillId ? (
                      <>
                        <SkillIcon skillId={slotSkillId} size={36} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            className="font-ui"
                            style={{
                              fontSize: 13.5,
                              fontWeight: 700,
                              color: '#fff4d4',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {slotDef.name}
                          </div>
                          <div className="font-ui" style={{ fontSize: 11.5, color: '#84f0e6' }}>
                            {slotDef.manaCost > 0 ? `${slotDef.manaCost} MP • ` : ''}нажмите, чтобы снять
                          </div>
                        </div>
                      </>
                    ) : (
                      <span className="font-ui" style={{ fontSize: 12, lineHeight: 1.3, color: '#9ca8b8' }}>
                        Пусто — выберите активный навык ниже
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {unlocked.length === 0 && budding.length === 0 && (
            <div
              className="font-ui"
              style={{
                padding: '24px 18px',
                borderRadius: 10,
                background: 'rgba(12, 16, 26, 0.7)',
                border: '1px solid rgba(72, 182, 190, 0.25)',
                color: '#d0c2aa',
                fontSize: 14,
                lineHeight: 1.55,
                textAlign: 'center',
              }}
            >
              Пока ни одно умение не пробудилось. Экспериментируйте в бою: наблюдайте за врагами, держите блок, исследуйте стены и глубины Источника жизни.
            </div>
          )}

          {activeUnlocked.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div
                className="font-ui"
                style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#8cf2e8', marginBottom: 8 }}
              >
                АКТИВНЫЕ И ГИБРИДНЫЕ НАВЫКИ
              </div>
              <div className="modal-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
                {activeUnlocked.map(renderSkillCard)}
              </div>
            </div>
          )}

          {passiveUnlocked.length > 0 && (
            <div style={{ marginBottom: budding.length > 0 ? 16 : 0 }}>
              <div
                className="font-ui"
                style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#9de0b4', marginBottom: 8 }}
              >
                ПАССИВНЫЕ НАВЫКИ
              </div>
              <div className="modal-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
                {passiveUnlocked.map(renderSkillCard)}
              </div>
            </div>
          )}

          {budding.length > 0 && (
            <div>
              <div
                className="font-ui"
                style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#d4be96', marginBottom: 8 }}
              >
                ЗАЧАТКИ И ПРОБУЖДАЮЩИЕСЯ ОЩУЩЕНИЯ
              </div>
              <div className="modal-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
                {budding.map(([id, prog]) => {
                  const def = SKILLS[id];
                  if (!def) return null;
                  const pct = Math.min(100, Math.round((prog.progress / Math.max(1, def.unlockGoal)) * 100));
                  return (
                    <div
                      key={id}
                      style={{
                        padding: 13,
                        borderRadius: 10,
                        background: 'rgba(13, 18, 28, 0.78)',
                        border: '1px dashed rgba(82, 188, 196, 0.5)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                        <span className="font-ui" style={{ fontSize: 15, fontWeight: 700, color: '#9cf5ec' }}>
                          {def.buddingLabel} (???)
                        </span>
                        <span className="font-ui" style={{ fontSize: 12, fontWeight: 700, color: '#84f0e6' }}>
                          {pct}%
                        </span>
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          height: 5,
                          borderRadius: 999,
                          background: 'rgba(0, 0, 0, 0.6)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: 'linear-gradient(90deg, #2b6f84 0%, #86f2ea 100%)',
                          }}
                        />
                      </div>
                      <p className="font-ui" style={{ fontSize: 12.5, lineHeight: 1.48, color: '#c4bfb4', margin: '8px 0 0' }}>
                        {def.buddingHint}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function StatusModal({ game }: { game: GameState }) {
  const { setModal } = useGameStore();
  const p = game.player;
  const d = computeDerivedStats(p);
  const t = p.telemetry;
  const wSum = Math.max(1, t.strActions + t.agiActions + t.intActions);
  const strPct = Math.round((t.strActions / wSum) * 100);
  const agiPct = Math.round((t.agiActions / wSum) * 100);
  const intPct = Math.round((t.intActions / wSum) * 100);
  const fatiguePct = Math.max(0, Math.min(100, Math.round(p.mentalFatigue)));

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={860}>
      <div
        className="panel-system"
        style={{
          ...VAULT_SYSTEM_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          overflow: 'hidden',
        }}
      >
        <div style={SYSTEM_HEADER_BAR_STYLE}>
          <span className="font-ui" style={{ ...MODAL_TITLE_STYLE, color: '#9cf5ec' }}>
            {p.name} — Статус
          </span>
          <button type="button" className="btn-stone font-ui" onClick={() => setModal('none')} style={CLOSE_BTN_STYLE}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px' }}>
          {/* Hero Crest Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              marginBottom: 14,
              padding: '13px 15px',
              borderRadius: 11,
              background:
                'radial-gradient(ellipse at 10% 50%, rgba(212, 162, 72, 0.14) 0%, rgba(14, 18, 28, 0.94) 65%)',
              border: '1px solid rgba(196, 152, 74, 0.36)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <HeroPortraitCanvas appearance={p.appearance} size={72} borderColor="#d49c48" borderRadius={10} />
              <div>
                <div className="font-ui" style={{ fontSize: 21, fontWeight: 700, color: '#fff3d4' }}>
                  {p.name}
                </div>
                <div className="font-ui" style={{ fontSize: 13, color: '#c4b49c', marginTop: 2 }}>
                  {p.appearance.gender === 'female' ? 'Женский' : 'Мужской'} • {getOutfitLabel(p.appearance.outfit)} • Уровень {p.level}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <span
                    className="font-ui"
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 9px',
                      borderRadius: 999,
                      color: '#ffd68a',
                      background: 'rgba(182, 118, 32, 0.22)',
                      border: '1px solid rgba(226, 174, 68, 0.5)',
                    }}
                  >
                    Настоящая
                  </span>
                  <span
                    className="font-ui"
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 9px',
                      borderRadius: 999,
                      color: '#9cf5ec',
                      background: 'rgba(27, 110, 120, 0.26)',
                      border: '1px solid rgba(82, 188, 196, 0.42)',
                    }}
                  >
                    Опыт {p.exp}/{p.expToNext}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn-stone font-ui"
              onClick={() => setModal('character')}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                borderColor: '#d8a23c',
                color: '#f7d469',
              }}
            >
              Внешность
            </button>
          </div>

          <div className="modal-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 13 }}>
            {/* Stats Vault */}
            <div
              style={{
                background: 'rgba(14, 17, 26, 0.9)',
                border: '1px solid rgba(196, 152, 74, 0.28)',
                borderRadius: 10,
                padding: '13px 15px',
              }}
            >
              <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#f7d469', marginBottom: 10 }}>
                ХАРАКТЕРИСТИКИ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                {[
                  { l: 'Здоровье', v: `${Math.round(p.hp)}/${d.maxHp}`, c: '#ff8a92' },
                  { l: 'Мана (MP)', v: `${Math.round(p.mp)}/${d.maxMp}`, c: '#7cf0e4' },
                  { l: 'Сила (СИЛ)', v: `${d.strength}`, c: '#f7d469' },
                  { l: 'Ловкость (ЛОВ)', v: `${d.agility}`, c: '#8ad880' },
                  { l: 'Интеллект (ИНТ)', v: `${d.intelligence}`, c: '#9cc8ff' },
                  { l: 'Атака / Защита', v: `+${d.attackPower} / +${d.defense}`, c: '#fff2d2' },
                  { l: 'Точность / Уклон.', v: `${d.accuracy}% / ${d.evasion}%`, c: '#e0d2ba' },
                  { l: 'Сопр. магии', v: `${getPlayerMagicResistPct(p)}%`, c: '#c7a4f7' },
                ].map((row) => (
                  <div
                    key={row.l}
                    style={{
                      padding: '6px 9px',
                      borderRadius: 7,
                      background: 'rgba(10, 11, 18, 0.72)',
                      border: '1px solid rgba(255, 255, 255, 0.06)',
                    }}
                  >
                    <div className="font-ui" style={{ fontSize: 10.5, color: '#9e9484' }}>{row.l}</div>
                    <div className="font-ui" style={{ fontSize: 14, fontWeight: 700, color: row.c }}>{row.v}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Growth Meters */}
            <div
              style={{
                background: 'rgba(14, 17, 26, 0.9)',
                border: '1px solid rgba(82, 188, 196, 0.28)',
                borderRadius: 10,
                padding: '13px 15px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#84f0e6' }}>
                ТЕНДЕНЦИЯ РОСТА ПРИ АПЕ
              </div>
              <p className="font-ui" style={{ fontSize: 12.5, lineHeight: 1.45, color: '#b8aa94', margin: 0 }}>
                Характеристики растут от действий, которые вы реально используете в бою:
              </p>
              {[
                { label: 'СИЛ (блок / тяжёлые удары)', pct: strPct, grad: 'linear-gradient(90deg, #9c5a18, #f7c858)', col: '#f7d469' },
                { label: 'ЛОВ (уклонения / лук / стрелы)', pct: agiPct, grad: 'linear-gradient(90deg, #2b7a48, #8ce086)', col: '#8ad880' },
                { label: 'ИНТ (наблюдение / осмотр / магия)', pct: intPct, grad: 'linear-gradient(90deg, #266c8e, #84f0e6)', col: '#84f0e6' },
              ].map((m) => (
                <div key={m.label}>
                  <div className="font-ui" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ color: '#dfd2bc' }}>{m.label}</span>
                    <strong style={{ color: m.col }}>{m.pct}%</strong>
                  </div>
                  <div style={{ height: 6, borderRadius: 999, background: 'rgba(0,0,0,0.65)', overflow: 'hidden' }}>
                    <div style={{ width: `${m.pct}%`, height: '100%', background: m.grad, borderRadius: 999 }} />
                  </div>
                </div>
              ))}
              <div style={{ marginTop: 4, paddingTop: 9, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <div className="font-ui" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: '#d6c8ad' }}>Ментальная усталость</span>
                  <strong style={{ color: fatiguePct > 85 ? '#ff7d86' : '#e6d8c0' }}>
                    {fatiguePct}% {fatiguePct > 85 ? '(блокирует навыки!)' : ''}
                  </strong>
                </div>
                <div style={{ height: 6, borderRadius: 999, background: 'rgba(0,0,0,0.65)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${fatiguePct}%`,
                      height: '100%',
                      borderRadius: 999,
                      background:
                        fatiguePct > 85
                          ? 'linear-gradient(90deg, #991a26, #ff5e6c)'
                          : 'linear-gradient(90deg, #4b4875, #b49ef5)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Titles */}
          <div
            style={{
              marginTop: 13,
              background: 'rgba(14, 17, 26, 0.9)',
              border: '1px solid rgba(212, 162, 78, 0.28)',
              borderRadius: 10,
              padding: '13px 15px',
            }}
          >
            <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#f7d469', marginBottom: 8 }}>
              ТИТУЛЫ
            </div>
            {p.titles.length === 0 ? (
              <span className="font-ui" style={{ color: '#9c9180', fontSize: 13 }}>
                Пока нет титулов.
              </span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {p.titles.map((id) => (
                  <div
                    key={id}
                    className="font-ui"
                    style={{
                      padding: '6px 12px',
                      borderRadius: 8,
                      background: 'linear-gradient(180deg, rgba(84, 62, 26, 0.34) 0%, rgba(20, 16, 18, 0.94) 100%)',
                      border: '1px solid rgba(226, 174, 68, 0.55)',
                      fontSize: 13,
                    }}
                  >
                    <strong style={{ color: '#ffe086' }}>{TITLES[id]?.name}</strong>
                    <span style={{ color: '#cbbba0' }}> — {TITLES[id]?.description}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function CommunityModal({ game }: { game: GameState }) {
  const {
    sendCommand,
    setModal,
    onlineChatMessages,
    onlineChatStatus,
    loadOnlineChat,
    sendOnlineChat,
    setOnlineChatHistory,
    appendOnlineChatMessage,
    setOnlineChatStatus,
  } = useGameStore();
  const [draft, setDraft] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const onlineMode = isOnlineApiConfigured();
  const messages = onlineMode ? onlineChatMessages : (game.community.chatMessages ?? []);
  const myNameKey = normalizeLeaderboardKey(game.player.name);

  useEffect(() => {
    if (!onlineMode) return;
    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 1500;

    void loadOnlineChat();

    const connect = () => {
      const wsUrl = getChatWebSocketUrl();
      if (!wsUrl || closed) return;
      setOnlineChatStatus('connecting');
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed) {
          ws.close();
          return;
        }
        retryDelay = 1500;
        setOnlineChatStatus('online');
      };

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as {
            type?: string;
            messages?: unknown;
            message?: unknown;
            error?: string;
          };
          if (data.type === 'history') {
            setOnlineChatHistory(sanitizeChatHistory(data.messages));
          } else if (data.type === 'message' && data.message) {
            const parsed = sanitizeChatHistory([data.message])[0];
            if (parsed) appendOnlineChatMessage(parsed);
          } else if (data.type === 'error' && data.error) {
            setChatError(data.error === 'rate_limited' ? 'Слишком часто — подождите пару секунд.' : 'Не удалось отправить сообщение.');
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (closed) return;
        setOnlineChatStatus('offline');
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(15_000, Math.round(retryDelay * 1.7));
      };

      ws.onerror = () => {
        // onclose handles reconnect backoff cleanly
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (wsRef.current) {
        wsRef.current.close(1000, 'modal_closed');
        wsRef.current = null;
      }
    };
  }, [onlineMode, loadOnlineChat, setOnlineChatHistory, appendOnlineChatMessage, setOnlineChatStatus]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean || sending) return;
    setChatError(null);

    if (!onlineMode) {
      sendCommand({ type: 'SEND_CHAT', text: clean });
      setDraft('');
      return;
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'send',
          author: game.player.name,
          text: clean,
          day: game.community.day,
          turn: game.turn,
        })
      );
      setDraft('');
      return;
    }

    setSending(true);
    void sendOnlineChat(clean)
      .then((res) => {
        if (res.ok) setDraft('');
        else setChatError(res.error ?? 'Не удалось отправить сообщение.');
      })
      .finally(() => setSending(false));
  };

  const statusMeta =
    onlineChatStatus === 'online'
      ? { label: 'Онлайн', color: '#7cf0e4' }
      : onlineChatStatus === 'connecting'
        ? { label: 'Подключение...', color: '#f5cc53' }
        : onlineChatStatus === 'offline'
          ? { label: 'Офлайн', color: '#e8a25a' }
          : null;

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={760}>
      <div
        className="panel-system"
        style={{
          ...VAULT_SYSTEM_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '78vh',
          minHeight: 440,
          overflow: 'hidden',
        }}
        data-testid="community-chat-modal"
      >
        <div style={SYSTEM_HEADER_BAR_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <span className="font-ui" style={{ ...MODAL_TITLE_STYLE, color: '#9cf5ec' }}>
              Общий чат
            </span>
            <span className="font-ui" style={{ fontSize: 12.5, color: '#9e9382' }}>
              День {game.community.day}
            </span>
            {statusMeta && (
              <span
                className="font-ui"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: statusMeta.color,
                  background: 'rgba(10, 14, 22, 0.85)',
                  border: `1px solid ${statusMeta.color}66`,
                  borderRadius: 999,
                  padding: '2px 9px',
                }}
              >
                {statusMeta.label}
              </span>
            )}
          </div>
          <button type="button" className="btn-stone font-ui" onClick={() => setModal('none')} style={CLOSE_BTN_STYLE}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Messages area */}
        <div
          ref={listRef}
          className="scroll-dark"
          style={{
            flex: 1,
            overflowY: 'auto',
            background: 'rgba(8, 10, 16, 0.88)',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
          }}
        >
          {messages.length === 0 ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                color: '#7f8998',
                padding: '32px 16px',
              }}
            >
              <div className="font-ui" style={{ fontSize: 13.5, lineHeight: 1.55, maxWidth: 360 }}>
                Сообщений пока нет.
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const isMine = normalizeLeaderboardKey(m.author) === myNameKey;
              const timeLabel = m.createdAt
                ? new Date(m.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
                : `День ${m.day} • ход ${m.turn}`;
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isMine ? 'flex-end' : 'flex-start',
                    maxWidth: '82%',
                    padding: '9px 13px',
                    background: isMine
                      ? 'linear-gradient(135deg, rgba(28, 114, 124, 0.34) 0%, rgba(16, 36, 44, 0.9) 100%)'
                      : 'linear-gradient(135deg, rgba(32, 34, 48, 0.9) 0%, rgba(18, 19, 28, 0.95) 100%)',
                    border: isMine ? '1px solid rgba(90, 212, 218, 0.55)' : '1px solid rgba(110, 122, 138, 0.32)',
                    borderRadius: isMine ? '12px 12px 3px 12px' : '12px 12px 12px 3px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 11.5, color: isMine ? '#8cf2e8' : '#f2c872', marginBottom: 3 }}>
                    <strong>{m.author}</strong>
                    <span style={{ color: '#8d96a6' }}>{timeLabel}</span>
                  </div>
                  <div className="font-ui" style={{ fontSize: 14, lineHeight: 1.48, color: '#efe4cc', wordBreak: 'break-word' }}>
                    {m.text}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Input footer */}
        <div
          style={{
            padding: '12px 16px 14px',
            borderTop: '1px solid rgba(82, 188, 196, 0.22)',
            background: 'rgba(10, 12, 19, 0.92)',
            flexShrink: 0,
          }}
        >
          {chatError && (
            <div className="font-ui" style={{ fontSize: 12.5, color: '#f2a46c', marginBottom: 7 }}>
              {chatError}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={draft}
              maxLength={220}
              data-testid="chat-input"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Написать сообщение..."
              style={{
                flex: 1,
                padding: '10px 14px',
                background: 'rgba(16, 14, 22, 0.94)',
                border: '1px solid rgba(82, 188, 196, 0.45)',
                borderRadius: 8,
                color: '#fff4d0',
                fontSize: 14,
                outline: 'none',
                boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.55)',
              }}
            />
            <button
              type="button"
              className="btn-stone font-ui"
              data-testid="chat-send-btn"
              onClick={handleSend}
              disabled={!draft.trim() || sending}
              style={{
                padding: '10px 20px',
                borderRadius: 8,
                fontSize: 13.5,
                fontWeight: 700,
                cursor: 'pointer',
                borderColor: '#7cf0e4',
                background: 'linear-gradient(180deg, #21818c 0%, #144d56 100%)',
                color: '#fff4d0',
              }}
            >
              Отправить
            </button>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function DialogueModal({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  const data = getDialogueNodeFiltered(game);
  if (!data) return null;

  const portrait =
    data.npc.id === 'ainshar'
      ? `${ASSETS_BASE}assets/portraits/portrait_ainshar.png`
      : data.npc.id === 'lost_king_dwarf'
        ? `${ASSETS_BASE}assets/portraits/portrait_dwarf.png`
        : data.npc.id === 'captive_blacksmith'
          ? `${ASSETS_BASE}assets/portraits/portrait_blacksmith.png`
          : data.npc.id === 'lakiratas_altar'
            ? `${ASSETS_BASE}assets/tiles/altar_lakiratas.png`
            : data.npc.id === 'balthazar_altar'
              ? `${ASSETS_BASE}assets/tiles/altar_balthazar.png`
              : data.npc.id === 'balthazar_herald'
                ? `${ASSETS_BASE}assets/portraits/portrait_balthazar_herald.png`
                : `${ASSETS_BASE}assets/portraits/portrait_broken_man.png`;

  const isCrimsonAltar = data.npc.id === 'lakiratas_altar';
  const frameColor = isCrimsonAltar ? '#d94848' : data.npc.id === 'balthazar_altar' ? '#e8a23c' : '#d8a246';

  return (
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_DIALOGUE' })} maxWidth={800}>
      <div
        className="panel-stone scroll-dark"
        role="dialog"
        aria-modal="true"
        aria-label={data.node.speaker}
        data-testid="dialogue-modal"
        style={{
          ...VAULT_STONE_STYLE,
          borderColor: isCrimsonAltar ? 'rgba(218, 72, 72, 0.52)' : 'rgba(206, 160, 78, 0.48)',
          background: isCrimsonAltar
            ? 'radial-gradient(ellipse at 14% 28%, rgba(204, 42, 48, 0.16) 0%, transparent 56%), linear-gradient(180deg, rgba(24, 16, 22, 0.98) 0%, rgba(10, 8, 12, 0.99) 100%)'
            : 'radial-gradient(ellipse at 14% 28%, rgba(226, 164, 72, 0.16) 0%, transparent 56%), linear-gradient(180deg, rgba(24, 20, 30, 0.98) 0%, rgba(11, 9, 15, 0.99) 100%)',
          padding: '22px 24px',
          overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {data.npc.id !== 'ancient_stele' && (
            <div
              style={{
                padding: 3,
                borderRadius: 12,
                background: `linear-gradient(135deg, ${frameColor} 0%, rgba(56, 38, 22, 0.7) 55%, ${frameColor} 100%)`,
                boxShadow: `0 10px 26px rgba(0, 0, 0, 0.7), 0 0 24px ${frameColor}33`,
                flexShrink: 0,
              }}
            >
              <img
                src={portrait}
                alt={data.npc.name}
                style={{
                  width: 118,
                  height: 118,
                  display: 'block',
                  borderRadius: 10,
                  objectFit: 'cover',
                  background: '#120f18',
                  border: '1px solid rgba(12, 10, 16, 0.9)',
                }}
              />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
              <span
                className="font-ui"
                style={{
                  fontSize: 19,
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: isCrimsonAltar ? '#ff9692' : '#f7dfa0',
                }}
              >
                {data.node.speaker}
              </span>
              <span
                className="font-ui"
                style={{
                  fontSize: 12,
                  color: '#c2b096',
                  padding: '2px 9px',
                  borderRadius: 999,
                  background: 'rgba(12, 10, 18, 0.72)',
                  border: '1px solid rgba(182, 152, 102, 0.28)',
                }}
              >
                {data.npc.title}
              </span>
            </div>

            <div
              style={{
                padding: '12px 16px',
                borderRadius: 10,
                background: 'rgba(10, 8, 15, 0.68)',
                borderLeft: `3px solid ${frameColor}`,
                boxShadow: 'inset 0 2px 10px rgba(0, 0, 0, 0.45)',
              }}
            >
              <p className="font-ui" style={{ fontSize: 16.5, lineHeight: 1.62, color: '#f2e7d2', margin: 0 }}>
                {data.node.text}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
              {data.node.choices.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`dlg-${c.id}`}
                  className="btn-stone font-ui"
                  onClick={() => sendCommand({ type: 'DIALOGUE_CHOICE', choiceId: c.id })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    textAlign: 'left',
                    padding: '10px 15px',
                    borderRadius: 9,
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: 'linear-gradient(90deg, rgba(46, 36, 28, 0.72) 0%, rgba(20, 17, 26, 0.92) 100%)',
                    border: '1px solid rgba(196, 152, 74, 0.34)',
                  }}
                >
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11.5,
                      fontWeight: 800,
                      color: '#f7d469',
                      border: '1px solid rgba(232, 182, 82, 0.55)',
                      background: 'rgba(18, 14, 18, 0.9)',
                      flexShrink: 0,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{c.text}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function ShopModal({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  if (!game.activeShopNpcId) return null;

  return (
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_SHOP' })} maxWidth={940}>
      <div
        className="panel-stone"
        style={{
          ...VAULT_STONE_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          overflow: 'hidden',
        }}
      >
        {/* Merchant Header */}
        <div style={HEADER_BAR_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 13, flexWrap: 'wrap' }}>
            <img
              src={`${ASSETS_BASE}assets/portraits/portrait_dwarf.png`}
              alt="Потерянный король"
              style={{
                width: 48,
                height: 48,
                borderRadius: 10,
                objectFit: 'cover',
                border: '1.5px solid #d49c48',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.65)',
              }}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="font-ui" style={MODAL_TITLE_STYLE}>
                  Лавка Потерянного короля
                </span>
                <GoldCrestPill gold={game.player.gold} />
              </div>
              <div className="font-ui" style={{ fontSize: 12, color: '#b5a68e', marginTop: 1 }}>
                Купля снаряжения и скупка трофеев из Лабиринта
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => sendCommand({ type: 'CLOSE_SHOP' })}
            style={CLOSE_BTN_STYLE}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Split Merchant Vault */}
        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px' }}>
          <div className="modal-grid-shop" style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16 }}>
            {/* BUY */}
            <div>
              <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#84f0e6', marginBottom: 8 }}>
                КУПИТЬ
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {game.shopStock.filter((s) => s.count > 0).map((s) => {
                  const def = ITEMS[s.itemId];
                  if (!def) return null;
                  const meta = getItemVisualMeta(def);
                  const canAfford = game.player.gold >= s.price;
                  return (
                    <div
                      key={s.itemId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        padding: '9px 11px',
                        borderRadius: 10,
                        background: `linear-gradient(90deg, ${meta.tint.replace(/0\.\d+/, '0.14')} 0%, rgba(15, 13, 21, 0.96) 55%)`,
                        border: `1px solid ${meta.border}66`,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 8,
                            background: 'rgba(10, 8, 15, 0.85)',
                            border: `1px solid ${meta.border}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <ItemIcon def={def} color={meta.border} size={28} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="font-ui" style={{ fontSize: 13.5, fontWeight: 700, color: '#fff3d4' }}>
                              {def.name}
                            </span>
                            <span
                              className="font-ui"
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: '#d4c6b0',
                                background: 'rgba(12, 10, 18, 0.85)',
                                border: '1px solid rgba(255,255,255,0.12)',
                                borderRadius: 999,
                                padding: '0 6px',
                              }}
                            >
                              ×{s.count}
                            </span>
                          </div>
                          <div className="font-ui" style={{ fontSize: 11.5, color: '#b8a992', marginTop: 2, lineHeight: 1.38 }}>
                            {def.description}
                          </div>
                          {def.slot && renderEquipDelta(game.player, def.id)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-stone font-ui"
                        disabled={!canAfford}
                        onClick={() => sendCommand({ type: 'SHOP_BUY', itemId: s.itemId, count: 1 })}
                        style={{
                          padding: '7px 13px',
                          borderRadius: 8,
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: canAfford ? 'pointer' : 'not-allowed',
                          flexShrink: 0,
                          color: canAfford ? '#ffe086' : '#80766c',
                          borderColor: canAfford ? '#d8a23c' : 'rgba(120, 110, 100, 0.3)',
                        }}
                      >
                        {s.price} G
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SELL */}
            <div>
              <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#f7d469', marginBottom: 8 }}>
                ПРОДАТЬ ИЗ РЮКЗАКА
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {game.player.inventory.map((it, idx) => {
                  if (!it) return null;
                  const def = ITEMS[it.itemId];
                  if (!def || def.sellPrice <= 0) return null;
                  const meta = getItemVisualMeta(def, it);
                  const price = computeItemSellPrice(it, 1);
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 9,
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'rgba(15, 13, 21, 0.94)',
                        border: `1px solid ${meta.border}55`,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 7,
                            background: 'rgba(10, 8, 15, 0.85)',
                            border: `1px solid ${meta.border}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <ItemIcon def={def} color={meta.border} size={24} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="font-ui" style={{ fontSize: 13, fontWeight: 600, color: '#efe4cc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {def.name} <span style={{ color: '#f7d469' }}>×{it.count}</span>
                          </div>
                          {it.quality !== undefined && (
                            <div className="font-ui" style={{ fontSize: 11, color: '#a89a84' }}>
                              Качество: {it.quality}%
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-stone font-ui"
                        onClick={() => sendCommand({ type: 'SHOP_SELL', slotIndex: idx, count: 1 })}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 8,
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          flexShrink: 0,
                          color: '#93e88c',
                          borderColor: 'rgba(104, 198, 118, 0.55)',
                        }}
                      >
                        +{price} G
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function ChroniclesModal() {
  const { chronicles, setModal } = useGameStore();
  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={860}>
      <div
        className="panel-system"
        style={{
          ...VAULT_SYSTEM_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          overflow: 'hidden',
        }}
      >
        <div style={SYSTEM_HEADER_BAR_STYLE}>
          <span className="font-ui" style={{ ...MODAL_TITLE_STYLE, color: '#f7dfa0' }}>
            Хроники Лабиринта
          </span>
          <button type="button" className="btn-stone font-ui" onClick={() => setModal('none')} style={CLOSE_BTN_STYLE}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, marginBottom: 18, textAlign: 'center' }}>
            {[
              { val: chronicles.totalAttempts, label: 'Всего попыток', col: '#84f0e6' },
              { val: chronicles.totalDeaths, label: 'Смертей', col: '#ff8a88' },
              { val: chronicles.totalClears, label: 'Прохождений', col: '#f7d469' },
              { val: chronicles.bestFloor1Turns ?? '—', label: 'Лучший счёт (1 эт.)', col: '#9cf5ec' },
            ].map((m) => (
              <div
                key={m.label}
                style={{
                  padding: '12px 10px',
                  borderRadius: 10,
                  background: 'linear-gradient(180deg, rgba(20, 24, 34, 0.92) 0%, rgba(11, 13, 21, 0.96) 100%)',
                  border: `1px solid ${m.col}38`,
                }}
              >
                <div className="font-ui" style={{ fontSize: 24, fontWeight: 800, color: m.col }}>
                  {m.val}
                </div>
                <div className="font-ui" style={{ fontSize: 11.5, color: '#b8ab95', marginTop: 2 }}>
                  {m.label}
                </div>
              </div>
            ))}
          </div>

          <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#84f0e6', marginBottom: 8 }}>
            ОТКРЫТЫЕ ЗА ВСЁ ВРЕМЯ НАВЫКИ ({chronicles.discoveredSkillIds.length})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 18 }}>
            {chronicles.discoveredSkillIds.length === 0 ? (
              <span className="font-ui" style={{ color: '#9c9180', fontSize: 13 }}>
                Ещё не открыто ни одного навыка.
              </span>
            ) : (
              chronicles.discoveredSkillIds.map((id) => (
                <span
                  key={id}
                  className="font-ui"
                  style={{
                    padding: '4px 11px',
                    background: 'rgba(18, 28, 36, 0.9)',
                    border: '1px solid rgba(72, 182, 190, 0.45)',
                    borderRadius: 999,
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: '#efe4cc',
                  }}
                >
                  {SKILLS[id]?.name ?? id}
                </span>
              ))
            )}
          </div>

          <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.1em', color: '#ff8a88', marginBottom: 8 }}>
            ЖУРНАЛ СМЕРТЕЙ
          </div>
          {chronicles.deathLog.length === 0 ? (
            <div className="font-ui" style={{ color: '#9c9180', fontSize: 13 }}>
              Пока никто не пал…
            </div>
          ) : (
            <div style={{ borderRadius: 10, border: '1px solid rgba(180, 96, 96, 0.28)', overflow: 'hidden', background: 'rgba(12, 10, 17, 0.85)' }}>
              {chronicles.deathLog.map((d, i) => (
                <div
                  key={i}
                  className="font-ui"
                  style={{
                    padding: '9px 13px',
                    borderBottom: i < chronicles.deathLog.length - 1 ? '1px solid rgba(255, 255, 255, 0.06)' : 'none',
                    fontSize: 13,
                    color: '#efe4cc',
                  }}
                >
                  <strong style={{ color: '#ff9692' }}>#{d.attempt}</strong> • Настоящая • {d.cause}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}

function EndRunLeaderboardSection({ game }: { game: GameState }) {
  const { submitRunToLeaderboard, setModal } = useGameStore();
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const reachedFloor = computeReachedFloor(game);

  const handleSave = async () => {
    if (!draft.trim() || submitting) return;
    setSubmitting(true);
    try {
      await submitRunToLeaderboard(draft, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await submitRunToLeaderboard(null, false);
    } finally {
      setSubmitting(false);
    }
  };

  if (!game.leaderboardRecorded && isDefaultNickname(game.player.name)) {
    return (
      <div
        data-testid="leaderboard-nick-prompt"
        style={{
          margin: '16px auto 0',
          maxWidth: 460,
          textAlign: 'left',
          padding: '15px 17px',
          background: 'rgba(14, 12, 20, 0.92)',
          border: '1px solid rgba(212, 162, 78, 0.5)',
          borderRadius: 10,
        }}
      >
        <div
          className="font-ui"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 700, color: '#f7d469' }}>
            Записать результат в лидерборд
          </span>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#84f0e6', fontVariantNumeric: 'tabular-nums' }}>
            Этаж: {reachedFloor}
          </span>
        </div>
        <p className="font-ui" style={{ fontSize: 12.5, lineHeight: 1.48, color: '#c4b59d', margin: '0 0 10px' }}>
          Вы играли под стандартным именем «Искатель». Укажите свой никнейм или откажитесь — тогда в рейтинге останется «Искатель».
        </p>
        <input
          type="text"
          value={draft}
          maxLength={20}
          data-testid="leaderboard-nick-input"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleSave();
            }
          }}
          placeholder="Введите никнейм..."
          style={{
            width: '100%',
            padding: '9px 12px',
            background: '#0b0910',
            border: '1px solid rgba(186, 148, 82, 0.42)',
            borderRadius: 8,
            color: '#fff4d0',
            fontSize: 13.5,
            outline: 'none',
            marginBottom: 10,
          }}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-stone font-ui"
            data-testid="btn-lb-submit-nick"
            disabled={!draft.trim() || submitting}
            onClick={() => void handleSave()}
            style={{
              flex: 1,
              minWidth: 140,
              padding: '8px 12px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 700,
              cursor: !draft.trim() || submitting ? 'not-allowed' : 'pointer',
              borderColor: '#d8a23c',
              color: '#f7d469',
            }}
          >
            Сохранить ник
          </button>
          <button
            type="button"
            className="btn-stone font-ui"
            data-testid="btn-lb-decline-nick"
            disabled={submitting}
            onClick={() => void handleDecline()}
            style={{
              flex: 1,
              minWidth: 150,
              padding: '8px 12px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            Оставить «Искатель»
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="leaderboard-recorded-banner"
      className="font-ui"
      style={{
        margin: '14px auto 0',
        maxWidth: 460,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '10px 14px',
        background: 'rgba(14, 12, 20, 0.9)',
        border: '1px solid rgba(196, 152, 74, 0.3)',
        borderRadius: 10,
        fontSize: 13,
      }}
    >
      <span style={{ color: '#cbbba0' }}>
        В лидерборде: <strong style={{ color: '#f7d469' }}>{game.player.name}</strong> —{' '}
        <strong style={{ color: '#84f0e6', fontVariantNumeric: 'tabular-nums' }}>{reachedFloor} эт.</strong>
      </span>
      <button
        type="button"
        className="btn-stone font-ui"
        data-testid="btn-open-leaderboard"
        onClick={() => setModal('leaderboard')}
        style={{ padding: '5px 12px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}
      >
        Лидерборд
      </button>
    </div>
  );
}

export function LeaderboardModal() {
  const { leaderboard, leaderboardStatus, refreshLeaderboard, characterProfile, setModal } = useGameStore();
  const activeKey = normalizeLeaderboardKey(characterProfile.name);
  const rankBadgeStyle = (idx: number): React.CSSProperties => {
    if (idx === 0) return { color: '#1e1608', background: 'linear-gradient(135deg, #fff0a8, #d4932a)', boxShadow: '0 0 10px rgba(247,212,105,0.5)' };
    if (idx === 1) return { color: '#181c22', background: 'linear-gradient(135deg, #f0f4f8, #9eaab8)' };
    if (idx === 2) return { color: '#1e120a', background: 'linear-gradient(135deg, #f2be8e, #a86432)' };
    return { color: '#a89c88', background: 'rgba(255,255,255,0.06)' };
  };
  const onlineMode = isOnlineApiConfigured();

  useEffect(() => {
    if (onlineMode) void refreshLeaderboard();
  }, [onlineMode, refreshLeaderboard]);

  const statusMeta =
    leaderboardStatus === 'online'
      ? { label: 'Онлайн', color: '#7cf0e4' }
      : leaderboardStatus === 'loading'
        ? { label: 'Загрузка...', color: '#f5cc53' }
        : leaderboardStatus === 'offline'
          ? { label: 'Офлайн', color: '#e8a25a' }
          : null;

  return (
    <ModalBackdrop onClose={() => setModal('none')} zIndex={60} maxWidth={560}>
      <div
        className="panel-stone"
        data-testid="leaderboard-modal"
        style={{
          ...VAULT_STONE_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '86vh',
          overflow: 'hidden',
        }}
      >
        <div style={HEADER_BAR_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="font-ui" style={MODAL_TITLE_STYLE}>
              Лидерборд
            </span>
            {statusMeta && (
              <span
                className="font-ui"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: statusMeta.color,
                  border: `1px solid ${statusMeta.color}66`,
                  borderRadius: 999,
                  padding: '2px 9px',
                }}
              >
                {statusMeta.label}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 7 }}>
            {onlineMode && (
              <button
                type="button"
                className="btn-stone font-ui"
                onClick={() => void refreshLeaderboard()}
                disabled={leaderboardStatus === 'loading'}
                style={{ padding: '6px 11px', borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
              >
                Обновить
              </button>
            )}
            <button type="button" className="btn-stone font-ui" onClick={() => setModal('none')} style={CLOSE_BTN_STYLE}>
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          </div>
        </div>

        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px' }}>
          {leaderboard.length === 0 ? (
            <div
              className="font-ui"
              style={{
                padding: '26px 18px',
                textAlign: 'center',
                background: 'rgba(12, 10, 17, 0.8)',
                border: '1px solid rgba(130, 118, 108, 0.25)',
                borderRadius: 10,
                fontSize: 13.5,
                color: '#a89d8a',
              }}
            >
              В рейтинге пока нет записей. Завершите забег, чтобы попасть в таблицу.
            </div>
          ) : (
            <div style={{ border: '1px solid rgba(196, 152, 74, 0.28)', borderRadius: 10, overflow: 'hidden', background: 'rgba(12, 10, 17, 0.88)' }}>
              <div
                className="font-ui"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '52px 1fr 112px',
                  padding: '9px 14px',
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  color: '#bfa988',
                  borderBottom: '1px solid rgba(212, 162, 78, 0.2)',
                  background: 'rgba(255, 236, 192, 0.04)',
                }}
              >
                <span>#</span>
                <span>ИМЯ</span>
                <span style={{ textAlign: 'right' }}>МАКС. ЭТАЖ</span>
              </div>
              {leaderboard.map((entry, idx) => {
                const isMe = normalizeLeaderboardKey(entry.name) === activeKey;
                return (
                  <div
                    key={normalizeLeaderboardKey(entry.name)}
                    data-testid={`lb-row-${idx}`}
                    className="font-ui"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '52px 1fr 112px',
                      alignItems: 'center',
                      padding: '10px 14px',
                      fontSize: 13.5,
                      borderBottom: idx < leaderboard.length - 1 ? '1px solid rgba(255, 255, 255, 0.05)' : 'none',
                      background: isMe ? 'rgba(212, 147, 42, 0.14)' : 'transparent',
                      color: isMe ? '#fff4d0' : '#e6dac2',
                    }}
                  >
                    <span>
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 12,
                          fontWeight: 800,
                          ...rankBadgeStyle(idx),
                        }}
                      >
                        {idx + 1}
                      </span>
                    </span>
                    <span style={{ fontWeight: isMe ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.name}
                    </span>
                    <span style={{ textAlign: 'right', fontWeight: 800, color: '#84f0e6', fontVariantNumeric: 'tabular-nums' }}>
                      {entry.maxFloor}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function DeathModal({ game }: { game: GameState }) {
  const { returnToTitle, startNewRun, rewindToFloorStart } = useGameStore();
  return (
    <ModalBackdrop maxWidth={620}>
      <div
        className="panel-stone scroll-dark"
        role="dialog"
        aria-modal="true"
        aria-label="Смерть"
        data-testid="death-modal"
        style={{
          ...VAULT_STONE_STYLE,
          borderColor: 'rgba(224, 58, 72, 0.65)',
          background:
            'radial-gradient(ellipse at 50% 0%, rgba(206, 36, 52, 0.22) 0%, transparent 58%), linear-gradient(180deg, rgba(24, 12, 16, 0.98) 0%, rgba(10, 7, 10, 0.99) 100%)',
          boxShadow: '0 28px 72px rgba(0, 0, 0, 0.92), 0 0 44px rgba(212, 40, 56, 0.24), inset 0 1px 0 rgba(255, 166, 168, 0.22)',
          padding: '32px 28px',
          textAlign: 'center',
          overflowY: 'auto',
        }}
      >
        <div
          className="font-lore"
          style={{ fontSize: 40, color: '#ff7a7a', marginBottom: 8, textShadow: '0 4px 20px rgba(220, 32, 48, 0.5)' }}
        >
          Вы погибли
        </div>
        <div
          className="font-ui"
          style={{
            display: 'inline-block',
            marginBottom: 14,
            padding: '5px 15px',
            borderRadius: 999,
            background: 'rgba(132, 24, 34, 0.28)',
            border: '1px solid rgba(235, 72, 82, 0.42)',
            color: '#f5e8d6',
            fontSize: 15,
          }}
        >
          {game.deathCause}
        </div>
        {TEMP_REWIND_ON_DEATH ? (
          <p className="font-ui" style={{ color: '#cbbba0', fontSize: 13.5, lineHeight: 1.55, margin: '6px auto 0', maxWidth: 460 }}>
            Временный режим: при откате время вернётся к моменту входа на <strong>{game.floor}-й этаж</strong> со всеми навыками, характеристиками и предметами.
          </p>
        ) : (
          <>
            <p className="font-ui" style={{ color: '#c4b49c', fontSize: 13.5, lineHeight: 1.55, margin: '6px auto 0', maxWidth: 460 }}>
              Весь лут, статы и навыки этого забега сброшены. Опыт и открытые знания остались в вашей памяти и «Хрониках Лабиринта».
            </p>
            <EndRunLeaderboardSection game={game} />
          </>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 11, justifyContent: 'center', marginTop: 22 }}>
          {TEMP_REWIND_ON_DEATH && (
            <button
              type="button"
              className="btn-stone font-ui"
              onClick={() => void rewindToFloorStart()}
              style={{
                padding: '11px 22px',
                borderRadius: 9,
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
                borderColor: '#f5cc53',
                color: '#ffe088',
              }}
            >
              Откатить время к входу на {game.floor}-й этаж
            </button>
          )}
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => void startNewRun('true')}
            style={{
              padding: '11px 22px',
              borderRadius: 9,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              background: 'linear-gradient(180deg, rgba(146, 30, 42, 0.72) 0%, rgba(68, 16, 22, 0.96) 100%)',
              borderColor: '#e84856',
              color: '#fff2f0',
            }}
          >
            Начать заново (Настоящая)
          </button>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => void returnToTitle()}
            style={{ padding: '11px 22px', borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
          >
            В главное меню
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function BlacksmithCraftModal({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  if (!game.activeCraftOpen) return null;

  const p = game.player;
  const countItem = (id: string) =>
    p.inventory.reduce((sum, it) => (it && it.itemId === id ? sum + it.count : sum), 0);

  return (
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_CRAFT' })} maxWidth={760}>
      <div
        className="panel-stone"
        data-testid="blacksmith-craft-modal"
        style={{
          ...VAULT_STONE_STYLE,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          overflow: 'hidden',
        }}
      >
        <div style={HEADER_BAR_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 13, flexWrap: 'wrap' }}>
            <img
              src={`${ASSETS_BASE}assets/portraits/portrait_blacksmith.png`}
              alt="Кузнец"
              style={{
                width: 48,
                height: 48,
                borderRadius: 10,
                objectFit: 'cover',
                border: '1.5px solid #e08e44',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.65)',
              }}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="font-ui" style={MODAL_TITLE_STYLE}>
                  Кузница у входа
                </span>
                <GoldCrestPill gold={p.gold} />
              </div>
              <div className="font-ui" style={{ fontSize: 12, color: '#b5a68e', marginTop: 1 }}>
                Кузнец перековывает трофеи нижних и верхних ярусов в надёжное снаряжение
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => sendCommand({ type: 'CLOSE_CRAFT' })}
            style={CLOSE_BTN_STYLE}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px', display: 'flex', flexDirection: 'column', gap: 9 }}>
          {BLACKSMITH_RECIPES.map((recipe) => {
            const outDef = ITEMS[recipe.outputItemId];
            if (!outDef) return null;
            const meta = getItemVisualMeta(outDef);
            const hasPrimary = recipe.ingredients.every((ing) => countItem(ing.itemId) >= ing.count);
            const hasAlt = Boolean(
              recipe.altIngredients &&
                recipe.altIngredients.length > 0 &&
                recipe.altIngredients.every((ing) => countItem(ing.itemId) >= ing.count)
            );
            const canAfford = p.gold >= recipe.goldCost && (hasPrimary || hasAlt);
            return (
              <div
                key={recipe.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 13,
                  padding: '11px 13px',
                  borderRadius: 10,
                  background: canAfford
                    ? `linear-gradient(90deg, rgba(196, 128, 42, 0.14) 0%, rgba(15, 13, 21, 0.97) 65%)`
                    : 'rgba(14, 12, 20, 0.92)',
                  border: `1px solid ${canAfford ? 'rgba(226, 174, 72, 0.56)' : 'rgba(120, 110, 100, 0.25)'}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 11, flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 9,
                      background: 'rgba(10, 8, 15, 0.9)',
                      border: `1px solid ${meta.border}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <ItemIcon def={outDef} color={meta.border} size={32} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="font-ui" style={{ fontSize: 14.5, fontWeight: 700, color: canAfford ? '#fff4d4' : '#b8ab95' }}>
                      {outDef.name}
                      {recipe.outputCount > 1 ? ` ×${recipe.outputCount}` : ''}
                    </div>
                    <div className="font-ui" style={{ fontSize: 12, color: '#b5a892', marginTop: 2 }}>
                      {outDef.description}
                    </div>
                    <div className="font-ui" style={{ fontSize: 11.5, marginTop: 6, display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                      {recipe.ingredients.map((ing) => {
                        const have = countItem(ing.itemId);
                        const ok = have >= ing.count;
                        return (
                          <span
                            key={ing.itemId}
                            style={{
                              color: ok ? '#93e88c' : '#e69082',
                              background: ok ? 'rgba(60, 154, 104, 0.16)' : 'rgba(196, 62, 52, 0.16)',
                              border: `1px solid ${ok ? 'rgba(128, 212, 134, 0.36)' : 'rgba(226, 108, 96, 0.36)'}`,
                              borderRadius: 999,
                              padding: '1px 8px',
                            }}
                          >
                            {ITEMS[ing.itemId]?.name ?? ing.itemId}: {have}/{ing.count}
                          </span>
                        );
                      })}
                      {recipe.altIngredients && recipe.altIngredients.length > 0 && (
                        <span style={{ color: '#9c9282', alignSelf: 'center' }}>
                          или {recipe.altIngredients.map((ing) => `${ITEMS[ing.itemId]?.name ?? ing.itemId} (${countItem(ing.itemId)}/${ing.count})`).join(', ')}
                        </span>
                      )}
                      <span
                        style={{
                          color: p.gold >= recipe.goldCost ? '#ffe086' : '#e69082',
                          fontWeight: 700,
                          alignSelf: 'center',
                        }}
                      >
                        {recipe.goldCost} G
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-stone font-ui"
                  data-testid={`craft-${recipe.id}`}
                  disabled={!canAfford}
                  onClick={() => sendCommand({ type: 'CRAFT_RECIPE', recipeId: recipe.id })}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: canAfford ? 'pointer' : 'not-allowed',
                    background: canAfford
                      ? 'linear-gradient(180deg, rgba(132, 86, 28, 0.72) 0%, rgba(62, 38, 16, 0.96) 100%)'
                      : undefined,
                    borderColor: canAfford ? '#f5cc53' : 'rgba(120, 110, 100, 0.3)',
                    color: canAfford ? '#fff3cc' : '#736a7a',
                    flexShrink: 0,
                  }}
                >
                  Выковать
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </ModalBackdrop>
  );
}

function formatRunTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function VictoryFloor1Modal({ game }: { game: GameState }) {
  const { returnToTitle, startNewRun } = useGameStore();
  const foundSkills = Object.entries(game.player.skills)
    .filter(([, s]) => s.status === 'unlocked' || s.status === 'absorbed')
    .map(([id]) => SKILLS[id]?.name ?? id);
  const floorLabel = `${game.floor}-й этаж пройден!`;

  return (
    <ModalBackdrop maxWidth={640}>
      <div
        className="panel-gold scroll-dark"
        style={{
          ...VAULT_GOLD_STYLE,
          padding: '30px 28px',
          textAlign: 'center',
          overflowY: 'auto',
        }}
      >
        <div
          className="font-lore"
          style={{
            fontSize: 38,
            color: '#ffe086',
            marginBottom: 8,
            textShadow: '0 4px 20px rgba(232, 174, 52, 0.45)',
          }}
        >
          {floorLabel}
        </div>
        <p className="font-ui" style={{ color: '#d6c4a4', fontSize: 14, marginTop: 0, marginBottom: 14 }}>
          Логово пройдено. Ваши подвиги вписаны в Хроники Лабиринта.
        </p>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 9, flexWrap: 'wrap', marginBottom: 16 }}>
          {[
            { l: 'Режим', v: 'Настоящая', c: '#ffe086' },
            { l: 'Время', v: formatRunTime(game.timeSeconds), c: '#84f0e6' },
            { l: 'Уровень', v: `${game.player.level}`, c: '#93e88c' },
          ].map((pill) => (
            <span
              key={pill.l}
              className="font-ui"
              style={{
                padding: '5px 13px',
                borderRadius: 999,
                background: 'rgba(14, 11, 16, 0.85)',
                border: '1px solid rgba(212, 162, 78, 0.42)',
                fontSize: 13,
                color: '#cbbba0',
              }}
            >
              {pill.l}: <strong style={{ color: pill.c }}>{pill.v}</strong>
            </span>
          ))}
        </div>

        <div
          style={{
            textAlign: 'left',
            background: 'rgba(14, 11, 16, 0.86)',
            border: '1px solid rgba(212, 162, 78, 0.48)',
            borderRadius: 10,
            padding: '13px 15px',
            margin: '14px 0',
          }}
        >
          <div className="font-ui" style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', color: '#84f0e6', marginBottom: 6 }}>
            ОТКРЫТЫЕ НАВЫКИ В ЭТОМ СПУСКЕ ({foundSkills.length})
          </div>
          <div className="font-ui" style={{ fontSize: 13.5, lineHeight: 1.5, color: '#9de09a' }}>
            {foundSkills.join(', ') || 'ни одного'}
          </div>
        </div>

        <EndRunLeaderboardSection game={game} />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 11, justifyContent: 'center', marginTop: 20 }}>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => void startNewRun('true')}
            style={{
              padding: '11px 24px',
              borderRadius: 9,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              background: 'linear-gradient(180deg, #7a5525 0%, #462f16 100%)',
              borderColor: '#f5cc53',
              color: '#fff4d6',
            }}
          >
            Новый спуск
          </button>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => void returnToTitle()}
            style={{ padding: '11px 24px', borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
          >
            В главное меню
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function HelpModal() {
  const { setModal, hideStartGuide, setHideStartGuide } = useGameStore();
  const cardStyle: React.CSSProperties = {
    background: 'linear-gradient(180deg, rgba(20, 17, 27, 0.94) 0%, rgba(12, 10, 18, 0.97) 100%)',
    border: '1px solid rgba(196, 152, 74, 0.24)',
    borderRadius: 10,
    padding: '13px 15px',
    fontSize: 13.5,
    lineHeight: 1.55,
    color: '#efe4cc',
    boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.08)',
  };
  const cardTitleStyle: React.CSSProperties = {
    fontSize: 12.5,
    fontWeight: 700,
    letterSpacing: '0.07em',
    textTransform: 'uppercase',
    color: '#f7d469',
    marginBottom: 8,
  };
  const keyStyle: React.CSSProperties = {
    display: 'inline-block',
    color: '#ffe086',
    fontWeight: 700,
    background: 'rgba(132, 94, 34, 0.26)',
    border: '1px solid rgba(226, 174, 68, 0.44)',
    borderRadius: 5,
    padding: '0 6px',
    fontSize: 12,
    lineHeight: '19px',
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={780}>
      <div
        className="panel-stone"
        style={{
          ...VAULT_STONE_STYLE,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: 'min(90vh, 740px)',
          overflow: 'hidden',
          padding: 0,
          width: '100%',
          margin: '0 auto',
        }}
        data-testid="help-modal"
      >
        {/* Pinned Header */}
        <div style={HEADER_BAR_STYLE}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="font-ui" style={MODAL_TITLE_STYLE}>
                Как играть
              </span>
              <span
                className="font-ui"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '2px 9px',
                  borderRadius: 999,
                  color: '#ffe086',
                  background: 'rgba(148, 92, 26, 0.28)',
                  border: '1px solid rgba(232, 178, 72, 0.5)',
                }}
              >
                Режим: Настоящая
              </span>
            </div>
            <div className="font-ui" style={{ fontSize: 12.5, color: '#b5a68e', marginTop: 2 }}>
              Управление в реальном времени — можно открыть клавишей <strong style={{ color: '#f7d469' }}>[H]</strong>
            </div>
          </div>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={CLOSE_BTN_STYLE}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Scrollable Middle */}
        <div
          className="scroll-dark"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 20px 14px',
          }}
        >
          <div className="help-modal-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>1. Движение и рывок</div>
              <div><span style={keyStyle}>WASD / Стрелки</span> — плавное движение по подземелью.</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>Мышь</span> — направление взгляда, ударов и выстрелов.</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>SPACE</span> — рывок с неуязвимостью (2 заряда, быстро восстанавливаются).</div>
            </div>

            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>2. Бой и парирование</div>
              <div><span style={keyStyle}>ЛКМ</span> — серия из 3 быстрых ударов (можно удерживать).</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>ПКМ</span> — мощный удар с повышенным уроном и отбрасыванием.</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>SHIFT</span> — блок (удержание) и идеальное парирование (нажмите в момент удара!).</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>Q / Tab</span> — мгновенная смена оружия.</div>
            </div>

            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>3. Навыки и телеграфы</div>
              <div><span style={keyStyle}>1–3</span> — активные навыки (выберите в окне <span style={keyStyle}>K</span>).</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>R</span> — особый навык оружия (когда экипировано особое оружие).</div>
              <div style={{ marginTop: 6 }}><span style={keyStyle}>F</span> — чутьё (обзор и чтение повадок врагов).</div>
              <div style={{ marginTop: 6 }}>
                <span style={{ color: '#ff8a88', fontWeight: 700 }}>Красные зоны на полу</span> — опасные замахи и разбеги врагов: уходите рывком или ловите в парирование.
              </div>
            </div>

            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>4. Взаимодействие и меню</div>
              <div>
                <span style={keyStyle}>E</span> — разговор, сундуки, двери, рычаги, подбор лута и обезвреживание ловушек (удерживайте рядом с ловушкой).
              </div>
              <div style={{ marginTop: 6 }}>
                <span style={keyStyle}>I</span> — Рюкзак • <span style={keyStyle}>K</span> — Навыки • <span style={keyStyle}>C</span> — Статус.
              </div>
              <div style={{ marginTop: 6 }}>
                <span style={keyStyle}>N</span> — Чат • <span style={keyStyle}>L</span> — Рейтинг • <span style={keyStyle}>Esc</span> — Пауза / закрыть окно.
              </div>
              <div style={{ color: '#cbbba0', marginTop: 6 }}>Открытие любого окна ставит бой на паузу.</div>
            </div>
          </div>

          <div
            className="font-ui"
            style={{
              marginTop: 13,
              padding: '10px 14px',
              background: 'rgba(27, 110, 120, 0.2)',
              border: '1px solid rgba(82, 188, 196, 0.48)',
              borderRadius: 9,
              fontSize: 13,
              color: '#dcf7f4',
            }}
          >
            <strong style={{ color: '#84f0e6' }}>С чего начать:</strong> подойдите к Сломанному человеку у пещеры на севере деревни и нажмите <strong style={{ color: '#f7d469' }}>[E]</strong> — он выдаст стартовое снаряжение.
          </div>
        </div>

        {/* Pinned Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '13px 20px 16px',
            borderTop: '1px solid rgba(212, 162, 78, 0.22)',
            background: 'rgba(10, 8, 14, 0.88)',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <label
            className="font-ui"
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#cbbba0', cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={hideStartGuide}
              onChange={(e) => setHideStartGuide(e.target.checked)}
              style={{ width: 15, height: 15, accentColor: '#d4932a', cursor: 'pointer' }}
            />
            Больше не показывать при старте
          </label>
          <button
            type="button"
            className="btn-stone font-ui"
            data-testid="btn-close-guide"
            onClick={() => setModal('none')}
            style={{
              padding: '9px 24px',
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              background: 'linear-gradient(180deg, #21818c 0%, #144d56 100%)',
              borderColor: '#7cf0e4',
              color: '#fff4d6',
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.5), 0 0 14px rgba(82, 188, 196, 0.22)',
            }}
          >
            Понятно, в путь!
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
