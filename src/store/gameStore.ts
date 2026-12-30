import { create } from 'zustand';
import {
  cloneGameState,
  createNewGame,
  dispatch,
  fireBowAt,
  prepareRewoundFloorState,
  TEMP_REWIND_ON_DEATH,
} from '../core/engine/engine.ts';
import { computeDerivedStats } from '../core/combat/stats.ts';
import {
  createEmptyChronicles,
  DEFAULT_APPEARANCE,
  eraseActiveRun,
  eraseFloorEntrySnapshot,
  loadActiveRun,
  loadCharacterProfile,
  loadChronicles,
  loadFloorEntrySnapshot,
  mergeRunIntoChronicles,
  normalizeAppearance,
  saveActiveRun,
  saveCharacterProfile,
  saveChronicles,
  saveFloorEntrySnapshot,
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
import {
  fetchRemoteChat,
  fetchRemoteLeaderboard,
  isOnlineApiConfigured,
  mergeChatMessage,
  sendRemoteChat,
  submitRemoteLeaderboardEntry,
} from '../core/narrative/onlineApi.ts';
import type {
  CharacterAppearance,
  ChatMessage,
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
  floorEntrySnapshot: GameState | null;
  chronicles: ChroniclesStats;
  leaderboard: LeaderboardEntry[];
  leaderboardStatus: 'local' | 'loading' | 'online' | 'offline';
  onlineChatMessages: ChatMessage[];
  onlineChatStatus: 'local' | 'connecting' | 'online' | 'offline';
  characterProfile: CharacterAppearance;
  hasSavedRun: boolean;
  savedRunDifficulty: DifficultyId | null;
  savedRunTurn: number;
  modal: ActiveModal;
  hideStartGuide: boolean;
  lastEvents: GameEvent[];
  versionTick: number;
  muted: boolean;
  targetingMode: { kind: 'fireball' | 'bow' | 'throw' | 'weapon_skill' | 'tactical_step'; slotIndex?: number; skillId?: string } | null;

  hydrate: () => Promise<void>;
  refreshLeaderboard: () => Promise<void>;
  loadOnlineChat: () => Promise<void>;
  sendOnlineChat: (text: string) => Promise<{ ok: boolean; error?: string }>;
  setOnlineChatHistory: (msgs: ChatMessage[]) => void;
  appendOnlineChatMessage: (msg: ChatMessage) => void;
  setOnlineChatStatus: (status: 'local' | 'connecting' | 'online' | 'offline') => void;
  setCharacterProfile: (profile: CharacterAppearance) => Promise<void>;
  submitRunToLeaderboard: (rawName: string | null, persistToProfile?: boolean) => Promise<void>;
  setHideStartGuide: (hide: boolean) => void;
  startNewRun: (difficulty: DifficultyId) => Promise<void>;
  continueSavedRun: () => Promise<void>;
  rewindToFloorStart: () => Promise<void>;
  returnToTitle: () => Promise<void>;
  sendCommand: (cmd: PlayerCommand) => void;
  shootBow: (tx: number, ty: number) => void;
  setModal: (m: ActiveModal) => void;
  setTargetingMode: (t: GameStore['targetingMode']) => void;
  toggleMute: () => void;
  clearEvents: () => void;
}

function finalizeStoreTurn(
  g: GameState,
  prevSector: GameState['currentSector'],
  prevFloor: number,
  res: { state: GameState; events: GameEvent[] },
  get: () => GameStore,
  set: (partial: Partial<GameStore> | ((s: GameStore) => Partial<GameStore>)) => void
): void {
  for (const ev of res.events) {
    if (ev.sfx) soundEngine.play(ev.sfx);
  }
  if (g.currentSector !== prevSector) {
    soundEngine.setSector?.(g.currentSector);
  }
  if (g.floor !== prevFloor && !g.isDead) {
    const nextSnap = cloneGameState(g);
    void saveFloorEntrySnapshot(nextSnap);
    set({ floorEntrySnapshot: nextSnap });
  }
  const curDerived = computeDerivedStats(g.player);
  soundEngine.setDangerHeartbeat(
    !g.isDead && (g.player.hp / Math.max(1, curDerived.maxHp) < 0.28 || g.player.pain >= 70)
  );

  // Update persistent Chronicles & Permadeath / temporary floor-rewind storage
  if ((g.isDead || g.floorCleared) && !g.runFinishedRecorded) {
    const updated = mergeRunIntoChronicles(get().chronicles, g);
    g.runFinishedRecorded = true;
    void saveChronicles(updated);
    let nextLb = get().leaderboard;
    const shouldRecordLb =
      (!g.isDead || !TEMP_REWIND_ON_DEATH) && !isDefaultNickname(g.player.name) && !g.leaderboardRecorded;
    if (shouldRecordLb) {
      const reached = computeReachedFloor(g);
      nextLb = upsertLeaderboardEntry(nextLb, g.player.name, reached);
      g.leaderboardRecorded = true;
      void saveLeaderboard(nextLb);
      if (isOnlineApiConfigured()) {
        void submitRemoteLeaderboardEntry(g.player.name, reached, g.difficulty)
          .then((remote) => {
            void saveLeaderboard(remote);
            set({ leaderboard: remote, leaderboardStatus: 'online' });
          })
          .catch(() => {
            set({ leaderboardStatus: 'offline' });
          });
      }
    }
    set({ chronicles: updated, leaderboard: nextLb });
    if (g.isDead) {
      const snap = get().floorEntrySnapshot;
      if (TEMP_REWIND_ON_DEATH && snap) {
        void saveActiveRun(prepareRewoundFloorState(snap, g.deathCause));
        set({ hasSavedRun: true });
      } else {
        void eraseActiveRun();
        void eraseFloorEntrySnapshot();
        set({ hasSavedRun: false });
      }
    } else {
      void saveActiveRun(g);
    }
  } else {
    void saveActiveRun(g);
  }

  set((s) => ({
    game: g,
    lastEvents: [...s.lastEvents, ...res.events],
    versionTick: s.versionTick + 1,
    targetingMode: null,
  }));
}

export const useGameStore = create<GameStore>((set, get) => ({
  screen: 'title',
  game: null,
  floorEntrySnapshot: null,
  chronicles: createEmptyChronicles(),
  leaderboard: [],
  leaderboardStatus: isOnlineApiConfigured() ? 'loading' : 'local',
  onlineChatMessages: [],
  onlineChatStatus: isOnlineApiConfigured() ? 'connecting' : 'local',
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
    if (isOnlineApiConfigured()) {
      void get().refreshLeaderboard();
    }
  },

  refreshLeaderboard: async () => {
    if (!isOnlineApiConfigured()) {
      set({ leaderboardStatus: 'local' });
      return;
    }
    set({ leaderboardStatus: 'loading' });
    try {
      const remote = await fetchRemoteLeaderboard(50);
      await saveLeaderboard(remote);
      set({ leaderboard: remote, leaderboardStatus: 'online' });
    } catch {
      set({ leaderboardStatus: 'offline' });
    }
  },

  loadOnlineChat: async () => {
    if (!isOnlineApiConfigured()) {
      set({ onlineChatStatus: 'local' });
      return;
    }
    try {
      const msgs = await fetchRemoteChat(80);
      set({ onlineChatMessages: msgs, onlineChatStatus: 'online' });
    } catch {
      set({ onlineChatStatus: 'offline' });
    }
  },

  sendOnlineChat: async (text) => {
    const g = get().game;
    const clean = text.trim();
    if (!g || !clean) return { ok: false, error: 'empty_message' };
    if (!isOnlineApiConfigured()) {
      get().sendCommand({ type: 'SEND_CHAT', text: clean });
      return { ok: true };
    }
    try {
      const msg = await sendRemoteChat({
        author: g.player.name,
        text: clean,
        day: g.community.day,
        turn: g.turn,
      });
      set((s) => ({
        onlineChatMessages: mergeChatMessage(s.onlineChatMessages, msg),
        onlineChatStatus: 'online',
      }));
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'network_error';
      if (msg === 'rate_limited') return { ok: false, error: 'Слишком часто — подождите пару секунд.' };
      return { ok: false, error: 'Нет связи с сервером чата.' };
    }
  },

  setOnlineChatHistory: (msgs) => {
    set({ onlineChatMessages: msgs, onlineChatStatus: 'online' });
  },

  appendOnlineChatMessage: (msg) => {
    set((s) => ({
      onlineChatMessages: mergeChatMessage(s.onlineChatMessages, msg),
      onlineChatStatus: 'online',
    }));
  },

  setOnlineChatStatus: (status) => set({ onlineChatStatus: status }),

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
    if (isOnlineApiConfigured()) {
      try {
        const remote = await submitRemoteLeaderboardEntry(finalName, floor, g.difficulty);
        await saveLeaderboard(remote);
        set({ leaderboard: remote, leaderboardStatus: 'online' });
      } catch {
        set({ leaderboardStatus: 'offline' });
      }
    }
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
    if (cur && (cur.floorCleared || (cur.isDead && !TEMP_REWIND_ON_DEATH)) && !cur.leaderboardRecorded) {
      const submitName = isDefaultNickname(cur.player.name) ? null : cur.player.name;
      await get().submitRunToLeaderboard(submitName, false);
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
    const snap = cloneGameState(game);
    await saveFloorEntrySnapshot(snap);
    await saveActiveRun(game);
    soundEngine.startAmbient();
    soundEngine.setSector?.(game.currentSector);
    soundEngine.setDangerHeartbeat(false);
    set({
      screen: 'playing',
      game,
      floorEntrySnapshot: snap,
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
    let snap = await loadFloorEntrySnapshot();
    if (!snap || snap.floor !== active.floor) {
      snap = cloneGameState(active);
      await saveFloorEntrySnapshot(snap);
    }
    soundEngine.startAmbient();
    soundEngine.setSector?.(active.currentSector);
    const ad = computeDerivedStats(active.player);
    soundEngine.setDangerHeartbeat(!active.isDead && (active.player.hp / Math.max(1, ad.maxHp) < 0.28 || active.player.pain >= 70));
    set({
      screen: 'playing',
      game: active,
      floorEntrySnapshot: snap,
      modal: 'none',
      targetingMode: null,
      versionTick: get().versionTick + 1,
    });
  },

  rewindToFloorStart: async () => {
    const cur = get().game;
    let snap = get().floorEntrySnapshot;
    if (!snap) snap = await loadFloorEntrySnapshot();
    if (!snap) return;
    const rewound = prepareRewoundFloorState(snap, cur?.deathCause);
    await saveActiveRun(rewound);
    soundEngine.startAmbient();
    soundEngine.setSector?.(rewound.currentSector);
    const rd = computeDerivedStats(rewound.player);
    soundEngine.setDangerHeartbeat(rewound.player.hp / Math.max(1, rd.maxHp) < 0.28 || rewound.player.pain >= 70);
    set({
      screen: 'playing',
      game: rewound,
      floorEntrySnapshot: snap,
      hasSavedRun: true,
      savedRunDifficulty: rewound.difficulty,
      savedRunTurn: rewound.turn,
      modal: 'none',
      targetingMode: null,
      lastEvents: [],
      versionTick: get().versionTick + 1,
    });
  },

  returnToTitle: async () => {
    const g = get().game;
    const snap = get().floorEntrySnapshot;
    if (g && (g.floorCleared || (g.isDead && !TEMP_REWIND_ON_DEATH)) && !g.leaderboardRecorded) {
      await get().submitRunToLeaderboard(null, false);
    }
    if (g && !g.isDead) {
      await saveActiveRun(g);
    } else if (g?.isDead && TEMP_REWIND_ON_DEATH && snap) {
      await saveActiveRun(prepareRewoundFloorState(snap, g.deathCause));
    } else if (g?.isDead) {
      await eraseActiveRun();
      await eraseFloorEntrySnapshot();
    }
    soundEngine.stopMusic?.();
    const [chron, active, lb] = await Promise.all([loadChronicles(), loadActiveRun(), loadLeaderboard()]);
    set({
      screen: 'title',
      game: null,
      floorEntrySnapshot: null,
      targetingMode: null,
      lastEvents: [],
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
    const prevFloor = g.floor;
    const res = dispatch(g, cmd);
    finalizeStoreTurn(g, prevSector, prevFloor, res, get, set);
  },

  shootBow: (tx, ty) => {
    const g = get().game;
    if (!g) return;
    const prevSector = g.currentSector;
    const prevFloor = g.floor;
    const res = fireBowAt(g, tx, ty);
    finalizeStoreTurn(g, prevSector, prevFloor, res, get, set);
  },

  setModal: (m) => {
    if (m === 'community' && get().game) {
      get().sendCommand({ type: 'MARK_COMMUNITY_READ' });
    }
    if (m === 'leaderboard' && isOnlineApiConfigured()) {
      void get().refreshLeaderboard();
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
