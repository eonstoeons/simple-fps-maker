/**
 * How enemies find their way to the player. A distance map is grown outwards
 * from the span the player stands in, one cell at a time, following the same
 * walking rules as the player (climb up to MAX_STEP_UP, drop any distance,
 * need PLAYER_HEIGHT of room). Each enemy then steps towards the neighbouring
 * cell that is closest to the player.
 *
 * Ordinary closed doors count as open (enemies open them on the way); locked
 * doors and doors worked only by a switch block the way until they are open.
 *
 * A flying map (for library creatures that fly) ignores steps and drops: any
 * two side-by-side spans that share enough height to fly through are joined, so
 * fliers find their way over pits, water and ledges. The game also uses one to
 * tell how far gunfire carries.
 *
 * A dry map (for creatures that do not swim) goes round deep water: deep water
 * is a dead end on it (one that fell in still finds the way out), except the
 * water the player is swimming in, so they come to its edge.
 *
 * Built with `around`, the map also leads to the foot of a ledge or crate the
 * player stands on that cannot be climbed: enemies come as close as they can.
 * Only a ledge near the player counts (FOOT_REACH): a drop further off is not
 * the ledge they are on.
 */
import { MAX_STEP_UP, PLAYER_HEIGHT } from '../project/types';
import { canStepSpans, columnIndex, type Space } from '../project/space';

export const FAR = 0x3fffffff;

/**
 * How near the player (steps along their ledge) `around` looks for its foot. A drop further off, such as an upper
 * floor's edge over rooms that are shut off by a locked door, is not the ledge they stand on. Leading enemies to its
 * foot only piled them up there, out of reach and out of sight, all in one cell (DNS-QA-1).
 */
export const FOOT_REACH = 12;

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export class Nav {
  /** Steps from each span to the player's span (FAR = no way there). */
  readonly dist: Int32Array;
  private queue: Int32Array;
  /** The span the map was last grown from (with several players: a key made of all their spans). */
  source: number | string = -1;

  /** Can something move from span a into the neighbouring span b? */
  private readonly canStep: (space: Space, a: number, b: number) => boolean;
  /** Dry maps: 1 for spans of deep water. */
  private readonly deep: Uint8Array | null = null;
  /** Dry maps: 1 for the deep water the player is in (reached from them through deep water only). */
  private readonly wet: Uint8Array | null = null;
  /** Scratch marks for `around`. */
  private footSeen: Uint8Array | null = null;
  /** Spans `around` led to the foot of the player's ledge: footGen when this build did (see belowLedge). */
  private footMark: Uint32Array | null = null;
  private footGen = 0;

  /** `kind`: true or 'fly' for a flying map, 'dry' for creatures that do not swim. */
  constructor(
    private space: Space,
    kind: boolean | 'walk' | 'fly' | 'dry' = false,
  ) {
    this.canStep = kind === true || kind === 'fly' ? flyBetween : canStepSpans;
    this.dist = new Int32Array(space.spanCount).fill(FAR);
    this.queue = new Int32Array(Math.max(1, space.spanCount));
    if (kind === 'dry') {
      this.deep = new Uint8Array(space.spanCount);
      for (let k = 0; k < space.spanCount; k++) if (!Number.isNaN(space.swimTop[k])) this.deep[k] = 1;
      this.wet = new Uint8Array(space.spanCount);
    }
  }

  /** Does the map only lead span k to the foot of the ledge the player is on (built with `around`): it cannot walk up to them? */
  belowLedge(k: number): boolean {
    return !!this.footMark && k >= 0 && this.footMark[k] === this.footGen;
  }

  /** Dry maps: deep water that only leads out (not the water the player is in). */
  private deadEnd(k: number): boolean {
    return !!this.deep && this.deep[k] === 1 && this.wet![k] === 0;
  }

  /**
   * Grow the distance map from span `src` (or from several spans at once: then
   * each span gets the distance to the nearest of them). `blocked(column, span)`
   * closes a span (a locked door). `around`: also lead to the foot of a ledge
   * the player stands on that cannot be climbed (see the top of this file).
   */
  build(src: number | readonly number[], blocked: (column: number, span: number) => boolean, maxSteps = 400, around = false): void {
    const dist = this.dist;
    dist.fill(FAR);
    this.wet?.fill(0);
    this.footGen++;
    const list = typeof src === 'number' ? [src] : src;
    this.source = typeof src === 'number' ? src : src.join(',');
    const q = this.queue;
    let tail = 0;
    for (const k of list) {
      if (k < 0 || dist[k] === 0) continue;
      dist[k] = 0;
      if (this.deep?.[k]) this.wet![k] = 1;
      q[tail++] = k;
    }
    if (!tail) return;
    tail = this.grow(0, tail, null, blocked, maxSteps);
    if (around) this.around(tail, blocked, maxSteps);
  }

  /**
   * The breadth-first growth: from the spans in queue[head..tail) (and then the
   * `seeds`, each taken when its turn comes; they are in order of distance).
   * Returns the end of the queue.
   */
  private grow(head: number, tail: number, seeds: readonly number[] | null, blocked: (column: number, span: number) => boolean, maxSteps: number): number {
    const s = this.space;
    const dist = this.dist;
    const q = this.queue;
    const wet = this.wet;
    let si = 0;
    const ns = seeds ? seeds.length : 0;
    while (head < tail || si < ns) {
      const t = head < tail && (si >= ns || dist[q[head]] <= dist[seeds![si]]) ? q[head++] : seeds![si++];
      const d = dist[t] + 1;
      if (d > maxSteps) continue;
      // Deep water a non-swimmer can only climb out of: no way on dry land goes through it.
      const outOnly = this.deadEnd(t);
      const c = s.column[t];
      const x = c % s.width;
      const y = (c - x) / s.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(s, x + dx, y + dy);
        if (nc < 0) continue;
        const k0 = s.first[nc];
        for (let k = k0; k < k0 + s.count[nc]; k++) {
          // Distances lead towards the player: can an enemy in span k walk into span t?
          if (dist[k] !== FAR || (outOnly && !this.deep![k]) || !this.canStep(s, k, t) || blocked(nc, k)) continue;
          dist[k] = d;
          if (wet && this.deep![k] && wet[t]) wet[k] = 1;
          q[tail++] = k;
        }
      }
    }
    return tail;
  }

  /**
   * The player is on a ledge (a crate, a high step) that the spans beside it
   * cannot climb onto: the map also grows, by walking, from the spans at its
   * foot nearest the player, so enemies below come round to them. Spans at its
   * foot that cannot walk there lead to the nearest part of the ledge instead.
   * queue[0..end) holds what the map reached, nearest first.
   */
  private around(end: number, blocked: (column: number, span: number) => boolean, maxSteps: number): void {
    const s = this.space;
    const dist = this.dist;
    const q = this.queue;
    // Spans at the foot of the player's ledge, each with one step more than the part of the ledge beside it (nearest first).
    const foot: number[] = [];
    const firstD: number[] = [];
    const seen = (this.footSeen ??= new Uint8Array(s.spanCount));
    for (let i = 0; i < end; i++) {
      const t = q[i];
      const d = dist[t] + 1;
      if (d > maxSteps || d > FOOT_REACH) break;
      if (this.deadEnd(t)) continue;
      const c = s.column[t];
      const x = c % s.width;
      const y = (c - x) / s.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(s, x + dx, y + dy);
        if (nc < 0) continue;
        const k0 = s.first[nc];
        for (let k = k0; k < k0 + s.count[nc]; k++) {
          // Side by side with room to stand, but out of reach (lower than a step can climb).
          if (seen[k] || dist[k] !== FAR || this.deep?.[k] || !flyBetween(s, k, t) || blocked(nc, k)) continue;
          seen[k] = 1;
          foot.push(k);
          firstD.push(d);
        }
      }
    }
    for (const k of foot) seen[k] = 0;
    if (!foot.length) return;
    const mark = (this.footMark ??= new Uint32Array(s.spanCount));
    const g = this.footGen;
    // First from the nearest ones alone: the others are reached by walking round to them (no dead ends partway).
    const near = foot.filter((_, i) => firstD[i] === firstD[0]);
    for (const k of near) {
      dist[k] = firstD[0];
      mark[k] = g;
    }
    let tail = this.grow(0, 0, near, blocked, maxSteps);
    for (let i = 0; i < tail; i++) mark[q[i]] = g;
    // Then any it did not reach (cut off from them), each from its own part of the ledge.
    const rest: number[] = [];
    foot.forEach((k, i) => {
      if (dist[k] !== FAR) return;
      dist[k] = firstD[i];
      mark[k] = g;
      rest.push(k);
    });
    if (!rest.length) return;
    tail = this.grow(0, 0, rest, blocked, maxSteps);
    for (let i = 0; i < tail; i++) mark[q[i]] = g;
  }

  /**
   * Where an enemy standing in span `from` should head next: the middle of the
   * neighbouring cell closest to the player (cutting corners diagonally when
   * both sides are open). Returns null when there is no way, or it is there.
   *
   * `at`: where it stands (feet height z). Standing well above its span's floor
   * (on the edge of a ledge or an upper floor's slab, over a stairwell), it
   * heads for the middle of its own cell and waits there until it has dropped
   * in: stepping on towards the next cell would put it back on the edge.
   */
  next(from: number, at?: { x: number; y: number; z: number }): { x: number; y: number; span: number } | null {
    const s = this.space;
    const dist = this.dist;
    if (from < 0) return null;
    const c = s.column[from];
    const x = c % s.width;
    const y = (c - x) / s.width;
    if (dist[from] === FAR) {
      // Where the map does not go (squeezed into the corner of a cell a prop stands in): back onto it, beside.
      let out: { x: number; y: number; span: number } | null = null;
      let outD = FAR;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(s, x + dx, y + dy);
        if (nc < 0) continue;
        for (let k = s.first[nc]; k < s.first[nc] + s.count[nc]; k++)
          if (dist[k] < outD && this.canStep(s, from, k)) {
            outD = dist[k];
            out = { x: x + dx + 0.5, y: y + dy + 0.5, span: k };
          }
      }
      return out;
    }
    if (at && at.z - s.bottom[from] > MAX_STEP_UP + 0.01 && Number.isNaN(s.liftTop[from]) && Number.isNaN(s.waterTop[from]))
      return { x: x + 0.5, y: y + 0.5, span: from };
    if (dist[from] === 0) return null;
    const here = dist[from];
    // On dry land, never into deep water (a dry map's deep water only leads out of it).
    const dryLand = !!this.deep && !this.deep[from];
    let best: { x: number; y: number; span: number } | null = null;
    let bestD = here;
    const steps: { dx: number; dy: number; span: number }[] = [];
    for (const [dx, dy] of N4) {
      const nc = columnIndex(s, x + dx, y + dy);
      if (nc < 0) continue;
      const k0 = s.first[nc];
      for (let k = k0; k < k0 + s.count[nc]; k++) {
        if (dist[k] >= here || !this.canStep(s, from, k) || (dryLand && this.deadEnd(k))) continue;
        steps.push({ dx, dy, span: k });
        if (dist[k] < bestD) {
          bestD = dist[k];
          best = { x: x + dx + 0.5, y: y + dy + 0.5, span: k };
        }
      }
    }
    // A diagonal is fine when both cells beside it lead there too.
    for (const a of steps)
      for (const b of steps) {
        if (a.dx === 0 || b.dy === 0) continue;
        const dc = columnIndex(s, x + a.dx, y + b.dy);
        if (dc < 0) continue;
        const k0 = s.first[dc];
        for (let k = k0; k < k0 + s.count[dc]; k++) {
          if (dist[k] >= bestD || !this.canStep(s, a.span, k) || !this.canStep(s, b.span, k) || (dryLand && this.deadEnd(k))) continue;
          bestD = dist[k];
          best = { x: x + a.dx + 0.5, y: y + b.dy + 0.5, span: k };
        }
      }
    return best;
  }

  /**
   * Where something running from the player should head: the middle of the
   * neighbouring cell farthest from them. Null when there is nowhere farther.
   */
  away(from: number): { x: number; y: number; span: number } | null {
    const s = this.space;
    const dist = this.dist;
    if (from < 0 || dist[from] === FAR) return null;
    const c = s.column[from];
    const x = c % s.width;
    const y = (c - x) / s.width;
    let best: { x: number; y: number; span: number } | null = null;
    let bestD = dist[from];
    for (const [dx, dy] of N4) {
      const nc = columnIndex(s, x + dx, y + dy);
      if (nc < 0) continue;
      const k0 = s.first[nc];
      for (let k = k0; k < k0 + s.count[nc]; k++) {
        if (dist[k] === FAR || dist[k] <= bestD || !this.canStep(s, from, k)) continue;
        bestD = dist[k];
        best = { x: x + dx + 0.5, y: y + dy + 0.5, span: k };
      }
    }
    return best;
  }
}

/** A flier can go between side-by-side spans that overlap by a body's height, whatever their floors. */
function flyBetween(space: Space, a: number, b: number): boolean {
  return Math.min(space.top[a], space.top[b]) - Math.max(space.bottom[a], space.bottom[b]) >= PLAYER_HEIGHT;
}
