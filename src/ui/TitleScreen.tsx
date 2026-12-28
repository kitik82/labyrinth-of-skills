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
  const dormant = countDormantDiscovered(chronicles);

  return (
    <div
      style={{
        minHeight: '100vh',
        background:
          'radial-gradient(ellipse at 50% 24%, rgba(212,147,42,0.16) 0%, rgba(50,181,184,0.08) 38%, rgba(45,16,24,0.22) 64%, #0b0a0e 86%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        color: '#dcc8a2',
      }}
    >
      <div style={{ maxWidth: 880, width: '100%' }}>
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div
            className="font-ui"
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: '#73ded8',
              letterSpacing: '0.2em',
              marginBottom: 8,
            }}
          >
            ЛАБИРИНТ • 100 ЭТАЖЕЙ
          </div>
          <h1
            className="font-display"
            style={{
              fontSize: 48,
              fontWeight: 700,
              margin: 0,
              color: '#f7d469',
              textShadow: '0 4px 0 #380b14, 0 0 32px rgba(212,147,42,0.42)',
              lineHeight: 1.1,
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
            <span style={{ width: 96, height: 1, background: 'linear-gradient(90deg, transparent, #8c6a38)' }} />
            <span style={{ color: '#d4932a', fontSize: 10 }}>◆</span>
            <span style={{ width: 96, height: 1, background: 'linear-gradient(90deg, #8c6a38, transparent)' }} />
          </div>
          <p style={{ color: '#d6c7aa', marginTop: 10, fontSize: 15.5 }}>
            Пошаговое выживание в недрах Лабиринта
          </p>
        </div>

        {/* Saved Character Strip */}
        <div
          className="panel-stone"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            marginBottom: 16,
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <HeroPortraitCanvas appearance={characterProfile} size={44} borderColor="#d4932a" />
            <div>
              <div className="font-display" style={{ fontSize: 18, color: '#fff4d0' }} data-testid="title-char-name">
                {characterProfile.name}
              </div>
              <div style={{ fontSize: 13, color: '#b5a892' }}>
                {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} • Выбор сохраняется между забегами
              </div>
            </div>
          </div>
          <button
            className="btn-stone font-ui"
            data-testid="btn-character"
            onClick={() => setModal('character')}
            style={{ padding: '10px 18px', fontSize: 13.5, fontWeight: 700, cursor: 'pointer', borderColor: '#d4932a', color: '#f7d469' }}
          >
            СОЗДАТЬ / НАСТРОИТЬ ПЕРСОНАЖА
          </button>
        </div>

        {/* Difficulty Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 22 }}>
          {(['normal', 'true'] as DifficultyId[]).map((id) => {
            const d = DIFFICULTIES[id];
            const active = selected === id;
            const accent = id === 'true' ? '#eb3b49' : '#32b5b8';
            return (
              <button
                key={id}
                onClick={() => setSelected(id)}
                data-testid={`diff-${id}`}
                style={{
                  textAlign: 'left',
                  padding: '18px 20px',
                  background: active
                    ? id === 'true'
                      ? 'linear-gradient(180deg, rgba(115,20,36,0.38) 0%, rgba(20,18,26,0.96) 100%)'
                      : 'linear-gradient(180deg, rgba(27,110,120,0.32) 0%, rgba(20,18,26,0.96) 100%)'
                    : 'rgba(20,18,26,0.85)',
                  border: `2px solid ${active ? accent : '#373a42'}`,
                  cursor: 'pointer',
                  color: '#dcc8a2',
                  boxShadow: active ? `0 0 20px ${accent}33` : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 }}>
                  <span className="font-display" style={{ fontSize: 24, color: active ? '#fff4d0' : '#efe4cc' }}>
                    {d.name}
                  </span>
                  <span
                    className="font-ui"
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      padding: '3px 9px',
                      border: `1px solid ${accent}`,
                      borderRadius: 2,
                      color: id === 'true' ? '#ff9d96' : '#84f0e6',
                    }}
                  >
                    {d.subtitle}
                  </span>
                </div>
                <p style={{ fontSize: 14, lineHeight: 1.55, color: '#d6c8ad', margin: 0 }}>{d.description}</p>
              </button>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginBottom: 24, flexWrap: 'wrap' }}>
          <button
            className="font-ui"
            data-testid="btn-start-game"
            onClick={() => void startNewRun(selected)}
            style={{
              padding: '14px 32px',
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '0.03em',
              borderRadius: 3,
              background: selected === 'true' ? '#7a1929' : '#1b6e78',
              border: `2px solid ${selected === 'true' ? '#ff948b' : '#7cf0e4'}`,
              color: '#fff4d0',
              cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(0,0,0,0.55)',
            }}
          >
            ВОЙТИ В ЛАБИРИНТ ({DIFFICULTIES[selected].name})
          </button>

          {hasSavedRun && (
            <button
              className="btn-stone font-ui"
              data-testid="btn-continue-run"
              onClick={() => void continueSavedRun()}
              style={{ padding: '14px 22px', fontSize: 15, fontWeight: 700, cursor: 'pointer', borderColor: '#d4932a' }}
            >
              ПРОДОЛЖИТЬ ({savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'} • ход {savedRunTurn})
            </button>
          )}

          <button
            className="btn-stone font-ui"
            data-testid="btn-chronicles"
            onClick={() => setModal('chronicles')}
            style={{ padding: '14px 20px', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}
          >
            ХРОНИКИ ({chronicles.totalAttempts})
          </button>
        </div>

        {/* Chronicles Mini Summary Strip */}
        <div
          className="panel-system"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 10,
            padding: '13px 18px',
            textAlign: 'center',
            fontSize: 12.5,
          }}
        >
          <div>
            <div style={{ color: '#84f0e6', fontSize: 20, fontWeight: 700 }} className="font-ui">
              {chronicles.totalAttempts}
            </div>
            <div style={{ color: '#b8ab95' }}>Попыток</div>
          </div>
          <div>
            <div style={{ color: '#ff8a82', fontSize: 20, fontWeight: 700 }} className="font-ui">
              {chronicles.totalDeaths}
            </div>
            <div style={{ color: '#b8ab95' }}>Смертей</div>
          </div>
          <div>
            <div style={{ color: '#f7d469', fontSize: 20, fontWeight: 700 }} className="font-ui">
              {chronicles.maxFloorReached || '—'}
            </div>
            <div style={{ color: '#b8ab95' }}>Макс. этаж</div>
          </div>
          <div>
            <div style={{ color: '#84f0e6', fontSize: 20, fontWeight: 700 }} className="font-ui">
              {dormant.found}/{dormant.total}
            </div>
            <div style={{ color: '#b8ab95' }}>Особых навыков</div>
          </div>
        </div>
      </div>
    </div>
  );
}
