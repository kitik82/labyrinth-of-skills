import type { GameState } from '../types/index.ts';
import type { Vec2 } from './types.ts';

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function angleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

export function isTileSolid(state: GameState, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= state.width || ty >= state.height) return true;
  const t = state.tiles[ty]?.[tx];
  if (!t) return true;
  return !t.walkable;
}

export function isTileOpaque(state: GameState, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= state.width || ty >= state.height) return true;
  const t = state.tiles[ty]?.[tx];
  if (!t) return true;
  return !t.transparent;
}

/** Check whether a circle at continuous world coords (x, y) overlaps any solid tile (or optional blocked predicate). */
export function circleHitsWorld(
  state: GameState,
  x: number,
  y: number,
  radius: number,
  extraBlock?: (tx: number, ty: number) => boolean
): boolean {
  const minX = Math.floor(x - radius);
  const maxX = Math.floor(x + radius);
  const minY = Math.floor(y - radius);
  const maxY = Math.floor(y + radius);
  const r2 = radius * radius;

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (!isTileSolid(state, tx, ty) && !(extraBlock && extraBlock(tx, ty))) continue;
      // Closest point on tile AABB [tx, tx+1] x [ty, ty+1]
      const cx = clamp(x, tx, tx + 1);
      const cy = clamp(y, ty, ty + 1);
      if (distSq(x, y, cx, cy) < r2) return true;
    }
  }
  return false;
}

/** Smooth axis-separated circle move with corner sliding and optional hit callback info. */
export function moveCircleSlide(
  state: GameState,
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
  extraBlock?: (tx: number, ty: number) => boolean
): { x: number; y: number; hitX: boolean; hitY: boolean; hitTile: Vec2 | null } {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.22));
  const sx = dx / steps;
  const sy = dy / steps;
  let cx = x;
  let cy = y;
  let hitX = false;
  let hitY = false;
  let hitTile: Vec2 | null = null;

  for (let i = 0; i < steps; i++) {
    if (sx !== 0) {
      const nx = cx + sx;
      if (circleHitsWorld(state, nx, cy, radius, extraBlock)) {
        hitX = true;
        if (!hitTile) {
          hitTile = { x: Math.floor(nx + Math.sign(sx) * radius), y: Math.floor(cy) };
        }
      } else {
        cx = nx;
      }
    }
    if (sy !== 0) {
      const ny = cy + sy;
      if (circleHitsWorld(state, cx, ny, radius, extraBlock)) {
        hitY = true;
        if (!hitTile) {
          hitTile = { x: Math.floor(cx), y: Math.floor(ny + Math.sign(sy) * radius) };
        }
      } else {
        cy = ny;
      }
    }
  }

  return { x: cx, y: cy, hitX, hitY, hitTile };
}

/** True if a ray between (ax, ay) and (bx, by) has clear tile sightline. */
export function hasContinuousLOS(state: GameState, ax: number, ay: number, bx: number, by: number, blockWalk = false): boolean {
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 0.05) return true;
  const steps = Math.ceil(d * 4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor(ax + (bx - ax) * t);
    const ty = Math.floor(ay + (by - ay) * t);
    if (blockWalk ? isTileSolid(state, tx, ty) : isTileOpaque(state, tx, ty)) return false;
  }
  return true;
}

/** Check if target circle lies inside a directional cone originating at (ox, oy). */
export function circleInCone(
  ox: number,
  oy: number,
  dirAngle: number,
  range: number,
  arcRad: number,
  tx: number,
  ty: number,
  targetRadius: number
): boolean {
  const dx = tx - ox;
  const dy = ty - oy;
  const d = Math.hypot(dx, dy);
  if (d > range + targetRadius) return false;
  if (d <= targetRadius + 0.15) return true; // overlapping center counts as hit
  const a = Math.atan2(dy, dx);
  const angularSlack = Math.asin(clamp(targetRadius / Math.max(d, 0.001), 0, 1));
  return angleDiff(a, dirAngle) <= arcRad * 0.5 + angularSlack;
}

/** Distance from point (px, py) to segment (ax, ay)-(bx, by). */
export function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-8) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / len2, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

export function circleInLine(
  ox: number,
  oy: number,
  dirAngle: number,
  length: number,
  width: number,
  tx: number,
  ty: number,
  targetRadius: number
): boolean {
  const ex = ox + Math.cos(dirAngle) * length;
  const ey = oy + Math.sin(dirAngle) * length;
  return pointToSegmentDist(tx, ty, ox, oy, ex, ey) <= width * 0.5 + targetRadius;
}

export function circleInRing(
  ox: number,
  oy: number,
  innerRadius: number,
  outerRadius: number,
  tx: number,
  ty: number,
  targetRadius: number
): boolean {
  const d = Math.hypot(tx - ox, ty - oy);
  return d <= outerRadius + targetRadius && d >= Math.max(0, innerRadius - targetRadius);
}

/** Check if a tile coordinate is inside a safe zone sector (monsters never enter). */
export function isWorldTileSafe(state: GameState, x: number, y: number): boolean {
  const t = state.tiles[Math.floor(y)]?.[Math.floor(x)];
  if (!t) return true;
  return t.sector === 'village' || t.sector === 'shop' || t.sector === 'life_spring';
}

/** Find nearest walkable tile center near (x, y) (fallback if spawning near wall). */
export function snapToWalkable(state: GameState, x: number, y: number, radius = 0.34): Vec2 {
  if (!circleHitsWorld(state, x, y, radius)) return { x, y };
  for (let r = 0.35; r <= 3.5; r += 0.35) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const nx = x + Math.cos(a) * r;
      const ny = y + Math.sin(a) * r;
      if (!circleHitsWorld(state, nx, ny, radius)) return { x: nx, y: ny };
    }
  }
  return { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
}
