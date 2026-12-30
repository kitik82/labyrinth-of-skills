import { useEffect, useRef, useState } from 'react';
import { getFloorDef } from '../content/floors/index.ts';
import { ITEMS } from '../content/items.ts';
import { SKILLS } from '../content/skills.ts';
import { BODY_ZONE_LABELS, getZoneSeverity } from '../core/combat/anatomy.ts';
import { computeDerivedStats, getActiveWeapon, getActiveWeaponSkillId, getPlayerSectorLabel, isSkillUnlocked } from '../core/combat/stats.ts';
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
  if (s === 'severe') return '#d43545';
  if (s === 'moderate') return '#bd6335';
  if (s === 'mild') return '#c98e2c';
  return '#486c43';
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
      className={`panel-stone hud-body-panel${p.hp <= 25 ? ' hud-danger-pulse' : ''}`}
      style={{
        position: 'absolute',
        top: 10,
        left: 10,
        width: 318,
        padding: 12,
        zIndex: 20,
      }}
    >
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
        {/* Custom Pixel Portrait (clickable to customize appearance!) */}
        <div
          onClick={() => setModal('character')}
          title="Изменить внешность и имя персонажа"
          style={{
            cursor: 'pointer',
            padding: 2,
            borderRadius: 3,
            background: 'linear-gradient(135deg, #d4932a 0%, #6b4b22 50%, #f5cc53 100%)',
            boxShadow: '0 2px 10px rgba(0,0,0,0.65)',
            flexShrink: 0,
          }}
        >
          <HeroPortraitCanvas
            appearance={p.appearance}
            size={58}
            borderColor={p.hp <= 25 ? '#eb3b49' : '#261e18'}
          />
        </div>
        {/* Sculpted 6-Zone Anatomical Silhouette */}
        <div
          onClick={() => setModal('inventory')}
          title="Анатомия (6 зон) — нажмите для лечения"
          style={{
            width: 46,
            height: 58,
            position: 'relative',
            cursor: 'pointer',
            flexShrink: 0,
            background: 'radial-gradient(circle at 50% 45%, rgba(65,58,72,0.35), rgba(14,12,18,0.8))',
            border: '1px solid #3c3740',
            borderRadius: 2,
          }}
        >
          <svg viewBox="0 0 46 58" width="44" height="56" style={{ display: 'block', margin: '0 auto' }}>
            {/* Head */}
            <path
              d="M23 3 C19 3 17.5 6.2 17.5 9.2 C17.5 12.2 19.3 14.5 23 14.5 C26.7 14.5 28.5 12.2 28.5 9.2 C28.5 6.2 27 3 23 3 Z"
              fill={zoneColor(p.anatomy.head.integrity)}
              className={bleedCls('head')}
              stroke="#121016"
              strokeWidth="1.2"
            >
              <title>{zoneTitle('head')}</title>
            </path>
            {/* Torso (neck, chest, tapered waist) */}
            <path
              d="M20.2 14.8 L25.8 14.8 L29.5 16.5 C30.6 17 31 18.2 30.8 19.8 L29.2 34 C29 35.2 28.1 36 26.8 36 L19.2 36 C17.9 36 17 35.2 16.8 34 L15.2 19.8 C15 18.2 15.4 17 16.5 16.5 Z"
              fill={zoneColor(p.anatomy.torso.integrity)}
              className={bleedCls('torso')}
              stroke="#121016"
              strokeWidth="1.2"
            >
              <title>{zoneTitle('torso')}</title>
            </path>
            {/* Left Arm */}
            <path
              d="M14.2 17 C11.8 17.5 10.6 19.4 10 22.8 L8.5 31.8 C8.3 33.4 9.5 34.4 10.9 34.2 C12.1 34 12.7 32.8 13.1 31.2 L14.5 22.2 Z"
              fill={zoneColor(p.anatomy.leftArm.integrity)}
              className={bleedCls('leftArm')}
              stroke="#121016"
              strokeWidth="1.2"
            >
              <title>{zoneTitle('leftArm')}</title>
            </path>
            {/* Right Arm */}
            <path
              d="M31.8 17 C34.2 17.5 35.4 19.4 36 22.8 L37.5 31.8 C37.7 33.4 36.5 34.4 35.1 34.2 C33.9 34 33.3 32.8 32.9 31.2 L31.5 22.2 Z"
              fill={zoneColor(p.anatomy.rightArm.integrity)}
              className={bleedCls('rightArm')}
              stroke="#121016"
              strokeWidth="1.2"
            >
              <title>{zoneTitle('rightArm')}</title>
            </path>
            {/* Left Leg */}
            <path
              d="M16.9 36.6 L22.2 36.6 L21.8 53 C21.8 54.4 20.6 55.2 19.2 55.2 C17.8 55.2 16.9 54.2 16.8 52.8 L16.2 38.6 Z"
              fill={zoneColor(p.anatomy.leftLeg.integrity)}
              className={bleedCls('leftLeg')}
              stroke="#121016"
              strokeWidth="1.2"
            >
              <title>{zoneTitle('leftLeg')}</title>
            </path>
            {/* Right Leg */}
            <path
              d="M23.8 36.6 L29.1 36.6 L29.8 38.6 L29.2 52.8 C29.1 54.2 28.2 55.2 26.8 55.2 C25.4 55.2 24.2 54.4 24.2 53 Z"
              fill={zoneColor(p.anatomy.rightLeg.integrity)}
              className={bleedCls('rightLeg')}
              stroke="#121016"
              strokeWidth="1.2"
            >
              <title>{zoneTitle('rightLeg')}</title>
            </path>
            {/* Subtle specular rim highlight */}
            <path d="M20.5 6 C21.6 4.8 24.2 4.8 25.4 6" stroke="rgba(255,245,220,0.32)" strokeWidth="0.9" fill="none" strokeLinecap="round" />
            <path d="M18.5 19 L27.5 19" stroke="rgba(255,245,220,0.2)" strokeWidth="0.9" strokeLinecap="round" />
          </svg>
        </div>

        {/* Name, level, gold */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
            <span
              className="font-ui"
              style={{
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: '0.02em',
                color: '#fff4d0',
                textShadow: '0 1px 2px rgba(0,0,0,0.85)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {p.name}
            </span>
            <span
              className="font-ui"
              style={{ fontSize: 14, fontWeight: 700, color: '#f7d263', flexShrink: 0 }}
            >
              {p.gold} G
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#cbbba0', marginTop: 2 }}>
            Ур. {p.level} • {game.difficulty === 'true' ? 'Настоящая' : 'Обычная'} • День {game.community.day}
          </div>
          <div
            className="font-ui"
            style={{
              fontSize: 12.5,
              fontWeight: 500,
              color: d.iyrakActive ? '#f7d263' : '#dfd2b8',
              marginTop: 2,
            }}
          >
            АТК {d.attackPower} • ЗАЩ {d.defense} {d.iyrakActive ? '★ Айрак' : ''}
          </div>
        </div>
      </div>

      {/* HP / MP / Stamina */}
      <Bar label="HP" value={p.hp} max={d.maxHp} color="#c42b3c" />
      <Bar label="MP" value={p.mp} max={d.maxMp} color="#2da9ad" />
      <Bar label="СТ" value={p.stamina} max={d.maxStamina} color="#638748" />

      {/* Survival bars: Hunger, Pain, Mental Fatigue */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginTop: 8 }}>
        <MiniMeter label="Голод" val={Math.round(p.hunger)} color="#e5be7a" warn={p.hunger >= 60} />
        <MiniMeter label="Боль" val={Math.round(p.pain)} color="#ff8288" warn={p.pain >= 50} />
        <MiniMeter label="Разум" val={Math.round(p.mentalFatigue)} color="#bfa8f8" warn={p.mentalFatigue >= 60} />
      </div>

      {/* Active statuses & gear buffs */}
      {(p.statuses.length > 0 || (p.weaponPoisonTurns ?? 0) > 0 || (p.armorFortifyBonus ?? 0) > 0) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
          {(p.weaponPoisonTurns ?? 0) > 0 && (
            <span
              className="font-ui"
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                padding: '2px 7px',
                border: '1px solid #76e05e',
                borderRadius: 2,
                color: '#76e05e',
                background: '#14121a',
              }}
            >
              Яд на оружии {p.weaponPoisonTurns}
            </span>
          )}
          {(p.armorFortifyBonus ?? 0) > 0 && (
            <span
              className="font-ui"
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                padding: '2px 7px',
                border: '1px solid #cf9c54',
                borderRadius: 2,
                color: '#f7d469',
                background: '#14121a',
              }}
            >
              Хитин +{p.armorFortifyBonus} ЗАЩ
            </span>
          )}
          {p.statuses.map((st) => {
            const meta = STATUS_LABELS[st.id];
            return (
              <span
                key={st.id}
                className="font-ui"
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '2px 7px',
                  border: `1px solid ${meta.color}`,
                  borderRadius: 2,
                  color: meta.color,
                  background: '#14121a',
                }}
              >
                {meta.name} {st.turns}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 5 }}>
      <span className="font-ui" style={{ fontSize: 12, fontWeight: 700, width: 26, color: '#dfd0b4' }}>
        {label}
      </span>
      <div
        className="hud-bar-bevel"
        style={{
          flex: 1,
          height: 20,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 2,
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: `linear-gradient(180deg, ${color} 0%, ${color}bb 70%, ${color}88 100%)`,
            boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.28), inset 0 -2px 0 rgba(0,0,0,0.38)',
            transition: 'width 160ms ease',
          }}
        />
        <span
          className="font-ui"
          style={{
            position: 'absolute',
            inset: 0,
            textAlign: 'center',
            fontSize: 12,
            fontWeight: 700,
            lineHeight: '18px',
            color: '#fffaf0',
            textShadow: '0 1px 2px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.85)',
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
        background: '#14121a',
        border: `1px solid ${warn ? '#eb3b49' : '#3d3840'}`,
        borderRadius: 2,
        padding: '4px 5px',
        textAlign: 'center',
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 500, color: warn ? '#ff9d96' : '#d6c8ad', marginBottom: 1 }}>
        {label}
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 700, color }} className="font-ui">
        {val}%
      </div>
    </div>
  );
}

export function MinimapPanel({
  game,
  touchControlsEnabled,
  onToggleTouchControls,
}: {
  game: GameState;
  touchControlsEnabled?: boolean;
  onToggleTouchControls?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const { setModal, toggleMute, muted, returnToTitle } = useGameStore();
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0b0a0e';
    ctx.fillRect(0, 0, c.width, c.height);

    for (let y = 0; y < game.height; y++) {
      for (let x = 0; x < game.width; x++) {
        const t = game.tiles[y]![x]!;
        if (t.fog === 0) continue;
        if (t.kind === 'house_wall') ctx.fillStyle = '#6e3d2d';
        else if (t.kind === 'tree') ctx.fillStyle = '#1d3622';
        else if (t.kind === 'lantern') ctx.fillStyle = '#f5cc53';
        else if (t.kind === 'war_banner') ctx.fillStyle = '#c43844';
        else if (t.kind === 'dread_totem') ctx.fillStyle = '#8e6cd9';
        else if (t.kind === 'dirt_path') ctx.fillStyle = '#6b5642';
        else if (!t.walkable) ctx.fillStyle = '#262730';
        else if (t.sector === 'village') ctx.fillStyle = t.kind === 'cobble' ? '#59565e' : '#3a5735';
        else if (t.sector === 'life_spring') ctx.fillStyle = '#32b5b8';
        else if (t.sector === 'shop') ctx.fillStyle = '#d4932a';
        else if (t.sector === 'boss_arena' || t.sector === 'f2_boss_sanctum') ctx.fillStyle = '#731424';
        else if (t.sector === 'deep_warrens' || t.sector === 'goblin_warrens') ctx.fillStyle = '#4a3222';
        else if (t.sector === 'f2_entry_camp') ctx.fillStyle = '#5c4936';
        else if (t.sector === 'goblin_mines') ctx.fillStyle = '#78543a';
        else if (t.sector === 'miasma_drift') ctx.fillStyle = '#3c4a2e';
        else if (t.sector === 'lakiratas_altar') ctx.fillStyle = '#6b1420';
        else if (t.sector === 'buried_crypt') ctx.fillStyle = '#3e3d4a';
        else if (t.sector === 'f2_secret_vault') ctx.fillStyle = '#5e4b8a';
        else if (t.sector === 'floor3_stairs' || t.sector === 'floor4_stairs') ctx.fillStyle = '#d4932a';
        else if (t.sector === 'f3_entry_camp' || t.sector === 'f3_mid_camp') ctx.fillStyle = '#63513b';
        else if (t.sector === 'f3_barbican' || t.sector === 'f3_barracks') ctx.fillStyle = '#4f5161';
        else if (t.sector === 'f3_trap_gauntlet') ctx.fillStyle = '#5c403c';
        else if (t.sector === 'f3_slag_forge') ctx.fillStyle = '#80412b';
        else if (t.sector === 'f3_secret_armory') ctx.fillStyle = '#566482';
        else if (t.sector === 'f3_throne_hall') ctx.fillStyle = '#731424';
        else if (t.kind === 'ember_bed') ctx.fillStyle = '#cc4e1f';
        else if (t.kind === 'choking_ash') ctx.fillStyle = '#807a72';
        else if (t.kind === 'altar_balthazar') ctx.fillStyle = '#e8aa38';
        else if (t.sector === 'f4_entry_camp' || t.sector === 'f4_mid_camp') ctx.fillStyle = '#6b533b';
        else if (t.sector === 'f4_ash_gallery' || t.sector === 'f4_guard_hall') ctx.fillStyle = '#59555e';
        else if (t.sector === 'f4_ember_hearth') ctx.fillStyle = '#8c3c26';
        else if (t.sector === 'f4_balthazar_arena') ctx.fillStyle = '#8f5e2c';
        else if (t.sector === 'f4_secret_sanctum') ctx.fillStyle = '#62738c';
        else if (t.sector === 'f4_warlord_gate') ctx.fillStyle = '#6e4238';
        else if (t.sector === 'f4_boss_arena') ctx.fillStyle = '#7d1c1c';
        else if (t.sector === 'floor5_stairs') ctx.fillStyle = '#f0be4a';
        else if (t.kind === 'war_drum') ctx.fillStyle = '#d98a36';
        else if (t.kind === 'blood_brazier') ctx.fillStyle = '#e03e4b';
        else if (t.kind === 'smoke_cloud') ctx.fillStyle = '#6c707a';
        else if (t.kind === 'plague_pool') ctx.fillStyle = '#6b8036';
        else if (t.sector === 'f5_entry_camp' || t.sector === 'f5_mid_camp') ctx.fillStyle = '#6e523a';
        else if (t.sector === 'f5_outer_palisade' || t.sector === 'f5_drum_courtyard') ctx.fillStyle = '#5c4b44';
        else if (t.sector === 'f5_blood_sanctum') ctx.fillStyle = '#662833';
        else if (t.sector === 'f5_war_bastion') ctx.fillStyle = '#4e4852';
        else if (t.sector === 'f5_secret_chapel') ctx.fillStyle = '#7a6845';
        else if (t.sector === 'f5_plateau_gate') ctx.fillStyle = '#733b3b';
        else if (t.sector === 'f5_blood_plateau') ctx.fillStyle = '#821c22';
        else if (t.sector === 'floor6_stairs') ctx.fillStyle = '#f5d26a';
        else ctx.fillStyle = t.fog === 2 ? '#747b82' : '#474954';
        ctx.fillRect(x * 2, y * 2, 2, 2);
      }
    }

    const floorLm = getFloorDef(game.floor)?.landmarks;
    // Life Spring beacon when marked by Dwarf or discovered (Floor 1)
    if (floorLm?.lifeSpringCenter && (game.player.lifeSpringMarked || game.player.lifeSpringDiscovered)) {
      const ls = floorLm.lifeSpringCenter;
      ctx.fillStyle = '#7cf0e4';
      ctx.fillRect(ls.x * 2 - 2, ls.y * 2 - 2, 6, 6);
    }
    // Lakiratas Altar beacon (Floor 2)
    if (floorLm?.altarPos) {
      ctx.fillStyle = game.floor === 4 ? '#f0be4a' : '#b81d31';
      ctx.fillRect(floorLm.altarPos.x * 2 - 1, floorLm.altarPos.y * 2 - 1, 4, 4);
    }
    // Crimson boss marker
    const bd = floorLm?.bossDoorPos?.[0];
    if (bd) {
      ctx.fillStyle = '#eb3b49';
      ctx.fillRect(bd.x * 2 - 1, bd.y * 2 - 1, 4, 4);
    }

    // Player dot
    ctx.fillStyle = '#fff2b2';
    ctx.fillRect(game.player.x * 2 - 1, game.player.y * 2 - 1, 4, 4);
  }, [game, game.turn, game.player.x, game.player.y]);

  return (
    <div
      className={`panel-system hud-minimap-panel${mobileExpanded ? ' hud-minimap-panel--expanded' : ''}`}
      style={{ position: 'absolute', top: 10, right: 10, width: 252, padding: 10, zIndex: 25 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: mobileExpanded ? 6 : 0 }}>
        <span
          className="font-ui hud-minimap-title"
          style={{
            fontSize: 14,
            fontWeight: 700,
            letterSpacing: '0.03em',
            color: '#8cf2e8',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {getPlayerSectorLabel(game)}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {onToggleTouchControls && (
            <button
              type="button"
              data-testid="btn-toggle-touch"
              className={`hud-minimap-icon-btn${touchControlsEnabled ? ' hud-minimap-icon-btn--active' : ''}`}
              onClick={onToggleTouchControls}
              title={touchControlsEnabled ? 'Скрыть сенсорное управление' : 'Показать сенсорное управление'}
              aria-label="Сенсорное управление"
              aria-pressed={touchControlsEnabled}
            >
              📱
            </button>
          )}
          <button
            type="button"
            className={`hud-minimap-icon-btn mobile-minimap-toggle${mobileExpanded ? ' hud-minimap-icon-btn--active' : ''}`}
            onClick={() => setMobileExpanded((v) => !v)}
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
            title="Звук"
            aria-label="Звук"
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </div>
      <div className="hud-minimap-body" style={{ marginTop: 6 }}>
      <canvas
        ref={ref}
        width={game.width * 2}
        height={game.height * 2}
        className="pixelated"
        style={{ width: '100%', height: 'auto', border: '1px solid #3c9aa0', background: '#0b0a0e', display: 'block' }}
      />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 9 }}>
        <button className="btn-stone font-ui" data-testid="btn-open-inventory" onClick={() => setModal('inventory')} style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
          <span className="kbd-key">[I]</span>Рюкзак
        </button>
        <button className="btn-stone font-ui" data-testid="btn-open-skills" onClick={() => setModal('skills')} style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
          <span className="kbd-key">[K]</span>Навыки
        </button>
        <button className="btn-stone font-ui" data-testid="btn-open-status" onClick={() => setModal('status')} style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
          <span className="kbd-key">[C]</span>Статус
        </button>
        <button
          className="btn-stone font-ui"
          data-testid="btn-open-community"
          onClick={() => setModal('community')}
          style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}
        >
          <span className="kbd-key">[N]</span>Чат
        </button>
        <button className="btn-stone font-ui" onClick={() => setModal('help')} style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
          <span className="kbd-key">[H]</span>Помощь
        </button>
        <button className="btn-stone font-ui" onClick={() => void returnToTitle()} style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', minWidth: 0, whiteSpace: 'nowrap' }}>
          Меню
        </button>
        <button
          className="btn-stone font-ui"
          data-testid="btn-hud-leaderboard"
          onClick={() => setModal('leaderboard')}
          style={{ fontSize: 12.5, padding: '7px 6px', cursor: 'pointer', gridColumn: '1 / -1', minWidth: 0, whiteSpace: 'nowrap' }}
        >
          <span className="kbd-key">[L]</span>Лидерборд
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

    // Clear timers for already-dismissed toasts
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
        top: 12,
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        zIndex: 30,
        pointerEvents: 'none',
      }}
    >
      {visible.map((t) => {
        const border = t.accent === 'gold' ? '#f5cc53' : t.accent === 'crimson' ? '#eb3b49' : '#3c9aa0';
        return (
          <div
            key={t.id}
            onClick={() => sendCommand({ type: 'DISMISS_TOAST', id: t.id })}
            style={{
              pointerEvents: 'auto',
              cursor: 'pointer',
              padding: '8px 20px',
              background: 'linear-gradient(180deg, rgba(16, 22, 32, 0.96) 0%, rgba(10, 12, 20, 0.98) 100%)',
              border: `1px solid ${border}`,
              borderRadius: 3,
              color: t.accent === 'gold' ? '#fff4d0' : t.accent === 'crimson' ? '#ff9b92' : '#8cf2e8',
              fontSize: 15,
              textAlign: 'center',
              boxShadow: '0 6px 22px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.12)',
            }}
            className="font-display toast-item"
            title="Нажмите, чтобы скрыть"
          >
            {t.text}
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
        return '#84f0e6';
      case 'skill':
        return '#f7d469';
      case 'damage':
      case 'danger':
        return '#ff948b';
      case 'npc':
        return '#efd6b5';
      case 'combat':
        return '#efe4cc';
      default:
        return '#d4cab8';
    }
  };

  return (
    <div
      className="panel-stone font-ui hud-log-panel"
      style={{
        position: 'absolute',
        bottom: 10,
        right: 10,
        width: 392,
        maxHeight: 196,
        display: 'flex',
        flexDirection: 'column',
        zIndex: 20,
        fontSize: 13,
        lineHeight: 1.48,
      }}
    >
      <div
        className="font-ui"
        style={{
          padding: '5px 12px',
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: '#e0c694',
          borderBottom: '1px solid rgba(107, 95, 82, 0.45)',
          background: 'rgba(0,0,0,0.28)',
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        <span>Журнал событий</span>
        <span style={{ color: '#b8ad9d' }}>Ход {game.turn}</span>
      </div>
      <div
        ref={scrollRef}
        className="scroll-dark"
        style={{
          overflowY: 'auto',
          padding: '7px 12px 9px',
          flex: 1,
        }}
      >
        {recent.map((l, idx) => (
          <div key={l.id} style={{ color: colorFor(l.kind), opacity: idx === 0 ? 1 : 0.84, marginBottom: 3 }}>
            <span style={{ color: '#b5a892', fontSize: 12, marginRight: 5 }}>#{l.turn}</span>
            {l.text}
          </div>
        ))}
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
      {isBossVisible && (() => {
        const bossPhaseTag =
          isBossVisible.defId === 'goblin_lord'
            ? isBossVisible.phase >= 3
              ? '[ ЯРОСТЬ! ]'
              : isBossVisible.phase === 2
                ? '[ ФАЗА II ]'
                : ''
            : isBossVisible.defId === 'orc_warrior_boss'
              ? isBossVisible.phase >= 3
                ? '[ БЕРСЕРК! ]'
                : isBossVisible.phase === 2
                  ? '[ ФАЗА II: ПЛАМЯ ]'
                  : ''
              : isBossVisible.defId === 'orc_chief_latran'
                ? isBossVisible.phase >= 3
                  ? '[ КРОВАВЫЙ ДОГОВОР! ]'
                  : isBossVisible.phase === 2
                    ? '[ СТОЙКА II: ОСАДА ]'
                    : '[ СТОЙКА I ]'
                : isBossVisible.phase >= 2
                  ? '[ БЕРСЕРК! ]'
                  : '';
        return (
          <div
            className="panel-stone"
            style={{
              position: 'absolute',
              top: 56,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(380px, calc(100vw - 24px))',
              padding: '8px 14px',
              borderColor: isBossVisible.phase >= 3 ? '#f5cc53' : isBossVisible.phase === 2 ? '#ff8578' : '#b81d31',
              zIndex: 22,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
              <span className="font-display" style={{ fontSize: 16, color: '#fff4d0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {isBossVisible.name} {bossPhaseTag}
              </span>
              <span className="font-ui" style={{ fontSize: 12.5, fontWeight: 700, color: '#ff948b', flexShrink: 0 }}>
                {isBossVisible.hp} / {isBossVisible.maxHp}
              </span>
            </div>
            <div style={{ height: 12, background: '#0b0a0e', border: '1px solid #4a121f', borderRadius: 2, overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.max(0, (isBossVisible.hp / isBossVisible.maxHp) * 100)}%`,
                  height: '100%',
                  background: isBossVisible.phase >= 3 ? '#ff9f43' : isBossVisible.phase === 2 ? '#ff8578' : '#c42b3c',
                  boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.2)',
                }}
              />
            </div>
          </div>
        );
      })()}

      {/* Special Ainshar Trial Prompt */}
      {p.ainsharTrialActive && (
        <div
          className="panel-gold"
          style={{
            position: 'absolute',
            bottom: 88,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '12px 20px',
            textAlign: 'center',
            zIndex: 35,
          }}
        >
          <div className="font-display" style={{ color: '#ff948b', fontSize: 17, marginBottom: 8 }}>
            ИСПЫТАНИЕ АЙНЦХАРА — ВХОДЯЩИЙ УРОН: 35 211!
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'BLOCK' })} style={{ padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              <span className="kbd-key">[B]</span>Блок
            </button>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'OBSERVE' })} style={{ padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              <span className="kbd-key">[F]</span>Смотреть в глаза
            </button>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 })} style={{ padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#ff9d96' }}>
              Отступить
            </button>
          </div>
        </div>
      )}

      {/* Dive Mini-UI */}
      {p.dive.active && (
        <div
          className="panel-system"
          style={{
            position: 'absolute',
            bottom: 88,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '12px 20px',
            textAlign: 'center',
            zIndex: 35,
          }}
        >
          <div className="font-display" style={{ color: '#8cf2e8', fontSize: 16, marginBottom: 8 }}>
            ПОД ВОДОЙ • КИСЛОРОД: {Math.max(0, p.dive.oxygen)} / {p.dive.maxOxygen}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'endure' })} style={{ padding: '7px 12px', fontSize: 13, cursor: 'pointer' }}>
              Терпеть (-2 O₂)
            </button>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'strike' })} style={{ padding: '7px 12px', fontSize: 13, cursor: 'pointer' }}>
              Серия ударов (-3 O₂)
            </button>
            <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'surface' })} style={{ padding: '7px 12px', fontSize: 13, cursor: 'pointer', borderColor: '#7cf0e4' }}>
              Всплыть
            </button>
          </div>
        </div>
      )}

      {/* Sparring phase transition */}
      {p.sparring.active && p.sparring.betweenPhases && (
        <div
          className="panel-gold"
          style={{
            position: 'absolute',
            bottom: 88,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '11px 18px',
            zIndex: 35,
            display: 'flex',
            gap: 12,
            alignItems: 'center',
          }}
        >
          <span className="font-display" style={{ color: '#f7d469', fontSize: 16 }}>
            Фаза {p.sparring.phase}/3 пройдена!
          </span>
          <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'SPAR_CONTINUE' })} style={{ padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Продолжить спарринг
          </button>
        </div>
      )}

      {/* Main Bottom Tactical Dock */}
      <div
        className="panel-stone hud-hotbar-dock"
        style={{
          position: 'absolute',
          bottom: 10,
          left: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 10px',
          zIndex: 20,
          flexWrap: 'wrap',
          maxWidth: 'calc(100vw - 416px)',
        }}
      >
        {/* Active Weapon Switcher */}
        <button
          className="btn-stone font-ui"
          onClick={() => sendCommand({ type: 'SWAP_WEAPON' })}
          title="Смена оружия с пояса [Q] (0 TU с Техникой Айрак)"
          style={{
            padding: '7px 11px',
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
            borderColor: '#d4932a',
            display: 'inline-flex',
            alignItems: 'center',
            maxWidth: 168,
          }}
        >
          <span className="kbd-key">[Q]</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {activeDef ? activeDef.name : 'Кулаки'}
          </span>
        </button>

        {/* Bow fire toggle */}
        {activeDef?.weaponKind === 'bow' && (
          <button
            className="btn-stone font-ui"
            onClick={() => setTargetingMode(targetingMode?.kind === 'bow' ? null : { kind: 'bow' })}
            style={{
              padding: '7px 11px',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              borderColor: targetingMode?.kind === 'bow' ? '#f5cc53' : '#5c5550',
            }}
          >
            🎯 Выстрел
          </button>
        )}

        {/* Core Actions */}
        <button className="btn-stone font-ui" data-testid="btn-observe" onClick={() => sendCommand({ type: 'OBSERVE' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer' }}>
          <span className="kbd-key">[F]</span>Набл.
        </button>
        <button className="btn-stone font-ui" data-testid="btn-block" onClick={() => sendCommand({ type: 'BLOCK' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer' }}>
          <span className="kbd-key">[B]</span>Блок
        </button>
        <button className="btn-stone font-ui" data-testid="btn-interact" onClick={() => sendCommand({ type: 'INTERACT' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer' }}>
          <span className="kbd-key">[E]</span>Действ.
        </button>
        <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'WAIT' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer' }}>
          <span className="kbd-key">[␣]</span>Ждать
        </button>

        {/* Contextual Safe Zone Buttons */}
        {tile?.sector === 'life_spring' && (
          <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DRINK_SPRING' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer', borderColor: '#32b5b8', color: '#8cf2e8' }}>
            Вода
          </button>
        )}
        {tile?.kind === 'water_deep' && !p.dive.active && (
          <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'DIVE_ACTION', action: 'start' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer', borderColor: '#7cf0e4', color: '#8cf2e8' }}>
            Нырнуть
          </button>
        )}
        {inSafe && (
          <button className="btn-stone font-ui" onClick={() => sendCommand({ type: 'REST' })} style={{ padding: '7px 11px', fontSize: 13, cursor: 'pointer', borderColor: '#8d76c7', color: '#e2d7fc' }}>
            Отдых
          </button>
        )}

        {/* Subtle brass vertical divider */}
        <div
          aria-hidden="true"
          style={{
            width: 1,
            height: 44,
            margin: '0 4px',
            background: 'linear-gradient(180deg, rgba(212,147,42,0.08) 0%, rgba(212,147,42,0.65) 50%, rgba(212,147,42,0.08) 100%)',
            flexShrink: 0,
          }}
        />

        {/* Ornate 3-Slot Illustrated Active Skill Panel [1] [2] [3] */}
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
                    borderRadius: 4,
                    position: 'relative',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'radial-gradient(circle at 50% 45%, #17151f 0%, #0d0b12 100%)',
                    border: '1px solid #3c3642',
                    boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.82), inset 0 -1px 0 rgba(255,244,210,0.06)',
                    color: '#736a7a',
                    flexShrink: 0,
                  }}
                >
                  {/* Corner metallic glint */}
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      height: 1,
                      background: 'linear-gradient(90deg, transparent, rgba(212,147,42,0.35), transparent)',
                      pointerEvents: 'none',
                    }}
                  />
                  {/* Top-left hotkey pill */}
                  <span
                    className="font-ui"
                    style={{
                      position: 'absolute',
                      top: 2,
                      left: 2,
                      fontSize: 11,
                      fontWeight: 800,
                      lineHeight: '12px',
                      padding: '1px 4px',
                      borderRadius: 2,
                      color: '#d9ba75',
                      background: 'rgba(10,9,14,0.92)',
                      border: '1px solid rgba(184,152,88,0.45)',
                      textShadow: '0 1px 2px rgba(0,0,0,0.95)',
                    }}
                  >
                    {slotNum}
                  </span>
                  <span className="font-display" style={{ fontSize: 22, lineHeight: 1, color: '#5c5466', userSelect: 'none' }}>
                    +
                  </span>
                </button>
              );
            }

            const def = SKILLS[id]!;
            const sk = p.skills[id];
            const isFire = id === 'fireball';
            const isStep = id === 'tactical_step';
            const isTargeted = isFire || isStep;
            const isTargetingFire = (isFire && targetingMode?.kind === 'fireball') || (isStep && targetingMode?.kind === 'tactical_step');
            const noMana = p.mp < def.manaCost;
            const cooldown = sk?.cooldown ?? 0;
            const onCd = cooldown > 0;
            const cdMax = Math.max(1, def.cooldownTurns || cooldown);
            const cdPct = onCd ? Math.min(100, Math.max(12, Math.round((cooldown / cdMax) * 100))) : 0;
            const tooltipDesc = def.activeDescription ?? def.description;
            const costText = def.manaCost > 0 ? `${def.manaCost} MP` : '0 MP';

            return (
              <button
                key={`slot-${idx}`}
                type="button"
                data-testid={`skill-slot-${slotNum}`}
                disabled={onCd || noMana}
                onClick={() => {
                  if (isTargeted) {
                    const kind = isFire ? 'fireball' : 'tactical_step';
                    setTargetingMode(targetingMode?.kind === kind ? null : { kind });
                  } else {
                    sendCommand({ type: 'USE_SKILL', skillId: id });
                  }
                }}
                title={`${def.name} [${slotNum}] • ${costText}${onCd ? ` • Перезарядка: ${cooldown} х.` : ''}\n${tooltipDesc}`}
                style={{
                  width: 52,
                  height: 52,
                  padding: 0,
                  borderRadius: 4,
                  position: 'relative',
                  overflow: 'hidden',
                  cursor: onCd || noMana ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: isTargetingFire
                    ? 'linear-gradient(180deg, rgba(168,36,42,0.58) 0%, rgba(36,12,16,0.96) 100%)'
                    : 'linear-gradient(180deg, #27222e 0%, #121018 100%)',
                  border: `1px solid ${isTargetingFire ? '#ff5c66' : onCd ? '#4a444a' : noMana ? '#6e343c' : '#b88d42'}`,
                  boxShadow: isTargetingFire
                    ? '0 0 12px rgba(235,59,73,0.75), inset 0 1px 0 rgba(255,210,190,0.45), inset 0 -2px 4px rgba(0,0,0,0.7)'
                    : 'inset 0 1px 0 rgba(255,236,184,0.28), inset 0 -2px 4px rgba(0,0,0,0.72), 0 2px 6px rgba(0,0,0,0.55)',
                  flexShrink: 0,
                }}
              >
                {/* Metallic top-edge corner glint */}
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 3,
                    right: 3,
                    height: 1,
                    background: isTargetingFire
                      ? 'linear-gradient(90deg, transparent, rgba(255,200,190,0.9), transparent)'
                      : 'linear-gradient(90deg, transparent, rgba(247,212,105,0.65), transparent)',
                    pointerEvents: 'none',
                  }}
                />

                <SkillIcon skillId={id} size={36} dim={onCd || noMana} />

                {/* Cooldown vertical sweep overlay */}
                {onCd && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'rgba(6, 5, 10, 0.56)',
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
                        background: 'rgba(14, 12, 22, 0.52)',
                        borderTop: '1px solid rgba(247,212,105,0.45)',
                      }}
                    />
                    <span
                      className="font-ui"
                      style={{
                        position: 'relative',
                        fontSize: 18,
                        fontWeight: 800,
                        color: '#fff4d0',
                        textShadow: '0 1px 4px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.9)',
                      }}
                    >
                      {cooldown}
                    </span>
                  </div>
                )}

                {/* Top-left gold hotkey pill */}
                <span
                  className="font-ui"
                  style={{
                    position: 'absolute',
                    top: 2,
                    left: 2,
                    fontSize: 11,
                    fontWeight: 800,
                    lineHeight: '12px',
                    padding: '1px 4px',
                    borderRadius: 2,
                    color: '#f7d469',
                    background: 'rgba(10, 9, 14, 0.94)',
                    border: '1px solid rgba(212,147,42,0.72)',
                    textShadow: '0 1px 2px rgba(0,0,0,0.95)',
                    pointerEvents: 'none',
                  }}
                >
                  {slotNum}
                </span>

                {/* Bottom-right MP cost badge */}
                {def.manaCost > 0 && (
                  <span
                    className="font-ui"
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      right: 2,
                      fontSize: 10.5,
                      fontWeight: 700,
                      lineHeight: '12px',
                      padding: '1px 3px',
                      borderRadius: 2,
                      color: noMana ? '#ff8a82' : '#8cf2e8',
                      background: 'rgba(10, 9, 14, 0.94)',
                      border: `1px solid ${noMana ? 'rgba(235,59,73,0.75)' : 'rgba(60,154,160,0.7)'}`,
                      textShadow: '0 1px 2px rgba(0,0,0,0.95)',
                      pointerEvents: 'none',
                    }}
                  >
                    {def.manaCost}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Dedicated Weapon / Relic Skill Button [R] — keeps 3-slot skill bar clean! */}
        {(() => {
          const wSkillId = getActiveWeaponSkillId(p);
          const wSkill = wSkillId ? SKILLS[wSkillId] : null;
          if (!wSkillId || !wSkill) return null;
          const sk = p.skills[wSkillId];
          const cd = sk?.cooldown ?? 0;
          const onCd = cd > 0;
          const noMana = p.mp < wSkill.manaCost;
          const isTarget = targetingMode?.kind === 'weapon_skill' && targetingMode.skillId === wSkillId;
          return (
            <>
              <div
                aria-hidden="true"
                style={{
                  width: 1,
                  height: 44,
                  margin: '0 2px',
                  background: 'linear-gradient(180deg, rgba(140,242,232,0.08) 0%, rgba(140,242,232,0.65) 50%, rgba(140,242,232,0.08) 100%)',
                  flexShrink: 0,
                }}
              />
              <button
                type="button"
                data-testid="weapon-skill-btn"
                disabled={onCd || noMana}
                onClick={() => {
                  setTargetingMode(isTarget ? null : { kind: 'weapon_skill', skillId: wSkillId });
                }}
                title={`Навык оружия: ${wSkill.name} [R] • ${wSkill.manaCost} MP${onCd ? ` • КД: ${cd} х.` : ''}\n${wSkill.description}`}
                style={{
                  width: 52,
                  height: 52,
                  padding: 0,
                  borderRadius: 4,
                  position: 'relative',
                  overflow: 'hidden',
                  cursor: onCd || noMana ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: isTarget
                    ? 'linear-gradient(180deg, rgba(94,75,138,0.68) 0%, rgba(22,16,36,0.96) 100%)'
                    : 'linear-gradient(180deg, #1d222e 0%, #10121a 100%)',
                  border: `1px solid ${isTarget ? '#7cf0e4' : onCd ? '#4a444a' : noMana ? '#6e343c' : '#58a8c2'}`,
                  boxShadow: isTarget
                    ? '0 0 12px rgba(124,240,228,0.72), inset 0 1px 0 rgba(217,255,249,0.45)'
                    : 'inset 0 1px 0 rgba(124,240,228,0.28), inset 0 -2px 4px rgba(0,0,0,0.72)',
                  flexShrink: 0,
                }}
              >
                <SkillIcon skillId={wSkillId} size={36} dim={onCd || noMana} />
                {onCd && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'rgba(6, 5, 10, 0.6)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'none',
                    }}
                  >
                    <span className="font-ui" style={{ fontSize: 18, fontWeight: 800, color: '#fff4d0' }}>
                      {cd}
                    </span>
                  </div>
                )}
                <span
                  className="font-ui"
                  style={{
                    position: 'absolute',
                    top: 2,
                    left: 2,
                    fontSize: 11,
                    fontWeight: 800,
                    lineHeight: '12px',
                    padding: '1px 4px',
                    borderRadius: 2,
                    color: '#8cf2e8',
                    background: 'rgba(10, 9, 14, 0.94)',
                    border: '1px solid rgba(124,240,228,0.68)',
                    pointerEvents: 'none',
                  }}
                >
                  R
                </span>
                {wSkill.manaCost > 0 && (
                  <span
                    className="font-ui"
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      right: 2,
                      fontSize: 10.5,
                      fontWeight: 700,
                      lineHeight: '12px',
                      padding: '1px 3px',
                      borderRadius: 2,
                      color: noMana ? '#ff8a82' : '#8cf2e8',
                      background: 'rgba(10, 9, 14, 0.94)',
                      border: `1px solid ${noMana ? 'rgba(235,59,73,0.75)' : 'rgba(60,154,160,0.7)'}`,
                      pointerEvents: 'none',
                    }}
                  >
                    {wSkill.manaCost}
                  </span>
                )}
              </button>
            </>
          );
        })()}
      </div>

      {/* Targeting banner */}
      {targetingMode && (
        <div
          className="panel-system font-ui"
          style={{
            position: 'absolute',
            top: isBossVisible ? 124 : 56,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '7px 16px',
            fontSize: 13.5,
            fontWeight: 600,
            color: '#f7d469',
            zIndex: 30,
          }}
        >
          Выберите клетку на карте для цели ({targetingMode.kind === 'fireball' ? 'Огненный шар' : targetingMode.kind === 'tactical_step' ? 'Тактический шаг' : targetingMode.kind === 'weapon_skill' ? (SKILLS[targetingMode.skillId ?? '']?.name ?? 'Навык оружия') : targetingMode.kind === 'bow' ? 'Выстрел' : 'Бросок'}) • Esc отмена
        </div>
      )}
    </>
  );
}

export function MobileTouchControls({ game }: { game: GameState }) {
  const { sendCommand, setModal, setTargetingMode, targetingMode } = useGameStore();
  const p = game.player;
  const rawSlots = p.equippedActiveSkills ?? [null, null, null];
  const activeWep = getActiveWeapon(p);
  const activeDef = activeWep ? ITEMS[activeWep.itemId] : null;
  const wSkillId = getActiveWeaponSkillId(p);
  const wSkillDef = wSkillId ? SKILLS[wSkillId] : null;
  const wSkillCd = wSkillId ? (p.skills[wSkillId]?.cooldown ?? 0) : 0;
  const inSafe = isSafeZoneSector(game.currentSector);

  const activeSkills = ([0, 1, 2] as const)
    .map((idx) => {
      const id = rawSlots[idx] ?? null;
      if (!id || !SKILLS[id] || !isSkillUnlocked(p, id)) return null;
      return { slotNum: idx + 1, id, def: SKILLS[id]! };
    })
    .filter((entry): entry is { slotNum: number; id: string; def: (typeof SKILLS)[string] } => entry !== null);

  return (
    <div className="mobile-touch-controls" data-testid="mobile-touch-controls" aria-label="Сенсорное управление">
      {/* Bottom-left D-Pad */}
      <div className="mobile-touch-dpad">
        <div />
        <button
          type="button"
          className="mobile-touch-btn mobile-touch-btn--dpad"
          aria-label="Вверх"
          data-testid="touch-up"
          onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: -1 })}
        >
          ↑
        </button>
        <div />
        <button
          type="button"
          className="mobile-touch-btn mobile-touch-btn--dpad"
          aria-label="Влево"
          data-testid="touch-left"
          onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 })}
        >
          ←
        </button>
        <button
          type="button"
          className="mobile-touch-btn mobile-touch-btn--dpad mobile-touch-btn--center"
          aria-label="Действие [E]"
          data-testid="touch-interact"
          onClick={() => sendCommand({ type: 'INTERACT' })}
        >
          E
        </button>
        <button
          type="button"
          className="mobile-touch-btn mobile-touch-btn--dpad"
          aria-label="Вправо"
          data-testid="touch-right"
          onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 })}
        >
          →
        </button>
        <div />
        <button
          type="button"
          className="mobile-touch-btn mobile-touch-btn--dpad"
          aria-label="Вниз"
          data-testid="touch-down"
          onClick={() => sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 })}
        >
          ↓
        </button>
        <div />
      </div>

      {/* Bottom-right Quick Action Cluster */}
      <div className="mobile-touch-actions">
        {(activeSkills.length > 0 || wSkillId || activeDef?.weaponKind === 'bow' || inSafe) && (
          <div className="mobile-touch-row">
            {wSkillId && wSkillDef && (
              <button
                type="button"
                disabled={wSkillCd > 0 || p.mp < wSkillDef.manaCost}
                data-testid="touch-weapon-skill"
                className={`mobile-touch-btn mobile-touch-btn--skill${targetingMode?.kind === 'weapon_skill' ? ' mobile-touch-btn--skill-active' : ''}`}
                aria-label={`${wSkillDef.name} [R]`}
                onClick={() =>
                  setTargetingMode(
                    targetingMode?.kind === 'weapon_skill' && targetingMode.skillId === wSkillId
                      ? null
                      : { kind: 'weapon_skill', skillId: wSkillId }
                  )
                }
              >
                <SkillIcon skillId={wSkillId} size={28} dim={wSkillCd > 0 || p.mp < wSkillDef.manaCost} />
                <span className="mobile-touch-key" style={{ position: 'absolute', top: 2, left: 3, textShadow: '0 1px 2px rgba(0,0,0,0.95)' }}>R</span>
                {wSkillCd > 0 && (
                  <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(6,5,10,0.62)', color: '#fff4d0', fontSize: 15, fontWeight: 800 }}>
                    {wSkillCd}
                  </span>
                )}
              </button>
            )}
            {activeDef?.weaponKind === 'bow' && (
              <button
                type="button"
                data-testid="touch-bow"
                className={`mobile-touch-btn${targetingMode?.kind === 'bow' ? ' mobile-touch-btn--skill-active' : ''}`}
                aria-label="Выстрел из лука"
                onClick={() => setTargetingMode(targetingMode?.kind === 'bow' ? null : { kind: 'bow' })}
              >
                <span className="mobile-touch-key">🎯</span>
                <span className="mobile-touch-label">Лук</span>
              </button>
            )}
            {inSafe && (
              <button
                type="button"
                data-testid="touch-rest"
                className="mobile-touch-btn"
                aria-label="Отдых"
                onClick={() => sendCommand({ type: 'REST' })}
              >
                <span className="mobile-touch-key">☾</span>
                <span className="mobile-touch-label">Отдых</span>
              </button>
            )}
            {activeSkills.map(({ slotNum, id, def }) => {
              const sk = p.skills[id];
              const cooldown = sk?.cooldown ?? 0;
              const onCd = cooldown > 0;
              const noMana = p.mp < def.manaCost;
              const isFire = id === 'fireball';
              const isStep = id === 'tactical_step';
              const isTargetingFire = (isFire && targetingMode?.kind === 'fireball') || (isStep && targetingMode?.kind === 'tactical_step');
              return (
                <button
                  key={`touch-skill-${slotNum}`}
                  type="button"
                  disabled={onCd || noMana}
                  data-testid={`touch-skill-${slotNum}`}
                  className={`mobile-touch-btn mobile-touch-btn--skill${isTargetingFire ? ' mobile-touch-btn--skill-active' : ''}`}
                  aria-label={`${def.name} [${slotNum}]`}
                  onClick={() => {
                    if (isFire || isStep) {
                      const kind = isFire ? 'fireball' : 'tactical_step';
                      setTargetingMode(isTargetingFire ? null : { kind });
                    } else {
                      sendCommand({ type: 'USE_SKILL', skillId: id });
                    }
                  }}
                >
                  <SkillIcon skillId={id} size={28} dim={onCd || noMana} />
                  <span
                    className="mobile-touch-key"
                    style={{
                      position: 'absolute',
                      top: 2,
                      left: 3,
                      textShadow: '0 1px 2px rgba(0,0,0,0.95)',
                    }}
                  >
                    {slotNum}
                  </span>
                  {onCd && (
                    <span
                      style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: 'rgba(6, 5, 10, 0.62)',
                        color: '#fff4d0',
                        fontSize: 15,
                        fontWeight: 800,
                      }}
                    >
                      {cooldown}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="mobile-touch-row">
          <button
            type="button"
            className="mobile-touch-btn"
            data-testid="touch-swap"
            aria-label="Смена оружия [Q]"
            onClick={() => sendCommand({ type: 'SWAP_WEAPON' })}
          >
            <span className="mobile-touch-key">Q</span>
            <span className="mobile-touch-label">Оруж.</span>
          </button>
          <button
            type="button"
            className="mobile-touch-btn"
            data-testid="touch-wait"
            aria-label="Ждать [Пробел]"
            onClick={() => sendCommand({ type: 'WAIT' })}
          >
            <span className="mobile-touch-key">␣</span>
            <span className="mobile-touch-label">Ждать</span>
          </button>
          <button
            type="button"
            className="mobile-touch-btn"
            data-testid="touch-block"
            aria-label="Блок [B]"
            onClick={() => sendCommand({ type: 'BLOCK' })}
          >
            <span className="mobile-touch-key">B</span>
            <span className="mobile-touch-label">Блок</span>
          </button>
          <button
            type="button"
            className="mobile-touch-btn"
            data-testid="touch-observe"
            aria-label="Наблюдать [F]"
            onClick={() => sendCommand({ type: 'OBSERVE' })}
          >
            <span className="mobile-touch-key">F</span>
            <span className="mobile-touch-label">Набл.</span>
          </button>
        </div>

        <div className="mobile-touch-row">
          <button
            type="button"
            className="mobile-touch-btn"
            data-testid="touch-inventory"
            aria-label="Рюкзак [I]"
            onClick={() => setModal('inventory')}
          >
            <span className="mobile-touch-key">I</span>
            <span className="mobile-touch-label">Рюкзак</span>
          </button>
          <button
            type="button"
            className="mobile-touch-btn"
            data-testid="touch-skills"
            aria-label="Навыки [K]"
            onClick={() => setModal('skills')}
          >
            <span className="mobile-touch-key">K</span>
            <span className="mobile-touch-label">Навыки</span>
          </button>
        </div>
      </div>
    </div>
  );
}
