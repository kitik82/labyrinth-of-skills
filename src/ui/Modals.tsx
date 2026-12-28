import { useEffect, useRef, useState } from 'react';
import { ITEMS } from '../content/items.ts';
import { DORMANT_FLOOR1_SKILL_IDS, SKILLS, TITLES } from '../content/skills.ts';
import { BODY_ZONE_LABELS, BODY_ZONES, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, EQUIP_SLOT_LABELS, EQUIP_SLOTS_ALL } from '../core/combat/stats.ts';
import { getDialogueNodeFiltered } from '../core/engine/engine.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import { SkillIcon } from './SkillIcon.tsx';
import type { GameState } from '../core/types/index.ts';

function ModalBackdrop({
  children,
  onClose,
  glow = 'cyan',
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
        background: 'rgba(2, 5, 12, 0.80)',
        backdropFilter: 'blur(5px)',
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
  titleColor = '#f2f9ff',
  right,
  accentColor = '#38e8ff',
}: {
  eyebrow: string;
  title: React.ReactNode;
  titleColor?: string;
  right?: React.ReactNode;
  accentColor?: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        padding: '15px 20px 12px',
        borderBottom: `1px solid ${accentColor}38`,
        background: 'linear-gradient(180deg, rgba(16, 36, 68, 0.44) 0%, transparent 100%)',
        flexShrink: 0,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div className="sys-eyebrow" style={{ color: accentColor, marginBottom: 3 }}>
          <span style={{ fontSize: 9 }}>◆</span> [ {eyebrow} ]
        </div>
        <div
          className="font-display"
          style={{
            fontSize: 21,
            color: titleColor,
            textTransform: 'uppercase',
            lineHeight: 1.15,
          }}
        >
          {title}
        </div>
      </div>
      {right}
    </div>
  );
}

export function InventoryModal({ game }: { game: GameState }) {
  const { sendCommand, setModal, setTargetingMode } = useGameStore();
  const p = game.player;
  const d = computeDerivedStats(p);

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div
        className="panel-stone"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="СИСТЕМА • СНАРЯЖЕНИЕ"
          title="Рюкзак и экипировка"
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          }
        />

        <div
          className="scroll-dark"
          style={{ padding: '16px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1.05fr 1.55fr', gap: 16 }}>
            {/* Left: Equipment + Attack Breakdown */}
            <div>
              <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
                Надетая экипировка
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {EQUIP_SLOTS_ALL.map((slot) => {
                  const it = p.equipment[slot];
                  const def = it ? ITEMS[it.itemId] : null;
                  return (
                    <div
                      key={slot}
                      className="sys-card"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '7px 10px',
                        borderColor: def ? 'rgba(56, 232, 255, 0.56)' : 'rgba(56, 232, 255, 0.16)',
                        fontSize: 12.5,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#6580a4' }}>
                          {EQUIP_SLOT_LABELS[slot]}
                        </div>
                        <div style={{ color: def ? '#edf5ff' : '#4a6485', fontWeight: def ? 600 : 400 }}>
                          {def
                            ? `${def.name} ${def.attackBonus ? `(+${def.attackBonus} АТК)` : ''} ${def.defenseBonus ? `(+${def.defenseBonus} ЗАЩ)` : ''} ${def.hpBonus ? `(+${def.hpBonus} HP)` : ''}`
                            : 'Пусто'}
                        </div>
                      </div>
                      {def && (
                        <button
                          className="btn-stone font-ui"
                          onClick={() => sendCommand({ type: 'UNEQUIP_ITEM', slot })}
                          style={{ fontSize: 11.5, padding: '4px 9px', cursor: 'pointer' }}
                        >
                          Снять
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="panel-system" style={{ marginTop: 12, padding: '10px 12px', fontSize: 12.5 }}>
                <div
                  className="font-ui"
                  style={{
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: d.iyrakActive ? '#ffe17d' : '#38e8ff',
                    marginBottom: 5,
                  }}
                >
                  Расчёт атаки: {d.attackPower} {d.iyrakActive ? '(Айрак активен!)' : ''}
                </div>
                {d.attackBreakdown.map((part, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#9bb4d4', marginBottom: 2 }}>
                    <span>{part.source}</span>
                    <span style={{ color: '#ffe17d', fontWeight: 700 }}>+{part.bonus}</span>
                  </div>
                ))}
                {!d.iyrakActive && (
                  <div style={{ fontSize: 11.5, color: '#6580a4', marginTop: 5 }}>
                    Без Техники Айрак учитывается только активное оружие.
                  </div>
                )}
              </div>
            </div>

            {/* Right: 20 inventory slots */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span className="sys-eyebrow">Инвентарь (20 слотов • стак до 20)</span>
                <span className="font-ui" style={{ fontSize: 13.5, fontWeight: 800, color: '#ffe17d' }}>
                  {p.gold} G
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7 }}>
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
                        minHeight: 86,
                        borderColor: it?.spoiled
                          ? '#ff3568'
                          : def
                            ? 'rgba(56, 232, 255, 0.36)'
                            : 'rgba(56, 232, 255, 0.12)',
                        padding: 7,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        fontSize: 12,
                      }}
                    >
                      {def && it ? (
                        <>
                          <div style={{ color: it.spoiled ? '#ff7a9d' : '#edf5ff', fontWeight: 600, fontSize: 12, lineHeight: 1.25 }}>
                            {def.name}
                          </div>
                          <div style={{ color: '#9bb4d4', fontSize: 11 }}>
                            ×{it.count} {it.quality !== undefined ? `• ${it.quality}%` : ''}
                          </div>
                          <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                            {def.slot && (
                              <button
                                className="btn-stone font-ui"
                                onClick={() => sendCommand({ type: 'EQUIP_ITEM', slotIndex: idx })}
                                style={{ flex: 1, fontSize: 11, padding: '3px 4px', cursor: 'pointer' }}
                              >
                                Надеть
                              </button>
                            )}
                            {(def.category === 'consumable' || def.category === 'food' || def.category === 'medical') && (
                              <button
                                className="btn-stone font-ui"
                                onClick={() => sendCommand({ type: 'USE_ITEM', slotIndex: idx })}
                                style={{ flex: 1, fontSize: 11, padding: '3px 4px', cursor: 'pointer' }}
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
                                style={{ flex: 1, fontSize: 11, padding: '3px 4px', cursor: 'pointer' }}
                              >
                                Бросок
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <span style={{ color: '#2b4263', fontSize: 11 }}>—</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 6-Zone Detailed Anatomy */}
              <div className="sys-card" style={{ marginTop: 12, padding: 10 }}>
                <div className="sys-eyebrow" style={{ color: '#edf5ff', marginBottom: 6 }}>
                  Состояние частей тела
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, fontSize: 12 }}>
                  {BODY_ZONES.map((z) => {
                    const zs = p.anatomy[z];
                    const sev = getZoneSeverity(zs.integrity);
                    const col = sev === 'severe' ? '#ff5c86' : sev === 'moderate' ? '#f08754' : sev === 'mild' ? '#ffd166' : '#43e0a4';
                    return (
                      <div
                        key={z}
                        style={{
                          padding: '5px 8px',
                          border: `1px solid ${col}88`,
                          clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                          color: col,
                          fontWeight: 700,
                          background: 'rgba(5, 10, 22, 0.85)',
                        }}
                      >
                        {BODY_ZONE_LABELS[z]}: {zs.integrity}%{zs.bleeding > 0 ? ' 🩸' : ''}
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
        color: '#7ef0ff',
        border: '#38e8ff',
        bg: 'rgba(28, 181, 224, 0.20)',
      };
    }
    if (mode === 'hybrid') {
      return {
        label: 'Пассивный + Активный',
        color: '#ffe17d',
        border: '#ffb830',
        bg: 'rgba(255, 184, 48, 0.18)',
      };
    }
    return {
      label: 'Пассивный',
      color: '#5de8b0',
      border: '#2b9c74',
      bg: 'rgba(38, 196, 133, 0.16)',
    };
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div
        className="panel-system"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow={`СИСТЕМА • НАВЫКИ (${unlocked.length} ОТКРЫТО)`}
          title="Навыки и зачатки"
          titleColor="#b5f8ff"
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          }
        />

        <div
          className="scroll-dark"
          style={{ padding: '16px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          {/* Equipped Active Bar Strip */}
          <div className="sys-card" style={{ marginBottom: 14, padding: '11px 13px', borderColor: 'rgba(56, 232, 255, 0.5)' }}>
            <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
              Активная панель (макс. 3 слота)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {([0, 1, 2] as const).map((slotIndex) => {
                const slotSkillId = equippedSlots[slotIndex];
                const slotDef = slotSkillId ? SKILLS[slotSkillId] : null;
                return (
                  <div
                    key={slotIndex}
                    style={{
                      minHeight: 54,
                      padding: '7px 9px',
                      clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
                      background: slotDef ? 'rgba(6, 15, 32, 0.92)' : 'rgba(5, 10, 22, 0.55)',
                      border: slotDef ? '1px solid #38e8ff' : '1px dashed rgba(56, 232, 255, 0.30)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                    }}
                  >
                    <span className="sys-num-badge" style={{ background: slotDef ? 'linear-gradient(135deg, #ffe89e, #ffb830)' : 'rgba(56,232,255,0.2)', color: slotDef ? '#1b1002' : '#7ef0ff' }}>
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
                              color: '#f2f9ff',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              letterSpacing: '0.03em',
                            }}
                          >
                            {slotDef.name}
                          </div>
                          {slotDef.manaCost > 0 && (
                            <div className="font-ui" style={{ fontSize: 11, fontWeight: 700, color: '#38e8ff' }}>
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
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            flexShrink: 0,
                            color: '#ff99b3',
                            borderColor: 'rgba(255,53,104,0.55)',
                          }}
                        >
                          Снять
                        </button>
                      </>
                    ) : (
                      <span className="font-ui" style={{ fontSize: 11.5, lineHeight: 1.3, color: '#6580a4' }}>
                        Пусто — выберите ниже
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {unlocked.length === 0 && budding.length === 0 && (
            <p style={{ color: '#9bb4d4', fontSize: 14, lineHeight: 1.55 }}>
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
                    padding: 12,
                    borderColor: def.category === 'supreme' ? '#ffb830' : isSlottable ? 'rgba(56,232,255,0.68)' : 'rgba(56,232,255,0.22)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 7,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <SkillIcon skillId={id} size={36} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                        <span className="font-display" style={{ fontSize: 14.5, color: def.category === 'supreme' ? '#ffe17d' : '#f2f9ff', letterSpacing: '0.03em' }}>
                          {def.name}
                        </span>
                        <span className="font-ui" style={{ fontSize: 11.5, fontWeight: 800, color: prog.status === 'absorbed' ? '#ffe17d' : '#38e8ff', flexShrink: 0 }}>
                          {prog.status === 'absorbed' ? 'Интегрирован' : `${prog.mastery}%`}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                        <span
                          className="font-ui"
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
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
                          <span className="font-ui" style={{ fontSize: 11, color: '#7ef0ff', fontWeight: 700 }}>
                            {def.manaCost} MP
                          </span>
                        )}
                        {isSlottable && def.cooldownTurns > 0 && (
                          <span className="font-ui" style={{ fontSize: 11, color: '#6580a4' }}>
                            КД {def.cooldownTurns} х.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p style={{ fontSize: 12.5, lineHeight: 1.48, color: '#9bb4d4', margin: 0 }}>{def.description}</p>

                  {def.activeDescription && (
                    <div
                      className="font-ui"
                      style={{
                        fontSize: 12,
                        lineHeight: 1.42,
                        color: '#c8f8ff',
                        padding: '5px 9px',
                        background: 'rgba(28, 181, 224, 0.14)',
                        borderLeft: '2px solid #38e8ff',
                      }}
                    >
                      {def.activeDescription}
                    </div>
                  )}

                  {isSlottable && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 2 }}>
                      <span className="font-ui" style={{ fontSize: 11, fontWeight: 700, color: '#6580a4', textTransform: 'uppercase' }}>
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
                              fontWeight: 800,
                              cursor: 'pointer',
                              color: isEquippedHere ? '#fff7d6' : '#9bb4d4',
                              borderColor: isEquippedHere ? '#ffb830' : 'rgba(56,232,255,0.3)',
                              background: isEquippedHere
                                ? 'linear-gradient(180deg, rgba(255,184,48,0.40) 0%, rgba(28,181,224,0.36) 100%)'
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
                    padding: 12,
                    background: 'rgba(8, 16, 32, 0.78)',
                    border: '1px dashed rgba(56,232,255,0.55)',
                    clipPath: 'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                  }}
                >
                  <div className="font-display" style={{ fontSize: 15, color: '#7ef0ff' }}>
                    {def.buddingLabel} (???)
                  </div>
                  <p style={{ fontSize: 12.5, lineHeight: 1.48, color: '#9bb4d4', margin: '6px 0' }}>{def.buddingHint}</p>
                  <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, color: '#6580a4' }}>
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
        className="panel-system"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="СИСТЕМА • ОКНО СТАТУСА"
          title={`${p.name} — Статус`}
          titleColor="#b5f8ff"
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          }
        />

        <div
          className="scroll-dark"
          style={{ padding: '16px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div
            className="sys-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              marginBottom: 12,
              padding: '12px 14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  padding: 2,
                  background: 'linear-gradient(135deg, #b5f8ff 0%, #38e8ff 50%, #15406b 100%)',
                  clipPath: 'polygon(9px 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%, 0 9px)',
                  flexShrink: 0,
                }}
              >
                <HeroPortraitCanvas appearance={p.appearance} size={68} borderColor="#061020" />
              </div>
              <div>
                <div className="font-display" style={{ fontSize: 20, color: '#f2f9ff' }}>
                  {p.name}
                </div>
                <div style={{ fontSize: 13, color: '#9bb4d4', marginTop: 2 }}>
                  {p.appearance.gender === 'female' ? 'Женский' : 'Мужской'} • Уровень {p.level} •{' '}
                  {game.difficulty === 'true' ? 'Настоящая' : 'Обычная'}
                </div>
              </div>
            </div>
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('character')}
              style={{
                padding: '8px 15px',
                fontSize: 12.5,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                cursor: 'pointer',
                borderColor: '#38e8ff',
                color: '#8cf2ff',
              }}
            >
              Внешность
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13.5, lineHeight: 1.68 }}>
            <div className="sys-card" style={{ padding: 13 }}>
              <div className="sys-eyebrow" style={{ color: '#ffe17d', marginBottom: 6 }}>
                Характеристики
              </div>
              <div>Уровень: <strong>{p.level}</strong> (Опыт {p.exp}/{p.expToNext})</div>
              <div>Здоровье: <strong>{p.hp}/{d.maxHp}</strong> • MP: <strong>{p.mp}/{d.maxMp}</strong></div>
              <div>Сила (СИЛ): <span style={{ color: '#ffe17d', fontWeight: 800 }}>{d.strength}</span></div>
              <div>Интеллект (ИНТ): <span style={{ color: '#38e8ff', fontWeight: 800 }}>{d.intelligence}</span></div>
              <div>Ловкость (ЛОВ): <span style={{ color: '#43e0a4', fontWeight: 800 }}>{d.agility}</span></div>
              <div>Атака: +{d.attackPower} • Защита: +{d.defense}</div>
              <div>Точность: {d.accuracy}% • Уклонение: {d.evasion}% • Обзор: {d.fovRadius}</div>
            </div>

            <div className="sys-card" style={{ padding: 13 }}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>
                Тенденция роста при повышении
              </div>
              <p style={{ fontSize: 12.5, lineHeight: 1.48, color: '#9bb4d4', marginTop: 0 }}>
                Характеристики растут от действий, которые вы реально используете в бою:
              </p>
              <div>СИЛ (блок / тяжёлые удары): <strong style={{ color: '#ffe17d' }}>{Math.round((t.strActions / wSum) * 100)}%</strong></div>
              <div>ЛОВ (уклонения / лук / стрелы): <strong style={{ color: '#43e0a4' }}>{Math.round((t.agiActions / wSum) * 100)}%</strong></div>
              <div>ИНТ (наблюдение / осмотр / магия): <strong style={{ color: '#38e8ff' }}>{Math.round((t.intActions / wSum) * 100)}%</strong></div>
              <div style={{ marginTop: 8, fontSize: 12.5, color: '#9bb4d4' }}>
                Ментальная усталость: <strong>{Math.round(p.mentalFatigue)}%</strong>{' '}
                {p.mentalFatigue > 85 ? '(блокирует новые навыки!)' : ''}
              </div>
            </div>
          </div>

          <div className="sys-card" style={{ marginTop: 12, padding: 13 }}>
            <div className="sys-eyebrow" style={{ color: '#ffe17d', marginBottom: 6 }}>
              Титулы
            </div>
            {p.titles.length === 0 ? (
              <span style={{ color: '#6580a4', fontSize: 13 }}>Пока нет титулов.</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {p.titles.map((id) => (
                  <div
                    key={id}
                    style={{
                      padding: '5px 11px',
                      border: '1px solid #ffb830',
                      clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
                      fontSize: 12.5,
                      background: 'rgba(255,184,48,0.10)',
                    }}
                  >
                    <strong style={{ color: '#ffe17d' }}>{TITLES[id]?.name}</strong> —{' '}
                    <span style={{ color: '#9bb4d4' }}>{TITLES[id]?.description}</span>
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
        className="panel-system"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '78vh', minHeight: 400, overflow: 'hidden' }}
        data-testid="community-chat-modal"
      >
        <ModalHeader
          eyebrow={`КАНАЛ СВЯЗИ • В СЕТИ: 1 (ВЫ) • ДЕНЬ ${game.community.day}`}
          title="Общий чат"
          titleColor="#b5f8ff"
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          }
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
            background: 'rgba(4, 9, 20, 0.88)',
            border: '1px solid rgba(56, 232, 255, 0.24)',
            clipPath: 'polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)',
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
                color: '#6580a4',
                padding: '32px 16px',
              }}
            >
              <div className="font-display" style={{ fontSize: 18, color: '#9bb4d4', textTransform: 'uppercase', marginBottom: 6 }}>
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
                  background: 'rgba(28, 181, 224, 0.16)',
                  border: '1px solid rgba(56, 232, 255, 0.72)',
                  clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 11, color: '#7ef0ff', marginBottom: 3 }}>
                  <strong>{m.author}</strong>
                  <span style={{ color: '#6580a4' }}>День {m.day} • ход {m.turn}</span>
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.48, color: '#edf5ff', wordBreak: 'break-word' }}>{m.text}</div>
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
              background: 'rgba(5, 10, 22, 0.92)',
              border: '1px solid rgba(56, 232, 255, 0.5)',
              clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
              color: '#f2f9ff',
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
 * Bottom-anchored Visual-Novel / Manhwa Dialogue Bar
 * Large 156x156 smooth HD portrait rising dramatically above the left edge,
 * floating speaker pill, crisp readable body copy & numbered System choices.
 */
export function DialogueModal({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  const data = getDialogueNodeFiltered(game);
  if (!data) return null;

  const hasPortrait = data.npc.id !== 'ancient_stele';
  const portrait =
    data.npc.id === 'ainshar'
      ? '/assets/portraits/portrait_ainshar.png'
      : data.npc.id === 'lost_king_dwarf'
        ? '/assets/portraits/portrait_dwarf.png'
        : '/assets/portraits/portrait_broken_man.png';

  return (
    <div
      onClick={() => sendCommand({ type: 'CLOSE_DIALOGUE' })}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'linear-gradient(180deg, rgba(2, 5, 12, 0.14) 0%, rgba(2, 5, 12, 0.42) 60%, rgba(2, 5, 12, 0.72) 100%)',
        zIndex: 55,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="dlg-enter"
        style={{
          position: 'fixed',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'min(980px, calc(100vw - 32px))',
          zIndex: 56,
        }}
      >
        {/* Dramatic 156x156 HD Portrait rising ABOVE the left edge */}
        {hasPortrait && (
          <div
            style={{
              position: 'absolute',
              left: 20,
              top: -66,
              zIndex: 4,
              padding: 3,
              background: 'linear-gradient(160deg, #b5f8ff 0%, #38e8ff 42%, #133b64 100%)',
              clipPath: 'polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px)',
              filter: 'drop-shadow(0 0 18px rgba(56, 232, 255, 0.42)) drop-shadow(0 16px 26px rgba(0, 0, 0, 0.85))',
              pointerEvents: 'none',
            }}
          >
            <img
              src={portrait}
              alt={data.npc.name}
              className="manhwa-art"
              style={{
                width: 156,
                height: 156,
                objectFit: 'cover',
                objectPosition: 'center top',
                display: 'block',
                background: 'radial-gradient(circle at 50% 35%, #12284a 0%, #050a16 100%)',
                clipPath: 'polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px)',
              }}
            />
          </div>
        )}

        {/* Floating Speaker Pill anchored above top border edge */}
        <div
          style={{
            position: 'absolute',
            top: -17,
            left: hasPortrait ? 196 : 22,
            right: 22,
            zIndex: 5,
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
              padding: '5px 18px',
              background: 'linear-gradient(90deg, rgba(10, 28, 56, 0.99) 0%, rgba(5, 13, 28, 0.99) 100%)',
              border: '1.5px solid #38e8ff',
              clipPath: 'polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%)',
              filter: 'drop-shadow(0 0 12px rgba(56, 232, 255, 0.42))',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <span
              className="font-display"
              style={{
                fontSize: 14.5,
                color: '#f2f9ff',
                letterSpacing: '0.06em',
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
                  color: '#7ef0ff',
                  letterSpacing: '0.03em',
                  whiteSpace: 'nowrap',
                }}
              >
                • {data.npc.title}
              </span>
            )}
          </div>

          <button
            className="btn-stone font-ui"
            onClick={() => sendCommand({ type: 'CLOSE_DIALOGUE' })}
            style={{
              pointerEvents: 'auto',
              padding: '4px 11px',
              fontSize: 11,
              fontWeight: 800,
              textTransform: 'uppercase',
              cursor: 'pointer',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        {/* Main Chamfered Visual-Novel Dialogue Box */}
        <div className="sys-glow-cyan">
          <div
            className="panel-system"
            style={{
              background: 'linear-gradient(180deg, rgba(7, 14, 30, 0.97) 0%, rgba(4, 8, 20, 0.98) 100%)',
              padding: hasPortrait ? '28px 24px 18px 200px' : '28px 24px 18px 24px',
              minHeight: hasPortrait ? 132 : 112,
              maxHeight: '52vh',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              overflowY: 'auto',
            }}
          >
            <p
              className="font-ui"
              style={{
                fontSize: 15.5,
                lineHeight: 1.62,
                color: '#eaf4ff',
                margin: 0,
                textShadow: '0 1px 4px rgba(0, 0, 0, 0.72)',
              }}
            >
              {data.node.text}
            </p>

            {/* Numbered sharp System choice buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
              {data.node.choices.map((c, idx) => (
                <button
                  key={c.id}
                  data-testid={`dlg-${c.id}`}
                  className="btn-stone font-ui"
                  onClick={() => sendCommand({ type: 'DIALOGUE_CHOICE', choiceId: c.id })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    textAlign: 'left',
                    padding: '9px 14px',
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: 'pointer',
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
        className="panel-stone"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="ТОРГОВЛЯ • БАЛАНС"
          title={
            <>
              Лавка Потерянного короля • <span style={{ color: '#ffe17d' }}>{game.player.gold} G</span>
            </>
          }
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => sendCommand({ type: 'CLOSE_SHOP' })}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              Закрыть
            </button>
          }
        />

        <div
          className="scroll-dark"
          style={{ padding: '16px 20px 18px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16 }}>
            <div>
              <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
                Купить
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                        padding: '8px 11px',
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <div style={{ color: '#edf5ff', fontWeight: 600 }}>{def.name} ({s.count} шт.)</div>
                        <div style={{ fontSize: 12, color: '#9bb4d4', marginTop: 2 }}>{def.description}</div>
                      </div>
                      <button
                        className="btn-stone font-ui"
                        disabled={game.player.gold < s.price}
                        onClick={() => sendCommand({ type: 'SHOP_BUY', itemId: s.itemId, count: 1 })}
                        style={{ padding: '6px 12px', fontSize: 12.5, fontWeight: 800, cursor: 'pointer', flexShrink: 0, marginLeft: 10, color: '#ffe17d', borderColor: 'rgba(255,184,48,0.6)' }}
                      >
                        {s.price} G
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="sys-eyebrow" style={{ color: '#ffe17d', marginBottom: 8 }}>
                Продать из рюкзака
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                        padding: '8px 11px',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ color: '#edf5ff' }}>
                        {def.name} ×{it.count} {it.quality ? `(${it.quality}%)` : ''}
                      </span>
                      <button
                        className="btn-stone font-ui"
                        onClick={() => sendCommand({ type: 'SHOP_SELL', slotIndex: idx, count: 1 })}
                        style={{ padding: '5px 11px', fontSize: 12, fontWeight: 800, cursor: 'pointer', color: '#43e0a4', borderColor: 'rgba(46,214,155,0.6)' }}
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
        className="panel-system"
        style={{ display: 'flex', flexDirection: 'column', maxHeight: '85vh', overflow: 'hidden' }}
      >
        <ModalHeader
          eyebrow="АРХИВ СИСТЕМЫ"
          title="Хроники Лабиринта"
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              Закрыть
            </button>
          }
        />

        <div
          className="scroll-dark"
          style={{ padding: '16px 20px 20px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 16, textAlign: 'center' }}>
            <div className="sys-card" style={{ padding: 11 }}>
              <div className="font-display" style={{ fontSize: 22, color: '#38e8ff' }}>{chronicles.totalAttempts}</div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#9bb4d4' }}>Попыток</div>
            </div>
            <div className="sys-card" style={{ padding: 11 }}>
              <div className="font-display" style={{ fontSize: 22, color: '#ff527e' }}>{chronicles.totalDeaths}</div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#9bb4d4' }}>Смертей</div>
            </div>
            <div className="sys-card" style={{ padding: 11 }}>
              <div className="font-display" style={{ fontSize: 22, color: '#ffe17d' }}>{chronicles.totalClears}</div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#9bb4d4' }}>Прохождений</div>
            </div>
            <div className="sys-card" style={{ padding: 11 }}>
              <div className="font-display" style={{ fontSize: 22, color: '#38e8ff' }}>{chronicles.bestFloor1Turns ?? '—'}</div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#9bb4d4' }}>Рекорд (1 эт.)</div>
            </div>
          </div>

          <div className="sys-eyebrow" style={{ marginBottom: 8 }}>
            Открытые навыки ({chronicles.discoveredSkillIds.length}/{Object.keys(SKILLS).length})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
            {chronicles.discoveredSkillIds.length === 0 ? (
              <span style={{ color: '#6580a4', fontSize: 13 }}>Ещё не открыто ни одного навыка.</span>
            ) : (
              chronicles.discoveredSkillIds.map((id) => (
                <span
                  key={id}
                  style={{
                    padding: '4px 10px',
                    background: 'rgba(6, 15, 32, 0.9)',
                    border: '1px solid rgba(56, 232, 255, 0.65)',
                    clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: '#edf5ff',
                  }}
                >
                  {SKILLS[id]?.name ?? id}
                </span>
              ))
            )}
          </div>

          <div className="sys-eyebrow" style={{ color: '#ff5c86', marginBottom: 8 }}>
            Журнал смертей
          </div>
          {chronicles.deathLog.length === 0 ? (
            <div style={{ color: '#6580a4', fontSize: 13 }}>Пока никто не пал…</div>
          ) : (
            <div className="sys-card" style={{ padding: '4px 12px' }}>
              {chronicles.deathLog.map((d, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 2px',
                    borderBottom: i === chronicles.deathLog.length - 1 ? 'none' : '1px solid rgba(56,232,255,0.14)',
                    fontSize: 13,
                    color: '#edf5ff',
                  }}
                >
                  <strong style={{ color: '#ff6b91' }}>#{d.attempt}</strong> ({d.difficulty === 'true' ? 'Настоящая' : 'Обычная'}) • Ход {d.turn} • {d.cause}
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
      <div className="panel-crimson" style={{ padding: '28px 26px', textAlign: 'center' }}>
        <div className="sys-eyebrow" style={{ color: '#ff99b3', justifyContent: 'center', marginBottom: 8 }}>
          ◆ [ КРИТИЧЕСКОЕ УВЕДОМЛЕНИЕ ]
        </div>
        <div
          className="font-display"
          style={{
            fontSize: 34,
            color: '#ff527e',
            textTransform: 'uppercase',
            marginBottom: 10,
            textShadow: '0 0 22px rgba(255, 53, 104, 0.65)',
          }}
        >
          Вы погибли
        </div>
        <p style={{ color: '#f2f9ff', fontSize: 16, fontWeight: 600 }}>{game.deathCause}</p>
        <p style={{ color: '#9bb4d4', fontSize: 13.5, lineHeight: 1.55 }}>
          Весь лут, статы и навыки этого забега сброшены. Опыт и открытые знания остались в вашей памяти и «Хрониках Лабиринта».
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 22, flexWrap: 'wrap' }}>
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
        className="panel-gold scroll-dark"
        style={{ padding: '26px 24px', textAlign: 'center', overflowY: 'auto', maxHeight: '85vh' }}
      >
        <div className="sys-eyebrow" style={{ color: '#ffe17d', justifyContent: 'center', marginBottom: 8 }}>
          ◆ [ ЭТАП ЗАВЕРШЁН ]
        </div>
        <div
          className="font-display"
          style={{
            fontSize: 32,
            color: '#ffe17d',
            textTransform: 'uppercase',
            marginBottom: 8,
            textShadow: '0 0 20px rgba(255, 184, 48, 0.55)',
          }}
        >
          1-й этаж пройден!
        </div>
        <p style={{ color: '#f2f9ff', fontSize: 15 }}>
          Режим: <strong>{game.difficulty === 'true' ? 'Настоящая' : 'Обычная'}</strong> • Ходов: <strong>{game.turn}</strong> • Уровень: <strong>{game.player.level}</strong>
        </p>
        <div className="sys-card" style={{ textAlign: 'left', borderColor: 'rgba(255,184,48,0.6)', padding: 14, margin: '14px 0', fontSize: 13.5, lineHeight: 1.55 }}>
          <div className="sys-eyebrow" style={{ marginBottom: 6 }}>
            Особые навыки 1-го этажа: {dormantFound.length}/{DORMANT_FLOOR1_SKILL_IDS.length}
          </div>
          <div style={{ color: '#43e0a4', marginBottom: 6 }}>
            Найдено: {dormantFound.map((id) => SKILLS[id]?.name).join(', ') || 'ни одного'}
          </div>
          <div style={{ color: '#f08754' }}>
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
    padding: '12px 14px',
    fontSize: 13,
    lineHeight: 1.52,
    color: '#e6f3ff',
  };
  const keyStyle: React.CSSProperties = {
    color: '#ffe17d',
    fontWeight: 800,
  };

  return (
    <ModalBackdrop onClose={() => setModal('none')} maxWidth={740}>
      <div
        className="panel-system"
        style={{
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '85vh',
          overflow: 'hidden',
        }}
        data-testid="help-modal"
      >
        {/* Fixed Header */}
        <ModalHeader
          eyebrow="СИСТЕМА • РУКОВОДСТВО [H]"
          title="Как играть"
          right={
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              <span className="kbd-key">[Esc]</span>Закрыть
            </button>
          }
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="sys-card" style={cardStyle}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>01 • Движение и шаги</div>
              <div><span style={keyStyle}>WASD / Стрелки / Клик по клетке</span> — ходить по карте.</div>
              <div><span style={keyStyle}>Пробел</span> — пропустить ход на месте.</div>
              <div style={{ color: '#9bb4d4', marginTop: 4 }}>Игра пошаговая: пока вы не сделали ход, враги ждут.</div>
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
                <span style={{ color: '#ff5c86', fontWeight: 800 }}>Красная клетка [!]</span> — враг замахнулся: <strong style={{ color: '#f2f9ff' }}>отойдите в сторону</strong> или нажмите <span style={keyStyle}>B</span> (Блок).
              </div>
              <div style={{ marginTop: 4 }}>
                <span style={keyStyle}>F</span> — наблюдать • <span style={keyStyle}>Q</span> — сменить оружие • <span style={keyStyle}>1–3</span> — активные навыки (настраиваются в <span style={keyStyle}>[K]</span>).
              </div>
              <div style={{ marginTop: 4 }}>
                <span style={keyStyle}>Лук / магия / бросок:</span> выберите действие внизу и кликните по цели.
              </div>
            </div>

            <div className="sys-card" style={cardStyle}>
              <div className="sys-eyebrow" style={{ marginBottom: 6 }}>04 • Лечение и меню</div>
              <div><span style={keyStyle}>I</span> — Рюкзак (вещи, еда, бинты, зелья).</div>
              <div style={{ marginTop: 4 }}>
                <span style={keyStyle}>K</span> — Навыки • <span style={keyStyle}>C</span> — Статус • <span style={keyStyle}>N</span> — Чат • <span style={keyStyle}>Esc</span> — закрыть.
              </div>
              <div style={{ color: '#9bb4d4', marginTop: 4 }}>
                Если часть тела на силуэте пожелтела или покраснела — откройте <span style={keyStyle}>I</span> и полечитесь. В безопасных зонах <strong style={{ color: '#dde2ff' }}>«Отдых»</strong> снимает усталость.
              </div>
            </div>
          </div>

          <div
            className="font-ui"
            style={{
              marginTop: 11,
              padding: '10px 13px',
              background: 'rgba(28, 181, 224, 0.14)',
              border: '1px solid rgba(56, 232, 255, 0.65)',
              clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
              fontSize: 13,
              color: '#dff8ff',
            }}
          >
            <strong style={{ color: '#38e8ff' }}>С чего начать:</strong> подойдите к Сломанному человеку у пещеры на севере деревни и поговорите с ним — он выдаст стартовое снаряжение.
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
            borderTop: '1px solid rgba(56, 232, 255, 0.24)',
            background: 'rgba(5, 10, 22, 0.90)',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <label
            className="font-ui"
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#9bb4d4', cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={hideStartGuide}
              onChange={(e) => setHideStartGuide(e.target.checked)}
              style={{ width: 15, height: 15, accentColor: '#38e8ff', cursor: 'pointer' }}
            />
            Больше не показывать при старте
          </label>
          <button
            className="btn-sys-primary"
            data-testid="btn-close-guide"
            onClick={() => setModal('none')}
            style={{
              padding: '10px 24px',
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
