import type { GameState } from '../types/index.ts';
import { inBounds, isTransparent } from './grid.ts';

const OCTANTS = [
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [0, -1, 1, 0],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [0, -1, -1, 0],
  [0, 1, -1, 0],
  [1, 0, 0, -1],
] as const;

export function recomputeFov(state: GameState, originX: number, originY: number, radius: number): void {
  // Downgrade previously visible tiles to explored (3-state Fog of War)
  for (let y = 0; y < state.height; y++) {
    const row = state.tiles[y]!;
    for (let x = 0; x < state.width; x++) {
      if (row[x]!.fog === 2) row[x]!.fog = 1;
    }
  }

  const markVisible = (x: number, y: number) => {
    if (!inBounds(state, x, y)) return;
    state.tiles[y]![x]!.fog = 2;
  };

  markVisible(originX, originY);
  const r2 = radius * radius;

  const castLight = (
    row: number,
    startSlope: number,
    endSlope: number,
    xx: number,
    xy: number,
    yx: number,
    yy: number
  ) => {
    if (startSlope < endSlope) return;
    let nextStart = startSlope;
    for (let i = row; i <= radius; i++) {
      let blocked = false;
      for (let dx = -i, dy = -i; dx <= 0; dx++) {
        const lSlope = (dx - 0.5) / (dy + 0.5);
        const rSlope = (dx + 0.5) / (dy - 0.5);
        if (startSlope < rSlope) continue;
        if (endSlope > lSlope) break;

        const mapX = originX + dx * xx + dy * xy;
        const mapY = originY + dx * yx + dy * yy;

        if (dx * dx + dy * dy <= r2) markVisible(mapX, mapY);

        const opaque = !isTransparent(state, mapX, mapY);
        if (blocked) {
          if (opaque) {
            nextStart = rSlope;
            continue;
          } else {
            blocked = false;
            startSlope = nextStart;
          }
        } else if (opaque && i < radius) {
          blocked = true;
          castLight(i + 1, startSlope, lSlope, xx, xy, yx, yy);
          nextStart = rSlope;
        }
      }
      if (blocked) break;
    }
  };

  for (const [xx, xy, yx, yy] of OCTANTS) {
    castLight(1, 1.0, 0.0, xx, xy, yx, yy);
  }
}

export function hasLineOfSight(state: GameState, x0: number, y0: number, x1: number, y1: number, maxRange = 20): boolean {
  if (Math.hypot(x1 - x0, y1 - y0) > maxRange) return false;
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (!(cx === x1 && cy === y1)) {
    if (!(cx === x0 && cy === y0) && !isTransparent(state, cx, cy)) return false;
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
  return true;
}
