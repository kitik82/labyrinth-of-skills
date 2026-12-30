import { useEffect, useRef, useState } from 'react';
import { normalizeAppearance } from '../core/narrative/chronicles.ts';
import { assets } from '../render/assets.ts';
import {
  CLOAK_COLORS,
  drawHeroPortrait,
  drawHeroPreviewWithGear,
  GENDERS,
  HAIR_COLORS,
  OUTFITS,
  SKIN_TONES,
  type HeroGearVisual,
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
  borderColor = '#594a38',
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
        border: `1px solid ${borderColor}`,
        background: '#14121a',
        flexShrink: 0,
        display: 'block',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.55)',
      }}
    />
  );
}

export function HeroSpritePreview({
  appearance,
  gear,
  width = 196,
  height = 208,
  animateWalk = false,
}: {
  appearance: CharacterAppearance;
  gear?: HeroGearVisual;
  width?: number;
  height?: number;
  animateWalk?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const ready = useAssetsReady();
  const [walkPhase, setWalkPhase] = useState(0);

  useEffect(() => {
    if (!animateWalk) {
      setWalkPhase(0);
      return;
    }
    let raf = 0;
    let last = performance.now();
    let phase = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      phase = (phase + dt * 1.45) % 1;
      setWalkPhase(phase);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [animateWalk]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#121018';
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle warm pedestal spotlight on dark dungeon stone
    const spot = ctx.createRadialGradient(c.width / 2, c.height * 0.52, 8, c.width / 2, c.height * 0.52, c.width * 0.62);
    spot.addColorStop(0, 'rgba(212, 154, 78, 0.14)');
    spot.addColorStop(1, 'rgba(18, 16, 24, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, c.width, c.height);

    // Real tiled stone floor strip at base
    const stone = assets.get('stone_0');
    const floorY = c.height - 32;
    if (stone) {
      for (let fx = 0; fx < c.width; fx += 32) {
        ctx.drawImage(stone, fx, floorY, 32, 32);
      }
      ctx.fillStyle = 'rgba(12, 10, 18, 0.58)';
      ctx.fillRect(0, floorY, c.width, 32);
    } else {
      ctx.fillStyle = '#201d28';
      ctx.fillRect(0, floorY, c.width, 32);
    }
    ctx.fillStyle = '#3c3642';
    ctx.fillRect(0, floorY, c.width, 1);

    // Strict integer pixel scaling (exact 2x = 128x192 inside 196x208 -> zero mixels!)
    const intScale = Math.max(1, Math.floor(Math.min((c.width - 12) / 64, (c.height - 12) / 96)));
    const drawW = 64 * intScale;
    const drawH = 96 * intScale;
    const drawX = Math.floor((c.width - drawW) / 2);
    const bob = animateWalk ? Math.round(Math.abs(Math.sin(walkPhase * Math.PI * 2)) * 2 * intScale) : 0;
    const drawY = Math.max(0, floorY + 14 - drawH) - bob;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.beginPath();
    ctx.ellipse(c.width / 2, floorY + 10, Math.round(drawW * 0.28), 5, 0, 0, Math.PI * 2);
    ctx.fill();

    drawHeroPreviewWithGear(ctx, appearance, gear ?? {}, drawX, drawY, drawW, drawH, walkPhase, animateWalk);
  }, [appearance, gear, width, height, walkPhase, animateWalk, ready]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className="pixelated"
      style={{
        width,
        height,
        border: '1px solid #3c3642',
        borderRadius: 2,
        background: '#121018',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
}

const PREVIEW_WEAPONS: Array<{ id: string | null; label: string }> = [
  { id: null, label: 'Без ор.' },
  { id: 'rusty_sword', label: 'Меч' },
  { id: 'crude_bow', label: 'Лук' },
  { id: 'staff_of_flame', label: 'Посох' },
];

export function CharacterCreationModal() {
  const { characterProfile, setCharacterProfile, setModal } = useGameStore();
  const [draft, setDraft] = useState<CharacterAppearance>(() => normalizeAppearance(characterProfile));
  const [animateWalk, setAnimateWalk] = useState(false);
  const [previewWeapon, setPreviewWeapon] = useState<string | null>('rusty_sword');

  const pickRandom = () => {
    const rand = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
    setDraft((prev) => ({
      ...prev,
      gender: rand(GENDERS).id,
      outfit: rand(OUTFITS).id,
      cloakColor: rand(CLOAK_COLORS).hex,
      skinTone: rand(SKIN_TONES).hex,
      hairColor: rand(HAIR_COLORS).hex,
    }));
  };

  const handleSave = async () => {
    await setCharacterProfile(normalizeAppearance(draft));
    setModal('none');
  };

  return (
    <div
      onClick={() => setModal('none')}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 5, 10, 0.84)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 60,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="panel-stone scroll-dark"
        style={{ width: '100%', maxWidth: 660, maxHeight: '94vh', overflowY: 'auto', padding: 20 }}
        data-testid="character-modal"
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16,
            paddingBottom: 12,
            borderBottom: '1px solid #2e2934',
          }}
        >
          <span className="font-display" style={{ fontSize: 21, color: '#efe4cc', letterSpacing: '0.04em' }}>
            ОБЛИК ПЕРСОНАЖА
          </span>
          <button
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={{ padding: '5px 11px', cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}
          >
            Закрыть
          </button>
        </div>

        <div className="modal-grid-char" style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 20, alignItems: 'start' }}>
          {/* Left: Gallery Preview Stage */}
          <div
            style={{
              background: '#121018',
              border: '1px solid #342f3a',
              borderRadius: 3,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <HeroPortraitCanvas appearance={draft} size={128} borderColor="#594a38" />
            <HeroSpritePreview
              appearance={draft}
              gear={{ activeWeaponId: previewWeapon }}
              width={196}
              height={208}
              animateWalk={animateWalk}
            />

            {/* Compact 4-option Weapon Preview Toggle (preview only) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, width: '100%' }}>
              {PREVIEW_WEAPONS.map((w) => {
                const on = previewWeapon === w.id;
                return (
                  <button
                    key={w.label}
                    className="btn-stone font-ui"
                    onClick={() => setPreviewWeapon(w.id)}
                    style={{
                      height: 26,
                      padding: '0 3px',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: 'pointer',
                      borderColor: on ? '#a67c37' : '#2d2934',
                      background: on ? '#26212c' : '#17151e',
                      color: on ? '#efe4cc' : '#8c8172',
                    }}
                  >
                    {w.label}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, width: '100%' }}>
              <button
                className="btn-stone font-ui"
                onClick={() => setAnimateWalk((v) => !v)}
                style={{
                  padding: '6px 8px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  borderColor: animateWalk ? '#a67c37' : '#3a343f',
                  background: animateWalk ? '#26212c' : '#1b1822',
                  color: animateWalk ? '#efe4cc' : '#bfb29c',
                }}
              >
                {animateWalk ? 'Стойка' : 'Шаг'}
              </button>
              <button
                className="btn-stone font-ui"
                onClick={pickRandom}
                style={{ padding: '6px 8px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Случайно
              </button>
            </div>
          </div>

          {/* Right: 6 Focused, High-Craft Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            {/* 1. Name */}
            <div>
              <label
                className="font-ui"
                style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', color: '#9e917d', display: 'block', marginBottom: 5 }}
              >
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
                  height: 36,
                  padding: '0 11px',
                  background: '#121018',
                  border: '1px solid #3f3944',
                  borderRadius: 3,
                  color: '#efe4cc',
                  fontSize: 14.5,
                  outline: 'none',
                }}
              />
            </div>

            {/* 2. Gender */}
            <div>
              <div className="font-ui" style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', color: '#9e917d', marginBottom: 5 }}>
                ПОЛ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {GENDERS.map((g) => {
                  const on = draft.gender === g.id;
                  return (
                    <button
                      key={g.id}
                      data-testid={`char-gender-${g.id}`}
                      onClick={() => setDraft({ ...draft, gender: g.id })}
                      className="btn-stone font-ui"
                      style={{
                        height: 34,
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                        borderColor: on ? '#b8893c' : '#342f3a',
                        background: on ? '#29232c' : '#16141d',
                        color: on ? '#efe4cc' : '#9c907e',
                      }}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Visual Outfit Set (4 genuine medieval silhouettes) */}
            <div>
              <div className="font-ui" style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', color: '#9e917d', marginBottom: 5 }}>
                КОМПЛЕКТ ОДЕЖДЫ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {OUTFITS.map((o) => {
                  const on = draft.outfit === o.id;
                  return (
                    <button
                      key={o.id}
                      data-testid={`char-outfit-${o.id}`}
                      onClick={() => setDraft({ ...draft, outfit: o.id })}
                      className="btn-stone font-ui"
                      style={{
                        padding: '8px 10px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        borderColor: on ? '#b8893c' : '#342f3a',
                        background: on ? '#29232c' : '#16141d',
                        boxShadow: on ? 'inset 2px 0 0 #d4a24e' : 'none',
                      }}
                    >
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: on ? '#efe4cc' : '#c9bda8' }}>
                        {o.label}
                      </div>
                      <div style={{ fontSize: 11, color: on ? '#b8a68b' : '#857a6b', marginTop: 1 }}>
                        {o.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Outfit Dye */}
            <SwatchRow
              label="ЦВЕТ ОДЕЖДЫ"
              options={CLOAK_COLORS}
              value={draft.cloakColor}
              onPick={(hex) => setDraft({ ...draft, cloakColor: hex })}
              testPrefix="char-cloak"
            />

            {/* 5. Skin Tone */}
            <SwatchRow
              label="ТОН КОЖИ"
              options={SKIN_TONES}
              value={draft.skinTone}
              onPick={(hex) => setDraft({ ...draft, skinTone: hex })}
              testPrefix="char-skin"
            />

            {/* 6. Hair Color */}
            <SwatchRow
              label="ЦВЕТ ВОЛОС"
              options={HAIR_COLORS}
              value={draft.hairColor}
              onPick={(hex) => setDraft({ ...draft, hairColor: hex })}
              testPrefix="char-haircolor"
            />
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px solid #2e2934',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
          }}
        >
          <button
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={{ padding: '8px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
          >
            Отмена
          </button>
          <button
            className="font-ui title-cta-primary"
            data-testid="char-save-btn"
            onClick={() => void handleSave()}
            style={{
              padding: '8px 24px',
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
              borderRadius: 3,
              background: 'linear-gradient(180deg, #563e22 0%, #372615 100%)',
              border: '1px solid #b8893c',
              color: '#f7ebd2',
              boxShadow: 'inset 0 1px 0 rgba(255, 232, 180, 0.2), 0 4px 12px rgba(0, 0, 0, 0.5)',
            }}
          >
            Сохранить
          </button>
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
  const activeLabel = options.find((o) => o.hex.toLowerCase() === value.toLowerCase())?.label ?? '';
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 5 }}>
        <span className="font-ui" style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', color: '#9e917d' }}>
          {label}
        </span>
        <span className="font-ui" style={{ fontSize: 11, color: '#a89a84' }}>
          {activeLabel}
        </span>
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
                width: 34,
                height: 24,
                background: opt.hex,
                border: active ? '2px solid #d4a24e' : '1px solid #14121a',
                boxShadow: active
                  ? 'inset 0 0 0 1px #14121a'
                  : 'inset 0 1px 0 rgba(255,255,255,0.16), inset 0 -2px 3px rgba(0,0,0,0.45)',
                borderRadius: 2,
                cursor: 'pointer',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
