import { DORMANT_FLOOR1_SKILL_IDS } from '../../content/skills.ts';
import type { CharacterAppearance, ChroniclesStats, GameState, OutfitId } from '../types/index.ts';
import { computeReachedFloor } from './leaderboard.ts';

const DB_NAME = 'labyrinth_of_skills_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const RUN_KEY = 'active_run';
const FLOOR_SNAPSHOT_KEY = 'floor_entry_snapshot';
const CHRONICLES_KEY = 'chronicles';
const CHARACTER_KEY = 'character_profile';
const VALID_OUTFITS: OutfitId[] = ['wanderer', 'mercenary', 'ranger', 'acolyte'];

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  name: 'Искатель',
  gender: 'male',
  outfit: 'wanderer',
  hairColor: '#261b16',
  cloakColor: '#373a42',
  skinTone: '#c99672',
};

export function normalizeAppearance(raw?: Partial<CharacterAppearance> | null): CharacterAppearance {
  if (!raw) return { ...DEFAULT_APPEARANCE };
  let outfit: OutfitId = DEFAULT_APPEARANCE.outfit;
  if (raw.outfit && VALID_OUTFITS.includes(raw.outfit)) {
    outfit = raw.outfit;
  } else if (raw.hairStyle && raw.hairStyle !== 'hood') {
    outfit = 'mercenary';
  }
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : DEFAULT_APPEARANCE.name,
    gender: raw.gender === 'female' ? 'female' : 'male',
    outfit,
    hairColor: typeof raw.hairColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.hairColor) ? raw.hairColor : DEFAULT_APPEARANCE.hairColor,
    cloakColor: typeof raw.cloakColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.cloakColor) ? raw.cloakColor : DEFAULT_APPEARANCE.cloakColor,
    skinTone: typeof raw.skinTone === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.skinTone) ? raw.skinTone : DEFAULT_APPEARANCE.skinTone,
  };
}

export function createEmptyChronicles(): ChroniclesStats {
  return {
    totalAttempts: 0,
    totalDeaths: 0,
    totalClears: 0,
    maxFloorReached: 0,
    bestFloor1Turns: null,
    bestFloor1Difficulty: null,
    bestFloorTurns: {},
    discoveredSkillIds: [],
    discoveredTitleIds: [],
    deathLog: [],
  };
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(`${DB_NAME}:${key}`) : null;
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(`${DB_NAME}:${key}`, JSON.stringify(value));
    } catch {
      // ignore quota errors
    }
    return;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(`${DB_NAME}:${key}`);
    } catch {
      // ignore
    }
    return;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function loadChronicles(): Promise<ChroniclesStats> {
  const saved = await idbGet<ChroniclesStats>(CHRONICLES_KEY);
  return saved ? { ...createEmptyChronicles(), ...saved } : createEmptyChronicles();
}

export async function saveChronicles(stats: ChroniclesStats): Promise<void> {
  await idbSet(CHRONICLES_KEY, stats);
}

export async function loadCharacterProfile(): Promise<CharacterAppearance> {
  const saved = await idbGet<Partial<CharacterAppearance>>(CHARACTER_KEY);
  return normalizeAppearance(saved);
}

export async function saveCharacterProfile(profile: CharacterAppearance): Promise<void> {
  const clean = normalizeAppearance(profile);
  await idbSet(CHARACTER_KEY, clean);
}

export async function saveActiveRun(state: GameState): Promise<void> {
  if (state.isDead) {
    // Permadeath: erase active run immediately!
    await idbDelete(RUN_KEY);
    return;
  }
  await idbSet(RUN_KEY, state);
}

export async function loadActiveRun(): Promise<GameState | null> {
  const saved = await idbGet<GameState>(RUN_KEY);
  if (!saved || saved.isDead) return null;
  return saved;
}

export async function eraseActiveRun(): Promise<void> {
  await idbDelete(RUN_KEY);
}

export async function saveFloorEntrySnapshot(state: GameState): Promise<void> {
  await idbSet(FLOOR_SNAPSHOT_KEY, state);
}

export async function loadFloorEntrySnapshot(): Promise<GameState | null> {
  const saved = await idbGet<GameState>(FLOOR_SNAPSHOT_KEY);
  if (!saved || saved.isDead) return null;
  return saved;
}

export async function eraseFloorEntrySnapshot(): Promise<void> {
  await idbDelete(FLOOR_SNAPSHOT_KEY);
}

export function mergeRunIntoChronicles(stats: ChroniclesStats, state: GameState): ChroniclesStats {
  const next: ChroniclesStats = {
    ...stats,
    discoveredSkillIds: [...stats.discoveredSkillIds],
    discoveredTitleIds: [...stats.discoveredTitleIds],
    deathLog: [...stats.deathLog],
  };

  next.maxFloorReached = Math.max(next.maxFloorReached, computeReachedFloor(state));

  for (const [skillId, prog] of Object.entries(state.player.skills)) {
    if ((prog.status === 'unlocked' || prog.status === 'absorbed') && !next.discoveredSkillIds.includes(skillId)) {
      next.discoveredSkillIds.push(skillId);
    }
  }
  for (const tid of state.player.titles) {
    if (!next.discoveredTitleIds.includes(tid)) {
      next.discoveredTitleIds.push(tid);
    }
  }

  if (state.isDead && !state.runFinishedRecorded) {
    next.totalDeaths += 1;
    const skillsFound = Object.values(state.player.skills).filter(
      (s) => s.status === 'unlocked' || s.status === 'absorbed'
    ).length;
    next.deathLog.unshift({
      attempt: state.runAttemptNumber,
      difficulty: state.difficulty,
      floor: state.floor,
      sector: state.currentSector,
      turn: state.turn,
      cause: state.deathCause ?? 'Погиб в Лабиринте',
      skillsFound,
      timestamp: new Date().toLocaleDateString('ru-RU'),
    });
    if (next.deathLog.length > 25) next.deathLog.length = 25;
    next.lastDeathPos = {
      floor: state.floor,
      x: state.player.x,
      y: state.player.y,
      cause: state.deathCause ?? 'Погиб в Лабиринте',
      attempt: state.runAttemptNumber,
    };
  }

  if (state.floorCleared && !state.runFinishedRecorded) {
    next.totalClears += 1;
    const fk = String(state.floor || 1);
    const prevBest = next.bestFloorTurns?.[fk];
    if (!prevBest || state.turn < prevBest.turns) {
      next.bestFloorTurns = { ...(next.bestFloorTurns ?? {}), [fk]: { turns: state.turn, difficulty: state.difficulty } };
    }
    if ((state.floor || 1) === 1 && (next.bestFloor1Turns === null || state.turn < next.bestFloor1Turns)) {
      next.bestFloor1Turns = state.turn;
      next.bestFloor1Difficulty = state.difficulty;
    }
  }

  return next;
}

export function countDormantDiscovered(stats: ChroniclesStats): { found: number; total: number } {
  const found = DORMANT_FLOOR1_SKILL_IDS.filter((id) => stats.discoveredSkillIds.includes(id)).length;
  return { found, total: DORMANT_FLOOR1_SKILL_IDS.length };
}
