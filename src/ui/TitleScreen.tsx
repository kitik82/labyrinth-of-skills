import { useEffect, useState, type CSSProperties } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { countDormantDiscovered } from '../core/narrative/chronicles.ts';
import { assets } from '../render/assets.ts';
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
    visualStyle,
    startNewRun,
    continueSavedRun,
    setModal,
  } = useGameStore();
  const [selected, setSelected] = useState<DifficultyId>('true');
  const [bgFailed, setBgFailed] = useState(false);
  const [bgLoaded, setBgLoaded] = useState(false);
  const [, setAssetTick] = useState(0);

  useEffect(() => {
    return assets.onChange(() => setAssetTick((n) => n + 1));
  }, []);

  const titleBgUrl = assets.getTitleBgUrl();

  useEffect(() => {
    setBgFailed(false);
    setBgLoaded(false);
  }, [titleBgUrl, visualStyle]);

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
        background: 'var(--title-bg)',
        color: 'var(--text-primary)',
        transition: 'background 220ms ease, color 180ms ease',
      }}
    >
      {/* Subtle atmospheric base fallback behind key art (or medieval arch/torchlight glow for pixel style) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: 'var(--title-fallback-bg)',
          pointerEvents: 'none',
        }}
      />

      {/* Classic medieval dungeon-arch silhouette rendered when no painterly key art is active (e.g. pixel theme) */}
      {(!titleBgUrl || bgFailed) && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: '8%',
            bottom: 0,
            width: 'clamp(280px, 38vw, 520px)',
            height: '86vh',
            pointerEvents: 'none',
            borderRadius: '50% 50% 0 0 / 42% 42% 0 0',
            border: '2px solid rgba(200, 158, 78, 0.22)',
            borderBottom: 'none',
            background:
              'radial-gradient(ellipse 64% 58% at 50% 62%, rgba(224, 134, 48, 0.18) 0%, rgba(76, 46, 20, 0.26) 44%, rgba(14, 11, 8, 0.90) 80%)',
            boxShadow:
              'inset 0 0 80px rgba(0, 0, 0, 0.85), inset 0 18px 46px rgba(200, 158, 78, 0.12), 0 0 90px rgba(214, 126, 44, 0.16)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: '28px 28px 0',
              borderRadius: '50% 50% 0 0 / 42% 42% 0 0',
              border: '1px solid rgba(200, 158, 78, 0.18)',
              borderBottom: 'none',
              background:
                'radial-gradient(circle at 50% 58%, rgba(255, 198, 110, 0.14) 0%, rgba(36, 22, 12, 0.55) 45%, rgba(10, 8, 6, 0.96) 82%)',
            }}
          />
        </div>
      )}

      {/* Full-bleed painterly key art */}
      {titleBgUrl && !bgFailed && (
        <img
          key={titleBgUrl}
          src={titleBgUrl}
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

      {/* Drifting ember / mana motes */}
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

      {/* Brooding asymmetric vignette — deep left legibility, cathedral gate open on right */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          background: 'var(--title-vignette)',
          pointerEvents: 'none',
        }}
      />

      {/* Bottom mist glow + cinematic top & bottom framing fade */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          background: 'var(--title-frame-fade)',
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
                color: 'var(--eyebrow-color)',
                fontSize: 10.5,
                letterSpacing: '0.24em',
              }}
            >
              <span style={{ fontSize: 8, color: 'var(--crimson-bright)' }}>◆</span>
              ХРОНИКИ ПЕРВОГО ЭТАЖА
            </div>

            <h1
              className="font-display"
              style={{
                fontSize: 'clamp(36px, 4.8vw, 58px)',
                fontWeight: 700,
                margin: 0,
                color: 'var(--text-heading)',
                textTransform: 'uppercase',
                letterSpacing: '0.075em',
                lineHeight: 1.04,
                textShadow: 'var(--display-shadow)',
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
                color: 'var(--text-secondary)',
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
                const activeColor = id === 'true' ? 'var(--crimson-soft)' : 'var(--text-primary)';
                const underline =
                  id === 'true'
                    ? 'linear-gradient(90deg, var(--vital-hp-start) 0%, var(--crimson-bright) 50%, var(--vital-hp-start) 100%)'
                    : 'linear-gradient(90deg, var(--accent-dim) 0%, var(--accent-main) 50%, var(--accent-dim) 100%)';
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
                      color: active ? activeColor : 'var(--text-muted)',
                      textShadow: active
                        ? 'var(--display-shadow)'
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
                    color: 'var(--text-heading)',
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
                    color: 'var(--text-secondary)',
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
                  color: 'var(--text-secondary)',
                  textShadow: '0 1px 6px rgba(0,0,0,0.98)',
                }}
              >
                <span>
                  Смертей <strong style={{ color: 'var(--crimson-soft)' }}>{chronicles.totalDeaths}</strong>
                </span>
                <span>
                  Этаж <strong style={{ color: 'var(--accent-soft)' }}>{chronicles.maxFloorReached || '—'}</strong>
                </span>
                <span>
                  Навыков{' '}
                  <strong style={{ color: 'var(--jade-bright)' }}>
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
