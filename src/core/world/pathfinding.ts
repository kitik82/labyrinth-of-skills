import type { GameState } from '../types/index.ts';
import { getMonsterAt, getNpcAt, inBounds, isSafeZoneSector, isWalkable } from './grid.ts';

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
export function isReachable(state: GameState, sx: number, sy: number, gx: number, gy: number): boolean {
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
      // Allow walking through secret walls/doors in connectivity validation
      if (t.walkable || t.kind === 'secret_wall' || t.kind === 'door_boss' || t.kind === 'door_shortcut') {
        visited[nid] = 1;
        q.push(nid);
      }
    }
  }
  return false;
}
