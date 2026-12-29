import { useEffect, useRef, useState } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { getOutfitLabel } from '../render/heroSprite.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import type { DifficultyId } from '../core/types/index.ts';

const TITLE_BG_URL = `${(import.meta.env.BASE_URL || './').replace(/\/?$/, '/')}assets/ui/title_bg.jpg`;

interface SoftEmber {
  torchIdx: 0 | 1;
  x: number;
  y: number;
  vy: number;
  driftPhase: number;
  r: number;
  life: number;
  maxLife: number;
  alpha: number;
}

function spawnSoftEmber(torchIdx: 0 | 1, randomizeLife = false): SoftEmber {
  // Coordinates normalized to the 16:9 key-art flame tips
  const baseX = torchIdx === 0 ? 0.472 : 0.882;
  const baseY = torchIdx === 0 ? 0.405 : 0.385;
  const maxLife = 2.6 + Math.random() * 2.4;
  const life = randomizeLife ? Math.random() * maxLife : 0;
  return {
    torchIdx,
    x: baseX + (Math.random() - 0.5) * 0.03,
    y: baseY - (life / maxLife) * 0.16,
    vy: 0.022 + Math.random() * 0.024,
    driftPhase: Math.random() * Math.PI * 2,
    r: 1 + Math.random() * 1.4,
    life,
    maxLife,
    alpha: 0.38 + Math.random() * 0.42,
  };
}

function TitleKeyArtBackdrop({ mood }: { mood: 'ambient' | DifficultyId }) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef<'ambient' | DifficultyId>(mood);
  moodRef.current = mood;

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    }
  }, []);

  // Subtle pointer parallax on desktop only (locked layer keeps flames & sparks aligned!)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!layerRef.current || window.innerWidth < 900) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      layerRef.current.style.transform = `translate3d(${(-nx * 6).toFixed(1)}px, ${(-ny * 4).toFixed(1)}px, 0) scale(1.02)`;
    };
    const onResize = () => {
      if (!layerRef.current) return;
      if (window.innerWidth < 900) layerRef.current.style.transform = 'none';
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const embers: SoftEmber[] = Array.from({ length: 16 }, (_, i) =>
      spawnSoftEmber((i % 2) as 0 | 1, true)
    );

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let emberMix = 0;

    // Matches CSS object-fit: cover + object-position on desktop (64% 50%) & mobile (69% 38%)
    const imgW = 1600;
    const imgH = 900;
    const toScreen = (vw: number, vh: number, ix: number, iy: number): [number, number] => {
      const scale = Math.max(vw / imgW, vh / imgH);
      const dw = imgW * scale;
      const dh = imgH * scale;
      const isDesktop = vw >= 900;
      const anchorX = isDesktop ? 0.64 : 0.69;
      const anchorY = isDesktop ? 0.5 : 0.38;
      const ox = (vw - dw) * anchorX;
      const oy = (vh - dh) * anchorY;
      return [ox + ix * dw, oy + iy * dh];
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      const targetMix = moodRef.current === 'true' ? 1 : moodRef.current === 'normal' ? -1 : 0;
      emberMix += (targetMix - emberMix) * Math.min(1, dt * 3.5);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cw = Math.round(vw * dpr);
      const ch = Math.round(vh * dpr);
      if (c.width !== cw || c.height !== ch) {
        c.width = cw;
        c.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      // Warm breathing torchlight anchored on both painted sconces
      ctx.globalCompositeOperation = 'screen';
      const flickL = 0.085 + Math.sin(t * 5.2) * 0.025 + Math.sin(t * 11.3) * 0.014;
      const flickR = 0.09 + Math.sin(t * 4.7 + 1.8) * 0.026 + Math.sin(t * 10.1 + 0.6) * 0.014;

      const drawWarmGlow = (ix: number, iy: number, radiusFactor: number, alpha: number) => {
        const [sx, sy] = toScreen(vw, vh, ix, iy);
        const rad = Math.max(vw, vh) * radiusFactor;
        const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
        g.addColorStop(0, `rgba(255, 178, 86, ${alpha.toFixed(3)})`);
        g.addColorStop(0.45, `rgba(218, 108, 42, ${(alpha * 0.42).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      };

      drawWarmGlow(0.472, 0.405, 0.19, flickL);
      drawWarmGlow(0.882, 0.385, 0.21, flickR);

      // Archway mist tint (slate mist by default / normal; muted embers on true)
      const [ax, ay] = toScreen(vw, vh, 0.695, 0.68);
      const moodRad = Math.max(vw, vh) * 0.23;
      const trueT = Math.max(0, emberMix);
      const r = Math.round(78 + (158 - 78) * trueT);
      const g = Math.round(104 + (68 - 104) * trueT);
      const b = Math.round(112 + (56 - 112) * trueT);
      const moodGrad = ctx.createRadialGradient(ax, ay, 8, ax, ay, moodRad);
      moodGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.14)`);
      moodGrad.addColorStop(0.6, `rgba(${r}, ${g}, ${b}, 0.05)`);
      moodGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = moodGrad;
      ctx.beginPath();
      ctx.arc(ax, ay, moodRad, 0, Math.PI * 2);
      ctx.fill();

      // Gentle drifting embers
      for (let i = 0; i < embers.length; i++) {
        const em = embers[i]!;
        em.life += dt;
        em.y -= em.vy * dt;
        em.x += Math.sin(t * 2.1 + em.driftPhase) * 0.004 * dt;
        if (em.life >= em.maxLife) {
          embers[i] = spawnSoftEmber(em.torchIdx, false);
          continue;
        }
        const fade = Math.sin((em.life / em.maxLife) * Math.PI);
        const [ex, ey] = toScreen(vw, vh, em.x, em.y);
        const a = em.alpha * fade;
        ctx.fillStyle = `rgba(255, 200, 114, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, em.r, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <>
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          background: 'radial-gradient(ellipse at 68% 46%, #1b1824 0%, #0a090e 72%)',
          zIndex: 0,
        }}
      />
      <div ref={layerRef} className="title-art-layer" aria-hidden="true">
        <img
          ref={imgRef}
          src={TITLE_BG_URL}
          alt=""
          className="title-bg-img"
          onLoad={() => setLoaded(true)}
          style={{ opacity: loaded ? 1 : 0 }}
        />
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        />
      </div>
    </>
  );
}

interface NewRunModalProps {
  selected: DifficultyId;
  onSelect: (id: DifficultyId) => void;
  onClose: () => void;
}

function NewRunModal({ selected, onSelect, onClose }: NewRunModalProps) {
  const { characterProfile, hasSavedRun, savedRunDifficulty, savedRunTurn, startNewRun, setModal } =
    useGameStore();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isTrue = selected === 'true';
  const ctaBg = isTrue
    ? 'linear-gradient(180deg, #7a2926 0%, #481716 100%)'
    : 'linear-gradient(180deg, #3c575e 0%, #223438 100%)';
  const ctaBorder = isTrue ? '#b6473a' : '#789ca3';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 5, 10, 0.78)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 45,
        padding: 18,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="panel-stone font-ui"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-run-title"
        data-testid="new-run-modal"
        style={{
          width: '100%',
          maxWidth: 520,
          padding: '24px 24px 22px',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2
            id="new-run-title"
            style={{
              margin: 0,
              fontSize: 23,
              fontWeight: 700,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: '#f2e4c7',
            }}
          >
            Новый спуск
          </h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              border: '1px solid #4c4138',
              background: 'rgba(14, 12, 18, 0.8)',
              color: '#c6b79c',
              borderRadius: 2,
              cursor: 'pointer',
              fontSize: 16,
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>

        {/* Clickable Hero Row */}
        <button
          type="button"
          className="title-newrun-hero"
          data-testid="btn-newrun-character"
          onClick={() => setModal('character')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <HeroPortraitCanvas appearance={characterProfile} size={46} borderColor="#786244" />
            <div style={{ minWidth: 0 }}>
              <div
                data-testid="title-char-name"
                style={{
                  fontSize: 18.5,
                  fontWeight: 600,
                  color: '#f5ebd6',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {characterProfile.name}
              </div>
              <div style={{ fontSize: 15, color: '#a99a84', marginTop: 2 }}>
                {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} ·{' '}
                {getOutfitLabel(characterProfile.outfit)}
              </div>
            </div>
          </div>
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#d4a259',
              flexShrink: 0,
            }}
          >
            Изменить
          </span>
        </button>

        {/* Difficulty Radio Group */}
        <div>
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: '#9e907c',
              marginBottom: 8,
            }}
          >
            Выбор пути
          </div>
          <div
            className="title-diff-grid"
            role="radiogroup"
            aria-label="Сложность"
            aria-describedby="new-run-diff-desc"
          >
            {(['normal', 'true'] as DifficultyId[]).map((id) => {
              const d = DIFFICULTIES[id];
              const active = selected === id;
              const borderColor = active ? (id === 'true' ? '#b6473a' : '#789ca3') : undefined;
              const bg = active
                ? id === 'true'
                  ? 'rgba(122, 41, 38, 0.24)'
                  : 'rgba(77, 105, 111, 0.26)'
                : undefined;
              const subColor = active ? (id === 'true' ? '#d68878' : '#a6c2c6') : '#8f816d';
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`diff-${id}`}
                  className="title-diff-card"
                  onClick={() => onSelect(id)}
                  style={{ borderColor, background: bg, color: active ? '#f5e8cc' : undefined }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 17.5,
                      fontWeight: 600,
                      letterSpacing: '0.04em',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        display: 'inline-block',
                        width: 7,
                        height: 7,
                        transform: 'rotate(45deg)',
                        background: active ? (id === 'true' ? '#d68878' : '#a6c2c6') : 'transparent',
                        border: `1px solid ${active ? (id === 'true' ? '#d68878' : '#a6c2c6') : '#6d6050'}`,
                      }}
                    />
                    {d.name}
                  </div>
                  <div style={{ fontSize: 14.5, color: subColor, marginTop: 4 }}>{d.subtitle}</div>
                </button>
              );
            })}
          </div>
          <p
            id="new-run-diff-desc"
            style={{
              margin: '10px 0 0',
              fontSize: 15.5,
              lineHeight: 1.5,
              color: '#d4c6ae',
            }}
          >
            {DIFFICULTIES[selected].description}
          </p>
        </div>

        {/* Save Overwrite Warning */}
        {hasSavedRun && (
          <div
            role="alert"
            style={{
              padding: '10px 13px',
              background: 'rgba(122, 41, 38, 0.2)',
              border: '1px solid rgba(182, 71, 58, 0.55)',
              borderRadius: 2,
              fontSize: 14.5,
              lineHeight: 1.45,
              color: '#e6b2a6',
            }}
          >
            Текущий спуск ({savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'}, ход{' '}
            {savedRunTurn}) будет перезаписан.
          </div>
        )}

        {/* Footer Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 2 }}>
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={onClose}
            style={{
              padding: '11px 18px',
              fontSize: 15,
              fontWeight: 600,
              letterSpacing: '0.06em',
              cursor: 'pointer',
            }}
          >
            Назад
          </button>
          <button
            type="button"
            data-testid="btn-start-game"
            onClick={() => {
              onClose();
              void startNewRun(selected);
            }}
            style={{
              padding: '11px 22px',
              fontSize: 15.5,
              fontWeight: 700,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              background: ctaBg,
              border: `1px solid ${ctaBorder}`,
              borderRadius: 2,
              color: '#f7ecd4',
              cursor: 'pointer',
              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
            }}
          >
            {hasSavedRun ? 'Перезаписать и начать' : 'Начать спуск'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function TitleScreen() {
  const {
    chronicles,
    characterProfile,
    hasSavedRun,
    savedRunDifficulty,
    savedRunTurn,
    continueSavedRun,
    modal,
    setModal,
  } = useGameStore();
  const [selected, setSelected] = useState<DifficultyId>('normal');
  const [newRunOpen, setNewRunOpen] = useState(false);

  const mood: 'ambient' | DifficultyId = newRunOpen ? selected : 'ambient';
  const navPointer = (
    <span className="title-nav-pointer" aria-hidden="true">
      ◆
    </span>
  );

  return (
    <div
      className="scroll-dark"
      style={{
        position: 'relative',
        height: '100vh',
        overflowY: 'auto',
        background: '#0a090e',
        color: '#efe4cc',
      }}
    >
      <TitleKeyArtBackdrop mood={mood} />
      <div className="title-scrim" aria-hidden="true" />

      {/* Top-right compact help button */}
      <div className="title-corner-actions">
        <button
          type="button"
          className="title-icon-btn"
          data-testid="btn-title-help"
          aria-label="Управление и справка"
          title="Управление и справка"
          onClick={() => setModal('help')}
        >
          ?
        </button>
      </div>

      <div className="title-layout">
        <div className="title-column">
          {/* 1. Emblem & Single Atmospheric Epigraph */}
          <header>
            <h1 className="title-wordmark">
              <span className="title-wordmark-top">Лабиринт</span>
              <span className="title-wordmark-bottom">Навыков</span>
            </h1>
            <svg
              aria-hidden="true"
              className="title-rule-svg title-rule-desktop"
              viewBox="0 0 360 12"
            >
              <defs>
                <linearGradient id="titleRuleGradL" x1="0" y1="0" x2="360" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#d4a259" stopOpacity="0.92" />
                  <stop offset="68%" stopColor="#6d5232" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="#6d5232" stopOpacity="0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="6" x2="360" y2="6" stroke="url(#titleRuleGradL)" strokeWidth="1.2" />
              <polygon points="8,2 12,6 8,10 4,6" fill="#d4a259" />
            </svg>
            <svg
              aria-hidden="true"
              className="title-rule-svg title-rule-mobile"
              viewBox="0 0 280 12"
            >
              <defs>
                <linearGradient id="titleRuleGradC" x1="0" y1="0" x2="280" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#6d5232" stopOpacity="0" />
                  <stop offset="35%" stopColor="#d4a259" stopOpacity="0.72" />
                  <stop offset="50%" stopColor="#e4bc72" stopOpacity="0.95" />
                  <stop offset="65%" stopColor="#d4a259" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#6d5232" stopOpacity="0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="6" x2="280" y2="6" stroke="url(#titleRuleGradC)" strokeWidth="1.2" />
              <polygon points="140,2 144,6 140,10 136,6" fill="#d4a259" />
            </svg>
            <p
              className="font-lore"
              style={{
                margin: 0,
                fontSize: 'clamp(20px, 1.9vw, 23px)',
                lineHeight: 1.35,
                letterSpacing: '0.02em',
                color: '#d4c5aa',
                textShadow: '0 2px 12px rgba(0, 0, 0, 0.96), 0 0 2px rgba(0, 0, 0, 0.9)',
              }}
            >
              Тьма испытывает тело, разум и волю.
            </p>
          </header>

          {/* 2. Frameless Vertical Game Menu */}
          <nav className="title-nav" aria-label="Главное меню">
            {hasSavedRun ? (
              <>
                <button
                  type="button"
                  data-testid="btn-continue-run"
                  className="title-nav-item title-nav-item--primary"
                  style={{ animationDelay: '120ms' }}
                  onClick={() => void continueSavedRun()}
                >
                  {navPointer}
                  <span>
                    Продолжить спуск
                    <span
                      style={{
                        display: 'block',
                        fontSize: 14,
                        fontWeight: 400,
                        letterSpacing: '0.05em',
                        textTransform: 'none',
                        color: '#cfc0a4',
                        marginTop: 3,
                      }}
                    >
                      {characterProfile.name} ·{' '}
                      {savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'} · ход {savedRunTurn}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="btn-new-run"
                  className="title-nav-item"
                  style={{ animationDelay: '180ms' }}
                  onClick={() => setNewRunOpen(true)}
                >
                  {navPointer}
                  <span>Новый спуск</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="btn-open-new-run"
                className="title-nav-item title-nav-item--primary"
                style={{ animationDelay: '120ms' }}
                onClick={() => setNewRunOpen(true)}
              >
                {navPointer}
                <span>Войти в лабиринт</span>
              </button>
            )}

            <button
              type="button"
              data-testid="btn-character"
              className="title-nav-item"
              style={{ animationDelay: '240ms' }}
              onClick={() => setModal('character')}
            >
              {navPointer}
              <span>Облик</span>
            </button>
            <button
              type="button"
              data-testid="btn-chronicles"
              className="title-nav-item"
              style={{ animationDelay: '300ms' }}
              onClick={() => setModal('chronicles')}
            >
              {navPointer}
              <span>Хроники</span>
            </button>
            <button
              type="button"
              data-testid="btn-leaderboard"
              className="title-nav-item"
              style={{ animationDelay: '360ms' }}
              onClick={() => setModal('leaderboard')}
            >
              {navPointer}
              <span>Лидерборд</span>
            </button>
          </nav>

          {/* Quiet record corner (hidden for brand-new players with 0 attempts) */}
          {chronicles.totalAttempts > 0 && (
            <div className="title-stat-corner">
              Попыток {chronicles.totalAttempts} · Смертей {chronicles.totalDeaths} · Этаж{' '}
              {chronicles.maxFloorReached || '—'}
            </div>
          )}
        </div>
      </div>

      {/* Step 2 Modal ("Новый спуск") — stays mounted while editing Character Appearance */}
      {newRunOpen && modal === 'none' && (
        <NewRunModal
          selected={selected}
          onSelect={setSelected}
          onClose={() => setNewRunOpen(false)}
        />
      )}
    </div>
  );
}
