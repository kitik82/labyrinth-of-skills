import { useEffect, useRef, useState } from 'react';
import { DEFAULT_APPEARANCE } from '../core/narrative/chronicles.ts';
import { assets } from '../render/assets.ts';
import {
  CLOAK_COLORS,
  drawHeroPortrait,
  drawHeroPreviewWithGear,
  EYE_COLORS,
  FACIAL_FEATURES,
  GENDERS,
  getFacialFeatureLabel,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  TUNIC_COLORS,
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
  borderColor = '#78543a',
  armorId = null,
}: {
  appearance: CharacterAppearance;
  size?: number;
  borderColor?: string;
  armorId?: string | null;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const ready = useAssetsReady();

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawHeroPortrait(ctx, appearance, size, armorId);
  }, [appearance, size, armorId, ready]);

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

export function HeroSpritePreview({
  appearance,
  gear,
  width = 148,
  height = 160,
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
    ctx.fillStyle = '#14121a';
    ctx.fillRect(0, 0, c.width, c.height);

    // Warm dark-medieval stone pedestal & radial backdrop glow
    const bg = ctx.createRadialGradient(c.width / 2, c.height * 0.45, 6, c.width / 2, c.height * 0.45, c.width * 0.65);
    bg.addColorStop(0, '#2a2433');
    bg.addColorStop(1, '#121018');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    const floorY = c.height - 22;
    ctx.fillStyle = '#26232e';
    ctx.fillRect(0, floorY, c.width, 22);
    ctx.fillStyle = '#47414d';
    ctx.fillRect(0, floorY, c.width, 2);

    const drawH = Math.round(Math.min(c.height - 24, (c.width - 20) * 1.5));
    const drawW = Math.round((drawH / 48) * 32);
    const drawX = Math.floor((c.width - drawW) / 2);
    const bob = animateWalk ? Math.round(Math.abs(Math.sin(walkPhase * Math.PI * 2)) * 3) : 0;
    const drawY = floorY + 8 - drawH - bob;

    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.ellipse(c.width / 2, floorY + 4, Math.round(drawW * 0.34), 6, 0, 0, Math.PI * 2);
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
        border: '2px solid #5c524a',
        borderRadius: 2,
        background: '#14121a',
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
}

const PREVIEW_ARMORS: Array<{ id: string | null; label: string }> = [
  { id: null, label: 'Нет' },
  { id: 'worn_cloth_armor', label: 'Ткань' },
  { id: 'leather_jerkin', label: 'Кожа' },
];

const PREVIEW_WEAPONS: Array<{ id: string | null; label: string }> = [
  { id: null, label: 'Кулаки' },
  { id: 'rusty_sword', label: 'Меч' },
  { id: 'iron_spear', label: 'Копьё' },
  { id: 'old_dagger', label: 'Кинжал' },
  { id: 'crude_bow', label: 'Лук' },
  { id: 'staff_of_flame', label: 'Посох' },
];

const PREVIEW_SHIELDS: Array<{ id: string | null; label: string }> = [
  { id: null, label: 'Нет' },
  { id: 'wooden_shield', label: 'Дер.' },
  { id: 'heavy_tower_shield', label: 'Баш.' },
];

export function CharacterCreationModal() {
  const { characterProfile, setCharacterProfile, setModal } = useGameStore();
  const [draft, setDraft] = useState<CharacterAppearance>({
    ...DEFAULT_APPEARANCE,
    ...characterProfile,
    eyeColor: characterProfile.eyeColor ?? DEFAULT_APPEARANCE.eyeColor,
    tunicColor: characterProfile.tunicColor ?? characterProfile.cloakColor ?? DEFAULT_APPEARANCE.tunicColor,
    facialFeature: characterProfile.facialFeature ?? DEFAULT_APPEARANCE.facialFeature,
  });
  const [animateWalk, setAnimateWalk] = useState(false);
  const [previewGear, setPreviewGear] = useState<HeroGearVisual>({
    armorId: null,
    wristGuardId: null,
    glovesId: null,
    activeWeaponId: 'rusty_sword',
    secondaryWeaponId: 'crude_bow',
    offHandId: null,
  });

  const pickRandom = () => {
    const rand = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
    setDraft((prev) => ({
      ...prev,
      gender: rand(GENDERS).id,
      hairStyle: rand(HAIR_STYLES).id,
      facialFeature: rand(FACIAL_FEATURES).id,
      eyeColor: rand(EYE_COLORS).hex,
      hairColor: rand(HAIR_COLORS).hex,
      cloakColor: rand(CLOAK_COLORS).hex,
      tunicColor: rand(TUNIC_COLORS).hex,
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

  const activeBtn = (on: boolean): React.CSSProperties => ({
    padding: '6px 8px',
    fontSize: 12.5,
    fontWeight: 600,
    cursor: 'pointer',
    borderColor: on ? '#f5cc53' : '#5c5550',
    background: on ? '#3e3942' : '#25232b',
    color: on ? '#fff4d0' : '#efe4cc',
  });

  const miniBtn = (on: boolean): React.CSSProperties => ({
    padding: '4px 6px',
    fontSize: 11.5,
    fontWeight: 600,
    cursor: 'pointer',
    borderColor: on ? '#7cf0e4' : '#4a454f',
    background: on ? '#1d3a40' : '#1b1922',
    color: on ? '#fff4d0' : '#cbbba0',
  });

  return (
    <div
      onClick={() => setModal('none')}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 5, 10, 0.82)',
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
        style={{ width: '100%', maxWidth: 720, maxHeight: '90vh', overflowY: 'auto', padding: 18 }}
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

        <div style={{ display: 'grid', gridTemplateColumns: '204px 1fr', gap: 18, alignItems: 'start' }}>
          {/* Left: Live Previews + Try-On Gear Panel */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <HeroPortraitCanvas
              appearance={draft}
              size={104}
              borderColor="#d4932a"
              armorId={previewGear.armorId ?? null}
            />
            <HeroSpritePreview
              appearance={draft}
              gear={previewGear}
              width={156}
              height={164}
              animateWalk={animateWalk}
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, width: '100%' }}>
              <button
                className="btn-stone font-ui"
                onClick={() => setAnimateWalk((v) => !v)}
                style={miniBtn(animateWalk)}
              >
                {animateWalk ? 'Стойка' : 'Шаг'}
              </button>
              <button
                className="btn-stone font-ui"
                onClick={pickRandom}
                style={{ padding: '4px 6px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
              >
                Случайно
              </button>
            </div>

            {/* Try-On Gear Panel (preview only, does not grant items) */}
            <div
              style={{
                width: '100%',
                padding: 9,
                background: '#14121a',
                border: '1px solid #3f3a44',
                borderRadius: 3,
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div className="font-ui" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', color: '#84f0e6' }}>
                ПРИМЕРКА СНАРЯЖЕНИЯ
              </div>
              <div>
                <div className="font-ui" style={{ fontSize: 11, color: '#b5a892', marginBottom: 3 }}>Броня и руки</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {PREVIEW_ARMORS.map((a) => (
                    <button
                      key={a.label}
                      className="btn-stone font-ui"
                      onClick={() => setPreviewGear((g) => ({ ...g, armorId: a.id }))}
                      style={miniBtn(previewGear.armorId === a.id)}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 4 }}>
                  <button
                    className="btn-stone font-ui"
                    onClick={() =>
                      setPreviewGear((g) => ({
                        ...g,
                        wristGuardId: g.wristGuardId ? null : 'worn_wrist_guard',
                      }))
                    }
                    style={miniBtn(!!previewGear.wristGuardId)}
                  >
                    Наруч
                  </button>
                  <button
                    className="btn-stone font-ui"
                    onClick={() =>
                      setPreviewGear((g) => ({
                        ...g,
                        glovesId: g.glovesId ? null : 'brawler_gloves',
                      }))
                    }
                    style={miniBtn(!!previewGear.glovesId)}
                  >
                    Перчатки
                  </button>
                </div>
              </div>
              <div>
                <div className="font-ui" style={{ fontSize: 11, color: '#b5a892', marginBottom: 3 }}>Оружие</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {PREVIEW_WEAPONS.map((w) => (
                    <button
                      key={w.label}
                      className="btn-stone font-ui"
                      onClick={() => setPreviewGear((g) => ({ ...g, activeWeaponId: w.id }))}
                      style={miniBtn(previewGear.activeWeaponId === w.id)}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="font-ui" style={{ fontSize: 11, color: '#b5a892', marginBottom: 3 }}>Щит</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {PREVIEW_SHIELDS.map((sh) => (
                    <button
                      key={sh.label}
                      className="btn-stone font-ui"
                      onClick={() => setPreviewGear((g) => ({ ...g, offHandId: sh.id }))}
                      style={miniBtn(previewGear.offHandId === sh.id)}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Customization Controls */}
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
                ПОЛ И ТЕЛОСЛОЖЕНИЕ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {GENDERS.map((g) => (
                  <button
                    key={g.id}
                    data-testid={`char-gender-${g.id}`}
                    onClick={() => setDraft({ ...draft, gender: g.id })}
                    className="btn-stone font-ui"
                    style={activeBtn(draft.gender === g.id)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Hair / Head style (6 options) */}
            <div>
              <div className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', marginBottom: 5 }}>
                ГОЛОВА И ПРИЧЁСКА
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {HAIR_STYLES.map((h) => (
                  <button
                    key={h.id}
                    data-testid={`char-hair-${h.id}`}
                    onClick={() => setDraft({ ...draft, hairStyle: h.id })}
                    className="btn-stone font-ui"
                    style={activeBtn(draft.hairStyle === h.id)}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Facial Features (6 gender-adaptive options) */}
            <div>
              <div className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', marginBottom: 5 }}>
                ОСОБЫЕ ЧЕРТЫ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {FACIAL_FEATURES.map((f) => (
                  <button
                    key={f.id}
                    data-testid={`char-feature-${f.id}`}
                    onClick={() => setDraft({ ...draft, facialFeature: f.id })}
                    className="btn-stone font-ui"
                    style={activeBtn((draft.facialFeature ?? 'none') === f.id)}
                  >
                    {getFacialFeatureLabel(f.id, draft.gender)}
                  </button>
                ))}
              </div>
            </div>

            {/* Swatch Rows */}
            <SwatchRow
              label="ЦВЕТ ГЛАЗ"
              options={EYE_COLORS}
              value={draft.eyeColor ?? DEFAULT_APPEARANCE.eyeColor!}
              onPick={(hex) => setDraft({ ...draft, eyeColor: hex })}
              testPrefix="char-eye"
            />
            <SwatchRow
              label="ЦВЕТ ВОЛОС"
              options={HAIR_COLORS}
              value={draft.hairColor}
              onPick={(hex) => setDraft({ ...draft, hairColor: hex })}
              testPrefix="char-haircolor"
            />
            <SwatchRow
              label="ТОН КОЖИ"
              options={SKIN_TONES}
              value={draft.skinTone}
              onPick={(hex) => setDraft({ ...draft, skinTone: hex })}
              testPrefix="char-skin"
            />
            <SwatchRow
              label="ЦВЕТ ПЛАЩА"
              options={CLOAK_COLORS}
              value={draft.cloakColor}
              onPick={(hex) => setDraft({ ...draft, cloakColor: hex })}
              testPrefix="char-cloak"
            />
            <SwatchRow
              label="ЦВЕТ ТУНИКИ"
              options={TUNIC_COLORS}
              value={draft.tunicColor ?? draft.cloakColor}
              onPick={(hex) => setDraft({ ...draft, tunicColor: hex })}
              testPrefix="char-tunic"
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                className="btn-stone font-ui"
                data-testid="char-save-btn"
                onClick={() => void handleSave()}
                style={{
                  padding: '9px 24px',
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
      <div className="font-ui" style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', color: '#cbbba0', marginBottom: 4 }}>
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
                height: 22,
                background: opt.hex,
                border: active ? '2px solid #fff2b2' : '1px solid #14121a',
                boxShadow: active ? '0 0 8px rgba(245,204,83,0.65)' : 'none',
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
