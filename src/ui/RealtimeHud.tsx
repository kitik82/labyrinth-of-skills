import { useEffect, useRef, useState } from 'react';
import { getFloorDef } from '../content/floors/index.ts';
import { ITEMS } from '../content/items.ts';
import { SKILLS } from '../content/skills.ts';
import { BODY_ZONE_LABELS, getZoneSeverity } from '../core/combat/anatomy.ts';
import {
  computeDerivedStats,
  getActiveWeapon,
  getActiveWeaponSkillId,
  getPlayerSectorLabel,
} from '../core/combat/stats.ts';
import { STATUS_LABELS } from '../core/combat/statuses.ts';
import { getRealtimeHudSkills } from '../core/realtime/index.ts';
import {
  getWeaponAnimStyle,
  type RealtimeState,
  type RtHudSkillSlot,
  type WeaponAnimStyle,
} from '../core/realtime/types.ts';
import { isSafeZoneSector } from '../core/world/grid.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import { SkillIcon } from './SkillIcon.tsx';
import type { BodyZone, GameState, ItemDef } from '../core/types/index.ts';

const HEAVY_STAMINA_COST = 16;

function getWeaponShortLabel(def: ItemDef | null | undefined): string {
  if (!def) return 'Кулаки';
  if (def.id === 'heavy_greatsword') return 'Двуруч.';
  if (def.id === 'goblin_lord_glaive') return 'Глефа';
  switch (getWeaponAnimStyle(def)) {
    case 'sword':
      return 'Меч';
    case 'dagger':
      return 'Кинжал';
    case 'spear':
      return 'Копьё';
    case 'bow':
      return 'Лук';
    case 'staff':
      return 'Посох';
    case 'shield':
      return 'Щит';
    case 'unarmed':
    default:
      return 'Кулаки';
  }
}

function zoneGradientId(integrity: number): string {
  const s = getZoneSeverity(integrity);
  if (s === 'severe') return 'url(#anatSevere)';
  if (s === 'moderate') return 'url(#anatModerate)';
  if (s === 'mild') return 'url(#anatMild)';
  return 'url(#anatHealthy)';
}

function zoneStrokeColor(integrity: number): string {
  const s = getZoneSeverity(integrity);
  if (s === 'severe') return '#ff7a85';
  if (s === 'moderate') return '#f09e68';
  if (s === 'mild') return '#f2c86c';
  return '#7fb37a';
}

function fmtCd(sec: number): string {
  if (sec >= 9.95) return String(Math.ceil(sec));
  if (sec > 0.05) return sec.toFixed(1);
  return '';
}

/** Tracks a delayed gold/ivory damage drain trail that snaps up on heal/regen. */
function useSmoothedTrail(pct: number, resetKey?: string | null): { trailPct: number; snap: boolean } {
  const [trailPct, setTrailPct] = useState(pct);
  const [snap, setSnap] = useState(true);
  const timerRef = useRef<number | null>(null);
  const latestPctRef = useRef(pct);
  const prevKeyRef = useRef<string | null | undefined>(resetKey);
  const trailRef = useRef(pct);

  latestPctRef.current = pct;

  useEffect(() => {
    if (prevKeyRef.current !== resetKey) {
      prevKeyRef.current = resetKey;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      trailRef.current = pct;
      setSnap(true);
      setTrailPct(pct);
      return;
    }

    if (pct >= trailRef.current - 0.1) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      trailRef.current = pct;
      setSnap(true);
      setTrailPct(pct);
      return;
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const target = latestPctRef.current;
      trailRef.current = target;
      setSnap(false);
      setTrailPct(target);
    }, 200);
  }, [pct, resetKey]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return { trailPct: Math.max(pct, trailPct), snap };
}

/** Builds a clean clockwise pie wedge starting at 12 o'clock. */
function pieSlicePath(cx: number, cy: number, r: number, frac: number): string {
  const clamped = Math.max(0, Math.min(1, frac));
  const angle = clamped * Math.PI * 2 - Math.PI / 2;
  const x = cx + r * Math.cos(angle);
  const y = cy + r * Math.sin(angle);
  const largeArc = clamped > 0.5 ? 1 : 0;
  return `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${x.toFixed(3)} ${y.toFixed(3)} Z`;
}

/** SVG conic/radial cooldown sweep overlay used on action dock slots. */
function CooldownSweep({ pct, sec, compact = false }: { pct: number; sec: number; compact?: boolean }) {
  const frac = Math.max(0, Math.min(1, pct / 100));
  const r = 18;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - frac);

  return (
    <div className={compact ? 'rt-util-cd-badge' : 'rt-cd-overlay'}>
      <svg className="rt-cd-svg" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="19" fill="rgba(8, 6, 13, 0.36)" />
        {frac >= 0.995 ? (
          <circle cx="20" cy="20" r="18.5" fill="rgba(10, 8, 16, 0.72)" />
        ) : (
          <path d={pieSlicePath(20, 20, 18.5, frac)} fill="rgba(10, 8, 16, 0.74)" />
        )}
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="rgba(247, 212, 105, 0.16)"
          strokeWidth={compact ? 3 : 2}
        />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke={compact ? '#84f0e6' : '#f7d469'}
          strokeWidth={compact ? 3.2 : 2.1}
          strokeDasharray={`${circumference.toFixed(2)}`}
          strokeDashoffset={`${dashOffset.toFixed(2)}`}
          strokeLinecap="round"
          transform="rotate(-90 20 20)"
        />
      </svg>
      <span className={compact ? undefined : 'rt-cd-num'} style={compact ? { fontSize: 9, fontWeight: 800, color: '#a2faff', position: 'relative', zIndex: 1 } : undefined}>
        {compact ? Math.ceil(sec) : fmtCd(sec)}
      </span>
    </div>
  );
}

function WeaponGlyph({ style, size = 24 }: { style: WeaponAnimStyle; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="wpSteel" x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9aa7b8" />
          <stop offset="55%" stopColor="#eef4fc" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id="wpBrass" x1="4" y1="14" x2="12" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffe498" />
          <stop offset="100%" stopColor="#a86d24" />
        </linearGradient>
      </defs>
      {style === 'bow' ? (
        <>
          <path d="M7 20C14 16 17 10 17 4" stroke="url(#wpBrass)" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M7 20L17 4" stroke="#f5ebd6" strokeWidth="1" strokeOpacity="0.72" />
          <path d="M5 13L18.5 9.8" stroke="#f7d469" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M15.6 8.1L19.1 9.6L16.3 11.9" fill="#fff6da" />
        </>
      ) : style === 'staff' ? (
        <>
          <path d="M5 19.5L15 8.5" stroke="#c89a5c" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="16.5" cy="6.6" r="3.4" fill="#ff943d" stroke="#ffe7a4" strokeWidth="1.1" />
          <circle cx="16.5" cy="6.6" r="1.4" fill="#fffbe0" />
        </>
      ) : style === 'dagger' ? (
        <>
          <path d="M7.5 16.5L17.5 6.5L16 10.5L9.5 17Z" fill="url(#wpSteel)" stroke="#14121a" strokeWidth="0.9" strokeLinejoin="round" />
          <path d="M6.3 13.8L10.2 17.7" stroke="url(#wpBrass)" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M4.5 19.5L7.6 16.4" stroke="#8a5a32" strokeWidth="2.2" strokeLinecap="round" />
        </>
      ) : style === 'spear' ? (
        <>
          <path d="M4 20L14.5 9.5" stroke="#b38452" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M13.5 10.5L20.2 3.8L17.2 11.2L12.8 6.8Z" fill="url(#wpSteel)" stroke="#14121a" strokeWidth="0.9" strokeLinejoin="round" />
        </>
      ) : style === 'shield' ? (
        <path
          d="M12 3.2L19.2 6.4V12C19.2 16.6 15.9 19.6 12 21.2C8.1 19.6 4.8 16.6 4.8 12V6.4L12 3.2Z"
          fill="#4a586e"
          stroke="url(#wpBrass)"
          strokeWidth="1.7"
        />
      ) : style === 'unarmed' ? (
        <>
          <rect x="6" y="8" width="12" height="10" rx="3" fill="#dcb990" stroke="#14121a" strokeWidth="1.1" />
          <path d="M9 8V12M12 8V12M15 8V12" stroke="#7d5c3b" strokeWidth="1.2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M6 18L19 5" stroke="url(#wpSteel)" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M6.3 13.3L10.7 17.7" stroke="url(#wpBrass)" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M4.5 19.5L7.6 16.4" stroke="#7c4e2d" strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="4.1" cy="19.9" r="1.45" fill="#f7d469" />
        </>
      )}
    </svg>
  );
}

function HeavyStrikeGlyph({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="heavyBlade" x1="12" y1="3" x2="12" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff8dc" />
          <stop offset="60%" stopColor="#f5be6b" />
          <stop offset="100%" stopColor="#cf6d28" />
        </linearGradient>
      </defs>
      <path d="M3.5 19.5L9.8 14L7.8 21" stroke="#f79f40" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16.2 14L20.5 19.5L15 20.4" stroke="#f79f40" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 2.8L16.2 7.2L13.1 15.2H10.9L7.8 7.2L12 2.8Z" fill="url(#heavyBlade)" stroke="#14121a" strokeWidth="1.1" strokeLinejoin="round" />
      <circle cx="12" cy="16.8" r="2.7" fill="#ff7338" opacity="0.92" />
      <circle cx="12" cy="16.8" r="1.1" fill="#fff2be" />
    </svg>
  );
}

function DashGlyph({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="dashCrystal" x1="11" y1="5" x2="21" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#eaffff" />
          <stop offset="55%" stopColor="#6be6f2" />
          <stop offset="100%" stopColor="#2692ad" />
        </linearGradient>
      </defs>
      <path d="M2.5 8H10.5M1.8 12H12.8M3.5 16H9.8" stroke="#7ce8f5" strokeWidth="1.75" strokeLinecap="round" opacity="0.72" />
      <path d="M11.6 5.5L21.2 12L11.6 18.5L14.8 12L11.6 5.5Z" fill="url(#dashCrystal)" stroke="#0f151e" strokeWidth="1.05" strokeLinejoin="round" />
    </svg>
  );
}

function ShieldBlockGlyph({ active, size = 24 }: { active: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="shieldIdle" x1="5" y1="3" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#586a84" />
          <stop offset="100%" stopColor="#232b3a" />
        </linearGradient>
        <linearGradient id="shieldActive" x1="5" y1="3" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e2b44e" />
          <stop offset="100%" stopColor="#6d4618" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.8L19.6 6.1V11.9C19.6 16.6 16.2 19.7 12 21.4C7.8 19.7 4.4 16.6 4.4 11.9V6.1L12 2.8Z"
        fill={active ? 'url(#shieldActive)' : 'url(#shieldIdle)'}
        stroke={active ? '#ffefb0' : '#a8c8e6'}
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path d="M12 5.6V18.8" stroke={active ? '#fff8d6' : '#d2e2f2'} strokeWidth="1.3" opacity="0.82" />
      <circle cx="12" cy="11.4" r="2.2" fill={active ? '#fff8d6' : '#e2effa'} />
    </svg>
  );
}

function SenseGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M2.2 12C5 7 8.4 5.2 12 5.2C15.6 5.2 19 7 21.8 12C19 17 15.6 18.8 12 18.8C8.4 18.8 5 17 2.2 12Z"
        fill="#162e36"
        stroke="#7cebf2"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3.6" fill="#ffd970" stroke="#14121a" strokeWidth="1" />
      <circle cx="12" cy="12" r="1.4" fill="#10141c" />
    </svg>
  );
}

function SwapGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 9H19L15.4 5.4" stroke="#f7d469" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 15H5L8.6 18.6" stroke="#d4c6ad" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RtBar({
  label,
  value,
  max,
  gradient,
}: {
  label: string;
  value: number;
  max: number;
  gradient: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  const { trailPct, snap } = useSmoothedTrail(pct, label);

  return (
    <div className="rt-bar-row">
      <span className="rt-bar-label">{label}</span>
      <div className="hud-bar-bevel rt-bar-track">
        <div
          className="rt-bar-trail"
          style={{
            width: `${trailPct}%`,
            transition: snap ? 'none' : 'width 580ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
        <div
          className="rt-bar-fill"
          style={{
            width: `${pct}%`,
            background: gradient,
          }}
        />
        <span className="rt-bar-text">{`${Math.round(value)} / ${Math.round(max)}`}</span>
      </div>
    </div>
  );
}

function RtMiniBadge({
  label,
  val,
  color,
  warn,
}: {
  label: string;
  val: number;
  color: string;
  warn: boolean;
}) {
  return (
    <div className={`rt-mini-badge${warn ? ' rt-mini-badge--warn' : ''}`}>
      <span className="rt-mini-label">{label}</span>
      <span className="rt-mini-val" style={{ color }}>
        {val}%
      </span>
      <span
        className="rt-mini-meter"
        style={{
          width: `${Math.max(0, Math.min(100, val))}%`,
          background: warn ? 'linear-gradient(90deg, #b81d31, #ff6c76)' : color,
        }}
      />
    </div>
  );
}

function RtHeroStatusCard({ rt }: { rt: RealtimeState }) {
  const { setModal } = useGameStore();
  const buffPeaksRef = useRef<Map<string, number>>(new Map());
  const p = rt.core.player;
  const d = computeDerivedStats(p);
  const maxHp = rt.playerMaxHpCached || d.maxHp;
  const maxMp = rt.playerMaxMpCached || d.maxMp;
  const maxSt = rt.playerMaxStCached || d.maxStamina;
  const danger = maxHp > 0 && p.hp / maxHp <= 0.25;

  const zoneTitle = (z: BodyZone) =>
    `${BODY_ZONE_LABELS[z]}: ${p.anatomy[z].integrity}%${p.anatomy[z].bleeding > 0 ? ' (кровоточит!)' : ''}`;
  const bleedCls = (z: BodyZone) => (p.anatomy[z].bleeding > 0 ? 'zone-bleeding' : undefined);

  const buffs: Array<{ key: string; label: string; color: string; timer?: number }> = [];
  if (rt.player.buffBreathlessTimer > 0) {
    buffs.push({ key: 'rt_breathless', label: 'Задержка дыхания', color: '#58d5e5', timer: rt.player.buffBreathlessTimer });
  }
  if (rt.player.buffDeflectTimer > 0) {
    buffs.push({ key: 'rt_deflect', label: 'Отклонение', color: '#95bcd9', timer: rt.player.buffDeflectTimer });
  }
  if (rt.player.buffUnyieldingTimer > 0) {
    buffs.push({ key: 'rt_unyielding', label: 'Несгибаемость', color: '#f0be4d', timer: rt.player.buffUnyieldingTimer });
  }
  if (rt.player.buffPowerTimer > 0) {
    buffs.push({ key: 'rt_power', label: 'Ярость', color: '#ff7380', timer: rt.player.buffPowerTimer });
  }
  if (rt.player.buffCounterTimer > 0) {
    buffs.push({ key: 'rt_counter', label: 'Контратака', color: '#f7d469', timer: rt.player.buffCounterTimer });
  }
  if (rt.player.observeActiveTimer > 0) {
    buffs.push({ key: 'rt_observe', label: 'Чутьё', color: '#6cdbe8', timer: rt.player.observeActiveTimer });
  }
  if (rt.player.bleedTimer > 0) {
    buffs.push({ key: 'rt_bleed', label: 'Кровотечение', color: '#ff6b74', timer: rt.player.bleedTimer });
  }
  if (rt.player.burnTimer > 0) {
    buffs.push({ key: 'rt_burn', label: 'Ожог', color: '#ff9642', timer: rt.player.burnTimer });
  }
  if (rt.player.poisonTimer > 0) {
    buffs.push({ key: 'rt_poison', label: 'Яд', color: '#9ee05e', timer: rt.player.poisonTimer });
  }
  if (rt.player.snareTimer > 0) {
    buffs.push({ key: 'rt_snare', label: 'Обездвижен', color: '#e5be7a', timer: rt.player.snareTimer });
  }
  if ((p.weaponPoisonTurns ?? 0) > 0) {
    buffs.push({ key: 'wp_poison', label: 'Яд на клинке', color: '#76e05e' });
  }
  if ((p.armorFortifyBonus ?? 0) > 0) {
    buffs.push({ key: 'armor_chitin', label: `Хитин +${p.armorFortifyBonus}`, color: '#f7d469' });
  }

  const coveredStatusIds = new Set<string>();
  if (rt.player.buffBreathlessTimer > 0) coveredStatusIds.add('breathless');
  if (rt.player.buffDeflectTimer > 0) coveredStatusIds.add('deflection');
  if (rt.player.buffUnyieldingTimer > 0) coveredStatusIds.add('unyielding_will');
  if (rt.player.buffPowerTimer > 0) {
    coveredStatusIds.add('rage');
    coveredStatusIds.add('breathless_attack');
  }
  if (rt.player.buffCounterTimer > 0) coveredStatusIds.add('counter');

  for (const st of p.statuses) {
    if (coveredStatusIds.has(st.id)) continue;
    const meta = STATUS_LABELS[st.id];
    if (meta) buffs.push({ key: `st_${st.id}`, label: meta.name, color: meta.color });
  }

  // Track peak duration for smooth buff countdown strips
  const activeKeys = new Set<string>();
  for (const b of buffs) {
    activeKeys.add(b.key);
    if (b.timer !== undefined && b.timer > 0) {
      const prev = buffPeaksRef.current.get(b.key) ?? 0;
      if (b.timer > prev) buffPeaksRef.current.set(b.key, b.timer);
    }
  }
  for (const key of Array.from(buffPeaksRef.current.keys())) {
    if (!activeKeys.has(key)) buffPeaksRef.current.delete(key);
  }

  return (
    <div className={`panel-stone font-ui rt-hero-card${danger ? ' hud-danger-pulse' : ''}`}>
      <div className="rt-hero-top">
        <button
          type="button"
          className={`rt-portrait-btn${danger ? ' rt-portrait-btn--danger' : ''}`}
          onClick={() => setModal('character')}
          title="Облик и имя персонажа"
        >
          <HeroPortraitCanvas
            appearance={p.appearance}
            size={48}
            borderColor={danger ? '#eb3b49' : '#261e18'}
          />
        </button>

        <button
          type="button"
          className="rt-anatomy-btn"
          onClick={() => setModal('inventory')}
          title="Анатомия (6 зон) — открыть рюкзак и лечение [I]"
        >
          <svg viewBox="0 0 46 58" width="36" height="48" style={{ display: 'block' }}>
            <defs>
              <linearGradient id="anatHealthy" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#72ab6a" />
                <stop offset="100%" stopColor="#355a33" />
              </linearGradient>
              <linearGradient id="anatMild" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ebb84e" />
                <stop offset="100%" stopColor="#8d5d16" />
              </linearGradient>
              <linearGradient id="anatModerate" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#e5864c" />
                <stop offset="100%" stopColor="#8a3c1a" />
              </linearGradient>
              <linearGradient id="anatSevere" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f25763" />
                <stop offset="100%" stopColor="#8b1724" />
              </linearGradient>
              <filter id="anatGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="0" dy="0" stdDeviation="1.4" floodColor="#d4a259" floodOpacity="0.22" />
              </filter>
            </defs>
            <g filter="url(#anatGlow)">
              <path
                d="M23 3 C19 3 17.5 6.2 17.5 9.2 C17.5 12.2 19.3 14.5 23 14.5 C26.7 14.5 28.5 12.2 28.5 9.2 C28.5 6.2 27 3 23 3 Z"
                fill={zoneGradientId(p.anatomy.head.integrity)}
                className={bleedCls('head')}
                stroke={zoneStrokeColor(p.anatomy.head.integrity)}
                strokeWidth="0.9"
              >
                <title>{zoneTitle('head')}</title>
              </path>
              <path
                d="M20.2 15 L25.8 15 L29.5 16.7 C30.6 17.2 31 18.4 30.8 20 L29.2 34 C29 35.2 28.1 36 26.8 36 L19.2 36 C17.9 36 17 35.2 16.8 34 L15.2 20 C15 18.4 15.4 17.2 16.5 16.7 Z"
                fill={zoneGradientId(p.anatomy.torso.integrity)}
                className={bleedCls('torso')}
                stroke={zoneStrokeColor(p.anatomy.torso.integrity)}
                strokeWidth="0.9"
              >
                <title>{zoneTitle('torso')}</title>
              </path>
              <path
                d="M14.2 17.2 C11.8 17.7 10.6 19.6 10 23 L8.5 31.8 C8.3 33.4 9.5 34.4 10.9 34.2 C12.1 34 12.7 32.8 13.1 31.2 L14.5 22.4 Z"
                fill={zoneGradientId(p.anatomy.leftArm.integrity)}
                className={bleedCls('leftArm')}
                stroke={zoneStrokeColor(p.anatomy.leftArm.integrity)}
                strokeWidth="0.9"
              >
                <title>{zoneTitle('leftArm')}</title>
              </path>
              <path
                d="M31.8 17.2 C34.2 17.7 35.4 19.6 36 23 L37.5 31.8 C37.7 33.4 36.5 34.4 35.1 34.2 C33.9 34 33.3 32.8 32.9 31.2 L31.5 22.4 Z"
                fill={zoneGradientId(p.anatomy.rightArm.integrity)}
                className={bleedCls('rightArm')}
                stroke={zoneStrokeColor(p.anatomy.rightArm.integrity)}
                strokeWidth="0.9"
              >
                <title>{zoneTitle('rightArm')}</title>
              </path>
              <path
                d="M16.9 36.8 L22.2 36.8 L21.8 53 C21.8 54.4 20.6 55.2 19.2 55.2 C17.8 55.2 16.9 54.2 16.8 52.8 L16.2 38.8 Z"
                fill={zoneGradientId(p.anatomy.leftLeg.integrity)}
                className={bleedCls('leftLeg')}
                stroke={zoneStrokeColor(p.anatomy.leftLeg.integrity)}
                strokeWidth="0.9"
              >
                <title>{zoneTitle('leftLeg')}</title>
              </path>
              <path
                d="M23.8 36.8 L29.1 36.8 L29.8 38.8 L29.2 52.8 C29.1 54.2 28.2 55.2 26.8 55.2 C25.4 55.2 24.2 54.4 24.2 53 Z"
                fill={zoneGradientId(p.anatomy.rightLeg.integrity)}
                className={bleedCls('rightLeg')}
                stroke={zoneStrokeColor(p.anatomy.rightLeg.integrity)}
                strokeWidth="0.9"
              >
                <title>{zoneTitle('rightLeg')}</title>
              </path>
            </g>
          </svg>
        </button>

        <div className="rt-hero-meta">
          <div className="rt-hero-title-row">
            <span className="rt-hero-name">{p.name}</span>
            <span className="rt-hero-gold">
              <span aria-hidden="true" style={{ fontSize: 8, color: '#ffe89c' }}>◆</span>
              {p.gold} G
            </span>
          </div>
          <div className="rt-hero-chips">
            <span className="ui-stat-pill rt-stat-chip">
              Ур. <strong>{p.level}</strong>
            </span>
            <span className="ui-stat-pill rt-stat-chip">
              АТК <strong>{d.attackPower}</strong>
            </span>
            <span className="ui-stat-pill rt-stat-chip">
              ЗАЩ <strong>{d.defense}</strong>
            </span>
          </div>
        </div>
      </div>

      <div className="rt-bars">
        <RtBar
          label="HP"
          value={p.hp}
          max={maxHp}
          gradient="linear-gradient(180deg, #e84855 0%, #b81d31 58%, #7d1120 100%)"
        />
        <RtBar
          label="MP"
          value={p.mp}
          max={maxMp}
          gradient="linear-gradient(180deg, #4ad0d8 0%, #248a98 60%, #155663 100%)"
        />
        <RtBar
          label="СТ"
          value={p.stamina}
          max={maxSt}
          gradient="linear-gradient(180deg, #86c96c 0%, #4b823c 62%, #2f5425 100%)"
        />
      </div>

      <div className="rt-mini-grid">
        <RtMiniBadge label="Голод" val={Math.round(p.hunger)} color="#e8be74" warn={p.hunger >= 60} />
        <RtMiniBadge label="Боль" val={Math.round(p.pain)} color="#ff8a92" warn={p.pain >= 50} />
        <RtMiniBadge label="Разум" val={Math.round(p.mentalFatigue)} color="#c5b0ff" warn={p.mentalFatigue >= 60} />
      </div>

      {buffs.length > 0 && (
        <div className="rt-buff-row">
          {buffs.map((b) => {
            const peak = buffPeaksRef.current.get(b.key);
            const prog =
              b.timer !== undefined && peak && peak > 0
                ? Math.max(0, Math.min(100, (b.timer / peak) * 100))
                : 100;
            return (
              <span
                key={b.key}
                className="rt-buff-pill"
                style={{ borderColor: `${b.color}88`, color: b.color }}
              >
                <span className="rt-buff-dot" style={{ background: b.color }} />
                <span>
                  {b.label}
                  {b.timer !== undefined && b.timer > 0 ? ` ${fmtCd(b.timer)}с` : ''}
                </span>
                {b.timer !== undefined && b.timer > 0 && (
                  <span
                    className="rt-buff-cd"
                    style={{ width: `${prog}%`, background: b.color }}
                  />
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RtBossBarAndToasts({ rt }: { rt: RealtimeState }) {
  const { sendCommand } = useGameStore();
  const timersRef = useRef<Map<number, number>>(new Map());
  const rawBoss = rt.activeBossId ? rt.enemies.find((e) => e.id === rt.activeBossId && e.alive) ?? null : null;
  const boss =
    rawBoss &&
    (rt.core.currentSector === 'boss_arena' ||
      (rawBoss.alerted && Math.hypot(rawBoss.x - rt.player.x, rawBoss.y - rt.player.y) < 18))
      ? rawBoss
      : null;
  const visibleToasts = rt.core.pendingToasts.slice(-3);

  const bossPct = boss ? Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100)) : 0;
  const { trailPct: bossTrailPct, snap: bossSnap } = useSmoothedTrail(bossPct, boss?.id ?? null);

  useEffect(() => {
    const timers = timersRef.current;
    const activeIds = new Set(rt.core.pendingToasts.map((t) => t.id));
    for (const t of rt.core.pendingToasts) {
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
  }, [rt.core.pendingToasts]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const tid of timers.values()) window.clearTimeout(tid);
      timers.clear();
    };
  }, []);

  if (!boss && visibleToasts.length === 0) return null;

  const isBerserk = Boolean(boss && (boss.phase >= 3 || boss.berserkTriggered));
  const isPhase2 = Boolean(boss && boss.phase === 2);

  return (
    <div className="rt-top-center">
      {boss && (
        <div
          className={`panel-stone font-ui rt-boss-bar${isBerserk ? ' rt-boss-bar--berserk' : ''}`}
          data-testid="rt-boss-bar"
        >
          <span className="rt-boss-cap rt-boss-cap--left" aria-hidden="true" />
          <span className="rt-boss-cap rt-boss-cap--right" aria-hidden="true" />
          <div className="rt-boss-header">
            <div className="rt-boss-title-group">
              <span className="rt-boss-name">{boss.name}</span>
              {isBerserk ? (
                <span className="rt-boss-phase rt-boss-phase--berserk">БЕРСЕРК</span>
              ) : isPhase2 ? (
                <span className="rt-boss-phase rt-boss-phase--p2">ФАЗА II</span>
              ) : null}
              {boss.stunTimer > 0 && (
                <span className="rt-boss-stun">ОГЛУШЁН {fmtCd(boss.stunTimer)}с</span>
              )}
            </div>
            <span className="rt-boss-hp">
              {Math.max(0, Math.ceil(boss.hp))} / {boss.maxHp}
            </span>
          </div>
          <div className="rt-boss-track">
            <div
              className="rt-boss-trail"
              style={{
                width: `${bossTrailPct}%`,
                transition: bossSnap ? 'none' : 'width 620ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
            <div
              className={`rt-boss-fill${isBerserk ? ' rt-boss-fill--berserk' : ''}`}
              style={{
                width: `${bossPct}%`,
                background: isBerserk
                  ? 'linear-gradient(90deg, #8b111c 0%, #eb3b49 34%, #ff9d3d 52%, #eb3b49 70%, #8b111c 100%)'
                  : isPhase2
                    ? 'linear-gradient(90deg, #8f1628 0%, #d9414a 60%, #ff8578 100%)'
                    : 'linear-gradient(90deg, #74121f 0%, #c42b3c 66%, #e45058 100%)',
              }}
            />
            <span className="rt-boss-marker" style={{ left: '50%' }} title="50% — Фаза II" />
            <span className="rt-boss-marker rt-boss-marker--crit" style={{ left: '20%' }} title="20% — Берсерк" />
          </div>
        </div>
      )}

      {visibleToasts.length > 0 && (
        <div className="rt-toast-stack">
          {visibleToasts.map((t) => {
            const border =
              t.accent === 'gold'
                ? 'rgba(247, 212, 105, 0.62)'
                : t.accent === 'crimson'
                  ? 'rgba(235, 59, 73, 0.66)'
                  : 'rgba(84, 196, 204, 0.56)';
            const color = t.accent === 'gold' ? '#fff4d0' : t.accent === 'crimson' ? '#ffa298' : '#96f4eb';
            const dot = t.accent === 'gold' ? '#f7d469' : t.accent === 'crimson' ? '#ff6270' : '#6be6e8';
            return (
              <div
                key={t.id}
                className="font-ui toast-item rt-toast"
                style={{ borderColor: border, color }}
                onClick={() => sendCommand({ type: 'DISMISS_TOAST', id: t.id })}
                title="Нажмите, чтобы скрыть"
              >
                <span className="rt-toast-diamond" style={{ background: dot }} aria-hidden="true" />
                <span>{t.text}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RtMinimapPanel({
  rt,
  paused,
  manualPause,
  onTogglePause,
}: {
  rt: RealtimeState;
  paused: boolean;
  manualPause: boolean;
  onTogglePause: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const lastDrawRef = useRef<number>(0);
  const { setModal, toggleMute, muted, returnToTitle } = useGameStore();
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const core = rt.core;
  const scale = 3;

  useEffect(() => {
    const now = performance.now();
    if (now - lastDrawRef.current < 80) return;
    lastDrawRef.current = now;

    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#09080d';
    ctx.fillRect(0, 0, c.width, c.height);

    for (let y = 0; y < core.height; y++) {
      const row = core.tiles[y];
      if (!row) continue;
      for (let x = 0; x < core.width; x++) {
        const t = row[x];
        if (!t || t.fog === 0) continue;
        if (t.kind === 'house_wall') ctx.fillStyle = '#744230';
        else if (t.kind === 'tree') ctx.fillStyle = '#203d26';
        else if (t.kind === 'lantern') ctx.fillStyle = '#f7d469';
        else if (t.kind === 'dirt_path') ctx.fillStyle = '#705a46';
        else if (!t.walkable) ctx.fillStyle = '#282634';
        else if (t.sector === 'village') ctx.fillStyle = t.kind === 'cobble' ? '#5e5a64' : '#3c5a37';
        else if (t.sector === 'life_spring') ctx.fillStyle = '#36bec2';
        else if (t.sector === 'shop') ctx.fillStyle = '#d4982f';
        else if (t.sector === 'boss_arena') ctx.fillStyle = '#781628';
        else if (t.sector === 'deep_warrens') ctx.fillStyle = '#4e3424';
        else if (t.sector === 'floor2_stairs') ctx.fillStyle = '#e8bd52';
        else ctx.fillStyle = t.fog === 2 ? '#7d828e' : '#4a4a58';
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }

    const lm = getFloorDef(core.floor)?.landmarks;
    if (lm?.lifeSpringCenter && (core.player.lifeSpringMarked || core.player.lifeSpringDiscovered)) {
      ctx.fillStyle = 'rgba(124, 240, 228, 0.35)';
      ctx.beginPath();
      ctx.arc(lm.lifeSpringCenter.x * scale + scale * 0.5, lm.lifeSpringCenter.y * scale + scale * 0.5, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8cf2e8';
      ctx.beginPath();
      ctx.arc(lm.lifeSpringCenter.x * scale + scale * 0.5, lm.lifeSpringCenter.y * scale + scale * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (lm?.stairsDownPos) {
      const st = core.tiles[lm.stairsDownPos.y]?.[lm.stairsDownPos.x];
      if (st && st.fog > 0) {
        ctx.fillStyle = '#f7d469';
        ctx.beginPath();
        ctx.arc(lm.stairsDownPos.x * scale + scale * 0.5, lm.stairsDownPos.y * scale + scale * 0.5, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // NPC dots (gold/teal)
    for (const npc of core.npcs) {
      if (!npc.visible) continue;
      const t = core.tiles[npc.y]?.[npc.x];
      if (!t || t.fog === 0) continue;
      ctx.fillStyle = npc.id === 'lost_king_dwarf' ? '#f7d469' : '#84f0e6';
      ctx.beginPath();
      ctx.arc(npc.x * scale + scale * 0.5, npc.y * scale + scale * 0.5, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemy & Boss dots (boss strictly hidden until fog > 0; regular enemies until fog === 2)
    for (const e of rt.enemies) {
      if (!e.alive || e.isDummy) continue;
      const tx = Math.floor(e.x);
      const ty = Math.floor(e.y);
      const t = core.tiles[ty]?.[tx];
      if (!t || (e.isBoss ? t.fog === 0 : t.fog !== 2)) continue;
      if (e.isBoss) {
        ctx.fillStyle = 'rgba(255, 56, 72, 0.35)';
        ctx.beginPath();
        ctx.arc(e.x * scale, e.y * scale, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff3848';
        ctx.beginPath();
        ctx.arc(e.x * scale, e.y * scale, 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#e8685c';
        ctx.beginPath();
        ctx.arc(e.x * scale, e.y * scale, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Sleek directional player chevron pointing along aimAngle
    const px = rt.player.x * scale;
    const py = rt.player.y * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rt.player.aimAngle);
    ctx.fillStyle = 'rgba(255, 232, 152, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(6.8, 0);
    ctx.lineTo(-4.4, -4.3);
    ctx.lineTo(-2.1, 0);
    ctx.lineTo(-4.4, 4.3);
    ctx.closePath();
    ctx.fillStyle = '#fff5be';
    ctx.fill();
    ctx.strokeStyle = '#121018';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  });

  return (
    <div
      className={`panel-system font-ui rt-minimap-panel${mobileExpanded ? ' rt-minimap-panel--expanded' : ''}`}
    >
      <div className="rt-minimap-header">
        <span className="rt-minimap-sector">{getPlayerSectorLabel(core)}</span>
        <div className="rt-minimap-tools">
          <button
            type="button"
            className={`hud-minimap-icon-btn${manualPause ? ' hud-minimap-icon-btn--active' : ''}`}
            onClick={onTogglePause}
            title={paused ? 'Продолжить [Esc]' : 'Пауза [Esc]'}
            aria-label={paused ? 'Продолжить' : 'Пауза'}
          >
            {paused ? '▶' : '⏸'}
          </button>
          <button
            type="button"
            className={`hud-minimap-icon-btn mobile-minimap-toggle${mobileExpanded ? ' hud-minimap-icon-btn--active' : ''}`}
            onClick={() => {
              lastDrawRef.current = 0;
              setMobileExpanded((v) => !v);
            }}
            title={mobileExpanded ? 'Свернуть карту' : 'Карта и меню'}
            aria-label="Карта и меню"
            aria-expanded={mobileExpanded}
          >
            🗺
          </button>
          <button
            type="button"
            className="hud-minimap-icon-btn"
            onClick={toggleMute}
            title={muted ? 'Включить звук' : 'Выключить звук'}
            aria-label="Звук"
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </div>

      {paused && (
        <div className="rt-pause-badge-row">
          <span className="rt-pause-badge">
            <span aria-hidden="true" style={{ fontSize: 7, color: '#ffe07d' }}>◆</span>
            ПАУЗА
          </span>
        </div>
      )}

      <div className="rt-minimap-body">
        <div className="rt-minimap-canvas-frame">
          <canvas
            ref={ref}
            width={core.width * scale}
            height={core.height * scale}
            className="rt-minimap-canvas"
          />
        </div>
        <div className="rt-minimap-grid">
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn"
            data-testid="btn-open-inventory"
            onClick={() => setModal('inventory')}
          >
            <span className="kbd-key">[I]</span>Рюкзак
          </button>
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn"
            data-testid="btn-open-skills"
            onClick={() => setModal('skills')}
          >
            <span className="kbd-key">[K]</span>Навыки
          </button>
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn"
            data-testid="btn-open-status"
            onClick={() => setModal('status')}
          >
            <span className="kbd-key">[C]</span>Статус
          </button>
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn"
            data-testid="btn-open-community"
            onClick={() => setModal('community')}
          >
            <span className="kbd-key">[N]</span>Чат
          </button>
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn"
            data-testid="btn-hud-leaderboard"
            onClick={() => setModal('leaderboard')}
          >
            <span className="kbd-key">[L]</span>Рейтинг
          </button>
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn"
            onClick={() => setModal('help')}
          >
            <span className="kbd-key">[H]</span>Помощь
          </button>
          <button
            type="button"
            className="btn-stone font-ui rt-menu-btn rt-menu-btn--wide"
            onClick={() => void returnToTitle()}
          >
            В главное меню
          </button>
        </div>
      </div>
    </div>
  );
}

function RtLogStrip({ game }: { game: GameState }) {
  const [collapsed, setCollapsed] = useState(false);
  const recent = game.log.slice(-3).reverse();

  const colorFor = (k: GameState['log'][number]['kind']) => {
    switch (k) {
      case 'system':
        return '#8cf2e8';
      case 'skill':
        return '#f7d469';
      case 'damage':
      case 'danger':
        return '#ff9b92';
      case 'npc':
        return '#f2d9b8';
      case 'combat':
        return '#f2e8d4';
      default:
        return '#d4cab8';
    }
  };

  if (recent.length === 0) return null;

  return (
    <div className={`font-ui rt-log-strip${collapsed ? ' rt-log-strip--collapsed' : ''}`}>
      <button
        type="button"
        className="rt-log-toggle"
        onClick={() => setCollapsed((v) => !v)}
        title={collapsed ? 'Развернуть журнал' : 'Свернуть журнал'}
      >
        <span>Журнал</span>
        <span aria-hidden="true">{collapsed ? '▴' : '▾'}</span>
      </button>
      {!collapsed && (
        <div className="rt-log-lines">
          {recent.map((l, idx) => (
            <div
              key={l.id}
              className="rt-log-line"
              style={{ color: colorFor(l.kind), opacity: idx === 0 ? 1 : idx === 1 ? 0.76 : 0.5 }}
            >
              {l.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RtActionDock({ rt, paused }: { rt: RealtimeState; paused: boolean }) {
  const { setModal, sendCommand } = useGameStore();
  const p = rt.core.player;
  const activeWeapon = getActiveWeapon(p);
  const activeDef = activeWeapon ? ITEMS[activeWeapon.itemId] : null;
  const weaponStyle = getWeaponAnimStyle(activeDef);

  const secondaryInst = p.activeWeaponSet === 'main' ? p.equipment.beltQuick : p.equipment.mainHand;
  const secondaryDef = secondaryInst ? ITEMS[secondaryInst.itemId] : null;

  const weaponSkillId = getActiveWeaponSkillId(p);
  const weaponSkillDef = weaponSkillId ? SKILLS[weaponSkillId] : null;

  const skillSlots: RtHudSkillSlot[] = getRealtimeHudSkills(rt);
  const inSafe = isSafeZoneSector(rt.core.currentSector);
  const tx = Math.floor(rt.player.x);
  const ty = Math.floor(rt.player.y);
  const standingTile = rt.core.tiles[ty]?.[tx];

  // Combo pips (0..3)
  const litComboCount =
    rt.player.comboResetTimer > 0
      ? rt.player.comboStep === 0 && rt.player.swingTimer > 0
        ? 3
        : Math.max(rt.player.comboStep, rt.player.swingTimer > 0 ? rt.player.comboStep + 1 : 0)
      : rt.player.swingTimer > 0
        ? 1
        : 0;

  // Heavy cooldown
  const heavyCd = rt.player.heavyCooldown;
  const heavyMax = Math.max(0.001, rt.player.heavyCooldownMax || 1);
  const heavyPct = heavyCd > 0 ? Math.min(100, (heavyCd / heavyMax) * 100) : 0;
  const heavyNoSt = p.stamina < HEAVY_STAMINA_COST;

  // Dash charges + regen
  const dashMax = Math.max(1, rt.player.dashMaxCharges || 2);
  const dashCharges = rt.player.dashCharges;
  const dashRegenPct =
    dashCharges < dashMax && rt.player.dashRegenDuration > 0
      ? Math.max(0, Math.min(100, (1 - rt.player.dashRegenTimer / rt.player.dashRegenDuration) * 100))
      : 100;

  // Block / Parry
  const blockActive = rt.player.blockHeld;
  const parryLive = rt.player.parryWindow > 0;
  const parryOnCd = !blockActive && rt.player.parryCooldown > 0;

  // Weapon skill [R]
  const wCd = rt.player.weaponSkillCooldown;
  const wMax = Math.max(0.001, rt.player.weaponSkillCooldownMax || 1);
  const wPct = wCd > 0 ? Math.min(100, (wCd / wMax) * 100) : 0;
  const wNoMp = Boolean(weaponSkillDef && p.mp < weaponSkillDef.manaCost);
  const wNoSt = Boolean(weaponSkillDef && weaponSkillDef.staminaCost > 0 && p.stamina < weaponSkillDef.staminaCost);

  // Observe [F]
  const obsCd = rt.player.observeCooldown;
  const obsMax = Math.max(0.001, rt.player.observeCooldownMax || 1);
  const obsPct = obsCd > 0 ? Math.min(100, (obsCd / obsMax) * 100) : 0;

  const isDisarming = Boolean(rt.nearestInteract && rt.player.disarmTargetKey && rt.player.disarmProgress > 0);
  const showContextRow =
    !paused &&
    (isDisarming ||
      rt.core.player.ainsharTrialActive ||
      (!rt.nearestInteract && (inSafe || standingTile?.sector === 'life_spring')));

  return (
    <div className="rt-dock-anchor">
      {/* Contextual row — disarm progress only (does not duplicate static [E] world prompt) */}
      {showContextRow && (
        <div className="rt-context-row font-ui">
          {rt.core.player.ainsharTrialActive && (
            <div className="panel-gold rt-context-pill rt-context-pill--danger">
              <span>Испытание Айнцхара</span>
              <span className="rt-context-hint">
                <strong className="kbd-key">[Shift]</strong>Блок · <strong className="kbd-key">[F]</strong>Смотреть в глаза
              </span>
            </div>
          )}
          {isDisarming && rt.nearestInteract && (
            <div className="rt-interact-pill">
              <span className="rt-key-chip">E</span>
              <span className="rt-interact-label">{rt.nearestInteract.label}</span>
              <span className="rt-disarm-track">
                <span
                  className="rt-disarm-fill"
                  style={{ width: `${Math.min(100, Math.round(rt.player.disarmProgress * 100))}%` }}
                />
              </span>
            </div>
          )}
          {!rt.nearestInteract && standingTile?.sector === 'life_spring' && (
            <button
              type="button"
              className="btn-stone font-ui rt-ctx-btn rt-ctx-btn--cyan"
              onClick={() => sendCommand({ type: 'DRINK_SPRING' })}
            >
              Выпить воды
            </button>
          )}
          {!rt.nearestInteract && inSafe && (
            <button
              type="button"
              className="btn-stone font-ui rt-ctx-btn rt-ctx-btn--violet"
              onClick={() => sendCommand({ type: 'REST' })}
            >
              Отдых
            </button>
          )}
        </div>
      )}

      {/* Main Ravenswatch HD Action Dock */}
      <div className="panel-stone font-ui rt-action-dock" data-testid="rt-action-dock">
        {/* LMB — Basic Attack + 3 Fiery Combo Pips */}
        <div
          className={`rt-slot rt-slot--primary${rt.player.swingTimer > 0 ? ' rt-slot--swing' : ''}`}
          title={`${activeDef ? activeDef.name : 'Кулаки'} — ЛКМ: серия из 3 ударов`}
        >
          <span className="rt-hotkey">ЛКМ</span>
          <WeaponGlyph style={weaponStyle} size={24} />
          <div className="rt-combo-pips" aria-label="Комбо">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`rt-pip${i < litComboCount ? ' rt-pip--lit' : ''}${i === 2 && litComboCount >= 3 ? ' rt-pip--finisher' : ''}`}
              />
            ))}
          </div>
          <span className="rt-slot-sub">{getWeaponShortLabel(activeDef)}</span>
        </div>

        {/* RMB — Heavy Strike with SVG Conic Cooldown */}
        <div
          className={`rt-slot${heavyCd > 0 || heavyNoSt ? ' rt-slot--dim' : ''}`}
          title={`Мощный удар — ПКМ (${HEAVY_STAMINA_COST} СТ)`}
        >
          <span className="rt-hotkey">ПКМ</span>
          <HeavyStrikeGlyph size={24} />
          {heavyCd > 0 && <CooldownSweep pct={heavyPct} sec={heavyCd} />}
          <span className="rt-slot-sub">Удар</span>
        </div>

        {/* Space — Dash (Crystal diamond charges + regen strip) */}
        <div
          className={`rt-slot${dashCharges === 0 ? ' rt-slot--dim' : ''}${rt.player.dashTimer > 0 ? ' rt-slot--active' : ''}`}
          title="Рывок с неуязвимостью — Пробел"
        >
          <span className="rt-hotkey">SPACE</span>
          <DashGlyph size={24} />
          {dashCharges < dashMax && (
            <div className="rt-dash-regen" style={{ width: `${dashRegenPct}%` }} />
          )}
          <div className="rt-dash-pips" aria-label="Заряды рывка">
            {Array.from({ length: dashMax }).map((_, i) => (
              <span key={i} className={`rt-dash-pip${i < dashCharges ? ' rt-dash-pip--lit' : ''}`} />
            ))}
          </div>
          <span className="rt-slot-sub">Рывок</span>
        </div>

        {/* Shift — Block / Parry Shield Ring */}
        <div
          className={`rt-slot${blockActive ? ' rt-slot--block' : ''}${parryLive ? ' rt-slot--parry' : ''}${parryOnCd ? ' rt-slot--dim' : ''}`}
          title="Блок / Идеальное парирование — Shift"
        >
          {parryLive && <span className="rt-parry-ring" aria-hidden="true" />}
          <span className="rt-hotkey">SHIFT</span>
          <ShieldBlockGlyph active={blockActive || parryLive} size={23} />
          <span className="rt-slot-sub">{parryLive ? 'Парир!' : 'Блок'}</span>
        </div>

        <div className="rt-dock-divider" aria-hidden="true" />

        {/* [1] [2] [3] — Equipped Active Skills with SVG Conic Cooldown */}
        {skillSlots.map((slot) => {
          const slotNum = slot.slotIndex + 1;
          if (!slot.skillId) {
            return (
              <button
                key={`sk-empty-${slotNum}`}
                type="button"
                className="rt-slot rt-slot--empty"
                data-testid={`skill-slot-${slotNum}`}
                onClick={() => setModal('skills')}
                title={`Пустой слот [${slotNum}] — открыть навыки [K]`}
              >
                <span className="rt-hotkey">{slotNum}</span>
                <span className="rt-empty-plus">+</span>
              </button>
            );
          }

          const onCd = slot.cooldown > 0;
          const cdMax = Math.max(0.001, slot.cooldownMax || slot.cooldown || 1);
          const cdPct = onCd ? Math.min(100, (slot.cooldown / cdMax) * 100) : 0;
          const resourceDim = !onCd && !slot.ready;
          const costLabel = slot.mpCost > 0 ? `${slot.mpCost} MP` : slot.stCost > 0 ? `${slot.stCost} СТ` : '';

          return (
            <button
              key={`sk-${slotNum}`}
              type="button"
              className={`rt-slot rt-slot--skill${onCd || resourceDim ? ' rt-slot--dim' : ''}`}
              data-testid={`skill-slot-${slotNum}`}
              onClick={() => sendCommand({ type: 'USE_SKILL', skillId: slot.skillId! })}
              title={`${slot.name} [${slotNum}]${costLabel ? ` • ${costLabel}` : ''}`}
            >
              <span className="rt-hotkey">{slotNum}</span>
              <SkillIcon skillId={slot.skillId} size={36} dim={onCd || resourceDim} />
              {onCd && <CooldownSweep pct={cdPct} sec={slot.cooldown} />}
              {costLabel && <span className={`rt-cost-tag${resourceDim ? ' rt-cost-tag--low' : ''}`}>{costLabel}</span>}
            </button>
          );
        })}

        {/* [R] — Weapon Skill if equipped */}
        {weaponSkillId && weaponSkillDef && (
          <button
            type="button"
            className={`rt-slot rt-slot--weapon-skill${wCd > 0 || wNoMp || wNoSt ? ' rt-slot--dim' : ''}`}
            data-testid="rt-weapon-skill-slot"
            onClick={() => sendCommand({ type: 'USE_WEAPON_SKILL' })}
            title={`${weaponSkillDef.name} [R]${weaponSkillDef.manaCost > 0 ? ` • ${weaponSkillDef.manaCost} MP` : ''}`}
          >
            <span className="rt-hotkey rt-hotkey--gold">R</span>
            <SkillIcon skillId={weaponSkillId} size={36} dim={wCd > 0 || wNoMp || wNoSt} />
            {wCd > 0 && <CooldownSweep pct={wPct} sec={wCd} />}
            <span className="rt-slot-sub">{weaponSkillDef.name.split(' ')[0]}</span>
          </button>
        )}

        <div className="rt-dock-divider" aria-hidden="true" />

        {/* [F] Sense & [Q] Swap */}
        <div className="rt-util-col">
          <button
            type="button"
            className={`rt-util-btn${obsCd > 0 ? ' rt-slot--dim' : ''}${rt.player.observeActiveTimer > 0 ? ' rt-util-btn--sense-active' : ''}`}
            onClick={() => sendCommand({ type: 'OBSERVE' })}
            title="Чутьё / Наблюдение — [F]"
          >
            <span className="rt-hotkey-inline">F</span>
            <SenseGlyph size={16} />
            <span className="rt-util-text">Чутьё</span>
            {obsCd > 0 && <CooldownSweep pct={obsPct} sec={obsCd} compact />}
          </button>

          <button
            type="button"
            className="rt-util-btn"
            onClick={() => sendCommand({ type: 'SWAP_WEAPON' })}
            title={
              secondaryDef
                ? `Сменить на: ${secondaryDef.name} [Q / Tab]`
                : 'Сменить оружие [Q / Tab]'
            }
          >
            <span className="rt-hotkey-inline">Q</span>
            <SwapGlyph size={15} />
            <span className="rt-util-text">{secondaryDef ? secondaryDef.name.split(' ')[0] : 'Смена'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export interface RealtimeHudProps {
  rt: RealtimeState;
  paused: boolean;
  manualPause: boolean;
  onTogglePause: () => void;
}

export function RealtimeHud({ rt, paused, manualPause, onTogglePause }: RealtimeHudProps) {
  // Subscribe to throttled ~20 Hz UI tick so cooldown sweeps and bars stay silky smooth
  useGameStore((s) => s.versionTick);
  const { returnToTitle } = useGameStore();

  const core = rt.core;
  const showManualPausePill =
    manualPause &&
    !core.activeDialogue &&
    !core.activeShopNpcId &&
    !core.activeCraftOpen &&
    !core.isDead &&
    !core.floorCleared;

  return (
    <div className="rt-hud-root" aria-live="off">
      <RtHeroStatusCard rt={rt} />
      <RtBossBarAndToasts rt={rt} />
      <RtMinimapPanel
        rt={rt}
        paused={paused}
        manualPause={manualPause}
        onTogglePause={onTogglePause}
      />
      <RtLogStrip game={core} />
      <RtActionDock rt={rt} paused={paused} />

      {showManualPausePill && (
        <div className="rt-pause-backdrop">
          <div className="panel-stone font-ui rt-pause-pill" data-testid="rt-pause-pill">
            <div className="rt-pause-title">Пауза</div>
            <hr className="ui-brass-divider" style={{ margin: '2px 0' }} />
            <div className="rt-pause-actions">
              <button
                type="button"
                className="btn-stone font-ui rt-pause-btn rt-pause-btn--primary"
                onClick={onTogglePause}
              >
                <span className="kbd-key">[Esc]</span>Продолжить
              </button>
              <button
                type="button"
                className="btn-stone font-ui rt-pause-btn"
                onClick={() => void returnToTitle()}
              >
                В главное меню
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
