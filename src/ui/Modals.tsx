import { useEffect, useRef, useState } from 'react';
import { ITEMS } from '../content/items.ts';
import { DORMANT_FLOOR1_SKILL_IDS, SKILLS, TITLES } from '../content/skills.ts';
import { BODY_ZONE_LABELS, BODY_ZONES, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, EQUIP_SLOT_LABELS, EQUIP_SLOTS_ALL } from '../core/combat/stats.ts';
import { getDialogueNodeFiltered } from '../core/engine/engine.ts';
import { assets } from '../render/assets.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import { SkillIcon } from './SkillIcon.tsx';
import type { EquipmentSlot, GameState } from '../core/types/index.ts';

function FiligreeDivider({
  accent = '#9a7f56',
  lineColor = 'rgba(110, 90, 62, 0.45)',
  width = '78%',
  maxWidth = 460,
  marginTop = 10,
  marginBottom = 0,
}: {
  accent?: string;
  lineColor?: string;
  width?: string;
  maxWidth?: number;
  marginTop?: number;
  marginBottom?: number;
}) {
  return (
    <div
      className="filigree-divider"
      style={{
        width,
        maxWidth,
        height: 1,
        margin: `${marginTop}px auto ${marginBottom}px`,
        position: 'relative',
        background: `linear-gradient(90deg, transparent 0%, ${lineColor} 20%, ${accent} 50%, ${lineColor} 80%, transparent 100%)`,
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%) rotate(45deg)',
          width: 6,
          height: 6,
          background: accent,
          border: '1px solid #1b1610',
          boxShadow: `0 0 6px ${accent}66`,
        }}
      />
    </div>
  );
}

function ModalBackdrop({
  children,
  onClose,
  glow = 'gold',
  maxWidth = 880,
}: {
  children: React.ReactNode;
  onClose?: () => void;
  glow?: 'cyan' | 'gold' | 'crimson';
  maxWidth?: number;
}) {
  const glowCls = glow === 'gold' ? 'sys-glow-gold' : glow === 'crimson' ? 'sys-glow-crimson' : 'sys-glow-cyan';
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background:
          'radial-gradient(ellipse at 50% 42%, rgba(16, 13, 11, 0.78) 0%, rgba(4, 4, 6, 0.94) 100%)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={glowCls}
        style={{
          maxWidth,
          width: '100%',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </div>
    </div>
  );
}

function ModalHeader({
  eyebrow,
  title,
  titleColor = '#dfd7c8',
  right,
  onClose,
  accentColor = '#9a7f56',
}: {
  eyebrow: string;
  title: React.ReactNode;
  titleColor?: string;
  right?: React.ReactNode;
  onClose?: () => void;
  accentColor?: string;
}) {
  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        padding: '16px 56px 13px',
        background: `radial-gradient(ellipse at 50% 0%, ${accentColor}22 0%, ${accentColor}06 55%, transparent 100%)`,
        flexShrink: 0,
      }}
    >
      <div
        className="sys-eyebrow"
        style={{ color: accentColor, marginBottom: 4, justifyContent: 'center' }}
      >
        <span style={{ fontSize: 7 }}>◆</span> [ {eyebrow} ] <span style={{ fontSize: 7 }}>◆</span>
      </div>
      <div
        className="font-display"
        style={{
          fontSize: 22,
          color: titleColor,
          textTransform: 'uppercase',
          letterSpacing: '0.09em',
          lineHeight: 1.16,
          textShadow: `0 2px 14px rgba(0, 0, 0, 0.96), 0 0 14px ${accentColor}2a`,
        }}
      >
        {title}
      </div>
      <FiligreeDivider accent="#8c724c" lineColor={`${accentColor}58`} width="82%" maxWidth={520} marginTop={10} />

      {right ? (
        <div style={{ position: 'absolute', top: 14, right: 16 }}>{right}</div>
      ) : onClose ? (
        <button
          className="btn-stone font-ui"
          onClick={onClose}
          aria-label="Закрыть"
          title="Закрыть [Esc]"
          style={{
            position: 'absolute',
            top: 14,
            right: 16,
            width: 34,
            height: 34,
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 15,
            fontWeight: 700,
            cursor: 'pointer',
            color: '#d8d0c0',
          }}
        >
          ✕
        </button>
      ) : null}
    </div>
  );
}

const LEFT_PAPER_DOLL_SLOTS: readonly EquipmentSlot[] = ['mainHand', 'wristGuard', 'gloves', 'ring1'];
const RIGHT_PAPER_DOLL_SLOTS: readonly EquipmentSlot[] = ['offHand', 'armor', 'beltQuick', 'ring2'];

const SLOT_SHORT_LABELS: Record<EquipmentSlot, string> = {
  mainHand: 'Осн. рука',
  offHand: 'Втор. рука',
  beltQuick: 'Пояс',
  armor: 'Броня',
  wristGuard: 'Наруч',
  gloves: 'Перчатки',
  ring1: 'Кольцо I',
  ring2: 'Кольцо II',
};

const SLOT_GLYPHS: Record<EquipmentSlot, string> = {
  mainHand: '⚔',
  offHand: '⛨',
  beltQuick: '◈',
  armor: '❖',
  wristGuard: '⛉',
  gloves: '✦',
  ring1: '◎',
  ring2: '◎',
};

function PaperDollSlotCard({
  slot,
  game,
  align,
}: {
  slot: EquipmentSlot;
  game: GameState;
  align: 'left' | 'right';
}) {
  const { sendCommand } = useGameStore();
  const it = game.player.equipment[slot];
  const def = it ? ITEMS[it.itemId] : null;
  const fullLabel = EQUIP_SLOT_LABELS[slot];
  const shortLabel = SLOT_SHORT_LABELS[slot];
  const glyph = SLOT_GLYPHS[slot];

  const statBits: string[] = [];
  if (def?.attackBonus) statBits.push(`+${def.attackBonus} АТК`);
  if (def?.defenseBonus) statBits.push(`+${def.defenseBonus} ЗАЩ`);
  if (def?.hpBonus) statBits.push(`+${def.hpBonus} HP`);

  const tooltip = def
    ? `${fullLabel}: ${def.name}\n${def.description}${statBits.length ? `\n${statBits.join(' • ')}` : ''}\nНажмите, чтобы снять`
    : `${fullLabel}: Пусто`;

  const isRight = align === 'right';

  return (
    <button
      type="button"
      disabled={!def}
      onClick={() => def && sendCommand({ type: 'UNEQUIP_ITEM', slot })}
      title={tooltip}
      style={{
        position: 'relative',
        width: '100%',
        minHeight: 62,
        padding: '7px 9px',
        textAlign: isRight ? 'right' : 'left',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 2,
        cursor: def ? 'pointer' : 'default',
        borderRadius: 6,
        border: def
          ? '1px solid rgba(140, 114, 76, 0.68)'
          : '1px dashed rgba(110, 90, 62, 0.28)',
        background: def
          ? 'linear-gradient(160deg, rgba(44, 34, 24, 0.56) 0%, rgba(12, 12, 16, 0.96) 62%, #050507 100%)'
          : 'linear-gradient(180deg, rgba(7, 7, 10, 0.92) 0%, #050507 100%)',
        boxShadow: def
          ? 'inset 0 1px 0 rgba(176, 149, 107, 0.20), 0 4px 14px rgba(0, 0, 0, 0.68), 0 0 8px rgba(110, 90, 62, 0.10)'
          : 'inset 0 2px 6px rgba(0, 0, 0, 0.80)',
        transition: 'border-color 140ms ease, filter 140ms ease, transform 90ms ease',
      }}
      onMouseEnter={(e) => {
        if (def) {
          e.currentTarget.style.borderColor = '#a82430';
          e.currentTarget.style.filter = 'brightness(1.12)';
        }
      }}
      onMouseLeave={(e) => {
        if (def) {
          e.currentTarget.style.borderColor = 'rgba(140, 114, 76, 0.68)';
          e.currentTarget.style.filter = 'none';
        }
      }}
    >
      {/* Connector tick toward the central portrait medallion */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '50%',
          [isRight ? 'left' : 'right']: -10,
          width: 10,
          height: 1,
          background: def ? 'rgba(140, 114, 76, 0.56)' : 'rgba(110, 90, 62, 0.20)',
          pointerEvents: 'none',
        }}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: isRight ? 'flex-end' : 'space-between',
          flexDirection: isRight ? 'row-reverse' : 'row',
          gap: 5,
        }}
      >
        <span
          className="font-ui"
          style={{
            fontSize: 9.5,
            fontWeight: 700,
            letterSpacing: '0.09em',
            textTransform: 'uppercase',
            color: def ? '#9a7f56' : '#63594b',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <span style={{ opacity: def ? 0.9 : 0.5, marginRight: isRight ? 0 : 4, marginLeft: isRight ? 4 : 0 }}>
            {isRight ? '' : glyph}
          </span>
          {shortLabel}
          <span style={{ opacity: def ? 0.9 : 0.5, marginLeft: isRight ? 4 : 0 }}>
            {isRight ? glyph : ''}
          </span>
        </span>
        {def && (
          <span
            aria-hidden="true"
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              color: '#9a7f56',
              opacity: 0.78,
              lineHeight: 1,
              marginRight: isRight ? 'auto' : 0,
            }}
          >
            ✕
          </span>
        )}
      </div>

      <div
        className="font-ui"
        style={{
          fontSize: 12,
          fontWeight: def ? 600 : 400,
          color: def ? '#d8d0c0' : '#4a4338',
          lineHeight: 1.2,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {def ? def.name : 'Пусто'}
      </div>

      {statBits.length > 0 && (
        <div
          className="font-ui"
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            color: '#b0956b',
            letterSpacing: '0.02em',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {statBits.join(' • ')}
        </div>
      )}
    </button>
  );
}

export function InventoryModal({ game }: { game: GameState }) {
  const { sendCommand, setModal, setTargetingMode } = useGameStore();
  const p = game.player;
  const d = computeDerivedStats(p);
  const equippedCount = EQUIP_SLOTS_ALL.filter((s) => Boolean(p.equipment[s])).length;

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={960}>
      <div
        className="panel-system grimoire-panel"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow={`СИСТЕМА • СНАРЯЖЕНИЕ (${equippedCount}/${EQUIP_SLOTS_ALL.length})`}
          title="Рюкзак и экипировка"
          onClose={() => setModal('none')}
        />

        <div
          className="scroll-dark"
          style={{ padding: '14px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1.14fr 1.36fr', gap: 18, alignItems: 'start' }}>
            {/* Left: Symmetrical Dark-Fantasy Paper-Doll + Summary Ribbon */}
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <span className="sys-eyebrow">Кукла снаряжения</span>
                <span className="font-ui" style={{ fontSize: 11, color: '#7d7261' }}>
                  Клик по слоту — снять
                </span>
              </div>

              <div
                className="sys-card"
                style={{
                  position: 'relative',
                  padding: '16px 12px 14px',
                  borderColor: 'rgba(110, 90, 62, 0.44)',
                  background:
                    'radial-gradient(ellipse at 50% 48%, rgba(140, 114, 76, 0.12) 0%, rgba(11, 11, 15, 0.96) 56%, #050507 100%)',
                  boxShadow:
                    'inset 0 0 0 1px rgba(110, 90, 62, 0.18), inset 0 1px 0 rgba(176, 149, 107, 0.12), 0 8px 24px rgba(0,0,0,0.68)',
                }}
              >
                {/* 4 Left • 104×104 Center Medallion • 4 Right */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) 120px minmax(0, 1fr)',
                    gap: 10,
                    alignItems: 'center',
                  }}
                >
                  {/* Left 4 slots */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                    {LEFT_PAPER_DOLL_SLOTS.map((slot) => (
                      <PaperDollSlotCard key={slot} slot={slot} game={game} align="left" />
                    ))}
                  </div>

                  {/* Center Hero Medallion on subtle radial tarnished-copper halo */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 10,
                      position: 'relative',
                    }}
                  >
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: '44%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        width: 152,
                        height: 152,
                        borderRadius: '50%',
                        background:
                          'radial-gradient(circle, rgba(140, 114, 76, 0.18) 0%, rgba(70, 59, 45, 0.08) 46%, transparent 72%)',
                        pointerEvents: 'none',
                      }}
                    />

                    {/* Engraved outer ring */}
                    <div
                      className="medallion-ring"
                      style={{
                        position: 'relative',
                        width: 104,
                        height: 104,
                        padding: 4,
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background:
                          'conic-gradient(from 25deg, #8c724c, #594935, #231f1a, #6e5a3e, #9a7f56, #3d3326, #8c724c)',
                        boxShadow:
                          '0 10px 26px rgba(0, 0, 0, 0.90), 0 0 14px rgba(110, 90, 62, 0.20), inset 0 0 4px rgba(0, 0, 0, 0.85)',
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          borderRadius: '50%',
                          padding: 2,
                          background: '#050507',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                        }}
                      >
                        <HeroPortraitCanvas
                          appearance={p.appearance}
                          size={92}
                          shape="circle"
                          borderColor="#2d261d"
                        />
                      </div>
                    </div>

                    <div style={{ textAlign: 'center', position: 'relative', maxWidth: '100%' }}>
                      <div
                        className="font-display"
                        style={{
                          fontSize: 12.5,
                          color: '#d8d0c0',
                          letterSpacing: '0.06em',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {p.name}
                      </div>
                      <div
                        className="font-ui"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: '#9a7f56',
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          marginTop: 1,
                        }}
                      >
                        Ур. {p.level}
                      </div>
                    </div>
                  </div>

                  {/* Right 4 slots */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                    {RIGHT_PAPER_DOLL_SLOTS.map((slot) => (
                      <PaperDollSlotCard key={slot} slot={slot} game={game} align="right" />
                    ))}
                  </div>
                </div>
              </div>

              {/* Derived ATK / DEF Summary Ribbon */}
              <div
                style={{
                  marginTop: 10,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: 6,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid rgba(110, 90, 62, 0.44)',
                  background:
                    'linear-gradient(180deg, rgba(28, 23, 18, 0.62) 0%, rgba(6, 7, 10, 0.96) 100%)',
                  textAlign: 'center',
                }}
              >
                <div>
                  <div className="font-ui" style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8a8070' }}>
                    Атака
                  </div>
                  <div className="font-display" style={{ fontSize: 16, color: '#c9b796' }}>
                    +{d.attackPower}
                  </div>
                </div>
                <div style={{ borderLeft: '1px solid rgba(110,90,62,0.25)' }}>
                  <div className="font-ui" style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8a8070' }}>
                    Защита
                  </div>
                  <div className="font-display" style={{ fontSize: 16, color: '#6d9aa8' }}>
                    +{d.defense}
                  </div>
                </div>
                <div style={{ borderLeft: '1px solid rgba(110,90,62,0.25)' }}>
                  <div className="font-ui" style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8a8070' }}>
                    Макс. HP
                  </div>
                  <div className="font-display" style={{ fontSize: 16, color: '#c96f78' }}>
                    {d.maxHp}
                  </div>
                </div>
                <div style={{ borderLeft: '1px solid rgba(110,90,62,0.25)' }}>
                  <div className="font-ui" style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8a8070' }}>
                    Уклон.
                  </div>
                  <div className="font-display" style={{ fontSize: 16, color: '#6d9470' }}>
                    {d.evasion}%
                  </div>
                </div>
              </div>

              {/* Attack breakdown */}
              <div
                className="panel-system"
                style={{ marginTop: 9, padding: '9px 12px', fontSize: 12 }}
              >
                <div
                  className="font-ui"
                  style={{
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: d.iyrakActive ? '#d8d0c0' : '#9a7f56',
                    marginBottom: 4,
                  }}
                >
                  Расчёт атаки: {d.attackPower} {d.iyrakActive ? '(Айрак активен!)' : ''}
                </div>
                {d.attackBreakdown.map((part, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#9c9282', marginBottom: 2 }}>
                    <span>{part.source}</span>
                    <span style={{ color: '#c9b796', fontWeight: 700 }}>+{part.bonus}</span>
                  </div>
                ))}
                {!d.iyrakActive && (
                  <div style={{ fontSize: 11, color: '#6e6557', marginTop: 4 }}>
                    Без Техники Айрак учитывается только активное оружие.
                  </div>
                )}
              </div>
            </div>

            {/* Right: 20 inventory slots + 6-zone anatomy */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span className="sys-eyebrow">Инвентарь (20 слотов · стак до 20)</span>
                <span
                  className="font-ui"
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: '#b0956b',
                    padding: '2px 10px',
                    borderRadius: 4,
                    border: '1px solid rgba(110, 90, 62, 0.44)',
                    background: 'rgba(110, 90, 62, 0.12)',
                  }}
                >
                  ◆ {p.gold} G
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                {p.inventory.map((it, idx) => {
                  const def = it ? ITEMS[it.itemId] : null;
                  return (
                    <div
                      key={idx}
                      className="sys-card"
                      title={
                        def
                          ? `${def.name}\n${def.description}${it?.quality ? `\nКачество: ${it.quality}%` : ''}${it?.spoiled ? '\nИСПОРЧЕНО!' : ''}`
                          : 'Пустой слот'
                      }
                      style={{
                        minHeight: 88,
                        borderColor: it?.spoiled
                          ? '#a82430'
                          : def
                            ? 'rgba(110, 90, 62, 0.50)'
                            : 'rgba(70, 59, 45, 0.22)',
                        background: def
                          ? 'linear-gradient(180deg, rgba(20, 18, 17, 0.94) 0%, #06070a 100%)'
                          : 'rgba(5, 5, 7, 0.80)',
                        padding: '7px 8px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        fontSize: 12,
                      }}
                    >
                      {def && it ? (
                        <>
                          <div
                            style={{
                              color: it.spoiled ? '#c96f78' : '#d8d0c0',
                              fontWeight: 600,
                              fontSize: 11.5,
                              lineHeight: 1.24,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {def.name}
                          </div>
                          <div style={{ color: '#8a8070', fontSize: 10.5, fontWeight: 600 }}>
                            ×{it.count} {it.quality !== undefined ? `· ${it.quality}%` : ''}
                          </div>
                          <div style={{ display: 'flex', gap: 4, marginTop: 3 }}>
                            {def.slot && (
                              <button
                                className="btn-stone font-ui"
                                onClick={() => sendCommand({ type: 'EQUIP_ITEM', slotIndex: idx })}
                                style={{
                                  flex: 1,
                                  fontSize: 10.5,
                                  padding: '3px 4px',
                                  cursor: 'pointer',
                                  color: '#d8d0c0',
                                  borderColor: 'rgba(140, 114, 76, 0.52)',
                                }}
                              >
                                Надеть
                              </button>
                            )}
                            {(def.category === 'consumable' || def.category === 'food' || def.category === 'medical') && (
                              <button
                                className="btn-stone font-ui"
                                onClick={() => sendCommand({ type: 'USE_ITEM', slotIndex: idx })}
                                style={{
                                  flex: 1,
                                  fontSize: 10.5,
                                  padding: '3px 4px',
                                  cursor: 'pointer',
                                  color: '#7faab8',
                                  borderColor: 'rgba(50, 92, 110, 0.62)',
                                }}
                              >
                                Исп.
                              </button>
                            )}
                            {def.category === 'throwable' && (
                              <button
                                className="btn-stone font-ui"
                                onClick={() => {
                                  setModal('none');
                                  setTargetingMode({ kind: 'throw', slotIndex: idx });
                                }}
                                style={{
                                  flex: 1,
                                  fontSize: 10.5,
                                  padding: '3px 4px',
                                  cursor: 'pointer',
                                  color: '#c9b796',
                                  borderColor: 'rgba(140, 114, 76, 0.52)',
                                }}
                              >
                                Бросок
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <div
                          style={{
                            flex: 1,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#342e27',
                            fontSize: 10,
                          }}
                        >
                          ·
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 6-Zone Detailed Anatomy */}
              <div className="sys-card" style={{ marginTop: 12, padding: '10px 12px' }}>
                <div className="sys-eyebrow" style={{ color: '#d8d0c0', marginBottom: 7 }}>
                  Состояние частей тела
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, fontSize: 11.5 }}>
                  {BODY_ZONES.map((z) => {
                    const zs = p.anatomy[z];
                    const sev = getZoneSeverity(zs.integrity);
                    const col =
                      sev === 'severe'
                        ? '#c96f78'
                        : sev === 'moderate'
                          ? '#b86842'
                          : sev === 'mild'
                            ? '#b08646'
                            : '#6d9470';
                    return (
                      <div
                        key={z}
                        style={{
                          padding: '5px 8px',
                          border: `1px solid ${col}88`,
                          clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                          color: col,
                          fontWeight: 600,
                          background: 'rgba(5, 5, 7, 0.94)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span>{BODY_ZONE_LABELS[z]}</span>
                        <span>{zs.integrity}%{zs.bleeding > 0 ? ' 🩸' : ''}</span>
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

  const getModeMeta = (mode: 'passive' | 'active' | 'hybrid') => {
    if (mode === 'active') {
      return {
        label: 'Активный',
        color: '#6d9aa8',
        border: '#325c6e',
        bg: 'rgba(25, 50, 64, 0.36)',
      };
    }
    if (mode === 'hybrid') {
      return {
        label: 'Пассивный + Активный',
        color: '#c9b796',
        border: '#8c724c',
        bg: 'rgba(110, 90, 62, 0.22)',
      };
    }
    return {
      label: 'Пассивный',
      color: '#6d9470',
      border: '#3c5c3e',
      bg: 'rgba(32, 54, 34, 0.36)',
    };
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div
        className="panel-system grimoire-panel"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow={`СИСТЕМА • НАВЫКИ (${unlocked.length} ОТКРЫТО)`}
          title="Навыки и зачатки"
          titleColor="#dfd7c8"
          onClose={() => setModal('none')}
        />

        <div
          className="scroll-dark"
          style={{ padding: '14px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          {/* Equipped Active Bar Strip */}
          <div
            className="sys-card"
            style={{
              marginBottom: 14,
              padding: '12px 14px',
              borderColor: 'rgba(110, 90, 62, 0.54)',
              background:
                'radial-gradient(ellipse at 50% 0%, rgba(140, 114, 76, 0.09) 0%, rgba(6, 7, 10, 0.96) 80%)',
            }}
          >
            <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
              Активная панель (макс. 3 слота)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 9 }}>
              {([0, 1, 2] as const).map((slotIndex) => {
                const slotSkillId = equippedSlots[slotIndex];
                const slotDef = slotSkillId ? SKILLS[slotSkillId] : null;
                return (
                  <div
                    key={slotIndex}
                    style={{
                      minHeight: 56,
                      padding: '7px 10px',
                      clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
                      background: slotDef ? 'rgba(12, 11, 11, 0.98)' : 'rgba(5, 5, 7, 0.84)',
                      border: slotDef ? '1px solid #8c724c' : '1px dashed rgba(110, 90, 62, 0.34)',
                      boxShadow: slotDef ? 'inset 0 1px 0 rgba(176, 149, 107, 0.16)' : 'inset 0 2px 6px rgba(0,0,0,0.75)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                    }}
                  >
                    <span
                      className="sys-num-badge"
                      style={{
                        background: slotDef ? 'linear-gradient(180deg, #6e5a3e, #3b2f21)' : 'rgba(110,90,62,0.16)',
                        color: slotDef ? '#d8d0c0' : '#8a8070',
                        borderColor: slotDef ? 'rgba(154,127,86,0.52)' : 'rgba(110,90,62,0.32)',
                      }}
                    >
                      0{slotIndex + 1}
                    </span>
                    {slotDef && slotSkillId ? (
                      <>
                        <SkillIcon skillId={slotSkillId} size={32} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            className="font-display"
                            style={{
                              fontSize: 12.5,
                              color: '#d8d0c0',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              letterSpacing: '0.03em',
                            }}
                          >
                            {slotDef.name}
                          </div>
                          {slotDef.manaCost > 0 && (
                            <div className="font-ui" style={{ fontSize: 11, fontWeight: 700, color: '#6d9aa8' }}>
                              {slotDef.manaCost} MP
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn-stone font-ui"
                          onClick={() => sendCommand({ type: 'SET_ACTIVE_SKILL_SLOT', slotIndex, skillId: null })}
                          style={{
                            padding: '3px 8px',
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                            flexShrink: 0,
                            color: '#c96f78',
                            borderColor: 'rgba(168,36,48,0.56)',
                          }}
                        >
                          Снять
                        </button>
                      </>
                    ) : (
                      <span className="font-ui" style={{ fontSize: 11.5, lineHeight: 1.3, color: '#63594b' }}>
                        Пусто — выберите ниже
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {unlocked.length === 0 && budding.length === 0 && (
            <p style={{ color: '#9c9282', fontSize: 14, lineHeight: 1.55, textAlign: 'center', padding: '18px 8px' }}>
              Пока ни одно умение не пробудилось. Экспериментируйте в бою: наблюдайте за врагами, держите блок, исследуйте стены и глубины Источника жизни.
            </p>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
            {unlocked.map(([id, prog]) => {
              const def = SKILLS[id];
              if (!def) return null;
              const modeMeta = getModeMeta(def.skillMode);
              const isSlottable = def.skillMode === 'active' || def.skillMode === 'hybrid';
              return (
                <div
                  key={id}
                  className="sys-card"
                  style={{
                    padding: 13,
                    borderColor:
                      def.category === 'supreme'
                        ? '#a82430'
                        : isSlottable
                          ? 'rgba(50,92,110,0.68)'
                          : 'rgba(110,90,62,0.30)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <SkillIcon skillId={id} size={38} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                        <span className="font-display" style={{ fontSize: 14.5, color: def.category === 'supreme' ? '#c9b796' : '#d8d0c0', letterSpacing: '0.03em' }}>
                          {def.name}
                        </span>
                        <span className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, color: prog.status === 'absorbed' ? '#c9b796' : '#9a7f56', flexShrink: 0 }}>
                          {prog.status === 'absorbed' ? 'Интегрирован' : `${prog.mastery}%`}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                        <span
                          className="font-ui"
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            letterSpacing: '0.05em',
                            textTransform: 'uppercase',
                            padding: '1px 7px',
                            color: modeMeta.color,
                            border: `1px solid ${modeMeta.border}`,
                            background: modeMeta.bg,
                            clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                          }}
                        >
                          {modeMeta.label}
                        </span>
                        {isSlottable && def.manaCost > 0 && (
                          <span className="font-ui" style={{ fontSize: 11, color: '#6d9aa8', fontWeight: 700 }}>
                            {def.manaCost} MP
                          </span>
                        )}
                        {isSlottable && def.cooldownTurns > 0 && (
                          <span className="font-ui" style={{ fontSize: 11, color: '#756c5e' }}>
                            КД {def.cooldownTurns} х.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p style={{ fontSize: 12.5, lineHeight: 1.5, color: '#9c9282', margin: 0 }}>{def.description}</p>

                  {def.activeDescription && (
                    <div
                      className="font-ui"
                      style={{
                        fontSize: 12,
                        lineHeight: 1.44,
                        color: '#adc8d0',
                        padding: '5px 9px',
                        background: 'rgba(25, 50, 64, 0.28)',
                        borderLeft: '2px solid #325c6e',
                      }}
                    >
                      {def.activeDescription}
                    </div>
                  )}

                  {isSlottable && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 2 }}>
                      <span className="font-ui" style={{ fontSize: 11, fontWeight: 700, color: '#756c5e', textTransform: 'uppercase' }}>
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
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              color: isEquippedHere ? '#ece4d6' : '#9c9282',
                              borderColor: isEquippedHere ? '#a82430' : 'rgba(110,90,62,0.34)',
                              background: isEquippedHere
                                ? 'linear-gradient(180deg, rgba(148,27,40,0.48) 0%, rgba(28,12,14,0.96) 100%)'
                                : undefined,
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
                <div
                  key={id}
                  style={{
                    padding: 13,
                    background: 'rgba(8, 8, 11, 0.92)',
                    border: '1px dashed rgba(110, 90, 62, 0.50)',
                    clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
                  }}
                >
                  <div className="font-display" style={{ fontSize: 15, color: '#b0956b' }}>
                    {def.buddingLabel} (???)
                  </div>
                  <p style={{ fontSize: 12.5, lineHeight: 1.48, color: '#9c9282', margin: '6px 0' }}>{def.buddingHint}</p>
                  <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, color: '#756c5e' }}>
                    Прогресс ощущения: {prog.progress}/{def.unlockGoal}
                  </div>
                </div>
              );
            })}
          </div>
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
      <div
        className="panel-system grimoire-panel"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="СИСТЕМА • ОКНО СТАТУСА"
          title={`${p.name} — Статус`}
          titleColor="#dfd7c8"
          onClose={() => setModal('none')}
        />

        <div
          className="scroll-dark"
          style={{ padding: '14px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div
            className="sys-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              marginBottom: 13,
              padding: '13px 16px',
              borderColor: 'rgba(110, 90, 62, 0.44)',
              background:
                'radial-gradient(ellipse at 12% 50%, rgba(140, 114, 76, 0.10) 0%, rgba(7, 8, 11, 0.96) 55%)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div
                className="medallion-ring"
                style={{
                  padding: 3,
                  borderRadius: '50%',
                  background:
                    'conic-gradient(from 30deg, #8c724c, #594935, #231f1a, #6e5a3e, #8c724c)',
                  boxShadow: '0 6px 18px rgba(0,0,0,0.86), 0 0 10px rgba(110,90,62,0.16)',
                  flexShrink: 0,
                }}
              >
                <div style={{ padding: 2, borderRadius: '50%', background: '#050507' }}>
                  <HeroPortraitCanvas appearance={p.appearance} size={70} shape="circle" borderColor="#2d261d" />
                </div>
              </div>
              <div>
                <div className="font-display" style={{ fontSize: 21, color: '#dfd7c8' }}>
                  {p.name}
                </div>
                <div style={{ fontSize: 13, color: '#9c9282', marginTop: 2 }}>
                  {p.appearance.gender === 'female' ? 'Женский' : 'Мужской'} · Уровень {p.level} ·{' '}
                  {game.difficulty === 'true' ? 'Настоящая' : 'Обычная'}
                </div>
              </div>
            </div>
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('character')}
              style={{
                padding: '9px 16px',
                fontSize: 12.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                cursor: 'pointer',
                borderColor: '#8c724c',
                color: '#d8d0c0',
              }}
            >
              Внешность
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13.5, lineHeight: 1.72 }}>
            <div className="sys-card" style={{ padding: '14px 16px' }}>
              <div className="sys-eyebrow" style={{ color: '#c9b796', marginBottom: 6 }}>
                Характеристики
              </div>
              <FiligreeDivider width="100%" maxWidth={420} marginTop={2} marginBottom={8} lineColor="rgba(110,90,62,0.3)" />
              <div>Уровень: <strong>{p.level}</strong> (Опыт {p.exp}/{p.expToNext})</div>
              <div>Здоровье: <strong>{p.hp}/{d.maxHp}</strong> · MP: <strong>{p.mp}/{d.maxMp}</strong></div>
              <div>Сила (СИЛ): <span style={{ color: '#c9b796', fontWeight: 700 }}>{d.strength}</span></div>
              <div>Интеллект (ИНТ): <span style={{ color: '#6d9aa8', fontWeight: 700 }}>{d.intelligence}</span></div>
              <div>Ловкость (ЛОВ): <span style={{ color: '#6d9470', fontWeight: 700 }}>{d.agility}</span></div>
              <div>Атака: +{d.attackPower} · Защита: +{d.defense}</div>
              <div>Точность: {d.accuracy}% · Уклонение: {d.evasion}% · Обзор: {d.fovRadius}</div>
            </div>

            <div className="sys-card" style={{ padding: '14px 16px' }}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>
                Тенденция роста при повышении
              </div>
              <FiligreeDivider width="100%" maxWidth={420} marginTop={2} marginBottom={8} lineColor="rgba(110,90,62,0.3)" />
              <p style={{ fontSize: 12.5, lineHeight: 1.5, color: '#9c9282', marginTop: 0 }}>
                Характеристики растут от действий, которые вы реально используете в бою:
              </p>
              <div>СИЛ (блок / тяжёлые удары): <strong style={{ color: '#c9b796' }}>{Math.round((t.strActions / wSum) * 100)}%</strong></div>
              <div>ЛОВ (уклонения / лук / стрелы): <strong style={{ color: '#6d9470' }}>{Math.round((t.agiActions / wSum) * 100)}%</strong></div>
              <div>ИНТ (наблюдение / осмотр / магия): <strong style={{ color: '#6d9aa8' }}>{Math.round((t.intActions / wSum) * 100)}%</strong></div>
              <div style={{ marginTop: 8, fontSize: 12.5, color: '#9c9282' }}>
                Ментальная усталость: <strong>{Math.round(p.mentalFatigue)}%</strong>{' '}
                {p.mentalFatigue > 85 ? '(блокирует новые навыки!)' : ''}
              </div>
            </div>
          </div>

          <div className="sys-card" style={{ marginTop: 12, padding: '14px 16px' }}>
            <div className="sys-eyebrow" style={{ color: '#c9b796', marginBottom: 6 }}>
              Титулы
            </div>
            <FiligreeDivider width="100%" maxWidth={800} marginTop={2} marginBottom={10} lineColor="rgba(110,90,62,0.28)" />
            {p.titles.length === 0 ? (
              <span style={{ color: '#6e6557', fontSize: 13 }}>Пока нет титулов.</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {p.titles.map((id) => (
                  <div
                    key={id}
                    style={{
                      padding: '5px 12px',
                      border: '1px solid #8c724c',
                      clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                      fontSize: 12.5,
                      background: 'rgba(110,90,62,0.14)',
                    }}
                  >
                    <strong style={{ color: '#c9b796' }}>{TITLES[id]?.name}</strong> —{' '}
                    <span style={{ color: '#9c9282' }}>{TITLES[id]?.description}</span>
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
  const { sendCommand, setModal } = useGameStore();
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const messages = game.community.chatMessages ?? [];

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean) return;
    sendCommand({ type: 'SEND_CHAT', text: clean });
    setDraft('');
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={720}>
      <div
        className="panel-system grimoire-panel"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '78vh', minHeight: 400, overflow: 'hidden' }}
        data-testid="community-chat-modal"
      >
        <ModalHeader
          eyebrow={`КАНАЛ СВЯЗИ • В СЕТИ: 1 (ВЫ) • ДЕНЬ ${game.community.day}`}
          title="Общий чат"
          titleColor="#dfd7c8"
          onClose={() => setModal('none')}
        />

        {/* Messages area */}
        <div
          ref={listRef}
          className="scroll-dark"
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            overflowY: 'auto',
            margin: '14px 20px 12px',
            background: 'rgba(5, 5, 7, 0.96)',
            border: '1px solid rgba(110, 90, 62, 0.34)',
            clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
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
                color: '#756c5e',
                padding: '32px 16px',
              }}
            >
              <div className="font-display" style={{ fontSize: 18, color: '#9c9282', textTransform: 'uppercase', marginBottom: 6 }}>
                Тишина…
              </div>
              <div className="font-ui" style={{ fontSize: 13.5, lineHeight: 1.55, maxWidth: 360 }}>
                В канале никого нет. Вы здесь совершенно один. Можете оставить запись — но никто не ответит.
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: 'flex-end',
                  maxWidth: '82%',
                  padding: '8px 12px',
                  background: 'rgba(110, 90, 62, 0.14)',
                  border: '1px solid rgba(140, 114, 76, 0.50)',
                  clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 11, color: '#b0956b', marginBottom: 3 }}>
                  <strong>{m.author}</strong>
                  <span style={{ color: '#6e6557' }}>День {m.day} · ход {m.turn}</span>
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.48, color: '#d8d0c0', wordBreak: 'break-word' }}>{m.text}</div>
              </div>
            ))
          )}
        </div>

        {/* Input row */}
        <div style={{ display: 'flex', gap: 8, padding: '0 20px 16px', flexShrink: 0 }}>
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
            placeholder="Написать в пустоту..."
            style={{
              flex: 1,
              padding: '10px 13px',
              background: '#050507',
              border: '1px solid rgba(110, 90, 62, 0.52)',
              clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
              color: '#d8d0c0',
              fontSize: 14,
              outline: 'none',
            }}
          />
          <button
            className="btn-sys-primary"
            data-testid="chat-send-btn"
            onClick={handleSend}
            disabled={!draft.trim()}
            style={{
              padding: '10px 20px',
              fontSize: 12.5,
              cursor: draft.trim() ? 'pointer' : 'not-allowed',
              opacity: draft.trim() ? 1 : 0.45,
            }}
          >
            Отправить
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

/**
 * Cinematic Visual-Novel Dialogue Bar
 * Bottom-center, 100% solid opaque smoked-obsidian background (rgb(9, 10, 15)),
 * protruding 160x160 arched antique-bronze portrait medallion,
 * single-line non-wrapping speaker banner, hairline divider & numbered bronze choices.
 */
export function DialogueModal({ game }: { game: GameState }) {
  const { sendCommand, visualStyle } = useGameStore();
  const [, setAssetTick] = useState(0);

  useEffect(() => {
    return assets.onChange(() => setAssetTick((n) => n + 1));
  }, []);

  const data = getDialogueNodeFiltered(game);
  if (!data) return null;

  const hasPortrait = data.npc.id !== 'ancient_stele';
  const portraitKey =
    data.npc.id === 'ainshar'
      ? 'portrait_ainshar'
      : data.npc.id === 'lost_king_dwarf'
        ? 'portrait_dwarf'
        : 'portrait_broken_man';
  const portrait = assets.getPortraitUrl(portraitKey);

  return (
    <div
      data-visual-style={visualStyle}
      onClick={() => sendCommand({ type: 'CLOSE_DIALOGUE' })}
      style={{
        position: 'fixed',
        inset: 0,
        background:
          'linear-gradient(180deg, rgba(4, 5, 8, 0.16) 0%, rgba(4, 5, 8, 0.50) 58%, rgba(4, 5, 8, 0.84) 100%)',
        zIndex: 61,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="dlg-enter"
        style={{
          position: 'fixed',
          bottom: 20,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'min(940px, calc(100vw - 32px))',
          zIndex: 62,
        }}
      >
        {/* Protruding 160x160 beveled/arched portrait medallion */}
        {hasPortrait && (
          <div
            style={{
              position: 'absolute',
              left: 20,
              top: -76,
              zIndex: 6,
              padding: 3,
              borderRadius: '82px 82px 12px 12px',
              background: 'var(--medallion-bg)',
              boxShadow: '0 18px 36px rgba(0, 0, 0, 0.94), 0 0 14px rgba(0, 0, 0, 0.35)',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                padding: 2,
                borderRadius: '80px 80px 10px 10px',
                background: 'var(--void)',
              }}
            >
              <img
                key={portrait}
                src={portrait}
                alt={data.npc.name}
                className="manhwa-art"
                style={{
                  width: 160,
                  height: 160,
                  objectFit: 'cover',
                  objectPosition: 'center top',
                  display: 'block',
                  borderRadius: '78px 78px 8px 8px',
                  background: 'radial-gradient(circle at 50% 35%, var(--slate-mid) 0%, var(--void) 100%)',
                }}
              />
            </div>
          </div>
        )}

        {/* Single-line engraved speaker banner floating along top edge */}
        <div
          style={{
            position: 'absolute',
            top: -19,
            left: hasPortrait ? 202 : 22,
            right: 22,
            zIndex: 7,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 20px',
              background: 'var(--ui-bg-opaque)',
              border: '1px solid var(--grimoire-border)',
              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.92), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
              clipPath: 'polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <span
              className="font-display"
              style={{
                fontSize: 15,
                color: 'var(--text-heading)',
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                whiteSpace: 'nowrap',
              }}
            >
              [ {data.node.speaker} ]
            </span>
            {data.npc.title && (
              <span
                className="font-ui"
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: 'var(--eyebrow-color)',
                  letterSpacing: '0.04em',
                  whiteSpace: 'nowrap',
                }}
              >
                · {data.npc.title}
              </span>
            )}
          </div>

          <button
            className="btn-stone font-ui"
            onClick={() => sendCommand({ type: 'CLOSE_DIALOGUE' })}
            style={{
              pointerEvents: 'auto',
              padding: '5px 12px',
              fontSize: 11,
              fontWeight: 700,
              textTransform: 'uppercase',
              cursor: 'pointer',
              flexShrink: 0,
              whiteSpace: 'nowrap',
              background: 'var(--ui-bg-opaque)',
            }}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* 100% Solid Opaque Visual-Novel Box */}
        <div className="sys-glow-gold">
          <div
            className="panel-system grimoire-panel"
            style={{
              background: 'var(--ui-bg-opaque)',
              backdropFilter: 'none',
              WebkitBackdropFilter: 'none',
              padding: hasPortrait ? '30px 26px 18px 206px' : '30px 26px 18px 26px',
              minHeight: hasPortrait ? 142 : 114,
              maxHeight: '54vh',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              overflowY: 'auto',
              overflowX: 'hidden',
              border: '1px solid var(--grimoire-border)',
              boxShadow:
                'inset 0 0 0 3px var(--void), inset 0 0 0 4px var(--grimoire-outline), 0 18px 46px rgba(0, 0, 0, 0.96)',
            }}
          >
            <p
              className="font-ui"
              style={{
                fontSize: 15.5,
                lineHeight: 1.64,
                color: 'var(--text-primary)',
                margin: 0,
                textShadow: '0 1px 4px rgba(0, 0, 0, 0.92)',
              }}
            >
              {data.node.text}
            </p>

            {/* Delicate hairline divider beneath dialogue text */}
            <FiligreeDivider
              width="100%"
              maxWidth={720}
              marginTop={2}
              marginBottom={2}
              lineColor="var(--divider-line)"
              accent="var(--accent-main)"
            />

            {/* Crisp numbered choices (01, 02, 03...) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {data.node.choices.map((c, idx) => (
                <button
                  key={c.id}
                  data-testid={`dlg-${c.id}`}
                  className="btn-stone font-ui"
                  onClick={() => sendCommand({ type: 'DIALOGUE_CHOICE', choiceId: c.id })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 11,
                    textAlign: 'left',
                    padding: '9px 14px',
                    fontSize: 13.5,
                    fontWeight: 500,
                    cursor: 'pointer',
                    background: 'var(--slate-dark)',
                  }}
                >
                  <span className="sys-num-badge">{String(idx + 1).padStart(2, '0')}</span>
                  <span style={{ flex: 1 }}>{c.text}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ShopModal({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  if (!game.activeShopNpcId) return null;

  return (
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_SHOP' })}>
      <div
        className="panel-system grimoire-panel"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="ТОРГОВЛЯ • БАЛАНС"
          title={
            <>
              Лавка Потерянного короля · <span style={{ color: '#b0956b' }}>{game.player.gold} G</span>
            </>
          }
          onClose={() => sendCommand({ type: 'CLOSE_SHOP' })}
        />

        <div
          className="scroll-dark"
          style={{ padding: '14px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16 }}>
            <div>
              <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
                Купить
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {game.shopStock.filter((s) => s.count > 0).map((s) => {
                  const def = ITEMS[s.itemId];
                  if (!def) return null;
                  return (
                    <div
                      key={s.itemId}
                      className="sys-card"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '9px 12px',
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <div style={{ color: '#d8d0c0', fontWeight: 600 }}>{def.name} ({s.count} шт.)</div>
                        <div style={{ fontSize: 12, color: '#9c9282', marginTop: 2 }}>{def.description}</div>
                      </div>
                      <button
                        className="btn-stone font-ui"
                        disabled={game.player.gold < s.price}
                        onClick={() => sendCommand({ type: 'SHOP_BUY', itemId: s.itemId, count: 1 })}
                        style={{
                          padding: '6px 12px',
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          flexShrink: 0,
                          marginLeft: 10,
                          color: '#c9b796',
                          borderColor: 'rgba(140,114,76,0.62)',
                        }}
                      >
                        {s.price} G
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="sys-eyebrow" style={{ color: '#c9b796', marginBottom: 8 }}>
                Продать из рюкзака
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {game.player.inventory.map((it, idx) => {
                  if (!it) return null;
                  const def = ITEMS[it.itemId];
                  if (!def || def.sellPrice <= 0) return null;
                  const qMult = it.quality !== undefined ? 0.5 + (it.quality / 100) * 0.8 : 1.0;
                  const price = Math.round(def.sellPrice * qMult);
                  return (
                    <div
                      key={idx}
                      className="sys-card"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '9px 12px',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ color: '#d8d0c0' }}>
                        {def.name} ×{it.count} {it.quality ? `(${it.quality}%)` : ''}
                      </span>
                      <button
                        className="btn-stone font-ui"
                        onClick={() => sendCommand({ type: 'SHOP_SELL', slotIndex: idx, count: 1 })}
                        style={{
                          padding: '5px 11px',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          color: '#6d9470',
                          borderColor: 'rgba(60,92,62,0.68)',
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
    <ModalBackdrop onClose={() => setModal('none')}>
      <div
        className="panel-system grimoire-panel"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="АРХИВ СИСТЕМЫ"
          title="Хроники Лабиринта"
          onClose={() => setModal('none')}
        />

        <div
          className="scroll-dark"
          style={{ padding: '14px 20px 20px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 16, textAlign: 'center' }}>
            <div className="sys-card" style={{ padding: 12, borderColor: 'rgba(110,90,62,0.42)' }}>
              <div className="font-display" style={{ fontSize: 23, color: '#9a7f56' }}>{chronicles.totalAttempts}</div>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#8a8070' }}>Попыток</div>
            </div>
            <div className="sys-card" style={{ padding: 12, borderColor: 'rgba(168,36,48,0.42)' }}>
              <div className="font-display" style={{ fontSize: 23, color: '#c96f78' }}>{chronicles.totalDeaths}</div>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#8a8070' }}>Смертей</div>
            </div>
            <div className="sys-card" style={{ padding: 12, borderColor: 'rgba(140,114,76,0.42)' }}>
              <div className="font-display" style={{ fontSize: 23, color: '#c9b796' }}>{chronicles.totalClears}</div>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#8a8070' }}>Прохождений</div>
            </div>
            <div className="sys-card" style={{ padding: 12, borderColor: 'rgba(50,92,110,0.48)' }}>
              <div className="font-display" style={{ fontSize: 23, color: '#6d9aa8' }}>{chronicles.bestFloor1Turns ?? '—'}</div>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#8a8070' }}>Рекорд (1 эт.)</div>
            </div>
          </div>

          <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
            Открытые навыки ({chronicles.discoveredSkillIds.length}/{Object.keys(SKILLS).length})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
            {chronicles.discoveredSkillIds.length === 0 ? (
              <span style={{ color: '#6e6557', fontSize: 13 }}>Ещё не открыто ни одного навыка.</span>
            ) : (
              chronicles.discoveredSkillIds.map((id) => (
                <span
                  key={id}
                  style={{
                    padding: '4px 10px',
                    background: '#050507',
                    border: '1px solid rgba(110, 90, 62, 0.56)',
                    clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: '#d8d0c0',
                  }}
                >
                  {SKILLS[id]?.name ?? id}
                </span>
              ))
            )}
          </div>

          <div className="sys-eyebrow" style={{ color: '#c96f78', marginBottom: 8 }}>
            Журнал смертей
          </div>
          {chronicles.deathLog.length === 0 ? (
            <div style={{ color: '#6e6557', fontSize: 13 }}>Пока никто не пал…</div>
          ) : (
            <div className="sys-card" style={{ padding: '4px 14px' }}>
              {chronicles.deathLog.map((d, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 2px',
                    borderBottom: i === chronicles.deathLog.length - 1 ? 'none' : '1px solid rgba(110,90,62,0.18)',
                    fontSize: 13,
                    color: '#d8d0c0',
                  }}
                >
                  <strong style={{ color: '#c96f78' }}>#{d.attempt}</strong> ({d.difficulty === 'true' ? 'Настоящая' : 'Обычная'}) · Ход {d.turn} · {d.cause}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function DeathModal({ game }: { game: GameState }) {
  const { returnToTitle, startNewRun } = useGameStore();
  return (
    <ModalBackdrop glow="crimson" maxWidth={560}>
      <div className="panel-crimson grimoire-panel" style={{ padding: '30px 28px', textAlign: 'center' }}>
        <div className="sys-eyebrow" style={{ color: '#c96f78', justifyContent: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 7 }}>◆</span> [ КРИТИЧЕСКОЕ УВЕДОМЛЕНИЕ ] <span style={{ fontSize: 7 }}>◆</span>
        </div>
        <div
          className="font-display"
          style={{
            fontSize: 34,
            color: '#c04450',
            textTransform: 'uppercase',
            letterSpacing: '0.09em',
            textShadow: '0 2px 14px rgba(0, 0, 0, 0.96), 0 0 22px rgba(168, 36, 48, 0.45)',
          }}
        >
          Вы погибли
        </div>
        <FiligreeDivider accent="#a82430" lineColor="rgba(148,27,40,0.45)" width="74%" maxWidth={340} marginTop={12} marginBottom={14} />
        <p style={{ color: '#d8d0c0', fontSize: 16, fontWeight: 600, margin: '0 0 10px' }}>{game.deathCause}</p>
        <p style={{ color: '#9c9282', fontSize: 13.5, lineHeight: 1.58, margin: 0 }}>
          Весь лут, статы и навыки этого забега сброшены. Опыт и открытые знания остались в вашей памяти и «Хрониках Лабиринта».
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 24, flexWrap: 'wrap' }}>
          <button
            className="btn-sys-crimson"
            onClick={() => void startNewRun(game.difficulty)}
            style={{ padding: '11px 22px', fontSize: 13.5, cursor: 'pointer' }}
          >
            Начать заново ({game.difficulty === 'true' ? 'Настоящая' : 'Обычная'})
          </button>
          <button className="btn-stone font-ui" onClick={() => void returnToTitle()} style={{ padding: '11px 20px', fontSize: 13.5, cursor: 'pointer' }}>
            В главное меню
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function VictoryFloor1Modal({ game }: { game: GameState }) {
  const { returnToTitle, startNewRun } = useGameStore();
  const dormantFound = DORMANT_FLOOR1_SKILL_IDS.filter(
    (id) => game.player.skills[id]?.status === 'unlocked' || game.player.skills[id]?.status === 'absorbed'
  );
  const dormantMissed = DORMANT_FLOOR1_SKILL_IDS.filter((id) => !dormantFound.includes(id));

  return (
    <ModalBackdrop glow="gold" maxWidth={620}>
      <div
        className="panel-gold grimoire-panel scroll-dark"
        style={{ padding: '28px 26px', textAlign: 'center', overflowY: 'auto', maxHeight: '85vh' }}
      >
        <div className="sys-eyebrow" style={{ color: '#b0956b', justifyContent: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 7 }}>◆</span> [ ЭТАП ЗАВЕРШЁН ] <span style={{ fontSize: 7 }}>◆</span>
        </div>
        <div
          className="font-display"
          style={{
            fontSize: 32,
            color: '#dfd7c8',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            textShadow: '0 2px 14px rgba(0, 0, 0, 0.96), 0 0 18px rgba(140, 114, 76, 0.30)',
          }}
        >
          1-й этаж пройден!
        </div>
        <FiligreeDivider accent="#8c724c" lineColor="rgba(110,90,62,0.48)" width="76%" maxWidth={380} marginTop={12} marginBottom={14} />
        <p style={{ color: '#d8d0c0', fontSize: 15, margin: '0 0 12px' }}>
          Режим: <strong>{game.difficulty === 'true' ? 'Настоящая' : 'Обычная'}</strong> · Ходов: <strong>{game.turn}</strong> · Уровень: <strong>{game.player.level}</strong>
        </p>
        <div className="sys-card" style={{ textAlign: 'left', borderColor: 'rgba(110,90,62,0.52)', padding: 14, margin: '14px 0 18px', fontSize: 13.5, lineHeight: 1.55 }}>
          <div className="sys-eyebrow" style={{ marginBottom: 6 }}>
            Особые навыки 1-го этажа: {dormantFound.length}/{DORMANT_FLOOR1_SKILL_IDS.length}
          </div>
          <div style={{ color: '#6d9470', marginBottom: 6 }}>
            Найдено: {dormantFound.map((id) => SKILLS[id]?.name).join(', ') || 'ни одного'}
          </div>
          <div style={{ color: '#b86842' }}>
            Упущено: {dormantMissed.map((id) => SKILLS[id]?.name).join(', ') || 'собрано всё!'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            className="btn-sys-primary"
            onClick={() => void startNewRun('true')}
            style={{ padding: '11px 22px', fontSize: 13.5, cursor: 'pointer' }}
          >
            Новый забег
          </button>
          <button className="btn-stone font-ui" onClick={() => void returnToTitle()} style={{ padding: '11px 20px', fontSize: 13.5, cursor: 'pointer' }}>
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
    padding: '13px 15px',
    fontSize: 13,
    lineHeight: 1.54,
    color: '#d8d0c0',
  };
  const keyStyle: React.CSSProperties = {
    color: '#b0956b',
    fontWeight: 700,
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={740}>
      <div
        className="panel-system grimoire-panel"
        style={{
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '85vh',
          overflow: 'hidden',
        }}
        data-testid="help-modal"
      >
        {/* Fixed Centered Grimoire Header */}
        <ModalHeader
          eyebrow="СИСТЕМА • РУКОВОДСТВО [H]"
          title="Как играть"
          onClose={() => setModal('none')}
        />

        {/* Scrollable Content Body — never clips footer */}
        <div
          className="scroll-dark"
          style={{
            padding: '14px 20px',
            overflowY: 'auto',
            flex: '1 1 auto',
            minHeight: 0,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
            <div className="sys-card" style={cardStyle}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>01 • Движение и шаги</div>
              <div><span style={keyStyle}>WASD / Стрелки / Клик по клетке</span> — ходить по карте.</div>
              <div><span style={keyStyle}>Пробел</span> — пропустить ход на месте.</div>
              <div style={{ color: '#9c9282', marginTop: 4 }}>Игра пошаговая: пока вы не сделали ход, враги ждут.</div>
            </div>

            <div className="sys-card" style={cardStyle}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>02 • Общение и предметы</div>
              <div><span style={keyStyle}>Шагните прямо</span> в персонажа, сундук или подозрительную стену — либо подойдите рядом и нажмите <span style={keyStyle}>E</span>.</div>
              <div style={{ marginTop: 4 }}><span style={keyStyle}>Подобрать лут:</span> встаньте на мешочек и нажмите <span style={keyStyle}>E</span>.</div>
            </div>

            <div className="sys-card" style={cardStyle}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>03 • Как сражаться</div>
              <div><span style={keyStyle}>Ближний бой:</span> шагните прямо в клетку с врагом.</div>
              <div style={{ marginTop: 4 }}>
                <span style={{ color: '#c96f78', fontWeight: 700 }}>Красная клетка [!]</span> — враг замахнулся: <strong style={{ color: '#d8d0c0' }}>отойдите в сторону</strong> или нажмите <span style={keyStyle}>B</span> (Блок).
              </div>
              <div style={{ marginTop: 4 }}>
                <span style={keyStyle}>F</span> — наблюдать · <span style={keyStyle}>Q</span> — сменить оружие · <span style={keyStyle}>1–3</span> — активные навыки (настраиваются в <span style={keyStyle}>[K]</span>).
              </div>
              <div style={{ marginTop: 4 }}>
                <span style={keyStyle}>Лук / магия / бросок:</span> выберите действие внизу и кликните по цели.
              </div>
            </div>

            <div className="sys-card" style={cardStyle}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>04 • Лечение и меню</div>
              <div><span style={keyStyle}>I</span> — Рюкзак (вещи, еда, бинты, зелья).</div>
              <div style={{ marginTop: 4 }}>
                <span style={keyStyle}>K</span> — Навыки · <span style={keyStyle}>C</span> — Статус · <span style={keyStyle}>N</span> — Чат · <span style={keyStyle}>Esc</span> — закрыть.
              </div>
              <div style={{ color: '#9c9282', marginTop: 4 }}>
                Если часть тела на силуэте пожелтела или покраснела — откройте <span style={keyStyle}>I</span> и полечитесь. В безопасных зонах <strong style={{ color: '#b8aed0' }}>«Отдых»</strong> снимает усталость.
              </div>
            </div>
          </div>

          <div
            className="font-ui"
            style={{
              marginTop: 12,
              padding: '10px 14px',
              background: 'rgba(110, 90, 62, 0.14)',
              border: '1px solid rgba(140, 114, 76, 0.48)',
              clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
              fontSize: 13,
              color: '#d8d0c0',
            }}
          >
            <strong style={{ color: '#b0956b' }}>С чего начать:</strong> подойдите к Сломанному человеку у пещеры на севере деревни и поговорите с ним — он выдаст стартовое снаряжение.
          </div>
        </div>

        {/* Sticky Always-Visible Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '12px 20px 15px',
            borderTop: '1px solid rgba(110, 90, 62, 0.34)',
            background:
              'linear-gradient(180deg, rgba(8, 9, 12, 0.96) 0%, #050507 100%)',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <label
            className="font-ui"
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#9c9282', cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={hideStartGuide}
              onChange={(e) => setHideStartGuide(e.target.checked)}
              style={{ width: 15, height: 15, accentColor: '#8c724c', cursor: 'pointer' }}
            />
            Больше не показывать при старте
          </label>
          <button
            className="btn-sys-primary"
            data-testid="btn-close-guide"
            onClick={() => setModal('none')}
            style={{
              padding: '10px 26px',
              fontSize: 13.5,
              cursor: 'pointer',
            }}
          >
            Понятно, в путь!
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
