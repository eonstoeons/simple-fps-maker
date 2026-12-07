/**
 * A door or opening cut into a wall after the room was furnished: solid furniture right in front of it (a room style's
 * chair, a cave's rocks) would stand in the way. It moves aside to a free spot by a wall nearby, or goes if there is none.
 */
import { BUILTIN_DECORATIONS } from '../assets/builtin';
import { getProp } from '../assets/library';
import { OPEN, type Cell, type Floor, type Thing } from './types';

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** How far (in cells, walking) a piece of furniture may move to get out of the way. */
const REACH = 6;

export interface ClearedWay {
  floor: Floor;
  /** Furniture moved aside: what it is, from and to. */
  moved: { name: string; from: [number, number]; to: [number, number] }[];
  /** Furniture taken away: there was no free spot beside the door. */
  removed: { name: string; at: [number, number] }[];
}

const walkable = (c: Cell | undefined): boolean => !!c && c.kind === 'floor' && !c.window && c.floor !== OPEN;

/** Solid furniture standing on the floor (not a wall-mounted picture): the player cannot walk through it. */
export function blocksWay(t: Thing): boolean {
  if (t.type !== 'decoration' || t.props.solid !== true) return false;
  const prop = typeof t.props.art === 'string' ? getProp(t.props.art) : undefined;
  return !prop || prop.mount === 'stand';
}

/** A decoration's name for the owner: "chair", "boulder". */
export function furnitureName(t: Thing): string {
  const art = typeof t.props.art === 'string' ? t.props.art : '';
  return (getProp(art)?.name ?? BUILTIN_DECORATIONS.find((d) => d.id === art)?.name ?? 'object').toLowerCase();
}

/**
 * Move (or take away) solid furniture in front of the doors and openings that `after` has and `before` had not. Only
 * furniture on the floor right beside a new door or opening is touched; everything else stays where it is.
 */
export function clearNewDoorways(before: Floor, after: Floor): ClearedWay {
  const none: ClearedWay = { floor: after, moved: [], removed: [] };
  if (before.width !== after.width || before.height !== after.height || !after.things.some(blocksWay)) return none;
  const W = after.width;
  const H = after.height;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? after.cells[y * W + x] : undefined);
  // The new ways through: cells that became floor, or got a door.
  const opened = new Set<number>();
  after.cells.forEach((c, i) => {
    const b = before.cells[i];
    if (walkable(c) && (!walkable(b) || (!!c.door && !b.door))) opened.add(i);
  });
  if (!opened.size) return none;
  // In front of them: the old floor right beside each one.
  const front = new Set<number>();
  for (const i of opened) {
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of N4) {
      const j = (y + dy) * W + x + dx;
      if (walkable(at(x + dx, y + dy)) && !opened.has(j)) front.add(j);
    }
  }
  const cellOf = (t: Thing) => Math.floor(t.y) * W + Math.floor(t.x);
  const inWay = after.things.filter((t) => blocksWay(t) && front.has(cellOf(t)));
  if (!inWay.length) return none;

  const taken = new Set(after.things.filter((t) => !inWay.includes(t)).map(cellOf));
  // Beside any door or opening (new or old): not there either.
  const byDoor = (x: number, y: number) =>
    N4.some(([dx, dy]) => {
      const c = at(x + dx, y + dy);
      return !!c?.door || opened.has((y + dy) * W + x + dx);
    });
  const free = (x: number, y: number) => {
    const c = at(x, y);
    return walkable(c) && !c!.door && !c!.lift && !c!.stairs && !c!.water && !taken.has(y * W + x) && !front.has(y * W + x) && !byDoor(x, y);
  };
  const open = (x: number, y: number) => walkable(at(x, y)) && !taken.has(y * W + x);
  // Against a wall, and not closing a way: the open cells around it stay joined without it.
  const goodSpot = (x: number, y: number) => {
    const sides = N4.filter(([dx, dy]) => open(x + dx, y + dy));
    if (sides.length === 4) return false;
    const ring = [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ] as const;
    // Around the ring, the open sides (corners count only between two open sides) must make one run.
    const on = ring.map(([dx, dy], k) =>
      k % 2 === 0
        ? open(x + dx, y + dy)
        : open(x + dx, y + dy) && open(x + ring[k - 1][0], y + ring[k - 1][1]) && open(x + ring[(k + 1) % 8][0], y + ring[(k + 1) % 8][1]),
    );
    let runs = 0;
    for (let k = 0; k < 8; k++) if (on[k] && !on[(k + 7) % 8]) runs++;
    return runs <= 1;
  };

  const out: ClearedWay = { floor: after, moved: [], removed: [] };
  const things = [...after.things];
  for (const t of inWay) {
    const sx = Math.floor(t.x);
    const sy = Math.floor(t.y);
    const h = at(sx, sy)!.floorHeight;
    // Walk out from where it stands (on floor at its height) to the nearest good spot.
    const seen = new Set([sy * W + sx]);
    let ring: [number, number][] = [[sx, sy]];
    let spot: [number, number] | null = null;
    for (let d = 0; d < REACH && !spot && ring.length; d++) {
      const next: [number, number][] = [];
      for (const [x, y] of ring)
        for (const [dx, dy] of N4) {
          const nx = x + dx;
          const ny = y + dy;
          const c = at(nx, ny);
          if (seen.has(ny * W + nx) || !walkable(c) || c!.door || c!.floorHeight !== h) continue;
          seen.add(ny * W + nx);
          next.push([nx, ny]);
        }
      next.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      spot = next.find(([x, y]) => free(x, y) && goodSpot(x, y)) ?? null;
      ring = next;
    }
    const k = things.indexOf(t);
    if (spot) {
      things[k] = { ...t, x: spot[0] + (t.x - sx), y: spot[1] + (t.y - sy) };
      taken.add(spot[1] * W + spot[0]);
      out.moved.push({ name: furnitureName(t), from: [sx, sy], to: spot });
    } else {
      things.splice(k, 1);
      out.removed.push({ name: furnitureName(t), at: [sx, sy] });
    }
  }
  out.floor = { ...after, things };
  return out;
}

/** What happened, for a toast: "The chair in front of the new door moved to (12, 7)." */
export function clearedWayMessage(c: ClearedWay): string | null {
  const parts: string[] = [];
  for (const m of c.moved) parts.push(`The ${m.name} in front of the new way through moved aside to (${m.to[0]}, ${m.to[1]}).`);
  for (const r of c.removed) parts.push(`The ${r.name} in front of the new way through at (${r.at[0]}, ${r.at[1]}) was taken away (no room beside it).`);
  if (!parts.length) return null;
  return `${parts.join(' ')} Undo puts ${parts.length === 1 ? 'it' : 'them'} back.`;
}
