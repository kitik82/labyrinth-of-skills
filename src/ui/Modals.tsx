/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react';
import { ITEMS } from '../content/items.ts';
import { BLACKSMITH_RECIPES } from '../content/recipes.ts';
import { SKILLS, TITLES } from '../content/skills.ts';
import { BODY_ZONE_LABELS, BODY_ZONES, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, EQUIP_SLOT_LABELS, EQUIP_SLOTS_ALL, getActiveWeapon, getPlayerMagicResistPct } from '../core/combat/stats.ts';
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

function ModalBackdrop({ children, onClose, zIndex = 50, maxWidth = 880 }: { children: React.ReactNode; onClose?: () => void; zIndex?: number; maxWidth?: number }) {
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 5, 10, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex,
        padding: 16,
      }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ maxWidth, width: '100%', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>
    </div>
  );
}

const ITEM_CATEGORY_META: Record<ItemCategory, { label: string; border: string; tint: string }> = {
  weapon: { label: 'Оружие', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  shield: { label: 'Щит', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  bow: { label: 'Лук', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  staff: { label: 'Посох', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  armor: { label: 'Броня', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  wrist: { label: 'Наручи', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  gloves: { label: 'Перчатки', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  belt: { label: 'Пояс', border: '#d4932a', tint: 'rgba(212, 147, 42, 0.18)' },
  ring: { label: 'Кольцо', border: '#9a7438', tint: 'rgba(154, 116, 56, 0.16)' },
  medical: { label: 'Медицина', border: '#3c9a68', tint: 'rgba(60, 154, 104, 0.16)' },
  consumable: { label: 'Расходник', border: '#3c9aa0', tint: 'rgba(60, 154, 160, 0.16)' },
  food: { label: 'Провизия', border: '#3c9aa0', tint: 'rgba(60, 154, 160, 0.14)' },
  throwable: { label: 'Метательное', border: '#c45138', tint: 'rgba(196, 81, 56, 0.16)' },
  arrow: { label: 'Стрелы', border: '#c45138', tint: 'rgba(196, 81, 56, 0.14)' },
  loot: { label: 'Трофей', border: '#7d6b52', tint: 'rgba(125, 107, 82, 0.16)' },
};

function getItemVisualMeta(def: ItemDef, inst?: ItemInstance | null): { label: string; border: string; tint: string } {
  const base = ITEM_CATEGORY_META[def.category];
  if (inst?.spoiled) {
    return { label: `${base.label} • Испорчено`, border: '#eb3b49', tint: 'rgba(235, 59, 73, 0.16)' };
  }
  return base;
}

function getShortSlotName(name: string): string {
  if (name.length <= 15) return name;
  const words = name.split(' ');
  const first = words[0] ?? name;
  if (first.length >= 13) return `${first.slice(0, 12)}…`;
  if (words.length >= 2) {
    const second = words[1] ?? '';
    const pair = `${first} ${second}`;
    if (pair.length <= 15) return pair;
    return `${first} ${second.slice(0, Math.max(1, 13 - first.length))}…`;
  }
  return `${name.slice(0, 13)}…`;
}

function ItemGlyph({ def, color, size = 18 }: { def: ItemDef; color: string; size?: number }) {
  const cat = def.category;
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      {(cat === 'weapon' || cat === 'staff') && def.weaponKind === 'staff' ? (
        <>
          <path d="M5 16L13 6" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="14.2" cy="4.8" r="2.2" fill={color} opacity="0.88" />
        </>
      ) : cat === 'weapon' ? (
        <>
          <path d="M5 15L15 5" stroke={color} strokeWidth="2" strokeLinecap="round" />
          <path d="M6.5 11.5L9.5 14.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M4.5 15.5L6.2 13.8" stroke="#f7d469" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : cat === 'shield' ? (
        <path d="M10 3L16 5.5V10.5C16 14 13.4 16.3 10 17.5C6.6 16.3 4 14 4 10.5V5.5L10 3Z" stroke={color} strokeWidth="1.8" fill={color} fillOpacity="0.22" />
      ) : cat === 'bow' ? (
        <>
          <path d="M6 16C11 13.5 14 8.5 14 4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M6 16L14 4" stroke="#efe4cc" strokeWidth="1" strokeOpacity="0.65" />
          <path d="M5 11L15 9" stroke="#d4932a" strokeWidth="1.2" />
        </>
      ) : cat === 'armor' || cat === 'wrist' || cat === 'gloves' ? (
        <path d="M6 4L10 6L14 4L16.5 7.5L14 9.5V16.5H6V9.5L3.5 7.5L6 4Z" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.2" strokeLinejoin="round" />
      ) : cat === 'belt' ? (
        <>
          <rect x="2.5" y="7.5" width="15" height="5" rx="1.2" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.22" />
          <rect x="7.5" y="6.2" width="5" height="7.6" rx="1" stroke="#f7d469" strokeWidth="1.5" fill="rgba(247,212,105,0.2)" />
          <circle cx="10" cy="10" r="1" fill="#fff2cc" />
        </>
      ) : cat === 'ring' ? (
        <>
          <circle cx="10" cy="11.5" r="4.5" stroke={color} strokeWidth="1.8" />
          <path d="M8 6.5L10 4L12 6.5L10 8L8 6.5Z" fill="#f7d469" />
        </>
      ) : cat === 'medical' ? (
        <>
          <rect x="4" y="4" width="12" height="12" rx="2" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.2" />
          <path d="M10 7V13M7 10H13" stroke="#d8ffe6" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : cat === 'consumable' ? (
        <>
          <path d="M8.2 3.5H11.8V6.8L15 13C15.5 14.5 14.5 16.5 12.8 16.5H7.2C5.5 16.5 4.5 14.5 5 13L8.2 6.8V3.5Z" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.26" />
          <path d="M7.3 12.5H12.7" stroke="#8cf2e8" strokeWidth="1.4" />
        </>
      ) : cat === 'food' ? (
        <path d="M5 12.5C5 8.5 7.8 5.5 11.8 5.5C14.2 5.5 16 7.1 16 9.5C16 13.5 12.5 15.5 8.2 15.5C6.2 15.5 5 14.2 5 12.5Z" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.25" />
      ) : cat === 'throwable' ? (
        <>
          <circle cx="9.5" cy="11.5" r="4.8" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.28" />
          <path d="M12.5 7.2L15 4.5" stroke="#f7d469" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="15.5" cy="4" r="1.2" fill="#ff8578" />
        </>
      ) : cat === 'arrow' ? (
        <>
          <path d="M4.5 15.5L14.5 5.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M11 5.5H14.5V9" stroke="#efe4cc" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 13L6.5 15.5M5.5 11.5L8 14" stroke="#b8a890" strokeWidth="1.2" />
        </>
      ) : (
        <path d="M10 3.5L15.5 8.5L10 16.5L4.5 8.5L10 3.5Z" stroke={color} strokeWidth="1.6" fill={color} fillOpacity="0.25" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function renderEquipDelta(player: GameState['player'], itemId: string, large = false) {
  const def = ITEMS[itemId];
  if (!def?.slot) return null;
  const curInst = player.equipment[def.slot];
  const curDef = curInst ? ITEMS[curInst.itemId] : null;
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
  if (diffs.length === 0) return null;
  return (
    <div style={{ display: 'flex', gap: large ? 8 : 5, flexWrap: 'wrap', fontSize: large ? 12 : 10.5, fontWeight: 700, marginTop: large ? 4 : 2 }}>
      {diffs.map((x) => (
        <span
          key={x.label}
          style={{
            color: x.val > 0 ? '#88d47c' : '#ff8288',
            background: x.val > 0 ? 'rgba(60, 154, 104, 0.14)' : 'rgba(235, 59, 73, 0.14)',
            border: `1px solid ${x.val > 0 ? 'rgba(136, 212, 124, 0.4)' : 'rgba(255, 130, 136, 0.4)'}`,
            borderRadius: 2,
            padding: large ? '2px 6px' : '1px 4px',
          }}
        >
          {x.label} {x.val > 0 ? `+${x.val}` : x.val}{x.suffix ?? ''}
        </span>
      ))}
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

export function InventoryModal({ game }: { game: GameState }) {
  const { sendCommand, setModal, setTargetingMode } = useGameStore();
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [confirmDestroySlot, setConfirmDestroySlot] = useState<number | null>(null);
  const p = game.player;
  const d = computeDerivedStats(p);

  useEffect(() => {
    setConfirmDestroySlot(null);
  }, [selectedSlot]);

  const usedCount = p.inventory.reduce((acc, it) => acc + (it ? 1 : 0), 0);
  const selItem = selectedSlot !== null ? (p.inventory[selectedSlot] ?? null) : null;
  const selDef = selItem ? (ITEMS[selItem.itemId] ?? null) : null;
  const selMeta = selDef ? getItemVisualMeta(selDef, selItem) : null;

  const getEquipBorder = (slot: EquipmentSlot): string => {
    const it = p.equipment[slot];
    const def = it ? ITEMS[it.itemId] : null;
    if (!def) return '#2c2933';
    return getItemVisualMeta(def, it).border;
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={960}>
      <div className="panel-stone scroll-dark" style={{ padding: '15px 17px', overflowY: 'auto' }} data-testid="inventory-modal">
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
            <span className="font-display" style={{ fontSize: 22, color: '#f7d469', letterSpacing: '0.02em' }}>
              Рюкзак • Экипировка
            </span>
            <span
              className="font-ui"
              style={{
                fontSize: 13.5,
                fontWeight: 700,
                color: '#f5cc53',
                background: 'rgba(154, 116, 56, 0.18)',
                border: '1px solid #9a7438',
                borderRadius: 3,
                padding: '2px 9px',
              }}
            >
              {p.gold} G
            </span>
          </div>
          <button className="btn-stone font-ui" onClick={() => setModal('none')} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* 38% / 62% split */}
        <div className="modal-grid-inv" style={{ display: 'grid', gridTemplateColumns: 'minmax(265px, 38fr) minmax(0, 62fr)', gap: 14, alignItems: 'start' }}>
          {/* LEFT PANEL (~38%): Hero Preview + 8-Slot Equipment + Attack Breakdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {/* Hero Preview Card */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 11,
                padding: '9px 10px',
                background: 'linear-gradient(180deg, rgba(28, 24, 34, 0.96) 0%, rgba(16, 14, 22, 0.98) 100%)',
                border: '1px solid #6b5842',
                borderRadius: 3,
                boxShadow: 'inset 0 1px 0 rgba(247, 212, 105, 0.14)',
              }}
            >
              <HeroSpritePreview
                appearance={p.appearance}
                width={82}
                height={98}
                gear={{
                  activeWeaponId: getActiveWeapon(p)?.itemId ?? null,
                  secondaryWeaponId:
                    (p.activeWeaponSet === 'main' ? p.equipment.beltQuick?.itemId : p.equipment.mainHand?.itemId) ?? null,
                  offHandId: p.equipment.offHand?.itemId ?? null,
                }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="font-display" style={{ fontSize: 17, color: '#fff4d0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p.name}
                </div>
                <div className="font-ui" style={{ fontSize: 11.5, color: '#cbbba0', marginBottom: 5 }}>
                  Ур. {p.level} • {getOutfitLabel(p.appearance.outfit)}
                </div>
                <div className="font-ui" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 8px', fontSize: 12 }}>
                  <span style={{ color: '#ff8a92', fontWeight: 600 }}>HP {Math.round(p.hp)}/{d.maxHp}</span>
                  <span style={{ color: '#7cf0e4', fontWeight: 600 }}>MP {Math.round(p.mp)}/{d.maxMp}</span>
                  <span style={{ color: '#f7d469', fontWeight: 600 }}>АТК {d.attackPower}</span>
                  <span style={{ color: '#c8d2de', fontWeight: 600 }}>ЗАЩ {d.defense}</span>
                </div>
                <div className="font-ui" style={{ fontSize: 12, color: '#d4932a', fontWeight: 700, marginTop: 4 }}>
                  Золото: <span style={{ color: '#f7d469' }}>{p.gold} G</span>
                </div>
              </div>
            </div>

            {/* Compact 9-Slot Equipment List */}
            <div>
              <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.06em', color: '#84f0e6', marginBottom: 5 }}>
                ЭКИПИРОВКА ({EQUIP_SLOTS_ALL.length} СЛОТОВ)
              </div>
              <div style={{ display: 'grid', gap: 4 }}>
                {EQUIP_SLOTS_ALL.map((slot) => {
                  const it = p.equipment[slot];
                  const def = it ? ITEMS[it.itemId] : null;
                  const bCol = getEquipBorder(slot);
                  return (
                    <div
                      key={slot}
                      title={def ? `${def.name}\n${def.description}` : `${EQUIP_SLOT_LABELS[slot]}: пусто`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 8px',
                        background: def ? 'rgba(22, 19, 28, 0.96)' : '#121017',
                        border: `1px solid ${bCol}`,
                        borderLeft: `3px solid ${bCol}`,
                        borderRadius: 2,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                        {def ? <ItemGlyph def={def} color={bCol} size={15} /> : <span style={{ width: 15, textAlign: 'center', color: '#453f4a', fontSize: 11 }}>·</span>}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="font-ui" style={{ fontSize: 10.5, color: '#9e917d', lineHeight: 1.15 }}>
                            {EQUIP_SLOT_LABELS[slot]}
                          </div>
                          <div
                            className="font-ui"
                            style={{
                              fontSize: 12,
                              color: def ? '#efe4cc' : '#6b645e',
                              fontWeight: def ? 600 : 400,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              lineHeight: 1.25,
                            }}
                          >
                            {def ? def.name : 'Пусто'}
                            {def && (
                              <span style={{ color: '#cbbba0', fontWeight: 400, fontSize: 11 }}>
                                {def.attackBonus ? ` +${def.attackBonus}А` : ''}
                                {def.defenseBonus ? ` +${def.defenseBonus}З` : ''}
                                {def.hpBonus ? ` +${def.hpBonus}HP` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {def && (
                        <button
                          className="btn-stone font-ui"
                          onClick={() => sendCommand({ type: 'UNEQUIP_ITEM', slot })}
                          style={{ fontSize: 11, padding: '2px 7px', cursor: 'pointer', flexShrink: 0 }}
                        >
                          Снять
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Compact Attack Breakdown Card (Iyrak!) */}
            <div className="panel-system" style={{ padding: '8px 10px', fontSize: 12 }}>
              <div className="font-ui" style={{ fontWeight: 700, color: d.iyrakActive ? '#f7d469' : '#84f0e6', marginBottom: 4, fontSize: 11.5 }}>
                РАСЧЁТ АТАКИ: {d.attackPower} {d.iyrakActive ? '★ Айрак!' : ''}
              </div>
              {d.attackBreakdown.map((part, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#cbbba0', fontSize: 11.5, marginBottom: 1.5 }}>
                  <span>{part.source}</span>
                  <span style={{ color: '#f7d469', fontWeight: 700 }}>+{part.bonus}</span>
                </div>
              ))}
              {!d.iyrakActive && (
                <div style={{ fontSize: 11, color: '#9e917d', marginTop: 3 }}>
                  Без Техники Айрак учитывается только активное оружие.
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANEL (~62%): 5×4 Backpack Grid + Selected Item Inspector Card + Anatomy */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="font-ui" style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.05em', color: '#84f0e6' }}>
                РЮКЗАК ({usedCount}/20) <span style={{ color: '#9e917d', fontWeight: 500 }}>• стак до 20</span>
              </div>
              <div className="font-ui" style={{ display: 'flex', gap: 8, fontSize: 10.5, color: '#b8ab95', flexWrap: 'wrap' }}>
                <span><i style={{ display: 'inline-block', width: 7, height: 7, background: '#9a7438', borderRadius: 1, marginRight: 3 }} />Снаряж.</span>
                <span><i style={{ display: 'inline-block', width: 7, height: 7, background: '#3c9a68', borderRadius: 1, marginRight: 3 }} />Мед.</span>
                <span><i style={{ display: 'inline-block', width: 7, height: 7, background: '#3c9aa0', borderRadius: 1, marginRight: 3 }} />Зелья</span>
                <span><i style={{ display: 'inline-block', width: 7, height: 7, background: '#c45138', borderRadius: 1, marginRight: 3 }} />Брос.</span>
                <span><i style={{ display: 'inline-block', width: 7, height: 7, background: '#7d6b52', borderRadius: 1, marginRight: 3 }} />Лут</span>
              </div>
            </div>

            {/* Clean 5×4 Backpack Grid (20 slots) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
              {p.inventory.map((it, idx) => {
                const def = it ? (ITEMS[it.itemId] ?? null) : null;
                const meta = def && it ? getItemVisualMeta(def, it) : null;
                const isSelected = selectedSlot === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    data-testid={`inv-slot-${idx}`}
                    onClick={() => setSelectedSlot(idx)}
                    title={def && it ? `${def.name}${it.count > 1 ? ` ×${it.count}` : ''}${it.quality !== undefined ? ` (${it.quality}%)` : ''}${it.spoiled ? ' — ИСПОРЧЕНО!' : ''}` : 'Пустой слот'}
                    style={{
                      position: 'relative',
                      height: 70,
                      padding: '5px 4px',
                      borderRadius: 3,
                      cursor: 'pointer',
                      textAlign: 'center',
                      background: isSelected
                        ? 'linear-gradient(180deg, rgba(64, 52, 28, 0.96) 0%, rgba(28, 22, 16, 0.98) 100%)'
                        : meta
                          ? `linear-gradient(180deg, ${meta.tint} 0%, rgba(18, 16, 24, 0.96) 100%)`
                          : 'rgba(14, 12, 19, 0.85)',
                      border: `1.5px solid ${isSelected ? '#f5cc53' : meta ? meta.border : '#292630'}`,
                      boxShadow: isSelected
                        ? '0 0 12px rgba(245, 204, 83, 0.48), inset 0 0 10px rgba(245, 204, 83, 0.16)'
                        : 'inset 0 1px 0 rgba(255, 255, 255, 0.04)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 3,
                      minWidth: 0,
                      transition: 'border-color 120ms ease, box-shadow 120ms ease',
                    }}
                  >
                    {def && it && meta ? (
                      <>
                        {/* Quality % badge (top-right) */}
                        {it.quality !== undefined && (
                          <span
                            className="font-ui"
                            style={{
                              position: 'absolute',
                              top: 2,
                              right: 2,
                              fontSize: 9.5,
                              fontWeight: 700,
                              lineHeight: '11px',
                              padding: '0px 3px',
                              borderRadius: 2,
                              background: 'rgba(10, 9, 14, 0.88)',
                              color: it.quality >= 80 ? '#f7d469' : it.quality >= 50 ? '#d6c8ad' : '#ff948b',
                              border: '1px solid rgba(255,255,255,0.12)',
                            }}
                          >
                            {it.quality}%
                          </span>
                        )}

                        {/* Spoiled indicator dot (top-left) */}
                        {it.spoiled && (
                          <span
                            title="Испорчено"
                            style={{
                              position: 'absolute',
                              top: 3,
                              left: 3,
                              width: 7,
                              height: 7,
                              borderRadius: '50%',
                              background: '#eb3b49',
                              boxShadow: '0 0 5px #eb3b49',
                            }}
                          />
                        )}

                        <ItemGlyph def={def} color={it.spoiled ? '#ff8288' : meta.border} size={20} />

                        <span
                          className="font-ui"
                          style={{
                            fontSize: 10.5,
                            fontWeight: 600,
                            lineHeight: 1.15,
                            color: it.spoiled ? '#ff948b' : '#efe4cc',
                            maxWidth: '100%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {getShortSlotName(def.name)}
                        </span>

                        {/* Stack count pill (bottom-right) */}
                        {it.count > 1 && (
                          <span
                            className="font-ui"
                            style={{
                              position: 'absolute',
                              bottom: 2,
                              right: 2,
                              fontSize: 10,
                              fontWeight: 800,
                              lineHeight: '12px',
                              padding: '0px 4px',
                              borderRadius: 3,
                              background: 'rgba(10, 9, 14, 0.92)',
                              color: '#fff4d0',
                              border: `1px solid ${meta.border}`,
                            }}
                          >
                            ×{it.count}
                          </span>
                        )}
                      </>
                    ) : (
                      <span style={{ color: '#383340', fontSize: 13 }}>·</span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Item Inspector Card */}
            <div
              data-testid="inv-inspector"
              style={{
                minHeight: 134,
                padding: '11px 13px',
                background: 'linear-gradient(180deg, rgba(22, 20, 29, 0.96) 0%, rgba(14, 12, 19, 0.98) 100%)',
                border: `1px solid ${selMeta ? selMeta.border : '#3a3440'}`,
                borderRadius: 3,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              {selItem && selDef && selMeta && selectedSlot !== null ? (
                <>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 3,
                            background: selMeta.tint,
                            border: `1px solid ${selMeta.border}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <ItemGlyph def={selDef} color={selItem.spoiled ? '#ff8288' : selMeta.border} size={20} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="font-display" style={{ fontSize: 17, color: selItem.spoiled ? '#ff948b' : '#fff4d0', lineHeight: 1.15 }}>
                            {selDef.name}
                            {selItem.count > 1 && <span className="font-ui" style={{ fontSize: 13, color: '#f7d469', marginLeft: 6 }}>×{selItem.count}</span>}
                          </div>
                          <div className="font-ui" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: 2,
                                color: '#efe4cc',
                                border: `1px solid ${selMeta.border}`,
                                background: selMeta.tint,
                              }}
                            >
                              {selMeta.label}
                            </span>
                            {selItem.quality !== undefined && (
                              <span style={{ fontSize: 11.5, color: selItem.quality >= 80 ? '#f7d469' : '#d6c8ad', fontWeight: 600 }}>
                                Качество: {selItem.quality}%
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {selDef.sellPrice > 0 && (
                        <span className="font-ui" style={{ fontSize: 12, color: '#d4932a', fontWeight: 600, flexShrink: 0 }}>
                          ~{selDef.sellPrice} G
                        </span>
                      )}
                    </div>

                    <p className="font-ui" style={{ fontSize: 12.5, lineHeight: 1.45, color: '#cbbba0', margin: '7px 0 0' }}>
                      {selDef.description}
                    </p>

                    {selItem.spoiled && (
                      <div className="font-ui" style={{ fontSize: 12, fontWeight: 700, color: '#ff7d87', marginTop: 5 }}>
                        ⚠ Испорчено — употребление опасно для здоровья!
                      </div>
                    )}

                    {selDef.slot && renderEquipDelta(p, selDef.id, true)}
                  </div>

                  {/* Action Buttons */}
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.07)', paddingTop: 8 }}>
                    {selDef.slot && (
                      <button
                        type="button"
                        className="btn-stone font-ui"
                        data-testid="inv-btn-equip"
                        onClick={() => sendCommand({ type: 'EQUIP_ITEM', slotIndex: selectedSlot })}
                        style={{ padding: '6px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', borderColor: '#d4932a', color: '#fff4d0' }}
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
                        style={{ padding: '6px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', borderColor: '#3c9aa0', color: '#d8fffb' }}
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
                        style={{ padding: '6px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', borderColor: '#c45138', color: '#ffd9cc' }}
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
                            padding: '6px 12px',
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: isConfirming ? 'rgba(186, 30, 44, 0.85)' : 'rgba(130, 24, 34, 0.45)',
                            borderColor: isConfirming ? '#ff6b74' : '#eb3b49',
                            color: isConfirming ? '#fff4f0' : '#ff9ca3',
                            boxShadow: isConfirming ? '0 0 12px rgba(235, 59, 73, 0.55)' : undefined,
                          }}
                        >
                          {isConfirming ? 'Точно уничтожить?' : 'Уничтожить'}
                        </button>
                      );
                    })()}
                  </div>
                </>
              ) : (
                <div className="font-ui" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, fontSize: 12.5, color: '#8f8578', textAlign: 'center', padding: '12px 0' }}>
                  Выберите занятый слот в рюкзаке, чтобы осмотреть предмет, использовать его или уничтожить.
                </div>
              )}
            </div>

            {/* Compact 6-Zone Detailed Anatomy */}
            <div style={{ padding: '8px 10px', background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
              <div className="font-ui" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: '#d6c8ad', marginBottom: 5 }}>
                СОСТОЯНИЕ ЧАСТЕЙ ТЕЛА
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5, fontSize: 11.5 }}>
                {BODY_ZONES.map((z) => {
                  const zs = p.anatomy[z];
                  const sev = getZoneSeverity(zs.integrity);
                  const col = sev === 'severe' ? '#ff6b74' : sev === 'moderate' ? '#e07b47' : sev === 'mild' ? '#e5a93c' : '#76b868';
                  return (
                    <div key={z} style={{ padding: '3px 7px', border: `1px solid ${col}`, borderRadius: 2, color: col, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {BODY_ZONE_LABELS[z]}: {zs.integrity}%{zs.bleeding > 0 ? ' 🩸' : ''}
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

  const getModeMeta = (mode: 'passive' | 'active' | 'hybrid') => {
    if (mode === 'active') {
      return {
        label: 'Активный',
        color: '#7cf0e4',
        border: '#3c9aa0',
        bg: 'rgba(27, 110, 120, 0.28)',
      };
    }
    if (mode === 'hybrid') {
      return {
        label: 'Пассивный + Активный',
        color: '#f7d469',
        border: '#d4932a',
        bg: 'rgba(212, 147, 42, 0.16)',
      };
    }
    return {
      label: 'Пассивный',
      color: '#93c9a7',
      border: '#4f7a62',
      bg: 'rgba(62, 102, 79, 0.22)',
    };
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div className="panel-system scroll-dark" style={{ padding: 16, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <span className="font-display" style={{ fontSize: 22, color: '#84f0e6' }}>
            Навыки и зачатки ({unlocked.length} открыто)
          </span>
          <button className="btn-stone font-ui" onClick={() => setModal('none')} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Equipped Active Bar Strip */}
        <div
          style={{
            marginBottom: 14,
            padding: '10px 12px',
            background: 'linear-gradient(180deg, rgba(16, 22, 32, 0.92) 0%, rgba(12, 11, 18, 0.95) 100%)',
            border: '1px solid rgba(212, 147, 42, 0.45)',
            borderRadius: 3,
          }}
        >
          <div
            className="font-ui"
            style={{
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.07em',
              color: '#f7d469',
              marginBottom: 8,
            }}
          >
            АКТИВНАЯ ПАНЕЛЬ (макс. 3 слота)
          </div>
          <div className="modal-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {([0, 1, 2] as const).map((slotIndex) => {
              const slotSkillId = equippedSlots[slotIndex];
              const slotDef = slotSkillId ? SKILLS[slotSkillId] : null;
              return (
                <div
                  key={slotIndex}
                  style={{
                    minHeight: 54,
                    padding: '7px 9px',
                    borderRadius: 3,
                    background: slotDef ? '#14121a' : 'rgba(14, 13, 20, 0.55)',
                    border: slotDef ? '1px solid #b88d42' : '1px dashed #3d4854',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 9,
                  }}
                >
                  <span
                    className="font-ui"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 800,
                      color: slotDef ? '#f7d469' : '#7a8594',
                      flexShrink: 0,
                    }}
                  >
                    [{slotIndex + 1}]
                  </span>
                  {slotDef && slotSkillId ? (
                    <>
                      <SkillIcon skillId={slotSkillId} size={32} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          className="font-display"
                          style={{
                            fontSize: 13.5,
                            color: '#fff4d0',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {slotDef.name}
                        </div>
                        {slotDef.manaCost > 0 && (
                          <div className="font-ui" style={{ fontSize: 12, color: '#84f0e6' }}>
                            {slotDef.manaCost} MP
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-stone font-ui"
                        onClick={() => sendCommand({ type: 'SET_ACTIVE_SKILL_SLOT', slotIndex, skillId: null })}
                        style={{
                          padding: '3px 7px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                          flexShrink: 0,
                          color: '#ff9d96',
                          borderColor: '#6b363c',
                        }}
                      >
                        Снять
                      </button>
                    </>
                  ) : (
                    <span className="font-ui" style={{ fontSize: 12, lineHeight: 1.35, color: '#b4bcc8' }}>
                      Пусто — выберите активный навык ниже
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {unlocked.length === 0 && budding.length === 0 && (
          <p style={{ color: '#cbbba0', fontSize: 14, lineHeight: 1.55 }}>
            Пока ни одно умение не пробудилось. Экспериментируйте в бою: наблюдайте за крысами, держите блок, исследуйте стены и глубины Источника жизни.
          </p>
        )}

        <div className="modal-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
          {unlocked.map(([id, prog]) => {
            const def = SKILLS[id];
            if (!def) return null;
            const modeMeta = getModeMeta(def.skillMode);
            const isWeaponBound = id === 'random_spirit_attack' || id === 'crimson_cleave';
            const isSlottable = !isWeaponBound && (def.skillMode === 'active' || def.skillMode === 'hybrid');
            const sourceCount =
              prog.status === 'unlocked'
                ? Object.keys(prog.masterySources ?? {}).filter((k) => !k.startsWith('__')).length
                : 0;
            return (
              <div
                key={id}
                style={{
                  padding: 12,
                  background: '#14121a',
                  border: `1px solid ${def.category === 'supreme' ? '#f5cc53' : isSlottable ? '#3c9aa0' : '#524b4c'}`,
                  borderRadius: 3,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <SkillIcon skillId={id} size={36} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                      <span className="font-display" style={{ fontSize: 16, color: def.category === 'supreme' ? '#f7d469' : '#fff4d0' }}>
                        {def.name}
                      </span>
                      <span className="font-ui" style={{ fontSize: 12, fontWeight: 600, color: prog.status === 'absorbed' ? '#e5a93c' : '#84f0e6', flexShrink: 0 }}>
                        {prog.status === 'absorbed' ? 'Интегрирован' : `${prog.mastery}%`}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      <span
                        className="font-ui"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: '2px 7px',
                          borderRadius: 2,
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
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: 2,
                            color: '#d6c8ad',
                            border: '1px solid #4a4550',
                            background: 'rgba(20, 18, 26, 0.85)',
                            cursor: 'help',
                          }}
                        >
                          Источников освоено: {sourceCount}
                        </span>
                      )}
                      {isSlottable && def.manaCost > 0 && (
                        <span className="font-ui" style={{ fontSize: 12, color: '#8cf2e8', fontWeight: 600 }}>
                          {def.manaCost} MP
                        </span>
                      )}
                      {isSlottable && def.cooldownTurns > 0 && (
                        <span className="font-ui" style={{ fontSize: 12, color: '#cbbba0' }}>
                          КД {def.cooldownTurns} х.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <p style={{ fontSize: 13, lineHeight: 1.48, color: '#d6c8ad', margin: 0 }}>{def.description}</p>

                {def.activeDescription && (
                  <div
                    className="font-ui"
                    style={{
                      fontSize: 12,
                      lineHeight: 1.42,
                      color: '#8cf2e8',
                      padding: '5px 8px',
                      background: 'rgba(27, 110, 120, 0.16)',
                      borderLeft: '2px solid #48c4d6',
                      borderRadius: 2,
                    }}
                  >
                    {def.activeDescription}
                  </div>
                )}

                {isSlottable && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 2 }}>
                    <span className="font-ui" style={{ fontSize: 12, color: '#cbbba0', marginRight: 2 }}>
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
                            padding: '3px 10px',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                            color: isEquippedHere ? '#fff4d0' : '#cbbba0',
                            borderColor: isEquippedHere ? '#f5cc53' : '#4f4a52',
                            background: isEquippedHere
                              ? 'linear-gradient(180deg, rgba(212,147,42,0.42) 0%, rgba(27,110,120,0.45) 100%)'
                              : '#1a1822',
                            boxShadow: isEquippedHere ? '0 0 8px rgba(245,204,83,0.35)' : undefined,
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
          })}

          {budding.map(([id, prog]) => {
            const def = SKILLS[id];
            if (!def) return null;
            return (
              <div key={id} style={{ padding: 12, background: 'rgba(13,17,26,0.78)', border: '1px dashed #3c9aa0', borderRadius: 3 }}>
                <div className="font-display" style={{ fontSize: 16, color: '#84f0e6' }}>
                  {def.buddingLabel} (???)
                </div>
                <p style={{ fontSize: 13, lineHeight: 1.48, color: '#c4bfb4', margin: '6px 0' }}>{def.buddingHint}</p>
                <div className="font-ui" style={{ fontSize: 12, color: '#a89d8a' }}>Прогресс ощущения: {prog.progress}/{def.unlockGoal}</div>
              </div>
            );
          })}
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

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div className="panel-system scroll-dark" style={{ padding: 16, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <span className="font-display" style={{ fontSize: 22, color: '#84f0e6' }}>
            {p.name} — Статус
          </span>
          <button className="btn-stone font-ui" onClick={() => setModal('none')} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 12, padding: 12, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <HeroPortraitCanvas
              appearance={p.appearance}
              size={64}
              borderColor="#594a38"
            />
            <div>
              <div className="font-display" style={{ fontSize: 20, color: '#fff4d0' }}>{p.name}</div>
              <div style={{ fontSize: 13, color: '#b8ab95' }}>
                {p.appearance.gender === 'female' ? 'Женский' : 'Мужской'} • {getOutfitLabel(p.appearance.outfit)} • Уровень {p.level} • {game.difficulty === 'true' ? 'Настоящая' : 'Обычная'}
              </div>
            </div>
          </div>
          <button
            className="btn-stone font-ui"
            onClick={() => setModal('character')}
            style={{ padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', borderColor: '#d4932a', color: '#f7d469' }}
          >
            Внешность
          </button>
        </div>

        <div className="modal-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13.5, lineHeight: 1.65 }}>
          <div style={{ background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2, padding: 12 }}>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#f7d469', marginBottom: 6 }}>ХАРАКТЕРИСТИКИ</div>
            <div>Уровень: {p.level} (Опыт {p.exp}/{p.expToNext})</div>
            <div>Здоровье: {p.hp}/{d.maxHp} • MP: {p.mp}/{d.maxMp}</div>
            <div>Сила (СИЛ): <span style={{ color: '#f7d469', fontWeight: 700 }}>{d.strength}</span></div>
            <div>Интеллект (ИНТ): <span style={{ color: '#84f0e6', fontWeight: 700 }}>{d.intelligence}</span></div>
            <div>Ловкость (ЛОВ): <span style={{ color: '#88c474', fontWeight: 700 }}>{d.agility}</span></div>
            <div>Атака: +{d.attackPower} • Защита: +{d.defense}</div>
            <div>Точность: {d.accuracy}% • Уклонение: {d.evasion}% • Обзор: {d.fovRadius}</div>
            <div>Сопр. магии: <span style={{ color: '#84f0e6', fontWeight: 700 }}>{getPlayerMagicResistPct(p)}%</span></div>
          </div>

          <div style={{ background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2, padding: 12 }}>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#84f0e6', marginBottom: 6 }}>ТЕНДЕНЦИЯ РОСТА ПРИ АПЕ</div>
            <p style={{ fontSize: 12.5, lineHeight: 1.45, color: '#b5a892', marginTop: 0 }}>
              Характеристики растут от действий, которые вы реально используете в бою:
            </p>
            <div>СИЛ (блок / тяжёлые удары): <strong>{Math.round((t.strActions / wSum) * 100)}%</strong></div>
            <div>ЛОВ (уклонения / лук / стрелы): <strong>{Math.round((t.agiActions / wSum) * 100)}%</strong></div>
            <div>ИНТ (наблюдение / осмотр / магия): <strong>{Math.round((t.intActions / wSum) * 100)}%</strong></div>
            <div style={{ marginTop: 8, fontSize: 12.5, color: '#d6c8ad' }}>
              Ментальная усталость: <strong>{Math.round(p.mentalFatigue)}%</strong> {p.mentalFatigue > 85 ? '(блокирует новые навыки!)' : ''}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 12, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2, padding: 12 }}>
          <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#f7d469', marginBottom: 6 }}>ТИТУЛЫ</div>
          {p.titles.length === 0 ? (
            <span style={{ color: '#a89d8a', fontSize: 13 }}>Пока нет титулов.</span>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {p.titles.map((id) => (
                <div key={id} style={{ padding: '5px 11px', border: '1px solid #d4932a', borderRadius: 2, fontSize: 13 }}>
                  <strong style={{ color: '#f7d469' }}>{TITLES[id]?.name}</strong> — <span style={{ color: '#cbbba0' }}>{TITLES[id]?.description}</span>
                </div>
              ))}
            </div>
          )}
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
    <ModalBackdrop onClose={() => setModal('none')}>
      <div
        className="panel-system"
        style={{ padding: 16, display: 'flex', flexDirection: 'column', maxHeight: '76vh', minHeight: 420 }}
        data-testid="community-chat-modal"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 10 }}>
            <span className="font-display" style={{ fontSize: 22, color: '#84f0e6' }}>
              Общий чат
            </span>
            <span className="font-ui" style={{ fontSize: 12.5, color: '#9e9382' }}>
              • День {game.community.day}
            </span>
            {statusMeta && (
              <span className="font-ui" style={{ fontSize: 12, color: statusMeta.color, fontWeight: 600 }}>
                • {statusMeta.label}
              </span>
            )}
          </div>
          <button className="btn-stone font-ui" onClick={() => setModal('none')} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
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
            background: '#0d0f16',
            border: '1px solid #2b3a44',
            borderRadius: 3,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            marginBottom: 10,
          }}
        >
          {messages.length === 0 ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                color: '#7c8291',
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
                    padding: '8px 12px',
                    background: isMine ? 'rgba(27, 110, 120, 0.24)' : 'rgba(30, 32, 44, 0.85)',
                    border: isMine ? '1px solid #3c9aa0' : '1px solid #384452',
                    borderRadius: 3,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 11.5, color: isMine ? '#84f0e6' : '#f0c674', marginBottom: 3 }}>
                    <strong>{m.author}</strong>
                    <span style={{ color: '#8d96a6' }}>{timeLabel}</span>
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.48, color: '#efe4cc', wordBreak: 'break-word' }}>{m.text}</div>
                </div>
              );
            })
          )}
        </div>

        {chatError && (
          <div className="font-ui" style={{ fontSize: 12.5, color: '#f0a268', marginBottom: 8 }}>
            {chatError}
          </div>
        )}

        {/* Input row */}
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
              padding: '9px 12px',
              background: '#14121a',
              border: '1px solid #3c9aa0',
              borderRadius: 3,
              color: '#fff4d0',
              fontSize: 14,
              outline: 'none',
            }}
          />
          <button
            className="btn-stone font-ui"
            data-testid="chat-send-btn"
            onClick={handleSend}
            disabled={!draft.trim() || sending}
            style={{
              padding: '9px 18px',
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
              borderColor: '#7cf0e4',
              background: '#1b6e78',
              color: '#fff4d0',
            }}
          >
            Отправить
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function DialogueModal({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  const data = getDialogueNodeFiltered(game);
  if (!data) return null;

  const assetsBase = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const portrait =
    data.npc.id === 'ainshar'
      ? `${assetsBase}assets/portraits/portrait_ainshar.png`
      : data.npc.id === 'lost_king_dwarf'
        ? `${assetsBase}assets/portraits/portrait_dwarf.png`
        : data.npc.id === 'captive_blacksmith'
          ? `${assetsBase}assets/portraits/portrait_blacksmith.png`
          : data.npc.id === 'lakiratas_altar'
            ? `${assetsBase}assets/tiles/altar_lakiratas.png`
            : data.npc.id === 'balthazar_altar'
              ? `${assetsBase}assets/tiles/altar_balthazar.png`
              : data.npc.id === 'balthazar_herald'
                ? `${assetsBase}assets/portraits/portrait_balthazar_herald.png`
                : `${assetsBase}assets/portraits/portrait_broken_man.png`;

  return (
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_DIALOGUE' })}>
      <div className="panel-stone scroll-dark" style={{ padding: 18, overflowY: 'auto' }}>
        <div style={{ display: 'flex', gap: 16 }}>
          {data.npc.id !== 'ancient_stele' && (
            <img
              src={portrait}
              alt={data.npc.name}
              className="pixelated"
              style={{
                width: 96,
                height: 96,
                border: `2px solid ${data.npc.id === 'lakiratas_altar' ? '#c93b3b' : '#d4932a'}`,
                background: '#14121a',
                flexShrink: 0,
              }}
            />
          )}
          <div style={{ flex: 1 }}>
            <div className="font-display" style={{ fontSize: 20, color: '#f7d469', marginBottom: 8 }}>
              {data.node.speaker} <span className="font-ui" style={{ fontSize: 13, fontWeight: 400, color: '#b8ab95' }}>• {data.npc.title}</span>
            </div>
            <p style={{ fontSize: 15, lineHeight: 1.6, color: '#f2e7d2', marginTop: 0 }}>{data.node.text}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 14 }}>
              {data.node.choices.map((c) => (
                <button
                  key={c.id}
                  data-testid={`dlg-${c.id}`}
                  className="btn-stone font-ui"
                  onClick={() => sendCommand({ type: 'DIALOGUE_CHOICE', choiceId: c.id })}
                  style={{ textAlign: 'left', padding: '9px 14px', fontSize: 14, cursor: 'pointer' }}
                >
                  ▸ {c.text}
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
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_SHOP' })}>
      <div className="panel-stone scroll-dark" style={{ padding: 16, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span className="font-display" style={{ fontSize: 22, color: '#f7d469' }}>
            Лавка Потерянного короля • <span className="font-ui" style={{ fontSize: 18 }}>{game.player.gold} G</span>
          </span>
          <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'CLOSE_SHOP' })} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Закрыть
          </button>
        </div>

        <div className="modal-grid-shop" style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16 }}>
          <div>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#84f0e6', marginBottom: 7 }}>КУПИТЬ</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {game.shopStock.filter((s) => s.count > 0).map((s) => {
                const def = ITEMS[s.itemId];
                if (!def) return null;
                return (
                  <div key={s.itemId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 10px', background: '#14121a', border: '1px solid #2f2c36', borderRadius: 2, fontSize: 13 }}>
                    <div>
                      <div style={{ color: '#efe4cc', fontWeight: 500 }}>{def.name} ({s.count} шт.)</div>
                      <div style={{ fontSize: 12, color: '#b5a892', marginTop: 2 }}>{def.description}</div>
                      {def.slot && renderEquipDelta(game.player, def.id)}
                    </div>
                    <button
                      className="btn-stone font-ui"
                      disabled={game.player.gold < s.price}
                      onClick={() => sendCommand({ type: 'SHOP_BUY', itemId: s.itemId, count: 1 })}
                      style={{ padding: '5px 10px', fontSize: 13, fontWeight: 700, cursor: 'pointer', flexShrink: 0, marginLeft: 10, color: '#f7d469' }}
                    >
                      {s.price} G
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#f7d469', marginBottom: 7 }}>ПРОДАТЬ ИЗ РЮКЗАКА</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {game.player.inventory.map((it, idx) => {
                if (!it) return null;
                const def = ITEMS[it.itemId];
                if (!def || def.sellPrice <= 0) return null;
                const price = computeItemSellPrice(it, 1);
                return (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 10px', background: '#14121a', border: '1px solid #2f2c36', borderRadius: 2, fontSize: 13 }}>
                    <span style={{ color: '#efe4cc' }}>{def.name} ×{it.count} {it.quality ? `(${it.quality}%)` : ''}</span>
                    <button
                      className="btn-stone font-ui"
                      onClick={() => sendCommand({ type: 'SHOP_SELL', slotIndex: idx, count: 1 })}
                      style={{ padding: '5px 10px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', color: '#88c474' }}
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
    </ModalBackdrop>
  );
}

export function ChroniclesModal() {
  const { chronicles, setModal } = useGameStore();
  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div className="panel-system scroll-dark" style={{ padding: 18, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <span className="font-display" style={{ fontSize: 24, color: '#f7d469' }}>
            Хроники Лабиринта
          </span>
          <button className="btn-stone font-ui" onClick={() => setModal('none')} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Закрыть
          </button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 16, textAlign: 'center' }}>
          <div style={{ padding: 10, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
            <div className="font-ui" style={{ fontSize: 22, fontWeight: 700, color: '#84f0e6' }}>{chronicles.totalAttempts}</div>
            <div style={{ fontSize: 12, color: '#b8ab95' }}>Всего попыток</div>
          </div>
          <div style={{ padding: 10, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
            <div className="font-ui" style={{ fontSize: 22, fontWeight: 700, color: '#ff8a82' }}>{chronicles.totalDeaths}</div>
            <div style={{ fontSize: 12, color: '#b8ab95' }}>Смертей</div>
          </div>
          <div style={{ padding: 10, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
            <div className="font-ui" style={{ fontSize: 22, fontWeight: 700, color: '#f7d469' }}>{chronicles.totalClears}</div>
            <div style={{ fontSize: 12, color: '#b8ab95' }}>Прохождений</div>
          </div>
          <div style={{ padding: 10, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
            <div className="font-ui" style={{ fontSize: 22, fontWeight: 700, color: '#84f0e6' }}>{chronicles.bestFloor1Turns ?? '—'}</div>
            <div style={{ fontSize: 12, color: '#b8ab95' }}>Рекорд ходов (1 эт.)</div>
          </div>
        </div>

        <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#84f0e6', marginBottom: 7 }}>
          ОТКРЫТЫЕ ЗА ВСЁ ВРЕМЯ НАВЫКИ ({chronicles.discoveredSkillIds.length})
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
          {chronicles.discoveredSkillIds.length === 0 ? (
            <span style={{ color: '#a89d8a', fontSize: 13 }}>Ещё не открыто ни одного навыка.</span>
          ) : (
            chronicles.discoveredSkillIds.map((id) => (
              <span key={id} style={{ padding: '3px 9px', background: '#14121a', border: '1px solid #3c9aa0', borderRadius: 2, fontSize: 12.5, color: '#efe4cc' }}>
                {SKILLS[id]?.name ?? id}
              </span>
            ))
          )}
        </div>

        <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#ff8a82', marginBottom: 7 }}>
          ЖУРНАЛ СМЕРТЕЙ
        </div>
        {chronicles.deathLog.length === 0 ? (
          <div style={{ color: '#a89d8a', fontSize: 13 }}>Пока никто не пал…</div>
        ) : (
          chronicles.deathLog.map((d, i) => (
            <div key={i} style={{ padding: '7px 10px', background: '#14121a', borderBottom: '1px solid #2c2933', fontSize: 13, color: '#efe4cc' }}>
              <strong style={{ color: '#ff948b' }}>#{d.attempt}</strong> ({d.difficulty === 'true' ? 'Настоящая' : 'Обычная'}) • Ход {d.turn} • {d.cause}
            </div>
          ))
        )}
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
          padding: '14px 16px',
          background: '#14121a',
          border: '1px solid #8c6a38',
          borderRadius: 3,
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
          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#f7d469' }}>
            Записать результат в лидерборд
          </span>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#84f0e6', fontVariantNumeric: 'tabular-nums' }}>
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
            padding: '8px 11px',
            background: '#0e0c13',
            border: '1px solid #594e43',
            borderRadius: 3,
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
              fontSize: 13,
              fontWeight: 700,
              cursor: !draft.trim() || submitting ? 'not-allowed' : 'pointer',
              borderColor: '#d4932a',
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
        padding: '9px 13px',
        background: '#14121a',
        border: '1px solid #3f3a44',
        borderRadius: 3,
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
        style={{ padding: '5px 11px', fontSize: 12, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}
      >
        Лидерборд
      </button>
    </div>
  );
}

export function LeaderboardModal() {
  const { leaderboard, leaderboardStatus, refreshLeaderboard, characterProfile, setModal } = useGameStore();
  const activeKey = normalizeLeaderboardKey(characterProfile.name);
  const rankColor = (idx: number) => (idx === 0 ? '#f7d469' : idx === 1 ? '#d2dae4' : idx === 2 ? '#cf8c54' : '#9e9382');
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
    <ModalBackdrop onClose={() => setModal('none')} zIndex={60}>
      <div
        className="panel-stone scroll-dark"
        data-testid="leaderboard-modal"
        style={{ padding: 18, maxWidth: 520, width: '100%', margin: '0 auto', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <span className="font-display" style={{ fontSize: 24, color: '#f7d469' }}>
              Лидерборд
            </span>
            {statusMeta && (
              <span className="font-ui" style={{ fontSize: 12, color: statusMeta.color, fontWeight: 600 }}>
                • {statusMeta.label}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {onlineMode && (
              <button
                className="btn-stone font-ui"
                onClick={() => void refreshLeaderboard()}
                disabled={leaderboardStatus === 'loading'}
                style={{ padding: '6px 10px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
              >
                Обновить
              </button>
            )}
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          </div>
        </div>

        {leaderboard.length === 0 ? (
          <div
            className="font-ui"
            style={{
              padding: '22px 16px',
              textAlign: 'center',
              background: '#14121a',
              border: '1px solid #2f2c36',
              borderRadius: 3,
              fontSize: 13.5,
              color: '#a89d8a',
            }}
          >
            В рейтинге пока нет записей. Завершите забег, чтобы попасть в таблицу.
          </div>
        ) : (
          <div style={{ border: '1px solid #3a343a', borderRadius: 3, overflow: 'hidden', background: '#14121a' }}>
            <div
              className="font-ui"
              style={{
                display: 'grid',
                gridTemplateColumns: '48px 1fr 112px',
                padding: '8px 12px',
                fontSize: 11.5,
                fontWeight: 700,
                letterSpacing: '0.06em',
                color: '#a89a84',
                borderBottom: '1px solid #2e2a34',
                background: 'rgba(255, 240, 210, 0.03)',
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
                    gridTemplateColumns: '48px 1fr 112px',
                    alignItems: 'center',
                    padding: '9px 12px',
                    fontSize: 13.5,
                    borderBottom: idx < leaderboard.length - 1 ? '1px solid #24212b' : 'none',
                    background: isMe ? 'rgba(212, 147, 42, 0.12)' : 'transparent',
                    color: isMe ? '#fff4d0' : '#e6dac2',
                  }}
                >
                  <span style={{ fontWeight: 700, color: rankColor(idx), fontVariantNumeric: 'tabular-nums' }}>
                    {idx + 1}
                  </span>
                  <span style={{ fontWeight: isMe ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {entry.name}
                  </span>
                  <span style={{ textAlign: 'right', fontWeight: 700, color: '#84f0e6', fontVariantNumeric: 'tabular-nums' }}>
                    {entry.maxFloor}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalBackdrop>
  );
}

export function DeathModal({ game }: { game: GameState }) {
  const { returnToTitle, startNewRun, rewindToFloorStart } = useGameStore();
  return (
    <ModalBackdrop>
      <div className="panel-stone scroll-dark" style={{ padding: 28, textAlign: 'center', borderColor: '#eb3b49', overflowY: 'auto' }}>
        <div className="font-display" style={{ fontSize: 36, color: '#ff6b6b', marginBottom: 10 }}>
          Вы погибли
        </div>
        <p style={{ color: '#f2e7d2', fontSize: 16 }}>{game.deathCause}</p>
        {TEMP_REWIND_ON_DEATH ? (
          <p style={{ color: '#cbbba0', fontSize: 13.5, lineHeight: 1.55 }}>
            Временный режим: при откате время вернётся к моменту входа на <strong>{game.floor}-й этаж</strong> со всеми навыками, характеристиками и предметами.
          </p>
        ) : (
          <>
            <p style={{ color: '#b5a892', fontSize: 13.5, lineHeight: 1.55 }}>
              Весь лут, статы и навыки этого забега сброшены. Опыт и открытые знания остались в вашей памяти и «Хрониках Лабиринта».
            </p>
            <EndRunLeaderboardSection game={game} />
          </>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center', marginTop: 20 }}>
          {TEMP_REWIND_ON_DEATH && (
            <button
              className="btn-stone font-ui"
              onClick={() => void rewindToFloorStart()}
              style={{ padding: '11px 22px', fontSize: 14, fontWeight: 700, cursor: 'pointer', borderColor: '#f5cc53', color: '#f7d469' }}
            >
              Откатить время к входу на {game.floor}-й этаж
            </button>
          )}
          <button className="btn-stone font-ui" onClick={() => void startNewRun(game.difficulty)} style={{ padding: '11px 22px', fontSize: 14, fontWeight: 700, cursor: 'pointer', borderColor: '#eb3b49' }}>
            Начать заново ({game.difficulty === 'true' ? 'Настоящая' : 'Обычная'})
          </button>
          <button className="btn-stone font-ui" onClick={() => void returnToTitle()} style={{ padding: '11px 22px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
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
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_CRAFT' })}>
      <div className="panel-stone scroll-dark" data-testid="blacksmith-craft-modal" style={{ padding: 18, maxWidth: 680, width: '100%', margin: '0 auto', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span className="font-display" style={{ fontSize: 22, color: '#f7d469' }}>
            Кузница у входа • <span className="font-ui" style={{ fontSize: 17 }}>{p.gold} G</span>
          </span>
          <button
            className="btn-stone font-ui"
            onClick={() => sendCommand({ type: 'CLOSE_CRAFT' })}
            style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>
        <div className="font-ui" style={{ fontSize: 13, color: '#c4b59d', marginBottom: 12 }}>
          Кузнец перековывает трофеи нижних и верхних ярусов в надёжное снаряжение.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {BLACKSMITH_RECIPES.map((recipe) => {
            const outDef = ITEMS[recipe.outputItemId];
            if (!outDef) return null;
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
                  gap: 12,
                  padding: '10px 12px',
                  background: '#14121a',
                  border: `1px solid ${canAfford ? '#8c6a38' : '#2f2c36'}`,
                  borderRadius: 3,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div className="font-ui" style={{ fontSize: 14, fontWeight: 700, color: canAfford ? '#fff4d0' : '#b8ab95' }}>
                    {outDef.name}{recipe.outputCount > 1 ? ` ×${recipe.outputCount}` : ''}
                  </div>
                  <div className="font-ui" style={{ fontSize: 12, color: '#b5a892', marginTop: 2 }}>
                    {outDef.description}
                  </div>
                  <div className="font-ui" style={{ fontSize: 12, marginTop: 5, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {recipe.ingredients.map((ing) => {
                      const have = countItem(ing.itemId);
                      const ok = have >= ing.count;
                      return (
                        <span key={ing.itemId} style={{ color: ok ? '#88c474' : '#d98a7c' }}>
                          {ITEMS[ing.itemId]?.name ?? ing.itemId}: {have}/{ing.count}
                        </span>
                      );
                    })}
                    {recipe.altIngredients && recipe.altIngredients.length > 0 && (
                      <span style={{ color: '#9c9282' }}>
                        или {recipe.altIngredients.map((ing) => `${ITEMS[ing.itemId]?.name ?? ing.itemId} (${countItem(ing.itemId)}/${ing.count})`).join(', ')}
                      </span>
                    )}
                    <span style={{ color: p.gold >= recipe.goldCost ? '#f7d469' : '#d98a7c' }}>
                      {recipe.goldCost} G
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-stone font-ui"
                  data-testid={`craft-${recipe.id}`}
                  disabled={!canAfford}
                  onClick={() => sendCommand({ type: 'CRAFT_RECIPE', recipeId: recipe.id })}
                  style={{
                    padding: '7px 14px',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: canAfford ? 'pointer' : 'not-allowed',
                    borderColor: canAfford ? '#f5cc53' : '#3a343a',
                    color: canAfford ? '#f7d469' : '#736a7a',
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

export function VictoryFloor1Modal({ game }: { game: GameState }) {
  const { returnToTitle, startNewRun } = useGameStore();
  const foundSkills = Object.entries(game.player.skills)
    .filter(([, s]) => s.status === 'unlocked' || s.status === 'absorbed')
    .map(([id]) => SKILLS[id]?.name ?? id);
  const floorLabel = `${game.floor}-й этаж пройден!`;

  return (
    <ModalBackdrop>
      <div className="panel-gold scroll-dark" style={{ padding: 26, textAlign: 'center', overflowY: 'auto' }}>
        <div className="font-display" style={{ fontSize: 34, color: '#f7d469', marginBottom: 8 }}>
          {floorLabel}
        </div>
        {game.floor >= 2 && (
          <p style={{ color: '#cbbba0', fontSize: 13.5, marginTop: 0 }}>
            Путь на {game.floor + 1}-й этаж пока запечатан. Ваши подвиги вписаны в Хроники.
          </p>
        )}
        <p style={{ color: '#f2e7d2', fontSize: 15 }}>
          Режим: <strong>{game.difficulty === 'true' ? 'Настоящая' : 'Обычная'}</strong> • Ходов: <strong>{game.turn}</strong> • Уровень: <strong>{game.player.level}</strong>
        </p>
        <div style={{ textAlign: 'left', background: '#14121a', border: '1px solid #d4932a', borderRadius: 2, padding: 14, margin: '14px 0', fontSize: 13.5, lineHeight: 1.55 }}>
          <div className="font-ui" style={{ fontWeight: 700, color: '#84f0e6', marginBottom: 6 }}>
            Открытые навыки в этом забеге ({foundSkills.length})
          </div>
          <div style={{ color: '#88c474' }}>
            {foundSkills.join(', ') || 'ни одного'}
          </div>
        </div>
        <EndRunLeaderboardSection game={game} />
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 18 }}>
          <button className="btn-stone font-ui" onClick={() => void startNewRun('true')} style={{ padding: '11px 22px', fontSize: 14, fontWeight: 700, cursor: 'pointer', borderColor: '#f5cc53' }}>
            Новый забег (идеальный маршрут)
          </button>
          <button className="btn-stone font-ui" onClick={() => void returnToTitle()} style={{ padding: '11px 22px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
            Главное меню
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function HelpModal() {
  const { setModal, hideStartGuide, setHideStartGuide } = useGameStore();
  const cardStyle: React.CSSProperties = {
    background: '#14121a',
    border: '1px solid #3f3a44',
    borderRadius: 3,
    padding: '12px 14px',
    fontSize: 13.5,
    lineHeight: 1.55,
    color: '#efe4cc',
  };
  const cardTitleStyle: React.CSSProperties = {
    fontSize: 13,
    fontWeight: 700,
    letterSpacing: '0.03em',
    color: '#f7d469',
    marginBottom: 6,
  };
  const keyStyle: React.CSSProperties = {
    color: '#f7d469',
    fontWeight: 700,
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div
        className="panel-stone"
        style={{
          display: 'flex',
          flexDirection: 'column',
          maxHeight: 'min(88vh, 720px)',
          overflow: 'hidden',
          padding: 0,
          maxWidth: 740,
          width: '100%',
          margin: '0 auto',
        }}
        data-testid="help-modal"
      >
        {/* Pinned Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            padding: '18px 22px 12px',
            flexShrink: 0,
          }}
        >
          <div>
            <div className="font-display" style={{ fontSize: 24, color: '#f7d469', lineHeight: 1.15 }}>
              Как играть
            </div>
            <div className="font-ui" style={{ fontSize: 12.5, color: '#b5a892', marginTop: 3 }}>
              Базовое управление — можно открыть в любой момент клавишей <strong style={{ color: '#f7d469' }}>[H]</strong>
            </div>
          </div>
          <button
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}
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
            padding: '0 22px 14px',
          }}
        >
          <div className="help-modal-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>1. Движение и шаги</div>
              <div><span style={keyStyle}>WASD / Стрелки / Клик по клетке</span> — ходить по карте.</div>
              <div><span style={keyStyle}>Пробел</span> — пропустить ход на месте.</div>
              <div style={{ color: '#cbbba0', marginTop: 4 }}>Игра пошаговая: пока вы не сделали ход, враги ждут.</div>
            </div>

            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>2. Общение, ловушки и предметы</div>
              <div><span style={keyStyle}>Шагните прямо</span> в персонажа, сундук или подозрительную стену — либо подойдите рядом и нажмите <span style={keyStyle}>E</span>.</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>Обезвреживание ловушек:</span> подойдите к ловушке и нажмите <span style={keyStyle}>[E]</span> (тратит время, навык ускоряет снятие).</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>Подобрать лут:</span> встаньте на мешочек и нажмите <span style={keyStyle}>E</span>.</div>
            </div>

            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>3. Как сражаться</div>
              <div><span style={keyStyle}>Ближний бой:</span> шагните прямо в клетку с врагом.</div>
              <div style={{ marginTop: 4 }}><span style={{ color: '#ff8a82', fontWeight: 700 }}>Красные клетки [!] / пунктирные линии</span> — предупреждения о замахе врага или линии выстрела (<strong style={{ color: '#fff4d0' }}>уйдите в сторону</strong> или нажмите <span style={keyStyle}>[B]</span> Блок).</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>F</span> — наблюдать • <span style={keyStyle}>Q</span> — сменить оружие • <span style={keyStyle}>1–3</span> — активные навыки (<span style={keyStyle}>[K]</span>).</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>Навык оружия:</span> кнопка <span style={keyStyle}>[R]</span> (когда экипировано оружие с особым навыком).</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>Лук / магия / бросок:</span> выберите действие внизу (или в рюкзаке) и кликните по цели.</div>
            </div>

            <div style={cardStyle}>
              <div className="font-ui" style={cardTitleStyle}>4. Лечение и меню</div>
              <div><span style={keyStyle}>Рюкзак [I]:</span> надеть вещи, поесть, перевязать рану, выпить зелье. Любой лишний предмет можно <strong style={{ color: '#ff9ca3' }}>уничтожить</strong> в карточке предмета.</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>K</span> — Навыки • <span style={keyStyle}>C</span> — Статус • <span style={keyStyle}>N</span> — Чат • <span style={keyStyle}>Esc</span> — закрыть окно.</div>
              <div style={{ color: '#cbbba0', marginTop: 4 }}>Если часть тела на силуэте сверху пожелтела или покраснела — откройте <span style={keyStyle}>I</span> и полечитесь. В безопасных местах кнопка <strong style={{ color: '#e2d7fc' }}>«Отдых»</strong> снимает усталость.</div>
            </div>
          </div>

          <div
            className="font-ui"
            style={{
              marginTop: 12,
              padding: '9px 12px',
              background: 'rgba(27, 110, 120, 0.2)',
              border: '1px solid #3c9aa0',
              borderRadius: 3,
              fontSize: 13,
              color: '#d8f5f2',
            }}
          >
            <strong style={{ color: '#84f0e6' }}>С чего начать:</strong> подойдите к Сломанному человеку у пещеры на севере деревни и поговорите с ним — он выдаст стартовое снаряжение.
          </div>
        </div>

        {/* Pinned Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '12px 22px 18px',
            borderTop: '1px solid #3f3a44',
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
            className="btn-stone font-ui"
            data-testid="btn-close-guide"
            onClick={() => setModal('none')}
            style={{
              padding: '9px 22px',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              background: '#1b6e78',
              borderColor: '#7cf0e4',
              color: '#fff4d0',
            }}
          >
            Понятно, в путь!
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
