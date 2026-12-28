import { useEffect, useRef } from 'react';
import { FLOOR1_LANDMARKS } from '../content/floors/floor01.ts';
import { ITEMS } from '../content/items.ts';
import { SKILLS } from '../content/skills.ts';
import { BODY_ZONE_LABELS, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, getActiveWeapon, getPlayerSectorLabel, isSkillUnlocked } from '../core/combat/stats.ts';
import { STATUS_LABELS } from '../core/combat/statuses.ts';
import { isSafeZoneSector } from '../core/world/grid.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import { SkillIcon } from './SkillIcon.tsx';
import type { BodyZone, GameState } from '../core/types/index.ts';

export const ACTIVE_SKILL_ORDER = [
  'fireball',
  'breathless',
  'breathless_attack',
  'deflection',
  'unyielding_will',
  'counter',
] as const;

function zoneColor(integrity: number): string {
  const s = getZoneSeverity(integrity);
  if (s === 'severe') return '#ff3568';
  if (s === 'moderate') return '#f07842';
  if (s === 'mild') return '#ffb830';
  return '#2ed69b';
}

export function BodyHud({ game }: { game: GameState }) {
  const { setModal } = useGameStore();
  const p = game.player;
  const d = computeDerivedStats(p);

  const zoneTitle = (z: BodyZone) =>
    `${BODY_ZONE_LABELS[z]}: ${p.anatomy[z].integrity}%${p.anatomy[z].bleeding > 0 ? ' (кровоточит!)' : ''}`;

  const bleedCls = (z: BodyZone) => (p.anatomy[z].bleeding > 0 ? 'zone-bleeding' : undefined);

  return (
    <div
      className={p.hp <= 25 ? 'hud-danger-pulse' : 'sys-glow-cyan'}
      style={{
        position: 'absolute',
        top: 10,
        left: 10,
        width: 326,
        zIndex: 20,
      }}
    >
      <div
        className="panel-stone"
        style={{
          padding: '10px 12px 11px',
          boxShadow:
            p.hp <= 25
              ? 'inset 0 0 0 1.4px rgba(255, 53, 104, 0.85), inset 0 0 22px rgba(255, 53, 104, 0.16)'
              : undefined,
        }}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 9 }}>
          {/* Chamfered HD Portrait (clickable to customize appearance!) */}
          <div
            onClick={() => setModal('character')}
            title="Изменить внешность и имя персонажа"
            style={{
              cursor: 'pointer',
              padding: 2,
              background:
                p.hp <= 25
                  ? 'linear-gradient(135deg, #ff99b3 0%, #ff3568 55%, #8a1030 100%)'
                  : 'linear-gradient(135deg, #b5f8ff 0%, #38e8ff 50%, #15406b 100%)',
              clipPath: 'polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)',
              flexShrink: 0,
              filter:
                p.hp <= 25
                  ? 'drop-shadow(0 0 10px rgba(255,53,104,0.55))'
                  : 'drop-shadow(0 0 10px rgba(56,232,255,0.34))',
            }}
          >
            <HeroPortraitCanvas
              appearance={p.appearance}
              size={58}
              borderColor={p.hp <= 25 ? '#ff3568' : '#071326'}
            />
          </div>

          {/* Sculpted 6-Zone Holographic Body Scan Silhouette */}
          <div
            onClick={() => setModal('inventory')}
            title="Анатомия (6 зон) — нажмите для лечения"
            style={{
              width: 46,
              height: 60,
              position: 'relative',
              cursor: 'pointer',
              flexShrink: 0,
              clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
              background:
                'repeating-linear-gradient(0deg, rgba(56,232,255,0.06) 0, rgba(56,232,255,0.06) 1px, transparent 1px, transparent 5px), ' +
                'radial-gradient(circle at 50% 45%, rgba(28,181,224,0.20), rgba(5,10,22,0.92))',
              border: '1px solid rgba(56, 232, 255, 0.36)',
            }}
          >
            <svg viewBox="0 0 46 58" width="44" height="58" style={{ display: 'block', margin: '0 auto' }}>
              <path
                d="M23 3 C19 3 17.5 6.2 17.5 9.2 C17.5 12.2 19.3 14.5 23 14.5 C26.7 14.5 28.5 12.2 28.5 9.2 C28.5 6.2 27 3 23 3 Z"
                fill={zoneColor(p.anatomy.head.integrity)}
                className={bleedCls('head')}
                stroke="#07101f"
                strokeWidth="1.2"
              >
                <title>{zoneTitle('head')}</title>
              </path>
              <path
                d="M20.2 14.8 L25.8 14.8 L29.5 16.5 C30.6 17 31 18.2 30.8 19.8 L29.2 34 C29 35.2 28.1 36 26.8 36 L19.2 36 C17.9 36 17 35.2 16.8 34 L15.2 19.8 C15 18.2 15.4 17 16.5 16.5 Z"
                fill={zoneColor(p.anatomy.torso.integrity)}
                className={bleedCls('torso')}
                stroke="#07101f"
                strokeWidth="1.2"
              >
                <title>{zoneTitle('torso')}</title>
              </path>
              <path
                d="M14.2 17 C11.8 17.5 10.6 19.4 10 22.8 L8.5 31.8 C8.3 33.4 9.5 34.4 10.9 34.2 C12.1 34 12.7 32.8 13.1 31.2 L14.5 22.2 Z"
                fill={zoneColor(p.anatomy.leftArm.integrity)}
                className={bleedCls('leftArm')}
                stroke="#07101f"
                strokeWidth="1.2"
              >
                <title>{zoneTitle('leftArm')}</title>
              </path>
              <path
                d="M31.8 17 C34.2 17.5 35.4 19.4 36 22.8 L37.5 31.8 C37.7 33.4 36.5 34.4 35.1 34.2 C33.9 34 33.3 32.8 32.9 31.2 L31.5 22.2 Z"
                fill={zoneColor(p.anatomy.rightArm.integrity)}
                className={bleedCls('rightArm')}
                stroke="#07101f"
                strokeWidth="1.2"
              >
                <title>{zoneTitle('rightArm')}</title>
              </path>
              <path
                d="M16.9 36.6 L22.2 36.6 L21.8 53 C21.8 54.4 20.6 55.2 19.2 55.2 C17.8 55.2 16.9 54.2 16.8 52.8 L16.2 38.6 Z"
                fill={zoneColor(p.anatomy.leftLeg.integrity)}
                className={bleedCls('leftLeg')}
                stroke="#07101f"
                strokeWidth="1.2"
              >
                <title>{zoneTitle('leftLeg')}</title>
              </path>
              <path
                d="M23.8 36.6 L29.1 36.6 L29.8 38.6 L29.2 52.8 C29.1 54.2 28.2 55.2 26.8 55.2 C25.4 55.2 24.2 54.4 24.2 53 Z"
                fill={zoneColor(p.anatomy.rightLeg.integrity)}
                className={bleedCls('rightLeg')}
                stroke="#07101f"
                strokeWidth="1.2"
              >
                <title>{zoneTitle('rightLeg')}</title>
              </path>
              <path d="M20.5 6 C21.6 4.8 24.2 4.8 25.4 6" stroke="rgba(220,248,255,0.48)" strokeWidth="0.9" fill="none" strokeLinecap="round" />
              <path d="M18.5 19 L27.5 19" stroke="rgba(220,248,255,0.32)" strokeWidth="0.9" strokeLinecap="round" />
            </svg>
          </div>

          {/* Name, Level Badge, Gold & Combat Stats (clean non-truncating layout) */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span
                className="font-display"
                style={{
                  fontSize: 15.5,
                  color: '#f2f9ff',
                  letterSpacing: '0.03em',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {p.name}
              </span>
              <span
                className="font-ui"
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#041222',
                  background: 'linear-gradient(135deg, #b5f8ff 0%, #38e8ff 100%)',
                  padding: '1px 7px',
                  clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                Ур. {p.level}
              </span>
            </div>

            <div
              className="font-ui"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 11.5,
                color: '#9bb4d4',
                marginTop: 4,
                gap: 6,
              }}
            >
              <span style={{ whiteSpace: 'nowrap' }}>
                {game.difficulty === 'true' ? 'Настоящая' : 'Обычная'} • День {game.community.day}
              </span>
              <span style={{ fontWeight: 800, color: '#ffe17d', whiteSpace: 'nowrap' }}>
                {p.gold} G
              </span>
            </div>

            <div
              className="font-ui"
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: d.iyrakActive ? '#ffe17d' : '#dff0ff',
                marginTop: 4,
                display: 'flex',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <span>АТК <strong style={{ color: '#38e8ff' }}>{d.attackPower}</strong></span>
              <span style={{ color: '#2b4a70' }}>|</span>
              <span>ЗАЩ <strong style={{ color: '#7ef0ff' }}>{d.defense}</strong></span>
              {d.iyrakActive && <span style={{ color: '#ffe17d', fontSize: 11 }}>★ Айрак</span>}
            </div>
          </div>
        </div>

        {/* HP / MP / Stamina Bars with geometric sheen */}
        <Bar label="HP" value={p.hp} max={d.maxHp} color="#e62552" glow="#ff4d7a" />
        <Bar label="MP" value={p.mp} max={d.maxMp} color="#1cb5e0" glow="#38e8ff" />
        <Bar label="СТ" value={p.stamina} max={d.maxStamina} color="#26c485" glow="#4ee8ac" />

        {/* Survival Meters */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginTop: 8 }}>
          <MiniMeter label="Голод" val={Math.round(p.hunger)} color="#ffd166" warn={p.hunger >= 60} />
          <MiniMeter label="Боль" val={Math.round(p.pain)} color="#ff5c86" warn={p.pain >= 50} />
          <MiniMeter label="Разум" val={Math.round(p.mentalFatigue)} color="#b3a1ff" warn={p.mentalFatigue >= 60} />
        </div>

        {/* Active Status Chips */}
        {p.statuses.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
            {p.statuses.map((st) => {
              const meta = STATUS_LABELS[st.id];
              return (
                <span
                  key={st.id}
                  className="font-ui"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    border: `1px solid ${meta.color}`,
                    clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                    color: meta.color,
                    background: 'rgba(5, 10, 22, 0.9)',
                  }}
                >
                  {meta.name} {st.turns}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Bar({
  label,
  value,
  max,
  color,
  glow,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  glow: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 5 }}>
      <span
        className="font-ui"
        style={{
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: '0.08em',
          width: 24,
          color: '#9bb4d4',
        }}
      >
        {label}
      </span>
      <div
        className="hud-bar-bevel"
        style={{
          flex: 1,
          height: 19,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: `${pct}%`,
            height: '100%',
            background: `linear-gradient(180deg, ${glow} 0%, ${color} 42%, ${color}aa 100%)`,
            boxShadow: `inset 0 1px 0 rgba(255,255,255,0.42), 0 0 12px ${glow}66`,
            transition: 'width 160ms ease',
            overflow: 'hidden',
          }}
        >
          {/* Angled geometric highlight sheen */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'repeating-linear-gradient(-60deg, rgba(255,255,255,0.10) 0px, rgba(255,255,255,0.10) 6px, transparent 6px, transparent 14px)',
            }}
          />
          {pct > 0 && pct < 100 && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                width: 2,
                height: '100%',
                background: '#ffffff',
                opacity: 0.78,
              }}
            />
          )}
        </div>
        <span
          className="font-ui"
          style={{
            position: 'absolute',
            inset: 0,
            textAlign: 'center',
            fontSize: 11.5,
            fontWeight: 800,
            lineHeight: '17px',
            color: '#f6fbff',
            textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.85)',
          }}
        >
          {Math.round(value)} / {Math.round(max)}
        </span>
      </div>
    </div>
  );
}

function MiniMeter({ label, val, color, warn }: { label: string; val: number; color: string; warn: boolean }) {
  return (
    <div
      style={{
        background: warn ? 'rgba(42, 10, 22, 0.88)' : 'rgba(6, 12, 24, 0.86)',
        border: `1px solid ${warn ? '#ff3568' : 'rgba(56, 232, 255, 0.24)'}`,
        clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
        padding: '4px 5px',
        textAlign: 'center',
        boxShadow: warn ? 'inset 0 0 10px rgba(255, 53, 104, 0.28)' : undefined,
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: warn ? '#ff99b3' : '#8ea8c9',
          marginBottom: 1,
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 800, color }} className="font-ui">
        {val}%
      </div>
    </div>
  );
}

export function MinimapPanel({ game }: { game: GameState }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const { setModal, toggleMute, muted, returnToTitle } = useGameStore();

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#040812';
    ctx.fillRect(0, 0, c.width, c.height);

    for (let y = 0; y < game.height; y++) {
      for (let x = 0; x < game.width; x++) {
        const t = game.tiles[y]![x]!;
        if (t.fog === 0) continue;
        if (t.kind === 'house_wall') ctx.fillStyle = '#334a73';
        else if (t.kind === 'tree') ctx.fillStyle = '#112c30';
        else if (t.kind === 'lantern') ctx.fillStyle = '#38e8ff';
        else if (t.kind === 'dirt_path') ctx.fillStyle = '#3a4e70';
        else if (!t.walkable) ctx.fillStyle = '#16223d';
        else if (t.sector === 'village') ctx.fillStyle = t.kind === 'cobble' ? '#3d5278' : '#1b3e42';
        else if (t.sector === 'life_spring') ctx.fillStyle = '#38e8ff';
        else if (t.sector === 'shop') ctx.fillStyle = '#ffd04a';
        else if (t.sector === 'boss_arena') ctx.fillStyle = '#7e1434';
        else if (t.sector === 'deep_warrens') ctx.fillStyle = '#2b2d4d';
        else ctx.fillStyle = t.fog === 2 ? '#59749e' : '#2f405f';
        ctx.fillRect(x * 2, y * 2, 2, 2);
      }
    }

    if (game.player.lifeSpringMarked || game.player.lifeSpringDiscovered) {
      const ls = FLOOR1_LANDMARKS.lifeSpringCenter;
      ctx.fillStyle = '#38e8ff';
      ctx.fillRect(ls.x * 2 - 2, ls.y * 2 - 2, 6, 6);
    }
    const bd = FLOOR1_LANDMARKS.bossDoorPos[0]!;
    ctx.fillStyle = '#ff3568';
    ctx.fillRect(bd.x * 2 - 1, bd.y * 2 - 1, 4, 4);

    ctx.fillStyle = '#f4faff';
    ctx.fillRect(game.player.x * 2 - 1, game.player.y * 2 - 1, 4, 4);
  }, [game, game.turn, game.player.x, game.player.y]);

  return (
    <div
      className="sys-glow-cyan"
      style={{ position: 'absolute', top: 10, right: 10, width: 256, zIndex: 25 }}
    >
      <div className="panel-system" style={{ padding: '10px 10px 11px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6 }}>
          <div style={{ minWidth: 0 }}>
            <div className="sys-eyebrow" style={{ fontSize: 9.5, letterSpacing: '0.14em', marginBottom: 1 }}>
              ◆ ЛОКАЦИЯ
            </div>
            <div
              className="font-display"
              style={{
                fontSize: 13.5,
                color: '#edf5ff',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {getPlayerSectorLabel(game)}
            </div>
          </div>
          <button
            onClick={toggleMute}
            title="Звук"
            style={{
              background: 'rgba(10, 22, 44, 0.85)',
              border: '1px solid rgba(56, 232, 255, 0.35)',
              clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
              color: '#edf5ff',
              cursor: 'pointer',
              fontSize: 13,
              width: 28,
              height: 28,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>

        <div
          style={{
            padding: 1,
            background: 'linear-gradient(135deg, rgba(56,232,255,0.85), rgba(20,56,96,0.5), rgba(56,232,255,0.65))',
            clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
          }}
        >
          <canvas
            ref={ref}
            width={game.width * 2}
            height={game.height * 2}
            className="pixelated"
            style={{
              width: '100%',
              height: 'auto',
              background: '#040812',
              clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
              display: 'block',
            }}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 8 }}>
          <button className="btn-stone font-ui" data-testid="btn-open-inventory" onClick={() => setModal('inventory')} style={{ fontSize: 12, padding: '6px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
            <span className="kbd-key">[I]</span>Рюкзак
          </button>
          <button className="btn-stone font-ui" data-testid="btn-open-skills" onClick={() => setModal('skills')} style={{ fontSize: 12, padding: '6px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
            <span className="kbd-key">[K]</span>Навыки
          </button>
          <button className="btn-stone font-ui" data-testid="btn-open-status" onClick={() => setModal('status')} style={{ fontSize: 12, padding: '6px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
            <span className="kbd-key">[C]</span>Статус
          </button>
          <button
            className="btn-stone font-ui"
            data-testid="btn-open-community"
            onClick={() => setModal('community')}
            style={{ fontSize: 12, padding: '6px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}
          >
            <span className="kbd-key">[N]</span>Чат
          </button>
          <button className="btn-stone font-ui" onClick={() => setModal('help')} style={{ fontSize: 12, padding: '6px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
            <span className="kbd-key">[H]</span>Помощь
          </button>
          <button className="btn-stone font-ui" onClick={() => void returnToTitle()} style={{ fontSize: 12, padding: '6px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
            Меню
          </button>
        </div>
      </div>
    </div>
  );
}

export function SystemToasts({ game }: { game: GameState }) {
  const { sendCommand } = useGameStore();
  const timersRef = useRef<Map<number, number>>(new Map());
  const visible = game.pendingToasts.slice(-3);

  useEffect(() => {
    const timers = timersRef.current;
    const activeIds = new Set(game.pendingToasts.map((t) => t.id));

    // Schedule auto-dismiss once per toast id (never resets older toasts!)
    for (const t of game.pendingToasts) {
      if (!timers.has(t.id)) {
        const tid = window.setTimeout(() => {
          timers.delete(t.id);
          useGameStore.getState().sendCommand({ type: 'DISMISS_TOAST', id: t.id });
        }, 4200);
        timers.set(t.id, tid);
      }
    }

    for (const [id, tid] of timers.entries()) {
      if (!activeIds.has(id)) {
        window.clearTimeout(tid);
        timers.delete(id);
      }
    }
  }, [game.pendingToasts]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const tid of timers.values()) window.clearTimeout(tid);
      timers.clear();
    };
  }, []);

  if (visible.length === 0) return null;

  return (
    <div
      style={{
        position: 'absolute',
        top: 14,
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        zIndex: 30,
        pointerEvents: 'none',
        width: 'min(480px, calc(100vw - 600px))',
        minWidth: 280,
      }}
    >
      {visible.map((t) => {
        const isGold = t.accent === 'gold';
        const isCrimson = t.accent === 'crimson';
        const panelCls = isGold ? 'panel-gold' : isCrimson ? 'panel-crimson' : 'panel-system';
        const glowCls = isGold ? 'sys-glow-gold' : isCrimson ? 'sys-glow-crimson' : 'sys-glow-cyan';
        const accent = isGold ? '#ffd166' : isCrimson ? '#ff527e' : '#38e8ff';
        const headerTag = isGold ? 'ВНИМАНИЕ' : isCrimson ? 'ОПАСНОСТЬ' : 'СИСТЕМА';
        const textColor = isGold ? '#fff0b3' : isCrimson ? '#ffd0dc' : '#e6faff';

        return (
          <div key={t.id} className={`${glowCls} toast-item`} style={{ pointerEvents: 'auto', width: '100%', maxWidth: 440 }}>
            <div
              onClick={() => sendCommand({ type: 'DISMISS_TOAST', id: t.id })}
              className={panelCls}
              style={{
                cursor: 'pointer',
                padding: '7px 16px 9px',
                textAlign: 'left',
              }}
              title="Нажмите, чтобы скрыть"
            >
              {/* Micro System Alert Header */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3 }}>
                <span
                  className="font-ui"
                  style={{
                    fontSize: 9.5,
                    fontWeight: 800,
                    letterSpacing: '0.18em',
                    color: accent,
                    textShadow: `0 0 8px ${accent}99`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  [ ◆ {headerTag} ]
                </span>
                <span
                  aria-hidden="true"
                  style={{
                    flex: 1,
                    height: 1,
                    background: `linear-gradient(90deg, ${accent}88, transparent)`,
                  }}
                />
              </div>
              <div
                className="font-display"
                style={{
                  color: textColor,
                  fontSize: 13.5,
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                  lineHeight: 1.35,
                  textShadow: `0 0 10px ${accent}44`,
                }}
              >
                {t.text}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CombatLogPanel({ game }: { game: GameState }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recent = game.log.slice(-16).reverse();

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [game.log.length]);

  const colorFor = (k: GameState['log'][number]['kind']) => {
    switch (k) {
      case 'system':
        return '#38e8ff';
      case 'skill':
        return '#ffe17d';
      case 'damage':
      case 'danger':
        return '#ff6b91';
      case 'npc':
        return '#b8dfff';
      case 'combat':
        return '#edf5ff';
      default:
        return '#9bb4d4';
    }
  };

  return (
    <div
      className="sys-glow-cyan"
      style={{
        position: 'absolute',
        bottom: 10,
        right: 10,
        width: 392,
        maxHeight: 196,
        zIndex: 20,
      }}
    >
      <div
        className="panel-stone font-ui"
        style={{
          maxHeight: 196,
          display: 'flex',
          flexDirection: 'column',
          fontSize: 12.5,
          lineHeight: 1.46,
        }}
      >
        <div
          className="font-ui"
          style={{
            padding: '5px 13px',
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: '#38e8ff',
            borderBottom: '1px solid rgba(56, 232, 255, 0.25)',
            background: 'rgba(6, 15, 32, 0.65)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>◆ Журнал событий</span>
          <span style={{ color: '#8ea8c9' }}>Ход {game.turn}</span>
        </div>
        <div
          ref={scrollRef}
          className="scroll-dark"
          style={{
            overflowY: 'auto',
            padding: '7px 13px 9px',
            flex: 1,
          }}
        >
          {recent.map((l, idx) => (
            <div key={l.id} style={{ color: colorFor(l.kind), opacity: idx === 0 ? 1 : 0.82, marginBottom: 3 }}>
              <span style={{ color: '#5c789e', fontSize: 11, fontWeight: 700, marginRight: 6 }}>#{l.turn}</span>
              {l.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HotbarDock({ game }: { game: GameState }) {
  const { sendCommand, setTargetingMode, targetingMode, setModal } = useGameStore();
  const p = game.player;
  const activeWeapon = getActiveWeapon(p);
  const activeDef = activeWeapon ? ITEMS[activeWeapon.itemId] : null;
  const inSafe = isSafeZoneSector(game.currentSector);
  const tile = game.tiles[p.y]?.[p.x];
  const isBossVisible = game.monsters.find((m) => m.isBoss && m.alive && game.tiles[m.y]?.[m.x]?.fog === 2);

  const rawSlots = p.equippedActiveSkills ?? [null, null, null];
  const equippedSlots: Array<string | null> = [rawSlots[0] ?? null, rawSlots[1] ?? null, rawSlots[2] ?? null];

  return (
    <>
      {/* Boss HP bar at top center */}
      {isBossVisible && (
        <div
          className="sys-glow-crimson"
          style={{
            position: 'absolute',
            top: 66,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 390,
            zIndex: 22,
          }}
        >
          <div className="panel-crimson" style={{ padding: '9px 16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
              <span className="font-display" style={{ fontSize: 14.5, color: '#fff2f6', textTransform: 'uppercase' }}>
                {isBossVisible.name} {isBossVisible.phase === 2 ? '[ БЕРСЕРК! ]' : ''}
              </span>
              <span className="font-ui" style={{ fontSize: 12, fontWeight: 800, color: '#ff99b3' }}>
                {isBossVisible.hp} / {isBossVisible.maxHp}
              </span>
            </div>
            <div
              className="hud-bar-bevel"
              style={{ height: 12, borderColor: 'rgba(255,53,104,0.55)', overflow: 'hidden' }}
            >
              <div
                style={{
                  width: `${Math.max(0, (isBossVisible.hp / isBossVisible.maxHp) * 100)}%`,
                  height: '100%',
                  background:
                    isBossVisible.phase === 2
                      ? 'linear-gradient(180deg, #ff7a9d 0%, #ff2558 100%)'
                      : 'linear-gradient(180deg, #ff547d 0%, #c91844 100%)',
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4), 0 0 12px rgba(255,53,104,0.68)',
                  transition: 'width 160ms ease',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Special Ainshar Trial Prompt */}
      {p.ainsharTrialActive && (
        <div
          className="sys-glow-gold"
          style={{
            position: 'absolute',
            bottom: 92,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 35,
          }}
        >
          <div className="panel-gold" style={{ padding: '12px 20px', textAlign: 'center' }}>
            <div className="sys-eyebrow" style={{ color: '#ff99b3', justifyContent: 'center', marginBottom: 4 }}>
              ◆ [ ИСПЫТАНИЕ АЙНЦХАРА ]
            </div>
            <div className="font-display" style={{ color: '#ffe6ec', fontSize: 16, marginBottom: 10 }}>
              ВХОДЯЩИЙ УРОН: 35 211!
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'BLOCK' })} style={{ padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                <span className="kbd-key">[B]</span>Блок
              </button>
              <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'OBSERVE' })} style={{ padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                <span className="kbd-key">[F]</span>Смотреть в глаза
              </button>
              <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 })} style={{ padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', color: '#ff99b3' }}>
                Отступить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dive Mini-UI */}
      {p.dive.active && (
        <div
          className="sys-glow-cyan"
          style={{
            position: 'absolute',
            bottom: 92,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 35,
          }}
        >
          <div className="panel-system" style={{ padding: '12px 20px', textAlign: 'center' }}>
            <div className="font-display" style={{ color: '#7ef0ff', fontSize: 14.5, marginBottom: 8, textTransform: 'uppercase' }}>
              ◆ ПОД ВОДОЙ • КИСЛОРОД: {Math.max(0, p.dive.oxygen)} / {p.dive.maxOxygen}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'endure' })} style={{ padding: '7px 12px', fontSize: 12.5, cursor: 'pointer' }}>
                Терпеть (-2 O₂)
              </button>
              <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'strike' })} style={{ padding: '7px 12px', fontSize: 12.5, cursor: 'pointer' }}>
                Серия ударов (-3 O₂)
              </button>
              <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'surface' })} style={{ padding: '7px 12px', fontSize: 12.5, cursor: 'pointer', borderColor: '#38e8ff', color: '#b5f8ff' }}>
                Всплыть
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sparring phase transition */}
      {p.sparring.active && p.sparring.betweenPhases && (
        <div
          className="sys-glow-gold"
          style={{
            position: 'absolute',
            bottom: 92,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 35,
          }}
        >
          <div
            className="panel-gold"
            style={{
              padding: '11px 18px',
              display: 'flex',
              gap: 12,
              alignItems: 'center',
            }}
          >
            <span className="font-display" style={{ color: '#ffe17d', fontSize: 15, textTransform: 'uppercase' }}>
              ◆ Фаза {p.sparring.phase}/3 пройдена
            </span>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'SPAR_CONTINUE' })} style={{ padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
              Продолжить спарринг
            </button>
          </div>
        </div>
      )}

      {/* Main Bottom Tactical Dock */}
      <div
        className="sys-glow-cyan"
        style={{
          position: 'absolute',
          bottom: 10,
          left: 10,
          zIndex: 20,
          maxWidth: 'calc(100vw - 418px)',
        }}
      >
        <div
          className="panel-stone"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 11px',
            flexWrap: 'wrap',
          }}
        >
          {/* Active Weapon Switcher */}
          <button
            className="btn-stone font-ui"
            onClick={() => sendCommand({ type: 'SWAP_WEAPON' })}
            title="Смена оружия с пояса [Q] (0 TU с Техникой Айрак)"
            style={{ padding: '7px 11px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', borderColor: 'rgba(255, 184, 48, 0.78)', color: '#ffe699' }}
          >
            <span className="kbd-key" style={{ color: '#ffd166' }}>[Q]</span>{activeDef ? activeDef.name.slice(0, 12) : 'Кулаки'}
          </button>

          {/* Bow fire toggle */}
          {activeDef?.weaponKind === 'bow' && (
            <button
              className="btn-stone font-ui"
              onClick={() => setTargetingMode(targetingMode?.kind === 'bow' ? null : { kind: 'bow' })}
              style={{
                padding: '7px 11px',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
                borderColor: targetingMode?.kind === 'bow' ? '#ffd04a' : 'rgba(56,232,255,0.34)',
              }}
            >
              🎯 Выстрел
            </button>
          )}

          {/* Core Actions */}
          <button className="btn-stone font-ui" data-testid="btn-observe" onClick={() => sendCommand({ type: 'OBSERVE' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer' }}>
            <span className="kbd-key">[F]</span>Набл.
          </button>
          <button className="btn-stone font-ui" data-testid="btn-block" onClick={() => sendCommand({ type: 'BLOCK' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer' }}>
            <span className="kbd-key">[B]</span>Блок
          </button>
          <button className="btn-stone font-ui" data-testid="btn-interact" onClick={() => sendCommand({ type: 'INTERACT' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer' }}>
            <span className="kbd-key">[E]</span>Действ.
          </button>
          <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'WAIT' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer' }}>
            <span className="kbd-key">[␣]</span>Ждать
          </button>

          {/* Contextual Safe Zone Buttons */}
          {tile?.sector === 'life_spring' && (
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DRINK_SPRING' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer', borderColor: '#38e8ff', color: '#b5f8ff' }}>
              Вода
            </button>
          )}
          {tile?.kind === 'water_deep' && !p.dive.active && (
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'start' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer', borderColor: '#38e8ff', color: '#b5f8ff' }}>
              Нырнуть
            </button>
          )}
          {inSafe && (
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'REST' })} style={{ padding: '7px 10px', fontSize: 12.5, cursor: 'pointer', borderColor: '#8d9bff', color: '#dde2ff' }}>
              Отдых
            </button>
          )}

          {/* Electric cyan vertical divider */}
          <div
            aria-hidden="true"
            style={{
              width: 1,
              height: 44,
              margin: '0 4px',
              background: 'linear-gradient(180deg, rgba(56,232,255,0.06) 0%, rgba(56,232,255,0.82) 50%, rgba(56,232,255,0.06) 100%)',
              flexShrink: 0,
            }}
          />

          {/* Holographic 3-Slot Illustrated Active Skill Panel [1] [2] [3] */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
            {equippedSlots.map((rawId, idx) => {
              const id = rawId && SKILLS[rawId] && isSkillUnlocked(p, rawId) ? rawId : null;
              const slotNum = idx + 1;

              if (!id) {
                return (
                  <button
                    key={`slot-${idx}`}
                    type="button"
                    data-testid={`skill-slot-${slotNum}`}
                    onClick={() => setModal('skills')}
                    title={`Пустой слот [${slotNum}] — нажмите, чтобы открыть навыки [K]`}
                    style={{
                      width: 52,
                      height: 52,
                      padding: 0,
                      clipPath: 'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                      position: 'relative',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background:
                        'linear-gradient(135deg, rgba(56,232,255,0.38) 0px, rgba(56,232,255,0.38) 5.4px, transparent 6px) top left / 14px 14px no-repeat, ' +
                        'radial-gradient(circle at 50% 45%, #0e1c38 0%, #060b18 100%)',
                      border: '1px solid rgba(56, 232, 255, 0.28)',
                      color: '#4e6c94',
                      flexShrink: 0,
                    }}
                  >
                    <span
                      className="font-ui"
                      style={{
                        position: 'absolute',
                        top: 2,
                        left: 5,
                        fontSize: 9.5,
                        fontWeight: 800,
                        lineHeight: '11px',
                        color: '#38e8ff',
                      }}
                    >
                      {slotNum}
                    </span>
                    <span className="font-display" style={{ fontSize: 21, lineHeight: 1, color: '#39557a', userSelect: 'none' }}>
                      +
                    </span>
                  </button>
                );
              }

              const def = SKILLS[id]!;
              const sk = p.skills[id];
              const isFire = id === 'fireball';
              const isTargetingFire = isFire && targetingMode?.kind === 'fireball';
              const noMana = p.mp < def.manaCost;
              const cooldown = sk?.cooldown ?? 0;
              const onCd = cooldown > 0;
              const cdMax = Math.max(1, def.cooldownTurns || cooldown);
              const cdPct = onCd ? Math.min(100, Math.max(14, Math.round((cooldown / cdMax) * 100))) : 0;
              const tooltipDesc = def.activeDescription ?? def.description;
              const costText = def.manaCost > 0 ? `${def.manaCost} MP` : '0 MP';

              return (
                <button
                  key={`slot-${idx}`}
                  type="button"
                  data-testid={`skill-slot-${slotNum}`}
                  disabled={onCd || noMana}
                  onClick={() => {
                    if (isFire) {
                      setTargetingMode(targetingMode?.kind === 'fireball' ? null : { kind: 'fireball' });
                    } else {
                      sendCommand({ type: 'USE_SKILL', skillId: id });
                    }
                  }}
                  title={`${def.name} [${slotNum}] • ${costText}${onCd ? ` • Перезарядка: ${cooldown} х.` : ''}\n${tooltipDesc}`}
                  style={{
                    width: 52,
                    height: 52,
                    padding: 0,
                    clipPath: 'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                    position: 'relative',
                    overflow: 'hidden',
                    cursor: onCd || noMana ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: isTargetingFire
                      ? 'linear-gradient(180deg, rgba(199,31,74,0.68) 0%, rgba(28,8,18,0.96) 100%)'
                      : 'linear-gradient(180deg, #13284d 0%, #071124 100%)',
                    border: `1.5px solid ${isTargetingFire ? '#ff3568' : onCd ? '#293e5e' : noMana ? '#7a2540' : '#38e8ff'}`,
                    boxShadow: isTargetingFire
                      ? 'inset 0 0 14px rgba(255,53,104,0.55)'
                      : 'inset 0 1px 0 rgba(185,246,255,0.42), inset 0 -2px 4px rgba(0,0,0,0.72)',
                    flexShrink: 0,
                  }}
                >
                  <SkillIcon skillId={id} size={36} dim={onCd || noMana} />

                  {/* Cooldown veil + vertical sweep */}
                  {onCd && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(4, 8, 18, 0.62)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: `${cdPct}%`,
                          background: 'rgba(10, 24, 48, 0.56)',
                          borderTop: '1px solid rgba(56,232,255,0.65)',
                        }}
                      />
                      <span
                        className="font-display"
                        style={{
                          position: 'relative',
                          fontSize: 18,
                          color: '#f2f9ff',
                          textShadow: '0 1px 4px rgba(0,0,0,0.95), 0 0 8px rgba(56,232,255,0.65)',
                        }}
                      >
                        {cooldown}
                      </span>
                    </div>
                  )}

                  {/* Top-left corner keycap */}
                  <span
                    className="font-ui"
                    style={{
                      position: 'absolute',
                      top: 1,
                      left: 2,
                      fontSize: 9.5,
                      fontWeight: 800,
                      lineHeight: '11px',
                      padding: '1px 4px',
                      color: '#041222',
                      background: '#ffe17d',
                      clipPath: 'polygon(3px 0, 100% 0, 100% 100%, 0 100%, 0 3px)',
                      pointerEvents: 'none',
                    }}
                  >
                    {slotNum}
                  </span>

                  {/* Bottom-right MP badge */}
                  {def.manaCost > 0 && (
                    <span
                      className="font-ui"
                      style={{
                        position: 'absolute',
                        bottom: 1,
                        right: 1,
                        fontSize: 8.5,
                        fontWeight: 800,
                        lineHeight: '11px',
                        padding: '1px 3px',
                        color: noMana ? '#ff99b3' : '#7ef0ff',
                        background: 'rgba(4, 10, 22, 0.94)',
                        borderTop: `1px solid ${noMana ? '#ff3568' : '#38e8ff'}`,
                        borderLeft: `1px solid ${noMana ? '#ff3568' : '#38e8ff'}`,
                        pointerEvents: 'none',
                      }}
                    >
                      {def.manaCost}MP
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Targeting banner */}
      {targetingMode && (
        <div
          className="sys-glow-cyan"
          style={{
            position: 'absolute',
            top: 118,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
          }}
        >
          <div
            className="panel-system font-ui"
            style={{
              padding: '7px 18px',
              fontSize: 12.5,
              fontWeight: 800,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: '#8cf2ff',
            }}
          >
            ◆ Выберите цель ({targetingMode.kind === 'fireball' ? 'Огненный шар' : targetingMode.kind === 'bow' ? 'Выстрел' : 'Бросок'}) • Esc отмена
          </div>
        </div>
      )}
    </>
  );
}
