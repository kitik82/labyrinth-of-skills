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
              className="font-ui"
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.22em',
                color: '#a88c5d',
                marginBottom: 8,
              }}
            >
              СТО ЭТАЖЕЙ • ОДИН ПУТЬ ВНИЗ
            </div>
            <h1
              className="font-display"
              style={{
                fontSize: 'clamp(34px, 4.4vw, 48px)',
                fontWeight: 700,
                lineHeight: 1.04,
                letterSpacing: '0.03em',
                margin: 0,
                color: '#efe4cc',
                textShadow: '0 3px 0 #141016, 0 8px 24px rgba(0, 0, 0, 0.85)',
              }}
            >
              ЛАБИРИНТ НАВЫКОВ
            </h1>
            <div
              style={{
                width: 96,
                height: 1,
                background: 'linear-gradient(90deg, #b88c42 0%, rgba(184, 140, 66, 0) 100%)',
                marginTop: 14,
                marginBottom: 12,
              }}
            />
            <p
              className="font-ui"
              style={{
                fontSize: 14.5,
                lineHeight: 1.5,
                color: '#cbbba0',
                margin: 0,
                textShadow: '0 2px 8px rgba(0, 0, 0, 0.9)',
              }}
            >
              Тьма испытывает тело, разум и волю.
            </p>
          </header>

          {/* 2. Compact Character Plaque */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 12px',
              background: 'rgba(20, 17, 25, 0.82)',
              border: '1px solid #443b34',
              borderRadius: 3,
              boxShadow: 'inset 0 1px 0 rgba(255, 240, 210, 0.06), 0 6px 18px rgba(0, 0, 0, 0.45)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <HeroPortraitCanvas appearance={characterProfile} size={48} borderColor="#594a38" />
              <div style={{ minWidth: 0 }}>
                <div
                  className="font-display"
                  data-testid="title-char-name"
                  style={{
                    fontSize: 18,
                    color: '#f5ebd3',
                    lineHeight: 1.15,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {characterProfile.name}
                </div>
                <div
                  className="font-ui"
                  style={{ fontSize: 12.5, color: '#a89a84', marginTop: 2 }}
                >
                  {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} •{' '}
                  {getOutfitLabel(characterProfile.outfit)}
                </div>
              </div>
            </div>
            <button
              className="btn-stone font-ui"
              data-testid="btn-character"
              onClick={() => setModal('character')}
              style={{
                padding: '7px 14px',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Облик
            </button>
          </div>

          {/* 3. Unified Segmented Difficulty Selector */}
          <div>
            <div className="title-diff-segment" role="group" aria-label="Сложность">
              {(['normal', 'true'] as DifficultyId[]).map((id) => {
                const d = DIFFICULTIES[id];
                const active = selected === id;
                const activeBg =
                  id === 'true'
                    ? 'linear-gradient(180deg, rgba(112, 24, 34, 0.62) 0%, rgba(44, 14, 20, 0.92) 100%)'
                    : 'linear-gradient(180deg, rgba(24, 84, 92, 0.56) 0%, rgba(14, 36, 42, 0.92) 100%)';
                const activeShadow =
                  id === 'true'
                    ? 'inset 0 -2px 0 #c9444c, inset 0 1px 0 rgba(255, 224, 196, 0.14)'
                    : 'inset 0 -2px 0 #3caeb2, inset 0 1px 0 rgba(196, 250, 244, 0.14)';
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
                    <div className="font-display" style={{ fontSize: 18, lineHeight: 1.1 }}>
                      {d.name}
                    </div>
                    <div
                      className="font-ui"
                      style={{
                        fontSize: 11,
                        marginTop: 3,
                        color: active
                          ? id === 'true'
                            ? '#e89d95'
                            : '#87ded8'
                          : '#877c6b',
                      }}
                    >
                      {d.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
            <div
              className="font-ui"
              style={{
                marginTop: 8,
                padding: '10px 12px',
                fontSize: 12.5,
                lineHeight: 1.5,
                color: '#c9bba3',
                background: 'rgba(14, 12, 19, 0.72)',
                borderLeft: `2px solid ${accentBorder}`,
                borderRadius: '0 3px 3px 0',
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
                  className="font-ui title-cta-primary"
                  data-testid="btn-continue-run"
                  onClick={() => void continueSavedRun()}
                  style={{
                    width: '100%',
                    padding: '14px 20px',
                    fontSize: 14.5,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    background: 'linear-gradient(180deg, #8b202f 0%, #56121d 100%)',
                    border: '1px solid #c99a4a',
                    color: '#fff4d6',
                    boxShadow: '0 8px 22px rgba(0, 0, 0, 0.6)',
                  }}
                >
                  ПРОДОЛЖИТЬ СПУСК
                  <span
                    style={{
                      display: 'block',
                      fontSize: 11,
                      fontWeight: 500,
                      letterSpacing: '0.04em',
                      color: '#e8d2ac',
                      marginTop: 2,
                    }}
                  >
                    {savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'} • ход {savedRunTurn}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn-stone font-ui"
                  data-testid="btn-start-game"
                  onClick={() => void startNewRun(selected)}
                  style={{
                    width: '100%',
                    padding: '11px 18px',
                    fontSize: 13,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    cursor: 'pointer',
                  }}
                >
                  НАЧАТЬ НОВЫЙ СПУСК
                </button>
              </>
            ) : (
              <button
                type="button"
                className="font-ui title-cta-primary"
                data-testid="btn-start-game"
                onClick={() => void startNewRun(selected)}
                style={{
                  width: '100%',
                  padding: '15px 22px',
                  fontSize: 15,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  background: isTrue
                    ? 'linear-gradient(180deg, #8b202f 0%, #56121d 100%)'
                    : 'linear-gradient(180deg, #1f747e 0%, #12464d 100%)',
                  border: `1px solid ${isTrue ? '#c99a4a' : '#5ac0be'}`,
                  color: '#fff4d6',
                  boxShadow: '0 8px 22px rgba(0, 0, 0, 0.6)',
                }}
              >
                ВОЙТИ В ЛАБИРИНТ
              </button>
            )}
          </div>

          {/* 5. Quiet Inline Ledger Footer */}
          <footer
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              paddingTop: 12,
              borderTop: '1px solid rgba(112, 98, 78, 0.3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                data-testid="btn-chronicles"
                onClick={() => setModal('chronicles')}
                className="font-ui"
                style={{
                  background: 'none',
                  border: 0,
                  padding: 0,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: accentText,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                  textDecorationColor: 'rgba(203, 187, 160, 0.32)',
                }}
              >
                Хроники Лабиринта
              </button>
              <span style={{ color: '#6b6052', fontSize: 12 }} aria-hidden="true">·</span>
              <button
                type="button"
                data-testid="btn-leaderboard"
                onClick={() => setModal('leaderboard')}
                className="font-ui"
                style={{
                  background: 'none',
                  border: 0,
                  padding: 0,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: '#f7d469',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                  textDecorationColor: 'rgba(247, 212, 105, 0.34)',
                }}
              >
                Лидерборд
              </button>
            </div>
            <div
              className="font-ui"
              style={{
                fontSize: 12,
                color: '#9e9382',
                fontVariantNumeric: 'tabular-nums',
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
