import { useEffect, useRef, useState } from 'react';
import { stepRealtime, serializeRealtimeSnapshot } from './core/realtime/index.ts';
import { saveActiveRun } from './core/narrative/chronicles.ts';
import { RealtimeInputController } from './realtime/controller.ts';
import { assets } from './render/assets.ts';
import { ThreeRealtimeRenderer } from './render3d/ThreeRealtimeRenderer.ts';
import { drainPendingRtVfx, useGameStore } from './store/gameStore.ts';
import { RealtimeHud } from './ui/RealtimeHud.tsx';
import {
  BlacksmithCraftModal,
  ChroniclesModal,
  CommunityModal,
  DeathModal,
  DialogueModal,
  HelpModal,
  InventoryModal,
  LeaderboardModal,
  ShopModal,
  SkillsModal,
  StatusModal,
  VictoryFloor1Modal,
} from './ui/Modals.tsx';
import { TitleScreen } from './ui/TitleScreen.tsx';
import { CharacterCreationModal } from './ui/CharacterCreationModal.tsx';

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export default function App() {
  const {
    screen,
    game,
    rtGame,
    modal,
    isPaused,
    hydrate,
    sendCommand,
    setModal,
    setPaused,
  } = useGameStore();

  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ThreeRealtimeRenderer | null>(null);
  const controllerRef = useRef<RealtimeInputController | null>(null);
  const lastRtInstanceRef = useRef<typeof rtGame>(null);
  const perfHudRef = useRef<HTMLDivElement | null>(null);
  const showPerfRef = useRef(false);
  const [assetsReady, setAssetsReady] = useState(false);
  const [showPerf, setShowPerf] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
    void assets.loadAll().then(() => setAssetsReady(true)).catch((err) => {
      console.error('Asset preload failed:', err);
      setAssetsReady(true);
    });
  }, [hydrate]);

  // Attach / detach real-time PC input controller on the interactive WebGL2 canvas
  useEffect(() => {
    if (screen !== 'playing' || !webglCanvasRef.current) {
      controllerRef.current?.detach();
      controllerRef.current = null;
      return;
    }
    const ctrl = new RealtimeInputController(webglCanvasRef.current);
    ctrl.attach();
    controllerRef.current = ctrl;
    return () => {
      ctrl.detach();
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
    };
  }, [screen]);

  const overlayBlocking = Boolean(
    rtGame &&
      (rtGame.core.activeDialogue ||
        rtGame.core.activeShopNpcId ||
        rtGame.core.activeCraftOpen ||
        rtGame.core.isDead ||
        rtGame.core.floorCleared)
  );
  const paused = modal !== 'none' || overlayBlocking || isPaused;

  // Keep renderer reset in sync when switching runs
  useEffect(() => {
    if (rtGame !== lastRtInstanceRef.current) {
      lastRtInstanceRef.current = rtGame;
      rendererRef.current?.reset();
      controllerRef.current?.reset();
    }
  }, [rtGame]);

  // Keep controller & simulation pause flag synchronized immediately
  useEffect(() => {
    if (rtGame) {
      rtGame.paused = paused;
    }
    controllerRef.current?.setPaused(paused);
  }, [rtGame, paused]);

  // Mount Three.js WebGL2 3D renderer + 60 FPS simulation & render loop (StrictMode-safe dispose!)
  useEffect(() => {
    if (screen !== 'playing' || !assetsReady) return;
    const webglCanvas = webglCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    const initialRt = useGameStore.getState().rtGame;
    if (!webglCanvas || !overlayCanvas || !initialRt) return;

    let renderer: ThreeRealtimeRenderer;
    try {
      setWebglError(null);
      renderer = new ThreeRealtimeRenderer(webglCanvas, overlayCanvas, initialRt.core, {
        onContextLost: (lost) => {
          setWebglError(
            lost
              ? 'Контекст WebGL2 временно потерян. Ожидание восстановления графического ускорителя…'
              : null
          );
        },
      });
      rendererRef.current = renderer;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setWebglError(`Не удалось запустить 3D-рендер WebGL2: ${msg}`);
      return;
    }

    let raf = 0;
    let last = performance.now();
    let lastHudTick = last;
    let lastPerfTick = last;
    let perfFrames = 0;
    let perfMsSum = 0;
    let lastAutosave = last;
    let wasPaused = true;

    const frame = (now: number) => {
      const rawDtMs = Math.max(0, now - last);
      const dt = Math.min(0.05, rawDtMs / 1000);
      last = now;

      const st = useGameStore.getState();
      const curRt = st.rtGame;
      const ctrl = controllerRef.current;

      if (curRt) {
        const curPaused =
          st.modal !== 'none' ||
          Boolean(curRt.core.activeDialogue) ||
          Boolean(curRt.core.activeShopNpcId) ||
          Boolean(curRt.core.activeCraftOpen) ||
          curRt.core.isDead ||
          curRt.core.floorCleared ||
          st.isPaused;

        curRt.paused = curPaused;
        ctrl?.setPaused(curPaused);
        if (curPaused && !wasPaused) {
          ctrl?.reset();
          st.bumpTick();
          lastHudTick = now;
        }
        wasPaused = curPaused;

        const pendingVfx = drainPendingRtVfx();
        if (pendingVfx.length > 0) {
          renderer.consumeEvents(pendingVfx, curRt);
        }

        if (!curPaused && ctrl) {
          const input = ctrl.sample((sx, sy) => renderer.screenToWorld(sx, sy));
          const events = stepRealtime(curRt, input, dt);
          if (events.length > 0) {
            st.processRtEvents(events);
            renderer.consumeEvents(events, curRt);
          }

          if (now - lastAutosave >= 6000 && !curRt.core.isDead && !curRt.core.floorCleared) {
            lastAutosave = now;
            void saveActiveRun(serializeRealtimeSnapshot(curRt));
          }
        }

        const aim = ctrl?.getMouseScreen() ?? {
          x: window.innerWidth * 0.5,
          y: window.innerHeight * 0.5,
        };
        renderer.render(curRt, aim.x, aim.y, dt);

        if (showPerfRef.current && perfHudRef.current) {
          perfFrames++;
          perfMsSum += rawDtMs;
          if (now - lastPerfTick >= 250) {
            const avgMs = perfMsSum / Math.max(1, perfFrames);
            const fps = avgMs > 0 ? 1000 / avgMs : 0;
            const info = renderer.getStats();
            perfHudRef.current.textContent =
              `FPS ${fps.toFixed(1)} (${avgMs.toFixed(1)} ms) | calls ${info.calls} | tris ${info.triangles} | geo ${info.geometries} | tex ${info.textures} | lights ${info.baseLights}`;
            perfFrames = 0;
            perfMsSum = 0;
            lastPerfTick = now;
          }
        }

        if (!curPaused && now - lastHudTick >= 50) {
          lastHudTick = now;
          st.bumpTick();
        }
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      if (rendererRef.current === renderer) {
        rendererRef.current = null;
      }
      renderer.dispose();
    };
  }, [screen, assetsReady]);

  // Global UI & pause hotkeys (Escape works everywhere)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const code = e.code;
      const k = e.key.toLowerCase();

      if (code === 'F3') {
        e.preventDefault();
        showPerfRef.current = !showPerfRef.current;
        setShowPerf(showPerfRef.current);
        return;
      }

      if (code === 'Escape' || k === 'escape') {
        if (modal !== 'none') {
          setModal('none');
        } else if (screen === 'playing' && rtGame?.core.activeDialogue) {
          sendCommand({ type: 'CLOSE_DIALOGUE' });
        } else if (screen === 'playing' && rtGame?.core.activeShopNpcId) {
          sendCommand({ type: 'CLOSE_SHOP' });
        } else if (screen === 'playing' && rtGame?.core.activeCraftOpen) {
          sendCommand({ type: 'CLOSE_CRAFT' });
        } else if (screen === 'playing' && rtGame && !rtGame.core.isDead && !rtGame.core.floorCleared) {
          setPaused(!isPaused);
        }
        return;
      }

      if (screen !== 'playing') return;

      if (e.key === 'Enter' && modal === 'help') {
        setModal('none');
        return;
      }

      if (isEditableElement(e.target)) return;

      if (overlayBlocking) return;

      if (code === 'KeyI' || k === 'i' || k === 'ш') {
        e.preventDefault();
        setModal(modal === 'inventory' ? 'none' : 'inventory');
        return;
      }
      if (code === 'KeyK' || k === 'k' || k === 'л') {
        e.preventDefault();
        setModal(modal === 'skills' ? 'none' : 'skills');
        return;
      }
      if (code === 'KeyC' || k === 'c' || k === 'с') {
        e.preventDefault();
        setModal(modal === 'status' ? 'none' : 'status');
        return;
      }
      if (code === 'KeyN' || k === 'n' || k === 'т') {
        e.preventDefault();
        setModal(modal === 'community' ? 'none' : 'community');
        return;
      }
      if (code === 'KeyL' || k === 'l' || k === 'д') {
        e.preventDefault();
        setModal(modal === 'leaderboard' ? 'none' : 'leaderboard');
        return;
      }
      if (code === 'KeyH' || k === 'h' || k === 'р') {
        e.preventDefault();
        setModal(modal === 'help' ? 'none' : 'help');
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, modal, rtGame, isPaused, overlayBlocking, sendCommand, setModal, setPaused]);

  if (screen === 'title') {
    return (
      <>
        <TitleScreen />
        {modal === 'chronicles' && <ChroniclesModal />}
        {modal === 'leaderboard' && <LeaderboardModal />}
        {modal === 'character' && <CharacterCreationModal />}
        {modal === 'help' && <HelpModal />}
      </>
    );
  }

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        position: 'relative',
        overflow: 'hidden',
        background: '#0b0a0e',
      }}
    >
      {/* Interactive WebGL2 Three.js 3D scene layer */}
      <canvas
        ref={webglCanvasRef}
        data-render-mode="webgl2-3d"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          zIndex: 0,
          cursor: paused ? 'default' : 'none',
        }}
      />

      {/* Transparent 2D projection overlay strictly above WebGL2 (Cyrillic labels, [E] plaques, HP bars, crosshair) */}
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          zIndex: 2,
          pointerEvents: 'none',
        }}
      />

      {showPerf && (
        <div
          ref={perfHudRef}
          data-testid="perf-hud"
          style={{
            position: 'absolute',
            left: '50%',
            top: 8,
            transform: 'translateX(-50%)',
            zIndex: 85,
            padding: '4px 10px',
            borderRadius: 4,
            background: 'rgba(11, 10, 14, 0.84)',
            border: '1px solid rgba(202, 162, 82, 0.45)',
            color: '#f7e5b4',
            fontFamily: '"Alegreya Sans", monospace',
            fontSize: 12,
            letterSpacing: '0.02em',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          FPS …
        </div>
      )}

      {webglError && (
        <div
          role="alert"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(11, 10, 14, 0.86)',
            fontFamily: '"Alegreya Sans", sans-serif',
            color: '#f2e6cf',
            padding: 24,
            textAlign: 'center',
          }}
        >
          <div
            style={{
              maxWidth: 460,
              padding: '22px 26px',
              borderRadius: 6,
              background: 'rgba(20, 18, 26, 0.96)',
              border: '1px solid rgba(202, 162, 82, 0.6)',
              boxShadow: '0 20px 50px rgba(0,0,0,0.75)',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 700, color: '#f7d469', marginBottom: 8 }}>
              Проблема с 3D-графикой
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.5, color: '#d8cab0' }}>{webglError}</div>
          </div>
        </div>
      )}

      {rtGame && game && (
        <>
          <RealtimeHud
            rt={rtGame}
            paused={paused}
            manualPause={isPaused}
            onTogglePause={() => setPaused(!isPaused)}
          />

          {modal === 'inventory' && <InventoryModal game={game} />}
          {modal === 'skills' && <SkillsModal game={game} />}
          {modal === 'status' && <StatusModal game={game} />}
          {modal === 'community' && <CommunityModal game={game} />}
          {modal === 'chronicles' && <ChroniclesModal />}
          {modal === 'character' && <CharacterCreationModal />}
          {modal === 'help' && <HelpModal />}

          {game.activeDialogue && <DialogueModal game={game} />}
          {game.activeShopNpcId && <ShopModal game={game} />}
          {game.activeCraftOpen && <BlacksmithCraftModal game={game} />}
          {game.isDead && <DeathModal game={game} />}
          {game.floorCleared && <VictoryFloor1Modal game={game} />}
          {modal === 'leaderboard' && <LeaderboardModal />}
        </>
      )}
    </div>
  );
}
