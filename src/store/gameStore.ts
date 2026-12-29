import { create } from 'zustand';
import { createNewGame, dispatch, fireBowAt } from '../core/engine/engine.ts';
import { computeDerivedStats } from '../core/combat/stats.ts';
import {
  createEmptyChronicles,
  DEFAULT_APPEARANCE,
  eraseActiveRun,
  loadActiveRun,
  loadCharacterProfile,
  loadChronicles,
  mergeRunIntoChronicles,
  normalizeAppearance,
  saveActiveRun,
  saveCharacterProfile,
  saveChronicles,
} from '../core/narrative/chronicles.ts';
import {
  computeReachedFloor,
  DEFAULT_LEADERBOARD_NAME,
  isDefaultNickname,
  loadLeaderboard,
  normalizeLeaderboardName,
  saveLeaderboard,
  upsertLeaderboardEntry,
} from '../core/narrative/leaderboard.ts';
import type {
  CharacterAppearance,
  ChroniclesStats,
  DifficultyId,
  GameEvent,
  GameState,
  LeaderboardEntry,
  PlayerCommand,
} from '../core/types/index.ts';
import { soundEngine } from '../audio/soundEngine.ts';

export type ActiveModal = 'none' | 'inventory' | 'skills' | 'status' | 'community' | 'chronicles' | 'leaderboard' | 'character' | 'help';

const HIDE_GUIDE_KEY = 'labyrinth_skills_hide_start_guide_v1';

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
  leaderboard: LeaderboardEntry[];
  characterProfile: CharacterAppearance;
  hasSavedRun: boolean;
  savedRunDifficulty: DifficultyId | null;
  savedRunTurn: number;
  modal: ActiveModal;
  hideStartGuide: boolean;
  lastEvents: GameEvent[];
  versionTick: number;
  muted: boolean;
  targetingMode: { kind: 'fireball' | 'bow' | 'throw'; slotIndex?: number } | null;

  hydrate: () => Promise<void>;
  setCharacterProfile: (profile: CharacterAppearance) => Promise<void>;
  submitRunToLeaderboard: (rawName: string | null, persistToProfile?: boolean) => Promise<void>;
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
  leaderboard: [],
  characterProfile: { ...DEFAULT_APPEARANCE },
  hasSavedRun: false,
  savedRunDifficulty: null,
  savedRunTurn: 0,
  modal: 'none',
  hideStartGuide: readHideGuide(),
  lastEvents: [],
  versionTick: 0,
  muted: false,
  targetingMode: null,

  hydrate: async () => {
    const [chron, active, profile, lb] = await Promise.all([
      loadChronicles(),
      loadActiveRun(),
      loadCharacterProfile(),
      loadLeaderboard(),
    ]);
    set({
      chronicles: chron,
      leaderboard: lb,
      characterProfile: profile,
      hasSavedRun: !!active,
      savedRunDifficulty: active?.difficulty ?? null,
      savedRunTurn: active?.turn ?? 0,
    });
  },

  submitRunToLeaderboard: async (rawName, persistToProfile = false) => {
    const g = get().game;
    if (!g || g.leaderboardRecorded) return;
    const floor = computeReachedFloor(g);
    const finalName = rawName && rawName.trim() ? normalizeLeaderboardName(rawName) : DEFAULT_LEADERBOARD_NAME;
    const nextLb = upsertLeaderboardEntry(get().leaderboard, finalName, floor);

    g.leaderboardRecorded = true;
    g.player.name = finalName;
    g.player.appearance = { ...g.player.appearance, name: finalName };

    await saveLeaderboard(nextLb);
    let nextProf = get().characterProfile;
    if (persistToProfile && !isDefaultNickname(finalName)) {
      nextProf = normalizeAppearance({ ...nextProf, name: finalName });
      await saveCharacterProfile(nextProf);
    }
    if (!g.isDead) {
      void saveActiveRun(g);
    }
    set({
      leaderboard: nextLb,
      characterProfile: nextProf,
      game: g,
      versionTick: get().versionTick + 1,
    });
  },

  setCharacterProfile: async (profile) => {
    const clean = normalizeAppearance(profile);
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
    const cur = get().game;
    if (cur && (cur.isDead || cur.floorCleared) && !cur.leaderboardRecorded) {
      await get().submitRunToLeaderboard(null, false);
    }
    const chron = { ...get().chronicles, totalAttempts: get().chronicles.totalAttempts + 1 };
    const seed = 20200101 + chron.totalAttempts * 97;
    const game = createNewGame(difficulty, seed, chron.totalAttempts, get().characterProfile);
    const ldp = chron.lastDeathPos;
    if (ldp && ldp.floor === 1) {
      const dt = game.tiles[ldp.y]?.[ldp.x];
      if (dt && dt.walkable && !dt.noteText) {
        dt.noteTitle = 'След прошлой попытки';
        dt.noteText = `Здесь оборвалась попытка #${ldp.attempt}: ${ldp.cause}.`;
      }
    }
    await saveChronicles(chron);
    await saveActiveRun(game);
    soundEngine.startAmbient();
    soundEngine.setSector?.(game.currentSector);
    soundEngine.setDangerHeartbeat(false);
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
    active.player.appearance = normalizeAppearance(active.player.appearance);
    active.player.name = active.player.appearance.name;
    active.community.unreadCount = 0;
    soundEngine.startAmbient();
    soundEngine.setSector?.(active.currentSector);
    const ad = computeDerivedStats(active.player);
    soundEngine.setDangerHeartbeat(!active.isDead && (active.player.hp / Math.max(1, ad.maxHp) < 0.28 || active.player.pain >= 70));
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
    if (g && (g.isDead || g.floorCleared) && !g.leaderboardRecorded) {
      await get().submitRunToLeaderboard(null, false);
    }
    if (g && !g.isDead) {
      await saveActiveRun(g);
    } else if (g?.isDead) {
      await eraseActiveRun();
    }
    soundEngine.stopMusic?.();
    const [chron, active, lb] = await Promise.all([loadChronicles(), loadActiveRun(), loadLeaderboard()]);
    set({
      screen: 'title',
      modal: 'none',
      chronicles: chron,
      leaderboard: lb,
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
    const curDerived = computeDerivedStats(g.player);
    soundEngine.setDangerHeartbeat(!g.isDead && (g.player.hp / Math.max(1, curDerived.maxHp) < 0.28 || g.player.pain >= 70));

    // Update persistent Chronicles & Permadeath storage
    if ((g.isDead || g.floorCleared) && !g.runFinishedRecorded) {
      const updated = mergeRunIntoChronicles(get().chronicles, g);
      g.runFinishedRecorded = true;
      void saveChronicles(updated);
      let nextLb = get().leaderboard;
      if (!isDefaultNickname(g.player.name) && !g.leaderboardRecorded) {
        nextLb = upsertLeaderboardEntry(nextLb, g.player.name, computeReachedFloor(g));
        g.leaderboardRecorded = true;
        void saveLeaderboard(nextLb);
      }
      set({ chronicles: updated, leaderboard: nextLb });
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
