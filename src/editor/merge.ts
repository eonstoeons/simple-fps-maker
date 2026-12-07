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
