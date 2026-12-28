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
  if (s === 'severe') return '#a82430';
  if (s === 'moderate') return '#a65532';
  if (s === 'mild') return '#8f6a33';
  return '#3c5c3e';
}

/* ═══════════════════════════════════════════════════════════════════════════
 * TOP-LEFT: BORDERLESS MEDALLION & FLOATING VITALS RIBBON
 * ═══════════════════════════════════════════════════════════════════════════ */

export function BodyHud({ game }: { game: GameState }) {
  const { setModal } = useGameStore();
  const p = game.player;
  const d = computeDerivedStats(p);
  const lowHp = p.hp <= 25;

  const zoneTitle = (z: BodyZone) =>
    `${BODY_ZONE_LABELS[z]}: ${p.anatomy[z].integrity}%${p.anatomy[z].bleeding > 0 ? ' (кровоточит!)' : ''}`;

  const bleedCls = (z: BodyZone) => (p.anatomy[z].bleeding > 0 ? 'zone-bleeding' : undefined);

  return (
    <div
      className={lowHp ? 'hud-danger-pulse' : undefined}
      style={{
        position: 'fixed',
        top: 14,
        left: 14,
        zIndex: 20,
        display: 'flex',
        alignItems: 'flex-start',
        gap: 11,
        pointerEvents: 'none',
      }}
    >
      {/* Circular Carved-Bronze Hero Medallion + Overlapping Diamond Level Crest */}
      <div style={{ position: 'relative', flexShrink: 0, pointerEvents: 'auto' }}>
        <button
          type="button"
          onClick={() => setModal('character')}
          title="Изменить внешность и имя персонажа"
          className={`medallion-ring ${lowHp ? 'medallion-ring-danger' : ''}`}
          style={{
            width: 76,
            height: 76,
            border: 'none',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: '50%',
              overflow: 'hidden',
              background: 'radial-gradient(circle at 50% 35%, #18171c 0%, #050507 100%)',
            }}
          >
            <HeroPortraitCanvas appearance={p.appearance} size={68} borderColor="transparent" />
          </div>
        </button>

        {/* Overlapping engraved diamond Level Crest */}
        <div
          title={`Уровень ${p.level}`}
          style={{
            position: 'absolute',
            bottom: -4,
            right: -6,
            zIndex: 4,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            padding: '2px 7px',
            background: 'var(--num-badge-bg)',
            border: '1px solid var(--num-badge-border)',
            clipPath: 'polygon(6px 0, calc(100% - 6px) 0, 100% 50%, calc(100% - 6px) 100%, 6px 100%, 0 50%)',
            boxShadow: '0 3px 10px rgba(0, 0, 0, 0.94)',
            pointerEvents: 'none',
          }}
        >
          <span
            className="font-ui"
            style={{
              fontSize: 9.5,
              fontWeight: 800,
              letterSpacing: '0.03em',
              color: 'var(--num-badge-color)',
              lineHeight: '13px',
              whiteSpace: 'nowrap',
            }}
          >
            Ур. {p.level}
          </span>
        </div>
      </div>

      {/* Borderless Floating Identity, Tapered Vital Ribbons & Micro Status */}
      <div style={{ width: 258, paddingTop: 2, pointerEvents: 'auto' }}>
        {/* Single Engraved Top Line */}
        <div
          className="font-ui"
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 5,
            marginBottom: 5,
            whiteSpace: 'nowrap',
            textShadow: '0 1px 4px rgba(0, 0, 0, 0.98), 0 0 10px rgba(0, 0, 0, 0.92)',
          }}
        >
          <span
            className="font-display"
            style={{
              fontSize: 13.5,
              color: 'var(--text-primary)',
              letterSpacing: '0.035em',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: 96,
              flexShrink: 1,
            }}
          >
            {p.name}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>·</span>
          <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 500 }}>
            День {game.community.day}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>·</span>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--accent-bright)' }}>{p.gold} G</span>
        </div>

        {/* 3 Sleek Tapered Floating Vital Ribbons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <VitalRibbon
            value={p.hp}
            max={d.maxHp}
            widthPct={100}
            height={16}
            fillStart="var(--vital-hp-start)"
            fillEnd="var(--vital-hp-end)"
            edge="var(--vital-hp-edge)"
            label="HP"
          />
          <VitalRibbon
            value={p.mp}
            max={d.maxMp}
            widthPct={92}
            height={14}
            fillStart="var(--vital-mp-start)"
            fillEnd="var(--vital-mp-end)"
            edge="var(--vital-mp-edge)"
            label="MP"
          />
          <VitalRibbon
            value={p.stamina}
            max={d.maxStamina}
            widthPct={84}
            height={14}
            fillStart="var(--vital-st-start)"
            fillEnd="var(--vital-st-end)"
            edge="var(--vital-st-edge)"
            label="СТ"
          />
        </div>

        {/* Compact Circular Anatomy Mini-Badge + Borderless Survival Pips */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <button
            type="button"
            onClick={() => setModal('status')}
            title="Анатомия и статус [C]"
            style={{
              width: 30,
              height: 30,
              padding: 0,
              borderRadius: '50%',
              cursor: 'pointer',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'radial-gradient(circle at 50% 40%, rgba(20, 18, 16, 0.94) 0%, #050507 100%)',
              border: '1px solid rgba(110, 90, 62, 0.56)',
              boxShadow: '0 2px 10px rgba(0, 0, 0, 0.92), inset 0 1px 2px rgba(176, 149, 107, 0.12)',
            }}
          >
            <svg viewBox="0 0 46 58" width="20" height="25" style={{ display: 'block' }}>
              <path
                d="M23 3 C19 3 17.5 6.2 17.5 9.2 C17.5 12.2 19.3 14.5 23 14.5 C26.7 14.5 28.5 12.2 28.5 9.2 C28.5 6.2 27 3 23 3 Z"
                fill={zoneColor(p.anatomy.head.integrity)}
                className={bleedCls('head')}
                stroke="#090a0e"
                strokeWidth="1.6"
              >
                <title>{zoneTitle('head')}</title>
              </path>
              <path
                d="M20.2 14.8 L25.8 14.8 L29.5 16.5 C30.6 17 31 18.2 30.8 19.8 L29.2 34 C29 35.2 28.1 36 26.8 36 L19.2 36 C17.9 36 17 35.2 16.8 34 L15.2 19.8 C15 18.2 15.4 17 16.5 16.5 Z"
                fill={zoneColor(p.anatomy.torso.integrity)}
                className={bleedCls('torso')}
                stroke="#090a0e"
                strokeWidth="1.6"
              >
                <title>{zoneTitle('torso')}</title>
              </path>
              <path
                d="M14.2 17 C11.8 17.5 10.6 19.4 10 22.8 L8.5 31.8 C8.3 33.4 9.5 34.4 10.9 34.2 C12.1 34 12.7 32.8 13.1 31.2 L14.5 22.2 Z"
                fill={zoneColor(p.anatomy.leftArm.integrity)}
                className={bleedCls('leftArm')}
                stroke="#090a0e"
                strokeWidth="1.6"
              >
                <title>{zoneTitle('leftArm')}</title>
              </path>
              <path
                d="M31.8 17 C34.2 17.5 35.4 19.4 36 22.8 L37.5 31.8 C37.7 33.4 36.5 34.4 35.1 34.2 C33.9 34 33.3 32.8 32.9 31.2 L31.5 22.2 Z"
                fill={zoneColor(p.anatomy.rightArm.integrity)}
                className={bleedCls('rightArm')}
                stroke="#090a0e"
                strokeWidth="1.6"
              >
                <title>{zoneTitle('rightArm')}</title>
              </path>
              <path
                d="M16.9 36.6 L22.2 36.6 L21.8 53 C21.8 54.4 20.6 55.2 19.2 55.2 C17.8 55.2 16.9 54.2 16.8 52.8 L16.2 38.6 Z"
                fill={zoneColor(p.anatomy.leftLeg.integrity)}
                className={bleedCls('leftLeg')}
                stroke="#090a0e"
                strokeWidth="1.6"
              >
                <title>{zoneTitle('leftLeg')}</title>
              </path>
              <path
                d="M23.8 36.6 L29.1 36.6 L29.8 38.6 L29.2 52.8 C29.1 54.2 28.2 55.2 26.8 55.2 C25.4 55.2 24.2 54.4 24.2 53 Z"
                fill={zoneColor(p.anatomy.rightLeg.integrity)}
                className={bleedCls('rightLeg')}
                stroke="#090a0e"
                strokeWidth="1.6"
              >
                <title>{zoneTitle('rightLeg')}</title>
              </path>
            </svg>
          </button>

          <div
            className="font-ui"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              fontSize: 10.5,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              textShadow: '0 1px 4px rgba(0, 0, 0, 0.98), 0 0 8px rgba(0, 0, 0, 0.85)',
            }}
          >
            <StatusPip label="Голод" val={Math.round(p.hunger)} warn={p.hunger >= 60} warnColor="#b8763e" />
            <StatusPip label="Боль" val={Math.round(p.pain)} warn={p.pain >= 50} warnColor="#c96f78" />
            <StatusPip label="Разум" val={Math.round(p.mentalFatigue)} warn={p.mentalFatigue >= 60} warnColor="#a592bf" />
            <span style={{ color: '#5c5244', fontSize: 10 }}>·</span>
            <span style={{ fontSize: 10, fontWeight: 600, color: d.iyrakActive ? '#d8d0c0' : '#aba190' }}>
              АТК <strong style={{ color: '#c9b796' }}>{d.attackPower}</strong> · ЗАЩ{' '}
              <strong style={{ color: '#6d9aa8' }}>{d.defense}</strong>
            </span>
            {d.iyrakActive && <span style={{ color: '#9a7f56', fontSize: 10 }}>★</span>}
          </div>
        </div>

        {/* Active Status Chips */}
        {p.statuses.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
            {p.statuses.map((st) => {
              const meta = STATUS_LABELS[st.id];
              return (
                <span
                  key={st.id}
                  className="font-ui"
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: '1px 7px',
                    border: `1px solid ${meta.color}88`,
                    clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                    color: meta.color,
                    background: 'rgba(5, 5, 7, 0.88)',
                    textShadow: '0 1px 3px rgba(0,0,0,0.96)',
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

function VitalRibbon({
  label,
  value,
  max,
  widthPct,
  height,
  fillStart,
  fillEnd,
  edge,
}: {
  label: string;
  value: number;
  max: number;
  widthPct: number;
  height: number;
  fillStart: string;
  fillEnd: string;
  edge: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div style={{ width: `${widthPct}%` }}>
      <div className="vital-ribbon" style={{ height }}>
        <div
          className="vital-ribbon-fill"
          style={{
            width: `${pct}%`,
            background: `linear-gradient(90deg, ${fillStart} 0%, ${fillEnd} 100%)`,
          }}
        >
          {pct > 0 && pct < 100 && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                width: 2,
                height: '100%',
                background: edge,
                boxShadow: `0 0 6px ${edge}`,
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
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            fontSize: height >= 16 ? 10.5 : 9.5,
            fontWeight: 700,
            letterSpacing: '0.02em',
            color: '#f5f8fc',
            textShadow: '0 1px 3px rgba(0, 0, 0, 0.98), 0 0 5px rgba(0, 0, 0, 0.95)',
            paddingRight: 5,
          }}
        >
          <span style={{ opacity: 0.72, fontSize: 8.5, letterSpacing: '0.08em' }}>{label}</span>
          <span>
            {Math.round(value)} / {Math.round(max)}
          </span>
        </span>
      </div>
    </div>
  );
}

function StatusPip({
  label,
  val,
  warn,
  warnColor,
}: {
  label: string;
  val: number;
  warn: boolean;
  warnColor: string;
}) {
  return (
    <span style={{ color: warn ? warnColor : '#8a8070' }}>
      {label}{' '}
      <strong style={{ color: warn ? warnColor : '#c8bfb0', fontWeight: 700 }}>
        {val}%
      </strong>
    </span>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
 * TOP-CENTER LOCATION CREST + TOP-RIGHT CIRCULAR COMPASS & 2×3 PILL GRID
 * ═══════════════════════════════════════════════════════════════════════════ */

export function MinimapPanel({ game }: { game: GameState }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const { setModal, toggleMute, muted, returnToTitle } = useGameStore();

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const W = c.width;
    const H = c.height;
    const cx = W / 2;
    const cy = H / 2;

    // Deep pitch-soot obsidian cartographer background
    const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, W * 0.52);
    bg.addColorStop(0, '#101116');
    bg.addColorStop(1, '#050507');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle concentric compass range rings & crosshair hairlines
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 90, 62, 0.14)';
    ctx.lineWidth = 1;
    for (const r of [W * 0.18, W * 0.34, W * 0.46]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, H);
    ctx.moveTo(0, cy);
    ctx.lineTo(W, cy);
    ctx.stroke();
    ctx.restore();

    // Uniform scale fit so the floor sits cleanly inside the circular compass bezel
    const scale = Math.min((W - 10) / Math.max(1, game.width), (H - 10) / Math.max(1, game.height));
    const drawW = game.width * scale;
    const drawH = game.height * scale;
    const ox = (W - drawW) / 2;
    const oy = (H - drawH) / 2;
    const cell = Math.max(1, Math.ceil(scale));

    for (let y = 0; y < game.height; y++) {
      for (let x = 0; x < game.width; x++) {
        const t = game.tiles[y]![x]!;
        if (t.fog === 0) continue;
        if (t.kind === 'house_wall') ctx.fillStyle = '#4a4136';
        else if (t.kind === 'tree') ctx.fillStyle = '#18241c';
        else if (t.kind === 'lantern') ctx.fillStyle = '#9a7f56';
        else if (t.kind === 'dirt_path') ctx.fillStyle = '#40382e';
        else if (!t.walkable) ctx.fillStyle = '#1e1f25';
        else if (t.sector === 'village') ctx.fillStyle = t.kind === 'cobble' ? '#524d44' : '#263626';
        else if (t.sector === 'life_spring') ctx.fillStyle = '#325c6e';
        else if (t.sector === 'shop') ctx.fillStyle = '#8c724c';
        else if (t.sector === 'boss_arena') ctx.fillStyle = '#681922';
        else if (t.sector === 'deep_warrens') ctx.fillStyle = '#2a2632';
        else ctx.fillStyle = t.fog === 2 ? '#666057' : '#32302c';
        ctx.fillRect(ox + x * scale, oy + y * scale, cell, cell);
      }
    }

    // Landmark beacons
    if (game.player.lifeSpringMarked || game.player.lifeSpringDiscovered) {
      const ls = FLOOR1_LANDMARKS.lifeSpringCenter;
      ctx.fillStyle = '#4a7f91';
      ctx.beginPath();
      ctx.arc(ox + ls.x * scale, oy + ls.y * scale, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const bd = FLOOR1_LANDMARKS.bossDoorPos[0]!;
    ctx.fillStyle = '#a82430';
    ctx.fillRect(ox + bd.x * scale - 2, oy + bd.y * scale - 2, 4, 4);

    // Player glowing compass marker
    const px = ox + game.player.x * scale;
    const py = oy + game.player.y * scale;
    ctx.strokeStyle = 'rgba(154, 127, 86, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d8d0c0';
    ctx.beginPath();
    ctx.arc(px, py, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }, [game, game.turn, game.player.x, game.player.y]);

  const cardinalStyle = {
    position: 'absolute' as const,
    fontFamily: 'var(--font-display)',
    fontSize: 9.5,
    fontWeight: 700,
    lineHeight: 1,
    color: 'var(--accent-text)',
    textShadow: '0 1px 4px rgba(0, 0, 0, 0.98)',
    background: 'radial-gradient(circle, var(--slate-mid) 0%, var(--void) 100%)',
    border: '1px solid var(--grimoire-border)',
    borderRadius: '50%',
    width: 16,
    height: 16,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none' as const,
    zIndex: 5,
  };

  return (
    <>
      {/* Top-Center Floating Gothic Location Crest */}
      <div
        style={{
          position: 'fixed',
          top: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 25,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          pointerEvents: 'auto',
          maxWidth: 'min(480px, calc(100vw - 540px))',
        }}
      >
        <div className="crest-ribbon">
          <span
            aria-hidden="true"
            style={{ width: 28, height: 1, background: 'linear-gradient(90deg, transparent, var(--divider-line))', flexShrink: 0 }}
          />
          <span aria-hidden="true" style={{ fontSize: 7, color: 'var(--eyebrow-color)', flexShrink: 0 }}>
            ◆
          </span>
          <span
            className="font-display"
            style={{
              fontSize: 13.5,
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--text-heading)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textShadow: 'var(--display-shadow)',
            }}
          >
            {getPlayerSectorLabel(game)}
          </span>
          <span aria-hidden="true" style={{ fontSize: 7, color: 'var(--eyebrow-color)', flexShrink: 0 }}>
            ◆
          </span>
          <span
            aria-hidden="true"
            style={{ width: 28, height: 1, background: 'linear-gradient(90deg, var(--divider-line), transparent)', flexShrink: 0 }}
          />
        </div>

        <button
          type="button"
          onClick={toggleMute}
          title={muted ? 'Включить звук' : 'Выключить звук'}
          aria-label={muted ? 'Включить звук' : 'Выключить звук'}
          style={{
            width: 26,
            height: 26,
            padding: 0,
            borderRadius: '50%',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--ui-bg)',
            border: '1px solid var(--pill-border)',
            color: muted ? 'var(--text-muted)' : 'var(--eyebrow-color)',
            flexShrink: 0,
            transition: 'border-color 140ms ease, color 140ms ease',
          }}
        >
          {muted ? (
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <line x1="23" y1="9" x2="17" y2="15" />
              <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>
      </div>

      {/* Top-Right Circular Brass-Bezel Compass Minimap + Compact 2×3 Pill Grid */}
      <div
        style={{
          position: 'fixed',
          top: 12,
          right: 14,
          zIndex: 25,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 11,
          width: 170,
        }}
      >
        <div style={{ position: 'relative', width: 144, height: 144 }}>
          <div className="compass-ring">
            <div
              style={{
                width: 132,
                height: 132,
                borderRadius: '50%',
                overflow: 'hidden',
                background: '#050507',
                position: 'relative',
              }}
            >
              <canvas
                ref={ref}
                width={132}
                height={132}
                className="pixelated"
                style={{ width: '100%', height: '100%', display: 'block' }}
              />
              {/* Inner glass vignette rim */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  boxShadow: 'inset 0 0 18px rgba(0, 0, 0, 0.84), inset 0 2px 6px rgba(140, 114, 76, 0.08)',
                  pointerEvents: 'none',
                }}
              />
            </div>
          </div>

          {/* Outer Bezel Cardinal Pips: С / В / Ю / З */}
          <span aria-hidden="true" style={{ ...cardinalStyle, top: -6, left: '50%', transform: 'translateX(-50%)' }}>
            С
          </span>
          <span aria-hidden="true" style={{ ...cardinalStyle, bottom: -6, left: '50%', transform: 'translateX(-50%)' }}>
            Ю
          </span>
          <span aria-hidden="true" style={{ ...cardinalStyle, left: -6, top: '50%', transform: 'translateY(-50%)' }}>
            З
          </span>
          <span aria-hidden="true" style={{ ...cardinalStyle, right: -6, top: '50%', transform: 'translateY(-50%)' }}>
            В
          </span>
        </div>

        {/* Slim Compact 2×3 Engraved Iron-Bronze Pill Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, width: '100%' }}>
          <button
            type="button"
            className="iron-pill"
            data-testid="btn-open-inventory"
            onClick={() => setModal('inventory')}
          >
            <span className="kbd-key">[I]</span>Вещи
          </button>
          <button
            type="button"
            className="iron-pill"
            data-testid="btn-open-skills"
            onClick={() => setModal('skills')}
          >
            <span className="kbd-key">[K]</span>Навыки
          </button>
          <button
            type="button"
            className="iron-pill"
            data-testid="btn-open-status"
            onClick={() => setModal('status')}
          >
            <span className="kbd-key">[C]</span>Статус
          </button>
          <button
            type="button"
            className="iron-pill"
            data-testid="btn-open-community"
            onClick={() => setModal('community')}
          >
            <span className="kbd-key">[N]</span>Чат
          </button>
          <button type="button" className="iron-pill" onClick={() => setModal('help')}>
            <span className="kbd-key">[H]</span>Помощь
          </button>
          <button type="button" className="iron-pill" onClick={() => void returnToTitle()}>
            Меню
          </button>
        </div>
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
 * TOP-CENTER: SYSTEM TOASTS (4200ms AUTO-DISMISS, MAX 3)
 * ═══════════════════════════════════════════════════════════════════════════ */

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
        position: 'fixed',
        top: 58,
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        zIndex: 30,
        pointerEvents: 'none',
        width: 'min(440px, calc(100vw - 560px))',
        minWidth: 260,
      }}
    >
      {visible.map((t) => {
        const isGold = t.accent === 'gold';
        const isCrimson = t.accent === 'crimson';
        const panelCls = isGold ? 'panel-gold' : isCrimson ? 'panel-crimson' : 'panel-system';
        const glowCls = isGold ? 'sys-glow-gold' : isCrimson ? 'sys-glow-crimson' : 'sys-glow-cyan';
        const accent = isGold ? '#b0956b' : isCrimson ? '#c96f78' : '#9a7f56';
        const headerTag = isGold ? 'ВНИМАНИЕ' : isCrimson ? 'ОПАСНОСТЬ' : 'СИСТЕМА';
        const textColor = isGold ? '#d8d0c0' : isCrimson ? '#e4c4c8' : '#d8d0c0';

        return (
          <div key={t.id} className={`${glowCls} toast-item`} style={{ pointerEvents: 'auto', width: '100%', maxWidth: 420 }}>
            <div
              onClick={() => sendCommand({ type: 'DISMISS_TOAST', id: t.id })}
              className={panelCls}
              style={{
                cursor: 'pointer',
                padding: '6px 14px 7px',
                textAlign: 'left',
              }}
              title="Нажмите, чтобы скрыть"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 2 }}>
                <span
                  className="font-ui"
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    letterSpacing: '0.18em',
                    color: accent,
                    whiteSpace: 'nowrap',
                  }}
                >
                  ◆ {headerTag}
                </span>
                <span
                  aria-hidden="true"
                  style={{
                    flex: 1,
                    height: 1,
                    background: `linear-gradient(90deg, ${accent}66, transparent)`,
                  }}
                />
              </div>
              <div
                className="font-display"
                style={{
                  color: textColor,
                  fontSize: 13,
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                  lineHeight: 1.32,
                  textShadow: '0 1px 4px rgba(0, 0, 0, 0.88)',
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

/* ═══════════════════════════════════════════════════════════════════════════
 * BOTTOM-LEFT: BORDERLESS FADING CHRONICLE FEED
 * ═══════════════════════════════════════════════════════════════════════════ */

export function CombatLogPanel({ game }: { game: GameState }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recent = game.log.slice(-16).reverse();

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [game.log.length]);

  const colorFor = (k: GameState['log'][number]['kind']) => {
    switch (k) {
      case 'system':
        return '#9a7f56';
      case 'skill':
        return '#c9b796';
      case 'damage':
      case 'danger':
        return '#c96f78';
      case 'npc':
        return '#6d9aa8';
      case 'combat':
        return '#d8d0c0';
      default:
        return '#a69d8e';
    }
  };

  return (
    <div
      className="chronicle-scrim chronicle-feed font-ui"
      style={{
        position: 'fixed',
        bottom: 14,
        left: 14,
        width: 280,
        maxHeight: 158,
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        padding: '6px 10px 6px 8px',
        borderRadius: 2,
      }}
    >
      <div
        style={{
          fontSize: 9.5,
          fontWeight: 700,
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          color: 'var(--eyebrow-color)',
          marginBottom: 4,
          textShadow: '0 1px 4px rgba(0, 0, 0, 0.98)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <span>◆ ХРОНИКА · ХОД {game.turn}</span>
        <span
          aria-hidden="true"
          style={{
            flex: 1,
            height: 1,
            background: 'linear-gradient(90deg, var(--divider-line), transparent)',
          }}
        />
      </div>
      <div
        ref={scrollRef}
        className="scroll-dark"
        style={{
          overflowY: 'auto',
          flex: 1,
          fontSize: 11.5,
          lineHeight: 1.42,
          maskImage: 'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 72%, rgba(0,0,0,0.22) 100%)',
          WebkitMaskImage: 'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 72%, rgba(0,0,0,0.22) 100%)',
        }}
      >
        {recent.map((l, idx) => (
          <div
            key={l.id}
            style={{
              color: colorFor(l.kind),
              opacity: idx === 0 ? 1 : idx === 1 ? 0.9 : idx === 2 ? 0.78 : idx === 3 ? 0.64 : 0.48,
              marginBottom: 2.5,
              textShadow: '0 1px 3px rgba(0, 0, 0, 0.98), 0 0 8px rgba(0, 0, 0, 0.94)',
            }}
          >
            <span style={{ color: '#6e6557', fontSize: 10, fontWeight: 700, marginRight: 5 }}>#{l.turn}</span>
            {l.text}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
 * BOTTOM-CENTER: SCULPTED COMMAND ALTAR + TOP-CENTER COMBAT OVERLAYS
 * ═══════════════════════════════════════════════════════════════════════════ */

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

  // Shift top-center overlay stack gracefully below active SystemToasts
  const toastCount = Math.min(3, game.pendingToasts.length);
  const overlayTop = toastCount > 0 ? 58 + toastCount * 62 : 56;
  const weaponLabel = activeDef ? activeDef.name.slice(0, 10) : 'Кулаки';

  return (
    <>
      {/* Top-Center Contextual Overlays Stack (Boss Bar, Targeting, Ainshar, Dive, Sparring) */}
      {(isBossVisible || targetingMode || p.ainsharTrialActive || p.dive.active || (p.sparring.active && p.sparring.betweenPhases)) && (
        <div
          style={{
            position: 'fixed',
            top: overlayTop,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 24,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            pointerEvents: 'none',
            transition: 'top 180ms ease',
            width: 'min(420px, calc(100vw - 540px))',
            minWidth: 280,
          }}
        >
          {/* Boss HP Bar */}
          {isBossVisible && (
            <div className="sys-glow-crimson" style={{ width: '100%', pointerEvents: 'auto' }}>
              <div className="panel-crimson" style={{ padding: '8px 15px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span className="font-display" style={{ fontSize: 13.5, color: '#e8dce0', textTransform: 'uppercase' }}>
                    {isBossVisible.name} {isBossVisible.phase === 2 ? '[ БЕРСЕРК! ]' : ''}
                  </span>
                  <span className="font-ui" style={{ fontSize: 11.5, fontWeight: 700, color: '#c96f78' }}>
                    {isBossVisible.hp} / {isBossVisible.maxHp}
                  </span>
                </div>
                <div
                  className="hud-bar-bevel"
                  style={{ height: 11, borderColor: 'rgba(168,36,48,0.58)', overflow: 'hidden' }}
                >
                  <div
                    style={{
                      width: `${Math.max(0, (isBossVisible.hp / isBossVisible.maxHp) * 100)}%`,
                      height: '100%',
                      background:
                        isBossVisible.phase === 2
                          ? 'linear-gradient(90deg, #5c0f18 0%, #b82836 100%)'
                          : 'linear-gradient(90deg, #4e0c14 0%, #941b28 100%)',
                      boxShadow: 'inset 0 1px 0 rgba(220, 150, 156, 0.25)',
                      transition: 'width 180ms ease',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Targeting Banner */}
          {targetingMode && (
            <div className="sys-glow-gold" style={{ pointerEvents: 'auto' }}>
              <div
                className="panel-system font-ui"
                style={{
                  padding: '6px 16px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase',
                  color: '#d8d0c0',
                  whiteSpace: 'nowrap',
                }}
              >
                ◆ Выберите цель ({targetingMode.kind === 'fireball' ? 'Огненный шар' : targetingMode.kind === 'bow' ? 'Выстрел' : 'Бросок'}) · Esc отмена
              </div>
            </div>
          )}

          {/* Special Ainshar Trial Prompt */}
          {p.ainsharTrialActive && (
            <div className="sys-glow-gold" style={{ pointerEvents: 'auto' }}>
              <div className="panel-gold" style={{ padding: '11px 18px', textAlign: 'center' }}>
                <div className="sys-eyebrow" style={{ color: '#c96f78', justifyContent: 'center', marginBottom: 4 }}>
                  ◆ ИСПЫТАНИЕ АЙНЦХАРА
                </div>
                <div className="font-display" style={{ color: '#dfd7c8', fontSize: 15.5, marginBottom: 9 }}>
                  ВХОДЯЩИЙ УРОН: 35 211!
                </div>
                <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <button
                    className="btn-stone font-ui"
                    onClick={() => sendCommand({ type: 'BLOCK' })}
                    style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <span className="kbd-key">[B]</span>Блок
                  </button>
                  <button
                    className="btn-stone font-ui"
                    onClick={() => sendCommand({ type: 'OBSERVE' })}
                    style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <span className="kbd-key">[F]</span>Смотреть в глаза
                  </button>
                  <button
                    className="btn-stone font-ui"
                    onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 })}
                    style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', color: '#c96f78' }}
                  >
                    Отступить
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Dive Mini-UI */}
          {p.dive.active && (
            <div className="sys-glow-cyan" style={{ pointerEvents: 'auto' }}>
              <div className="panel-system" style={{ padding: '10px 18px', textAlign: 'center' }}>
                <div className="font-display" style={{ color: '#6d9aa8', fontSize: 13.5, marginBottom: 7, textTransform: 'uppercase' }}>
                  ◆ ПОД ВОДОЙ · КИСЛОРОД: {Math.max(0, p.dive.oxygen)} / {p.dive.maxOxygen}
                </div>
                <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <button
                    className="btn-stone font-ui"
                    onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'endure' })}
                    style={{ padding: '6px 11px', fontSize: 12, cursor: 'pointer' }}
                  >
                    Терпеть (-2 O₂)
                  </button>
                  <button
                    className="btn-stone font-ui"
                    onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'strike' })}
                    style={{ padding: '6px 11px', fontSize: 12, cursor: 'pointer' }}
                  >
                    Серия ударов (-3 O₂)
                  </button>
                  <button
                    className="btn-stone font-ui"
                    onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'surface' })}
                    style={{ padding: '6px 11px', fontSize: 12, cursor: 'pointer', borderColor: '#325c6e', color: '#7faab8' }}
                  >
                    Всплыть
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Sparring Phase Transition */}
          {p.sparring.active && p.sparring.betweenPhases && (
            <div className="sys-glow-gold" style={{ pointerEvents: 'auto' }}>
              <div
                className="panel-gold"
                style={{
                  padding: '9px 16px',
                  display: 'flex',
                  gap: 10,
                  alignItems: 'center',
                }}
              >
                <span className="font-display" style={{ color: '#d8d0c0', fontSize: 14, textTransform: 'uppercase' }}>
                  ◆ Фаза {p.sparring.phase}/3 пройдена
                </span>
                <button
                  className="btn-stone font-ui"
                  onClick={() => sendCommand({ type: 'SPAR_CONTINUE' })}
                  style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Продолжить спарринг
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sculpted Bottom-Center Wrought-Iron & Bronze Command Altar */}
      <div
        style={{
          position: 'fixed',
          bottom: 14,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 20,
          maxWidth: 620,
          filter: 'drop-shadow(0 10px 26px rgba(0, 0, 0, 0.85))',
        }}
      >
        <div className="altar-dock">
          {/* Left Wrought-Iron Wing: [Q] Weapon, [F] Набл., [B] Блок */}
          <div className="altar-wing">
            <button
              type="button"
              className="altar-btn"
              onClick={() => sendCommand({ type: 'SWAP_WEAPON' })}
              title="Смена оружия с пояса [Q] (0 TU с Техникой Айрак)"
              style={{ borderColor: 'rgba(140, 114, 76, 0.56)', color: '#d8d0c0', padding: '0 8px' }}
            >
              <span className="kbd-key" style={{ color: '#9a7f56' }}>
                [Q]
              </span>
              {weaponLabel}
            </button>

            {activeDef?.weaponKind === 'bow' && (
              <button
                type="button"
                className="altar-btn"
                onClick={() => setTargetingMode(targetingMode?.kind === 'bow' ? null : { kind: 'bow' })}
                title="Выстрел из лука"
                style={{
                  borderColor: targetingMode?.kind === 'bow' ? '#a82430' : 'rgba(110,90,62,0.44)',
                  color: targetingMode?.kind === 'bow' ? '#ece4d6' : '#c8bfb0',
                  padding: '0 7px',
                }}
              >
                Выстрел
              </button>
            )}

            <button
              type="button"
              className="altar-btn"
              data-testid="btn-observe"
              onClick={() => sendCommand({ type: 'OBSERVE' })}
              style={{ padding: '0 7px' }}
            >
              <span className="kbd-key">[F]</span>Набл.
            </button>
            <button
              type="button"
              className="altar-btn"
              data-testid="btn-block"
              onClick={() => sendCommand({ type: 'BLOCK' })}
              style={{ padding: '0 7px' }}
            >
              <span className="kbd-key">[B]</span>Блок
            </button>
          </div>

          {/* Raised Centerpiece Pedestal: 3 Ornate Active Skill Medallions [1] [2] [3] */}
          <div className="altar-pedestal">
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
                    className="skill-pedestal"
                    style={{
                      cursor: 'pointer',
                      background:
                        'radial-gradient(circle at 50% 42%, #141418 0%, #050507 100%)',
                      border: '1px solid rgba(110, 90, 62, 0.36)',
                      color: '#5a5144',
                    }}
                  >
                    <span
                      className="font-ui"
                      style={{
                        position: 'absolute',
                        top: 2,
                        left: 5,
                        fontSize: 9.5,
                        fontWeight: 700,
                        lineHeight: '11px',
                        color: '#9a7f56',
                      }}
                    >
                      {slotNum}
                    </span>
                    <span className="font-display" style={{ fontSize: 19, lineHeight: 1, color: '#4f463a', userSelect: 'none' }}>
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
                  className="skill-pedestal"
                  style={{
                    cursor: onCd || noMana ? 'not-allowed' : 'pointer',
                    background: isTargetingFire
                      ? 'linear-gradient(180deg, rgba(148,27,40,0.72) 0%, rgba(22,9,12,0.98) 100%)'
                      : 'linear-gradient(180deg, #1b191f 0%, #07070b 100%)',
                    border: `1.5px solid ${isTargetingFire ? '#a82430' : onCd ? '#2d2823' : noMana ? '#5c141c' : '#8c724c'}`,
                    boxShadow: isTargetingFire
                      ? 'inset 0 0 12px rgba(168,36,48,0.52), 0 0 10px rgba(168,36,48,0.34)'
                      : 'inset 0 1px 0 rgba(176,149,107,0.22), inset 0 -2px 6px rgba(0,0,0,0.92), 0 0 8px rgba(140,114,76,0.16)',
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
                        background: 'rgba(5, 5, 7, 0.76)',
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
                          background: 'rgba(22, 19, 16, 0.64)',
                          borderTop: '1px solid rgba(140,114,76,0.62)',
                        }}
                      />
                      <span
                        className="font-display"
                        style={{
                          position: 'relative',
                          fontSize: 18,
                          color: '#d8d0c0',
                          textShadow: '0 1px 4px rgba(0,0,0,0.98)',
                        }}
                      >
                        {cooldown}
                      </span>
                    </div>
                  )}

                  {/* Top-left corner hotkey badge */}
                  <span
                    className="font-ui"
                    style={{
                      position: 'absolute',
                      top: 1,
                      left: 2,
                      fontSize: 9.5,
                      fontWeight: 700,
                      lineHeight: '11px',
                      padding: '1px 4px',
                      color: '#d8d0c0',
                      background: 'linear-gradient(180deg, #594935 0%, #2d241b 100%)',
                      clipPath: 'polygon(2px 0, 100% 0, 100% 100%, 0 100%, 0 2px)',
                      pointerEvents: 'none',
                    }}
                  >
                    {slotNum}
                  </span>

                  {/* Bottom-right abyssal-teal MP cost pip */}
                  {def.manaCost > 0 && (
                    <span
                      className="font-ui"
                      style={{
                        position: 'absolute',
                        bottom: 1,
                        right: 1,
                        fontSize: 8.5,
                        fontWeight: 700,
                        lineHeight: '11px',
                        padding: '1px 3px',
                        color: noMana ? '#c96f78' : '#6d9aa8',
                        background: 'rgba(5, 5, 7, 0.96)',
                        borderTop: `1px solid ${noMana ? '#a82430' : '#325c6e'}`,
                        borderLeft: `1px solid ${noMana ? '#a82430' : '#325c6e'}`,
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

          {/* Right Wrought-Iron Wing: [E] Действ., [␣] Ждать, Contextual Buttons */}
          <div className="altar-wing">
            <button
              type="button"
              className="altar-btn"
              data-testid="btn-interact"
              onClick={() => sendCommand({ type: 'INTERACT' })}
              style={{ padding: '0 7px' }}
            >
              <span className="kbd-key">[E]</span>Действ.
            </button>
            <button
              type="button"
              className="altar-btn"
              onClick={() => sendCommand({ type: 'WAIT' })}
              title="Пропустить ход [Пробел]"
              style={{ padding: '0 7px' }}
            >
              <span className="kbd-key">[Пробел]</span>Ждать
            </button>

            {tile?.sector === 'life_spring' && (
              <button
                type="button"
                className="altar-btn"
                onClick={() => sendCommand({ type: 'DRINK_SPRING' })}
                style={{ borderColor: '#325c6e', color: '#7faab8', padding: '0 7px' }}
              >
                Вода
              </button>
            )}
            {tile?.kind === 'water_deep' && !p.dive.active && (
              <button
                type="button"
                className="altar-btn"
                onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'start' })}
                style={{ borderColor: '#325c6e', color: '#7faab8', padding: '0 7px' }}
              >
                Нырнуть
              </button>
            )}
            {inSafe && (
              <button
                type="button"
                className="altar-btn"
                onClick={() => sendCommand({ type: 'REST' })}
                style={{ borderColor: '#5c5070', color: '#b8aed0', padding: '0 7px' }}
              >
                Отдых
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
