import { useEffect, useRef, useState } from 'react';
import { DIFFICULTIES } from '../content/difficulty.ts';
import { assets } from '../render/assets.ts';
import { drawHeroMapSprite, getOutfitLabel } from '../render/heroSprite.ts';
import { useGameStore } from '../store/gameStore.ts';
import { HeroPortraitCanvas } from './CharacterCreationModal.tsx';
import type { CharacterAppearance, DifficultyId } from '../core/types/index.ts';

const GRID_COLS = 16;
const GRID_ROWS = 10;
const TILE = 32;
const VIRTUAL_W = GRID_COLS * TILE; // 512
const VIRTUAL_H = GRID_ROWS * TILE; // 320
const LIGHT_W = 128;
const LIGHT_H = 80;
const LIGHT_SCALE = LIGHT_W / VIRTUAL_W; // 0.25

interface PixelEmber {
  torchIdx: 0 | 1;
  x: number;
  y: number;
  vy: number;
  driftPhase: number;
  size: 1 | 2;
  life: number;
  maxLife: number;
}

function hash2d(x: number, y: number): number {
  let n = x * 374761393 + y * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return (n ^ (n >> 16)) >>> 0;
}

function spawnEmber(torchIdx: 0 | 1, randomizeLife = false): PixelEmber {
  const baseX = (torchIdx === 0 ? 9.5 : 11.5) * TILE;
  const baseY = 2.38 * TILE;
  const maxLife = 1.6 + Math.random() * 1.4;
  const life = randomizeLife ? Math.random() * maxLife : 0;
  return {
    torchIdx,
    x: baseX + (Math.random() - 0.5) * 10,
    y: baseY - (life / maxLife) * 42,
    vy: 14 + Math.random() * 14,
    driftPhase: Math.random() * Math.PI * 2,
    size: Math.random() < 0.35 ? 2 : 1,
    life,
    maxLife,
  };
}

function TitleDioramaCanvas({
  mode,
  appearance,
}: {
  mode: DifficultyId;
  appearance: CharacterAppearance;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<DifficultyId>(mode);
  const appearanceRef = useRef<CharacterAppearance>(appearance);
  modeRef.current = mode;
  appearanceRef.current = appearance;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const sceneCanvas = document.createElement('canvas');
    sceneCanvas.width = VIRTUAL_W;
    sceneCanvas.height = VIRTUAL_H;
    const vCtx = sceneCanvas.getContext('2d');
    if (!vCtx) return;

    const lightCanvas = document.createElement('canvas');
    lightCanvas.width = LIGHT_W;
    lightCanvas.height = LIGHT_H;
    const lCtx = lightCanvas.getContext('2d');
    if (!lCtx) return;

    // Max 14 crisp virtual-pixel embers rising strictly around the two torches
    const embers: PixelEmber[] = Array.from({ length: 14 }, (_, i) =>
      spawnEmber((i % 2) as 0 | 1, true)
    );

    let readyVersion = assets.ready ? 1 : 0;
    const unsubReady = assets.onReady(() => {
      readyVersion += 1;
    });

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let modeBlend = modeRef.current === 'true' ? 1 : 0;

    const drawTile = (key: string, col: number, row: number, fallback: string) => {
      const img = assets.get(key);
      if (img) {
        vCtx.drawImage(img, col * TILE, row * TILE, TILE, TILE);
      } else {
        vCtx.fillStyle = fallback;
        vCtx.fillRect(col * TILE, row * TILE, TILE, TILE);
      }
    };

    const drawTorchLight = (lx: number, ly: number, radius: number, flick: number) => {
      const g = lCtx.createRadialGradient(lx, ly, 2, lx, ly, radius * flick);
      g.addColorStop(0, 'rgba(255, 206, 138, 0.96)');
      g.addColorStop(0.32, 'rgba(232, 148, 72, 0.62)');
      g.addColorStop(0.68, 'rgba(156, 86, 46, 0.24)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lCtx.fillStyle = g;
      lCtx.fillRect(lx - radius * flick, ly - radius * flick, radius * flick * 2, radius * flick * 2);
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      void readyVersion;

      const targetBlend = modeRef.current === 'true' ? 1 : 0;
      modeBlend += (targetBlend - modeBlend) * Math.min(1, dt * 4.5);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cw = Math.round(vw * dpr);
      const ch = Math.round(vh * dpr);
      if (c.width !== cw || c.height !== ch) {
        c.width = cw;
        c.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#09080d';
      ctx.fillRect(0, 0, vw, vh);

      // Optional key-art override hook if a painted background is ever added
      const keyArt = assets.get('title_bg');
      if (keyArt) {
        const s = Math.max(vw / keyArt.width, vh / keyArt.height);
        const dw = keyArt.width * s;
        const dh = keyArt.height * s;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(keyArt, (vw - dw) * 0.5, (vh - dh) * 0.5, dw, dh);
        raf = requestAnimationFrame(frame);
        return;
      }

      // 1. Render crisp 16x10 dungeon threshold diorama using real engine pixel-art tiles
      vCtx.imageSmoothingEnabled = false;
      vCtx.fillStyle = '#0c0a10';
      vCtx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      for (let col = 0; col < GRID_COLS; col++) {
        // Row 0: solid ceiling stone
        drawTile('wall_top_solid', col, 0, '#121018');
        // Row 1: wall cap lip
        drawTile('wall_cap', col, 1, '#26222c');
        // Row 2: textured dungeon masonry wall
        const wfIdx = hash2d(col, 2) % 4;
        if (col === 10) {
          drawTile(modeRef.current === 'true' ? 'door_boss' : 'door_iron', col, 2, '#2d2028');
        } else if (col === 13) {
          drawTile('mural_wall_face', col, 2, '#2d2834');
        } else {
          drawTile(`wall_face_${wfIdx}`, col, 2, '#231f29');
        }
      }

      // Rows 3..9: weathered flagstones with subtle moss clusters
      for (let row = 3; row < GRID_ROWS; row++) {
        for (let col = 0; col < GRID_COLS; col++) {
          const h = hash2d(col, row);
          const isMoss = h % 5 === 0;
          const variant = (h >>> 3) % 4;
          drawTile(isMoss ? `moss_${variant}` : `stone_${variant}`, col, row, '#1b1822');
        }
      }

      // Floor props & landmarks (descending threshold composition)
      drawTile('stairs_down', 10, 3, '#100d15');
      drawTile('stele', 14, 3, '#2d2934');
      drawTile('pillar', 8, 4, '#292531');
      drawTile('pillar', 12, 4, '#292531');
      drawTile('rubble', 14, 5, '#2b2530');
      drawTile('rubble', 7, 6, '#2b2530');

      // Subtle floor seam fade beneath top wall
      const wallAO = vCtx.createLinearGradient(0, 3 * TILE, 0, 3 * TILE + 14);
      wallAO.addColorStop(0, 'rgba(5, 4, 9, 0.56)');
      wallAO.addColorStop(1, 'rgba(5, 4, 9, 0)');
      vCtx.fillStyle = wallAO;
      vCtx.fillRect(0, 3 * TILE, VIRTUAL_W, 14);

      // Animated wall torches (280ms frame swap) flanking the archway
      const torchKey = Math.floor((t * 1000) / 280) % 2 === 0 ? 'torch_0' : 'torch_1';
      const torchImg = assets.get(torchKey);
      if (torchImg) {
        vCtx.drawImage(torchImg, 9 * TILE, 2 * TILE, TILE, TILE);
        vCtx.drawImage(torchImg, 11 * TILE, 2 * TILE, TILE, TILE);
      }

      // Live player hero standing on the threshold facing the viewer
      const heroX = 10 * TILE;
      const breathBob = Math.floor(t * 1.1) % 2 === 0 ? 0 : 1;
      const heroY = Math.round(5.4 * TILE) - 48 + breathBob;
      vCtx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      vCtx.fillRect(heroX + 8, Math.round(5.4 * TILE) - 4, 16, 4);
      vCtx.fillRect(heroX + 6, Math.round(5.4 * TILE) - 3, 20, 2);
      drawHeroMapSprite(vCtx, appearanceRef.current, heroX, heroY, 32, 48, false, 0, false);

      // 2. Offscreen 128x80 multiply lightmap
      lCtx.globalCompositeOperation = 'source-over';
      lCtx.fillStyle = 'rgb(44, 46, 58)';
      lCtx.fillRect(0, 0, LIGHT_W, LIGHT_H);

      lCtx.globalCompositeOperation = 'lighter';
      const flickL = 1 + Math.sin(t * 7.4) * 0.045 + Math.sin(t * 13.9) * 0.025;
      const flickR = 1 + Math.sin(t * 6.8 + 1.9) * 0.045 + Math.sin(t * 12.1 + 0.7) * 0.025;

      // Torch pools at (9.5, 2.5) and (11.5, 2.5)
      drawTorchLight(9.5 * TILE * LIGHT_SCALE, 2.5 * TILE * LIGHT_SCALE, 40, flickL);
      drawTorchLight(11.5 * TILE * LIGHT_SCALE, 2.5 * TILE * LIGHT_SCALE, 40, flickR);

      // Soft warm spill lighting hero & threshold flagstones
      const heroGlow = lCtx.createRadialGradient(
        10.5 * TILE * LIGHT_SCALE,
        4.6 * TILE * LIGHT_SCALE,
        3,
        10.5 * TILE * LIGHT_SCALE,
        4.6 * TILE * LIGHT_SCALE,
        34
      );
      heroGlow.addColorStop(0, 'rgba(208, 168, 118, 0.56)');
      heroGlow.addColorStop(0.55, 'rgba(130, 96, 68, 0.24)');
      heroGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lCtx.fillStyle = heroGlow;
      lCtx.fillRect(0, 0, LIGHT_W, LIGHT_H);

      // Subtle muted archway threshold tint shifting between normal (muted teal) & true (muted ember)
      const tr = Math.round(54 + (152 - 54) * modeBlend);
      const tg = Math.round(118 + (52 - 118) * modeBlend);
      const tb = Math.round(122 + (46 - 122) * modeBlend);
      const archGlow = lCtx.createRadialGradient(
        10.5 * TILE * LIGHT_SCALE,
        2.6 * TILE * LIGHT_SCALE,
        2,
        10.5 * TILE * LIGHT_SCALE,
        2.6 * TILE * LIGHT_SCALE,
        22
      );
      archGlow.addColorStop(0, `rgba(${tr}, ${tg}, ${tb}, 0.5)`);
      archGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lCtx.fillStyle = archGlow;
      lCtx.fillRect(0, 0, LIGHT_W, LIGHT_H);

      // Composite multiply lightmap onto virtual diorama
      vCtx.save();
      vCtx.globalCompositeOperation = 'multiply';
      vCtx.imageSmoothingEnabled = true;
      vCtx.drawImage(lightCanvas, 0, 0, VIRTUAL_W, VIRTUAL_H);
      vCtx.restore();

      // Subtle crisp re-draw of torch flame brightness above lightmap so flames glow naturally
      if (torchImg) {
        vCtx.save();
        vCtx.globalAlpha = 0.72;
        vCtx.drawImage(torchImg, 9 * TILE, 2 * TILE, TILE, TILE);
        vCtx.drawImage(torchImg, 11 * TILE, 2 * TILE, TILE, TILE);
        vCtx.restore();
      }

      // 3. Up to 14 crisp virtual-pixel embers rising solely near the two torches
      for (let i = 0; i < embers.length; i++) {
        const em = embers[i]!;
        em.life += dt;
        em.y -= em.vy * dt;
        const sway = Math.sin(t * 2.6 + em.driftPhase) * 6 * dt;
        em.x += sway;
        if (em.life >= em.maxLife) {
          embers[i] = spawnEmber(em.torchIdx, false);
          continue;
        }
        const fade = Math.sin((em.life / em.maxLife) * Math.PI);
        vCtx.fillStyle =
          em.size === 2
            ? `rgba(255, 206, 112, ${(fade * 0.85).toFixed(2)})`
            : `rgba(232, 134, 58, ${(fade * 0.75).toFixed(2)})`;
        vCtx.fillRect(Math.round(em.x), Math.round(em.y), em.size, em.size);
      }

      // 4. Present virtual 512x320 diorama cover-scaled with crisp nearest-neighbor pixels
      const scale = Math.max(vw / VIRTUAL_W, vh / VIRTUAL_H);
      const drawW = VIRTUAL_W * scale;
      const drawH = VIRTUAL_H * scale;
      const focalX = 10.5 * TILE; // archway & hero center
      const focalY = 4.3 * TILE;
      const targetScreenX = vw >= 900 ? vw * 0.69 : vw * 0.5;
      const targetScreenY = vh * 0.44;
      const ox = Math.min(0, Math.max(vw - drawW, targetScreenX - focalX * scale));
      const oy = Math.min(0, Math.max(vh - drawH, targetScreenY - focalY * scale));

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sceneCanvas, Math.round(ox), Math.round(oy), Math.round(drawW), Math.round(drawH));

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      unsubReady();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pixelated"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}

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

  const isTrue = selected === 'true';
  const accentBorder = isTrue ? '#9e2b36' : '#2d8a8e';
  const accentText = isTrue ? '#e6a59e' : '#8fdcd6';

  return (
    <div
      className="scroll-dark"
      style={{
        position: 'relative',
        height: '100vh',
        overflowY: 'auto',
        background: '#0a090e',
        color: '#efe4cc',
      }}
    >
      <TitleDioramaCanvas mode={selected} appearance={characterProfile} />
      <div className="title-scrim" aria-hidden="true" />

      <div className="title-layout">
        <div className="title-column title-fade-in">
          {/* 1. Masthead */}
          <header>
            <div
              className="font-ui"
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.22em',
                color: '#a88c5d',
                marginBottom: 8,
              }}
            >
              СТО ЭТАЖЕЙ • ОДИН ПУТЬ ВНИЗ
            </div>
            <h1
              className="font-display"
              style={{
                fontSize: 'clamp(34px, 4.4vw, 48px)',
                fontWeight: 700,
                lineHeight: 1.04,
                letterSpacing: '0.03em',
                margin: 0,
                color: '#efe4cc',
                textShadow: '0 3px 0 #141016, 0 8px 24px rgba(0, 0, 0, 0.85)',
              }}
            >
              ЛАБИРИНТ НАВЫКОВ
            </h1>
            <div
              style={{
                width: 96,
                height: 1,
                background: 'linear-gradient(90deg, #b88c42 0%, rgba(184, 140, 66, 0) 100%)',
                marginTop: 14,
                marginBottom: 12,
              }}
            />
            <p
              className="font-ui"
              style={{
                fontSize: 14.5,
                lineHeight: 1.5,
                color: '#cbbba0',
                margin: 0,
                textShadow: '0 2px 8px rgba(0, 0, 0, 0.9)',
              }}
            >
              Тьма испытывает тело, разум и волю.
            </p>
          </header>

          {/* 2. Compact Character Plaque */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 12px',
              background: 'rgba(20, 17, 25, 0.82)',
              border: '1px solid #443b34',
              borderRadius: 3,
              boxShadow: 'inset 0 1px 0 rgba(255, 240, 210, 0.06), 0 6px 18px rgba(0, 0, 0, 0.45)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <HeroPortraitCanvas appearance={characterProfile} size={48} borderColor="#594a38" />
              <div style={{ minWidth: 0 }}>
                <div
                  className="font-display"
                  data-testid="title-char-name"
                  style={{
                    fontSize: 18,
                    color: '#f5ebd3',
                    lineHeight: 1.15,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {characterProfile.name}
                </div>
                <div
                  className="font-ui"
                  style={{ fontSize: 12.5, color: '#a89a84', marginTop: 2 }}
                >
                  {characterProfile.gender === 'female' ? 'Женский' : 'Мужской'} •{' '}
                  {getOutfitLabel(characterProfile.outfit)}
                </div>
              </div>
            </div>
            <button
              className="btn-stone font-ui"
              data-testid="btn-character"
              onClick={() => setModal('character')}
              style={{
                padding: '7px 14px',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Облик
            </button>
          </div>

          {/* 3. Unified Segmented Difficulty Selector */}
          <div>
            <div className="title-diff-segment" role="group" aria-label="Сложность">
              {(['normal', 'true'] as DifficultyId[]).map((id) => {
                const d = DIFFICULTIES[id];
                const active = selected === id;
                const activeBg =
                  id === 'true'
                    ? 'linear-gradient(180deg, rgba(112, 24, 34, 0.62) 0%, rgba(44, 14, 20, 0.92) 100%)'
                    : 'linear-gradient(180deg, rgba(24, 84, 92, 0.56) 0%, rgba(14, 36, 42, 0.92) 100%)';
                const activeShadow =
                  id === 'true'
                    ? 'inset 0 -2px 0 #c9444c, inset 0 1px 0 rgba(255, 224, 196, 0.14)'
                    : 'inset 0 -2px 0 #3caeb2, inset 0 1px 0 rgba(196, 250, 244, 0.14)';
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`diff-${id}`}
                    aria-pressed={active}
                    className="title-diff-tab"
                    onClick={() => setSelected(id)}
                    style={{
                      background: active ? activeBg : undefined,
                      boxShadow: active ? activeShadow : undefined,
                      color: active ? '#f7ecd4' : undefined,
                    }}
                  >
                    <div className="font-display" style={{ fontSize: 18, lineHeight: 1.1 }}>
                      {d.name}
                    </div>
                    <div
                      className="font-ui"
                      style={{
                        fontSize: 11,
                        marginTop: 3,
                        color: active
                          ? id === 'true'
                            ? '#e89d95'
                            : '#87ded8'
                          : '#877c6b',
                      }}
                    >
                      {d.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
            <div
              className="font-ui"
              style={{
                marginTop: 8,
                padding: '10px 12px',
                fontSize: 12.5,
                lineHeight: 1.5,
                color: '#c9bba3',
                background: 'rgba(14, 12, 19, 0.72)',
                borderLeft: `2px solid ${accentBorder}`,
                borderRadius: '0 3px 3px 0',
                transition: 'border-color 180ms ease',
              }}
            >
              {DIFFICULTIES[selected].description}
            </div>
          </div>

          {/* 4. Action Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {hasSavedRun ? (
              <>
                <button
                  type="button"
                  className="font-ui title-cta-primary"
                  data-testid="btn-continue-run"
                  onClick={() => void continueSavedRun()}
                  style={{
                    width: '100%',
                    padding: '14px 20px',
                    fontSize: 14.5,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    background: 'linear-gradient(180deg, #8b202f 0%, #56121d 100%)',
                    border: '1px solid #c99a4a',
                    color: '#fff4d6',
                    boxShadow: '0 8px 22px rgba(0, 0, 0, 0.6)',
                  }}
                >
                  ПРОДОЛЖИТЬ СПУСК
                  <span
                    style={{
                      display: 'block',
                      fontSize: 11,
                      fontWeight: 500,
                      letterSpacing: '0.04em',
                      color: '#e8d2ac',
                      marginTop: 2,
                    }}
                  >
                    {savedRunDifficulty === 'true' ? 'Настоящая' : 'Обычная'} • ход {savedRunTurn}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn-stone font-ui"
                  data-testid="btn-start-game"
                  onClick={() => void startNewRun(selected)}
                  style={{
                    width: '100%',
                    padding: '11px 18px',
                    fontSize: 13,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    cursor: 'pointer',
                  }}
                >
                  НАЧАТЬ НОВЫЙ СПУСК
                </button>
              </>
            ) : (
              <button
                type="button"
                className="font-ui title-cta-primary"
                data-testid="btn-start-game"
                onClick={() => void startNewRun(selected)}
                style={{
                  width: '100%',
                  padding: '15px 22px',
                  fontSize: 15,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  background: isTrue
                    ? 'linear-gradient(180deg, #8b202f 0%, #56121d 100%)'
                    : 'linear-gradient(180deg, #1f747e 0%, #12464d 100%)',
                  border: `1px solid ${isTrue ? '#c99a4a' : '#5ac0be'}`,
                  color: '#fff4d6',
                  boxShadow: '0 8px 22px rgba(0, 0, 0, 0.6)',
                }}
              >
                ВОЙТИ В ЛАБИРИНТ
              </button>
            )}
          </div>

          {/* 5. Quiet Inline Ledger Footer */}
          <footer
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              paddingTop: 12,
              borderTop: '1px solid rgba(112, 98, 78, 0.3)',
            }}
          >
            <button
              type="button"
              data-testid="btn-chronicles"
              onClick={() => setModal('chronicles')}
              className="font-ui"
              style={{
                background: 'none',
                border: 0,
                padding: 0,
                fontSize: 12.5,
                fontWeight: 600,
                color: accentText,
                cursor: 'pointer',
                textDecoration: 'underline',
                textUnderlineOffset: 3,
                textDecorationColor: 'rgba(203, 187, 160, 0.32)',
              }}
            >
              Хроники Лабиринта
            </button>
            <div
              className="font-ui"
              style={{
                fontSize: 12,
                color: '#9e9382',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Попыток {chronicles.totalAttempts} · Смертей {chronicles.totalDeaths} · Этаж{' '}
              {chronicles.maxFloorReached || '—'}
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
