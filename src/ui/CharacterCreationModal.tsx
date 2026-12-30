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
  borderColor = '#b88d42',
  borderRadius = 8,
}: {
  appearance: CharacterAppearance;
  size?: number;
  borderColor?: string;
  borderRadius?: number;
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
      style={{
        width: size,
        height: size,
        borderRadius,
        border: `1.5px solid ${borderColor}`,
        background: 'radial-gradient(ellipse at 50% 35%, #2a2234 0%, #120f18 100%)',
        flexShrink: 0,
        display: 'block',
        boxShadow: 'inset 0 1px 0 rgba(255, 232, 176, 0.22), 0 6px 18px rgba(0, 0, 0, 0.65)',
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
  embedded = false,
}: {
  appearance: CharacterAppearance;
  gear?: HeroGearVisual;
  width?: number;
  height?: number;
  animateWalk?: boolean;
  embedded?: boolean;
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

    ctx.clearRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true;

    const cx = c.width / 2;
    const floorY = c.height - Math.max(18, Math.round(c.height * 0.145));

    if (!embedded) {
      const bg = ctx.createLinearGradient(0, 0, 0, c.height);
      bg.addColorStop(0, '#181421');
      bg.addColorStop(0.7, '#110e17');
      bg.addColorStop(1, '#0b0910');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, c.width, c.height);
    }

    // Warm overhead torchlight halo behind hero silhouette
    const halo = ctx.createRadialGradient(cx, c.height * 0.42, 4, cx, c.height * 0.46, Math.max(c.width, c.height) * 0.56);
    halo.addColorStop(0, 'rgba(235, 178, 88, 0.24)');
    halo.addColorStop(0.45, 'rgba(176, 114, 48, 0.1)');
    halo.addColorStop(1, 'rgba(12, 10, 18, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, c.width, c.height);

    // Sculpted obsidian-and-brass dais ellipse + etched rune ring
    const rx = Math.round(c.width * 0.4);
    const ry = Math.max(9, Math.round(c.height * 0.068));

    // Dais front bevel skirt
    const skirtGrad = ctx.createLinearGradient(cx - rx, floorY, cx + rx, floorY + 9);
    skirtGrad.addColorStop(0, '#16121d');
    skirtGrad.addColorStop(0.5, '#3b3026');
    skirtGrad.addColorStop(1, '#120f17');
    ctx.fillStyle = skirtGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 7, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dais top face
    const daisGrad = ctx.createRadialGradient(cx, floorY - 2, 2, cx, floorY, rx);
    daisGrad.addColorStop(0, 'rgba(72, 58, 46, 0.92)');
    daisGrad.addColorStop(0.62, 'rgba(30, 25, 36, 0.95)');
    daisGrad.addColorStop(1, 'rgba(18, 15, 24, 0.96)');
    ctx.fillStyle = daisGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer antique-brass rim
    ctx.strokeStyle = 'rgba(218, 174, 92, 0.48)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle inner dashed rune ellipse
    ctx.save();
    ctx.strokeStyle = 'rgba(247, 212, 105, 0.25)';
    ctx.lineWidth = 0.85;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx * 0.74, ry * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Reserve generous horizontal headroom so outward-angled swords/spears/staves never clip
    const hasWeapon = Boolean(gear?.activeWeaponId);
    const fitScale = Math.min((c.width - 12) / (hasWeapon ? 88 : 68), (c.height - 18) / 98);
    const drawW = Math.round(64 * fitScale);
    const drawH = Math.round(96 * fitScale);
    const shiftLeft = hasWeapon ? Math.round(drawW * 0.1) : 0;
    const drawX = Math.round((c.width - drawW) / 2) - shiftLeft;
    const bob = animateWalk ? Math.round(Math.abs(Math.sin(walkPhase * Math.PI * 2)) * 2.5 * fitScale) : 0;
    const drawY = Math.max(0, Math.round(floorY + 5 - drawH)) - bob;

    // Grounded contact shadow beneath hero's boots
    const shadowX = drawX + drawW * 0.5;
    const shadow = ctx.createRadialGradient(shadowX, floorY + 1, 2, shadowX, floorY + 1, drawW * 0.34);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(shadowX, floorY + 1, drawW * 0.34, Math.max(5, ry * 0.56), 0, 0, Math.PI * 2);
    ctx.fill();

    drawHeroPreviewWithGear(ctx, appearance, gear ?? {}, drawX, drawY, drawW, drawH, walkPhase, animateWalk);
  }, [appearance, gear, width, height, walkPhase, animateWalk, ready, embedded]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      style={{
        width,
        height,
        border: embedded ? 'none' : '1px solid rgba(196, 152, 74, 0.34)',
        borderRadius: embedded ? 0 : 10,
        background: embedded ? 'transparent' : '#120f18',
        boxShadow: embedded ? undefined : 'inset 0 1px 0 rgba(255, 228, 168, 0.14), 0 8px 24px rgba(0, 0, 0, 0.55)',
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
        background: 'radial-gradient(ellipse at 50% 40%, rgba(20, 16, 26, 0.72) 0%, rgba(4, 3, 7, 0.9) 100%)',
        backdropFilter: 'blur(6px)',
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
        style={{
          width: '100%',
          maxWidth: 740,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 12,
          border: '1px solid rgba(198, 154, 78, 0.44)',
          background:
            'radial-gradient(ellipse at 26% 0%, rgba(212, 152, 66, 0.12) 0%, transparent 55%), linear-gradient(180deg, rgba(24, 20, 30, 0.98) 0%, rgba(11, 9, 15, 0.99) 100%)',
          boxShadow:
            '0 26px 68px rgba(0, 0, 0, 0.88), inset 0 1px 0 rgba(255, 228, 168, 0.18)',
        }}
        data-testid="character-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="char-create-title"
      >
        {/* Pinned Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '15px 22px 13px',
            borderBottom: '1px solid rgba(212, 162, 78, 0.24)',
            background: 'linear-gradient(180deg, rgba(255, 228, 168, 0.05) 0%, transparent 100%)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <HeroPortraitCanvas appearance={draft} size={44} borderColor="#c89a48" borderRadius={9} />
            <div>
              <h2
                id="char-create-title"
                className="font-ui"
                style={{
                  margin: 0,
                  fontSize: 19,
                  fontWeight: 700,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: '#f7dfa0',
                  lineHeight: 1.15,
                  textShadow: '0 2px 10px rgba(0, 0, 0, 0.85)',
                }}
              >
                Облик персонажа
              </h2>
              <div className="font-ui" style={{ fontSize: 12.5, color: '#ab9c86', marginTop: 1 }}>
                Портрет и экипируемый силуэт в Лабиринте
              </div>
            </div>
          </div>
          <button
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={{
              padding: '6px 13px',
              borderRadius: 7,
              cursor: 'pointer',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            Закрыть
          </button>
        </div>

        {/* Scrollable Inner Vault */}
        <div className="scroll-dark" style={{ flex: 1, overflowY: 'auto', padding: '18px 22px' }}>
          <div
            className="modal-grid-char"
            style={{ display: 'grid', gridTemplateColumns: '250px minmax(0, 1fr)', gap: 22, alignItems: 'start' }}
          >
            {/* Left Column: Sculpted Pedestal Showcase */}
            <div
              style={{
                background:
                  'radial-gradient(ellipse at 50% 24%, rgba(212, 152, 66, 0.14) 0%, rgba(16, 13, 22, 0.96) 68%)',
                border: '1px solid rgba(186, 144, 72, 0.34)',
                borderRadius: 12,
                padding: '14px 12px 12px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 11,
                boxShadow: 'inset 0 1px 0 rgba(255, 232, 178, 0.14), 0 12px 28px rgba(0, 0, 0, 0.5)',
              }}
            >
              {/* Framed 112x112 Portrait Crest */}
              <div
                style={{
                  position: 'relative',
                  padding: 3,
                  borderRadius: 11,
                  background: 'linear-gradient(135deg, rgba(247, 212, 105, 0.72) 0%, rgba(92, 66, 30, 0.55) 50%, rgba(212, 152, 66, 0.78) 100%)',
                  boxShadow: '0 8px 22px rgba(0, 0, 0, 0.65)',
                }}
              >
                <HeroPortraitCanvas appearance={draft} size={112} borderColor="rgba(16, 13, 20, 0.95)" borderRadius={9} />
              </div>

              {/* Sculpted Hero Pedestal */}
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'center',
                  borderRadius: 10,
                  border: '1px solid rgba(186, 144, 72, 0.24)',
                  background:
                    'radial-gradient(ellipse at 50% 42%, rgba(224, 168, 76, 0.14) 0%, rgba(12, 10, 18, 0.94) 74%)',
                  overflow: 'hidden',
                  paddingTop: 6,
                }}
              >
                {/* Faint etched rune halo behind figure */}
                <svg
                  viewBox="0 0 180 180"
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    width: 170,
                    height: 170,
                    top: 12,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    opacity: 0.24,
                    pointerEvents: 'none',
                  }}
                >
                  <circle cx="90" cy="90" r="76" fill="none" stroke="#e4bc72" strokeWidth="0.9" strokeDasharray="3 6" />
                  <circle cx="90" cy="90" r="58" fill="none" stroke="#d4932a" strokeWidth="0.7" />
                </svg>
                <HeroSpritePreview
                  appearance={draft}
                  gear={{ activeWeaponId: previewWeapon }}
                  width={204}
                  height={212}
                  animateWalk={animateWalk}
                  embedded
                />
              </div>

              {/* Weapon Preview Pills */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5, width: '100%' }}>
                {PREVIEW_WEAPONS.map((w) => {
                  const on = previewWeapon === w.id;
                  return (
                    <button
                      key={w.label}
                      type="button"
                      className="btn-stone font-ui"
                      onClick={() => setPreviewWeapon(w.id)}
                      style={{
                        height: 28,
                        padding: '0 4px',
                        borderRadius: 6,
                        fontSize: 11.5,
                        fontWeight: on ? 700 : 500,
                        cursor: 'pointer',
                        borderColor: on ? '#e5b85c' : 'rgba(130, 118, 108, 0.35)',
                        background: on
                          ? 'linear-gradient(180deg, rgba(110, 82, 36, 0.6) 0%, rgba(44, 34, 20, 0.9) 100%)'
                          : 'rgba(20, 17, 26, 0.85)',
                        color: on ? '#fff2d0' : '#9c907e',
                        boxShadow: on ? '0 0 10px rgba(212, 152, 66, 0.25)' : 'none',
                      }}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>

              {/* Walk / Randomize */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, width: '100%' }}>
                <button
                  type="button"
                  className="btn-stone font-ui"
                  onClick={() => setAnimateWalk((v) => !v)}
                  style={{
                    height: 32,
                    borderRadius: 7,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderColor: animateWalk ? '#e5b85c' : 'rgba(130, 118, 108, 0.42)',
                    background: animateWalk
                      ? 'linear-gradient(180deg, rgba(96, 72, 34, 0.62) 0%, rgba(40, 30, 20, 0.92) 100%)'
                      : 'rgba(24, 20, 30, 0.9)',
                    color: animateWalk ? '#fff2d0' : '#cbbba0',
                  }}
                >
                  {animateWalk ? 'Остановить' : 'Идти шагом'}
                </button>
                <button
                  type="button"
                  className="btn-stone font-ui"
                  onClick={pickRandom}
                  style={{
                    height: 32,
                    borderRadius: 7,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Случайно
                </button>
              </div>
            </div>

            {/* Right Column: High-Craft Customization Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* 1. Name */}
              <div>
                <label
                  className="font-ui"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    color: '#d4be96',
                    display: 'block',
                    marginBottom: 6,
                  }}
                >
                  ИМЯ ГЕРОЯ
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
                    height: 40,
                    padding: '0 13px',
                    background: 'rgba(12, 10, 17, 0.94)',
                    border: '1px solid rgba(186, 148, 82, 0.4)',
                    borderRadius: 8,
                    color: '#fff2d6',
                    fontSize: 15,
                    outline: 'none',
                    boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.6)',
                  }}
                />
              </div>

              {/* 2. Gender */}
              <div>
                <div
                  className="font-ui"
                  style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#d4be96', marginBottom: 6 }}
                >
                  ПОЛ
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {GENDERS.map((g) => {
                    const on = draft.gender === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        data-testid={`char-gender-${g.id}`}
                        onClick={() => setDraft({ ...draft, gender: g.id })}
                        className="btn-stone font-ui"
                        style={{
                          height: 38,
                          borderRadius: 8,
                          fontSize: 13.5,
                          fontWeight: on ? 700 : 500,
                          cursor: 'pointer',
                          borderColor: on ? '#e5b85c' : 'rgba(120, 108, 100, 0.36)',
                          background: on
                            ? 'linear-gradient(180deg, rgba(102, 74, 34, 0.56) 0%, rgba(36, 27, 20, 0.94) 100%)'
                            : 'rgba(18, 15, 24, 0.88)',
                          color: on ? '#fff3d4' : '#a89c88',
                          boxShadow: on
                            ? '0 0 14px rgba(212, 152, 66, 0.22), inset 0 1px 0 rgba(255, 232, 176, 0.22)'
                            : 'none',
                        }}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Visual Outfit Set */}
              <div>
                <div
                  className="font-ui"
                  style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#d4be96', marginBottom: 6 }}
                >
                  КОМПЛЕКТ ОДЕЖДЫ
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {OUTFITS.map((o) => {
                    const on = draft.outfit === o.id;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        data-testid={`char-outfit-${o.id}`}
                        onClick={() => setDraft({ ...draft, outfit: o.id })}
                        className="btn-stone font-ui"
                        style={{
                          padding: '10px 12px',
                          borderRadius: 9,
                          textAlign: 'left',
                          cursor: 'pointer',
                          borderColor: on ? '#e5b85c' : 'rgba(120, 108, 100, 0.34)',
                          background: on
                            ? 'linear-gradient(135deg, rgba(102, 74, 34, 0.48) 0%, rgba(30, 24, 32, 0.94) 100%)'
                            : 'rgba(18, 15, 24, 0.88)',
                          boxShadow: on
                            ? 'inset 3px 0 0 #f5cc53, 0 0 14px rgba(212, 152, 66, 0.18)'
                            : 'none',
                        }}
                      >
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: on ? '#fff3d4' : '#cfc2ac' }}>
                          {o.label}
                        </div>
                        <div style={{ fontSize: 11.5, color: on ? '#cbb694' : '#857a6b', marginTop: 2 }}>
                          {o.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Circular Color Swatches */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 13,
                  padding: '13px 14px',
                  borderRadius: 10,
                  background: 'rgba(14, 11, 20, 0.72)',
                  border: '1px solid rgba(164, 134, 82, 0.2)',
                }}
              >
                <SwatchRow
                  label="ЦВЕТ ОДЕЖДЫ"
                  options={CLOAK_COLORS}
                  value={draft.cloakColor}
                  onPick={(hex) => setDraft({ ...draft, cloakColor: hex })}
                  testPrefix="char-cloak"
                />
                <SwatchRow
                  label="ТОН КОЖИ"
                  options={SKIN_TONES}
                  value={draft.skinTone}
                  onPick={(hex) => setDraft({ ...draft, skinTone: hex })}
                  testPrefix="char-skin"
                />
                <SwatchRow
                  label="ЦВЕТ ВОЛОС"
                  options={HAIR_COLORS}
                  value={draft.hairColor}
                  onPick={(hex) => setDraft({ ...draft, hairColor: hex })}
                  testPrefix="char-haircolor"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Pinned Footer */}
        <div
          style={{
            padding: '12px 22px 15px',
            borderTop: '1px solid rgba(212, 162, 78, 0.22)',
            background: 'rgba(10, 8, 14, 0.86)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="btn-stone font-ui"
            onClick={() => setModal('none')}
            style={{ padding: '9px 18px', borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}
          >
            Отмена
          </button>
          <button
            type="button"
            className="font-ui title-cta-primary"
            data-testid="char-save-btn"
            onClick={() => void handleSave()}
            style={{
              padding: '9px 26px',
              fontSize: 14,
              fontWeight: 700,
              letterSpacing: '0.04em',
              cursor: 'pointer',
              borderRadius: 8,
              background: 'linear-gradient(180deg, #7a5525 0%, #462f16 100%)',
              border: '1px solid #e5b85c',
              color: '#fff4d6',
              boxShadow: 'inset 0 1px 0 rgba(255, 236, 182, 0.28), 0 6px 18px rgba(0, 0, 0, 0.55), 0 0 16px rgba(212, 152, 66, 0.2)',
            }}
          >
            Сохранить облик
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7 }}>
        <span className="font-ui" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', color: '#cbb590' }}>
          {label}
        </span>
        <span className="font-ui" style={{ fontSize: 12, color: '#f5dca4', fontWeight: 600 }}>
          {activeLabel}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', alignItems: 'center' }}>
        {options.map((opt, idx) => {
          const active = value.toLowerCase() === opt.hex.toLowerCase();
          return (
            <button
              key={opt.hex}
              type="button"
              data-testid={`${testPrefix}-${idx}`}
              onClick={() => onPick(opt.hex)}
              title={opt.label}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.22) 0%, transparent 48%), ${opt.hex}`,
                border: active ? '2px solid #f7d469' : '1.5px solid rgba(255, 255, 255, 0.14)',
                boxShadow: active
                  ? '0 0 0 3px rgba(247, 212, 105, 0.28), 0 0 12px rgba(247, 212, 105, 0.48), inset 0 -3px 6px rgba(0, 0, 0, 0.45)'
                  : 'inset 0 -3px 6px rgba(0, 0, 0, 0.5), 0 2px 6px rgba(0, 0, 0, 0.45)',
                transform: active ? 'scale(1.08)' : 'scale(1)',
                transition: 'transform 130ms ease, box-shadow 130ms ease, border-color 130ms ease',
                cursor: 'pointer',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
