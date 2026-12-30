import { DurableObject } from 'cloudflare:workers';

export interface Env {
  DB: D1Database;
  CHAT_ROOM: DurableObjectNamespace<ChatRoomDO>;
  ALLOWED_ORIGINS?: string;
  MAX_ALLOWED_FLOOR?: string;
}

export interface LeaderboardEntryDTO {
  name: string;
  maxFloor: number;
  updatedAt: number;
}

export interface ChatMessageDTO {
  id: number;
  author: string;
  text: string;
  day: number;
  turn: number;
  createdAt: number;
}

const DEFAULT_NAME = 'Искатель';
const MAX_NAME_LEN = 20;
const MAX_CHAT_LEN = 220;
const MAX_CHAT_HISTORY = 200;
const DEFAULT_CHAT_FETCH = 80;
const DEFAULT_ORIGINS = [
  'https://kitik82.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

function stripControls(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u001f\u007f]/g, ' ');
}

function normalizeName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_NAME;
  const cleaned = stripControls(raw).trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LEN).trim();
  return cleaned || DEFAULT_NAME;
}

function normalizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return stripControls(raw).trim().replace(/\s+/g, ' ').slice(0, MAX_CHAT_LEN).trim();
}

function parseAllowedOrigins(env: Env): string[] {
  if (!env.ALLOWED_ORIGINS) return DEFAULT_ORIGINS;
  return env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
}

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = parseAllowedOrigins(env);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  } else if (!origin) {
    headers['Access-Control-Allow-Origin'] = allowed[0] ?? '*';
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

function logEvent(level: 'info' | 'warn' | 'error', event: string, extra?: Record<string, unknown>): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, event, ...extra }));
}

async function hashClientKey(rawIp: string, scope: string): Promise<string> {
  const data = new TextEncoder().encode(`${scope}:${rawIp}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function checkD1RateLimit(
  db: D1Database,
  bucket: string,
  maxCount: number,
  windowMs: number
): Promise<boolean> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT window_start, count FROM rate_limits WHERE bucket = ?1')
    .bind(bucket)
    .first<{ window_start: number; count: number }>();

  if (!row || now - row.window_start >= windowMs) {
    await db
      .prepare(
        'INSERT INTO rate_limits (bucket, window_start, count) VALUES (?1, ?2, 1) ' +
        'ON CONFLICT(bucket) DO UPDATE SET window_start = excluded.window_start, count = 1'
      )
      .bind(bucket, now)
      .run();
    return true;
  }

  if (row.count >= maxCount) return false;

  await db
    .prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket = ?1')
    .bind(bucket)
    .run();
  return true;
}

async function fetchTopLeaderboard(db: D1Database, limit: number): Promise<LeaderboardEntryDTO[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit) || 50));
  const res = await db
    .prepare(
      'SELECT display_name, max_floor, updated_at FROM leaderboard ' +
      'ORDER BY max_floor DESC, updated_at ASC, display_name ASC LIMIT ?1'
    )
    .bind(safeLimit)
    .all<{ display_name: string; max_floor: number; updated_at: number }>();

  return (res.results ?? []).map((row) => ({
    name: row.display_name,
    maxFloor: row.max_floor,
    updatedAt: row.updated_at,
  }));
}

interface WsAttachment {
  clientKey: string;
  windowStart: number;
  count: number;
}

export class ChatRoomDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS chat_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          author TEXT NOT NULL,
          text TEXT NOT NULL,
          day INTEGER NOT NULL DEFAULT 1,
          turn INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
      `);
    });
  }

  async getMessages(limit = DEFAULT_CHAT_FETCH): Promise<ChatMessageDTO[]> {
    const safeLimit = Math.max(1, Math.min(MAX_CHAT_HISTORY, Math.floor(limit) || DEFAULT_CHAT_FETCH));
    const rows = this.ctx.storage.sql
      .exec<{
        id: number;
        author: string;
        text: string;
        day: number;
        turn: number;
        created_at: number;
      }>(
        'SELECT id, author, text, day, turn, created_at FROM chat_messages ORDER BY id DESC LIMIT ?',
        safeLimit
      )
      .toArray();
    return rows.reverse().map((r) => ({
      id: r.id,
      author: r.author,
      text: r.text,
      day: r.day,
      turn: r.turn,
      createdAt: r.created_at,
    }));
  }

  async postMessage(payload: {
    author?: unknown;
    text?: unknown;
    day?: unknown;
    turn?: unknown;
  }): Promise<{ ok: true; message: ChatMessageDTO } | { ok: false; error: string }> {
    const text = normalizeChatText(payload.text);
    if (!text) return { ok: false, error: 'empty_message' };
    const author = normalizeName(payload.author);
    const day =
      typeof payload.day === 'number' && Number.isFinite(payload.day)
        ? Math.max(1, Math.min(99999, Math.floor(payload.day)))
        : 1;
    const turn =
      typeof payload.turn === 'number' && Number.isFinite(payload.turn)
        ? Math.max(0, Math.min(9999999, Math.floor(payload.turn)))
        : 0;
    const createdAt = Date.now();

    const inserted = this.ctx.storage.sql
      .exec<{ id: number }>(
        'INSERT INTO chat_messages (author, text, day, turn, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
        author,
        text,
        day,
        turn,
        createdAt
      )
      .one();

    // Trim old history to keep SQLite storage lean
    this.ctx.storage.sql.exec(
      'DELETE FROM chat_messages WHERE id NOT IN (SELECT id FROM chat_messages ORDER BY id DESC LIMIT ?)',
      MAX_CHAT_HISTORY
    );

    const message: ChatMessageDTO = { id: inserted.id, author, text, day, turn, createdAt };
    const encoded = JSON.stringify({ type: 'message', message });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(encoded);
      } catch {
        // Ignore stale closing sockets
      }
    }
    return { ok: true, message };
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      clientKey: crypto.randomUUID(),
      windowStart: Date.now(),
      count: 0,
    } satisfies WsAttachment);

    const history = await this.getMessages(DEFAULT_CHAT_FETCH);
    server.send(JSON.stringify({ type: 'history', messages: history }));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (typeof rawMessage !== 'string') return;
    if (rawMessage.length > 1024) {
      ws.send(JSON.stringify({ type: 'error', error: 'payload_too_large' }));
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawMessage) as Record<string, unknown>;
    } catch {
      ws.send(JSON.stringify({ type: 'error', error: 'invalid_json' }));
      return;
    }

    if (parsed.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      return;
    }

    if (parsed.type !== 'send') return;

    // Rate limit per connection: max 5 messages per 10s (survives hibernation)
    const now = Date.now();
    const att = (ws.deserializeAttachment() as WsAttachment | null) ?? {
      clientKey: crypto.randomUUID(),
      windowStart: now,
      count: 0,
    };
    if (now - att.windowStart >= 10_000) {
      att.windowStart = now;
      att.count = 0;
    }
    if (att.count >= 5) {
      ws.send(JSON.stringify({ type: 'error', error: 'rate_limited' }));
      return;
    }
    att.count += 1;
    ws.serializeAttachment(att);

    const result = await this.postMessage({
      author: parsed.author,
      text: parsed.text,
      day: parsed.day,
      turn: parsed.turn,
    });
    if (!result.ok) {
      ws.send(JSON.stringify({ type: 'error', error: result.error }));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code || 1000, reason || 'closed');
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    logEvent('warn', 'ws_error', { error: String(error) });
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Already closed
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (url.pathname === '/api/health' && request.method === 'GET') {
        return jsonResponse({ ok: true, service: 'labyrinth-of-skills-api', ts: Date.now() }, 200, cors);
      }

      if (url.pathname === '/api/leaderboard' && request.method === 'GET') {
        const limit = Number(url.searchParams.get('limit') ?? '50');
        const entries = await fetchTopLeaderboard(env.DB, limit);
        return jsonResponse({ entries }, 200, cors);
      }

      if (url.pathname === '/api/leaderboard' && request.method === 'POST') {
        const origin = request.headers.get('Origin');
        const allowed = parseAllowedOrigins(env);
        if (origin && !allowed.includes(origin)) {
          return jsonResponse({ ok: false, error: 'forbidden_origin' }, 403, cors);
        }

        const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
        const bucket = await hashClientKey(ip, 'lb');
        const withinLimit = await checkD1RateLimit(env.DB, bucket, 12, 60_000);
        if (!withinLimit) {
          return jsonResponse({ ok: false, error: 'rate_limited' }, 429, cors);
        }

        const contentLen = Number(request.headers.get('Content-Length') ?? '0');
        if (contentLen > 1024) {
          return jsonResponse({ ok: false, error: 'payload_too_large' }, 413, cors);
        }

        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return jsonResponse({ ok: false, error: 'invalid_json' }, 400, cors);
        }

        const maxAllowedFloor = Math.max(1, Math.min(100, Number(env.MAX_ALLOWED_FLOOR ?? '4') || 4));
        const rawFloor = typeof body.maxFloor === 'number' ? Math.floor(body.maxFloor) : NaN;
        if (!Number.isFinite(rawFloor) || rawFloor < 1 || rawFloor > maxAllowedFloor) {
          return jsonResponse({ ok: false, error: 'invalid_floor' }, 400, cors);
        }

        const displayName = normalizeName(body.name);
        const nameKey = displayName.toLowerCase();
        const difficulty = body.difficulty === 'normal' ? 'normal' : 'true';
        const now = Date.now();

        await env.DB.prepare(
          'INSERT INTO leaderboard (name_key, display_name, max_floor, difficulty, updated_at) ' +
          'VALUES (?1, ?2, ?3, ?4, ?5) ' +
          'ON CONFLICT(name_key) DO UPDATE SET ' +
          'display_name = excluded.display_name, max_floor = excluded.max_floor, ' +
          'difficulty = excluded.difficulty, updated_at = excluded.updated_at ' +
          'WHERE excluded.max_floor > leaderboard.max_floor'
        )
          .bind(nameKey, displayName, rawFloor, difficulty, now)
          .run();

        const entries = await fetchTopLeaderboard(env.DB, 50);
        const saved = entries.find((e) => e.name.toLowerCase() === nameKey) ?? {
          name: displayName,
          maxFloor: rawFloor,
          updatedAt: now,
        };
        logEvent('info', 'leaderboard_upsert', { nameKey, floor: rawFloor, difficulty });
        return jsonResponse({ ok: true, entry: saved, entries }, 200, cors);
      }

      if (url.pathname === '/api/chat' && request.method === 'GET') {
        const limit = Number(url.searchParams.get('limit') ?? String(DEFAULT_CHAT_FETCH));
        const stub = env.CHAT_ROOM.getByName('global');
        const messages = await stub.getMessages(limit);
        return jsonResponse({ messages }, 200, cors);
      }

      if (url.pathname === '/api/chat' && request.method === 'POST') {
        const origin = request.headers.get('Origin');
        const allowed = parseAllowedOrigins(env);
        if (origin && !allowed.includes(origin)) {
          return jsonResponse({ ok: false, error: 'forbidden_origin' }, 403, cors);
        }

        const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
        const bucket = await hashClientKey(ip, 'chat');
        const withinLimit = await checkD1RateLimit(env.DB, bucket, 5, 10_000);
        if (!withinLimit) {
          return jsonResponse({ ok: false, error: 'rate_limited' }, 429, cors);
        }

        const contentLen = Number(request.headers.get('Content-Length') ?? '0');
        if (contentLen > 1024) {
          return jsonResponse({ ok: false, error: 'payload_too_large' }, 413, cors);
        }

        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return jsonResponse({ ok: false, error: 'invalid_json' }, 400, cors);
        }

        const stub = env.CHAT_ROOM.getByName('global');
        const result = await stub.postMessage({
          author: body.author,
          text: body.text,
          day: body.day,
          turn: body.turn,
        });
        if (!result.ok) {
          return jsonResponse({ ok: false, error: result.error }, 400, cors);
        }
        return jsonResponse({ ok: true, message: result.message }, 201, cors);
      }

      if (url.pathname === '/ws/chat' && request.method === 'GET') {
        const origin = request.headers.get('Origin');
        const allowed = parseAllowedOrigins(env);
        if (origin && !allowed.includes(origin)) {
          return new Response('Forbidden origin', { status: 403 });
        }
        const stub = env.CHAT_ROOM.getByName('global');
        return stub.fetch(request);
      }

      return jsonResponse({ ok: false, error: 'not_found' }, 404, cors);
    } catch (error) {
      logEvent('error', 'unhandled_error', { path: url.pathname, error: String(error) });
      return jsonResponse({ ok: false, error: 'internal_error' }, 500, cors);
    }
  },
} satisfies ExportedHandler<Env>;
