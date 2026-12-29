/// <reference types="vite/client" />
import type { ChatMessage, DifficultyId, LeaderboardEntry } from '../types/index.ts';
import { sanitizeLeaderboard } from './leaderboard.ts';

const API_TIMEOUT_MS = 6000;

export function getApiBaseUrl(): string {
  const raw = (import.meta.env?.VITE_API_URL as string | undefined) ?? '';
  return raw.trim().replace(/\/+$/, '');
}

export function isOnlineApiConfigured(): boolean {
  return getApiBaseUrl().length > 0;
}

export function getChatWebSocketUrl(): string | null {
  const base = getApiBaseUrl();
  if (!base) return null;
  if (base.startsWith('https://')) return `wss://${base.slice('https://'.length)}/ws/chat`;
  if (base.startsWith('http://')) return `ws://${base.slice('http://'.length)}/ws/chat`;
  return null;
}

function sanitizeChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'number' || !Number.isFinite(r.id)) return null;
  if (typeof r.author !== 'string' || typeof r.text !== 'string') return null;
  const text = r.text.trim();
  if (!text) return null;
  return {
    id: r.id,
    author: r.author.trim() || 'Искатель',
    text,
    day: typeof r.day === 'number' && Number.isFinite(r.day) ? Math.max(1, Math.floor(r.day)) : 1,
    turn: typeof r.turn === 'number' && Number.isFinite(r.turn) ? Math.max(0, Math.floor(r.turn)) : 0,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : undefined,
  };
}

export function sanitizeChatHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  const seen = new Set<number>();
  for (const item of raw) {
    const clean = sanitizeChatMessage(item);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
  }
  return out.sort((a, b) => a.id - b.id);
}

export function mergeChatMessage(list: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  if (list.some((m) => m.id === incoming.id)) return list;
  const next = [...list, incoming].sort((a, b) => a.id - b.id);
  return next.length > 200 ? next.slice(next.length - 200) : next;
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRemoteLeaderboard(limit = 50): Promise<LeaderboardEntry[]> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('API not configured');
  const res = await fetchWithTimeout(`${base}/api/leaderboard?limit=${Math.max(1, Math.min(100, limit))}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { entries?: unknown };
  return sanitizeLeaderboard(data.entries);
}

export async function submitRemoteLeaderboardEntry(
  name: string,
  maxFloor: number,
  difficulty: DifficultyId
): Promise<LeaderboardEntry[]> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('API not configured');
  const res = await fetchWithTimeout(`${base}/api/leaderboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, maxFloor, difficulty }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { entries?: unknown };
  return sanitizeLeaderboard(data.entries);
}

export async function fetchRemoteChat(limit = 80): Promise<ChatMessage[]> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('API not configured');
  const res = await fetchWithTimeout(`${base}/api/chat?limit=${Math.max(1, Math.min(200, limit))}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { messages?: unknown };
  return sanitizeChatHistory(data.messages);
}

export async function sendRemoteChat(payload: {
  author: string;
  text: string;
  day: number;
  turn: number;
}): Promise<ChatMessage> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('API not configured');
  const res = await fetchWithTimeout(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `HTTP ${res.status}`);
  }
  const data = (await res.json()) as { message?: unknown };
  const clean = sanitizeChatMessage(data.message);
  if (!clean) throw new Error('Invalid chat response');
  return clean;
}
