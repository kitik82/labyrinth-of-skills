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
  borderColor = '#78543a',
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
    drawHeroPortrait(ctx, appearance, size);
  }, [appearance, size, ready]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="pixelated"
      style={{
        width: size,
        height: size,
        border: `2px solid ${borderColor}`,
        background: '#14121a',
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
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#14121a';
    ctx.fillRect(0, 0, c.width, c.height);
    // Subtle dark-medieval stone floor vignette
    ctx.fillStyle = '#26242d';
    ctx.fillRect(0, c.height - 16, c.width, 16);
    ctx.fillStyle = '#34313b';
    ctx.fillRect(0, c.height - 16, c.width, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    ctx.ellipse(c.width / 2, c.height - 12, 22, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    drawHeroMapSprite(ctx, appearance, Math.floor((c.width - 64) / 2), c.height - 104, 64, 96, false);
  }, [appearance, ready]);

  return (
    <canvas
      ref={ref}
      width={96}
      height={116}
      className="pixelated"
      style={{
        width: 96,
        height: 116,
        border: '2px solid #474954',
        background: '#14121a',
        display: 'block',
      }}
    />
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
        background: 'rgba(6, 5, 10, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 60,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="panel-stone"
        style={{ width: '100%', maxWidth: 560, padding: 18 }}
        data-testid="character-modal"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <span className="font-display" style={{ fontSize: 22, color: '#f7d469' }}>
            СОЗДАНИЕ ПЕРСОНАЖА
          </span>
          <button
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={{ padding: '6px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
          >
            Закрыть
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '124px 1fr', gap: 16, alignItems: 'start' }}>
          {/* Live Previews */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <HeroPortraitCanvas appearance={draft} size={96} borderColor="#d4932a" />
            <HeroSpritePreview appearance={draft} />
            <button
              className="btn-stone font-ui"
              onClick={pickRandom}
              style={{ width: '100%', padding: '7px 10px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              Случайно
            </button>
          </div>

          {/* Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {/* Name */}
            <div>
              <label className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', display: 'block', marginBottom: 5 }}>
                ИМЯ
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
                  padding: '8px 11px',
                  background: '#14121a',
                  border: '1px solid #5c5550',
                  borderRadius: 3,
                  color: '#fff4d0',
                  fontSize: 15,
                  outline: 'none',
                }}
              />
            </div>

            {/* Gender */}
            <div>
              <div className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', marginBottom: 5 }}>
                ПОЛ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {GENDERS.map((g) => (
                  <button
                    key={g.id}
                    data-testid={`char-gender-${g.id}`}
                    onClick={() => setDraft({ ...draft, gender: g.id })}
                    className="btn-stone font-ui"
                    style={{
                      padding: '7px 10px',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      borderColor: draft.gender === g.id ? '#f5cc53' : '#5c5550',
                      background: draft.gender === g.id ? '#3e3942' : '#25232b',
                      color: draft.gender === g.id ? '#fff4d0' : '#efe4cc',
                    }}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Hair / Head style */}
            <div>
              <div className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', marginBottom: 5 }}>
                ГОЛОВА И ПРИЧЁСКА
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {HAIR_STYLES.map((h) => (
                  <button
                    key={h.id}
                    data-testid={`char-hair-${h.id}`}
                    onClick={() => setDraft({ ...draft, hairStyle: h.id })}
                    className="btn-stone font-ui"
                    style={{
                      padding: '7px 10px',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      borderColor: draft.hairStyle === h.id ? '#f5cc53' : '#5c5550',
                      background: draft.hairStyle === h.id ? '#3e3942' : '#25232b',
                      color: draft.hairStyle === h.id ? '#fff4d0' : '#efe4cc',
                    }}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Cloak Color */}
            <SwatchRow
              label="ЦВЕТ ПЛАЩА"
              options={CLOAK_COLORS}
              value={draft.cloakColor}
              onPick={(hex) => setDraft({ ...draft, cloakColor: hex })}
              testPrefix="char-cloak"
            />

            {/* Hair Color */}
            <SwatchRow
              label="ЦВЕТ ВОЛОС"
              options={HAIR_COLORS}
              value={draft.hairColor}
              onPick={(hex) => setDraft({ ...draft, hairColor: hex })}
              testPrefix="char-haircolor"
            />

            {/* Skin Tone */}
            <SwatchRow
              label="ТОН КОЖИ"
              options={SKIN_TONES}
              value={draft.skinTone}
              onPick={(hex) => setDraft({ ...draft, skinTone: hex })}
              testPrefix="char-skin"
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button
                className="btn-stone font-ui"
                data-testid="char-save-btn"
                onClick={() => void handleSave()}
                style={{
                  padding: '9px 22px',
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: '#1b6e78',
                  borderColor: '#7cf0e4',
                  color: '#fff4d0',
                }}
              >
                СОХРАНИТЬ
              </button>
            </div>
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
      <div className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', marginBottom: 5 }}>
        {label}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {options.map((opt, idx) => {
          const active = value.toLowerCase() === opt.hex.toLowerCase();
          return (
            <button
              key={opt.hex}
              data-testid={`${testPrefix}-${idx}`}
              onClick={() => onPick(opt.hex)}
              title={opt.label}
              style={{
                width: 28,
                height: 24,
                background: opt.hex,
                border: active ? '2px solid #fff2b2' : '1px solid #14121a',
                boxShadow: active ? '0 0 8px rgba(245,204,83,0.65)' : 'none',
                cursor: 'pointer',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
