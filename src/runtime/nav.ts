/**
 * How enemies find their way to the player. A distance map is grown outwards
 * from the span the player stands in, one cell at a time, following the same
 * walking rules as the player (climb up to MAX_STEP_UP, drop any distance,
 * need PLAYER_HEIGHT of room). Each enemy then steps towards the neighbouring
 * cell that is closest to the player.
 *
 * Ordinary closed doors count as open (enemies open them on the way); locked
 * doors and doors worked only by a switch block the way until they are open.
 */
import { canStepSpans, columnIndex, type Space } from '../project/space';

export const FAR = 0x3fffffff;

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

  constructor(private space: Space) {
    this.dist = new Int32Array(space.spanCount).fill(FAR);
    this.queue = new Int32Array(Math.max(1, space.spanCount));
  }

  /**
   * Grow the distance map from span `src` (or from several spans at once: then
   * each span gets the distance to the nearest of them). `blocked(column, span)`
   * closes a span (a locked door).
   */
  build(src: number | readonly number[], blocked: (column: number, span: number) => boolean, maxSteps = 400): void {
    const s = this.space;
    const dist = this.dist;
    dist.fill(FAR);
    const list = typeof src === 'number' ? [src] : src;
    this.source = typeof src === 'number' ? src : src.join(',');
    const q = this.queue;
    let head = 0;
    let tail = 0;
    for (const k of list) {
      if (k < 0 || dist[k] === 0) continue;
      dist[k] = 0;
      q[tail++] = k;
    }
    if (!tail) return;
    while (head < tail) {
      const t = q[head++];
      const d = dist[t] + 1;
      if (d > maxSteps) continue;
      const c = s.column[t];
      const x = c % s.width;
      const y = (c - x) / s.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(s, x + dx, y + dy);
        if (nc < 0) continue;
        const k0 = s.first[nc];
        for (let k = k0; k < k0 + s.count[nc]; k++) {
          // Distances lead towards the player: can an enemy in span k walk into span t?
          if (dist[k] !== FAR || !canStepSpans(s, k, t) || blocked(nc, k)) continue;
          dist[k] = d;
          q[tail++] = k;
        }
      }
    }
  }

  /**
   * Where an enemy standing in span `from` should head next: the middle of the
   * neighbouring cell closest to the player (cutting corners diagonally when
   * both sides are open). Returns null when there is no way, or it is there.
   */
  next(from: number): { x: number; y: number; span: number } | null {
    const s = this.space;
    const dist = this.dist;
    if (from < 0 || dist[from] === FAR || dist[from] === 0) return null;
    const c = s.column[from];
    const x = c % s.width;
    const y = (c - x) / s.width;
    const here = dist[from];
    let best: { x: number; y: number; span: number } | null = null;
    let bestD = here;
    const steps: { dx: number; dy: number; span: number }[] = [];
    for (const [dx, dy] of N4) {
      const nc = columnIndex(s, x + dx, y + dy);
      if (nc < 0) continue;
      const k0 = s.first[nc];
      for (let k = k0; k < k0 + s.count[nc]; k++) {
        if (dist[k] >= here || !canStepSpans(s, from, k)) continue;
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
          if (dist[k] >= bestD || !canStepSpans(s, a.span, k) || !canStepSpans(s, b.span, k)) continue;
          bestD = dist[k];
          best = { x: x + a.dx + 0.5, y: y + b.dy + 0.5, span: k };
        }
      }
    return best;
  }
}
