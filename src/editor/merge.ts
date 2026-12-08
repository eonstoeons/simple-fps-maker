/**
 * Taking one change back out of a project that has changed again since: the owner kept
 * working while an AI batch (an async sfm.batch) ran, and the batch failed.
 *
 * Projects are immutable, so a change is a pair of versions, `before` and `after`.
 * takeOut(before, after, now) gives `now` without that change: every part that is still
 * as the change left it goes back to how it was before; a part changed again since (by
 * the owner) stays as it is now. Lists of things with ids (maps, floors, objects, events)
 * are matched by id; other lists (a floor's cells) cell by cell, each cell as a whole.
 *
 * putIn(before, after, now) does the opposite: it adds the change to `now` where `now`
 * still has the parts as they were before it.
 *
 * layOver(before, after, now) makes the change again on `now` whatever `now` has there: it is
 * how the owner's own steps are made again on the project without a failed batch's changes,
 * when a step cannot simply be done again (see EditorStore.redoHand).
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | null => (isObj(v) && typeof v.id === 'string' ? v.id : null);

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function takeOut<T>(before: T, after: T, now: T): T {
  if (now === after) return before;
  if (before === after || now === before) return now;
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(now)) return takeOutList(before, after, now) as T;
  if (isObj(before) && isObj(after) && isObj(now)) {
    let out: Obj | null = null;
    for (const k of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(now)])) {
      const v = takeOut(before[k], after[k], now[k]);
      if (v === now[k]) continue;
      out ??= { ...now };
      if (v === undefined) delete out[k];
      else out[k] = v;
    }
    return (out ?? now) as T;
  }
  // A value the change set and that was set again since: the newer one stays.
  return same(now, after) ? before : now;
}

export function putIn<T>(before: T, after: T, now: T): T {
  return takeOut(after, before, now);
}

function takeOutList(before: unknown[], after: unknown[], now: unknown[]): unknown[] {
  const keyed = [before, after, now].every((l) => l.every((v) => idOf(v) !== null));
  if (!keyed) {
    // Cell by cell (a floor's cells): each one as a whole.
    if (before.length !== after.length || after.length !== now.length) return same(now, after) ? before : now;
    let out: unknown[] | null = null;
    for (let i = 0; i < now.length; i++) {
      const n = now[i];
      const a = after[i];
      const v = n === a || (a !== before[i] && same(n, a)) ? before[i] : n;
      if (v === n) continue;
      out ??= now.slice();
      out[i] = v;
    }
    return out ?? now;
  }
  const inBefore = new Map(before.map((v) => [idOf(v)!, v]));
  const inAfter = new Map(after.map((v) => [idOf(v)!, v]));
  const inNow = new Set(now.map((v) => idOf(v)!));
  const out: unknown[] = [];
  let changed = false;
  for (const n of now) {
    const id = idOf(n)!;
    if (!inAfter.has(id)) {
      out.push(n); // added since the change
      continue;
    }
    const v = takeOut(inBefore.get(id), inAfter.get(id), n);
    if (v !== n) changed = true;
    if (v !== undefined) out.push(v); // undefined: the change added it, and it is untouched since
  }
  // What the change removed comes back, where it was.
  before.forEach((b, i) => {
    const id = idOf(b)!;
    if (inAfter.has(id) || inNow.has(id)) return;
    out.splice(Math.min(i, out.length), 0, b);
    changed = true;
  });
  return changed ? out : now;
}

/** The same content (parts the two share are not looked into). */
export function alike(a: unknown, b: unknown): boolean {
  if (a === b || Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((v, i) => alike(v, (b as unknown[])[i]));
  const ka = Object.keys(a);
  const has = Object.prototype.hasOwnProperty;
  return ka.length === Object.keys(b).length && ka.every((k) => has.call(b, k) && alike((a as Obj)[k], (b as Obj)[k]));
}

/**
 * The change from `before` to `after` made again on `now`, whatever `now` has there: every part
 * the change changed (a cell as a whole, a thing with an id, a value) gets it from `after`, the
 * rest stays as in `now`. `clash` is told when a part it sets was not in `now` as it was in
 * `before`: something else (a failed batch) had changed it first, and some of that stays with it.
 */
export function layOver<T>(before: T, after: T, now: T, clash: () => void = () => {}): T {
  if (before === after) return now;
  if (now === before) return after;
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(now)) return layOverList(before, after, now, clash) as T;
  if (isObj(before) && isObj(after) && isObj(now)) {
    let out: Obj | null = null;
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const v = layOver(before[k], after[k], now[k], clash);
      if (v === now[k]) continue;
      out ??= { ...now };
      if (v === undefined) delete out[k];
      else out[k] = v;
    }
    return (out ?? now) as T;
  }
  if (after !== undefined && !same(now, before)) clash();
  return after;
}

function layOverList(before: unknown[], after: unknown[], now: unknown[], clash: () => void): unknown[] {
  const keyed = [before, after, now].every((l) => l.every((v) => idOf(v) !== null));
  if (!keyed) {
    // Cell by cell (a floor's cells): each one as a whole.
    if (before.length !== after.length || after.length !== now.length) {
      if (!same(now, before)) clash();
      return after;
    }
    let out: unknown[] | null = null;
    for (let i = 0; i < now.length; i++) {
      if (before[i] === after[i] || now[i] === after[i]) continue;
      if (now[i] !== before[i] && !same(now[i], before[i])) clash();
      out ??= now.slice();
      out[i] = after[i];
    }
    return out ?? now;
  }
  const inBefore = new Map(before.map((v) => [idOf(v)!, v]));
  const inAfter = new Map(after.map((v) => [idOf(v)!, v]));
  const inNow = new Set(now.map((v) => idOf(v)!));
  const out: unknown[] = [];
  let changed = false;
  for (const n of now) {
    const id = idOf(n)!;
    if (!inAfter.has(id)) {
      // The change took it out, or never had it.
      if (inBefore.has(id)) changed = true;
      else out.push(n);
      continue;
    }
    const v = inBefore.has(id) ? layOver(inBefore.get(id), inAfter.get(id), n, clash) : inAfter.get(id);
    if (v !== n) changed = true;
    out.push(v);
  }
  // What the change added (or changed) that `now` does not have goes in where it is in `after`.
  after.forEach((a, i) => {
    const id = idOf(a)!;
    if (inNow.has(id) || inBefore.get(id) === a) return;
    if (inBefore.has(id)) clash();
    out.splice(Math.min(i, out.length), 0, a);
    changed = true;
  });
  return changed ? out : now;
}

/** One part two versions of a project differ in: a cell (as a whole), a thing with an id, or a value. */
export interface Changed {
  path: string;
  /** What it is in the second version (undefined: taken out). */
  to: unknown;
  /** For a cell, or a thing standing on a floor (or a part of one): the floor's path and where it is. */
  floor?: string;
  x?: number;
  y?: number;
  /** It is a cell (as a whole). */
  cell?: boolean;
}

type At = { floor: string; x: number; y: number } | null;
const placed = (floor: string, v: unknown): At => (isObj(v) && typeof v.x === 'number' && typeof v.y === 'number' ? { floor, x: Math.floor(v.x), y: Math.floor(v.y) } : null);

/**
 * Where `b` differs from `a`, by content (a part made again the same is not a change). Lists of
 * things with ids are matched by id; other lists (a floor's cells) cell by cell; when the project
 * was saved (its updatedAt) does not count. `written`: a cell made again counts, even the same
 * (what a step wrote, when b is what it made of a).
 */
export function changedParts(a: unknown, b: unknown, written = false): Changed[] {
  const out: Changed[] = [];
  walk(a, b, '', out, null, '', written, null);
  return out;
}

function walk(a: unknown, b: unknown, path: string, out: Changed[], owner: Obj | null, key: string, written: boolean, at: At): void {
  if (a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.every((v) => idOf(v) !== null) && b.every((v) => idOf(v) !== null)) {
      // A floor's things: each where it stands (where it went, if it moved).
      const floor = key === 'things' && typeof owner?.width === 'number' ? path.slice(0, -'/things'.length) : null;
      const inA = new Map(a.map((v) => [idOf(v)!, v]));
      const inB = new Map(b.map((v) => [idOf(v)!, v]));
      for (const [id, v] of inA) {
        const w = inB.get(id);
        walk(v, w, `${path}/${id}`, out, null, id, written, floor === null ? at : (placed(floor, w ?? v) ?? at));
      }
      for (const [id, v] of inB) if (!inA.has(id)) out.push({ path: `${path}/${id}`, to: v, ...((floor !== null && placed(floor, v)) || at || {}) });
      return;
    }
    if (a.length === b.length) {
      const w = key === 'cells' && typeof owner?.width === 'number' ? owner.width : 0;
      const floor = path.slice(0, -'/cells'.length);
      for (let i = 0; i < a.length; i++) {
        if (a[i] === b[i] || (!written && same(a[i], b[i]))) continue;
        out.push(w ? { path: `${path}/${i}`, to: b[i], floor, x: i % w, y: Math.floor(i / w), cell: true } : { path: `${path}/${i}`, to: b[i], ...(at ?? {}) });
      }
      return;
    }
  } else if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (path || k !== 'updatedAt') walk(a[k], b[k], `${path}/${k}`, out, b, k, written, at);
    return;
  }
  if (!same(a, b)) out.push({ path, to: b, ...(at ?? {}) });
}

/** Paths of `parts`, and every path they lie in, to tell quickly whether another part meets one of them. */
export function pathIndex(parts: readonly Changed[]): { full: Set<string>; within: Set<string> } {
  const full = new Set<string>();
  const within = new Set<string>();
  for (const { path } of parts) {
    full.add(path);
    for (let i = path.length; i > 0; i = path.lastIndexOf('/', i - 1)) within.add(path.slice(0, i));
  }
  return { full, within };
}

/** A part at `path` is one of the indexed parts, lies in one, or holds one. */
export function meets(path: string, index: { full: Set<string>; within: Set<string> }): boolean {
  if (index.within.has(path)) return true;
  for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) if (index.full.has(path.slice(0, i))) return true;
  return false;
}

/** Every part is taken out, or a cell left empty: an erase. */
export function onlyErases(parts: readonly Changed[]): boolean {
  return parts.length > 0 && parts.every((c) => c.to === undefined || (c.cell && isObj(c.to) && c.to.kind === 'empty'));
}

/**
 * The parts `made` changed all lie where `step` changed something (in it, or for a cell or a thing
 * on a floor, within one cell of the box round what it changed on that floor): a step done again
 * that reaches further read something that is not there any more.
 */
export function withinReach(made: readonly Changed[], step: readonly Changed[]): boolean {
  const index = pathIndex(step);
  const box = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  for (const c of step) {
    if (c.floor === undefined) continue;
    const b = box.get(c.floor);
    if (!b) box.set(c.floor, { x0: c.x!, y0: c.y!, x1: c.x!, y1: c.y! });
    else Object.assign(b, { x0: Math.min(b.x0, c.x!), y0: Math.min(b.y0, c.y!), x1: Math.max(b.x1, c.x!), y1: Math.max(b.y1, c.y!) });
  }
  return made.every((c) => {
    if (meets(c.path, index)) return true;
    const b = c.floor === undefined ? undefined : box.get(c.floor);
    return !!b && c.x! >= b.x0 - 1 && c.x! <= b.x1 + 1 && c.y! >= b.y0 - 1 && c.y! <= b.y1 + 1;
  });
}
