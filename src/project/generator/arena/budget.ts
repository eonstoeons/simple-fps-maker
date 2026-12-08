/**
 * ARENA: an arena map inside the frame-rate budget by construction (the map check's "too many things": the size's
 * props and twice its enemies), so a small arena passes the first time and never comes back refused.
 *
 * Over the budget, in turn: two health packs near each other become one medkit (50 health, the same as two packs of
 * 25); then the most crowded decorations go; then, only if still over, the most crowded spare pickups (a weapon's
 * further copies, ammunition, armour). Starts, flags, points, entries, enemies, power-ups and the first copy of each
 * weapon are never touched. A map already inside the budget is returned unchanged.
 */
import { solidRadius } from '../../presets';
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

/**
 * ARENA (MPH-15): no solid decoration where players and bots squeeze past it. A standing prop goes when it is beside
 * a stair, a lift or a door, or in line with one up to four cells off (in the way of whoever comes through), or when it leaves a slot of up to two cells
 * wide between itself and a wall, a raised edge or another prop (bots ran into such slots and stayed pinned there for
 * most of a match). Props flush against a wall, or with room all round, stay.
 */
export function clearWays(f: Floor): Floor {
  const W = f.width;
  const H = f.height;
  const solid = f.things.filter((t) => solidRadius(t) > 0);
  if (!solid.length) return f;
  const cellAt = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? null : f.cells[y * W + x]);
  const gone = new Set<Thing>();
  for (const t of solid) {
    const r = solidRadius(t);
    const cx = Math.floor(t.x);
    const cy = Math.floor(t.y);
    const base = cellAt(cx, cy)?.floorHeight ?? 0;
    // (Beside a stair, a lift or a door, or straight in line with one up to four cells off, open floor between.)
    const way = (x: number, y: number) => {
      const c = cellAt(x, y);
      return !!c && c.kind === 'floor' && (c.stairs !== undefined || !!c.door || !!c.lift);
    };
    let near = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (way(cx + dx, cy + dy)) near = true;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      for (let k = 1; k <= 4 && !near; k++) {
        if (way(cx + dx * k, cy + dy * k)) near = true;
        const c = cellAt(cx + dx * k, cy + dy * k);
        if (!c || c.kind !== 'floor') break;
      }
    // (A wall, the map's edge, ground more than a step up, or another prop still standing.)
    const blocked = (px: number, py: number) => {
      const c = cellAt(Math.floor(px), Math.floor(py));
      if (!c || c.kind !== 'floor' || c.floorHeight > base + 2) return true;
      return solid.some((o) => o !== t && !gone.has(o) && Math.hypot(o.x - px, o.y - py) < solidRadius(o));
    };
    let slot = false;
    for (let a = 0; a < 8 && !near && !slot; a++) {
      const ux = Math.cos((a * Math.PI) / 4);
      const uy = Math.sin((a * Math.PI) / 4);
      for (let d = r + 0.05; d <= r + 2.0; d += 0.1)
        if (blocked(t.x + ux * d, t.y + uy * d)) {
          if (d - r > 0.35) slot = true;
          break;
        }
    }
    if (near || slot) gone.add(t);
  }
  return gone.size ? { ...f, things: f.things.filter((t) => !gone.has(t)) } : f;
}
