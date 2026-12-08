/**
 * The safety net for a player who is stuck (owner spec, Stage 4.5): the next thing they need (a key, a door, a
 * switch or the exit) and the way there from where they stand, over the open space the game walks in (space.ts).
 *
 * The game asks for it while it runs: after a long time with no progress it shows the goal on screen and the way on
 * the automap, and "I'm stuck" in the pause menu shows it at once. Each player's game works it out from its own
 * place and keys, so it works the same for every player in co-op.
 *
 * (A stand-in until the shared progression solver's nextGoal, src/project/playable/, is ready: the same answer shape.)
 */
import { NO_FLOOR, canStepSpans, cellSpan, columnIndex, spanAt, type Space } from '../project/space';
import type { KeyColor } from '../project/types';

export interface StuckWorld {
  space: Space;
  /** The player's feet (cells, height steps). */
  player: { x: number; y: number; z: number };
  keys: ReadonlySet<KeyColor>;
  doors: readonly { x: number; y: number; floor: number; key: KeyColor | null; remote: boolean; open: number; target: 0 | 1 }[];
  /** Keys still lying about to be picked up. */
  keyPickups: readonly { id: string; color: KeyColor; x: number; y: number; z: number }[];
  switches: readonly { id: string; x: number; y: number; z: number; on: boolean; opens: readonly { floor: number; x: number; y: number }[]; exit: boolean }[];
  exits: readonly { x: number; y: number; z: number }[];
  /** Teleporter pads and where they send the player (feet spots). */
  teleports: readonly { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } }[];
}

export interface StuckGoal {
  /** 'objective': a story step the progression solver found (talk to someone, use something). */
  kind: 'key' | 'door' | 'switch' | 'exit' | 'objective';
  /** What it is, for the screen: "the red key", "the red door", "the switch", "the exit". */
  label: string;
  floor: number;
  /** The middle of its cell (cells), and the floor height there (height steps). */
  x: number;
  y: number;
  z: number;
}

export interface StuckRoute {
  goal: StuckGoal;
  /** The cells from the player's to the goal's, in order (each on its storey). */
  route: { floor: number; x: number; y: number }[];
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const COLOR: Record<KeyColor, string> = { red: 'red', blue: 'blue', yellow: 'yellow' };

/** The open space a spot (feet height) is in, or that of an open cell beside it (a door, a wall's edge). */
function spanOf(space: Space, x: number, y: number, z: number): number {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const s = spanAt(space, cx, cy, z + 0.01);
  if (s >= 0) return s;
  for (const [dx, dy] of N4) {
    const t = spanAt(space, cx + dx, cy + dy, z + 0.01);
    if (t >= 0) return t;
  }
  return -1;
}

/** The next thing the player needs, and the way there; null when there is none (or no way to tell). */
export function nextGoal(w: StuckWorld): StuckRoute | null {
  const sp = w.space;
  const start = spanOf(sp, w.player.x, w.player.y, w.player.z);
  if (start < 0) return null;
  const n = sp.spanCount;
  // Doors that are shut to this player now (a locked one without its key, a switch-only one not opened).
  const shut = new Uint8Array(n);
  const doorAt = new Map<number, StuckWorld['doors'][number]>();
  for (const d of w.doors) {
    const at = cellSpan(sp, d.floor, d.x, d.y);
    if (at < 0) continue;
    doorAt.set(at, d);
    const isOpen = d.open > 0.5 || d.target === 1;
    if (!isOpen && (d.remote || (d.key && !w.keys.has(d.key)))) shut[at] = 1;
  }
  const tele = new Map<number, number[]>();
  for (const t of w.teleports) {
    const a = spanOf(sp, t.from.x, t.from.y, t.from.z);
    const b = spanOf(sp, t.to.x, t.to.y, t.to.z);
    if (a >= 0 && b >= 0) tele.set(a, [...(tele.get(a) ?? []), b]);
  }
  // Breadth first from the player: how far, and the way back.
  const dist = new Int32Array(n).fill(-1);
  const from = new Int32Array(n).fill(-1);
  const queue = [start];
  dist[start] = 0;
  const frontier: number[] = [];
  for (let qi = 0; qi < queue.length; qi++) {
    const s = queue[qi];
    const c = sp.column[s];
    const x = c % sp.width;
    const y = (c - x) / sp.width;
    const next: number[] = [...(tele.get(s) ?? [])];
    for (const [dx, dy] of N4) {
      const nc = columnIndex(sp, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = sp.first[nc]; t < sp.first[nc] + sp.count[nc]; t++) if (canStepSpans(sp, s, t)) next.push(t);
    }
    for (const t of next) {
      if (dist[t] >= 0) continue;
      if (shut[t]) {
        if (!frontier.includes(t)) frontier.push(t);
        continue;
      }
      dist[t] = dist[s] + 1;
      from[t] = s;
      queue.push(t);
    }
  }
  const way = (s: number) => {
    const out: number[] = [];
    for (let t = s; t >= 0; t = from[t]) out.push(t);
    return out.reverse();
  };
  const cellOf = (s: number) => {
    const c = sp.column[s];
    const x = c % sp.width;
    return { floor: sp.floorOf[s] === NO_FLOOR ? 0 : sp.floorOf[s], x, y: (c - x) / sp.width };
  };
  const goalAt = (kind: StuckGoal['kind'], label: string, s: number, spot?: { x: number; y: number; z: number }): StuckRoute => {
    const c = cellOf(s);
    return {
      goal: { kind, label, floor: c.floor, x: spot?.x ?? c.x + 0.5, y: spot?.y ?? c.y + 0.5, z: spot?.z ?? sp.bottom[s] },
      route: way(s).map(cellOf),
    };
  };
  const nearest = <T>(list: readonly T[], spanOfIt: (t: T) => number): { it: T; s: number } | null => {
    let best: { it: T; s: number } | null = null;
    for (const it of list) {
      const s = spanOfIt(it);
      if (s >= 0 && dist[s] >= 0 && (!best || dist[s] < dist[best.s])) best = { it, s };
    }
    return best;
  };
  // 1. The exit, when the player can get there (a door on the way that still needs opening comes first).
  const exit = nearest(w.exits, (e) => spanOf(sp, e.x, e.y, e.z));
  if (exit) {
    for (const s of way(exit.s)) {
      const d = doorAt.get(s);
      if (d && !(d.open > 0.5 || d.target === 1) && (d.key || d.remote))
        return goalAt('door', d.key ? `the ${COLOR[d.key]} door` : 'the door', s, { x: d.x + 0.5, y: d.y + 0.5, z: sp.bottom[s] });
    }
    return goalAt('exit', 'the exit', exit.s, exit.it);
  }
  // 2. A key the player does not have yet, the nearest first.
  const key = nearest(
    w.keyPickups.filter((k) => !w.keys.has(k.color)),
    (k) => spanOf(sp, k.x, k.y, k.z),
  );
  if (key) return goalAt('key', `the ${COLOR[key.it.color]} key`, key.s, key.it);
  // 3. A switch that opens a door still shut (or ends the map).
  const shutDoor = (o: { floor: number; x: number; y: number }) =>
    w.doors.some((d) => d.floor === o.floor && d.x === o.x && d.y === o.y && !(d.open > 0.5 || d.target === 1));
  const sw = nearest(
    w.switches.filter((s) => s.exit || (!s.on && s.opens.some(shutDoor))),
    (s) => spanOf(sp, s.x + 0.5, s.y + 0.5, s.z),
  );
  if (sw) return goalAt('switch', 'the switch', sw.s, { x: sw.it.x + 0.5, y: sw.it.y + 0.5, z: sw.it.z });
  // 4. The nearest shut door: the way on is there (its key or switch is somewhere the player cannot get to yet).
  let door: number | null = null;
  let doorFrom = -1;
  for (const t of frontier) {
    const c = sp.column[t];
    const x = c % sp.width;
    const y = (c - x) / sp.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(sp, x + dx, y + dy);
      if (nc < 0) continue;
      for (let s = sp.first[nc]; s < sp.first[nc] + sp.count[nc]; s++)
        if (dist[s] >= 0 && canStepSpans(sp, s, t) && (door === null || dist[s] < dist[doorFrom])) {
          door = t;
          doorFrom = s;
        }
    }
  }
  if (door !== null) {
    const d = doorAt.get(door)!;
    const r = goalAt('door', d.key ? `the ${COLOR[d.key]} door` : 'the door', doorFrom, { x: d.x + 0.5, y: d.y + 0.5, z: sp.bottom[door] });
    r.route.push(cellOf(door));
    return r;
  }
  return null;
}
