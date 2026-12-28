import { useEffect, useRef, useState } from 'react';
import { assets } from '../render/assets.ts';
import {
  CLOAK_COLORS,
  drawHeroMapSprite,
  drawHeroPortrait,
  GENDERS,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
} from '../render/heroSprite.ts';
import { useGameStore } from '../store/gameStore.ts';
import type { CharacterAppearance } from '../core/types/index.ts';

function useAssetsReady(): boolean {
  const [ready, setReady] = useState(assets.ready);
  useEffect(() => {
    if (assets.ready) {
      setReady(true);
      return;
    }
    return assets.onReady(() => setReady(true));
  }, []);
  return ready;
}

export function HeroPortraitCanvas({
  appearance,
  size = 56,
  borderColor = '#38e8ff',
}: {
  appearance: CharacterAppearance;
  size?: number;
  borderColor?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const ready = useAssetsReady();

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawHeroPortrait(ctx, appearance, size);
  }, [appearance, size, ready]);

  const cut = Math.max(5, Math.round(size * 0.12));

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="manhwa-art"
      style={{
        width: size,
        height: size,
        border: `1.5px solid ${borderColor}`,
        background: 'radial-gradient(circle at 50% 35%, #12284a 0%, #060c1a 100%)',
        clipPath: `polygon(${cut}px 0, 100% 0, 100% calc(100% - ${cut}px), calc(100% - ${cut}px) 100%, 0 100%, 0 ${cut}px)`,
        flexShrink: 0,
        display: 'block',
      }}
    />
  );
}

function HeroSpritePreview({ appearance }: { appearance: CharacterAppearance }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const ready = useAssetsReady();

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    // Dramatic dark obsidian pedestal spotlight backdrop
    const bg = ctx.createRadialGradient(c.width / 2, c.height * 0.44, 6, c.width / 2, c.height * 0.5, c.height * 0.62);
    bg.addColorStop(0, 'rgba(56, 232, 255, 0.22)');
    bg.addColorStop(0.45, 'rgba(14, 32, 62, 0.85)');
    bg.addColorStop(1, '#040812');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle vertical holographic scan lines
    ctx.fillStyle = 'rgba(120, 235, 255, 0.04)';
    for (let y = 0; y < c.height; y += 6) {
      ctx.fillRect(0, y, c.width, 1);
    }

    // Glowing obsidian pedestal ellipse
    const pedY = c.height - 20;
    const pedGlow = ctx.createRadialGradient(c.width / 2, pedY, 4, c.width / 2, pedY, 44);
    pedGlow.addColorStop(0, 'rgba(56, 232, 255, 0.42)');
    pedGlow.addColorStop(0.6, 'rgba(28, 181, 224, 0.14)');
    pedGlow.addColorStop(1, 'rgba(5, 10, 22, 0)');
    ctx.fillStyle = pedGlow;
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY, 44, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp outer pedestal ring
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.65)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY, 34, 9, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Inner pedestal ring
    ctx.strokeStyle = 'rgba(181, 248, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY, 22, 5.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Soft character drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY - 1, 20, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Smooth high-DPI rendering for sprite preview
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawHeroMapSprite(ctx, appearance, Math.floor((c.width - 76) / 2), c.height - 122, 76, 114, false);
  }, [appearance, ready]);

  return (
    <div
      style={{
        padding: 2,
        background: 'linear-gradient(180deg, rgba(56,232,255,0.68) 0%, rgba(16,42,78,0.62) 55%, rgba(56,232,255,0.45) 100%)',
        clipPath: 'polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px)',
        filter: 'drop-shadow(0 0 14px rgba(56, 232, 255, 0.24))',
      }}
    >
      <canvas
        ref={ref}
        width={126}
        height={146}
        className="manhwa-art"
        style={{
          width: 126,
          height: 146,
          background: '#040812',
          clipPath: 'polygon(9px 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%, 0 9px)',
          display: 'block',
        }}
      />
    </div>
  );
}

export function CharacterCreationModal() {
  const { characterProfile, setCharacterProfile, setModal } = useGameStore();
  const [draft, setDraft] = useState<CharacterAppearance>({ ...characterProfile });

  const pickRandom = () => {
    const rand = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
    setDraft((prev) => ({
      ...prev,
      gender: rand(GENDERS).id,
      hairStyle: rand(HAIR_STYLES).id,
      hairColor: rand(HAIR_COLORS).hex,
      cloakColor: rand(CLOAK_COLORS).hex,
      skinTone: rand(SKIN_TONES).hex,
    }));
  };

  const handleSave = async () => {
    await setCharacterProfile({
      ...draft,
      name: draft.name.trim() || 'Искатель',
    });
    setModal('none');
  };

  return (
    <div
      onClick={() => setModal('none')}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 5, 12, 0.82)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 60,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sys-glow-cyan"
        style={{ width: '100%', maxWidth: 640, maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
      >
        <div
          className="panel-system"
          style={{
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '88vh',
            overflow: 'hidden',
            padding: 0,
          }}
          data-testid="character-modal"
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              padding: '16px 22px 13px',
              borderBottom: '1px solid rgba(56, 232, 255, 0.22)',
              background: 'linear-gradient(180deg, rgba(16, 36, 68, 0.45) 0%, transparent 100%)',
              flexShrink: 0,
            }}
          >
            <div>
              <div className="sys-eyebrow" style={{ marginBottom: 4 }}>
                <span style={{ fontSize: 9 }}>◆</span> [ СИСТЕМА • ПРОФИЛЬ АВАТАРА ]
              </div>
              <div className="font-display" style={{ fontSize: 22, color: '#f2f9ff', textTransform: 'uppercase' }}>
                Создание персонажа
              </div>
            </div>
            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              style={{ padding: '7px 14px', cursor: 'pointer', fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase' }}
            >
              Закрыть
            </button>
          </div>

          {/* Scrollable Body */}
          <div
            className="scroll-dark"
            style={{
              padding: '18px 22px',
              overflowY: 'auto',
              flex: '1 1 auto',
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: '150px 1fr',
              gap: 20,
              alignItems: 'start',
            }}
          >
            {/* Dramatic Obsidian Pedestal Preview Column */}
            <div
              className="sys-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                padding: '14px 10px',
                background:
                  'radial-gradient(ellipse at 50% 28%, rgba(56, 232, 255, 0.16) 0%, rgba(7, 14, 28, 0.92) 72%)',
              }}
            >
              <div
                style={{
                  padding: 2,
                  background: 'linear-gradient(135deg, #b5f8ff 0%, #38e8ff 40%, #15406b 100%)',
                  clipPath: 'polygon(11px 0, 100% 0, 100% calc(100% - 11px), calc(100% - 11px) 100%, 0 100%, 0 11px)',
                  filter: 'drop-shadow(0 0 12px rgba(56, 232, 255, 0.34))',
                }}
              >
                <HeroPortraitCanvas appearance={draft} size={108} borderColor="#061020" />
              </div>

              <HeroSpritePreview appearance={draft} />

              <button
                className="btn-stone font-ui"
                onClick={pickRandom}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  color: '#7ef0ff',
                }}
              >
                ◆ Случайно
              </button>
            </div>

            {/* Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
              {/* Name */}
              <div>
                <label className="sys-eyebrow" style={{ display: 'block', marginBottom: 6 }}>
                  Имя искателя
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={draft.name}
                  data-testid="char-name-input"
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Искатель"
                  style={{
                    width: '100%',
                    padding: '10px 13px',
                    background: 'rgba(5, 10, 22, 0.9)',
                    border: '1px solid rgba(56, 232, 255, 0.45)',
                    clipPath: 'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                    color: '#f2f9ff',
                    fontSize: 15,
                    fontWeight: 600,
                    outline: 'none',
                  }}
                />
              </div>

              {/* Gender */}
              <div>
                <div className="font-ui" style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', color: '#9bb4d4', marginBottom: 6, textTransform: 'uppercase' }}>
                  Пол
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  {GENDERS.map((g) => {
                    const active = draft.gender === g.id;
                    return (
                      <button
                        key={g.id}
                        data-testid={`char-gender-${g.id}`}
                        onClick={() => setDraft({ ...draft, gender: g.id })}
                        className="btn-stone font-ui"
                        style={{
                          padding: '8px 12px',
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                          borderColor: active ? '#38e8ff' : 'rgba(56, 232, 255, 0.22)',
                          background: active
                            ? 'linear-gradient(180deg, rgba(28,181,224,0.36) 0%, rgba(10,24,48,0.96) 100%)'
                            : 'rgba(7, 13, 28, 0.85)',
                          color: active ? '#f2f9ff' : '#9bb4d4',
                          boxShadow: active ? 'inset 0 0 14px rgba(56,232,255,0.28)' : undefined,
                        }}
                      >
                        {active ? '◆ ' : ''}
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hair / Head style */}
              <div>
                <div className="font-ui" style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', color: '#9bb4d4', marginBottom: 6, textTransform: 'uppercase' }}>
                  Голова и причёска
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  {HAIR_STYLES.map((h) => {
                    const active = draft.hairStyle === h.id;
                    return (
                      <button
                        key={h.id}
                        data-testid={`char-hair-${h.id}`}
                        onClick={() => setDraft({ ...draft, hairStyle: h.id })}
                        className="btn-stone font-ui"
                        style={{
                          padding: '8px 12px',
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                          borderColor: active ? '#38e8ff' : 'rgba(56, 232, 255, 0.22)',
                          background: active
                            ? 'linear-gradient(180deg, rgba(28,181,224,0.36) 0%, rgba(10,24,48,0.96) 100%)'
                            : 'rgba(7, 13, 28, 0.85)',
                          color: active ? '#f2f9ff' : '#9bb4d4',
                          boxShadow: active ? 'inset 0 0 14px rgba(56,232,255,0.28)' : undefined,
                        }}
                      >
                        {active ? '◆ ' : ''}
                        {h.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <SwatchRow
                label="Цвет плаща"
                options={CLOAK_COLORS}
                value={draft.cloakColor}
                onPick={(hex) => setDraft({ ...draft, cloakColor: hex })}
                testPrefix="char-cloak"
              />

              <SwatchRow
                label="Цвет волос"
                options={HAIR_COLORS}
                value={draft.hairColor}
                onPick={(hex) => setDraft({ ...draft, hairColor: hex })}
                testPrefix="char-haircolor"
              />

              <SwatchRow
                label="Тон кожи"
                options={SKIN_TONES}
                value={draft.skinTone}
                onPick={(hex) => setDraft({ ...draft, skinTone: hex })}
                testPrefix="char-skin"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              padding: '12px 22px 15px',
              borderTop: '1px solid rgba(56, 232, 255, 0.22)',
              background: 'rgba(5, 10, 22, 0.86)',
              flexShrink: 0,
            }}
          >
            <span className="font-ui" style={{ fontSize: 12, color: '#6580a4' }}>
              Облик сохраняется автоматически между забегами
            </span>
            <button
              className="btn-sys-primary"
              data-testid="char-save-btn"
              onClick={() => void handleSave()}
              style={{
                padding: '10px 26px',
                fontSize: 13.5,
                cursor: 'pointer',
              }}
            >
              Сохранить
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SwatchRow({
  label,
  options,
  value,
  onPick,
  testPrefix,
}: {
  label: string;
  options: Array<{ hex: string; label: string }>;
  value: string;
  onPick: (hex: string) => void;
  testPrefix: string;
}) {
  return (
    <div>
      <div className="font-ui" style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', color: '#9bb4d4', marginBottom: 6, textTransform: 'uppercase' }}>
        {label}
      </div>
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
        {options.map((opt, idx) => {
          const active = value.toLowerCase() === opt.hex.toLowerCase();
          return (
            <button
              key={opt.hex}
              data-testid={`${testPrefix}-${idx}`}
              onClick={() => onPick(opt.hex)}
              title={opt.label}
              style={{
                width: 32,
                height: 26,
                background: opt.hex,
                clipPath: 'polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px)',
                border: active ? '2px solid #6ef0ff' : '1px solid rgba(56, 232, 255, 0.25)',
                filter: active ? 'drop-shadow(0 0 8px rgba(56,232,255,0.85))' : 'none',
                transform: active ? 'scale(1.06)' : 'none',
                transition: 'transform 100ms ease, filter 100ms ease, border-color 100ms ease',
                cursor: 'pointer',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
