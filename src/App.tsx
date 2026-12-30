import { useEffect, useRef, useState } from 'react';
import { getActiveWeaponSkillId, isSkillUnlocked } from './core/combat/stats.ts';
import { STATUS_LABELS } from './core/combat/statuses.ts';
import { isMonsterHiddenFromPlayer } from './core/world/grid.ts';
import { MONSTERS } from './content/monsters.ts';
import { SKILLS } from './content/skills.ts';
import { findPlayerPath, traceLineOfSight, type Point } from './core/world/pathfinding.ts';
import type { MonsterEntity } from './core/types/index.ts';
import { assets } from './render/assets.ts';
import { GameRenderer } from './render/renderer.ts';
import { useGameStore } from './store/gameStore.ts';
import { BodyHud, CombatLogPanel, HotbarDock, MinimapPanel, MobileTouchControls, SystemToasts } from './ui/HudPanels.tsx';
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

export default function App() {
  const {
    screen,
    game,
    modal,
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
  const autoWalkTimerRef = useRef<number | null>(null);
  const autoWalkPathRef = useRef<Point[]>([]);
  const lastMoveTimeRef = useRef<number>(0);
  const [assetsReady, setAssetsReady] = useState(false);
  const [hoveredMonster, setHoveredMonster] = useState<MonsterEntity | null>(null);
  const [hoveredProp, setHoveredProp] = useState<{ title: string; hp?: number; maxHp?: number; desc: string; color: string } | null>(null);
  const [touchOverride, setTouchOverride] = useState<boolean | null>(null);
  const [autoTouch, setAutoTouch] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 900px)').matches || window.matchMedia('(pointer: coarse)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mqWidth = window.matchMedia('(max-width: 900px)');
    const mqCoarse = window.matchMedia('(pointer: coarse)');
    const update = () => setAutoTouch(mqWidth.matches || mqCoarse.matches);
    update();
    mqWidth.addEventListener?.('change', update);
    mqCoarse.addEventListener?.('change', update);
    return () => {
      mqWidth.removeEventListener?.('change', update);
      mqCoarse.removeEventListener?.('change', update);
    };
  }, []);

  const touchControlsEnabled = touchOverride ?? autoTouch;
  const toggleTouchControls = () => setTouchOverride((prev) => !(prev ?? autoTouch));

  const stopAutoWalk = () => {
    autoWalkPathRef.current = [];
    if (autoWalkTimerRef.current !== null) {
      window.clearTimeout(autoWalkTimerRef.current);
      autoWalkTimerRef.current = null;
    }
  };

  useEffect(() => () => stopAutoWalk(), []);

  useEffect(() => {
    if (modal !== 'none' || game?.activeDialogue || game?.activeShopNpcId || game?.isDead) {
      stopAutoWalk();
    }
  }, [modal, game?.activeDialogue, game?.activeShopNpcId, game?.isDead]);

  useEffect(() => {
    void hydrate();
    void assets.loadAll().then(() => setAssetsReady(true));
  }, [hydrate]);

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
          const ht = hoverRef.current;
          const curTarget = useGameStore.getState().targetingMode;
          const curModal = useGameStore.getState().modal;
          let preview: { path?: Point[]; los?: { points: Point[]; blockedAt: Point | null } } | undefined;
          if (ht && curModal === 'none' && !curGame.activeDialogue && !curGame.activeShopNpcId && !curGame.activeCraftOpen && !curGame.floorCleared && !curGame.isDead) {
            if (curTarget) {
              preview = { los: traceLineOfSight(curGame, curGame.player.x, curGame.player.y, ht.x, ht.y) };
            } else if (Math.abs(ht.x - curGame.player.x) + Math.abs(ht.y - curGame.player.y) > 1) {
              const path = findPlayerPath(curGame, ht.x, ht.y, 40);
              if (path.length > 0) preview = { path };
            }
          }
          rendererRef.current.render(ctx, curGame, ht, dt, preview);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [screen, assetsReady]);

  // Keyboard controls (Escape works on Title Screen too!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        stopAutoWalk();
        if (targetingMode) setTargetingMode(null);
        else if (modal !== 'none') setModal('none');
        else if (screen === 'playing' && game?.activeDialogue) sendCommand({ type: 'CLOSE_DIALOGUE' });
        else if (screen === 'playing' && game?.activeShopNpcId) sendCommand({ type: 'CLOSE_SHOP' });
        else if (screen === 'playing' && game?.activeCraftOpen) sendCommand({ type: 'CLOSE_CRAFT' });
        return;
      }

      if (screen !== 'playing') return;

      if (e.key === 'Enter' && modal === 'help') {
        setModal('none');
        return;
      }

      // Guard all hotkeys while typing inside an input/textarea (e.g. empty chat, character name)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const overlayBlocking = Boolean(
        game?.activeDialogue || game?.activeShopNpcId || game?.activeCraftOpen || game?.isDead || game?.floorCleared
      );
      if (overlayBlocking) return;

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
      if (k === 'l' || k === 'д') {
        setModal(modal === 'leaderboard' ? 'none' : 'leaderboard');
        return;
      }

      if (modal !== 'none') return;

      // Active skill hotkeys [1]–[3] from the 3-slot quick bar
      if (/^[1-3]$/.test(e.key) && game) {
        const idx = Number(e.key) - 1;
        const slots = game.player.equippedActiveSkills ?? [null, null, null];
        const skillId = slots[idx];
        if (skillId && isSkillUnlocked(game.player, skillId)) {
          e.preventDefault();
          if (skillId === 'fireball' || skillId === 'tactical_step') {
            const sk = game.player.skills[skillId];
            const skDef = SKILLS[skillId];
            const stamCost = skDef && skDef.staminaCost > 0
              ? (isSkillUnlocked(game.player, 'sustained_combat') ? Math.max(1, Math.round(skDef.staminaCost * 0.65)) : skDef.staminaCost)
              : 0;
            if ((sk?.cooldown ?? 0) > 0 || (skDef && game.player.mp < skDef.manaCost) || (stamCost > 0 && game.player.stamina < stamCost)) {
              sendCommand({ type: 'USE_SKILL', skillId });
            } else {
              setTargetingMode(targetingMode?.kind === skillId ? null : { kind: skillId });
            }
          } else {
            sendCommand({ type: 'USE_SKILL', skillId });
          }
        } else {
          setModal('skills');
        }
        return;
      }

      const tryMove = (dx: number, dy: number) => {
        stopAutoWalk();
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
        stopAutoWalk();
        sendCommand({ type: 'OBSERVE' });
      } else if (k === 'b' || k === 'и') {
        stopAutoWalk();
        sendCommand({ type: 'BLOCK' });
      } else if (k === 'e' || k === 'у') {
        stopAutoWalk();
        sendCommand({ type: 'INTERACT' });
      } else if (k === 'q' || k === 'й') {
        stopAutoWalk();
        sendCommand({ type: 'SWAP_WEAPON' });
      } else if ((k === 'r' || k === 'к') && game) {
        const wSkillId = getActiveWeaponSkillId(game.player);
        if (wSkillId) {
          e.preventDefault();
          stopAutoWalk();
          const sk = game.player.skills[wSkillId];
          const wDef = SKILLS[wSkillId];
          const wStam = wDef && wDef.staminaCost > 0
            ? (isSkillUnlocked(game.player, 'sustained_combat') ? Math.max(1, Math.round(wDef.staminaCost * 0.65)) : wDef.staminaCost)
            : 0;
          if ((sk?.cooldown ?? 0) > 0 || (wDef && game.player.mp < wDef.manaCost) || (wStam > 0 && game.player.stamina < wStam)) {
            sendCommand({ type: 'USE_WEAPON_SKILL' });
          } else {
            setTargetingMode(
              targetingMode?.kind === 'weapon_skill' && targetingMode.skillId === wSkillId
                ? null
                : { kind: 'weapon_skill', skillId: wSkillId }
            );
          }
        }
      } else if (e.key === ' ') {
        e.preventDefault();
        stopAutoWalk();
        sendCommand({ type: 'WAIT' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, modal, game, targetingMode, sendCommand, setModal, setTargetingMode]);

  const stepAutoWalk = (prevHp: number) => {
    const st = useGameStore.getState();
    const g = st.game;
    if (!g || g.isDead || g.floorCleared || st.modal !== 'none' || g.activeDialogue || g.activeShopNpcId || g.activeCraftOpen) {
      stopAutoWalk();
      return;
    }
    const next = autoWalkPathRef.current.shift();
    if (!next) {
      stopAutoWalk();
      return;
    }
    if (g.player.hp < prevHp || g.player.stamina < 5) {
      stopAutoWalk();
      return;
    }
    const dx = next.x - g.player.x;
    const dy = next.y - g.player.y;
    if (Math.abs(dx) + Math.abs(dy) !== 1) {
      stopAutoWalk();
      return;
    }
    const hpBefore = g.player.hp;
    sendCommand({ type: 'MOVE_OR_ATTACK', dx, dy });

    // Smart stop on hostile monster entering sight, new loot, or note!
    const after = useGameStore.getState().game;
    if (!after || after.isDead) {
      stopAutoWalk();
      return;
    }
    const seesHostile = after.monsters.some(
      (m) => m.alive && !m.isDummy && !m.isNpcSpar && !isMonsterHiddenFromPlayer(m) && after.tiles[m.y]?.[m.x]?.fog === 2
    );
    const onLoot = after.lootDrops.some((d) => d.x === after.player.x && d.y === after.player.y);
    const onNote = Boolean(after.tiles[after.player.y]?.[after.player.x]?.noteText);
    if (seesHostile || onLoot || onNote || after.player.hp < hpBefore || autoWalkPathRef.current.length === 0) {
      stopAutoWalk();
      return;
    }
    autoWalkTimerRef.current = window.setTimeout(() => stepAutoWalk(hpBefore), 155);
  };

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    stopAutoWalk();
    const c = canvasRef.current;
    if (!c || !game || game.isDead || game.floorCleared || modal !== 'none' || game.activeDialogue || game.activeShopNpcId || game.activeCraftOpen) return;
    const t = rendererRef.current.screenToTile(c, e.clientX, e.clientY);
    if (targetingMode) {
      if (targetingMode.kind === 'fireball') {
        sendCommand({ type: 'USE_SKILL', skillId: 'fireball', targetX: t.x, targetY: t.y });
      } else if (targetingMode.kind === 'tactical_step') {
        sendCommand({ type: 'USE_SKILL', skillId: 'tactical_step', targetX: t.x, targetY: t.y });
      } else if (targetingMode.kind === 'weapon_skill') {
        sendCommand({ type: 'USE_WEAPON_SKILL', targetX: t.x, targetY: t.y });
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
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      const now = performance.now();
      if (now - lastMoveTimeRef.current < 165) return;
      lastMoveTimeRef.current = now;
      sendCommand({ type: 'MOVE_OR_ATTACK', dx, dy });
      return;
    }
    const path = findPlayerPath(game, t.x, t.y, 40);
    if (path.length > 0) {
      autoWalkPathRef.current = path;
      stepAutoWalk(game.player.hp);
    } else {
      const now = performance.now();
      if (now - lastMoveTimeRef.current < 165) return;
      lastMoveTimeRef.current = now;
      if (Math.abs(dx) >= Math.abs(dy)) sendCommand({ type: 'MOVE_OR_ATTACK', dx: Math.sign(dx), dy: 0 });
      else sendCommand({ type: 'MOVE_OR_ATTACK', dx: 0, dy: Math.sign(dy) });
    }
  };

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

  const showTouchControls = Boolean(
    touchControlsEnabled &&
      game &&
      modal === 'none' &&
      !game.activeDialogue &&
      !game.activeShopNpcId &&
      !game.activeCraftOpen &&
      !game.isDead
  );

  return (
    <div
      className={showTouchControls ? 'touch-controls-active' : undefined}
      style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden', background: '#0b0a0e' }}
    >
      <canvas
        ref={canvasRef}
        onClick={onCanvasClick}
        onMouseMove={(e) => {
          if (canvasRef.current && game) {
            const ht = rendererRef.current.screenToTile(canvasRef.current, e.clientX, e.clientY);
            hoverRef.current = ht;
            const tile = game.tiles[ht.y]?.[ht.x];
            const m =
              tile?.fog === 2
                ? game.monsters.find(
                    (mm) => mm.alive && !isMonsterHiddenFromPlayer(mm) && mm.x === ht.x && mm.y === ht.y
                  ) ?? null
                : null;
            setHoveredMonster((prev) =>
              prev?.id === m?.id &&
              prev?.hp === m?.hp &&
              prev?.patternRead === m?.patternRead &&
              prev?.statuses.length === m?.statuses.length
                ? prev
                : m
            );
            if (!m && tile?.fog === 2) {
              if (tile.kind === 'war_banner') {
                setHoveredProp({
                  title: 'Боевое знамя',
                  hp: tile.hp ?? 30,
                  maxHp: 30,
                  desc: 'Усиливает врагов рядом (+3 урона). Ударьте или сожгите.',
                  color: '#ff8a82',
                });
              } else if (tile.kind === 'dread_totem') {
                setHoveredProp({
                  title: 'Тотем ужаса',
                  hp: tile.hp ?? 30,
                  maxHp: 30,
                  desc: 'Бьёт по разуму каждые 3 хода. Разбейте ударом или огнём.',
                  color: '#c9a0ff',
                });
              } else if (tile.kind === 'goblin_barricade') {
                setHoveredProp({
                  title: 'Баррикада',
                  hp: tile.hp ?? 2,
                  maxHp: 2,
                  desc: 'Преграждает проход. Разбейте или подожгите.',
                  color: '#f5cc53',
                });
              } else if (tile.kind === 'altar_balthazar') {
                setHoveredProp({
                  title: 'Алтарь Бальтазара',
                  desc: 'Алтарь Бога Победы. Нажмите [E], чтобы принять испытание волн.',
                  color: '#ffd066',
                });
              } else if (tile.kind === 'ember_bed') {
                setHoveredProp({
                  title: 'Тлеющие угли',
                  desc: 'Раскалённая земля: наносит ожог. Выгодно отбрасывать сюда врагов!',
                  color: '#ff9642',
                });
              } else if (tile.kind === 'choking_ash') {
                setHoveredProp({
                  title: 'Удушливый пепел',
                  desc: 'Режет обзор, точность и выносливость. Активная [Задержка дыхания] даёт иммунитет.',
                  color: '#c9bfb2',
                });
              } else if (tile.kind === 'brazier_unlit') {
                setHoveredProp({
                  title: 'Потухший очаг',
                  desc: 'Нажмите [E], чтобы зажечь жаровню.',
                  color: '#f5cc53',
                });
              } else if (tile.kind === 'lever_off') {
                setHoveredProp({
                  title: 'Рычаг механизма',
                  desc: 'Нажмите [E], чтобы перевести рычаг и открыть запертую решётку.',
                  color: '#8cf2e8',
                });
              } else if (tile.kind === 'anvil') {
                setHoveredProp({
                  title: 'Наковальня',
                  desc: 'Нажмите [E], чтобы ковать снаряжение (нужен спасённый Кузнец).',
                  color: '#d4932a',
                });
              } else if (tile.kind === 'stele') {
                setHoveredProp({
                  title: tile.noteTitle ?? 'Древняя стела',
                  desc: 'Нажмите [E], чтобы прочитать надпись.',
                  color: '#d8ccb8',
                });
              } else if (tile.kind === 'war_drum') {
                setHoveredProp({
                  title: 'Осадный барабан',
                  hp: tile.hp ?? 30,
                  maxHp: 30,
                  desc: 'Даёт оркам рядом +3 АТК и стойкость. Разбейте, чтобы сбить строй!',
                  color: '#f5b853',
                });
              } else if (tile.kind === 'blood_brazier') {
                setHoveredProp({
                  title: 'Кровавая жаровня',
                  hp: tile.hp ?? 30,
                  maxHp: 30,
                  desc: 'Питает Вождя (+4 АТК) и давит на разум. Разрушьте, чтобы сорвать обряд!',
                  color: '#ff6e7a',
                });
              } else if (tile.kind === 'smoke_cloud') {
                setHoveredProp({
                  title: 'Дымовая завеса',
                  desc: 'Скрывает от метателей и лучников — ломает линию видимости.',
                  color: '#a8aeb8',
                });
              } else if (tile.kind === 'plague_pool') {
                setHoveredProp({
                  title: 'Кровавая чумная лужа',
                  desc: 'Отравляет и наносит урон. [Сопротивление болезням] ослабляет действие.',
                  color: '#a4c45c',
                });
              } else {
                setHoveredProp(null);
              }
            } else {
              setHoveredProp(null);
            }
          }
        }}
        onMouseLeave={() => {
          hoverRef.current = null;
          setHoveredMonster(null);
          setHoveredProp(null);
        }}
        style={{ width: '100%', height: '100%', display: 'block', cursor: targetingMode ? 'crosshair' : 'pointer' }}
      />

      {hoveredMonster && modal === 'none' && game && !game.activeDialogue && !game.activeShopNpcId && !game.activeCraftOpen && !game.floorCleared && (
        <div
          className="panel-stone font-ui"
          data-testid="enemy-hover-card"
          style={{
            position: 'absolute',
            top: game.monsters.some((mm) => mm.alive && mm.isBoss && game.tiles[mm.y]?.[mm.x]?.fog === 2) ? 124 : 10,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 14px',
            minWidth: 220,
            zIndex: 25,
            pointerEvents: 'none',
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <strong style={{ color: hoveredMonster.isBoss ? '#ff8a82' : '#f7d469', fontSize: 13 }}>
              {hoveredMonster.name}
            </strong>
            <span style={{ color: '#e6dac2', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {hoveredMonster.hp}/{hoveredMonster.maxHp} HP
            </span>
          </div>
          <div style={{ height: 5, background: '#14121a', borderRadius: 2, overflow: 'hidden', margin: '5px 0' }}>
            <div
              style={{
                height: '100%',
                width: `${Math.max(0, Math.min(100, (hoveredMonster.hp / Math.max(1, hoveredMonster.maxHp)) * 100))}%`,
                background: hoveredMonster.isBoss ? '#eb3b49' : '#c9444c',
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 10, color: '#cbbba0', flexWrap: 'wrap' }}>
            <span>АТК {MONSTERS[hoveredMonster.defId]?.attack ?? 0}</span>
            <span>ЗАЩ {MONSTERS[hoveredMonster.defId]?.defense ?? 0}</span>
            {!hoveredMonster.isDummy && (
              <span style={{ color: '#84f0e6' }}>Изучено {hoveredMonster.patternRead}%</span>
            )}
          </div>
          {hoveredMonster.statuses.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4, fontSize: 11 }}>
              {hoveredMonster.statuses.map((s) => {
                const meta = STATUS_LABELS[s.id];
                return (
                  <span key={s.id} style={{ color: meta?.color ?? '#f7d469', fontWeight: 600 }}>
                    {meta?.name ?? s.id} ({s.turns})
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {hoveredProp && !hoveredMonster && modal === 'none' && game && !game.activeDialogue && !game.activeShopNpcId && !game.activeCraftOpen && !game.floorCleared && (
        <div
          className="panel-stone font-ui"
          data-testid="prop-hover-card"
          style={{
            position: 'absolute',
            top: game.monsters.some((mm) => mm.alive && mm.isBoss && game.tiles[mm.y]?.[mm.x]?.fog === 2) ? 124 : 10,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '7px 13px',
            minWidth: 220,
            maxWidth: 320,
            zIndex: 25,
            pointerEvents: 'none',
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <strong style={{ color: hoveredProp.color, fontSize: 13 }}>{hoveredProp.title}</strong>
            {hoveredProp.hp !== undefined && hoveredProp.maxHp !== undefined && (
              <span style={{ color: '#e6dac2', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {hoveredProp.hp}/{hoveredProp.maxHp}
              </span>
            )}
          </div>
          <div style={{ color: '#cbbba0', fontSize: 11.5, marginTop: 3 }}>{hoveredProp.desc}</div>
        </div>
      )}

      {game && (
        <>
          <BodyHud game={game} />
          <MinimapPanel
            game={game}
            touchControlsEnabled={touchControlsEnabled}
            onToggleTouchControls={toggleTouchControls}
          />
          <SystemToasts game={game} />
          <HotbarDock game={game} />
          <CombatLogPanel game={game} />
          {showTouchControls && <MobileTouchControls game={game} />}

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
