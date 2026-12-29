import { useEffect, useRef, useState } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { SKILLS } from '../content/skills.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas, HeroSpritePreview } from './CharacterCreationModal.tsx';
import type { DifficultyId } from '../core/types/index.ts';

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  isMote: boolean;
}

function TitleBackdropCanvas({ mode }: { mode: DifficultyId }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<DifficultyId>(mode);
  modeRef.current = mode;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const embers: Ember[] = Array.from({ length: 48 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.012,
      vy: 0.018 + Math.random() * 0.042,
      r: i % 5 === 0 ? 2.4 : 1.1 + Math.random() * 1.4,
      alpha: 0.25 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      isMote: i % 3 === 0,
    }));

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let glowBlend = modeRef.current === 'true' ? 1 : 0;

    const drawTorch = (tx: number, ty: number, time: number, seed: number) => {
      const flick =
        1 + Math.sin(time * 7.2 + seed) * 0.08 + Math.sin(time * 13.7 + seed * 1.9) * 0.05;

      // Warm radial light pool on surrounding stone archway
      const pool = ctx.createRadialGradient(tx, ty - 8, 4, tx, ty - 8, 210 * flick);
      pool.addColorStop(0, 'rgba(245, 166, 62, 0.26)');
      pool.addColorStop(0.35, 'rgba(186, 82, 34, 0.11)');
      pool.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.arc(tx, ty - 8, 210 * flick, 0, Math.PI * 2);
      ctx.fill();

      // Iron brazier bowl & stand
      ctx.fillStyle = '#120f17';
      ctx.fillRect(tx - 5, ty + 8, 10, 42);
      ctx.fillStyle = '#2a2430';
      ctx.fillRect(tx - 3, ty + 8, 4, 42);
      ctx.fillStyle = '#14111a';
      ctx.beginPath();
      ctx.moveTo(tx - 16, ty + 2);
      ctx.lineTo(tx + 16, ty + 2);
      ctx.lineTo(tx + 11, ty + 14);
      ctx.lineTo(tx - 11, ty + 14);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#3d333c';
      ctx.fillRect(tx - 15, ty + 1, 30, 3);

      // Flickering flame tongues
      const fh = 24 * flick;
      const sway = Math.sin(time * 9.5 + seed) * 3.5;
      ctx.fillStyle = 'rgba(218, 72, 32, 0.9)';
      ctx.beginPath();
      ctx.moveTo(tx - 11, ty + 2);
      ctx.quadraticCurveTo(tx - 12, ty - fh * 0.55, tx + sway, ty - fh);
      ctx.quadraticCurveTo(tx + 12, ty - fh * 0.55, tx + 11, ty + 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(250, 198, 76, 0.95)';
      ctx.beginPath();
      ctx.moveTo(tx - 6, ty + 2);
      ctx.quadraticCurveTo(tx - 6, ty - fh * 0.42, tx + sway * 0.6, ty - fh * 0.72);
      ctx.quadraticCurveTo(tx + 6, ty - fh * 0.42, tx + 6, ty + 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fff5cf';
      ctx.beginPath();
      ctx.arc(tx + sway * 0.25, ty - 4, 4 * flick, 0, Math.PI * 2);
      ctx.fill();
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      const targetBlend = modeRef.current === 'true' ? 1 : 0;
      glowBlend += (targetBlend - glowBlend) * Math.min(1, dt * 3.2);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep dark-medieval twilight sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#07060b');
      sky.addColorStop(0.45, '#110d18');
      sky.addColorStop(1, '#1a1117');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Ambient abyss glow behind the Labyrinth archway (shifts teal <-> crimson-gold by difficulty)
      const cx = w / 2;
      const archTopY = h * 0.14;
      const ar = Math.round(36 + (162 - 36) * glowBlend);
      const ag = Math.round(138 + (38 - 138) * glowBlend);
      const ab = Math.round(146 + (48 - 146) * glowBlend);
      const abyss = ctx.createRadialGradient(cx, h * 0.42, 20, cx, h * 0.42, Math.max(w, h) * 0.56);
      abyss.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.24)`);
      abyss.addColorStop(0.42, `rgba(${ar}, ${ag}, ${ab}, 0.08)`);
      abyss.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = abyss;
      ctx.fillRect(0, 0, w, h);

      // Distant colossal Labyrinth Tower spire silhouette
      const spireW = Math.min(260, w * 0.24);
      const spireLeft = cx - spireW / 2;
      const spireTop = Math.max(20, h * 0.04);
      ctx.fillStyle = 'rgba(13, 10, 18, 0.85)';
      ctx.beginPath();
      ctx.moveTo(spireLeft - 38, h);
      ctx.lineTo(spireLeft, spireTop + 95);
      ctx.lineTo(spireLeft + 18, spireTop + 42);
      ctx.lineTo(cx, spireTop);
      ctx.lineTo(spireLeft + spireW - 18, spireTop + 42);
      ctx.lineTo(spireLeft + spireW, spireTop + 95);
      ctx.lineTo(spireLeft + spireW + 38, h);
      ctx.closePath();
      ctx.fill();

      // Tiny warm distant slit windows inside the spire
      ctx.fillStyle = 'rgba(245, 198, 96, 0.22)';
      for (let i = 0; i < 6; i++) {
        const wy = spireTop + 80 + i * 54;
        const wx = cx + (i % 2 === 0 ? -18 : 14);
        ctx.fillRect(wx, wy, 4, 12);
      }

      // Flanking stone archway pillars & upper vaulted arch
      const pillarW = Math.max(58, Math.min(180, w * 0.14));
      const archInnerLeft = Math.max(pillarW * 0.55, cx - 520);
      const archInnerRight = Math.min(w - pillarW * 0.55, cx + 520);

      // Outer stone buttress columns
      ctx.fillStyle = '#0e0c14';
      ctx.fillRect(0, 0, archInnerLeft, h);
      ctx.fillRect(archInnerRight, 0, w - archInnerRight, h);

      // Carved stone blocks texture on side pillars
      ctx.strokeStyle = 'rgba(72, 64, 78, 0.22)';
      ctx.lineWidth = 1;
      for (let row = 0; row < Math.ceil(h / 42); row++) {
        const y = row * 42;
        const offset = (row % 2) * 26;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(archInnerLeft, y);
        ctx.moveTo(archInnerRight, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.fillStyle = row % 3 === 0 ? 'rgba(42, 38, 52, 0.24)' : 'rgba(26, 22, 34, 0.16)';
        if (archInnerLeft > 20) ctx.fillRect(offset % archInnerLeft, y + 2, 48, 38);
        if (w - archInnerRight > 20) ctx.fillRect(archInnerRight + (offset % Math.max(20, w - archInnerRight)), y + 2, 48, 38);
      }

      // Inner bevel trim on archway edges
      ctx.fillStyle = 'rgba(212, 162, 92, 0.14)';
      ctx.fillRect(archInnerLeft - 2, archTopY, 2, h);
      ctx.fillRect(archInnerRight, archTopY, 2, h);

      // Subtle rising subterranean mist along lower edge
      const mist = ctx.createLinearGradient(0, h * 0.68, 0, h);
      mist.addColorStop(0, 'rgba(18, 16, 26, 0)');
      mist.addColorStop(0.55, `rgba(${Math.round(28 + 20 * glowBlend)}, 24, 34, 0.34)`);
      mist.addColorStop(1, 'rgba(10, 8, 14, 0.78)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, h * 0.68, w, h * 0.32);

      // Flanking flickering braziers on wider viewports
      if (w >= 960) {
        const torchOffset = Math.min(w * 0.43, 525);
        const torchY = h * 0.56;
        drawTorch(cx - torchOffset, torchY, t, 0.4);
        drawTorch(cx + torchOffset, torchY, t, 2.7);
      }

      // Floating embers & dust motes
      for (const em of embers) {
        em.y -= em.vy * dt;
        em.x += (em.vx + Math.sin(t * 1.6 + em.phase) * 0.008) * dt;
        if (em.y < -0.04) {
          em.y = 1.04;
          em.x = Math.random();
        }
        if (em.x < -0.02) em.x = 1.02;
        if (em.x > 1.02) em.x = -0.02;

        const fade = Math.sin(Math.min(1, Math.max(0, em.y)) * Math.PI);
        const px = em.x * w;
        const py = em.y * h;
        const a = (em.alpha * fade).toFixed(2);
        if (em.isMote) {
          ctx.fillStyle = `rgba(180, 198, 214, ${(em.alpha * fade * 0.45).toFixed(2)})`;
        } else {
          ctx.fillStyle =
            glowBlend > 0.5
              ? `rgba(255, 192, 92, ${a})`
              : `rgba(132, 240, 230, ${(em.alpha * fade * 0.72).toFixed(2)})`;
        }
        ctx.beginPath();
        ctx.arc(px, py, em.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft framing vignette keeping UI sharp & readable
      const vig = ctx.createRadialGradient(cx, h * 0.46, Math.min(w, h) * 0.25, cx, h * 0.5, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(5, 4, 8, 0.72)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={ref}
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
  );
}

function CrestIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M14 2L17 7V21H11V7L14 2Z" fill="#d4932a" fillOpacity="0.28" stroke="#f5cc53" strokeWidth="1.4" />
      <path d="M14 2V26" stroke="#fff2b2" strokeWidth="1.1" />
      <path d="M7 18H21" stroke="#d4932a" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="14" cy="24" r="2" fill="#f5cc53" />
    </svg>
  );
}

function DifficultyEmblem({ id, active }: { id: DifficultyId; active: boolean }) {
  if (id === 'normal') {
    const stroke = active ? '#84f0e6' : '#6f9c9f';
    return (
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path
          d="M14 3L23 6.5V13.8C23 19.2 19.1 23.4 14 25.2C8.9 23.4 5 19.2 5 13.8V6.5L14 3Z"
          fill={active ? 'rgba(50, 181, 184, 0.24)' : 'rgba(50, 181, 184, 0.1)'}
          stroke={stroke}
          strokeWidth="1.6"
        />
        <path d="M14 7V21M9 13H19" stroke={stroke} strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }
  const stroke = active ? '#ff948b' : '#b35b5f';
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M6 22L21 7M21 7H15.5M21 7V12.5" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 22L7 7M7 7H12.5M7 7V12.5" stroke={active ? '#f5cc53' : '#9c7d4b'} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 19L12 16M19 19L16 16" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
    </svg>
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
  const totalSkills = Object.keys(SKILLS).length;

  return (
    <div
      className="scroll-dark"
      style={{
        position: 'relative',
        height: '100vh',
        overflowY: 'auto',
        background: '#0b0a0e',
        color: '#dcc8a2',
      }}
    >
      <TitleBackdropCanvas mode={selected} />

      <div
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '28px 24px 32px',
        }}
      >
        <div className="title-fade-in" style={{ maxWidth: 920, width: '100%' }}>
          {/* Grand Engraved Header */}
          <div style={{ textAlign: 'center', marginBottom: 26 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                marginBottom: 8,
              }}
            >
              <span style={{ width: 68, height: 1, background: 'linear-gradient(90deg, transparent, #a8772a)' }} />
              <CrestIcon />
              <span style={{ width: 68, height: 1, background: 'linear-gradient(90deg, #a8772a, transparent)' }} />
            </div>
            <div
              className="font-ui"
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: selected === 'true' ? '#e8b674' : '#73ded8',
                letterSpacing: '0.24em',
                marginBottom: 8,
                transition: 'color 220ms ease',
              }}
            >
              СТО ЭТАЖЕЙ • ОДИН ПУТЬ ВНИЗ
            </div>
            <h1
              className="font-display title-heading-gold"
              style={{
                fontSize: 'clamp(36px, 5vw, 56px)',
                fontWeight: 700,
                margin: 0,
                lineHeight: 1.08,
                letterSpacing: '0.04em',
              }}
            >
              ЛАБИРИНТ НАВЫКОВ
            </h1>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                marginTop: 12,
              }}
            >
              <span style={{ width: 112, height: 1, background: 'linear-gradient(90deg, transparent, #8c6a38)' }} />
              <span style={{ color: '#d4932a', fontSize: 10 }}>◆</span>
              <span style={{ width: 112, height: 1, background: 'linear-gradient(90deg, #8c6a38, transparent)' }} />
            </div>
            <p
              style={{
                color: '#d8c9ae',
                marginTop: 12,
                marginBottom: 0,
                fontSize: 15.5,
                lineHeight: 1.5,
                textShadow: '0 2px 8px rgba(0, 0, 0, 0.85)',
              }}
            >
              Тьма испытывает тело, разум и волю. Выживет лишь тот, кто познает её законы.
            </p>
          </div>

          {/* Hero Showcase Pedestal */}
          <div
            className="panel-stone"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 18px',
              marginBottom: 16,
              gap: 14,
              flexWrap: 'wrap',
              background:
                'radial-gradient(ellipse at 14% 50%, rgba(212, 147, 42, 0.14) 0%, transparent 45%), linear-gradient(180deg, rgba(36, 31, 44, 0.94) 0%, rgba(16, 13, 21, 0.96) 100%)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  padding: 2,
                  borderRadius: 3,
                  background: 'linear-gradient(135deg, #d4932a 0%, #5e4220 50%, #f5cc53 100%)',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.65)',
                }}
              >
                <HeroPortraitCanvas appearance={characterProfile} size={56} borderColor="#231c18" />
              </div>
              <HeroSpritePreview appearance={characterProfile} width={56} height={68} />
              <div>
                <div className="font-display" style={{ fontSize: 21, color: '#fff4d0', lineHeight: 1.15 }} data-testid="title-char-name">
                  {characterProfile.name}
                </div>
                <div className="font-ui" style={{ fontSize: 13, color: '#c4b59d', marginTop: 3 }}>
                  {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} • Облик сохраняется между забегами
                </div>
              </div>
            </div>
            <button
              className="btn-stone font-ui"
              data-testid="btn-character"
              onClick={() => setModal('character')}
              style={{
                padding: '10px 18px',
                fontSize: 13.5,
                fontWeight: 700,
                cursor: 'pointer',
                borderColor: '#d4932a',
                color: '#f7d469',
              }}
            >
              Настроить персонажа
            </button>
          </div>

          {/* Difficulty Selection Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16, marginBottom: 22 }}>
            {(['normal', 'true'] as DifficultyId[]).map((id) => {
              const d = DIFFICULTIES[id];
              const active = selected === id;
              const accent = id === 'true' ? '#eb3b49' : '#32b5b8';
              const cornerColor = active ? (id === 'true' ? '#f5cc53' : '#7cf0e4') : '#59504a';
              return (
                <button
                  key={id}
                  onClick={() => setSelected(id)}
                  data-testid={`diff-${id}`}
                  className="title-diff-card"
                  style={{
                    textAlign: 'left',
                    padding: '19px 22px',
                    color: cornerColor,
                    background: active
                      ? id === 'true'
                        ? 'radial-gradient(ellipse at 50% 0%, rgba(212, 147, 42, 0.14) 0%, transparent 62%), linear-gradient(180deg, rgba(110, 22, 34, 0.48) 0%, rgba(16, 13, 21, 0.96) 100%)'
                        : 'radial-gradient(ellipse at 50% 0%, rgba(124, 240, 228, 0.14) 0%, transparent 62%), linear-gradient(180deg, rgba(22, 92, 102, 0.44) 0%, rgba(14, 15, 22, 0.96) 100%)'
                      : 'linear-gradient(180deg, rgba(26, 23, 33, 0.84) 0%, rgba(14, 12, 18, 0.9) 100%)',
                    border: `2px solid ${active ? accent : '#3e3942'}`,
                    cursor: 'pointer',
                    boxShadow: active
                      ? `0 0 28px ${accent}38, inset 0 1px 0 rgba(255,245,210,0.16), 0 12px 26px rgba(0,0,0,0.6)`
                      : '0 8px 20px rgba(0,0,0,0.45)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9, gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <DifficultyEmblem id={id} active={active} />
                      <div>
                        <div className="font-display" style={{ fontSize: 25, color: active ? '#fff4d0' : '#efe4cc', lineHeight: 1.05 }}>
                          {d.name}
                        </div>
                        <div className="font-ui" style={{ fontSize: 11.5, fontWeight: 600, color: id === 'true' ? '#ff9d96' : '#84f0e6', marginTop: 2 }}>
                          {d.subtitle}
                        </div>
                      </div>
                    </div>
                    {active && (
                      <span
                        className="font-ui"
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          letterSpacing: '0.08em',
                          padding: '3px 9px',
                          borderRadius: 2,
                          border: `1px solid ${cornerColor}`,
                          background: 'rgba(10, 8, 14, 0.58)',
                          color: cornerColor,
                        }}
                      >
                        ВЫБРАНО
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize: 14, lineHeight: 1.56, color: active ? '#e2d4bb' : '#bfb199', margin: 0 }}>
                    {d.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Action Row */}
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginBottom: 22, flexWrap: 'wrap' }}>
            <button
              className="font-ui title-cta-btn"
              data-testid="btn-start-game"
              onClick={() => void startNewRun(selected)}
              style={{
                padding: '15px 36px',
                fontSize: 16,
                fontWeight: 700,
                letterSpacing: '0.05em',
                borderRadius: 3,
                background:
                  selected === 'true'
                    ? 'linear-gradient(180deg, #992032 0%, #631320 100%)'
                    : 'linear-gradient(180deg, #218591 0%, #14535c 100%)',
                border: `2px solid ${selected === 'true' ? '#f5cc53' : '#7cf0e4'}`,
                color: '#fff6d8',
                cursor: 'pointer',
                boxShadow:
                  selected === 'true'
                    ? '0 0 24px rgba(212, 147, 42, 0.34), 0 8px 24px rgba(0, 0, 0, 0.65)'
                    : '0 0 24px rgba(50, 181, 184, 0.3), 0 8px 24px rgba(0, 0, 0, 0.65)',
              }}
            >
              ВОЙТИ В ЛАБИРИНТ • {DIFFICULTIES[selected].name.toUpperCase()}
            </button>

            {hasSavedRun && (
              <button
                className="btn-stone font-ui"
                data-testid="btn-continue-run"
                onClick={() => void continueSavedRun()}
                style={{ padding: '14px 22px', fontSize: 14.5, fontWeight: 700, cursor: 'pointer', borderColor: '#d4932a', color: '#f7d469' }}
              >
                Продолжить ({savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'} • ход {savedRunTurn})
              </button>
            )}

            <button
              className="btn-stone font-ui"
              data-testid="btn-chronicles"
              onClick={() => setModal('chronicles')}
              style={{ padding: '14px 20px', fontSize: 14.5, fontWeight: 600, cursor: 'pointer' }}
            >
              Хроники Лабиринта ({chronicles.totalAttempts})
            </button>
          </div>

          {/* Chronicles Stat Bar */}
          <div
            className="panel-system"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              padding: '13px 10px',
              textAlign: 'center',
              fontSize: 12.5,
            }}
          >
            <div style={{ borderRight: '1px solid rgba(60, 154, 160, 0.28)' }}>
              <div style={{ color: '#84f0e6', fontSize: 21, fontWeight: 700 }} className="font-ui">
                {chronicles.totalAttempts}
              </div>
              <div style={{ color: '#b8ab95' }}>Попыток</div>
            </div>
            <div style={{ borderRight: '1px solid rgba(60, 154, 160, 0.28)' }}>
              <div style={{ color: '#ff8a82', fontSize: 21, fontWeight: 700 }} className="font-ui">
                {chronicles.totalDeaths}
              </div>
              <div style={{ color: '#b8ab95' }}>Смертей</div>
            </div>
            <div style={{ borderRight: '1px solid rgba(60, 154, 160, 0.28)' }}>
              <div style={{ color: '#f7d469', fontSize: 21, fontWeight: 700 }} className="font-ui">
                {chronicles.maxFloorReached || '—'}
              </div>
              <div style={{ color: '#b8ab95' }}>Макс. этаж</div>
            </div>
            <div>
              <div style={{ color: '#84f0e6', fontSize: 21, fontWeight: 700 }} className="font-ui">
                {chronicles.discoveredSkillIds.length}/{totalSkills}
              </div>
              <div style={{ color: '#b8ab95' }}>Навыков открыто</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
