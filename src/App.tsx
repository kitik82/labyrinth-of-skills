import { useEffect, useRef, useState } from 'react';
import { stepRealtime, serializeRealtimeSnapshot } from './core/realtime/index.ts';
import { saveActiveRun } from './core/narrative/chronicles.ts';
import { RealtimeInputController } from './realtime/controller.ts';
import { assets } from './render/assets.ts';
import { RealtimeRenderer } from './render/realtimeRenderer.ts';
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<RealtimeRenderer>(new RealtimeRenderer());
  const controllerRef = useRef<RealtimeInputController | null>(null);
  const lastRtInstanceRef = useRef<typeof rtGame>(null);
  const [assetsReady, setAssetsReady] = useState(false);

  useEffect(() => {
    void hydrate();
    void assets.loadAll().then(() => setAssetsReady(true));
  }, [hydrate]);

  // Attach / detach real-time PC input controller when playing canvas mounts
  useEffect(() => {
    if (screen !== 'playing' || !canvasRef.current) {
      controllerRef.current?.detach();
      controllerRef.current = null;
      return;
    }
    const ctrl = new RealtimeInputController(canvasRef.current);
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
      rendererRef.current.reset();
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

  // 60 FPS Ravenswatch real-time simulation & render loop
  useEffect(() => {
    if (screen !== 'playing' || !assetsReady) return;
    let raf = 0;
    let last = performance.now();
    let lastHudTick = last;
    let lastAutosave = last;
    let wasPaused = true;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      const c = canvasRef.current;
      const st = useGameStore.getState();
      const curRt = st.rtGame;
      const ctrl = controllerRef.current;
      const renderer = rendererRef.current;

      if (c && curRt) {
        if (c.width !== window.innerWidth || c.height !== window.innerHeight) {
          c.width = window.innerWidth;
          c.height = window.innerHeight;
        }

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

        // Forward any events emitted by UI commands (e.g. clicking skill slot, resting, equipping)
        const pendingVfx = drainPendingRtVfx();
        if (pendingVfx.length > 0) {
          renderer.consumeEvents(pendingVfx);
        }

        if (!curPaused && ctrl) {
          const input = ctrl.sample((sx, sy) => renderer.screenToWorld(sx, sy));
          const events = stepRealtime(curRt, input, dt);
          if (events.length > 0) {
            st.processRtEvents(events);
            renderer.consumeEvents(events);
          }

          if (now - lastAutosave >= 6000 && !curRt.core.isDead && !curRt.core.floorCleared) {
            lastAutosave = now;
            void saveActiveRun(serializeRealtimeSnapshot(curRt));
          }
        }

        const ctx = c.getContext('2d');
        if (ctx) {
          const aim = ctrl?.getMouseScreen() ?? { x: c.width * 0.5, y: c.height * 0.5 };
          renderer.render(ctx, curRt, aim.x, aim.y, dt);
        }

        // Throttled 20 Hz HUD refresh for silky cooldown sweeps & HP/ST bars
        if (!curPaused && now - lastHudTick >= 50) {
          lastHudTick = now;
          st.bumpTick();
        }
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [screen, assetsReady]);

  // Global UI & pause hotkeys (Escape works everywhere)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const code = e.code;
      const k = e.key.toLowerCase();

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
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: paused ? 'default' : 'none',
        }}
      />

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
