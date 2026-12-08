/**
 * Checkpoints (Objects tab): numbered spots on a map. A map numbers its own 1, 2, 3… in the order they
 * were placed, across all its floors, and keeps them 1..N with no gaps: deleting one moves the later ones
 * down, a copy goes at the end, and giving one a new number (Properties) moves the others to make room.
 * In the game, reaching a checkpoint with a higher number than the one reached so far makes it the place
 * the player comes back to after dying (see checkpointWins).
 */
import type { Level, Thing } from './types';

/** A checkpoint's number as stored (props.order), or 0 when it has none (or not a whole number from 1). */
export function storedOrder(t: Thing): number {
  const n = t.props.order;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
}

export interface CheckpointSpot {
  thing: Thing;
  /** Index of its floor in level.floors. */
  floor: number;
  /** Its number, 1..N. */
  n: number;
}

interface Found {
  thing: Thing;
  floor: number;
  /** Placement order on the map (floor by floor, then as listed). */
  at: number;
}

function found(level: Level): Found[] {
  const out: Found[] = [];
  level.floors.forEach((f, floor) => {
    for (const t of f.things) if (t.type === 'checkpoint') out.push({ thing: t, floor, at: out.length });
  });
  return out;
}

/** Lower numbers first; one with no number after those with one; a tie: the one listed first. */
const byOrder = (a: Found, b: Found) => (storedOrder(a.thing) || Infinity) - (storedOrder(b.thing) || Infinity) || a.at - b.at;

/** The map's checkpoints in order, numbered 1..N (as numberCheckpoints would number them). */
export function checkpointsOf(level: Level): CheckpointSpot[] {
  return found(level)
    .sort(byOrder)
    .map((c, i) => ({ thing: c.thing, floor: c.floor, n: i + 1 }));
}

/**
 * Number a map's checkpoints 1..N after a change (`prev`: the map before it). New ones (copies, pastes,
 * ones just placed) go at the end, in the order listed; one whose number was changed goes to that number
 * and the others move to make room; a deleted one leaves no gap. Without `prev` (a project being opened),
 * the stored numbers are kept in order and tidied. The same map comes back when nothing needs changing.
 */
export function numberCheckpoints(level: Level, prev?: Level): Level {
  if (prev === level) return level;
  const cur = found(level);
  if (!cur.length) return level;
  const before = new Map<string, number>();
  if (prev) for (const f of prev.floors) for (const t of f.things) if (t.type === 'checkpoint') before.set(t.id, storedOrder(t));
  const kept: { c: Found; n: number }[] = [];
  const added: Found[] = [];
  const moved: { c: Found; n: number }[] = [];
  for (const c of cur) {
    const now = storedOrder(c.thing);
    if (!prev) {
      kept.push({ c, n: now || Infinity });
      continue;
    }
    const was = before.get(c.thing.id);
    if (was === undefined) added.push(c);
    else if (now && now !== was) moved.push({ c, n: now });
    // Kept its number, or lost it (placed again on the same spot): it stays where it was.
    else kept.push({ c, n: now || was || Infinity });
  }
  const list = [...kept.sort((a, b) => a.n - b.n || a.c.at - b.c.at).map((k) => k.c), ...added.sort((a, b) => a.at - b.at)];
  for (const m of moved.sort((a, b) => a.n - b.n || a.c.at - b.c.at)) list.splice(Math.min(m.n - 1, list.length), 0, m.c);
  const want = new Map<Thing, number>();
  list.forEach((c, i) => {
    if (storedOrder(c.thing) !== i + 1) want.set(c.thing, i + 1);
  });
  if (!want.size) return level;
  return {
    ...level,
    floors: level.floors.map((f) =>
      f.things.some((t) => want.has(t)) ? { ...f, things: f.things.map((t) => (want.has(t) ? { ...t, props: { ...t.props, order: want.get(t)! } } : t)) } : f,
    ),
  };
}

/**
 * Whether reaching checkpoint `n` takes over from the one reached so far (`current`, 0: none): only a
 * higher number does, so going back past an earlier checkpoint never moves the player's place back.
 */
export function checkpointWins(n: number, current: number): boolean {
  return n > current;
}

/**
 * CKRT (owner checkpoint spec, block 3 part 3): the one check for whether checkpoints do anything in a game mode. They
 * are for working through a map: alone (a campaign, a single map, a story run, a random map) and co-op (shared by the
 * team). In deathmatch, team (King of the Hill, Domination and Capture the Flag included) and horde they stay on the map
 * but do nothing: no pad, no saving, no message or sound, no coming back there. Any other mode: off too.
 */
export function checkpointsActive(mode: string): boolean {
  return mode === 'single' || mode === 'coop';
}
