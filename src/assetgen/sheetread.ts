/**
 * Reading a sprite sheet picture (owner, 2026-12-10, Universal Asset spec §6): where its frames are, and whether its
 * rows (or columns) are the directions a character faces, so an imported sheet becomes the game's animations ("walk",
 * "walk-front-side", "walk-side", "walk-back-side", "walk-back") without placing every frame by hand. Everything here
 * is a guess from the pixels, said as one, and every part of it can be changed in the sprite sheet window.
 *
 * Frames: the frame size whose edges fall where nothing is drawn (no drawing runs across a frame edge), that keeps one
 * drawing to a frame and leaves the fewest empty frames. Directions: left- and right-facing views are mirror images, so
 * two rows that match only when one is flipped are the two sides; the conventions of common sheets (RPG-style down,
 * left, right, up; LPC-style up, left, down, right; 8 directions round from the front) place the rest.
 */
import type { RGBAImage } from '../model3d/types';
import { SHEET_LIMITS, type SheetAnimation } from '../project/media';
import { sheetToFrames } from './sheet';

/** The views the game uses (side views drawn facing right; the game mirrors them for the other side). */
export const SHEET_VIEWS = ['front', 'front-side', 'side', 'back-side', 'back'] as const;
export type SheetView = (typeof SHEET_VIEWS)[number];
/** What one row (or column) of a sheet is: one of the views, the other side of a view (left out: the game mirrors), or not used. */
export type LineRole = SheetView | 'mirror' | 'skip';

export interface GridGuess {
  frameW: number;
  frameH: number;
  /** high: clear gaps between every frame; medium: mostly; low: no gaps found, an even split guessed. */
  confidence: 'high' | 'medium' | 'low';
}

export interface SheetReading {
  frameW: number;
  frameH: number;
  cols: number;
  rows: number;
  /** True: each row is one line (frames run across); false: each column is one. */
  across: boolean;
  /** The frames with something drawn, per line, in order. */
  lines: number[][];
  /** directions: lines are the sides a character is seen from, in blocks of `block` (one animation each); animations: each line is its own animation. */
  mode: 'directions' | 'animations';
  block: number;
  roles: LineRole[];
  /** Lines found to be mirror images of each other (index pairs). */
  mirrors: [number, number][];
  confidence: 'high' | 'medium' | 'low';
  notes: string[];
}

const INK = 24;

/**
 * The picture with its background taken out: transparent pixels stay, and a solid background colour (all four corners
 * the same opaque colour, covering a good part of the picture) becomes transparent too.
 */
export function withoutBackground(img: RGBAImage): RGBAImage {
  const { width: w, height: h, data } = img;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  const c0 = corners[0];
  const near = (i: number, j: number) => Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]) <= 30;
  const keyed = data[c0 + 3] >= 250 && corners.every((i) => data[i + 3] >= 250 && near(i, c0));
  const out = { width: w, height: h, data: new Uint8ClampedArray(data) };
  if (!keyed) return out;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 250 && near(i, c0)) n++;
  if (n < w * h * 0.25) return out;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 250 && near(i, c0)) out.data[i + 3] = 0;
  return out;
}

/** The best cell size along one axis: `ink[i]` drawn pixels in line i, `pairs[i]` pixels drawn both in line i-1 and i. */
function axisSize(len: number, ink: number[], pairs: number[], other: number | null): { size: number; clean: number } {
  const meanPairs = pairs.reduce((s, v) => s + v, 0) / Math.max(1, len - 1);
  let best: { size: number; score: number; cross: number } | null = null;
  for (let d = 8; d <= Math.min(SHEET_LIMITS.maxFrame, len); d++) {
    if (len % d) continue;
    const n = len / d;
    if (n < 2) continue;
    let cross = 0;
    for (let k = 1; k < n; k++) cross += pairs[k * d];
    cross = cross / (n - 1) / Math.max(1e-9, meanPairs);
    let filled = 0;
    let multi = 0;
    for (let k = 0; k < n; k++) {
      let runs = 0;
      for (let i = k * d; i < (k + 1) * d; i++) if (ink[i] > 0 && (i === k * d || ink[i - 1] === 0)) runs++;
      if (runs) filled++;
      if (runs > 1) multi++;
    }
    const score = filled / n - 0.5 * (multi / Math.max(1, filled)) - 2 * cross;
    if (!best || score > best.score + 1e-9) best = { size: d, score, cross };
  }
  if (best && best.cross <= 0.02) return { size: best.size, clean: 2 };
  if (best && best.cross < 0.35) return { size: best.size, clean: 1 };
  // No edge between frames along this axis: one frame across it, or square frames when the other axis divides it.
  if (other && len % other === 0 && len / other >= 2 && len <= SHEET_LIMITS.maxImage) return { size: other, clean: 0 };
  // One frame across: clear when every split would cut drawings and it is about as long as a frame is wide.
  if (len > SHEET_LIMITS.maxFrame) return { size: SHEET_LIMITS.maxFrame, clean: 0 };
  return { size: len, clean: other && len <= other * 1.5 ? 2 : 1 };
}

/** The frame size of a sheet, from where its drawings are. */
export function findGrid(img: RGBAImage): GridGuess {
  const clean = withoutBackground(img);
  const { width: w, height: h, data } = clean;
  const on = (x: number, y: number) => data[(y * w + x) * 4 + 3] > INK;
  const colInk = new Array<number>(w).fill(0);
  const rowInk = new Array<number>(h).fill(0);
  const colPairs = new Array<number>(w).fill(0);
  const rowPairs = new Array<number>(h).fill(0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!on(x, y)) continue;
      colInk[x]++;
      rowInk[y]++;
      if (x > 0 && on(x - 1, y)) colPairs[x]++;
      if (y > 0 && on(x, y - 1)) rowPairs[y]++;
    }
  const ax = axisSize(w, colInk, colPairs, null);
  const ay = axisSize(h, rowInk, rowPairs, ax.clean ? ax.size : null);
  // Square frames along x too, when only the rows had edges.
  const fx = !ax.clean && ay.clean && w % ay.size === 0 ? { size: ay.size, clean: 0 } : ax;
  const worst = Math.min(fx.clean, ay.clean);
  return { frameW: fx.size, frameH: ay.size, confidence: worst === 2 ? 'high' : worst === 1 ? 'medium' : 'low' };
}

/** A frame cut to what is drawn in it. */
function crop(f: RGBAImage): RGBAImage | null {
  let x0 = f.width;
  let y0 = f.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++)
      if (f.data[(y * f.width + x) * 4 + 3] > INK) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  for (let y = 0; y < h; y++) out.data.set(f.data.subarray(((y0 + y) * f.width + x0) * 4, ((y0 + y) * f.width + x1 + 1) * 4), y * w * 4);
  return out;
}

/** How alike two drawings are (0 to 1), lined up by their feet and middle; `flip` mirrors the second one first. */
export function likeness(a: RGBAImage | null, b: RGBAImage | null, flip: boolean): number {
  if (!a || !b) return 0;
  const tol = (n: number) => Math.max(3, n * 0.2);
  if (Math.abs(a.width - b.width) > tol(Math.max(a.width, b.width)) || Math.abs(a.height - b.height) > tol(Math.max(a.height, b.height))) return 0;
  const W = Math.max(a.width, b.width);
  const H = Math.max(a.height, b.height);
  const ox = (img: RGBAImage) => Math.floor((W - img.width) / 2);
  const px = (img: RGBAImage, x: number, y: number, mirror: boolean): number => {
    let lx = x - ox(img);
    const ly = y - (H - img.height);
    if (lx < 0 || ly < 0 || lx >= img.width || ly >= img.height) return -1;
    if (mirror) lx = img.width - 1 - lx;
    const i = (ly * img.width + lx) * 4;
    return img.data[i + 3] > INK ? i : -1;
  };
  let both = 0;
  let either = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = px(a, x, y, false);
      const j = px(b, x, y, flip);
      if (i < 0 && j < 0) continue;
      either++;
      if (i >= 0 && j >= 0 && Math.abs(a.data[i] - b.data[j]) + Math.abs(a.data[i + 1] - b.data[j + 1]) + Math.abs(a.data[i + 2] - b.data[j + 2]) < 96) both++;
    }
  return either ? both / either : 0;
}

/** Pairs of lines that are mirror images of each other (alike flipped, clearly more than alike as they are). */
function mirrorPairs(lines: (RGBAImage | null)[][]): [number, number][] {
  const n = lines.length;
  const score: { a: number; b: number; s: number }[] = [];
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) {
      const k = Math.min(3, lines[a].length, lines[b].length);
      if (!k) continue;
      let flipped = 0;
      let plain = 0;
      for (let i = 0; i < k; i++) {
        flipped += likeness(lines[a][i], lines[b][i], true);
        plain += likeness(lines[a][i], lines[b][i], false);
      }
      flipped /= k;
      plain /= k;
      if (flipped >= 0.72 && flipped >= plain + 0.08) score.push({ a, b, s: flipped });
    }
  score.sort((x, y) => y.s - x.s);
  const used = new Set<number>();
  const out: [number, number][] = [];
  for (const p of score) {
    if (used.has(p.a) || used.has(p.b)) continue;
    used.add(p.a);
    used.add(p.b);
    out.push([p.a, p.b]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

const same = (p: [number, number], a: number, b: number) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);

/** The roles of one block of lines that are directions, from its mirror pairs and the common sheet layouts. */
function blockRoles(n: number, pairs: [number, number][]): { roles: LineRole[]; how: string; sure: boolean } | null {
  if (n === 3) return { roles: ['front', 'side', 'back'], how: 'front, side, back', sure: false };
  if (n === 5) return { roles: ['front', 'front-side', 'side', 'back-side', 'back'], how: 'front, front-side, side, back-side, back', sure: false };
  // Front and back views can be mirror images of each other too (a figure holding something to one side), so the known
  // layouts are looked for among all the pairs found, not only when there is one.
  const has = (a: number, b: number) => pairs.some((p) => same(p, a, b));
  if (n === 4) {
    if (has(1, 2))
      return { roles: ['front', 'mirror', 'side', 'back'], how: 'down (front), left, right, up (back): rows 2 and 3 are mirror images', sure: true };
    if (has(1, 3))
      return { roles: ['back', 'mirror', 'front', 'side'], how: 'up (back), left, down (front), right: rows 2 and 4 are mirror images', sure: true };
    if (pairs.length === 1) {
      const [l, r] = pairs[0];
      const rest = [0, 1, 2, 3].filter((i) => i !== l && i !== r);
      const roles: LineRole[] = [];
      roles[rest[0]] = 'front';
      roles[rest[1]] = 'back';
      roles[l] = 'mirror';
      roles[r] = 'side';
      return { roles, how: `lines ${l + 1} and ${r + 1} are mirror images (the sides); the first of the others taken as the front`, sure: false };
    }
    return null;
  }
  if (n === 8) {
    // Round a ring of 8 the three side pairs about the front f are (f+1, f-1), (f+2, f-2), (f+3, f-3): the same sum,
    // 2f, counted round the ring. A front-back pair (f, f+4) has another sum and is left out.
    const bySum = new Map<number, [number, number][]>();
    for (const p of pairs) bySum.set((p[0] + p[1]) % 8, [...(bySum.get((p[0] + p[1]) % 8) ?? []), p]);
    const ring = [...bySum.values()].find((g) => g.length === 3);
    if (!ring) return null;
    const paired = new Set(ring.flat());
    const lone = [...Array(8).keys()].filter((i) => !paired.has(i));
    if (lone.length !== 2 || (lone[1] - lone[0]) % 8 !== 4) return null;
    const [front, back] = lone;
    const roles: LineRole[] = new Array(8).fill('skip');
    roles[front] = 'front';
    roles[back] = 'back';
    // Round from the front to the back the way most sheets go (clockwise: front, its left, left, back-left, back), the
    // lines on the way are the left-facing ones (left out: the game mirrors); the others face right.
    const step = (k: number) => (front + k) % 8;
    for (const [k, view] of [
      [1, 'front-side'],
      [2, 'side'],
      [3, 'back-side'],
    ] as const) {
      roles[step(k)] = 'mirror';
      roles[(front + 8 - k) % 8] = view;
    }
    return { roles, how: `8 directions round from the front (line ${front + 1}); 3 mirror pairs found`, sure: true };
  }
  return null;
}

/**
 * Read a sheet: its frame size (found, or as given) and what its rows (or columns) are. Lines are directions when the
 * mirror images or the line counts of common layouts say so; otherwise each line is taken as one animation.
 */
export function readSheet(img: RGBAImage, size?: { frameW: number; frameH: number }): SheetReading {
  const grid = size ? { ...size, confidence: 'high' as const } : findGrid(img);
  const { frameW, frameH } = grid;
  const cols = Math.max(1, Math.floor(img.width / frameW));
  const rows = Math.max(1, Math.floor(img.height / frameH));
  const frames = sheetToFrames(withoutBackground(img), frameW, frameH);
  const cropped = frames.map(crop);
  const notes: string[] = [];
  if (!size)
    notes.push(
      grid.confidence === 'high'
        ? `Frames of ${frameW} × ${frameH} pixels: every frame edge falls where nothing is drawn.`
        : grid.confidence === 'medium'
          ? `Frames of ${frameW} × ${frameH} pixels, most likely (a few drawings touch a frame edge).`
          : `Frames of ${frameW} × ${frameH} pixels is a guess (the drawings touch each other, so there are no gaps to go by): check it.`,
    );

  const lineOf = (across: boolean) => {
    const out: number[][] = [];
    const n = across ? rows : cols;
    const m = across ? cols : rows;
    for (let i = 0; i < n; i++) {
      const line: number[] = [];
      for (let j = 0; j < m; j++) {
        const f = across ? i * cols + j : j * cols + i;
        if (cropped[f]) line.push(f);
      }
      out.push(line);
    }
    return out;
  };
  const tryLayout = (across: boolean) => {
    const all = lineOf(across);
    const kept = all.map((l, i) => ({ l, i })).filter((x) => x.l.length);
    return { across, all, kept, pairs: mirrorPairs(kept.map((x) => x.l.map((f) => cropped[f]))).map(([a, b]) => [kept[a].i, kept[b].i] as [number, number]) };
  };
  /** The directions reading of a layout, or null: blocks of 8, 4, 5 or 3 lines (one animation each) as the layout says. */
  const directions = (lay: ReturnType<typeof tryLayout>, onlySure: boolean): SheetReading | null => {
    const lines = lay.all;
    const word = lay.across ? 'row' : 'column';
    const n = lines.length;
    for (const block of [8, 4, 5, 3]) {
      if (n % block || n / block > SHEET_LIMITS.maxAnimations) continue;
      const blocks: LineRole[][] = [];
      let sure = true;
      let how = '';
      for (let b = 0; b < n / block; b++) {
        const local = lay.pairs
          .filter(([x, y]) => x >= b * block && x < (b + 1) * block && y >= b * block && y < (b + 1) * block)
          .map(([x, y]) => [x - b * block, y - b * block] as [number, number]);
        const counts = lines.slice(b * block, (b + 1) * block).map((l) => l.length);
        const r = counts.some((c) => c === 0) ? null : blockRoles(block, local);
        // Blocks of 3 or 5 have no mirror images to go by: only with the same number of frames in every line.
        if (!r || (onlySure && !r.sure) || ((block === 3 || block === 5) && new Set(counts).size > 1)) {
          blocks.length = 0;
          break;
        }
        sure &&= r.sure;
        how ||= r.how;
        blocks.push(r.roles);
      }
      if (!blocks.length) continue;
      // A sheet of 3 or 5 lines with nothing else to go by could as well be animations: said so, and kept low.
      const confidence: SheetReading['confidence'] = sure ? 'high' : block === 3 || block === 5 ? 'low' : 'medium';
      const note =
        `Each ${word} is a direction${blocks.length > 1 ? `, in ${blocks.length} animations of ${block} ${word}s` : ''}: ${how}.` +
        (confidence === 'high'
          ? ''
          : ` That is a guess from the layout${block === 3 || block === 5 ? ' (no mirror images to go by)' : ''}: check the ${word}s below.`);
      return {
        frameW,
        frameH,
        cols,
        rows,
        across: lay.across,
        lines,
        mode: 'directions',
        block,
        roles: blocks.flat(),
        mirrors: lay.pairs,
        confidence,
        notes: [...notes, note],
      };
    }
    return null;
  };
  const byRow = tryLayout(true);
  const found = directions(byRow, false) ?? (rows > 1 && cols > 1 ? directions(tryLayout(false), true) : null);
  if (found) return found;
  const lines = byRow.all;
  const word = 'row';
  const n = lines.length;
  notes.push(
    n > 1
      ? `Each ${word} is taken as its own animation (no direction layout found). Name them: enemies play idle, walk, attack, pain and death.`
      : 'One animation.',
  );
  return {
    frameW,
    frameH,
    cols,
    rows,
    across: true,
    lines,
    mode: 'animations',
    block: 1,
    roles: lines.map(() => 'front'),
    mirrors: byRow.pairs,
    confidence: grid.confidence,
    notes,
  };
}

/** The suffix a view gives an animation name: "walk" (front), "walk-side"… */
export const viewName = (base: string, view: SheetView) => (view === 'front' ? base : `${base}-${view}`);

/**
 * The animations a reading gives: in directions mode one per view of each block (`names[b]` the block's name, e.g.
 * "walk"), mirrored and unused lines left out; in animations mode one per line (`names[i]`). A view given to two lines
 * of one block keeps the first.
 */
export function sheetAnimations(r: SheetReading, names: string[], fps = 8, loop = true): { animations: SheetAnimation[]; notes: string[] } {
  const animations: SheetAnimation[] = [];
  const notes: string[] = [];
  const add = (name: string, frames: number[]) => {
    if (!frames.length || animations.length >= SHEET_LIMITS.maxAnimations) return;
    if (animations.some((a) => a.name === name)) return void notes.push(`"${name}" was given to two ${r.across ? 'rows' : 'columns'}: the first is kept.`);
    animations.push({ name: name.slice(0, 24), frames: frames.slice(0, SHEET_LIMITS.maxFrames), fps, loop });
  };
  if (r.mode === 'animations') r.lines.forEach((l, i) => add(names[i] || `anim${i + 1}`, l));
  else
    r.lines.forEach((l, i) => {
      const role = r.roles[i];
      if (role === 'mirror' || role === 'skip') return;
      const b = Math.floor(i / r.block);
      add(viewName(names[b] || (b === 0 ? 'walk' : `anim${b + 1}`), role), l);
    });
  return { animations, notes };
}
