/**
 * MPH: the hill, the control points and the two flags on generated deathmatch and team maps, placed by walking
 * distance from the starts so neither side is nearer:
 *
 *   hill      open, roomy floor as far from the red starts as from the blue (deathmatch maps: the spot whose farthest
 *             start is nearest), at least 8 cells' walk from every start
 *   points    the hill in the middle, and one point nearer each team (a third of the way from its starts towards the
 *             other team's), the two as far from the red starts as each other is from the blue
 *   flags     each team's flag near its own starts (2 to 6 cells' walk), as far from the other team as it can be
 *
 * Team maps are mirrored, so each spot has its mirrored twin. Deterministic: no random numbers; ties go to the first
 * cell. The game uses these markers only when a team match plays for them.
 *
 * Markers a layout already placed (a dedicated arena's marked middle and bases) are kept when they pass the same
 * fairness (hill within 2 cells' walk of level, outer points within 3, flag runs within 3, each flag 2 to 8 cells from
 * its own starts, everything reachable from both sides); otherwise that kind is placed again here.
 */
import { floorHazard } from '../powers';
import type { Floor, Thing } from '../types';

export const OBJECTIVE_PASS = { on: true };

export const OBJECTIVE_TYPES = new Set(['mp_hill', 'mp_point', 'flag_red', 'flag_blue']);

/** Walking distance from several cells at once (4 ways, steps of up to 2 height). */
function walkFrom(f: Floor, from: readonly { x: number; y: number }[]): Int32Array {
  const W = f.width;
  const H = f.height;
  const d = new Int32Array(W * H).fill(1e9);
  const q = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  for (const p of from) {
    const s = Math.floor(p.y) * W + Math.floor(p.x);
    if (f.cells[s]?.kind !== 'floor' || d[s] === 0) continue;
    d[s] = 0;
    q[tail++] = s;
  }
  while (head < tail) {
    const c = q[head++];
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const X = x + dx;
      const Y = y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X;
      const n = f.cells[j];
      if (d[j] < 1e9 || n.kind !== 'floor' || Math.abs(n.floorHeight - f.cells[c].floorHeight) > 2) continue;
      d[j] = d[c] + 1;
      q[tail++] = j;
    }
  }
  return d;
}

export interface ObjectiveReport {
  floor: Floor;
  /** Walks from the red and the blue starts (deathmatch maps: the nearest and farthest start) to each spot. */
  hill: { red: number; blue: number } | null;
  points: { red: number; blue: number }[];
  flags: { red: number; blue: number } | null;
}

/** Place the hill, the control points and the flags on a generated floor (none: the floor as it was). */
export function placeObjectives(f: Floor, mirrored: boolean, reach: (x: number, y: number) => boolean): ObjectiveReport {
  const none: ObjectiveReport = { floor: f, hill: null, points: [], flags: null };
  const W = f.width;
  const H = f.height;
  const given = (type: string) => f.things.filter((t) => t.type === type);
  const things = f.things.filter((t) => !OBJECTIVE_TYPES.has(t.type));
  const red = things.filter((t) => t.type === 'start_red');
  const blue = things.filter((t) => t.type === 'start_blue');
  const dm = things.filter((t) => t.type === 'start_dm');
  const team = red.length > 0 && blue.length > 0;
  if (!team && dm.length < 2) return none;
  // Open floor: plain, every neighbour plain and level, nothing on it or beside it.
  const busy = new Uint8Array(W * H);
  for (const t of things)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(t.x) + dx;
        const y = Math.floor(t.y) + dy;
        if (x >= 0 && y >= 0 && x < W && y < H) busy[y * W + x] = 1;
      }
  const plain = (x: number, y: number, h: number) => {
    const n = f.cells[y * W + x];
    return !!n && n.kind === 'floor' && !n.door && !n.window && !n.lift && !n.stairs && !n.water && !floorHazard(n) && Math.abs(n.floorHeight - h) <= 1;
  };
  const isOpen = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const c = y * W + x;
      if (busy[c] || !reach(x, y)) continue;
      const h = f.cells[c].floorHeight;
      let ok = f.cells[c].kind === 'floor';
      for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1 && ok; dx++) ok = plain(x + dx, y + dy, h);
      if (ok) isOpen[c] = 1;
    }
  // Room round a spot: open floor within 3 cells (a hill or point is that wide).
  const room = (c: number) => {
    const x = c % W;
    const y = (c - x) / W;
    let k = 0;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy > 9) continue;
        const n = f.cells[(y + dy) * W + x + dx];
        if (n && n.kind === 'floor' && Math.abs(n.floorHeight - f.cells[c].floorHeight) <= 1) k++;
      }
    return k;
  };
  const cells: number[] = [];
  for (let c = 0; c < W * H; c++) if (isOpen[c]) cells.push(c);
  if (!cells.length) return none;
  // Narrow places too (a plain floor cell with nothing on it), for when no roomy spot is level between the sides.
  const onCell = new Set(things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
  const narrow: number[] = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const c = y * W + x;
      if (!isOpen[c] && !onCell.has(c) && reach(x, y) && plain(x, y, f.cells[c].floorHeight)) narrow.push(c);
    }
  const best = (score: (c: number) => number, ok: (c: number) => boolean = () => true, list: readonly number[] = cells): number => {
    let out = -1;
    let top = Infinity;
    for (const c of list) {
      if (!ok(c)) continue;
      const v = score(c);
      if (v < top) ((top = v), (out = c));
    }
    return out;
  };
  const xy = (c: number) => ({ x: c % W, y: Math.floor(c / W) });
  const mirror = (c: number) => {
    const { x, y } = xy(c);
    const m = y * W + (W - 1 - x);
    return isOpen[m] ? m : -1;
  };
  const far = (a: number, b: number, n: number) => {
    const p = xy(a);
    const q = xy(b);
    return Math.hypot(p.x - q.x, p.y - q.y) >= n;
  };
  const put: Thing[] = [];
  // (PT2-6) on a mirrored map a spot on the mirror line goes exactly on it (x = W / 2), not on the cell left of it.
  let onLine = -1;
  const add = (id: string, type: string, c: number) => {
    const { x, y } = xy(c);
    put.push({ id, type, x: c === onLine ? W / 2 : x + 0.5, y: y + 0.5, angle: 0, props: {} } as Thing);
  };
  const cellOf = (t: Thing) => Math.floor(t.y) * W + Math.floor(t.x);
  const keep = (list: Thing[]) => put.push(...list);
  let hillAt = -1;
  const report: ObjectiveReport = { floor: f, hill: null, points: [], flags: null };
  if (team) {
    const dR = walkFrom(f, red);
    const dB = walkFrom(f, blue);
    const known = (c: number) => dR[c] < 1e8 && dB[c] < 1e8;
    const pair = (c: number) => ({ red: dR[c], blue: dB[c] });
    // The hill: level between the two sides, not too far out of the way, roomy (a layout's own, when fair).
    const gh = given('mp_hill');
    if (gh.length === 1 && known(cellOf(gh[0])) && Math.abs(dR[cellOf(gh[0])] - dB[cellOf(gh[0])]) <= 2) {
      hillAt = cellOf(gh[0]);
      keep(gh);
    } else {
      const score = (c: number) => Math.abs(dR[c] - dB[c]) * 3 + (dR[c] + dB[c]) * 0.15 - room(c) * 0.3;
      const level = (c: number) => c >= 0 && Math.abs(dR[c] - dB[c]) <= 2;
      // Mirrored maps: on the mirror line first (both cells beside it open, so the zone sits evenly on both halves).
      const line = (c: number) => {
        const x = c % W;
        return W % 2 ? x === (W - 1) / 2 : x === W / 2 - 1 && isOpen[c + 1] === 1;
      };
      hillAt = mirrored ? best(score, (c) => line(c) && known(c) && dR[c] >= 6 && dB[c] >= 6) : -1;
      if (hillAt >= 0) onLine = hillAt;
      else hillAt = best(score, (c) => known(c) && dR[c] >= 8 && dB[c] >= 8);
      // Nothing roomy and level that far out: closer to the starts, then narrower places.
      if (!level(hillAt)) hillAt = best(score, (c) => known(c) && dR[c] >= 4 && dB[c] >= 4);
      if (!level(hillAt)) hillAt = best(score, (c) => known(c) && dR[c] >= 4 && dB[c] >= 4, [...cells, ...narrow]);
      if (hillAt < 0) return none;
      add('thg_obj_hill', 'mp_hill', hillAt);
    }
    report.hill = pair(hillAt);
    // Points: the hill, then one a third of the way out from each side (red's first; blue's its twin, or the spot
    // whose walks are red's turned round). A layout's own: each point has one whose walks are its own turned round.
    const gp = given('mp_point');
    const fairPoints =
      gp.length >= 2 &&
      gp.length <= 5 &&
      gp.every((t) => known(cellOf(t)) && gp.some((o) => Math.abs(dR[cellOf(o)] - dB[cellOf(t)]) <= 3 && Math.abs(dB[cellOf(o)] - dR[cellOf(t)]) <= 3));
    const a = fairPoints
      ? -1
      : best(
          (c) => Math.abs(dR[c] * 2 - dB[c]) * 1.5 + Math.abs(dR[c] - dR[hillAt] / 2) - room(c) * 0.2,
          (c) => known(c) && dR[c] >= 6 && far(c, hillAt, 7),
        );
    let b = a >= 0 && mirrored ? mirror(a) : -1;
    if (a >= 0 && (b < 0 || !far(b, a, 7)))
      b = best(
        (c) => Math.abs(dB[c] - dR[a]) + Math.abs(dR[c] - dB[a]) - room(c) * 0.1,
        (c) => known(c) && far(c, hillAt, 7) && far(c, a, 7),
      );
    if (fairPoints) {
      keep(gp);
      report.points = gp.map((t) => pair(cellOf(t)));
    } else if (a >= 0 && b >= 0) {
      add('thg_obj_point_a', 'mp_point', a);
      add('thg_obj_point_b', 'mp_point', hillAt);
      add('thg_obj_point_c', 'mp_point', b);
      report.points = [pair(a), pair(hillAt), pair(b)];
    }
    // Flags: near each side's starts, as far from the other side as it can be (a layout's own bases, when fair).
    const [gr, gb] = [given('flag_red'), given('flag_blue')];
    if (gr.length === 1 && gb.length === 1) {
      const [r0, b0] = [cellOf(gr[0]), cellOf(gb[0])];
      if (known(r0) && known(b0) && dR[r0] >= 2 && dR[r0] <= 8 && dB[b0] >= 2 && dB[b0] <= 8 && Math.abs(dR[b0] - dB[r0]) <= 3) {
        keep([gr[0], gb[0]]);
        report.flags = { red: dR[b0], blue: dB[r0] };
        report.floor = { ...f, things: [...things, ...put] };
        return report;
      }
    }
    const fr = best(
      (c) => -dB[c] + dR[c] * 0.5,
      (c) => known(c) && dR[c] >= 2 && dR[c] <= 6,
    );
    let fb = fr >= 0 && mirrored ? mirror(fr) : -1;
    if (fr >= 0 && (fb < 0 || dB[fb] > 6 || dB[fb] < 2))
      fb = best(
        (c) => Math.abs(dB[c] - dR[fr]) * 2 - dR[c],
        (c) => known(c) && dB[c] >= 2 && dB[c] <= 6,
      );
    if (fr >= 0 && fb >= 0) {
      add('thg_obj_flag_red', 'flag_red', fr);
      add('thg_obj_flag_blue', 'flag_blue', fb);
      report.flags = { red: dR[fb], blue: dB[fr] };
    }
  } else {
    // Deathmatch maps (a team match there uses the deathmatch starts): the hill where the farthest start is nearest.
    const each = dm.map((t) => walkFrom(f, [t]));
    const worst = (c: number) => Math.max(...each.map((d) => d[c]));
    const nearest = (c: number) => Math.min(...each.map((d) => d[c]));
    hillAt = best(
      (c) => worst(c) - room(c) * 0.3,
      (c) => worst(c) < 1e8 && nearest(c) >= 6,
    );
    if (hillAt < 0) return none;
    add('thg_obj_hill', 'mp_hill', hillAt);
    report.hill = { red: nearest(hillAt), blue: worst(hillAt) };
    const fromHill = walkFrom(f, [xy(hillAt)]);
    const limit = worst(hillAt) * 1.3;
    const a = best(
      (c) => -fromHill[c] + room(c) * -0.1,
      (c) => fromHill[c] < 1e8 && worst(c) <= limit && nearest(c) >= 4,
    );
    if (a >= 0) {
      const fromA = walkFrom(f, [xy(a)]);
      const b = best(
        (c) => -Math.min(fromHill[c], fromA[c]) - room(c) * 0.1,
        (c) => fromA[c] < 1e8 && worst(c) <= limit && nearest(c) >= 4 && far(c, a, 7),
      );
      if (b >= 0) {
        add('thg_obj_point_a', 'mp_point', a);
        add('thg_obj_point_b', 'mp_point', hillAt);
        add('thg_obj_point_c', 'mp_point', b);
        report.points = [a, hillAt, b].map((c) => ({ red: nearest(c), blue: worst(c) }));
      }
      // Flags: the two ends of the map, as far from the hill as each other.
      const fb = best(
        (c) => -fromA[c] + Math.abs(fromHill[c] - fromHill[a]) * 2,
        (c) => fromA[c] < 1e8 && nearest(c) >= 3,
      );
      if (fb >= 0) {
        add('thg_obj_flag_red', 'flag_red', a);
        add('thg_obj_flag_blue', 'flag_blue', fb);
        report.flags = { red: fromHill[a], blue: fromHill[fb] };
      }
    }
  }
  report.floor = { ...f, things: [...things, ...put] };
  return report;
}
