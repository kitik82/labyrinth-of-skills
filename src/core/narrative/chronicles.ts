import { DORMANT_FLOOR1_SKILL_IDS } from '../../content/skills.ts';
import type { CharacterAppearance, ChroniclesStats, GameState } from '../types/index.ts';

const DB_NAME = 'labyrinth_of_skills_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const RUN_KEY = 'active_run';
const CHRONICLES_KEY = 'chronicles';
const CHARACTER_KEY = 'character_profile';

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  name: 'Искатель',
  gender: 'male',
  hairStyle: 'hood',
  hairColor: '#291c15',
  cloakColor: '#373a42',
  skinTone: '#c99672',
  eyeColor: '#7a8594',
  tunicColor: '#4a3222',
  facialFeature: 'none',
};

export function createEmptyChronicles(): ChroniclesStats {
  return {
    totalAttempts: 0,
    totalDeaths: 0,
    totalClears: 0,
    maxFloorReached: 0,
    bestFloor1Turns: null,
    bestFloor1Difficulty: null,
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

async function idbGet<T>(key: string): Promise<T | null> {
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

async function idbSet<T>(key: string, value: T): Promise<void> {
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
  if (!saved) return { ...DEFAULT_APPEARANCE };
  const validHair = ['hood', 'short', 'long', 'braid', 'shaved', 'scar'] as const;
  const validFeature = ['none', 'stubble', 'beard', 'scar', 'war_paint', 'eyepatch'] as const;
  return {
    name: typeof saved.name === 'string' && saved.name.trim() ? saved.name.trim() : DEFAULT_APPEARANCE.name,
    gender: saved.gender === 'female' ? 'female' : 'male',
    hairStyle: validHair.includes(saved.hairStyle as (typeof validHair)[number])
      ? (saved.hairStyle as CharacterAppearance['hairStyle'])
      : DEFAULT_APPEARANCE.hairStyle,
    hairColor: typeof saved.hairColor === 'string' ? saved.hairColor : DEFAULT_APPEARANCE.hairColor,
    cloakColor: typeof saved.cloakColor === 'string' ? saved.cloakColor : DEFAULT_APPEARANCE.cloakColor,
    skinTone: typeof saved.skinTone === 'string' ? saved.skinTone : DEFAULT_APPEARANCE.skinTone,
    eyeColor: typeof saved.eyeColor === 'string' ? saved.eyeColor : DEFAULT_APPEARANCE.eyeColor,
    tunicColor: typeof saved.tunicColor === 'string' ? saved.tunicColor : DEFAULT_APPEARANCE.tunicColor,
    facialFeature: validFeature.includes(saved.facialFeature as (typeof validFeature)[number])
      ? (saved.facialFeature as CharacterAppearance['facialFeature'])
      : DEFAULT_APPEARANCE.facialFeature,
  };
}

export async function saveCharacterProfile(profile: CharacterAppearance): Promise<void> {
  const clean: CharacterAppearance = {
    ...profile,
    name: profile.name.trim() || DEFAULT_APPEARANCE.name,
  };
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

export function mergeRunIntoChronicles(stats: ChroniclesStats, state: GameState): ChroniclesStats {
  const next: ChroniclesStats = {
    ...stats,
    discoveredSkillIds: [...stats.discoveredSkillIds],
    discoveredTitleIds: [...stats.discoveredTitleIds],
    deathLog: [...stats.deathLog],
  };

  next.maxFloorReached = Math.max(next.maxFloorReached, state.floor);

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
  }

  if (state.floorCleared && !state.runFinishedRecorded) {
    next.totalClears += 1;
    if (next.bestFloor1Turns === null || state.turn < next.bestFloor1Turns) {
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
