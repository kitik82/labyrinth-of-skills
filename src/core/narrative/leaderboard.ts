import type { GameState, LeaderboardEntry } from '../types/index.ts';
import { idbGet, idbSet } from './chronicles.ts';

const LEADERBOARD_KEY = 'leaderboard';
const MAX_NAME_LEN = 20;

export const DEFAULT_LEADERBOARD_NAME = 'Искатель';

export function normalizeLeaderboardName(raw?: string | null): string {
  if (typeof raw !== 'string') return DEFAULT_LEADERBOARD_NAME;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LEN).trim();
  return cleaned || DEFAULT_LEADERBOARD_NAME;
}

export function normalizeLeaderboardKey(raw?: string | null): string {
  return normalizeLeaderboardName(raw).toLowerCase();
}

export function isDefaultNickname(name?: string | null): boolean {
  if (typeof name !== 'string' || !name.trim()) return true;
  return normalizeLeaderboardKey(name) === normalizeLeaderboardKey(DEFAULT_LEADERBOARD_NAME);
}

export function computeReachedFloor(state: Pick<GameState, 'floor' | 'floorCleared' | 'player'>): number {
  const base = Number.isFinite(state.floor) ? Math.max(1, Math.floor(state.floor)) : 1;
  if (state.floorCleared) return base + 1;
  if (base === 1 && state.player.floor2Reached) return 2;
  return base;
}

export function sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort(
    (a, b) => b.maxFloor - a.maxFloor || a.updatedAt - b.updatedAt || a.name.localeCompare(b.name, 'ru')
  );
}

export function upsertLeaderboardEntry(
  entries: LeaderboardEntry[],
  rawName: string | null | undefined,
  reachedFloor: number,
  now = Date.now()
): LeaderboardEntry[] {
  const cleanName = normalizeLeaderboardName(rawName);
  const key = cleanName.toLowerCase();
  const floor = Math.max(1, Math.floor(reachedFloor));

  const next = entries.map((e) => ({ ...e }));
  const existingIdx = next.findIndex((e) => normalizeLeaderboardKey(e.name) === key);

  if (existingIdx >= 0) {
    const existing = next[existingIdx]!;
    if (floor > existing.maxFloor) {
      next[existingIdx] = {
        name: cleanName,
        maxFloor: floor,
        updatedAt: now,
      };
    }
  } else {
    next.push({
      name: cleanName,
      maxFloor: floor,
      updatedAt: now,
    });
  }

  return sortLeaderboard(next);
}

export function sanitizeLeaderboard(raw: unknown): LeaderboardEntry[] {
  if (!Array.isArray(raw)) return [];
  let acc: LeaderboardEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.maxFloor !== 'number' || !Number.isFinite(rec.maxFloor)) continue;
    const ts = typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now();
    const name = typeof rec.name === 'string' ? rec.name : DEFAULT_LEADERBOARD_NAME;
    acc = upsertLeaderboardEntry(acc, name, rec.maxFloor, ts);
  }
  return acc;
}

export async function loadLeaderboard(): Promise<LeaderboardEntry[]> {
  const saved = await idbGet<unknown>(LEADERBOARD_KEY);
  return sanitizeLeaderboard(saved);
}

export async function saveLeaderboard(entries: LeaderboardEntry[]): Promise<void> {
  await idbSet(LEADERBOARD_KEY, sanitizeLeaderboard(entries));
}
