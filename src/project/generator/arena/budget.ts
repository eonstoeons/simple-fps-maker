/**
 * ARENA: an arena map inside the frame-rate budget by construction (the map check's "too many things": the size's
 * props and twice its enemies), so a small arena passes the first time and never comes back refused.
 *
 * Over the budget, in turn: two health packs near each other become one medkit (50 health, the same as two packs of
 * 25); then the most crowded decorations go; then, only if still over, the most crowded spare pickups (a weapon's
 * further copies, ammunition, armour). Starts, flags, points, entries, enemies, power-ups and the first copy of each
 * weapon are never touched. A map already inside the budget is returned unchanged.
 */
import type { Floor, Thing } from '../../types';
import { RULES, type SizeId } from '../rules';

/** The things a map of this size may hold (as the map check counts them; co-op is never an arena). */
export function thingBudget(size: SizeId): number {
  const s = RULES.sizes[size];
  return s.props + s.enemies * 2;
}

/** How many of `list` lie within `r` cells of `t` (itself not counted). */
function crowd(t: Thing, list: readonly Thing[], r: number): number {
  let n = 0;
  for (const o of list) if (o !== t && Math.hypot(o.x - t.x, o.y - t.y) <= r) n++;
  return n;
}

export function fitBudget(f: Floor, budget: number): Floor {
  if (f.things.length <= budget) return f;
  let things = [...f.things];
  const over = () => things.length - budget;
  // Health packs in pairs (nearest first, within 6 cells): one becomes a medkit, the other goes.
  const packs = things.filter((t) => t.type === 'pickup_health');
  const pairs: { a: Thing; b: Thing; d: number }[] = [];
  for (let i = 0; i < packs.length; i++)
    for (let j = i + 1; j < packs.length; j++) {
      const d = Math.hypot(packs[i].x - packs[j].x, packs[i].y - packs[j].y);
      if (d <= 6) pairs.push({ a: packs[i], b: packs[j], d });
    }
  pairs.sort((p, q) => p.d - q.d);
  const used = new Set<Thing>();
  const merged = new Map<Thing, Thing>();
  const gone = new Set<Thing>();
  for (const p of pairs) {
    if (gone.size >= over()) break;
    if (used.has(p.a) || used.has(p.b)) continue;
    used.add(p.a);
    used.add(p.b);
    merged.set(p.a, { ...p.a, type: 'pickup_medkit' });
    gone.add(p.b);
  }
  things = things.filter((t) => !gone.has(t)).map((t) => merged.get(t) ?? t);
  // Then the most crowded of a kind, one at a time.
  const thin = (of: (t: Thing, all: readonly Thing[]) => boolean) => {
    while (over() > 0) {
      const list = things.filter((t) => of(t, things));
      if (!list.length) return;
      let worst = list[0];
      let most = -1;
      for (const t of list) {
        const c = crowd(t, list, 6);
        if (c > most) ((most = c), (worst = t));
      }
      things = things.filter((t) => t !== worst);
    }
  };
  thin((t) => t.type === 'decoration');
  // (A weapon's further copies: never the first of each.)
  thin((t, all) => t.type.startsWith('weapon_') && all.find((o) => o.type === t.type) !== t);
  thin((t) => t.type.startsWith('ammo_'));
  thin((t) => t.type === 'pickup_armor' || t.type === 'pickup_helmet' || t.type === 'pickup_health' || t.type === 'pickup_medkit');
  return { ...f, things };
}
