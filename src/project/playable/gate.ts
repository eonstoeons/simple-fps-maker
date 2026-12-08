/**
 * PROG: the gate every generator passes its finished map through before a player can see it (owner spec: a generated
 * map that can't be finished must never reach a player). Fail-closed: a map is let through only when the strict
 * playability check proves it can be finished, with every key, switch, door, start and item usable; when the check
 * can't prove it (too complex), it is not let through either.
 *
 * Check the FINAL map: after every pass that changes it (story, secrets, ammo, props), as the player will get it.
 */
import type { Story } from '../story';
import type { Level } from '../types';
import { checkPlayable, type PlayableReuse, type PlayableResult, type PlayMode } from './index';

/** The strict check for a generated map in the mode it will be played in ('coop' also covers playing it alone). */
export function checkGenerated(level: Level, mode: PlayMode, story?: Story, reuse?: PlayableReuse): PlayableResult {
  return checkPlayable(level, { mode, story, strict: true, ...(reuse ? { reuse } : {}) });
}

export interface Gated<T> {
  /** The first attempt that passed, or null when none did (the caller then shows a plain message, never the map). */
  value: T | null;
  result: PlayableResult;
  attempts: number;
}

/**
 * Make a map until one passes: `make(attempt)` builds attempt 0, 1, 2… (a new seed or simpler options each time);
 * `check` says whether it is playable. Gives up after `tries` and returns value null with the last result.
 */
export function firstPlayable<T>(make: (attempt: number) => T, check: (value: T) => PlayableResult, tries = 6): Gated<T> {
  let last: PlayableResult | null = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    const value = make(attempt);
    const result = check(value);
    if (result.ok) return { value, result, attempts: attempt + 1 };
    last = result;
  }
  return { value: null, result: last!, attempts: tries };
}

/** One line for a person: why a map was held back (the first problem, in plain words). */
export function heldBackReason(r: PlayableResult): string {
  const f = r.failures[0];
  return f ? `This map was held back because it can't be finished properly: ${f.message}` : '';
}
