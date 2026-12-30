import type { GameState } from '../types/index.ts';
import { getMonsterAt, getNpcAt, inBounds, isMonsterHiddenFromPlayer, isSafeZoneSector, isWalkable } from './grid.ts';

export interface Point {
  x: number;
  y: number;
}

const DIRS_4: ReadonlyArray<Point> = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function findPath(
  state: GameState,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  options: { maxSteps?: number; allowSafeZone?: boolean; ignoreMonsterId?: string } = {}
): Point[] {
  const maxSteps = options.maxSteps ?? 120;
  const key = (x: number, y: number) => `${x},${y}`;
  const open: Array<{ x: number; y: number; g: number; f: number }> = [
    { x: startX, y: startY, g: 0, f: Math.abs(goalX - startX) + Math.abs(goalY - startY) },
  ];
  const cameFrom = new Map<string, Point>();
  const gScore = new Map<string, number>([[key(startX, startY), 0]]);
  let expanded = 0;

  while (open.length > 0 && expanded < maxSteps * 6) {
    open.sort((a, b) => a.f - b.f);
    const cur = open.shift()!;
    expanded++;
    if (cur.x === goalX && cur.y === goalY) {
      const path: Point[] = [];
      let k: Point | undefined = { x: cur.x, y: cur.y };
      while (k && !(k.x === startX && k.y === startY)) {
        path.push(k);
        k = cameFrom.get(key(k.x, k.y));
      }
      path.reverse();
      return path;
    }

    for (const d of DIRS_4) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      if (!inBounds(state, nx, ny)) continue;
      if (!isWalkable(state, nx, ny)) continue;
      const tile = state.tiles[ny]![nx]!;
      if (!options.allowSafeZone && isSafeZoneSector(tile.sector)) continue;
      const isGoal = nx === goalX && ny === goalY;
      if (!isGoal) {
        const mon = getMonsterAt(state, nx, ny);
        if (mon && mon.id !== options.ignoreMonsterId) continue;
        if (getNpcAt(state, nx, ny)) continue;
      }

      const ng = cur.g + 1;
      const nk = key(nx, ny);
      if (ng < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, { x: cur.x, y: cur.y });
        gScore.set(nk, ng);
        const h = Math.abs(goalX - nx) + Math.abs(goalY - ny);
        open.push({ x: nx, y: ny, g: ng, f: ng + h });
      }
    }
  }
  return [];
}

/** Simple BFS distance check used by the content/map validator. */
export function isReachable(
  state: GameState,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  allowClosedDoors = true
): boolean {
  const visited = new Uint8Array(state.width * state.height);
  const q: number[] = [sy * state.width + sx];
  visited[sy * state.width + sx] = 1;
  let head = 0;
  while (head < q.length) {
    const id = q[head++]!;
    const x = id % state.width;
    const y = (id - x) / state.width;
    if (x === gx && y === gy) return true;
    for (const d of DIRS_4) {
      const nx = x + d.x;
      const ny = y + d.y;
      if (!inBounds(state, nx, ny)) continue;
      const nid = ny * state.width + nx;
      if (visited[nid]) continue;
      const t = state.tiles[ny]![nx]!;
      const isPassableDoor =
        allowClosedDoors &&
        (t.kind === 'door_wood' || t.kind === 'door_iron' || t.kind === 'door_shortcut');
      // Allow walking through secret walls/doors in connectivity validation
      if (t.walkable || t.kind === 'secret_wall' || t.kind === 'door_boss' || isPassableDoor) {
        visited[nid] = 1;
        q.push(nid);
      }
    }
  }
  return false;
}

const HAZARD_TILES = new Set(['spike_trap', 'poison_vent', 'flame_jet', 'snare_trap']);

/**
 * Player click-to-walk A* over explored tiles (fog > 0), avoiding visible hazards unless directly clicked.
 */
export function findPlayerPath(state: GameState, goalX: number, goalY: number, maxSteps = 48): Point[] {
  const sx = state.player.x;
  const sy = state.player.y;
  if (sx === goalX && sy === goalY) return [];
  if (!inBounds(state, goalX, goalY)) return [];
  const goalTile = state.tiles[goalY]![goalX]!;
  if (goalTile.fog === 0 || !goalTile.walkable) return [];

  const key = (x: number, y: number) => y * state.width + x;
  const open: Array<{ x: number; y: number; g: number; f: number }> = [
    { x: sx, y: sy, g: 0, f: Math.abs(goalX - sx) + Math.abs(goalY - sy) },
  ];
  const cameFrom = new Map<number, Point>();
  const gScore = new Map<number, number>([[key(sx, sy), 0]]);
  let expanded = 0;

  while (open.length > 0 && expanded < maxSteps * 10) {
    open.sort((a, b) => a.f - b.f);
    const cur = open.shift()!;
    expanded++;
    if (cur.x === goalX && cur.y === goalY) {
      const path: Point[] = [];
      let k: Point | undefined = { x: cur.x, y: cur.y };
      while (k && !(k.x === sx && k.y === sy)) {
        path.push(k);
        k = cameFrom.get(key(k.x, k.y));
      }
      path.reverse();
      return path.length <= maxSteps ? path : [];
    }

    for (const d of DIRS_4) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      if (!inBounds(state, nx, ny)) continue;
      const t = state.tiles[ny]![nx]!;
      if (t.fog === 0 || !t.walkable) continue;
      const isGoal = nx === goalX && ny === goalY;
      if (!isGoal) {
        const mon = getMonsterAt(state, nx, ny);
        if ((mon && !isMonsterHiddenFromPlayer(mon)) || getNpcAt(state, nx, ny)) continue;
        if (HAZARD_TILES.has(t.kind)) continue;
      }
      const ng = cur.g + (HAZARD_TILES.has(t.kind) ? 4 : 1);
      const nk = key(nx, ny);
      if (ng < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, { x: cur.x, y: cur.y });
        gScore.set(nk, ng);
        open.push({ x: nx, y: ny, g: ng, f: ng + Math.abs(goalX - nx) + Math.abs(goalY - ny) });
      }
    }
  }
  return [];
}

/**
 * Bresenham line-of-sight preview for bow / fireball / throwables.
 */
export function traceLineOfSight(
  state: GameState,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { points: Point[]; blockedAt: Point | null } {
  const points: Point[] = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  for (let i = 0; i < 40; i++) {
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
    if (!inBounds(state, cx, cy)) return { points, blockedAt: { x: cx, y: cy } };
    const t = state.tiles[cy]![cx]!;
    points.push({ x: cx, y: cy });
    if (!t.transparent && !(cx === x1 && cy === y1)) {
      return { points, blockedAt: { x: cx, y: cy } };
    }
    if (!t.transparent && cx === x1 && cy === y1) {
      return { points, blockedAt: { x: cx, y: cy } };
    }
  }
  return { points, blockedAt: null };
}
