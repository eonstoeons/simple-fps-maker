/**
 * DEVQA / GENSTRESS: an independent "can this map be finished?" oracle for generated maps.
 *
 * Deliberately independent of the editor's own checker (validate.ts progressReach), the generator's check.ts and the
 * playable/ validator: only the space model (space.ts buildSpace: where there is room to stand) and the data model's
 * constants are shared. Everything else (doors, keys, switches, solid objects, difficulty, teleporters, soft-locks) is
 * worked out here from the level data and the runtime's rules (src/runtime/game.ts, player.ts).
 *
 * Model: nodes are spans of open space (one per column and storey); the player steps to a neighbouring column's span
 * when the climb is at most MAX_STEP_UP and there is PLAYER_HEIGHT of room (drops of any height are allowed, one way).
 * A door cell's span is shut until it can be opened: a plain or secret door by hand; a key door with its key; a
 * switch-only (remote) door only by a linked switch or button (which also opens a key door). Items (keys, switches)
 * only ever add to what is open, so reachability is a fixpoint: walk, pick up everything reached, walk again.
 * Solid objects (standing solid props, people, computers) block a cell when the player's centre has no room in it.
 *
 * Soft-locks: (1) a reachable span from which the exit cannot be reached even with every key and switch (a trap), and
 * (2) a reachable span the player can be in while holding only the items every way there needs, from which the exit
 * cannot be reached (e.g. dropping down past a key into the locked part).
 */
import { buildSpace, cellSpan, columnIndex, type Space } from './space';
import { solidRadius } from './presets';
import { floorHazard } from './powers';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Difficulty, type KeyColor, type Level, type Thing } from './types';

const PR = 0.24; // the runtime's PLAYER_RADIUS (src/runtime/player.ts)
const EPS = 1e-4;
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const KEYS: KeyColor[] = ['red', 'blue', 'yellow'];

export type OracleVerdictKind = 'finishable' | 'stuck' | 'softlock' | 'unknown';

export interface OracleResult {
  verdict: OracleVerdictKind;
  /** Plain words, naming the thing. */
  reason: string;
  /** Short key for counting ('key-behind-own-door', 'exit-unreachable', 'softlock-trap'…). */
  kind: string;
  details: string[];
  /** Features the model does not cover that were present on the map. */
  unknowns: string[];
  /** Finishable or not: locked doors the player can never open (key missing, unreachable, behind the door; switch missing…). */
  warnings: string[];
  stats: { spans: number; doors: number; keyDoors: number; remoteDoors: number; keys: number; switches: number; fixpoints: number; softChecks: number };
}

interface Item {
  id: string;
  /** Key colour, or null for a switch. */
  key: KeyColor | null;
  spans: number[];
  label: string;
  at: { x: number; y: number };
}

interface DoorInfo {
  span: number;
  key: KeyColor | null;
  remote: boolean;
  /** Item indices of switches linked to it. */
  openers: number[];
  at: { x: number; y: number; f: number };
}

interface Model {
  sp: Space;
  n: number;
  /** CSR forward edges. */
  off: Int32Array;
  adj: Int32Array;
  roff: Int32Array;
  radj: Int32Array;
  items: Item[];
  doors: DoorInfo[];
  /** Spans a solid object blocks. */
  propBlocked: Uint8Array;
  /** Teleporter span -> destination span. */
  tele: Map<number, number>;
  fixpoints: number;
  /** Columns near solid objects: which of their K × K sample points the player's centre can be at. */
  fine: Map<number, Uint8Array>;
}

const K = 8;
// The runtime's reaches (src/runtime/game.ts): picking up, ending the map at an exit, using a switch.
const PICKUP_REACH = 0.55;
const EXIT_REACH = 0.42;
const USE_REACH = 1.4;

/** Columns near solid objects -> a K×K bit mask of where the player's centre can be (clear of walls and bodies). */
function fineMasks(level: Level, diff: Difficulty | null): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>();
  const W = level.width;
  const H = level.height;
  level.floors.forEach((floor) => {
    const isWall = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || floor.cells[y * W + x].kind !== 'floor';
    const near = new Map<number, { x: number; y: number; R: number }[]>();
    for (const t of floor.things) {
      if (!present(t, diff)) continue;
      let r = 0;
      if (t.type === 'decoration') r = solidRadius(t);
      else if (t.type === 'npc') r = 0.3;
      else if (t.type === 'computer') r = 0.32;
      if (r <= 0) continue;
      const R = r + PR;
      const reach = Math.ceil(R) + 1;
      for (let cy = Math.floor(t.y) - reach; cy <= Math.floor(t.y) + reach; cy++)
        for (let cx = Math.floor(t.x) - reach; cx <= Math.floor(t.x) + reach; cx++) {
          if (isWall(cx, cy)) continue;
          const c = cy * W + cx;
          const list = near.get(c);
          if (list) list.push({ x: t.x, y: t.y, R });
          else near.set(c, [{ x: t.x, y: t.y, R }]);
        }
    }
    for (const [c, bodies] of near) {
      const cx = c % W;
      const cy = (c - cx) / W;
      const mask = out.get(c) ?? new Uint8Array(K * K).fill(1);
      for (let j = 0; j < K; j++)
        for (let i = 0; i < K; i++) {
          const px = cx + (i + 0.5) / K;
          const py = cy + (j + 0.5) / K;
          let free = true;
          for (let dy = -1; dy <= 1 && free; dy++)
            for (let dx = -1; dx <= 1 && free; dx++) {
              if ((dx || dy) && isWall(cx + dx, cy + dy)) {
                const qx = Math.max(cx + dx - px, 0, px - (cx + dx + 1));
                const qy = Math.max(cy + dy - py, 0, py - (cy + dy + 1));
                if (Math.hypot(qx, qy) < PR - EPS) free = false;
              }
            }
          for (const b of bodies) if (free && Math.hypot(px - b.x, py - b.y) < b.R - EPS) free = false;
          if (!free) mask[j * K + i] = 0;
        }
      out.set(c, mask);
    }
  });
  return out;
}

/**
 * Spans from which the player can touch a thing (within `reach` of it): its own cell's span when the player's centre
 * can get near enough there, else a neighbouring cell's at about the same height.
 */
function touchSpans(sp: Space, fine: Map<number, Uint8Array>, f: number, t: Thing, reach: number): number[] {
  const x0 = Math.floor(t.x);
  const y0 = Math.floor(t.y);
  const own = cellSpan(sp, f, x0, y0);
  const okIn = (cx: number, cy: number) => {
    const c = columnIndex(sp, cx, cy);
    if (c < 0) return false;
    const mask = fine.get(c);
    if (mask === undefined) return Math.max(0, Math.abs(t.x - (cx + 0.5)) - 0.5) ** 2 + Math.max(0, Math.abs(t.y - (cy + 0.5)) - 0.5) ** 2 < reach * reach;
    for (let j = 0; j < K; j++)
      for (let i = 0; i < K; i++) if (mask[j * K + i] && Math.hypot(cx + (i + 0.5) / K - t.x, cy + (j + 0.5) / K - t.y) <= reach) return true;
    return false;
  };
  if (own >= 0 && okIn(x0, y0)) return [own];
  const out: number[] = [];
  const z = own >= 0 ? sp.bottom[own] : NaN;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const s = cellSpan(sp, f, x0 + dx, y0 + dy);
    if (s >= 0 && (Number.isNaN(z) || Math.abs(sp.bottom[s] - z) <= 1) && okIn(x0 + dx, y0 + dy)) out.push(s);
  }
  return out;
}

const present = (t: Thing, d: Difficulty | null) => d === null || t.props[d] !== false;

function stepOk(sp: Space, from: number, to: number, s: number, t: number): boolean {
  if (to - from > MAX_STEP_UP + EPS) return false;
  return Math.min(sp.top[s], sp.top[t]) - Math.max(from, to) >= PLAYER_HEIGHT - EPS;
}

/** Own step rule (same limits as the runtime Mover): plain floors, water climb-out heights and both ends of a lift. */
function canStep(sp: Space, s: number, t: number): boolean {
  const fs = [sp.bottom[s]];
  const ft = [sp.bottom[t]];
  if (!Number.isNaN(sp.climbTop[s])) fs.push(sp.climbTop[s]);
  if (!Number.isNaN(sp.liftTop[s])) fs.push(sp.liftTop[s]);
  if (!Number.isNaN(sp.climbTop[t])) ft.push(sp.climbTop[t]);
  if (!Number.isNaN(sp.liftTop[t])) ft.push(sp.liftTop[t]);
  for (const a of fs) for (const b of ft) if (stepOk(sp, a, b, s, t)) return true;
  return false;
}

function buildModel(level: Level, diff: Difficulty | null, unknowns: Set<string>, opts: { props: boolean; hidden: boolean }): Model {
  const sp = buildSpace(level);
  const n = sp.spanCount;
  const W = sp.width;
  // Solid objects (standing solid props, people, computers): where the player's centre can be, sampled K × K per cell
  // round each object (the runtime's Mover keeps the player's circle out of walls and out of every solid body).
  const fine = opts.props ? fineMasks(level, diff) : new Map<number, Uint8Array>();
  const FULL = new Uint8Array(K * K).fill(1);
  const maskOf = (c: number) => fine.get(c) ?? FULL;
  const crossOk = (c: number, nc: number, dx: number, dy: number) => {
    if (!fine.has(c) && !fine.has(nc)) return true;
    const a = maskOf(c);
    const b = maskOf(nc);
    for (let k = 0; k < K; k++) {
      const [ai, aj, bi, bj] = dx === 1 ? [K - 1, k, 0, k] : dx === -1 ? [0, k, K - 1, k] : dy === 1 ? [k, K - 1, k, 0] : [k, 0, k, K - 1];
      if (a[aj * K + ai] && b[bj * K + bi]) return true;
    }
    return false;
  };
  // Edges.
  const tmp: number[] = [];
  for (let s = 0; s < n; s++) {
    const c = sp.column[s];
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nc = columnIndex(sp, x + dx, y + dy);
      if (nc < 0) continue;
      if (!crossOk(c, nc, dx, dy)) continue;
      for (let t = sp.first[nc]; t < sp.first[nc] + sp.count[nc]; t++) if (canStep(sp, s, t)) tmp.push(s, t);
    }
  }
  const m = tmp.length / 2;
  const off = new Int32Array(n + 1);
  const roff = new Int32Array(n + 1);
  for (let e = 0; e < m; e++) {
    off[tmp[2 * e] + 1]++;
    roff[tmp[2 * e + 1] + 1]++;
  }
  for (let i = 0; i < n; i++) {
    off[i + 1] += off[i];
    roff[i + 1] += roff[i];
  }
  const adj = new Int32Array(m);
  const radj = new Int32Array(m);
  const fo = off.slice(0, n);
  const fr = roff.slice(0, n);
  for (let e = 0; e < m; e++) {
    const s = tmp[2 * e];
    const t = tmp[2 * e + 1];
    adj[fo[s]++] = t;
    radj[fr[t]++] = s;
  }

  // Items: keys (and key artifacts), switches and buttons.
  const items: Item[] = [];
  const keyItem = new Map<KeyColor, number>();
  const switchItem = new Map<string, number>();
  const spanOfThing = (f: number, t: Thing) => cellSpan(sp, f, Math.floor(t.x), Math.floor(t.y));
  const touch = (f: number, t: Thing, reach: number) => touchSpans(sp, fine, f, t, reach);
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (!present(t, diff)) continue;
      const hidden = t.props.hidden === true;
      const k = t.type.startsWith('key_')
        ? (t.type.slice(4) as KeyColor)
        : t.type === 'artifact' && t.props.collect !== false
          ? (t.props.key as KeyColor)
          : null;
      if (k && KEYS.includes(k)) {
        if (hidden) {
          unknowns.add(`hidden ${k} key`);
          if (!opts.hidden) continue;
        }
        const ss = touch(f, t, PICKUP_REACH);
        let ix = keyItem.get(k);
        if (ix === undefined) {
          ix = items.length;
          items.push({ id: `key:${k}`, key: k, spans: [], label: `${k} key`, at: { x: Math.floor(t.x), y: Math.floor(t.y) } });
          keyItem.set(k, ix);
        }
        items[ix].spans.push(...ss);
      }
      if ((t.type === 'switch' || t.type === 'button') && t.links?.length) {
        if (t.type === 'button') unknowns.add('button (timed door)');
        if (hidden) unknowns.add('hidden switch');
        switchItem.set(`${f}:${t.id}`, items.length);
        items.push({
          id: `sw:${t.id}`,
          key: null,
          spans: touch(f, t, USE_REACH),
          label: `switch at (${Math.floor(t.x)}, ${Math.floor(t.y)})`,
          at: { x: Math.floor(t.x), y: Math.floor(t.y) },
        });
      }
    }
  });
  // Doors.
  const doors: DoorInfo[] = [];
  level.floors.forEach((floor, f) => {
    const linkers = new Map<string, number[]>();
    for (const t of floor.things) {
      const ix = switchItem.get(`${f}:${t.id}`);
      if (ix === undefined) continue;
      for (const l of t.links ?? []) {
        const key = `${l.x},${l.y}`;
        linkers.set(key, [...(linkers.get(key) ?? []), ix]);
      }
    }
    floor.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || !c.door) return;
      const x = i % floor.width;
      const y = (i - x) / floor.width;
      const s = cellSpan(sp, f, x, y);
      if (s < 0) return;
      doors.push({ span: s, key: c.door.key, remote: !!c.door.remote, openers: linkers.get(`${x},${y}`) ?? [], at: { x, y, f } });
    });
  });

  // Cells with no room at all for the player's centre.
  const propBlocked = new Uint8Array(n);
  for (const [c, mask] of fine)
    if (!mask.some((v) => v)) for (let k = sp.first[c]; k < sp.first[c] + sp.count[c]; k++) if (!(sp.flags[k] & 2)) propBlocked[k] = 1;

  // Teleporters.
  const tele = new Map<number, number>();
  const dests = new Map<string, { f: number; t: Thing }>();
  level.floors.forEach((floor, f) => floor.things.forEach((t) => t.type === 'teleport_dest' && present(t, diff) && dests.set(t.id, { f, t })));
  level.floors.forEach((floor, f) =>
    floor.things.forEach((t) => {
      if (t.type !== 'teleporter' || !present(t, diff)) return;
      const d = dests.get(String(t.props.to ?? ''));
      if (!d) return;
      unknowns.add('teleporter (modelled as a one-way link)');
      const a = spanOfThing(f, t);
      const b = spanOfThing(d.f, d.t);
      if (a >= 0 && b >= 0) tele.set(a, b);
    }),
  );
  for (let s = 0; s < n; s++) if (!Number.isNaN(sp.liftTop[s])) unknowns.add('lift (either end assumed usable)');
  for (const e of level.story?.events ?? [])
    for (const a of e.actions as { do: string; item?: string }[]) {
      if (a.do === 'door') unknowns.add('an event opens or shuts a door');
      if (a.do === 'give' && typeof a.item === 'string' && a.item.startsWith('key')) unknowns.add('an event gives a key');
    }
  return { sp, n, off, adj, roff, radj, items, doors, propBlocked, tele, fixpoints: 0, fine };
}

type Inv = Uint8Array; // per item: 1 = held

function blockedFor(M: Model, inv: Inv, exclude?: number): Uint8Array {
  const b = M.propBlocked.slice();
  for (const d of M.doors) {
    const open = (!d.remote && (!d.key || hasKey(M, inv, d.key))) || d.openers.some((o) => inv[o] === 1);
    if (!open) b[d.span] = 1;
  }
  if (exclude !== undefined) b[exclude] = 0;
  return b;
}

function hasKey(M: Model, inv: Inv, k: KeyColor): boolean {
  const ix = M.items.findIndex((i) => i.key === k);
  return ix >= 0 && inv[ix] === 1;
}

/** Forward walk from `starts`, not into blocked spans (a start itself is always fine). */
function walk(M: Model, starts: number[], blocked: Uint8Array): Uint8Array {
  const seen = new Uint8Array(M.n);
  const stack: number[] = [];
  for (const s of starts)
    if (s >= 0 && !seen[s]) {
      seen[s] = 1;
      stack.push(s);
    }
  while (stack.length) {
    const s = stack.pop()!;
    const tp = M.tele.get(s);
    if (tp !== undefined && !seen[tp] && !blocked[tp]) {
      seen[tp] = 1;
      stack.push(tp);
    }
    for (let e = M.off[s]; e < M.off[s + 1]; e++) {
      const t = M.adj[e];
      if (seen[t] || blocked[t]) continue;
      seen[t] = 1;
      stack.push(t);
    }
  }
  return seen;
}

/** Backward walk: spans that can get to one of `targets`. */
function walkBack(M: Model, targets: number[], blocked: Uint8Array): Uint8Array {
  const seen = new Uint8Array(M.n);
  const stack: number[] = [];
  const rtele = new Map<number, number[]>();
  for (const [a, b] of M.tele) rtele.set(b, [...(rtele.get(b) ?? []), a]);
  for (const s of targets)
    if (s >= 0 && !seen[s]) {
      seen[s] = 1;
      stack.push(s);
    }
  while (stack.length) {
    const t = stack.pop()!;
    for (const a of rtele.get(t) ?? [])
      if (!seen[a] && !blocked[a]) {
        seen[a] = 1;
        stack.push(a);
      }
    for (let e = M.roff[t]; e < M.roff[t + 1]; e++) {
      const s = M.radj[e];
      if (seen[s] || blocked[s]) continue;
      seen[s] = 1;
      stack.push(s);
    }
  }
  return seen;
}

/** Walk, pick up every item reached, walk again, until nothing new. `never`: items that can not be picked up. */
function fixpoint(M: Model, starts: number[], inv0: Inv, never?: Set<number>): { reach: Uint8Array; inv: Inv; stages: number } {
  M.fixpoints++;
  const inv = inv0.slice();
  let stages = 0;
  for (;;) {
    stages++;
    const reach = walk(M, starts, blockedFor(M, inv));
    let changed = false;
    M.items.forEach((it, ix) => {
      if (inv[ix] || never?.has(ix)) return;
      if (it.spans.some((s) => reach[s])) {
        inv[ix] = 1;
        changed = true;
      }
    });
    if (!changed) return { reach, inv, stages };
  }
}

function thingSpans(level: Level, sp: Space, diff: Difficulty | null, test: (t: Thing) => boolean, hiddenToo = true): { t: Thing; f: number; span: number }[] {
  const out: { t: Thing; f: number; span: number }[] = [];
  level.floors.forEach((floor, f) => {
    for (const t of floor.things)
      if (test(t) && present(t, diff) && (hiddenToo || t.props.hidden !== true)) out.push({ t, f, span: cellSpan(sp, f, Math.floor(t.x), Math.floor(t.y)) });
  });
  return out;
}

const where = (t: Thing) => `(${Math.floor(t.x)}, ${Math.floor(t.y)})`;

interface Verdict {
  verdict: OracleVerdictKind;
  reason: string;
  kind: string;
  details: string[];
  /** Locked doors that can never be opened, on a map that can still be finished. */
  warnings?: string[];
}

/** Campaign and co-op: can the exit be reached, from the player start (and each co-op start)? Then soft-locks. */
function campaignOnce(level: Level, diff: Difficulty | null, unknowns: Set<string>, coop: boolean, props = true, hidden = false): { v: Verdict; M: Model } {
  const M = buildModel(level, diff, unknowns, { props, hidden });
  const sp = M.sp;
  const details: string[] = [];
  const startT = thingSpans(level, sp, diff, (t) => t.type === 'player_start')[0];
  if (!startT) return { v: { verdict: 'stuck', reason: 'no player start', kind: 'no-start', details }, M };
  if (startT.span < 0)
    return { v: { verdict: 'stuck', reason: `the player start ${where(startT.t)} is not on open floor`, kind: 'start-in-wall', details }, M };
  const exits = thingSpans(level, sp, diff, (t) => t.type === 'exit' || (t.type === 'switch' && t.props.exit === true), hidden);
  if (!exits.length) return { v: { verdict: 'stuck', reason: 'no exit', kind: 'no-exit', details }, M };
  const exitSpans = exits.flatMap((e) => touchSpans(sp, M.fine, e.f, e.t, e.t.type === 'exit' ? EXIT_REACH : USE_REACH));
  if (!exitSpans.length) return { v: { verdict: 'stuck', reason: `the exit ${where(exits[0].t)} is not on open floor`, kind: 'exit-in-wall', details }, M };
  // Required objectives that point at a thing: get to it. Other kinds: not modelled.
  const objThings: number[] = [];
  for (const o of level.story?.objectives ?? []) {
    if (o.optional || o.goal === 'exit') continue;
    const th = o.thing ? thingSpans(level, sp, diff, (t) => t.id === o.thing)[0] : undefined;
    if (th && th.span >= 0 && ['take', 'reach', 'read', 'kill'].includes(o.goal)) objThings.push(th.span);
    else unknowns.add(`objective "${o.goal}"`);
  }
  const none = new Uint8Array(M.items.length);
  const F = fixpoint(M, [startT.span], none);
  const exitOk = exitSpans.some((s) => F.reach[s]);
  const objOk = objThings.every((s) => F.reach[s]);
  if (!exitOk || !objOk) return { v: diagnose(level, M, startT.span, exitSpans, F, details, objOk), M };

  // Co-op starts: each must be able to finish too (normally: get to the player start's part of the map).
  if (coop) {
    const back = walkBack(M, [startT.span], blockedFor(M, none, startT.span));
    for (const c of thingSpans(level, sp, diff, (t) => t.type === 'start_coop')) {
      if (c.span < 0) return { v: { verdict: 'stuck', reason: `a co-op start ${where(c.t)} is not on open floor`, kind: 'coop-start-in-wall', details }, M };
      if (back[c.span]) continue;
      const G = fixpoint(M, [c.span], none);
      if (!exitSpans.some((s) => G.reach[s]))
        return { v: { verdict: 'stuck', reason: `a co-op start ${where(c.t)} cannot get to the exit`, kind: 'coop-start-cut-off', details }, M };
    }
  }

  // Soft-locks; and doors that never open (warnings).
  const warnings = neverOpen(M, startT.span, F);
  // Pickups the player can never get to (weapons, ammunition, health, armor, power-ups).
  for (const p of thingSpans(level, sp, diff, (t) => /^(weapon_|ammo_|pickup_|power_)/.test(t.type), false))
    if (p.span < 0 || !touchSpans(sp, M.fine, p.f, p.t, PICKUP_REACH).some((k) => F.reach[k]))
      warnings.push(`item-unreachable: ${p.t.type} at ${where(p.t)}${p.span < 0 ? ' (in a wall)' : ''}`);
  const soft = softlocks(M, startT.span, exitSpans, F);
  if (soft) return { v: { verdict: 'softlock', reason: soft.reason, kind: soft.kind, details: soft.details, warnings }, M };
  return { v: { verdict: 'finishable', reason: 'the exit can be reached', kind: 'ok', details, warnings }, M };
}

/** Spans blocked when every door is open except those `shut` picks (solid objects always block). */
function shutOnly(M: Model, shut: (d: DoorInfo) => boolean): Uint8Array {
  const b = M.propBlocked.slice();
  for (const d of M.doors) if (shut(d)) b[d.span] = 1;
  return b;
}

/** Why one locked door can never be opened (or null if it can be, holding what F holds). */
function whyShut(M: Model, start: number, d: DoorInfo, F: { reach: Uint8Array; inv: Inv }, reachAll: Uint8Array): { kind: string; reason: string } | null {
  const at = `(${d.at.x}, ${d.at.y})`;
  if (d.openers.some((o) => F.inv[o])) return null;
  if (!d.remote && (!d.key || hasKey(M, F.inv, d.key))) return null;
  // A switch can open it.
  if (d.openers.length) {
    if (!d.openers.some((o) => M.items[o].spans.some((s) => reachAll[s])))
      return { kind: 'switch-unreachable', reason: `the switch for the door at ${at} is unreachable` };
    const r = walk(
      M,
      [start],
      shutOnly(M, (x) => x === d),
    );
    if (!d.openers.some((o) => M.items[o].spans.some((s) => r[s])))
      return { kind: 'switch-behind-own-door', reason: `the switch for the door at ${at} is behind that door` };
    if (d.remote || !d.key) return { kind: 'switch-locked-away', reason: `the switch for the door at ${at} is behind another locked door` };
  }
  if (d.remote) return { kind: 'switch-missing', reason: `switch-only door at ${at} has no switch` };
  const k = d.key!;
  const ix = M.items.findIndex((i) => i.key === k);
  if (ix < 0) return { kind: 'key-missing', reason: `${k} key missing (${k} door at ${at})` };
  const it = M.items[ix];
  if (!it.spans.some((s) => reachAll[s]))
    return { kind: 'key-unreachable', reason: `${k} key unreachable (key at (${it.at.x}, ${it.at.y}), cut off even with every door open)` };
  const r = walk(
    M,
    [start],
    shutOnly(M, (x) => x.key === k && !x.openers.length),
  );
  if (!it.spans.some((s) => r[s]))
    return { kind: 'key-behind-own-door', reason: `${k} key behind the ${k} door (key at (${it.at.x}, ${it.at.y}), door at ${at})` };
  const lacking = M.items.filter((_, j) => !F.inv[j] && j !== ix).map((i) => i.label);
  return { kind: 'key-locked-away', reason: `${k} key locked away (key at (${it.at.x}, ${it.at.y}); also not to be had: ${lacking.join(', ') || 'nothing'})` };
}

function diagnose(level: Level, M: Model, start: number, exitSpans: number[], F: { reach: Uint8Array; inv: Inv }, details: string[], objOk: boolean): Verdict {
  // Every door open (keys and switches that do not exist included): only the layout and solid objects stop the player.
  const reachAll = walk(M, [start], M.propBlocked);
  const exitAll = exitSpans.some((s) => reachAll[s]);
  if (!exitAll) {
    details.push(`reached ${count(reachAll)} of ${M.n} spans with every door open; ${count(F.reach)} as the game allows`);
    return {
      verdict: 'stuck',
      reason: objOk ? 'exit unreachable (even with every door open)' : 'an objective is unreachable',
      kind: objOk ? 'exit-unreachable' : 'objective-unreachable',
      details,
    };
  }
  // The exit is behind locked doors: the shut doors that matter (the exit is cut off with that door alone shut), and why.
  const problems: { kind: string; reason: string }[] = [];
  const shut = M.doors.filter((d) => whyShut(M, start, d, F, reachAll));
  for (const d of shut) {
    const sameLock = (x: DoorInfo) => (d.key && !d.remote ? x.key === d.key && !x.remote && !x.openers.length : x === d);
    if (exitSpans.some((s) => walk(M, [start], shutOnly(M, sameLock))[s])) continue;
    const why = whyShut(M, start, d, F, reachAll)!;
    if (!problems.some((p) => p.reason === why.reason)) problems.push(why);
  }
  if (!problems.length) {
    details.push(
      `held: ${
        M.items
          .filter((_, j) => F.inv[j])
          .map((i) => i.label)
          .join(', ') || 'nothing'
      }`,
    );
    return { verdict: 'stuck', reason: 'exit behind locked doors (no single missing key or switch found)', kind: 'locked-other', details };
  }
  details.push(...problems.slice(1).map((p) => p.reason));
  void level;
  return { verdict: 'stuck', reason: problems[0].reason, kind: problems[0].kind, details };
}

/** Locked doors the player can never open on a map that can be finished (a door to nowhere for the player): warnings. */
function neverOpen(M: Model, start: number, F: { reach: Uint8Array; inv: Inv }): string[] {
  const reachAll = walk(M, [start], M.propBlocked);
  const out: string[] = [];
  for (const d of M.doors) {
    if (!F.reach[d.span]) {
      // A door the player can not even get to: only worth a word if it is beside somewhere they can get to.
      let beside = false;
      for (let e = M.roff[d.span]; e < M.roff[d.span + 1]; e++) if (F.reach[M.radj[e]]) beside = true;
      if (!beside) continue;
    }
    const w = whyShut(M, start, d, F, reachAll);
    if (w) out.push(`${w.kind}: ${w.reason}`);
  }
  return out;
}

const count = (a: Uint8Array) => a.reduce((n, v) => n + v, 0);

function softlocks(
  M: Model,
  start: number,
  exitSpans: number[],
  F: { reach: Uint8Array; inv: Inv },
): { kind: string; reason: string; details: string[] } | null {
  const sp = M.sp;
  const at = (s: number) => {
    const c = sp.column[s];
    return `(${c % sp.width}, ${Math.floor(c / sp.width)})`;
  };
  // (1) Traps: reachable, but the exit is out of reach from there even with everything open.
  // (Every door open, keys and switches that do not exist included.)
  const goodAll = walkBack(M, exitSpans, M.propBlocked);
  const traps: number[] = [];
  for (let s = 0; s < M.n; s++) if (F.reach[s] && !goodAll[s]) traps.push(s);
  if (traps.length) {
    // Report the trap nearest the way in: one whose span is entered from a good span.
    const entry = traps.find((t) => {
      for (let e = M.roff[t]; e < M.roff[t + 1]; e++) if (goodAll[M.radj[e]] && F.reach[M.radj[e]]) return true;
      return false;
    });
    const s = entry ?? traps[0];
    const h = sp.bottom[s];
    // A pit of lava, acid or slime is a death trap (the player dies and starts again), not a soft-lock.
    const hurts = (k: number) => {
      const c = sp.level.floors[sp.floorOf[k]]?.cells[sp.column[k]];
      return !!c && (!!floorHazard(c) || !!c.water?.hazard);
    };
    const deadly = traps.every(hurts);
    return {
      kind: deadly ? 'softlock-trap-hazard' : 'softlock-trap',
      reason: `soft-lock: the player can get to ${at(s)} (floor height ${h}) and never get back to the exit (${traps.length} span${traps.length === 1 ? '' : 's'} trap the player)`,
      details: traps.slice(0, 6).map(at),
    };
  }
  // (2) Exact over what the player holds: one layer per set of items held (picking an item up, or pulling a switch, is
  // the player's choice, so a careless player who walks past one is covered). Forward: where each set can be. Backward,
  // largest sets first: from where the exit can still be reached with that set (picking up more on the way).
  const nI = M.items.length;
  if (!nI) return null;
  const pop = (m: number) => {
    let c = 0;
    for (let v = m; v; v &= v - 1) c++;
    return c;
  };
  const invOf = (m: number) => {
    const inv = new Uint8Array(nI);
    for (let i = 0; i < nI; i++) if (m & (1 << i)) inv[i] = 1;
    return inv;
  };
  const layers = new Map<number, { entry: number[]; fwd: Uint8Array | null; good: Uint8Array | null }>();
  layers.set(0, { entry: [start], fwd: null, good: null });
  const order: number[] = [];
  const queue = [0];
  while (queue.length) {
    queue.sort((p, q) => pop(p) - pop(q));
    const m = queue.shift()!;
    order.push(m);
    if (nI > 24 || order.length > 256) {
      (M as Model & { softCapped?: boolean }).softCapped = true;
      return null;
    }
    const L = layers.get(m)!;
    L.fwd = walk(M, L.entry, blockedFor(M, invOf(m)));
    for (let i = 0; i < nI; i++) {
      if (m & (1 << i)) continue;
      const got = M.items[i].spans.filter((k) => L.fwd![k]);
      if (!got.length) continue;
      const m2 = m | (1 << i);
      let L2 = layers.get(m2);
      if (!L2) {
        L2 = { entry: [], fwd: null, good: null };
        layers.set(m2, L2);
        queue.push(m2);
      }
      L2.entry.push(...got);
    }
  }
  for (const m of [...order].reverse()) {
    const L = layers.get(m)!;
    const blocked = blockedFor(M, invOf(m));
    const seeds = [...exitSpans];
    for (let i = 0; i < nI; i++) {
      if (m & (1 << i)) continue;
      const up = layers.get(m | (1 << i));
      if (up?.good) for (const k of M.items[i].spans) if (up.good[k]) seeds.push(k);
    }
    L.good = walkBack(M, seeds, blocked);
    for (let k = 0; k < M.n; k++)
      if (L.fwd![k] && !L.good[k]) {
        const held = M.items.filter((_, j) => m & (1 << j)).map((i) => i.label);
        const lacking = M.items.filter((_, j) => !(m & (1 << j))).map((i) => i.label);
        return {
          kind: 'softlock-missing-item',
          reason: `soft-lock: the player can get to ${at(k)} holding ${held.join(', ') || 'nothing'} and can no longer reach the exit (not held: ${lacking.join(', ')})`,
          details: [`${order.length} sets of items held`],
        };
      }
  }
  (M as Model & { softChecks?: number }).softChecks = order.length;
  return null;
}

/** Deathmatch, team and horde: the arena is one connected place, and every start, entry and objective is joined to it. */
function versusOnce(level: Level, diff: Difficulty | null, unknowns: Set<string>): { v: Verdict; M: Model; arenaShare: number } {
  const M = buildModel(level, diff, unknowns, { props: true, hidden: false });
  const sp = M.sp;
  const details: string[] = [];
  const isStart = (t: Thing) => ['start_dm', 'start_red', 'start_blue', 'horde_spawn', 'player_start', 'start_coop'].includes(t.type);
  const isGoal = (t: Thing) => ['flag_red', 'flag_blue', 'mp_hill', 'mp_point'].includes(t.type);
  const starts = thingSpans(level, sp, diff, isStart);
  if (!starts.length) return { v: { verdict: 'stuck', reason: 'no starts', kind: 'no-start', details }, M, arenaShare: 0 };
  const bad = starts.find((s) => s.span < 0);
  if (bad)
    return {
      v: { verdict: 'stuck', reason: `a ${bad.t.type.replace(/_/g, ' ')} ${where(bad.t)} is not on open floor`, kind: 'start-in-wall', details },
      M,
      arenaShare: 0,
    };
  const F = fixpoint(
    M,
    starts.map((s) => s.span),
    new Uint8Array(M.items.length),
  );
  const blocked = blockedFor(M, F.inv);
  // The main area: the biggest set of spans that can all get to each other (Tarjan, iterative).
  const comp = sccs(M, F.reach, blocked);
  const sizes = new Map<number, number>();
  for (let s = 0; s < M.n; s++) if (comp[s] >= 0) sizes.set(comp[s], (sizes.get(comp[s]) ?? 0) + 1);
  let main = -1;
  let best = 0;
  for (const [c, z] of sizes)
    if (z > best) {
      best = z;
      main = c;
    }
  const mainSpans: number[] = [];
  for (let s = 0; s < M.n; s++) if (comp[s] === main) mainSpans.push(s);
  // Share of the floor (not roof) spans that are in the main area.
  let floorSpans = 0;
  let inMain = 0;
  for (let s = 0; s < M.n; s++) {
    if (sp.flags[s] & 2) continue; // SPAN_ROOF
    floorSpans++;
    if (comp[s] === main) inMain++;
  }
  const toMain = walkBack(M, mainSpans, blocked);
  const fromMain = walk(M, mainSpans, blocked);
  for (const s of starts)
    if (!toMain[s.span])
      return {
        v: { verdict: 'stuck', reason: `a ${s.t.type.replace(/_/g, ' ')} ${where(s.t)} cannot get to the main area`, kind: `${s.t.type}-cut-off`, details },
        M,
        arenaShare: inMain / Math.max(1, floorSpans),
      };
  for (const g of thingSpans(level, sp, diff, isGoal))
    if (g.span < 0 || !fromMain[g.span])
      return {
        v: {
          verdict: 'stuck',
          reason: `the ${g.t.type.replace(/_/g, ' ')} ${where(g.t)} cannot be reached from the main area`,
          kind: `${g.t.type}-unreachable`,
          details,
        },
        M,
        arenaShare: inMain / Math.max(1, floorSpans),
      };
  return { v: { verdict: 'finishable', reason: 'every start reaches the main area', kind: 'ok', details }, M, arenaShare: inMain / Math.max(1, floorSpans) };
}

function sccs(M: Model, within: Uint8Array, blocked: Uint8Array): Int32Array {
  const n = M.n;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const comp = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  const callS: number[] = [];
  const callE: number[] = [];
  let idx = 0;
  let nc = 0;
  const ok = (t: number) => within[t] && !blocked[t];
  for (let r = 0; r < n; r++) {
    if (!within[r] || index[r] >= 0) continue;
    callS.push(r);
    callE.push(M.off[r]);
    index[r] = low[r] = idx++;
    stack.push(r);
    onStack[r] = 1;
    while (callS.length) {
      const v = callS[callS.length - 1];
      const e = callE[callE.length - 1];
      if (e < M.off[v + 1]) {
        callE[callE.length - 1]++;
        const w = M.adj[e];
        if (!ok(w)) continue;
        if (index[w] < 0) {
          index[w] = low[w] = idx++;
          stack.push(w);
          onStack[w] = 1;
          callS.push(w);
          callE.push(M.off[w]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      if (low[v] === index[v]) {
        for (;;) {
          const w = stack.pop()!;
          onStack[w] = 0;
          comp[w] = nc;
          if (w === v) break;
        }
        nc++;
      }
      callS.pop();
      callE.pop();
      if (callS.length) {
        const u = callS[callS.length - 1];
        low[u] = Math.min(low[u], low[v]);
      }
    }
  }
  return comp;
}

const RANK: Record<OracleVerdictKind, number> = { finishable: 0, unknown: 1, softlock: 2, stuck: 3 };

/**
 * The oracle. `mode`: the generator's mode. Difficulty: every difficulty whose things differ is checked (the worst
 * counts), as a player may pick any.
 */
export function oracle(level: Level, mode: string): OracleResult {
  const unknowns = new Set<string>();
  const versus = mode === 'deathmatch' || mode === 'team' || mode === 'horde';
  const flagged = level.floors.some((f) =>
    f.things.some(
      (t) =>
        DIFFS.some((d) => t.props[d] === false) &&
        (t.type === 'player_start' ||
          t.type === 'exit' ||
          t.type.startsWith('key_') ||
          t.type === 'switch' ||
          t.type === 'button' ||
          t.type.startsWith('start_') ||
          t.type === 'horde_spawn' ||
          t.type === 'teleporter' ||
          t.type === 'teleport_dest' ||
          t.type === 'artifact' ||
          t.type === 'npc' ||
          t.type === 'computer' ||
          (t.type === 'decoration' && t.props.solid === true)),
    ),
  );
  const diffs: (Difficulty | null)[] = flagged ? DIFFS : [null];
  let worst: { v: Verdict; M: Model; d: Difficulty | null } | null = null;
  let arena = 1;
  for (const d of diffs) {
    let r: { v: Verdict; M: Model };
    if (versus) {
      const x = versusOnce(level, d, unknowns);
      arena = Math.min(arena, x.arenaShare);
      r = x;
    } else {
      r = campaignOnce(level, d, unknowns, mode === 'coop');
      // A stuck map that only a hidden key or exit would save: not modelled (shown by an event).
      if (r.v.verdict === 'stuck' && [...unknowns].some((u) => u.startsWith('hidden'))) {
        const h = campaignOnce(level, d, unknowns, mode === 'coop', true, true);
        if (h.v.verdict !== 'stuck') r = { v: { ...r.v, verdict: 'unknown', reason: `needs a hidden thing shown by an event: ${r.v.reason}` }, M: r.M };
      }
      // Stuck or soft-locked only because of solid objects: say so (they are what to look at).
      if (r.v.verdict === 'stuck' || r.v.verdict === 'softlock') {
        const np = campaignOnce(level, d, new Set(), mode === 'coop', false);
        if (RANK[np.v.verdict] < RANK[r.v.verdict])
          r = { ...r, v: { ...r.v, kind: `prop-blocks/${r.v.kind}`, reason: `solid objects block the way: ${r.v.reason}` } };
      }
    }
    if (!worst || RANK[r.v.verdict] > RANK[worst.v.verdict]) worst = { ...r, d };
    if (worst.v.verdict === 'stuck') break;
  }
  const w = worst!;
  const M = w.M as Model & { softChecks?: number; softCapped?: boolean };
  if (M.softCapped) unknowns.add('soft-lock check capped (80 spots)');
  if (versus) w.v.details.push(`arena share ${arena.toFixed(3)}`);
  return {
    verdict: w.v.verdict,
    reason: (w.d && flagged && w.v.verdict !== 'finishable' ? `on ${w.d}: ` : '') + w.v.reason,
    kind: w.v.kind,
    details: w.v.details,
    unknowns: [...unknowns],
    warnings: w.v.warnings ?? [],
    stats: {
      spans: M.n,
      doors: M.doors.length,
      keyDoors: M.doors.filter((d) => d.key).length,
      remoteDoors: M.doors.filter((d) => d.remote).length,
      keys: M.items.filter((i) => i.key).length,
      switches: M.items.filter((i) => !i.key).length,
      fixpoints: M.fixpoints,
      softChecks: M.softChecks ?? 0,
    },
  };
}

/** For looking at a map by hand: which cells the player reaches from the start (picking up keys and switches as found). */
export function oracleReach(level: Level): { reach: Uint8Array; held: string[]; width: number } {
  const M = buildModel(level, null, new Set(), { props: true, hidden: false });
  const st = level.floors[0].things.find((t) => t.type === 'player_start');
  const out = new Uint8Array(level.width * level.height);
  if (!st) return { reach: out, held: [], width: level.width };
  const F = fixpoint(M, [cellSpan(M.sp, 0, Math.floor(st.x), Math.floor(st.y))], new Uint8Array(M.items.length));
  for (let s = 0; s < M.n; s++) if (F.reach[s]) out[M.sp.column[s]] = 1;
  return { reach: out, held: M.items.filter((_, j) => F.inv[j]).map((i) => i.label), width: level.width };
}
