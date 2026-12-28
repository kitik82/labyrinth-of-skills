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

function useAssetsVersion(): number {
  const [tick, setTick] = useState(() => (assets.ready ? 1 : 0));
  useEffect(() => {
    const unsubReady = assets.onReady(() => setTick((n) => n + 1));
    const unsubChange = assets.onChange(() => setTick((n) => n + 1));
    return () => {
      unsubReady();
      unsubChange();
    };
  }, []);
  return tick;
}

export function HeroPortraitCanvas({
  appearance,
  size = 56,
  borderColor = '#8e7448',
  shape = 'chamfer',
}: {
  appearance: CharacterAppearance;
  size?: number;
  borderColor?: string;
  shape?: 'chamfer' | 'circle';
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const assetVersion = useAssetsVersion();
  const visualStyle = useGameStore((s) => s.visualStyle);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    const smooth = visualStyle !== 'pixel';
    ctx.imageSmoothingEnabled = smooth;
    if (smooth) ctx.imageSmoothingQuality = 'high';
    drawHeroPortrait(ctx, appearance, size);
  }, [appearance, size, assetVersion, visualStyle]);

  const cut = Math.max(4, Math.round(size * 0.09));
  const isCircle = shape === 'circle';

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
        borderRadius: isCircle ? '50%' : undefined,
        background: 'radial-gradient(circle at 50% 35%, #232127 0%, #0b0c11 100%)',
        clipPath: isCircle
          ? undefined
          : `polygon(${cut}px 0, 100% 0, 100% calc(100% - ${cut}px), calc(100% - ${cut}px) 100%, 0 100%, 0 ${cut}px)`,
        flexShrink: 0,
        display: 'block',
      }}
    />
  );
}

function HeroSpritePreview({ appearance }: { appearance: CharacterAppearance }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const assetVersion = useAssetsVersion();
  const visualStyle = useGameStore((s) => s.visualStyle);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    // Moody obsidian sanctum with pale-silver moonlight & antique-amber halo behind the hero
    const bg = ctx.createRadialGradient(
      c.width / 2,
      c.height * 0.36,
      6,
      c.width / 2,
      c.height * 0.48,
      c.height * 0.68
    );
    bg.addColorStop(0, 'rgba(225, 200, 148, 0.20)');
    bg.addColorStop(0.32, 'rgba(142, 116, 72, 0.14)');
    bg.addColorStop(0.68, 'rgba(18, 18, 25, 0.90)');
    bg.addColorStop(1, '#08090d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    // Carved gothic arch hairline framing the standing silhouette
    ctx.strokeStyle = 'rgba(200, 168, 111, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(14, c.height - 24);
    ctx.lineTo(14, 48);
    ctx.quadraticCurveTo(14, 10, c.width / 2, 10);
    ctx.quadraticCurveTo(c.width - 14, 10, c.width - 14, 48);
    ctx.lineTo(c.width - 14, c.height - 24);
    ctx.stroke();

    // Subtle upper halo ring behind head
    ctx.strokeStyle = 'rgba(235, 211, 162, 0.22)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(c.width / 2, c.height * 0.38, 38, 0, Math.PI * 2);
    ctx.stroke();

    // Antique-bronze & carved stone pedestal glow
    const pedY = c.height - 22;
    const pedGlow = ctx.createRadialGradient(c.width / 2, pedY, 3, c.width / 2, pedY, 50);
    pedGlow.addColorStop(0, 'rgba(218, 182, 116, 0.34)');
    pedGlow.addColorStop(0.5, 'rgba(142, 116, 72, 0.15)');
    pedGlow.addColorStop(1, 'rgba(8, 9, 13, 0)');
    ctx.fillStyle = pedGlow;
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY, 50, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pedestal base slab
    ctx.fillStyle = 'rgba(18, 15, 12, 0.85)';
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY + 5, 42, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(142, 116, 72, 0.44)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Outer engraved bronze pedestal ring
    ctx.strokeStyle = 'rgba(200, 168, 111, 0.72)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY, 36, 9, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Inner pale-gold sigil ring
    ctx.strokeStyle = 'rgba(235, 211, 162, 0.36)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY, 23, 5.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Grounded contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.beginPath();
    ctx.ellipse(c.width / 2, pedY - 1, 21, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const smooth = visualStyle !== 'pixel';
    ctx.imageSmoothingEnabled = smooth;
    if (smooth) ctx.imageSmoothingQuality = 'high';
    drawHeroMapSprite(ctx, appearance, Math.floor((c.width - 78) / 2), c.height - 126, 78, 116, false);
  }, [appearance, assetVersion, visualStyle]);

  return (
    <div
      style={{
        padding: 2,
        background:
          'linear-gradient(180deg, rgba(235,211,162,0.72) 0%, rgba(124,98,58,0.58) 50%, rgba(200,168,111,0.52) 100%)',
        borderRadius: '64px 64px 10px 10px',
        filter: 'drop-shadow(0 10px 22px rgba(0, 0, 0, 0.78))',
      }}
    >
      <div
        style={{
          padding: 2,
          background: '#0a0b10',
          borderRadius: '62px 62px 8px 8px',
        }}
      >
        <canvas
          ref={ref}
          width={136}
          height={156}
          className="manhwa-art"
          style={{
            width: 136,
            height: 156,
            background: '#08090d',
            borderRadius: '60px 60px 6px 6px',
            display: 'block',
          }}
        />
      </div>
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
        background:
          'radial-gradient(ellipse at 50% 42%, rgba(22, 18, 13, 0.72) 0%, rgba(4, 5, 8, 0.90) 100%)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 60,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sys-glow-gold"
        style={{ width: '100%', maxWidth: 680, maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}
      >
        <div
          className="panel-system grimoire-panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '85vh',
            overflow: 'hidden',
            padding: 0,
          }}
          data-testid="character-modal"
        >
          {/* Centered Grimoire Header */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              padding: '17px 56px 14px',
              background:
                'radial-gradient(ellipse at 50% 0%, rgba(200, 168, 111, 0.16) 0%, rgba(142, 116, 72, 0.04) 55%, transparent 100%)',
              flexShrink: 0,
            }}
          >
            <div className="sys-eyebrow" style={{ marginBottom: 4, justifyContent: 'center' }}>
              <span style={{ fontSize: 7, color: '#ebd3a2' }}>◆</span>
              [ СИСТЕМА • ПРОФИЛЬ АВАТАРА ]
              <span style={{ fontSize: 7, color: '#ebd3a2' }}>◆</span>
            </div>
            <div
              className="font-display"
              style={{
                fontSize: 22,
                color: '#f4e8d2',
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                lineHeight: 1.15,
                textShadow: '0 2px 12px rgba(0,0,0,0.85), 0 0 18px rgba(200,168,111,0.22)',
              }}
            >
              Создание персонажа
            </div>
            <div
              className="filigree-divider"
              style={{
                width: '78%',
                maxWidth: 420,
                height: 1,
                marginTop: 10,
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(142,116,72,0.45) 22%, rgba(235,211,162,0.85) 50%, rgba(142,116,72,0.45) 78%, transparent 100%)',
                position: 'relative',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -50%) rotate(45deg)',
                  width: 6,
                  height: 6,
                  background: '#ebd3a2',
                  border: '1px solid #3c2f1b',
                  boxShadow: '0 0 8px rgba(235, 211, 162, 0.55)',
                }}
              />
            </div>

            <button
              className="btn-stone font-ui"
              onClick={() => setModal('none')}
              aria-label="Закрыть"
              title="Закрыть [Esc]"
              style={{
                position: 'absolute',
                top: 14,
                right: 16,
                width: 34,
                height: 34,
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
                color: '#dfd3bc',
              }}
            >
              ✕
            </button>
          </div>

          {/* Scrollable Body */}
          <div
            className="scroll-dark"
            style={{
              padding: '16px 22px 18px',
              overflowY: 'auto',
              flex: '1 1 auto',
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: '184px 1fr',
              gap: 22,
              alignItems: 'start',
            }}
          >
            {/* Grand Carved Bronze Pedestal & Medallion Column */}
            <div
              className="sys-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                padding: '16px 12px 14px',
                borderColor: 'rgba(200, 168, 111, 0.42)',
                background:
                  'radial-gradient(ellipse at 50% 24%, rgba(200, 168, 111, 0.16) 0%, rgba(12, 13, 19, 0.94) 68%, rgba(8, 9, 13, 0.98) 100%)',
                boxShadow:
                  'inset 0 0 0 1px rgba(142, 116, 72, 0.20), inset 0 1px 0 rgba(235, 211, 162, 0.22), 0 8px 24px rgba(0,0,0,0.55)',
              }}
            >
              {/* Circular Bronze Portrait Medallion */}
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: -12,
                    borderRadius: '50%',
                    background:
                      'radial-gradient(circle, rgba(200,168,111,0.22) 0%, rgba(142,116,72,0.06) 52%, transparent 74%)',
                    pointerEvents: 'none',
                  }}
                />
                <div
                  className="medallion-ring"
                  style={{
                    padding: 4,
                    borderRadius: '50%',
                    background:
                      'conic-gradient(from 35deg, #ebd3a2, #8e7448, #4b3c25, #c8a86f, #ebd3a2, #6f5834, #ebd3a2)',
                    boxShadow:
                      '0 8px 22px rgba(0,0,0,0.78), 0 0 16px rgba(200,168,111,0.22), inset 0 0 4px rgba(0,0,0,0.7)',
                    position: 'relative',
                  }}
                >
                  <div
                    style={{
                      padding: 2,
                      borderRadius: '50%',
                      background: '#0b0c11',
                    }}
                  >
                    <HeroPortraitCanvas appearance={draft} size={96} shape="circle" borderColor="#3a2f1d" />
                  </div>
                </div>
              </div>

              {/* Arched Carved Bronze Full-Body Pedestal */}
              <HeroSpritePreview appearance={draft} />

              {/* Live Nameplate */}
              <div style={{ textAlign: 'center', width: '100%', padding: '2px 4px 0' }}>
                <div
                  className="font-display"
                  style={{
                    fontSize: 13.5,
                    color: '#f2e6cf',
                    letterSpacing: '0.07em',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {draft.name.trim() || 'Искатель'}
                </div>
                <div className="font-ui" style={{ fontSize: 10.5, color: '#a89a82', marginTop: 2 }}>
                  {draft.gender === 'female' ? 'Странница' : 'Странник'} Лабиринта
                </div>
              </div>

              <button
                className="btn-stone font-ui"
                onClick={pickRandom}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  color: '#ebd3a2',
                  borderColor: 'rgba(200, 168, 111, 0.52)',
                }}
              >
                ◆ Случайно
              </button>
            </div>

            {/* Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                    padding: '10px 14px',
                    background: 'rgba(7, 8, 12, 0.96)',
                    border: '1px solid rgba(176, 144, 88, 0.58)',
                    clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
                    color: '#f2e6cf',
                    fontSize: 15,
                    fontWeight: 600,
                    outline: 'none',
                    boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.65)',
                  }}
                />
              </div>

              {/* Gender */}
              <div>
                <div
                  className="font-ui"
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    letterSpacing: '0.14em',
                    color: '#b4a58c',
                    marginBottom: 6,
                    textTransform: 'uppercase',
                  }}
                >
                  Пол
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {GENDERS.map((g) => {
                    const active = draft.gender === g.id;
                    return (
                      <button
                        key={g.id}
                        data-testid={`char-gender-${g.id}`}
                        onClick={() => setDraft({ ...draft, gender: g.id })}
                        className="btn-stone font-ui"
                        style={{
                          padding: '9px 12px',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                          borderColor: active ? '#ebd3a2' : 'rgba(142, 116, 72, 0.30)',
                          background: active
                            ? 'linear-gradient(180deg, rgba(168,136,80,0.36) 0%, rgba(28,22,16,0.96) 100%)'
                            : 'rgba(10, 11, 16, 0.90)',
                          color: active ? '#fcf3e0' : '#a89c86',
                          boxShadow: active
                            ? 'inset 0 0 14px rgba(200,168,111,0.22), inset 0 1px 0 rgba(235,211,162,0.38)'
                            : undefined,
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
                <div
                  className="font-ui"
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    letterSpacing: '0.14em',
                    color: '#b4a58c',
                    marginBottom: 6,
                    textTransform: 'uppercase',
                  }}
                >
                  Голова и причёска
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {HAIR_STYLES.map((h) => {
                    const active = draft.hairStyle === h.id;
                    return (
                      <button
                        key={h.id}
                        data-testid={`char-hair-${h.id}`}
                        onClick={() => setDraft({ ...draft, hairStyle: h.id })}
                        className="btn-stone font-ui"
                        style={{
                          padding: '9px 12px',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                          borderColor: active ? '#ebd3a2' : 'rgba(142, 116, 72, 0.30)',
                          background: active
                            ? 'linear-gradient(180deg, rgba(168,136,80,0.36) 0%, rgba(28,22,16,0.96) 100%)'
                            : 'rgba(10, 11, 16, 0.90)',
                          color: active ? '#fcf3e0' : '#a89c86',
                          boxShadow: active
                            ? 'inset 0 0 14px rgba(200,168,111,0.22), inset 0 1px 0 rgba(235,211,162,0.38)'
                            : undefined,
                        }}
                      >
                        {active ? '◆ ' : ''}
                        {h.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                style={{
                  height: 1,
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(142,116,72,0.38) 50%, transparent 100%)',
                }}
              />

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
              borderTop: '1px solid rgba(176, 144, 88, 0.34)',
              background:
                'linear-gradient(180deg, rgba(12, 13, 18, 0.94) 0%, rgba(7, 8, 12, 0.98) 100%)',
              flexShrink: 0,
            }}
          >
            <span className="font-ui" style={{ fontSize: 12, color: '#968a75' }}>
              Облик сохраняется автоматически между забегами
            </span>
            <button
              className="btn-sys-primary"
              data-testid="char-save-btn"
              onClick={() => void handleSave()}
              style={{
                padding: '10px 28px',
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
      <div
        className="font-ui"
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.14em',
          color: '#b4a58c',
          marginBottom: 6,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {options.map((opt, idx) => {
          const active = value.toLowerCase() === opt.hex.toLowerCase();
          return (
            <button
              key={opt.hex}
              data-testid={`${testPrefix}-${idx}`}
              onClick={() => onPick(opt.hex)}
              title={opt.label}
              style={{
                width: 34,
                height: 27,
                background: opt.hex,
                clipPath: 'polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px)',
                border: active ? '2px solid #f4dfb4' : '1px solid rgba(142, 116, 72, 0.36)',
                filter: active ? 'drop-shadow(0 0 7px rgba(212,178,118,0.72))' : 'none',
                transform: active ? 'scale(1.08)' : 'none',
                boxShadow: active ? 'inset 0 0 6px rgba(255,244,216,0.28)' : 'inset 0 2px 4px rgba(0,0,0,0.45)',
                transition: 'transform 110ms ease, filter 110ms ease, border-color 110ms ease',
                cursor: 'pointer',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
