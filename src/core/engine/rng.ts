export type RngState = [number, number, number, number];

function rotl(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

export function createRngState(seed: number): RngState {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x9e3779b9) >>> 0;
    let t = Math.imul(s ^ (s >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
  return [next(), next(), next(), next()];
}

/** Deterministic xoshiro128** returning float in [0, 1). Mutates state in place. */
export function rngNext(state: RngState): number {
  const s0 = state[0];
  const s1 = state[1];
  const s2 = state[2];
  const s3 = state[3];
  const result = Math.imul(rotl(Math.imul(s1, 5), 7), 9) >>> 0;
  const t = s1 << 9;
  state[2] = s2 ^ s0;
  state[3] = s3 ^ s1;
  state[1] = s1 ^ state[2];
  state[0] = s0 ^ state[3];
  state[2] = state[2] ^ t;
  state[3] = rotl(state[3], 11);
  return result / 0x100000000;
}

export function rngInt(state: RngState, min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(rngNext(state) * (max - min + 1));
}

export function rngChance(state: RngState, probability: number): boolean {
  return rngNext(state) < probability;
}

export function rngPick<T>(state: RngState, arr: readonly T[]): T {
  const idx = Math.floor(rngNext(state) * arr.length);
  return arr[Math.max(0, Math.min(arr.length - 1, idx))] as T;
}
