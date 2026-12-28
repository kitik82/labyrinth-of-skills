import { useState, type CSSProperties } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { countDormantDiscovered } from '../core/narrative/chronicles.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import type { DifficultyId } from '../core/types/index.ts';

const EMBER_MOTES: Array<{
  left: string;
  bottom: string;
  size: number;
  duration: string;
  delay: string;
  drift: string;
  opacity: number;
}> = [
  { left: '8%', bottom: '8%', size: 3, duration: '11s', delay: '-2s', drift: '28px', opacity: 0.48 },
  { left: '16%', bottom: '18%', size: 2, duration: '14s', delay: '-6s', drift: '-18px', opacity: 0.38 },
  { left: '24%', bottom: '4%', size: 4, duration: '12.5s', delay: '-9s', drift: '36px', opacity: 0.56 },
  { left: '34%', bottom: '12%', size: 2.5, duration: '15s', delay: '-3.5s', drift: '22px', opacity: 0.34 },
  { left: '44%', bottom: '6%', size: 3, duration: '13s', delay: '-8s', drift: '-26px', opacity: 0.44 },
  { left: '54%', bottom: '16%', size: 2, duration: '10.5s', delay: '-1.5s', drift: '30px', opacity: 0.50 },
  { left: '62%', bottom: '5%', size: 3.5, duration: '13.8s', delay: '-7s', drift: '18px', opacity: 0.58 },
  { left: '69%', bottom: '20%', size: 2.5, duration: '12s', delay: '-4.2s', drift: '-22px', opacity: 0.46 },
  { left: '76%', bottom: '9%', size: 3, duration: '14.5s', delay: '-11s', drift: '34px', opacity: 0.60 },
  { left: '83%', bottom: '14%', size: 2, duration: '11.8s', delay: '-5.4s', drift: '-16px', opacity: 0.40 },
  { left: '89%', bottom: '7%', size: 4, duration: '15.2s', delay: '-2.8s', drift: '24px', opacity: 0.48 },
  { left: '59%', bottom: '28%', size: 2, duration: '16s', delay: '-10s', drift: '40px', opacity: 0.32 },
  { left: '72%', bottom: '32%', size: 2.5, duration: '13.2s', delay: '-6.5s', drift: '-28px', opacity: 0.42 },
  { left: '38%', bottom: '24%', size: 2, duration: '14.2s', delay: '-12s', drift: '26px', opacity: 0.30 },
];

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
  const [bgFailed, setBgFailed] = useState(false);
  const [bgLoaded, setBgLoaded] = useState(false);
  const dormant = countDormantDiscovered(chronicles);
  const isTrue = selected === 'true';

  const diffBrief = isTrue
    ? 'Суровый путь • Беспощадный мир, скрытые испытания, смерть обнуляет забег.'
    : 'Щадящий путь • Доступнее для первого спуска, смерть обнуляет забег.';

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        background:
          'radial-gradient(circle at 74% 44%, rgba(112, 100, 84, 0.12) 0%, rgba(26, 22, 19, 0.24) 26%, rgba(5, 5, 7, 0.94) 58%, #040507 90%)',
        color: '#d8d0c0',
      }}
    >
      {/* Subtle atmospheric base fallback behind key art */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'radial-gradient(circle at 76% 36%, rgba(140, 114, 76, 0.06) 0%, transparent 45%), ' +
            'radial-gradient(circle at 18% 82%, rgba(110, 38, 16, 0.08) 0%, transparent 52%)',
          pointerEvents: 'none',
        }}
      />

      {/* Full-bleed painterly key art */}
      {!bgFailed && (
        <img
          src="/assets/title_bg_manhwa.png"
          alt=""
          className="manhwa-art"
          onLoad={() => setBgLoaded(true)}
          onError={() => setBgFailed(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center right',
            opacity: bgLoaded ? 1 : 0,
            transition: 'opacity 420ms ease',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        />
      )}

      {/* Drifting smoldering coal-orange ember motes */}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 1 }}>
        {EMBER_MOTES.map((m, i) => (
          <span
            key={i}
            className="ember-mote"
            style={
              {
                left: m.left,
                bottom: m.bottom,
                width: m.size,
                height: m.size,
                animationDuration: m.duration,
                animationDelay: m.delay,
                '--ember-drift': m.drift,
                '--ember-opacity': String(m.opacity),
              } as CSSProperties
            }
          />
        ))}
      </div>

      {/* Brooding asymmetric pitch-soot vignette — deep left legibility, cathedral gate open on right */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          background:
            'linear-gradient(94deg, rgba(4, 5, 7, 0.94) 0%, rgba(4, 5, 7, 0.84) 28%, rgba(4, 5, 7, 0.35) 54%, rgba(5, 5, 7, 0.14) 76%, rgba(4, 5, 7, 0.36) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Smoldering bottom coal-mist glow + cinematic top & bottom pitch-soot framing fade */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          background:
            'radial-gradient(ellipse 68% 36% at 32% 102%, rgba(110, 38, 16, 0.14) 0%, transparent 72%), ' +
            'linear-gradient(180deg, rgba(4, 5, 7, 0.72) 0%, transparent 20%, transparent 70%, rgba(4, 5, 7, 0.94) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Editorial Left-Aligned Foreground Content (65%+ right canvas completely free!) */}
      <div
        className="scroll-dark"
        style={{
          position: 'relative',
          zIndex: 2,
          width: '100%',
          height: '100%',
          overflowY: 'auto',
          display: 'flex',
          alignItems: 'center',
          padding: 'clamp(28px, 5vh, 60px) clamp(28px, 5.5vw, 84px)',
        }}
      >
        <div style={{ width: '100%', maxWidth: 448 }}>
          {/* Grand Editorial Masthead */}
          <header style={{ marginBottom: 'clamp(22px, 3.6vh, 34px)' }}>
            <div
              className="sys-eyebrow sys-pulse"
              style={{
                marginBottom: 14,
                color: '#9a7f56',
                fontSize: 10.5,
                letterSpacing: '0.24em',
              }}
            >
              <span style={{ fontSize: 8, color: '#a82430' }}>◆</span>
              ХРОНИКИ ПЕРВОГО ЭТАЖА
            </div>

            <h1
              className="font-display"
              style={{
                fontSize: 'clamp(36px, 4.8vw, 58px)',
                fontWeight: 700,
                margin: 0,
                color: '#dfd7c8',
                textTransform: 'uppercase',
                letterSpacing: '0.075em',
                lineHeight: 1.04,
                textShadow:
                  '0 4px 18px rgba(0, 0, 0, 0.98), 0 0 28px rgba(0, 0, 0, 0.92), 0 0 18px rgba(140, 114, 76, 0.14)',
              }}
            >
              ЛАБИРИНТ
              <br />
              НАВЫКОВ
            </h1>

            <div className="filigree-divider filigree-divider-left" style={{ marginTop: 16, marginBottom: 14, maxWidth: 360 }}>
              <span className="filigree-diamond" />
            </div>

            <p
              className="font-ui"
              style={{
                color: '#9c9282',
                margin: 0,
                maxWidth: 380,
                fontSize: 'clamp(13px, 1.15vw, 14.5px)',
                fontWeight: 400,
                lineHeight: 1.62,
                letterSpacing: '0.015em',
                fontStyle: 'italic',
                textShadow: '0 2px 12px rgba(0, 0, 0, 0.98)',
              }}
            >
              Врата открыты. Выживут лишь те, кто читает удары и закаляет волю.
            </p>
          </header>

          {/* Compact Inline Difficulty Selector Ribbon */}
          <div style={{ marginBottom: 'clamp(18px, 2.8vh, 26px)', maxWidth: 380 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 22, marginBottom: 7 }}>
              {(['true', 'normal'] as DifficultyId[]).map((id) => {
                const d = DIFFICULTIES[id];
                const active = selected === id;
                const activeColor = id === 'true' ? '#c96f78' : '#d8d0c0';
                const underline =
                  id === 'true'
                    ? 'linear-gradient(90deg, #5c0f18 0%, #a82430 50%, #5c0f18 100%)'
                    : 'linear-gradient(90deg, #463b2d 0%, #8c724c 50%, #463b2d 100%)';
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`diff-${id}`}
                    onClick={() => setSelected(id)}
                    className="font-display"
                    style={{
                      position: 'relative',
                      background: 'transparent',
                      border: 'none',
                      padding: '4px 0 7px',
                      cursor: 'pointer',
                      fontSize: 13.5,
                      fontWeight: 700,
                      letterSpacing: '0.12em',
                      textTransform: 'uppercase',
                      color: active ? activeColor : '#6e6557',
                      textShadow: active
                        ? `0 2px 12px rgba(0,0,0,0.98), 0 0 12px ${id === 'true' ? 'rgba(168,36,48,0.40)' : 'rgba(140,114,76,0.26)'}`
                        : '0 1px 6px rgba(0,0,0,0.96)',
                      transition: 'color 180ms ease',
                    }}
                  >
                    {d.name}
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: 2,
                        background: underline,
                        transform: active ? 'scaleX(1)' : 'scaleX(0)',
                        transformOrigin: 'left center',
                        opacity: active ? 1 : 0,
                        transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
                      }}
                    />
                  </button>
                );
              })}
            </div>
            <div
              className="font-ui"
              style={{
                fontSize: 11.5,
                color: '#807667',
                lineHeight: 1.45,
                textShadow: '0 1px 6px rgba(0, 0, 0, 0.98)',
              }}
            >
              {diffBrief}
            </div>
          </div>

          {/* Floating Borderless Editorial Menu Rail */}
          <nav
            aria-label="Главное меню"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              maxWidth: 360,
              marginBottom: 'clamp(24px, 3.8vh, 36px)',
            }}
          >
            <button
              type="button"
              data-testid="btn-start-game"
              onClick={() => void startNewRun(selected)}
              className={`title-menu-row title-menu-row-primary ${isTrue ? 'title-menu-row-crimson' : ''}`}
            >
              <span className="menu-pip" aria-hidden="true" />
              <span>ВОЙТИ В ЛАБИРИНТ</span>
            </button>

            {hasSavedRun && (
              <button
                type="button"
                data-testid="btn-continue-run"
                onClick={() => void continueSavedRun()}
                className="title-menu-row"
                style={{ color: '#c9b796' }}
              >
                <span className="menu-pip" aria-hidden="true" />
                <span style={{ flex: 1 }}>ПРОДОЛЖИТЬ</span>
                <span
                  className="font-ui"
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    color: '#8a8070',
                    textTransform: 'none',
                  }}
                >
                  {savedRunDifficulty === 'true' ? 'Наст.' : 'Обычн.'} • х.{savedRunTurn}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="btn-character"
              onClick={() => setModal('character')}
              className="title-menu-row"
            >
              <span className="menu-pip" aria-hidden="true" />
              <span>ВНЕШНОСТЬ И ГЕРОЙ</span>
            </button>

            <button
              type="button"
              data-testid="btn-chronicles"
              onClick={() => setModal('chronicles')}
              className="title-menu-row"
            >
              <span className="menu-pip" aria-hidden="true" />
              <span style={{ flex: 1 }}>ЛЕТОПИСЬ ПОПЫТОК</span>
              <span
                className="font-ui"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  color: '#756c5e',
                }}
              >
                {chronicles.totalAttempts}
              </span>
            </button>
          </nav>

          {/* Circular Tarnished-Copper Hero Medallion + Hairline Chronicle Stats */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              maxWidth: 390,
            }}
          >
            <button
              type="button"
              onClick={() => setModal('character')}
              title="Настроить внешность и имя героя"
              className="medallion-ring"
              style={{
                width: 62,
                height: 62,
                border: 'none',
                cursor: 'pointer',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: '50%',
                  overflow: 'hidden',
                  background: 'radial-gradient(circle at 50% 35%, #18171c 0%, #050507 100%)',
                }}
              >
                <HeroPortraitCanvas appearance={characterProfile} size={54} borderColor="transparent" />
              </div>
            </button>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span
                  data-testid="title-char-name"
                  className="font-display"
                  style={{
                    fontSize: 17,
                    color: '#dfd7c8',
                    letterSpacing: '0.04em',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    textShadow: '0 2px 10px rgba(0,0,0,0.98)',
                  }}
                >
                  {characterProfile.name}
                </span>
                <span
                  className="font-ui"
                  style={{
                    fontSize: 11,
                    color: '#807667',
                    whiteSpace: 'nowrap',
                    textShadow: '0 1px 6px rgba(0,0,0,0.98)',
                  }}
                >
                  {characterProfile.gender === 'female' ? 'Ж' : 'М'} • Ур. 1
                </span>
              </div>

              <div
                className="font-ui"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '2px 12px',
                  marginTop: 5,
                  fontSize: 11,
                  color: '#807667',
                  textShadow: '0 1px 6px rgba(0,0,0,0.98)',
                }}
              >
                <span>
                  Смертей <strong style={{ color: '#c96f78' }}>{chronicles.totalDeaths}</strong>
                </span>
                <span>
                  Этаж <strong style={{ color: '#9a7f56' }}>{chronicles.maxFloorReached || '—'}</strong>
                </span>
                <span>
                  Навыков{' '}
                  <strong style={{ color: '#6d9aa8' }}>
                    {dormant.found}/{dormant.total}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
