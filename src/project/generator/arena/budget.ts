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

/** A player's or a bot's radius (the game's PLAYER_RADIUS). */
const BODY = 0.24;
/** The eight cells round a cell, in turn (each next to the one before). */
const RING = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
] as const;

/**
 * ARENA (MPH-15): no solid decoration where players and bots squeeze past it. A standing prop goes when it is beside
 * a stair, a lift or a door, or in line with one up to four cells off (in the way of whoever comes through), or when
 * its body spills out of its own cell into the way through a cell beside it (the bots' map only leaves out the cell a
 * prop stands in, so they walked into a wide lamp by a pillar and stayed pinned there for most of a match). Props
 * that keep to their own cell stay, as cover, against a wall or in the open.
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
    // (Its body, and a body brushing past it, reaches the middle of an open cell beside it or the straight way
    // between two such cells: the ways the bots walk. A cell holding another standing prop is not open.)
    const reach = r + BODY - 0.05;
    const open = (x: number, y: number) => {
      const c = cellAt(x, y);
      if (!c || c.kind !== 'floor' || c.floorHeight > base + 2) return false;
      return !solid.some((o) => o !== t && !gone.has(o) && Math.floor(o.x) === x && Math.floor(o.y) === y);
    };
    const off = (ax: number, ay: number, bx: number, by: number) => {
      const vx = bx - ax;
      const vy = by - ay;
      const k = vx || vy ? Math.max(0, Math.min(1, ((t.x - ax) * vx + (t.y - ay) * vy) / (vx * vx + vy * vy))) : 0;
      return Math.hypot(t.x - (ax + vx * k), t.y - (ay + vy * k));
    };
    let spill = false;
    for (let i = 0; i < 8 && !near && !spill; i++) {
      const [ax, ay] = RING[i];
      const [bx, by] = RING[(i + 1) % 8];
      if (!open(cx + ax, cy + ay)) continue;
      const px = cx + ax + 0.5;
      const py = cy + ay + 0.5;
      if (off(px, py, px, py) < reach || (open(cx + bx, cy + by) && off(px, py, cx + bx + 0.5, cy + by + 0.5) < reach)) spill = true;
    }
    if (near || spill) gone.add(t);
  }
  return gone.size ? { ...f, things: f.things.filter((t) => !gone.has(t)) } : f;
}
