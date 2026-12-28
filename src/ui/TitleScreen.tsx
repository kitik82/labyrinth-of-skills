import { useState } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { countDormantDiscovered } from '../core/narrative/chronicles.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import type { DifficultyId } from '../core/types/index.ts';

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

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        background:
          'radial-gradient(circle at 74% 46%, rgba(44, 198, 255, 0.24) 0%, rgba(18, 68, 130, 0.16) 24%, rgba(8, 15, 32, 0.85) 54%, #040710 86%)',
        color: '#edf5ff',
      }}
    >
      {/* Graceful fallback geometric monolith grid & glow behind key art */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(56,232,255,0.03) 0, rgba(56,232,255,0.03) 1px, transparent 1px, transparent 52px), ' +
            'repeating-linear-gradient(90deg, rgba(56,232,255,0.03) 0, rgba(56,232,255,0.03) 1px, transparent 1px, transparent 52px)',
          pointerEvents: 'none',
        }}
      />

      {/* Full-bleed Manhwa key art */}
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
            transition: 'opacity 360ms ease',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        />
      )}

      {/* Directional dark-navy scrim (stronger on left/center so glowing monolith shines on the right) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(98deg, rgba(4, 7, 16, 0.94) 0%, rgba(5, 10, 22, 0.86) 36%, rgba(6, 13, 28, 0.50) 64%, rgba(4, 8, 18, 0.24) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Cinematic top/bottom vignette + faint horizontal scanlines */}
      <div
        aria-hidden="true"
        className="sys-scanlines"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(180deg, rgba(4, 7, 16, 0.62) 0%, transparent 18%, transparent 76%, rgba(4, 7, 16, 0.90) 100%), ' +
            'repeating-linear-gradient(0deg, rgba(120, 238, 255, 0.025) 0px, rgba(120, 238, 255, 0.025) 1px, transparent 1px, transparent 5px)',
          pointerEvents: 'none',
        }}
      />

      {/* Foreground Content Layout */}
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
          padding: 'clamp(16px, 3.5vh, 44px) clamp(20px, 5vw, 68px)',
        }}
      >
        <div style={{ width: '100%', maxWidth: 670 }}>
          {/* Floating LitRPG System Header */}
          <div style={{ marginBottom: 'clamp(16px, 2.8vh, 26px)' }}>
            <div
              className="sys-eyebrow sys-pulse"
              style={{
                padding: '5px 12px',
                background: 'rgba(6, 18, 38, 0.72)',
                border: '1px solid rgba(56, 232, 255, 0.55)',
                clipPath: 'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                marginBottom: 14,
              }}
            >
              <span style={{ fontSize: 9 }}>◆</span>
              [ СИСТЕМА • ВХОД В ЛАБИРИНТ ]
            </div>

            <h1
              className="font-display"
              style={{
                fontSize: 'clamp(34px, 4.9vw, 56px)',
                fontWeight: 800,
                margin: 0,
                color: '#f4faff',
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                lineHeight: 1.04,
                textShadow:
                  '0 0 22px rgba(56, 232, 255, 0.62), 0 0 54px rgba(28, 181, 224, 0.34), 0 4px 12px rgba(0, 0, 0, 0.85)',
              }}
            >
              ЛАБИРИНТ НАВЫКОВ
            </h1>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <span style={{ width: 64, height: 2, background: 'linear-gradient(90deg, #38e8ff, rgba(56,232,255,0.2))' }} />
              <span style={{ color: '#6ef0ff', fontSize: 9, textShadow: '0 0 8px rgba(56,232,255,0.9)' }}>◆</span>
              <span style={{ flex: 1, maxWidth: 260, height: 1, background: 'linear-gradient(90deg, rgba(56,232,255,0.55), transparent)' }} />
            </div>

            <p
              className="font-ui"
              style={{
                color: '#b4cbe8',
                marginTop: 10,
                marginBottom: 0,
                fontSize: 'clamp(13.5px, 1.4vw, 15.5px)',
                fontWeight: 500,
                letterSpacing: '0.02em',
                textShadow: '0 2px 8px rgba(0,0,0,0.85)',
              }}
            >
              100 этажей. Пошаговое выживание в недрах Лабиринта.
            </p>
          </div>

          {/* Saved Character Strip */}
          <div className="sys-glow-cyan" style={{ marginBottom: 14 }}>
            <div
              className="panel-system"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 16px',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <div
                  style={{
                    padding: 2,
                    background: 'linear-gradient(135deg, #b5f8ff 0%, #38e8ff 45%, #16446e 100%)',
                    clipPath: 'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                    flexShrink: 0,
                  }}
                >
                  <HeroPortraitCanvas appearance={characterProfile} size={46} borderColor="#061020" />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div
                    className="font-ui"
                    style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.14em', color: '#38e8ff', textTransform: 'uppercase' }}
                  >
                    Активный аватар
                  </div>
                  <div
                    className="font-display"
                    style={{ fontSize: 18, color: '#f2f9ff', letterSpacing: '0.04em' }}
                    data-testid="title-char-name"
                  >
                    {characterProfile.name}
                  </div>
                  <div style={{ fontSize: 12, color: '#9bb4d4' }}>
                    {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} • Сохраняется между забегами
                  </div>
                </div>
              </div>
              <button
                className="btn-stone font-ui"
                data-testid="btn-character"
                onClick={() => setModal('character')}
                style={{
                  padding: '9px 16px',
                  fontSize: 11.5,
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  borderColor: 'rgba(56, 232, 255, 0.72)',
                  color: '#8cf2ff',
                  flexShrink: 0,
                }}
              >
                СОЗДАТЬ / НАСТРОИТЬ ПЕРСОНАЖА
              </button>
            </div>
          </div>

          {/* Difficulty Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
            {(['normal', 'true'] as DifficultyId[]).map((id) => {
              const d = DIFFICULTIES[id];
              const active = selected === id;
              const isTrue = id === 'true';
              const accent = isTrue ? '#ff3568' : '#38e8ff';
              const glowClass = active ? (isTrue ? 'sys-glow-crimson' : 'sys-glow-cyan') : '';
              return (
                <div key={id} className={glowClass}>
                  <button
                    onClick={() => setSelected(id)}
                    data-testid={`diff-${id}`}
                    style={{
                      width: '100%',
                      height: '100%',
                      textAlign: 'left',
                      padding: '14px 16px',
                      clipPath: 'polygon(10px 0, calc(100% - 10px) 0, 100% 10px, 100% calc(100% - 10px), calc(100% - 10px) 100%, 10px 100%, 0 calc(100% - 10px), 0 10px)',
                      background: active
                        ? isTrue
                          ? 'linear-gradient(135deg, #ff99b3 0px, #ff3568 7.8px, transparent 8.4px) top left / 20px 20px no-repeat, linear-gradient(315deg, #ff3568 0px, #b0163e 7.8px, transparent 8.4px) bottom right / 20px 20px no-repeat, linear-gradient(180deg, rgba(199, 31, 74, 0.34) 0%, rgba(12, 8, 18, 0.90) 100%)'
                          : 'linear-gradient(135deg, #b5f8ff 0px, #38e8ff 7.8px, transparent 8.4px) top left / 20px 20px no-repeat, linear-gradient(315deg, #38e8ff 0px, #1cb5e0 7.8px, transparent 8.4px) bottom right / 20px 20px no-repeat, linear-gradient(180deg, rgba(28, 181, 224, 0.30) 0%, rgba(6, 14, 30, 0.90) 100%)'
                        : 'rgba(7, 13, 28, 0.78)',
                      backdropFilter: 'blur(10px)',
                      WebkitBackdropFilter: 'blur(10px)',
                      border: `1px solid ${active ? accent : 'rgba(56, 232, 255, 0.22)'}`,
                      cursor: 'pointer',
                      color: '#edf5ff',
                      boxShadow: active
                        ? `inset 0 0 0 1px ${accent}55, inset 0 1px 0 ${accent}88`
                        : 'inset 0 1px 0 rgba(130, 225, 255, 0.08)',
                      transition: 'border-color 140ms ease, background 140ms ease, filter 140ms ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span
                        className="font-display"
                        style={{
                          fontSize: 19,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          color: active ? '#f6fbff' : '#c6dbf5',
                          textShadow: active ? `0 0 12px ${accent}80` : 'none',
                        }}
                      >
                        {d.name}
                      </span>
                      <span
                        className="font-ui"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          padding: '2px 8px',
                          border: `1px solid ${accent}`,
                          clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                          background: isTrue ? 'rgba(199, 31, 74, 0.24)' : 'rgba(28, 181, 224, 0.20)',
                          color: isTrue ? '#ff9db6' : '#7ef0ff',
                          flexShrink: 0,
                        }}
                      >
                        {d.subtitle}
                      </span>
                    </div>
                    <p style={{ fontSize: 12.5, lineHeight: 1.48, color: '#a8c1e0', margin: 0 }}>{d.description}</p>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            <div className={selected === 'true' ? 'sys-glow-crimson' : 'sys-glow-cyan'}>
              <button
                className={selected === 'true' ? 'btn-sys-crimson' : 'btn-sys-primary'}
                data-testid="btn-start-game"
                onClick={() => void startNewRun(selected)}
                style={{
                  padding: '13px 28px',
                  fontSize: 14.5,
                  cursor: 'pointer',
                }}
              >
                ◆ ВОЙТИ В ЛАБИРИНТ ({DIFFICULTIES[selected].name})
              </button>
            </div>

            {hasSavedRun && (
              <button
                className="btn-stone font-ui"
                data-testid="btn-continue-run"
                onClick={() => void continueSavedRun()}
                style={{
                  padding: '13px 18px',
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  borderColor: 'rgba(255, 184, 48, 0.8)',
                  color: '#ffe17d',
                }}
              >
                ПРОДОЛЖИТЬ ({savedRunDifficulty === 'true' ? 'Наст.' : 'Обычн.'} • х.{savedRunTurn})
              </button>
            )}

            <button
              className="btn-stone font-ui"
              data-testid="btn-chronicles"
              onClick={() => setModal('chronicles')}
              style={{
                padding: '13px 18px',
                fontSize: 13,
                fontWeight: 700,
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
                cursor: 'pointer',
              }}
            >
              ХРОНИКИ ({chronicles.totalAttempts})
            </button>
          </div>

          {/* Compact Telemetry Summary Strip */}
          <div
            className="panel-stone"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 8,
              padding: '11px 14px',
              textAlign: 'center',
            }}
          >
            <div>
              <div className="font-display" style={{ color: '#38e8ff', fontSize: 20 }}>
                {chronicles.totalAttempts}
              </div>
              <div style={{ color: '#8ea8c9', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Попыток
              </div>
            </div>
            <div>
              <div className="font-display" style={{ color: '#ff527e', fontSize: 20, textShadow: '0 0 10px rgba(255,53,104,0.4)' }}>
                {chronicles.totalDeaths}
              </div>
              <div style={{ color: '#8ea8c9', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Смертей
              </div>
            </div>
            <div>
              <div className="font-display" style={{ color: '#ffe17d', fontSize: 20, textShadow: '0 0 10px rgba(255,184,48,0.4)' }}>
                {chronicles.maxFloorReached || '—'}
              </div>
              <div style={{ color: '#8ea8c9', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Макс. этаж
              </div>
            </div>
            <div>
              <div className="font-display" style={{ color: '#38e8ff', fontSize: 20 }}>
                {dormant.found}/{dormant.total}
              </div>
              <div style={{ color: '#8ea8c9', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Навыков
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
