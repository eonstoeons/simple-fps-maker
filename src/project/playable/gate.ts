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
import { SPAWN_GATE, spawnFindings } from './spawnGate';

/**
 * The strict check for a generated map in the mode it will be played in ('coop' also covers playing it alone).
 * SPWN-ED (owner spawn spec Phase 9): every spawn the mode uses (the start, co-op, deathmatch and team starts,
 * checkpoints, teleporter landings) must also pass the shared spawn validator (spawnGate.ts), on the space this check
 * built; an unsafe one fails the map like any other check ('spawn-unsafe', in plain words).
 */
export function checkGenerated(level: Level, mode: PlayMode, story?: Story, reuse?: PlayableReuse, from?: PlayableReuse): PlayableResult {
  const own = reuse ?? {};
  // PROG (DQA-31): `from`, what an earlier check of this map built before only things that change no way through were
  // added (checkpoint pads), is reused where it is the very same; the check still runs in full on this map.
  const r = checkPlayable(level, { mode, story, strict: true, reuse: own, ...(from ? { from } : {}) });
  if (!SPAWN_GATE.on) return r;
  const unsafe = spawnFindings(level, mode, own.space);
  return unsafe.length ? { ...r, ok: false, failures: [...r.failures, ...unsafe] } : r;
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
