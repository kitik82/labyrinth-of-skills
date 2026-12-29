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

function TitleKeyArtBackdrop({ mode }: { mode: DifficultyId }) {
  const [loaded, setLoaded] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<DifficultyId>(mode);
  modeRef.current = mode;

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
    let moodBlend = modeRef.current === 'true' ? 1 : 0;

    // Map a normalized image coordinate (ix, iy) into viewport space matching object-fit: cover
    const imgW = 1600;
    const imgH = 900;
    const toScreen = (vw: number, vh: number, ix: number, iy: number): [number, number] => {
      const scale = Math.max(vw / imgW, vh / imgH);
      const dw = imgW * scale;
      const dh = imgH * scale;
      const anchorX = vw >= 900 ? 0.65 : 0.5;
      const ox = (vw - dw) * anchorX;
      const oy = (vh - dh) * 0.5;
      return [ox + ix * dw, oy + iy * dh];
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      const targetBlend = modeRef.current === 'true' ? 1 : 0;
      moodBlend += (targetBlend - moodBlend) * Math.min(1, dt * 3.5);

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

      // Subtle warm torchlight breathing shimmer anchored directly on both painted torches
      ctx.globalCompositeOperation = 'screen';
      const flickL = 0.08 + Math.sin(t * 5.2) * 0.025 + Math.sin(t * 11.3) * 0.014;
      const flickR = 0.085 + Math.sin(t * 4.7 + 1.8) * 0.026 + Math.sin(t * 10.1 + 0.6) * 0.014;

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

      // Very subtle difficulty mood haze rising from the dark descending stairwell
      const [ax, ay] = toScreen(vw, vh, 0.695, 0.68);
      const moodRad = Math.max(vw, vh) * 0.22;
      const mr = Math.round(48 + (168 - 48) * moodBlend);
      const mg = Math.round(136 + (48 - 136) * moodBlend);
      const mb = Math.round(142 + (46 - 142) * moodBlend);
      const moodGrad = ctx.createRadialGradient(ax, ay, 8, ax, ay, moodRad);
      moodGrad.addColorStop(0, `rgba(${mr}, ${mg}, ${mb}, 0.12)`);
      moodGrad.addColorStop(0.6, `rgba(${mr}, ${mg}, ${mb}, 0.04)`);
      moodGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = moodGrad;
      ctx.beginPath();
      ctx.arc(ax, ay, moodRad, 0, Math.PI * 2);
      ctx.fill();

      // Gentle drifting embers rising from both painted torches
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
      <img
        src={TITLE_BG_URL}
        alt=""
        aria-hidden="true"
        className="title-bg-img"
        onLoad={() => setLoaded(true)}
        style={{ opacity: loaded ? 1 : 0 }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
    </>
  );
}

export function TitleScreen() {
  const {
    chronicles,
    characterProfile,
    hasSavedRun,
    savedRunDifficulty,
    savedRunTurn,
    startNewRun,
    continueSavedRun,
    setModal,
  } = useGameStore();
  const [selected, setSelected] = useState<DifficultyId>('true');

  const isTrue = selected === 'true';
  const accentBorder = isTrue ? '#9e2b36' : '#2d8a8e';
  const accentText = isTrue ? '#e6a59e' : '#8fdcd6';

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
      <TitleKeyArtBackdrop mode={selected} />
      <div className="title-scrim" aria-hidden="true" />

      <div className="title-layout">
        <div className="title-column title-fade-in">
          {/* 1. Masthead */}
          <header>
            <div
              className="font-display"
              style={{
                fontSize: 12,
                fontWeight: 400,
                letterSpacing: '0.2em',
                color: '#b89458',
                marginBottom: 8,
                textShadow: '0 2px 10px rgba(0, 0, 0, 0.92)',
              }}
            >
              ◆ СТО ЭТАЖЕЙ · ОДИН ПУТЬ ВНИЗ
            </div>
            <h1 className="title-wordmark">
              Лабиринт
              <br />
              Навыков
            </h1>
            <svg
              aria-hidden="true"
              viewBox="0 0 280 14"
              width="280"
              height="14"
              style={{ display: 'block', maxWidth: '100%', marginTop: 12, marginBottom: 10 }}
            >
              <defs>
                <linearGradient id="titleRuleGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#c89a4d" stopOpacity="0.95" />
                  <stop offset="65%" stopColor="#8c6a36" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#8c6a36" stopOpacity="0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="7" x2="54" y2="7" stroke="#c89a4d" strokeWidth="1" strokeOpacity="0.85" />
              <polygon points="64,2 70,7 64,12 58,7" fill="none" stroke="#e0b868" strokeWidth="1.1" />
              <polygon points="64,5 66.5,7 64,9 61.5,7" fill="#e0b868" />
              <line x1="74" y1="7" x2="280" y2="7" stroke="url(#titleRuleGrad)" strokeWidth="1" />
            </svg>
            <p
              className="font-lore"
              style={{
                fontSize: 16,
                fontStyle: 'normal',
                lineHeight: 1.48,
                color: '#d4c3a4',
                margin: 0,
                textShadow: '0 2px 10px rgba(0, 0, 0, 0.92)',
              }}
            >
              Тьма испытывает тело, разум и волю.
            </p>
          </header>

          {/* 2. Forged Character Plaque */}
          <div
            className="title-plaque"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '11px 13px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <HeroPortraitCanvas appearance={characterProfile} size={50} borderColor="#8c6d42" />
              <div style={{ minWidth: 0 }}>
                <div
                  className="font-display"
                  data-testid="title-char-name"
                  style={{
                    fontSize: 19,
                    color: '#f7ecd0',
                    lineHeight: 1.12,
                    letterSpacing: '0.04em',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {characterProfile.name}
                </div>
                <div
                  className="font-lore"
                  style={{ fontSize: 13.5, fontStyle: 'normal', color: '#b4a38a', marginTop: 2 }}
                >
                  {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} ·{' '}
                  {getOutfitLabel(characterProfile.outfit)}
                </div>
              </div>
            </div>
            <button
              className="title-btn-iron"
              data-testid="btn-character"
              onClick={() => setModal('character')}
              style={{
                padding: '7px 14px',
                fontSize: 13,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Облик
            </button>
          </div>

          {/* 3. Forged Segmented Difficulty Selector */}
          <div>
            <div className="title-diff-segment" role="group" aria-label="Сложность">
              {(['normal', 'true'] as DifficultyId[]).map((id) => {
                const d = DIFFICULTIES[id];
                const active = selected === id;
                const activeBg =
                  id === 'true'
                    ? 'linear-gradient(180deg, rgba(118, 26, 36, 0.72) 0%, rgba(42, 12, 17, 0.94) 100%)'
                    : 'linear-gradient(180deg, rgba(24, 84, 92, 0.64) 0%, rgba(12, 34, 40, 0.94) 100%)';
                const activeShadow =
                  id === 'true'
                    ? 'inset 0 -2px 0 #d49a4a, inset 0 1px 0 rgba(255, 224, 190, 0.16)'
                    : 'inset 0 -2px 0 #4abfb9, inset 0 1px 0 rgba(196, 250, 244, 0.16)';
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`diff-${id}`}
                    aria-pressed={active}
                    className="title-diff-tab"
                    onClick={() => setSelected(id)}
                    style={{
                      background: active ? activeBg : undefined,
                      boxShadow: active ? activeShadow : undefined,
                      color: active ? '#f7ecd4' : undefined,
                    }}
                  >
                    <div
                      className="font-display"
                      style={{
                        fontSize: 19,
                        lineHeight: 1.08,
                        letterSpacing: '0.04em',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          style={{
                            fontSize: 9,
                            color: id === 'true' ? '#e5b869' : '#7cf0e4',
                          }}
                        >
                          ◆
                        </span>
                      )}
                      {d.name}
                    </div>
                    <div
                      className="font-lore"
                      style={{
                        fontSize: 12.5,
                        fontStyle: 'normal',
                        marginTop: 3,
                        color: active
                          ? id === 'true'
                            ? '#e8aa9c'
                            : '#91e3dd'
                          : '#8f8371',
                      }}
                    >
                      {d.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
            <div
              className="font-lore"
              style={{
                marginTop: 8,
                padding: '10px 13px',
                fontSize: 14,
                lineHeight: 1.48,
                color: '#d2c2a7',
                background: 'linear-gradient(90deg, rgba(16, 13, 20, 0.84) 0%, rgba(12, 10, 16, 0.66) 100%)',
                borderLeft: `2px solid ${accentBorder}`,
                borderTop: '1px solid rgba(90, 76, 59, 0.35)',
                borderBottom: '1px solid rgba(90, 76, 59, 0.25)',
                borderRadius: '0 1px 1px 0',
                transition: 'border-color 180ms ease',
              }}
            >
              {DIFFICULTIES[selected].description}
            </div>
          </div>

          {/* 4. Action Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {hasSavedRun ? (
              <>
                <button
                  type="button"
                  className="title-cta-primary"
                  data-testid="btn-continue-run"
                  onClick={() => void continueSavedRun()}
                  style={{
                    width: '100%',
                    padding: '14px 20px',
                    fontSize: 17.5,
                    fontWeight: 400,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    background: 'linear-gradient(180deg, #86202e 0%, #4b1019 100%)',
                    border: '1px solid #c99a4a',
                    color: '#fff4d6',
                  }}
                >
                  <span style={{ opacity: 0.72, fontSize: 10, marginRight: 9, verticalAlign: 'middle' }}>◆</span>
                  Продолжить спуск
                  <span style={{ opacity: 0.72, fontSize: 10, marginLeft: 9, verticalAlign: 'middle' }}>◆</span>
                  <span
                    className="font-lore"
                    style={{
                      display: 'block',
                      fontSize: 12.5,
                      fontStyle: 'normal',
                      fontWeight: 500,
                      letterSpacing: '0.03em',
                      color: '#ead4af',
                      marginTop: 2,
                    }}
                  >
                    {savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'} · ход {savedRunTurn}
                  </span>
                </button>
                <button
                  type="button"
                  className="title-btn-iron"
                  data-testid="btn-start-game"
                  onClick={() => void startNewRun(selected)}
                  style={{
                    width: '100%',
                    padding: '11px 18px',
                    fontSize: 14,
                    letterSpacing: '0.1em',
                    cursor: 'pointer',
                  }}
                >
                  Начать новый спуск
                </button>
              </>
            ) : (
              <button
                type="button"
                className="title-cta-primary"
                data-testid="btn-start-game"
                onClick={() => void startNewRun(selected)}
                style={{
                  width: '100%',
                  padding: '15px 22px',
                  fontSize: 18,
                  fontWeight: 400,
                  letterSpacing: '0.09em',
                  textTransform: 'uppercase',
                  background: isTrue
                    ? 'linear-gradient(180deg, #86202e 0%, #4b1019 100%)'
                    : 'linear-gradient(180deg, #1f747e 0%, #103d43 100%)',
                  border: `1px solid ${isTrue ? '#c99a4a' : '#5ac0be'}`,
                  color: '#fff4d6',
                }}
              >
                <span style={{ opacity: 0.72, fontSize: 10, marginRight: 9, verticalAlign: 'middle' }}>◆</span>
                Войти в лабиринт
                <span style={{ opacity: 0.72, fontSize: 10, marginLeft: 9, verticalAlign: 'middle' }}>◆</span>
              </button>
            )}
          </div>

          {/* 5. Quiet Engraved Footer Ledger */}
          <footer
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              paddingTop: 12,
              borderTop: '1px solid rgba(184, 140, 66, 0.28)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <button
                type="button"
                data-testid="btn-chronicles"
                onClick={() => setModal('chronicles')}
                className="font-display"
                style={{
                  background: 'none',
                  border: 0,
                  padding: 0,
                  fontSize: 13.5,
                  fontWeight: 500,
                  letterSpacing: '0.04em',
                  color: accentText,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                  textDecorationColor: 'rgba(203, 187, 160, 0.34)',
                }}
              >
                Хроники Лабиринта
              </button>
              <span style={{ color: '#826b48', fontSize: 9 }} aria-hidden="true">◆</span>
              <button
                type="button"
                data-testid="btn-leaderboard"
                onClick={() => setModal('leaderboard')}
                className="font-display"
                style={{
                  background: 'none',
                  border: 0,
                  padding: 0,
                  fontSize: 13.5,
                  fontWeight: 500,
                  letterSpacing: '0.04em',
                  color: '#f2c968',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                  textDecorationColor: 'rgba(242, 201, 104, 0.36)',
                }}
              >
                Лидерборд
              </button>
            </div>
            <div
              className="font-ui"
              style={{
                fontSize: 12.5,
                color: '#a99b84',
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '0.02em',
              }}
            >
              Попыток {chronicles.totalAttempts} · Смертей {chronicles.totalDeaths} · Этаж{' '}
              {chronicles.maxFloorReached || '—'}
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
