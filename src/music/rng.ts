/**
 * Seeded random numbers for the music generator. The same seed always gives
 * the same numbers, so a recipe always makes the same track. Never use
 * Math.random in src/music.
 */

/** A 32-bit hash of a string (FNV-1a), for deriving seeds from names. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mix two 32-bit numbers into one (for seeds). */
export function mixSeed(a: number, b: number): number {
  let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A small, fast seeded generator (mulberry32). */
export class Rng {
  private s: number;
  /** The seed this generator started from: forks depend only on it. */
  private readonly s0: number;

  constructor(seed: number) {
    this.s0 = seed >>> 0;
    this.s = mixSeed(this.s0, 0x2545f491) || 1;
  }

  /** A number in [0, 1). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A number in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  /** A whole number from a to b, both included. */
  int(a: number, b: number): number {
    return a + Math.floor(this.next() * (b - a + 1));
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }

  /** Pick by weight: `weights[i]` is how likely `list[i]` is. */
  weighted<T>(list: readonly T[], weights: readonly number[]): T {
    let total = 0;
    for (const w of weights) total += Math.max(0, w);
    let r = this.next() * total;
    for (let i = 0; i < list.length; i++) {
      r -= Math.max(0, weights[i]);
      if (r < 0) return list[i];
    }
    return list[list.length - 1];
  }

  /** Roughly bell-shaped, mean 0, spread about 1 (sum of uniforms). */
  gauss(): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732;
  }

  /** A 32-bit number, for seeding something else. */
  u32(): number {
    return Math.floor(this.next() * 4294967296) >>> 0;
  }

  /** A new generator for one named job, independent of how much this one has been used. */
  fork(label: string): Rng {
    return new Rng(mixSeed(this.s0, hashString(label)));
  }
}
