/**
 * PROG: targeted repairs for what the playability check finds. Each repair is small and says in plain words what it
 * did: move a key to before its door, add a switch for a door that has none (or move one that is behind its door),
 * take away a solid object that blocks the way, put a teleporter back up out of a pit with no way out, put something
 * worth having in an empty sealed room, move a start, entry or item to where the player can get to it.
 *
 * It never changes a map by itself: the editor calls it when the creator presses "Check and fix map" (one undo step),
 * and a generator may call it on its own map before the gate. What it can't fix (the shape of the map: a ledge too
 * high, a gap too low) is left, and said.
 */
import { buildSpace } from '../space';
import { placeThing, updateCells, wallSides } from '../ops';
import { thingInfo } from '../things';
import type { Cell, Floor, KeyColor, Level, Thing } from '../types';
import { buildModel, buildNav, checkPlayable, nodeAt, solve, type Finding, type PlayableOptions, type PlayableResult, type Where } from './index';
import { nodeCell, type Nav } from './nav';
import type { Solved } from './solve';

export interface Repaired {
  level: Level;
  /** What was done, one plain sentence each, in order. */
  done: string[];
  /** The check after the repairs (its failures are what could not be fixed). */
  result: PlayableResult;
}

/** What "Fix it" does for each finding it can repair (the button's tooltip in the Problems panel). */
export const REPAIRS: Record<string, string> = {
  'door-no-key': 'Put a key of that colour where the player gets to it before this door.',
  'key-behind-own-door': 'Move the key to where the player gets to it before its door.',
  'key-behind-locked-door': 'Move the key to where the player gets to it before the locked door.',
  'key-unreachable': 'Move the key to where the player can walk to it.',
  'key-hidden': 'Show the key from the start.',
  'key-in-wall': 'Move the key onto open floor the player gets to.',
  'door-never-opens': 'Put in a switch the player can reach, linked to this door.',
  'switch-behind-door': 'Move the switch to the side of the door the player comes from.',
  'switch-unreachable': 'Move the switch to where the player can walk to it.',
  'switch-in-wall': 'Move the switch to a wall beside open floor the player gets to.',
  'needs-secret': 'Make this secret door an ordinary door: it is the only way on.',
  'blocked-by-object': 'Take away the solid objects in the way.',
  'item-unreachable': 'Take away what is in the way, or move it to where the player gets to.',
  trap: 'Put a teleporter in that place that takes the player back out.',
  'door-to-nowhere': 'Put a health pack in the room behind the door.',
  'start-cut-off': 'Move it to where it joins the rest of the map.',
  'spawn-blocked': 'Move it onto open floor.',
  'entry-blocked': 'Move it onto open floor.',
  'entry-cut-off': 'Move it to where it leads into the play area.',
};

const xy = (w: { x: number; y: number }) => `(${w.x}, ${w.y})`;
const nameOf = (t: Thing): string =>
  t.type === 'decoration' ? String(t.props.art ?? 'object').replace(/_/g, ' ') : (thingInfo(t.type)?.name ?? t.type.replace(/_/g, ' ')).toLowerCase();
let seq = 0;
const newId = (kind: string) => `fix_${kind}_${Date.now().toString(36)}_${(seq++).toString(36)}`;
/**
 * VQA-4: ids for what a repair adds. A generated map (strict) gets ids from the map itself (`fix_<kind>_<n>`, the first n
 * no thing on the map has), so one map code always makes the same map; a hand-made map keeps ids unique by time.
 */
function idMaker(level: Level, strict: boolean | undefined): (kind: string) => string {
  if (!strict) return newId;
  const used = new Set<string>();
  for (const fl of level.floors) for (const th of fl.things) used.add(th.id);
  return (kind) => {
    let n = 0;
    while (used.has(`fix_${kind}_${n}`)) n++;
    const id = `fix_${kind}_${n}`;
    used.add(id);
    return id;
  };
}

/** Plain floor a thing can stand on: no door, window, water, lift, stairs or hurting floor, nothing on it. */
function free(f: Floor, x: number, y: number): boolean {
  const c: Cell | undefined = f.cells[y * f.width + x];
  if (!c || c.kind !== 'floor' || c.door || c.window || c.water || c.lift || c.stairs !== undefined) return false;
  if (c.hazard && c.hazard !== 'none') return false;
  return !f.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y);
}

interface Ctx {
  level: Level;
  nav: Nav;
  s: Solved;
  /** Cells the player can walk to in the first state (before any key, switch or event), with their walking distance from the start. */
  early: Map<string, number>;
  /** Cells the player can ever get to. */
  ever: Set<string>;
  /** A new id for a thing a repair adds (see idMaker). */
  newId: (kind: string) => string;
}
const key = (f: number, x: number, y: number) => `${f}:${x}:${y}`;

function context(level: Level, opts: PlayableOptions): Ctx | null {
  const nav = buildNav(level, buildSpace(level), opts.difficulties?.[0] ?? 'medium', true, !!opts.jump && !opts.strict, opts.runSpeed);
  const m = buildModel(nav, opts.story);
  let start = -1;
  level.floors.forEach((fl, f) => {
    const st = fl.things.find((t) => t.type === 'player_start');
    if (st && start < 0) start = nodeAt(nav, f, st.x, st.y);
  });
  if (start < 0) return null;
  const s = solve(m, start, 'exit');
  const early = new Map<string, number>();
  const r0 = s.reach.get(s.c0);
  if (r0) {
    // Walking distance in the first state, by breadth-first steps.
    const dist = new Int32Array(nav.n).fill(-1);
    dist[start] = 0;
    const q = [start];
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (dist[b] >= 0 || !r0[b]) continue;
        dist[b] = dist[a] + 1;
        q.push(b);
      }
    }
    for (let a = 0; a < nav.n; a++)
      if (dist[a] >= 0) {
        const w = nodeCell(nav, a);
        const k = key(w.floor, w.x, w.y);
        if (!early.has(k) || early.get(k)! > dist[a]) early.set(k, dist[a]);
      }
  }
  const ever = new Set<string>();
  for (let a = 0; a < nav.n; a++)
    if (s.ever[a]) {
      const w = nodeCell(nav, a);
      ever.add(key(w.floor, w.x, w.y));
    }
  return { level, nav, s, early, ever, newId: idMaker(level, opts.strict) };
}

/** Free cells in `cells` (keys "f:x:y") on floor f, as positions. */
function freeIn(level: Level, cells: Iterable<string>, f?: number): Where[] {
  const out: Where[] = [];
  for (const k of cells) {
    const [ff, x, y] = k.split(':').map(Number);
    if (f !== undefined && ff !== f) continue;
    if (free(level.floors[ff], x, y)) out.push({ floor: ff, x, y });
  }
  return out;
}

const near = (to: { x: number; y: number }) => (p: Where, q: Where) =>
  Math.hypot(p.x - to.x, p.y - to.y) - Math.hypot(q.x - to.x, q.y - to.y) || p.y - q.y || p.x - q.x;

function withFloor(level: Level, f: number, fn: (fl: Floor) => Floor): Level {
  return { ...level, floors: level.floors.map((fl, i) => (i === f ? fn(fl) : fl)) };
}
function moveThing(level: Level, f: number, id: string, to: Where): Level {
  return withFloor(level, f, (fl) => ({ ...fl, things: fl.things.map((t) => (t.id === id ? { ...t, x: to.x + 0.5, y: to.y + 0.5 } : t)) }));
}
/** The same props with Hidden turned off (as the editor does it: no 'hidden' at all). */
function shown(props: Thing['props']): Thing['props'] {
  const out = { ...props };
  delete out.hidden;
  return out;
}
function thingAtWhere(level: Level, w: Where, test: (t: Thing) => boolean): Thing | undefined {
  return level.floors[w.floor]?.things.find((t) => Math.floor(t.x) === w.x && Math.floor(t.y) === w.y && test(t));
}

/** A spot for a key of `color`: the farthest the player walks to before any door it opens (they explore to find it). */
function keySpot(c: Ctx, f: number): Where | null {
  const spots = freeIn(c.level, c.early.keys(), f);
  spots.sort((p, q) => (c.early.get(key(q.floor, q.x, q.y)) ?? 0) - (c.early.get(key(p.floor, p.x, p.y)) ?? 0) || p.y - q.y || p.x - q.x);
  return spots[0] ?? null;
}

/** Put a switch for the door at `d` on a wall the player reaches, as close to the door as can be (within 4 cells). */
function addSwitch(level: Level, c: Ctx, d: Where, reuse?: Thing): { level: Level; at: Where } | null {
  const fl = level.floors[d.floor];
  const cands: Where[] = [];
  for (let y = d.y - 4; y <= d.y + 4; y++)
    for (let x = d.x - 4; x <= d.x + 4; x++) {
      if (!c.early.has(key(d.floor, x, y)) && !c.ever.has(key(d.floor, x, y))) continue;
      if (!free(fl, x, y) || !wallSides(fl, { x, y }).length) continue;
      cands.push({ floor: d.floor, x, y });
    }
  // Prefer where the player walks to early (on the side they come from).
  cands.sort((p, q) => (c.early.has(key(q.floor, q.x, q.y)) ? 1 : 0) - (c.early.has(key(p.floor, p.x, p.y)) ? 1 : 0) || near(d)(p, q));
  const at = cands[0];
  if (!at) return null;
  const id = reuse?.id ?? c.newId('switch');
  let out = withFloor(level, d.floor, (f) => (reuse ? { ...f, things: f.things.filter((t) => t.id !== reuse.id) } : f));
  out = withFloor(out, d.floor, (f) => placeThing(f, reuse?.type === 'button' ? 'button' : 'switch', at, 0, id, reuse ? { ...reuse.props } : {}));
  out = withFloor(out, d.floor, (f) => ({
    ...f,
    things: f.things.map((t) => (t.id === id ? { ...t, links: [...(reuse?.links ?? []).filter((l) => l.x !== d.x || l.y !== d.y), { x: d.x, y: d.y }] } : t)),
  }));
  return out.floors[d.floor].things.some((t) => t.id === id) ? { level: out, at } : null;
}

type Fix = { level: Level; said: string } | null;

function fixOne(level: Level, fd: Finding, c: Ctx): Fix {
  const w = fd.at;
  switch (fd.code) {
    case 'door-no-key': {
      if (!w) return null;
      const fl = level.floors[w.floor];
      const color = fl.cells[w.y * fl.width + w.x]?.door?.key as KeyColor | undefined;
      const sp = color ? keySpot(c, w.floor) : null;
      if (!color || !sp) return null;
      return {
        level: withFloor(level, w.floor, (f) => placeThing(f, `key_${color}`, sp, 0, c.newId('key'))),
        said: `Put a ${color} key at ${xy(sp)} for the ${color} door at ${xy(w)}.`,
      };
    }
    case 'key-behind-own-door':
    case 'key-behind-locked-door':
    case 'key-unreachable':
    case 'key-in-wall': {
      if (!w) return null;
      const k = thingAtWhere(level, w, (t) => !!thingInfo(t.type)?.key) ?? level.floors[w.floor].things.find((t) => fd.things?.includes(t.id));
      const sp = k ? keySpot(c, w.floor) : null;
      if (!k || !sp) return null;
      return {
        level: moveThing(level, w.floor, k.id, sp),
        said: `Moved the ${nameOf(k)} from ${xy(w)} to ${xy(sp)}, where the player gets to it before its door.`,
      };
    }
    case 'key-hidden': {
      if (!w) return null;
      const k = thingAtWhere(level, w, (t) => !!thingInfo(t.type)?.key);
      if (!k) return null;
      return {
        level: withFloor(level, w.floor, (fl) => ({ ...fl, things: fl.things.map((t) => (t.id === k.id ? { ...t, props: shown(t.props) } : t)) })),
        said: `Made the ${nameOf(k)} at ${xy(w)} show from the start (nothing ever showed it).`,
      };
    }
    case 'door-never-opens': {
      if (!w) return null;
      const fl = level.floors[w.floor];
      const cell = fl.cells[w.y * fl.width + w.x];
      if (!cell?.door?.remote) return null;
      const put = addSwitch(level, c, w);
      if (put) return { level: put.level, said: `Put a switch at ${xy(put.at)} that opens the switch-only door at ${xy(w)}.` };
      // No wall to put one on: the door opens by hand instead.
      return {
        level: withFloor(level, w.floor, (f) => updateCells(f, [w.y * f.width + w.x], (x) => (x.door ? { ...x, door: { ...x.door, remote: false } } : x))),
        said: `Made the switch-only door at ${xy(w)} open by hand (there is no wall near it for a switch).`,
      };
    }
    case 'switch-behind-door':
    case 'switch-unreachable':
    case 'switch-in-wall': {
      // The finding is at the switch; its door is the first cell it names.
      const d = fd.cells?.[0];
      if (!w || !d) return null;
      const sw = thingAtWhere(level, w, (t) => t.type === 'switch' || t.type === 'button');
      const only = sw && (sw.links ?? []).every((l) => l.x === d.x && l.y === d.y);
      const put = addSwitch(level, c, d, only ? sw : undefined);
      if (!put) return null;
      return {
        level: put.level,
        said: only
          ? `Moved the switch for the door at ${xy(d)} from ${xy(w)} to ${xy(put.at)}, on the side the player comes from.`
          : `Put another switch for the door at ${xy(d)} at ${xy(put.at)}, on the side the player comes from.`,
      };
    }
    case 'blocked-by-object':
    case 'item-unreachable': {
      // Solid objects named in the way (an item's own id comes first): take them away.
      const ids = new Set((fd.things ?? []).slice(fd.code === 'item-unreachable' ? 1 : 0));
      if (ids.size) {
        const gone = level.floors.flatMap((fl) => fl.things.filter((t) => ids.has(t.id)));
        const out = { ...level, floors: level.floors.map((fl) => ({ ...fl, things: fl.things.filter((t) => !ids.has(t.id)) })) };
        return {
          level: out,
          said: `Took away ${gone.map((t) => `the ${nameOf(t)} at ${xy({ x: Math.floor(t.x), y: Math.floor(t.y) })}`).join(', ')}: ${gone.length === 1 ? 'it was' : 'they were'} in the way.`,
        };
      }
      if (fd.code !== 'item-unreachable' || !w) return null;
      // Nothing in the way: the item is somewhere the player never gets to; move it to the nearest place they do.
      const it = level.floors[w.floor].things.find((t) => t.id === fd.things?.[0]);
      const sp = it ? freeIn(level, c.ever, w.floor).sort(near(w))[0] : undefined;
      if (!it || !sp) return null;
      return { level: moveThing(level, w.floor, it.id, sp), said: `Moved the ${nameOf(it)} from ${xy(w)} to ${xy(sp)}, where the player can get it.` };
    }
    case 'trap': {
      // A way back: a teleporter in the stuck place, to the nearest spot the player can still finish from.
      if (!w || !fd.cells?.length) return null;
      const trapCells = new Set(fd.cells.map((x) => key(x.floor, x.x, x.y)));
      const pads = freeIn(level, trapCells).sort((p, q) => -near(w)(p, q));
      const good = freeIn(level, c.early.keys()).filter((p) => !trapCells.has(key(p.floor, p.x, p.y)));
      const pad = pads.find((p) => p.x !== w.x || p.y !== w.y) ?? pads[0];
      const dest = good.sort(near(w))[0];
      if (!pad || !dest) return null;
      const destId = c.newId('dest');
      let out = withFloor(level, dest.floor, (f) => placeThing(f, 'teleport_dest', dest, 0, destId));
      out = withFloor(out, pad.floor, (f) => placeThing(f, 'teleporter', pad, 0, c.newId('pad'), { to: destId }));
      return { level: out, said: `Put a teleporter at ${xy(pad)} in the place with no way out (by ${xy(w)}) that takes the player back to ${xy(dest)}.` };
    }
    case 'door-to-nowhere': {
      if (!w || !fd.cells?.length) return null;
      const sp = freeIn(
        level,
        fd.cells.map((x) => key(x.floor, x.x, x.y)),
      )
        .sort(near(w))
        .pop();
      if (!sp) return null;
      return {
        level: withFloor(level, sp.floor, (f) => placeThing(f, 'pickup_health', sp, 0, c.newId('health'))),
        said: `Put a health pack at ${xy(sp)} in the empty room behind the door at ${xy(w)}, so it is worth opening.`,
      };
    }
    case 'start-cut-off':
    case 'spawn-blocked':
    case 'start-blocked':
    case 'entry-blocked':
    case 'entry-cut-off': {
      if (!w) return null;
      const t = thingAtWhere(level, w, (x) => /^(player_start|start_|horde_spawn)/.test(x.type));
      // Somewhere the first player start walks to, near where it was.
      const sp = t ? freeIn(level, c.early.keys(), w.floor).sort(near(w))[0] : undefined;
      if (!t || !sp) return null;
      return { level: moveThing(level, w.floor, t.id, sp), said: `Moved the ${nameOf(t)} from ${xy(w)} to ${xy(sp)}, where it joins the rest of the map.` };
    }
    case 'no-exit':
    case 'exit-unreachable': {
      const sp = keySpot(c, 0);
      if (!sp) return null;
      if (fd.code === 'exit-unreachable' && w) {
        const ex = thingAtWhere(level, w, (t) => t.type === 'exit');
        if (ex) return { level: moveThing(level, w.floor, ex.id, sp), said: `Moved the exit from ${xy(w)} to ${xy(sp)}, where the player can reach it.` };
      }
      return {
        level: withFloor(level, sp.floor, (f) => placeThing(f, 'exit', sp, 0, c.newId('exit'))),
        said: `Put a level exit at ${xy(sp)}, the farthest spot the player can reach.`,
      };
    }
    case 'switch-does-nothing': {
      if (!w) return null;
      const sw = thingAtWhere(level, w, (t) => t.type === 'switch' || t.type === 'button');
      if (!sw) return null;
      return {
        level: withFloor(level, w.floor, (f) => ({ ...f, things: f.things.filter((t) => t.id !== sw.id) })),
        said: `Took away the ${nameOf(sw)} at ${xy(w)}: it was not linked to anything.`,
      };
    }
    case 'needs-secret': {
      if (!w) return null;
      return {
        level: withFloor(level, w.floor, (f) =>
          updateCells(f, [w.y * f.width + w.x], (c) =>
            c.kind === 'floor' && c.door ? { ...c, secret: false, door: { ...c.door, texture: 'door_metal' } } : { ...c, secret: false },
          ),
        ),
        said: `Made the secret door at ${xy(w)} an ordinary door: it was the only way on.`,
      };
    }
    default:
      return null;
  }
}

/**
 * Check, repair what can be repaired, check again; up to `rounds` repairs. Fixes failures only (advice on a hand-made
 * map stays advice). The map is not changed when nothing needed fixing.
 */
export function repairMap(level: Level, opts: PlayableOptions = {}, rounds = 12): Repaired {
  const done: string[] = [];
  let cur = level;
  let result = checkPlayable(cur, opts);
  const tried = new Set<string>();
  for (let n = 0; n < rounds && !result.ok; n++) {
    const c = context(cur, opts);
    if (!c) break;
    let fixed: Fix = null;
    for (const fd of result.failures) {
      const sig = `${fd.code}|${fd.message}`;
      if (tried.has(sig)) continue;
      tried.add(sig);
      fixed = fixOne(cur, fd, c);
      if (fixed) break;
    }
    if (!fixed) break;
    cur = fixed.level;
    done.push(fixed.said);
    result = checkPlayable(cur, opts);
  }
  return { level: done.length ? cur : level, done, result };
}

/** Repair one finding (the Problems panel's "Fix it"): the map after it and what was done, or null when it can't be fixed. */
export function repairOne(level: Level, finding: Finding, opts: PlayableOptions = {}): { level: Level; said: string } | null {
  const c = context(level, opts);
  return c ? fixOne(level, finding, c) : null;
}
