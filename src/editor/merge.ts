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
