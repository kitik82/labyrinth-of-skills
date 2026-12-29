/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react';
import { ITEMS } from '../content/items.ts';
import { BLACKSMITH_RECIPES } from '../content/recipes.ts';
import { SKILLS, TITLES } from '../content/skills.ts';
import { BODY_ZONE_LABELS, BODY_ZONES, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, EQUIP_SLOT_LABELS, EQUIP_SLOTS_ALL, getActiveWeapon } from '../core/combat/stats.ts';
import { getDialogueNodeFiltered } from '../core/engine/engine.ts';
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
import type { GameState } from '../core/types/index.ts';

function ModalBackdrop({ children, onClose, zIndex = 50 }: { children: React.ReactNode; onClose?: () => void; zIndex?: number }) {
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
      <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: 880, width: '100%', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>
    </div>
  );
}

function renderEquipDelta(player: GameState['player'], itemId: string) {
  const def = ITEMS[itemId];
  if (!def?.slot) return null;
  const curInst = player.equipment[def.slot];
  const curDef = curInst ? ITEMS[curInst.itemId] : null;
  const diffs: Array<{ label: string; val: number }> = [
    { label: 'АТК', val: def.attackBonus - (curDef?.attackBonus ?? 0) },
    { label: 'ЗАЩ', val: def.defenseBonus - (curDef?.defenseBonus ?? 0) },
    { label: 'HP', val: def.hpBonus - (curDef?.hpBonus ?? 0) },
    { label: 'MP', val: def.mpBonus - (curDef?.mpBonus ?? 0) },
  ].filter((x) => x.val !== 0);
  if (diffs.length === 0) return null;
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', fontSize: 10.5, fontWeight: 700, marginTop: 2 }}>
      {diffs.map((x) => (
        <span key={x.label} style={{ color: x.val > 0 ? '#88c474' : '#ff8288' }}>
          {x.label} {x.val > 0 ? `+${x.val}` : x.val}
        </span>
      ))}
    </div>
  );
}

export function InventoryModal({ game }: { game: GameState }) {
  const { sendCommand, setModal, setTargetingMode } = useGameStore();
  const p = game.player;
  const d = computeDerivedStats(p);

  return (
    <ModalBackdrop onClose={() => setModal('none')}>
      <div className="panel-stone scroll-dark" style={{ padding: 16, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <span className="font-display" style={{ fontSize: 22, color: '#f7d469' }}>
            Рюкзак (20 слотов) • Экипировка
          </span>
          <button className="btn-stone font-ui" onClick={() => setModal('none')} style={{ padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            <span className="kbd-key">[Esc]</span>Закрыть
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1.05fr 1.55fr', gap: 16 }}>
          {/* Left: Live Paper-Doll + Equipment + Attack Breakdown (Iyrak!) */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: 10,
                marginBottom: 10,
                background: '#14121a',
                border: '1px solid #5c524a',
                borderRadius: 3,
              }}
            >
              <HeroSpritePreview
                appearance={p.appearance}
                width={96}
                height={112}
                gear={{
                  activeWeaponId: getActiveWeapon(p)?.itemId ?? null,
                  secondaryWeaponId:
                    (p.activeWeaponSet === 'main' ? p.equipment.beltQuick?.itemId : p.equipment.mainHand?.itemId) ?? null,
                  offHandId: p.equipment.offHand?.itemId ?? null,
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div className="font-display" style={{ fontSize: 17, color: '#f7d469', marginBottom: 4 }}>
                  {p.name}
                </div>
                <div className="font-ui" style={{ fontSize: 12, color: '#cbbba0', marginBottom: 3 }}>
                  {p.appearance.gender === 'female' ? 'Женский' : 'Мужской'} • {getOutfitLabel(p.appearance.outfit)} • Ур. {p.level}
                </div>
                <div className="font-ui" style={{ fontSize: 12, color: '#efe4cc', marginBottom: 2 }}>
                  Рука: {getActiveWeapon(p) ? ITEMS[getActiveWeapon(p)!.itemId]?.name : 'Кулаки'}
                </div>
                <div className="font-ui" style={{ fontSize: 12, color: '#efe4cc', marginBottom: 2 }}>
                  Броня: {p.equipment.armor ? ITEMS[p.equipment.armor.itemId]?.name : 'Без брони'}
                </div>
                <div className="font-ui" style={{ fontSize: 12, color: '#84f0e6' }}>
                  АТК {d.attackPower} • ЗАЩ {d.defense}
                </div>
              </div>
            </div>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#84f0e6', marginBottom: 7 }}>
              НАДЕТАЯ ЭКИПИРОВКА
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              {EQUIP_SLOTS_ALL.map((slot) => {
                const it = p.equipment[slot];
                const def = it ? ITEMS[it.itemId] : null;
                return (
                  <div
                    key={slot}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 10px',
                      background: '#14121a',
                      border: `1px solid ${def ? '#8a6b48' : '#2f2c36'}`,
                      borderRadius: 2,
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, color: '#bfb29c' }}>{EQUIP_SLOT_LABELS[slot]}</div>
                      <div style={{ color: def ? '#efe4cc' : '#78716a', fontWeight: def ? 500 : 400 }}>
                        {def ? `${def.name} ${def.attackBonus ? `(+${def.attackBonus} АТК)` : ''} ${def.defenseBonus ? `(+${def.defenseBonus} ЗАЩ)` : ''} ${def.hpBonus ? `(+${def.hpBonus} HP)` : ''}` : 'Пусто'}
                      </div>
                    </div>
                    {def && (
                      <button
                        className="btn-stone font-ui"
                        onClick={() => sendCommand({ type: 'UNEQUIP_ITEM', slot })}
                        style={{ fontSize: 12, padding: '4px 8px', cursor: 'pointer' }}
                      >
                        Снять
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Attack Power Breakdown (shows Iyrak summing clearly!) */}
            <div className="panel-system" style={{ marginTop: 11, padding: 10, fontSize: 12.5 }}>
              <div className="font-ui" style={{ fontWeight: 700, color: d.iyrakActive ? '#f7d469' : '#84f0e6', marginBottom: 5 }}>
                РАСЧЁТ АТАКИ: {d.attackPower} {d.iyrakActive ? '(Айрак активен!)' : ''}
              </div>
              {d.attackBreakdown.map((part, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#cbbba0', marginBottom: 2 }}>
                  <span>{part.source}</span>
                  <span style={{ color: '#f7d469', fontWeight: 600 }}>+{part.bonus}</span>
                </div>
              ))}
              {!d.iyrakActive && (
                <div style={{ fontSize: 12, color: '#bfb29c', marginTop: 5 }}>
                  Без Техники Айрак учитывается только активное оружие.
                </div>
              )}
            </div>
          </div>

          {/* Right: 20 identical slots */}
          <div>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#84f0e6', marginBottom: 7 }}>
              ИНВЕНТАРЬ (стак до 20) • Золото: <span style={{ color: '#f7d469' }}>{p.gold} G</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7 }}>
              {p.inventory.map((it, idx) => {
                const def = it ? ITEMS[it.itemId] : null;
                return (
                  <div
                    key={idx}
                    title={def ? `${def.name}\n${def.description}${it?.quality ? `\nКачество: ${it.quality}%` : ''}${it?.spoiled ? '\nИСПОРЧЕНО!' : ''}` : 'Пустой слот'}
                    style={{
                      minHeight: 86,
                      background: '#14121a',
                      border: `1px solid ${it?.spoiled ? '#eb3b49' : def ? '#5c5550' : '#2c2933'}`,
                      borderRadius: 2,
                      padding: 7,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      fontSize: 12,
                    }}
                  >
                    {def && it ? (
                      <>
                        <div style={{ color: it.spoiled ? '#ff8288' : '#efe4cc', fontWeight: 500, fontSize: 12.5, lineHeight: 1.25 }}>
                          {def.name}
                        </div>
                        {def.slot && renderEquipDelta(p, def.id)}
                        <div style={{ color: '#d6c8ad', fontSize: 12 }}>
                          ×{it.count} {it.quality !== undefined ? `• ${it.quality}%` : ''}
                        </div>
                        <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                          {def.slot && (
                            <button
                              className="btn-stone font-ui"
                              onClick={() => sendCommand({ type: 'EQUIP_ITEM', slotIndex: idx })}
                              style={{ flex: 1, fontSize: 12, padding: '3px 5px', cursor: 'pointer' }}
                            >
                              Надеть
                            </button>
                          )}
                          {(def.category === 'consumable' || def.category === 'food' || def.category === 'medical') && (
                            <button
                              className="btn-stone font-ui"
                              onClick={() => sendCommand({ type: 'USE_ITEM', slotIndex: idx })}
                              style={{ flex: 1, fontSize: 12, padding: '3px 5px', cursor: 'pointer' }}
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
                              style={{ flex: 1, fontSize: 12, padding: '3px 5px', cursor: 'pointer' }}
                            >
                              Бросок
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <span style={{ color: '#47424d', fontSize: 11 }}>—</span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 6-Zone Detailed Anatomy */}
            <div style={{ marginTop: 12, padding: 10, background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2 }}>
              <div className="font-ui" style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.05em', color: '#efe4cc', marginBottom: 6 }}>
                СОСТОЯНИЕ ЧАСТЕЙ ТЕЛА
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, fontSize: 12.5 }}>
                {BODY_ZONES.map((z) => {
                  const zs = p.anatomy[z];
                  const sev = getZoneSeverity(zs.integrity);
                  const col = sev === 'severe' ? '#ff6b74' : sev === 'moderate' ? '#e07b47' : sev === 'mild' ? '#e5a93c' : '#76b868';
                  return (
                    <div key={z} style={{ padding: '4px 8px', border: `1px solid ${col}`, borderRadius: 2, color: col, fontWeight: 500 }}>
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

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
          {unlocked.map(([id, prog]) => {
            const def = SKILLS[id];
            if (!def) return null;
            const modeMeta = getModeMeta(def.skillMode);
            const isSlottable = def.skillMode === 'active' || def.skillMode === 'hybrid';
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

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13.5, lineHeight: 1.65 }}>
          <div style={{ background: '#14121a', border: '1px solid #3f3a44', borderRadius: 2, padding: 12 }}>
            <div className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', color: '#f7d469', marginBottom: 6 }}>ХАРАКТЕРИСТИКИ</div>
            <div>Уровень: {p.level} (Опыт {p.exp}/{p.expToNext})</div>
            <div>Здоровье: {p.hp}/{d.maxHp} • MP: {p.mp}/{d.maxMp}</div>
            <div>Сила (СИЛ): <span style={{ color: '#f7d469', fontWeight: 700 }}>{d.strength}</span></div>
            <div>Интеллект (ИНТ): <span style={{ color: '#84f0e6', fontWeight: 700 }}>{d.intelligence}</span></div>
            <div>Ловкость (ЛОВ): <span style={{ color: '#88c474', fontWeight: 700 }}>{d.agility}</span></div>
            <div>Атака: +{d.attackPower} • Защита: +{d.defense}</div>
            <div>Точность: {d.accuracy}% • Уклонение: {d.evasion}% • Обзор: {d.fovRadius}</div>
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
          : `${assetsBase}assets/portraits/portrait_broken_man.png`;

  return (
    <ModalBackdrop onClose={() => sendCommand({ type: 'CLOSE_DIALOGUE' })}>
      <div className="panel-stone" style={{ padding: 18 }}>
        <div style={{ display: 'flex', gap: 16 }}>
          {data.npc.id !== 'ancient_stele' && (
            <img
              src={portrait}
              alt={data.npc.name}
              className="pixelated"
              style={{ width: 96, height: 96, border: '2px solid #d4932a', background: '#14121a', flexShrink: 0 }}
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

        <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16 }}>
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
                const qMult = it.quality !== undefined ? 0.5 + (it.quality / 100) * 0.8 : 1.0;
                const price = Math.round(def.sellPrice * qMult);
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
  const { returnToTitle, startNewRun } = useGameStore();
  return (
    <ModalBackdrop>
      <div className="panel-stone" style={{ padding: 28, textAlign: 'center', borderColor: '#eb3b49' }}>
        <div className="font-display" style={{ fontSize: 36, color: '#ff6b6b', marginBottom: 10 }}>
          Вы погибли
        </div>
        <p style={{ color: '#f2e7d2', fontSize: 16 }}>{game.deathCause}</p>
        <p style={{ color: '#b5a892', fontSize: 13.5, lineHeight: 1.55 }}>
          Весь лут, статы и навыки этого забега сброшены. Опыт и открытые знания остались в вашей памяти и «Хрониках Лабиринта».
        </p>
        <EndRunLeaderboardSection game={game} />
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 20 }}>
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
  const floorLabel = game.floor >= 2 ? '2-й этаж пройден!' : '1-й этаж пройден!';

  return (
    <ModalBackdrop>
      <div className="panel-gold scroll-dark" style={{ padding: 26, textAlign: 'center', overflowY: 'auto' }}>
        <div className="font-display" style={{ fontSize: 34, color: '#f7d469', marginBottom: 8 }}>
          {floorLabel}
        </div>
        {game.floor >= 2 && (
          <p style={{ color: '#cbbba0', fontSize: 13.5, marginTop: 0 }}>
            Путь на 3-й этаж пока запечатан. Ваши подвиги вписаны в Хроники.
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
        className="panel-stone scroll-dark"
        style={{ padding: '20px 22px', maxWidth: 740, width: '100%', margin: '0 auto', overflowY: 'auto' }}
        data-testid="help-modal"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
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

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
          <div style={cardStyle}>
            <div className="font-ui" style={cardTitleStyle}>1. Движение и шаги</div>
            <div><span style={keyStyle}>WASD / Стрелки / Клик по клетке</span> — ходить по карте.</div>
            <div><span style={keyStyle}>Пробел</span> — пропустить ход на месте.</div>
            <div style={{ color: '#cbbba0', marginTop: 4 }}>Игра пошаговая: пока вы не сделали ход, враги ждут.</div>
          </div>

          <div style={cardStyle}>
            <div className="font-ui" style={cardTitleStyle}>2. Общение и предметы</div>
            <div><span style={keyStyle}>Шагните прямо</span> в персонажа, сундук или подозрительную стену — либо подойдите рядом и нажмите <span style={keyStyle}>E</span>.</div>
            <div style={{ marginTop: 4 }}><span style={keyStyle}>Подобрать лут:</span> встаньте на мешочек и нажмите <span style={keyStyle}>E</span>.</div>
          </div>

          <div style={cardStyle}>
            <div className="font-ui" style={cardTitleStyle}>3. Как сражаться</div>
            <div><span style={keyStyle}>Ближний бой:</span> шагните прямо в клетку с врагом.</div>
            <div style={{ marginTop: 4 }}><span style={{ color: '#ff8a82', fontWeight: 700 }}>Красная клетка [!]</span> — враг замахнулся: <strong style={{ color: '#fff4d0' }}>отойдите в сторону</strong> или нажмите <span style={keyStyle}>B</span> (Блок), чтобы защититься и открыть врага для сильного ответа.</div>
            <div style={{ marginTop: 4 }}><span style={keyStyle}>F</span> — наблюдать за врагом • <span style={keyStyle}>Q</span> — сменить оружие • <span style={keyStyle}>1–3</span> — активные навыки с панели (настраиваются в <span style={keyStyle}>[K] Навыки</span>).</div>
            <div style={{ marginTop: 4 }}><span style={keyStyle}>Лук / магия / бросок:</span> выберите действие внизу (или в рюкзаке) и кликните по цели.</div>
          </div>

          <div style={cardStyle}>
            <div className="font-ui" style={cardTitleStyle}>4. Лечение и меню</div>
            <div><span style={keyStyle}>I</span> — Рюкзак (надеть вещи, поесть, перевязать рану бинтом, выпить зелье).</div>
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

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 14, flexWrap: 'wrap' }}>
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
