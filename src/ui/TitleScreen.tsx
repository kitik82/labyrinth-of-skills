import { useEffect, useRef, useState } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { getOutfitLabel } from '../render/heroSprite.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';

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

function TitleKeyArtBackdrop({ mood }: { mood: 'ambient' | 'true' }) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef<'ambient' | 'true'>(mood);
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

      const targetMix = moodRef.current === 'true' ? 1 : 0;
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

      // Archway mist tint (warm ember shift when the run crest modal is open)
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

function CrestDiamondEmblem() {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id="crestBrass" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff0bd" />
          <stop offset="50%" stopColor="#d4a259" />
          <stop offset="100%" stopColor="#7a4e24" />
        </linearGradient>
        <linearGradient id="crestCrimson" x1="18" y1="5" x2="18" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e84a4f" />
          <stop offset="58%" stopColor="#991a26" />
          <stop offset="100%" stopColor="#420911" />
        </linearGradient>
      </defs>
      <path
        d="M18 2.5L33.5 18L18 33.5L2.5 18L18 2.5Z"
        fill="rgba(16, 11, 16, 0.9)"
        stroke="url(#crestBrass)"
        strokeWidth="1.6"
      />
      <path
        d="M18 7.5L28.5 18L18 28.5L7.5 18L18 7.5Z"
        fill="url(#crestCrimson)"
        stroke="rgba(255, 224, 152, 0.55)"
        strokeWidth="1"
      />
      <path d="M18 12.5L23.5 18L18 23.5L12.5 18L18 12.5Z" fill="#ffdf8a" fillOpacity="0.9" />
    </svg>
  );
}

interface NewRunModalProps {
  onClose: () => void;
}

function NewRunModal({ onClose }: NewRunModalProps) {
  const { characterProfile, hasSavedRun, savedRunTurn, startNewRun, setModal } = useGameStore();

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

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'radial-gradient(ellipse at center, rgba(16, 12, 18, 0.58) 0%, rgba(5, 4, 9, 0.84) 100%)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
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
          maxWidth: 500,
          padding: '26px 26px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
          borderRadius: 14,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h2
              id="new-run-title"
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: '#f6e7c8',
              }}
            >
              Новый спуск
            </h2>
          </div>
          <button
            type="button"
            className="btn-stone"
            aria-label="Закрыть"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              cursor: 'pointer',
              fontSize: 15,
              lineHeight: 1,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            ✕
          </button>
        </div>

        <hr className="ui-brass-divider" style={{ margin: '-4px 0 0' }} />

        {/* Clickable Hero Row */}
        <button
          type="button"
          className="title-newrun-hero"
          data-testid="btn-newrun-character"
          onClick={() => setModal('character')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 13, minWidth: 0 }}>
            <div
              style={{
                padding: 2,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #f7d469 0%, #8a622a 55%, #d4a259 100%)',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.55)',
                lineHeight: 0,
                flexShrink: 0,
              }}
            >
              <HeroPortraitCanvas appearance={characterProfile} size={46} borderColor="#231c18" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                data-testid="title-char-name"
                style={{
                  fontSize: 18.5,
                  fontWeight: 600,
                  color: '#fff3d6',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {characterProfile.name}
              </div>
              <div style={{ fontSize: 14.5, color: '#b8a890', marginTop: 2 }}>
                {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} ·{' '}
                {getOutfitLabel(characterProfile.outfit)}
              </div>
            </div>
          </div>
          <span
            className="ui-stat-pill"
            style={{
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              color: '#f2ca78',
              borderColor: 'rgba(212, 162, 89, 0.42)',
              padding: '4px 10px',
              flexShrink: 0,
            }}
          >
            Изменить
          </span>
        </button>

        {/* Single-Mode Crest Card: «Настоящая» */}
        <div
          data-testid="diff-true"
          className="title-single-mode-crest ui-corner-ornament"
          aria-describedby="new-run-diff-desc"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
            <CrestDiamondEmblem />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  color: '#fff0d2',
                  lineHeight: 1.2,
                }}
              >
                Путь: {DIFFICULTIES.true.name}
              </div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: '#e59a86',
                  marginTop: 3,
                }}
              >
                {DIFFICULTIES.true.subtitle} · 1-й этаж
              </div>
            </div>
          </div>
          <p
            id="new-run-diff-desc"
            style={{
              margin: '12px 0 0',
              fontSize: 15,
              lineHeight: 1.5,
              color: '#ddd0b9',
            }}
          >
            {DIFFICULTIES.true.description}
          </p>
        </div>

        {/* Save Overwrite Warning */}
        {hasSavedRun && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              background: 'rgba(132, 34, 38, 0.22)',
              border: '1px solid rgba(212, 84, 78, 0.5)',
              borderRadius: 9,
              fontSize: 14,
              lineHeight: 1.45,
              color: '#f0bcb0',
            }}
          >
            Текущий спуск (Настоящая, ход {savedRunTurn}) будет перезаписан.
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
            className="title-cta-crimson font-ui"
            data-testid="btn-start-game"
            onClick={() => {
              onClose();
              void startNewRun('true');
            }}
            style={{
              padding: '11px 24px',
              fontSize: 15,
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              cursor: 'pointer',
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
    savedRunTurn,
    continueSavedRun,
    modal,
    setModal,
  } = useGameStore();
  const [newRunOpen, setNewRunOpen] = useState(false);

  const mood: 'ambient' | 'true' = newRunOpen ? 'true' : 'ambient';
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
            <p className="font-lore title-epigraph">
              Тьма испытывает тело, разум и волю.
            </p>
            <div className="title-subtitle-badge font-ui">
              <span aria-hidden="true" style={{ fontSize: 7, color: '#e8bc70' }}>◆</span>
              <span>Динамичный спуск · 1-й этаж</span>
            </div>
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
                        color: '#d4c5a8',
                        marginTop: 3,
                      }}
                    >
                      {characterProfile.name} · Настоящая · ход {savedRunTurn}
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
      {newRunOpen && modal === 'none' && <NewRunModal onClose={() => setNewRunOpen(false)} />}
    </div>
  );
}
