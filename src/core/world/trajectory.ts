import type { GameState } from '../types/index.ts';
import { inBounds, isTransparent } from './grid.ts';

export interface LinePoint {
  x: number;
  y: number;
}

export function traceLine(x0: number, y0: number, x1: number, y1: number): LinePoint[] {
  const points: LinePoint[] = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    points.push({ x: cx, y: cy });
    if (cx === x1 && cy === y1) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return points;
}

export function normalizeDir(dx: number, dy: number): { dx: number; dy: number } {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx === 0 && ady === 0) return { dx: 0, dy: 1 };
  if (adx >= ady) return { dx: dx > 0 ? 1 : -1, dy: 0 };
  return { dx: 0, dy: dy > 0 ? 1 : -1 };
}

export function isWallTile(state: GameState, x: number, y: number): boolean {
  if (!inBounds(state, x, y)) return true;
  return !isTransparent(state, x, y) && !state.tiles[y]![x]!.walkable;
}
