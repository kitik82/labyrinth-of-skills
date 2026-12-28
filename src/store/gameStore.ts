import { create } from 'zustand';
import { createNewGame, dispatch, fireBowAt } from '../core/engine/engine.ts';
import {
  createEmptyChronicles,
  DEFAULT_APPEARANCE,
  eraseActiveRun,
  loadActiveRun,
  loadCharacterProfile,
  loadChronicles,
  mergeRunIntoChronicles,
  saveActiveRun,
  saveCharacterProfile,
  saveChronicles,
} from '../core/narrative/chronicles.ts';
import type {
  CharacterAppearance,
  ChroniclesStats,
  DifficultyId,
  GameEvent,
  GameState,
  PlayerCommand,
} from '../core/types/index.ts';
import { soundEngine } from '../audio/soundEngine.ts';
import { assets, type VisualStyle } from '../render/assets.ts';
import { clearHeroCaches } from '../render/heroSprite.ts';

export type ActiveModal = 'none' | 'inventory' | 'skills' | 'status' | 'community' | 'chronicles' | 'character' | 'help';

const HIDE_GUIDE_KEY = 'labyrinth_skills_hide_start_guide_v1';
const VISUAL_STYLE_KEY = 'labyrinth_skills_visual_style_v1';

function readVisualStyle(): VisualStyle {
  try {
    if (typeof localStorage === 'undefined') return 'dark-fantasy';
    const raw = localStorage.getItem(VISUAL_STYLE_KEY);
    if (raw === 'dark-fantasy' || raw === 'manhwa' || raw === 'pixel') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'dark-fantasy';
}

function writeVisualStyle(style: VisualStyle): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(VISUAL_STYLE_KEY, style);
  } catch {
    // Ignore storage errors
  }
}

function applyThemeAttr(style: VisualStyle): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = style;
  }
}

const initialStyle = readVisualStyle();
applyThemeAttr(initialStyle);
assets.theme = initialStyle;

function readHideGuide(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(HIDE_GUIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHideGuide(hide: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (hide) localStorage.setItem(HIDE_GUIDE_KEY, '1');
    else localStorage.removeItem(HIDE_GUIDE_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface GameStore {
  screen: 'title' | 'playing';
  game: GameState | null;
  chronicles: ChroniclesStats;
  characterProfile: CharacterAppearance;
  hasSavedRun: boolean;
  savedRunDifficulty: DifficultyId | null;
  savedRunTurn: number;
  modal: ActiveModal;
  hideStartGuide: boolean;
  lastEvents: GameEvent[];
  versionTick: number;
  muted: boolean;
  visualStyle: VisualStyle;
  targetingMode: { kind: 'fireball' | 'bow' | 'throw'; slotIndex?: number } | null;

  hydrate: () => Promise<void>;
  setVisualStyle: (style: VisualStyle) => Promise<void>;
  setCharacterProfile: (profile: CharacterAppearance) => Promise<void>;
  setHideStartGuide: (hide: boolean) => void;
  startNewRun: (difficulty: DifficultyId) => Promise<void>;
  continueSavedRun: () => Promise<void>;
  returnToTitle: () => Promise<void>;
  sendCommand: (cmd: PlayerCommand) => void;
  shootBow: (tx: number, ty: number) => void;
  setModal: (m: ActiveModal) => void;
  setTargetingMode: (t: GameStore['targetingMode']) => void;
  toggleMute: () => void;
  clearEvents: () => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  screen: 'title',
  game: null,
  chronicles: createEmptyChronicles(),
  characterProfile: { ...DEFAULT_APPEARANCE },
  hasSavedRun: false,
  savedRunDifficulty: null,
  savedRunTurn: 0,
  modal: 'none',
  hideStartGuide: readHideGuide(),
  lastEvents: [],
  versionTick: 0,
  muted: false,
  visualStyle: initialStyle,
  targetingMode: null,

  hydrate: async () => {
    applyThemeAttr(get().visualStyle);
    const [chron, active, profile] = await Promise.all([
      loadChronicles(),
      loadActiveRun(),
      loadCharacterProfile(),
    ]);
    set({
      chronicles: chron,
      characterProfile: profile,
      hasSavedRun: !!active,
      savedRunDifficulty: active?.difficulty ?? null,
      savedRunTurn: active?.turn ?? 0,
    });
  },

  setVisualStyle: async (style) => {
    writeVisualStyle(style);
    applyThemeAttr(style);
    set({ visualStyle: style });
    await assets.loadTheme(style);
    if (assets.theme === style) {
      clearHeroCaches();
      set({ versionTick: get().versionTick + 1 });
    }
  },

  setCharacterProfile: async (profile) => {
    const clean: CharacterAppearance = {
      ...profile,
      name: profile.name.trim() || DEFAULT_APPEARANCE.name,
    };
    await saveCharacterProfile(clean);
    const cur = get().game;
    if (cur) {
      cur.player.appearance = { ...clean };
      cur.player.name = clean.name;
      void saveActiveRun(cur);
      set({ characterProfile: clean, game: cur, versionTick: get().versionTick + 1 });
    } else {
      set({ characterProfile: clean });
    }
  },

  setHideStartGuide: (hide) => {
    writeHideGuide(hide);
    set({ hideStartGuide: hide });
  },

  startNewRun: async (difficulty) => {
    const chron = { ...get().chronicles, totalAttempts: get().chronicles.totalAttempts + 1 };
    const seed = 20200101 + chron.totalAttempts * 97;
    const game = createNewGame(difficulty, seed, chron.totalAttempts, get().characterProfile);
    await saveChronicles(chron);
    await saveActiveRun(game);
    soundEngine.startAmbient();
    soundEngine.setSector?.(game.currentSector);
    set({
      screen: 'playing',
      game,
      chronicles: chron,
      hasSavedRun: true,
      savedRunDifficulty: difficulty,
      savedRunTurn: 0,
      modal: get().hideStartGuide ? 'none' : 'help',
      targetingMode: null,
      versionTick: get().versionTick + 1,
    });
  },

  continueSavedRun: async () => {
    const active = await loadActiveRun();
    if (!active) return;
    if (!active.community.chatMessages) active.community.chatMessages = [];
    if (!active.player.equippedActiveSkills) active.player.equippedActiveSkills = [null, null, null];
    active.community.unreadCount = 0;
    soundEngine.startAmbient();
    soundEngine.setSector?.(active.currentSector);
    set({
      screen: 'playing',
      game: active,
      modal: 'none',
      targetingMode: null,
      versionTick: get().versionTick + 1,
    });
  },

  returnToTitle: async () => {
    const g = get().game;
    if (g && !g.isDead) {
      await saveActiveRun(g);
    } else if (g?.isDead) {
      await eraseActiveRun();
    }
    soundEngine.stopMusic?.();
    const [chron, active] = await Promise.all([loadChronicles(), loadActiveRun()]);
    set({
      screen: 'title',
      modal: 'none',
      chronicles: chron,
      hasSavedRun: !!active,
      savedRunDifficulty: active?.difficulty ?? null,
      savedRunTurn: active?.turn ?? 0,
    });
  },

  sendCommand: (cmd) => {
    const g = get().game;
    if (!g) return;
    const prevSector = g.currentSector;
    const res = dispatch(g, cmd);
    for (const ev of res.events) {
      if (ev.sfx) soundEngine.play(ev.sfx);
    }
    if (g.currentSector !== prevSector) {
      soundEngine.setSector?.(g.currentSector);
    }

    // Update persistent Chronicles & Permadeath storage
    if ((g.isDead || g.floorCleared) && !g.runFinishedRecorded) {
      const updated = mergeRunIntoChronicles(get().chronicles, g);
      g.runFinishedRecorded = true;
      void saveChronicles(updated);
      set({ chronicles: updated });
      if (g.isDead) {
        void eraseActiveRun();
        set({ hasSavedRun: false });
      } else {
        void saveActiveRun(g);
      }
    } else if (g.turn % 1 === 0) {
      void saveActiveRun(g);
    }

    set((s) => ({
      game: g,
      lastEvents: [...s.lastEvents, ...res.events],
      versionTick: s.versionTick + 1,
      targetingMode: null,
    }));
  },

  shootBow: (tx, ty) => {
    const g = get().game;
    if (!g) return;
    const res = fireBowAt(g, tx, ty);
    for (const ev of res.events) {
      if (ev.sfx) soundEngine.play(ev.sfx);
    }
    void saveActiveRun(g);
    set((s) => ({
      game: g,
      lastEvents: [...s.lastEvents, ...res.events],
      versionTick: s.versionTick + 1,
      targetingMode: null,
    }));
  },

  setModal: (m) => {
    if (m === 'community' && get().game) {
      get().sendCommand({ type: 'MARK_COMMUNITY_READ' });
    }
    set({ modal: m });
  },

  setTargetingMode: (t) => set({ targetingMode: t }),

  toggleMute: () => {
    const next = !get().muted;
    soundEngine.setMuted(next);
    set({ muted: next });
  },

  clearEvents: () => set({ lastEvents: [] }),
}));
