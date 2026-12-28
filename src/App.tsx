import { useEffect, useRef, useState } from 'react';
import { isSkillUnlocked } from './core/combat/stats.ts';
import { assets } from './render/assets.ts';
import { GameRenderer } from './render/renderer.ts';
import { useGameStore } from './store/gameStore.ts';
import { BodyHud, CombatLogPanel, HotbarDock, MinimapPanel, SystemToasts } from './ui/HudPanels.tsx';
import {
  ChroniclesModal,
  CommunityModal,
  DeathModal,
  DialogueModal,
  HelpModal,
  InventoryModal,
  ShopModal,
  SkillsModal,
  StatusModal,
  VictoryFloor1Modal,
} from './ui/Modals.tsx';
import { TitleScreen } from './ui/TitleScreen.tsx';
import { CharacterCreationModal } from './ui/CharacterCreationModal.tsx';
import { StyleSwitcher } from './ui/StyleSwitcher.tsx';

export default function App() {
  const {
    screen,
    game,
    modal,
    visualStyle,
    lastEvents,
    targetingMode,
    hydrate,
    sendCommand,
    shootBow,
    setModal,
    setTargetingMode,
    clearEvents,
  } = useGameStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GameRenderer>(new GameRenderer());
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const lastMoveTimeRef = useRef<number>(0);
  const [assetsReady, setAssetsReady] = useState(false);

  useEffect(() => {
    void hydrate();
    void assets.loadTheme(useGameStore.getState().visualStyle).then(() => setAssetsReady(true));
  }, [hydrate]);

  useEffect(() => {
    document.documentElement.dataset.theme = visualStyle;
  }, [visualStyle]);

  useEffect(() => {
    if (lastEvents.length > 0) {
      rendererRef.current.consumeEvents(lastEvents);
      clearEvents();
    }
  }, [lastEvents, clearEvents]);

  // Animation / render loop
  useEffect(() => {
    if (screen !== 'playing' || !assetsReady) return;
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const c = canvasRef.current;
      const curGame = useGameStore.getState().game;
      if (c && curGame) {
        if (c.width !== window.innerWidth || c.height !== window.innerHeight) {
          c.width = window.innerWidth;
          c.height = window.innerHeight;
        }
        const ctx = c.getContext('2d');
        if (ctx) {
          rendererRef.current.render(ctx, curGame, hoverRef.current, dt);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [screen, assetsReady]);

  // Keyboard controls
  useEffect(() => {
    if (screen !== 'playing') return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        if (targetingMode) setTargetingMode(null);
        else if (modal !== 'none') setModal('none');
        else if (game?.activeDialogue) sendCommand({ type: 'CLOSE_DIALOGUE' });
        else if (game?.activeShopNpcId) sendCommand({ type: 'CLOSE_SHOP' });
        return;
      }

      if (e.key === 'Enter' && modal === 'help') {
        setModal('none');
        return;
      }

      // Guard all hotkeys while typing inside an input/textarea (e.g. empty chat, character name)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (k === 'i' || k === 'ш') {
        setModal(modal === 'inventory' ? 'none' : 'inventory');
        return;
      }
      if (k === 'k' || k === 'л') {
        setModal(modal === 'skills' ? 'none' : 'skills');
        return;
      }
      if (k === 'c' || k === 'с') {
        setModal(modal === 'status' ? 'none' : 'status');
        return;
      }
      if (k === 'n' || k === 'т') {
        setModal(modal === 'community' ? 'none' : 'community');
        return;
      }
      if (k === 'h' || k === 'р') {
        setModal(modal === 'help' ? 'none' : 'help');
        return;
      }

      if (modal !== 'none' || game?.activeDialogue || game?.activeShopNpcId || game?.isDead) return;

      // Active skill hotkeys [1]–[3] from the 3-slot quick bar
      if (/^[1-3]$/.test(e.key) && game) {
        const idx = Number(e.key) - 1;
        const slots = game.player.equippedActiveSkills ?? [null, null, null];
        const skillId = slots[idx];
        if (skillId && isSkillUnlocked(game.player, skillId)) {
          e.preventDefault();
          if (skillId === 'fireball') {
            setTargetingMode(targetingMode?.kind === 'fireball' ? null : { kind: 'fireball' });
          } else {
            sendCommand({ type: 'USE_SKILL', skillId });
          }
        } else {
          setModal('skills');
        }
        return;
      }

      const tryMove = (dx: number, dy: number) => {
        const now = performance.now();
        const minGap = e.repeat ? 230 : 140;
        if (now - lastMoveTimeRef.current < minGap) return;
        lastMoveTimeRef.current = now;
        sendCommand({ type: 'MOVE_OR_ATTACK', dx, dy });
      };

      if (k === 'w' || k === 'ц' || e.key === 'ArrowUp') {
        e.preventDefault();
        tryMove(0, -1);
      } else if (k === 's' || k === 'ы' || e.key === 'ArrowDown') {
        e.preventDefault();
        tryMove(0, 1);
      } else if (k === 'a' || k === 'ф' || e.key === 'ArrowLeft') {
        e.preventDefault();
        tryMove(-1, 0);
      } else if (k === 'd' || k === 'в' || e.key === 'ArrowRight') {
        e.preventDefault();
        tryMove(1, 0);
      } else if (k === 'f' || k === 'а') {
        sendCommand({ type: 'OBSERVE' });
      } else if (k === 'b' || k === 'и') {
        sendCommand({ type: 'BLOCK' });
      } else if (k === 'e' || k === 'у') {
        sendCommand({ type: 'INTERACT' });
      } else if (k === 'q' || k === 'й') {
        sendCommand({ type: 'SWAP_WEAPON' });
      } else if (e.key === ' ') {
        e.preventDefault();
        sendCommand({ type: 'WAIT' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, modal, game, targetingMode, sendCommand, setModal, setTargetingMode]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c || !game || modal !== 'none' || game.activeDialogue || game.activeShopNpcId) return;
    const t = rendererRef.current.screenToTile(c, e.clientX, e.clientY);
    if (targetingMode) {
      if (targetingMode.kind === 'fireball') {
        sendCommand({ type: 'USE_SKILL', skillId: 'fireball', targetX: t.x, targetY: t.y });
      } else if (targetingMode.kind === 'bow') {
        shootBow(t.x, t.y);
      } else if (targetingMode.kind === 'throw' && targetingMode.slotIndex !== undefined) {
        sendCommand({ type: 'USE_ITEM', slotIndex: targetingMode.slotIndex, targetX: t.x, targetY: t.y });
      }
      return;
    }

    const dx = t.x - game.player.x;
    const dy = t.y - game.player.y;
    if (Math.abs(dx) + Math.abs(dy) === 0) {
      sendCommand({ type: 'INTERACT', x: t.x, y: t.y });
      return;
    }
    const now = performance.now();
    if (now - lastMoveTimeRef.current < 165) return;
    lastMoveTimeRef.current = now;
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      sendCommand({ type: 'MOVE_OR_ATTACK', dx, dy });
    } else if (Math.abs(dx) >= Math.abs(dy)) {
      sendCommand({ type: 'MOVE_OR_ATTACK', dx: Math.sign(dx), dy: 0 });
    } else {
      sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: Math.sign(dy) });
    }
  };

  if (screen === 'title') {
    return (
      <>
        <TitleScreen />
        <StyleSwitcher placement="title" />
        {modal === 'chronicles' && <ChroniclesModal />}
        {modal === 'character' && <CharacterCreationModal />}
      </>
    );
  }

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden', background: 'var(--void)' }}>
      <canvas
        ref={canvasRef}
        onClick={onCanvasClick}
        onMouseMove={(e) => {
          if (canvasRef.current) hoverRef.current = rendererRef.current.screenToTile(canvasRef.current, e.clientX, e.clientY);
        }}
        style={{ width: '100%', height: '100%', display: 'block', cursor: targetingMode ? 'crosshair' : 'pointer' }}
      />

      {game && (
        <>
          <BodyHud game={game} />
          <MinimapPanel game={game} />
          <SystemToasts game={game} />
          <HotbarDock game={game} />
          <CombatLogPanel game={game} />

          {modal === 'inventory' && <InventoryModal game={game} />}
          {modal === 'skills' && <SkillsModal game={game} />}
          {modal === 'status' && <StatusModal game={game} />}
          {modal === 'community' && <CommunityModal game={game} />}
          {modal === 'chronicles' && <ChroniclesModal />}
          {modal === 'character' && <CharacterCreationModal />}
          {modal === 'help' && <HelpModal />}

          {game.activeDialogue && <DialogueModal game={game} />}
          {game.activeShopNpcId && <ShopModal game={game} />}
          {game.isDead && <DeathModal game={game} />}
          {game.floorCleared && <VictoryFloor1Modal game={game} />}
        </>
      )}

      <StyleSwitcher placement="game" />
    </div>
  );
}
