/**
 * Stairs one step at a time (STAIR S4, the Stairs tool's "One step at a time"). A click on floor puts down one
 * step (1 or 2 above the floor, 1 to 4 wide). A click in front of the top step of a staircase adds the next
 * step, one higher, across the same lanes; a drag from the top step (or from the cell in front of it) adds a
 * step for each cell it goes on. New steps get the staircase's number (Cell.stairs), so it stays one staircase
 * (a second drag from the top of stairs used to make a second staircase). Steps never cut through anything:
 * a wall, door, window, lift, opening, another staircase's step or too little headroom refuses, with a reason.
 * Under the floor above, the steps' ceilings stop at it (no unseen hole upstairs, as stairs.ts capUnderFloorAbove)
 * until a player's head needs the room: on a step, or on the next one while still over it. There the floor above
 * opens. The step level with that floor keeps the floor over it, as stairs dragged up to it do (buildStairs).
 * Pure: the editor's commands and previews use it (commands.ts handSteps).
 */
import { replaceFloor } from './maps';
import { cellAt, clampHeight, inBounds, updateCells, type StairsOptions, type StairsPlan } from './ops';
import { findStairs, lidOver, type StairRun } from './stairs';
import { HEIGHT_STEPS_PER_WALL, MAX_HEIGHT, MAX_STEP_UP, OPEN, PLAYER_HEIGHT, type Cell, type CellPos, type Floor, type Level } from './types';

export interface StepsPlan {
  /** The new steps (stepIndex from 0, the first new one), as stairs plans give them: for the preview and the build. */
  plan: StairsPlan;
  /** The staircase they go on (its number), or 0: a new staircase. */
  onto: number;
  /** How many steps that staircase has before these (0: a new one). */
  had: number;
  /** Steps already there whose ceiling goes up (a head on the next step needs the room): cell index and height. */
  raise: { i: number; ceilingHeight: number }[];
  /** The floor above: cells over the steps that become an opening (a player's head needs the room), and walls there. */
  open: number[];
  walls: number[];
  /** Refused: why, in plain words (nothing is built; `plan.cells` is where they would have gone). */
  why?: string;
  /** What it does, for the preview ("Step 4 of these stairs (height 3 → 4)"), or, building nothing, what to do. */
  label: string;
}

const N4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * The top step of a staircase: its highest cells, the row furthest along the way it climbs. (A top step level with
 * the floor past it is not in the staircase's rows, but it is its step.)
 */
function topOf(floor: Floor, run: StairRun): number[] {
  const W = floor.width;
  const hOf = (i: number) => floor.cells[i].floorHeight;
  const top = Math.max(...run.cells.map(hOf));
  const at = run.cells.filter((i) => hOf(i) === top);
  if (run.rows.length < 2) return at;
  const along = (i: number) => (run.axis === 'x' ? i % W : Math.floor(i / W)) * run.climb;
  const far = Math.max(...at.map(along));
  return at.filter((i) => along(i) === far);
}

/** How many steps a staircase has (its rows, and a top step level with the floor past it). */
function stepsOf(floor: Floor, run: StairRun): number {
  const top = topOf(floor, run);
  return run.rows.length + (run.rows[run.rows.length - 1].includes(top[0]) ? 0 : 1);
}

/**
 * The ways a staircase can go on from its top step: along its climb once it has two steps or more; a single step
 * across its row (either side), any way for a single cell.
 */
function waysOn(floor: Floor, run: StairRun): [number, number][] {
  if (run.rows.length >= 2) return [run.axis === 'x' ? [run.climb, 0] : [0, run.climb]];
  const row = topOf(floor, run);
  if (row.length === 1) return N4;
  const W = floor.width;
  const alongX = row.every((i) => Math.floor(i / W) === Math.floor(row[0] / W));
  return alongX
    ? [
        [0, 1],
        [0, -1],
      ]
    : [
        [1, 0],
        [-1, 0],
      ];
}

/** Why a cell cannot take a step of staircase `onto` (its number; 0 for a new one), or null. */
function blocked(floor: Floor, x: number, y: number, onto: number): string | null {
  if (!inBounds(floor, x, y)) return `the steps would go off the map at ${x}, ${y}`;
  const c = cellAt(floor, x, y)!;
  if (c.kind === 'wall') return `a wall is in the way at ${x}, ${y}`;
  if (c.kind !== 'floor') return `there is no floor at ${x}, ${y}: steps go on floor`;
  if (c.door) return `a door is in the way at ${x}, ${y}`;
  if (c.window) return `a window is in the way at ${x}, ${y}`;
  if (c.lift) return `a lift is in the way at ${x}, ${y}`;
  if (c.floor === OPEN) return `an opening to the floor below is at ${x}, ${y}`;
  if (c.stairs && c.stairs !== onto && findStairs(floor, { x, y })) return `another staircase's step is at ${x}, ${y}`;
  return null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Steps from a towards b on floor f (a click: a === b). See the file's comment. Options: width and stepHeight
 * (the rise of each new step), and the textures and light new steps get (as dragged stairs).
 */
export function planSteps(level: Level, f: number, a: CellPos, b: CellPos, o: StairsOptions): StepsPlan {
  const floor = level.floors[f];
  const W = floor.width;
  const rise = Math.max(1, Math.min(2, Math.round(o.stepHeight)));
  const none = (label: string, why?: string): StepsPlan => ({
    plan: { cells: [], steps: 0, startHeight: 0, endHeight: 0, axis: 'x', sign: 1, meets: false, needs: 0 },
    onto: 0,
    had: 0,
    raise: [],
    open: [],
    walls: [],
    label,
    ...(why ? { why } : {}),
  });
  if (!inBounds(floor, a.x, a.y)) return none('Outside the map', 'the steps would start outside the map');
  const along = (u: [number, number]) => (b.x - a.x) * u[0] + (b.y - a.y) * u[1];

  // Which staircase they go on, the first new row, the way they go, and how many steps.
  let run: StairRun | null = null;
  let row0: CellPos[] = [];
  let u: [number, number] = [1, 0];
  let count = 1;
  const here = cellAt(floor, a.x, a.y)!;
  const mine = here.kind === 'floor' && here.stairs ? findStairs(floor, a) : null;
  if (mine) {
    // On a staircase: from its top step on, never from a step lower down.
    const top = topOf(floor, mine);
    const i = a.y * W + a.x;
    if (!top.includes(i)) {
      const k = mine.rows.findIndex((r) => r.includes(i));
      return none(
        k >= 0
          ? `This is step ${k + 1} of ${stepsOf(floor, mine)}: add steps from the top step, or click in front of it`
          : 'This is not the top step: add steps from the top step, or click in front of it',
      );
    }
    const best = waysOn(floor, mine)
      .filter((w) => along(w) > 0)
      .sort((p, q) => along(q) - along(p))[0];
    if (!best) return none(mine.rows.length >= 2 ? 'Click in front of the top step to add the next one' : 'Click beside this step to add the next one');
    run = mine;
    u = best;
    count = along(u);
    row0 = top.map((j) => ({ x: (j % W) + u[0], y: Math.floor(j / W) + u[1] }));
  } else {
    // In front of the top step of a staircase: it goes on there.
    for (const [dx, dy] of N4) {
      const n = cellAt(floor, a.x - dx, a.y - dy);
      if (!n || n.kind !== 'floor' || !n.stairs) continue;
      const s = findStairs(floor, { x: a.x - dx, y: a.y - dy });
      if (!s || !topOf(floor, s).includes((a.y - dy) * W + a.x - dx)) continue;
      if (!waysOn(floor, s).some((w) => w[0] === dx && w[1] === dy)) continue;
      run = s;
      u = [dx, dy];
      break;
    }
    if (run) {
      count = 1 + Math.max(0, along(u));
      row0 = topOf(floor, run).map((j) => ({ x: (j % W) + u[0], y: Math.floor(j / W) + u[1] }));
    } else {
      // A new staircase: its first step here, across the way the drag goes (a click: climbing east, as a click
      // with the drag tool), its lanes as dragged stairs have them.
      const why = blocked(floor, a.x, a.y, 0);
      if (why) return { ...none(cap(why), why), plan: { ...none('').plan, cells: [{ x: a.x, y: a.y, floorHeight: 0, ceilingHeight: 0, stepIndex: 0 }] } };
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      u = Math.abs(dx) >= Math.abs(dy) ? [dx < 0 ? -1 : 1, 0] : [0, dy < 0 ? -1 : 1];
      count = 1 + Math.max(0, along(u));
      const width = Math.max(1, Math.min(4, Math.round(o.width)));
      const first = -Math.floor((width - 1) / 2);
      for (let k = 0; k < width; k++) row0.push(u[0] ? { x: a.x, y: a.y + first + k } : { x: a.x + first + k, y: a.y });
    }
  }
  const top = run ? topOf(floor, run) : [];
  const from = run ? floor.cells[top[0]].floorHeight : here.floorHeight;
  const onto = run ? (floor.cells[top[0]].stairs ?? 0) : 0;
  const had = run ? stepsOf(floor, run) : 0;

  // The new steps, row by row; a row the floor already comes up to ends them (the stairs reached it).
  const cells: StairsPlan['cells'] = [];
  const raise = new Map<number, number>();
  const open = new Set<number>();
  const walls = new Set<number>();
  const above = level.floors[f + 1];
  let why: string | undefined;
  let reached = '';
  // The step before (the top step for the first new one): each cell, its height and ceiling, and its planned entry.
  let prev = top.map((i) => ({ i, h: floor.cells[i].floorHeight, ceil: floor.cells[i].ceilingHeight, planned: null as StairsPlan['cells'][number] | null }));
  for (let j = 0; j < count && !why; j++) {
    const h = from + (j + 1) * rise;
    const row = row0.map((p) => ({ x: p.x + u[0] * j, y: p.y + u[1] * j }));
    const problem = row.map((p) => blocked(floor, p.x, p.y, onto)).find((x) => x);
    if (problem) {
      why = problem;
      for (const p of row) cells.push({ ...p, floorHeight: h, ceilingHeight: h, stepIndex: j });
      break;
    }
    const at = row.map((p) => cellAt(floor, p.x, p.y)!);
    // Floor at the height of the step before or of this one: the stairs have reached it (a landing, a raised room).
    if ((run || j > 0) && at.every((c) => c.floorHeight >= h - rise && c.floorHeight <= h)) {
      if (j === 0) return none(`The floor in front is already at height ${at[0].floorHeight}: the stairs reach it`);
      reached = ` · they reach the floor at height ${at[0].floorHeight}`;
      break;
    }
    if (h > MAX_HEIGHT) {
      why = `a step there would be higher than a map goes (height ${MAX_HEIGHT})`;
      break;
    }
    // A head on this step, still over the step before, needs the room there too: it opens up if it must.
    for (const q of prev) {
      if (q.ceil >= h + PLAYER_HEIGHT) continue;
      const lid = lidOver(level, f, q.i);
      if (lid.solid && lid.at < h + PLAYER_HEIGHT) {
        const up = above!.cells[q.i];
        if (up.door || up.window || up.lift) {
          why = `there is a ${up.door ? 'door' : up.window ? 'window' : 'lift'} on ${above!.name} right over ${q.i % W}, ${Math.floor(q.i / W)}`;
          break;
        }
        open.add(q.i);
      } else if (!lid.solid && Number.isFinite(lid.at) && lid.at < h + PLAYER_HEIGHT) walls.add(q.i);
      const to = clampHeight(Math.max(q.ceil, q.h + HEIGHT_STEPS_PER_WALL, h + PLAYER_HEIGHT));
      if (q.planned) q.planned.ceilingHeight = to;
      else raise.set(q.i, to);
    }
    const next: typeof prev = [];
    for (let k = 0; k < row.length && !why; k++) {
      const p = row[k];
      const c = at[k];
      if (c.floorHeight > h) {
        why = `the floor at ${p.x}, ${p.y} is at height ${c.floorHeight}, higher than the next step (${h})`;
        break;
      }
      const i = p.y * W + p.x;
      const lid = lidOver(level, f, i);
      let ceil = clampHeight(Math.max(c.ceilingHeight, h + HEIGHT_STEPS_PER_WALL));
      if (lid.solid) {
        const up = above!.cells[i];
        if (h > lid.at) why = `${above!.name}'s floor is at height ${lid.at} over ${p.x}, ${p.y}: the steps can go up to it, no higher`;
        else if (h < lid.at && h + PLAYER_HEIGHT > lid.at) {
          // A player's head needs the room: the floor above opens over this step.
          if (up.door || up.window || up.lift)
            why = `there is a ${up.door ? 'door' : up.window ? 'window' : 'lift'} on ${above!.name} right over ${p.x}, ${p.y}`;
          else open.add(i);
        } else if (h < lid.at)
          // Under the floor above: the ceiling stops at it (it stays where it was if it was higher already).
          ceil = Math.min(ceil, Math.max(lid.at, c.ceilingHeight));
      } else if (Number.isFinite(lid.at) && h + PLAYER_HEIGHT > lid.at) walls.add(i);
      const planned = { x: p.x, y: p.y, floorHeight: h, ceilingHeight: ceil, stepIndex: j };
      cells.push(planned);
      next.push({ i, h, ceil, planned });
    }
    prev = next;
  }
  const steps = cells.length ? cells[cells.length - 1].stepIndex + 1 : 0;
  const to = from + steps * rise;
  const plan: StairsPlan = {
    cells,
    steps,
    startHeight: from,
    endHeight: to,
    axis: u[0] ? 'x' : 'y',
    sign: (u[0] || u[1]) < 0 ? -1 : 1,
    meets: false,
    needs: 0,
  };
  if (why) return { plan, onto, had, raise: [], open: [], walls: [], why, label: cap(why) };
  const which = !run
    ? `${steps} step${steps === 1 ? '' : 's'} up (height ${from} → ${to})`
    : `${steps === 1 ? 'Step' : 'Steps'} ${had + 1}${steps > 1 ? `–${had + steps}` : ''} of these stairs (height ${from} → ${to})`;
  const end = cells[cells.length - 1];
  const lid = above && end ? lidOver(level, f, end.y * W + end.x) : null;
  const up = lid?.solid && to === lid.at ? ` · up to ${above!.name}` : open.size + walls.size ? ` · opens ${above!.name} above them` : '';
  // Up to the floor above: it opens over every step but the top one whose ceiling (a wall's height over the step)
  // would pass it, as over a staircase dragged up to it, not only where a head needs the room (STQA: the same stairs
  // stacked step by step and dragged in one go are the same).
  if (lid?.solid && to === lid.at) {
    const all = [
      ...(run ? run.cells : []).map((i) => ({
        i,
        h: floor.cells[i].floorHeight,
        ceil: floor.cells[i].ceilingHeight,
        planned: null as StairsPlan['cells'][number] | null,
      })),
      ...cells.map((c) => ({ i: c.y * W + c.x, h: c.floorHeight, ceil: c.ceilingHeight, planned: c })),
    ];
    for (const q of all) {
      if (q.h >= to) continue;
      const over = lidOver(level, f, q.i);
      const cell = above!.cells[q.i];
      const ceil = clampHeight(Math.max(q.ceil, q.h + HEIGHT_STEPS_PER_WALL));
      if (!over.solid || ceil <= over.at || cell.door || cell.window || cell.lift) continue;
      open.add(q.i);
      if (q.planned) q.planned.ceilingHeight = Math.max(q.planned.ceilingHeight, ceil);
      else if (ceil > q.ceil) raise.set(q.i, Math.max(raise.get(q.i) ?? 0, ceil));
    }
  }
  const next = !run && steps === 1 && !up ? ' · click in front of it for the next' : '';
  return {
    plan,
    onto,
    had,
    raise: [...raise].map(([i, ceilingHeight]) => ({ i, ceilingHeight })),
    open: [...open],
    walls: [...walls],
    label: `${which}${up}${reached}${next}`,
  };
}

/** Build the steps planned (planSteps, not refused): one change to the map. */
export function buildSteps(level: Level, f: number, s: StepsPlan, o: StairsOptions): Level {
  if (s.why || !s.plan.cells.length) return level;
  const floor = level.floors[f];
  let mark = s.onto;
  if (!mark) {
    mark = 1;
    for (const c of floor.cells) if (c.stairs && c.stairs >= mark) mark = c.stairs + 1;
  }
  const cells = floor.cells.slice();
  for (const r of s.raise) cells[r.i] = { ...cells[r.i], ceilingHeight: r.ceilingHeight };
  for (const p of s.plan.cells) {
    const i = p.y * floor.width + p.x;
    // As dragged stairs: the step's riser texture, the floor brush (or the floor it is on), no lift or door.
    const { lift: _lift, ...kept }: Cell = cells[i];
    cells[i] = {
      ...kept,
      stairs: mark,
      kind: 'floor',
      wall: o.step,
      floor: o.floor !== OPEN ? o.floor : kept.floor,
      floorHeight: p.floorHeight,
      ceilingHeight: p.ceilingHeight,
      light: o.light ?? kept.light,
      door: null,
    };
  }
  let next = replaceFloor(level, { ...floor, cells });
  const above = next.floors[f + 1];
  if (above && (s.open.length || s.walls.length)) {
    let up = updateCells(above, s.open, ({ water: _w, lift: _l, ...c }) => ({ ...c, floor: OPEN }));
    up = updateCells(up, s.walls, (c) => ({
      ...c,
      kind: 'floor',
      floor: OPEN,
      ceiling: o.ceiling,
      floorHeight: 0,
      ceilingHeight: HEIGHT_STEPS_PER_WALL,
      door: null,
    }));
    next = replaceFloor(next, up);
  }
  return next;
}

// ---------------------------------------------------------------- one step of a staircase (STAIR S5)

/** The steps of a staircase, bottom to top: its rows, and a top step level with the floor past it. */
export function stepRows(floor: Floor, run: StairRun): number[][] {
  const top = topOf(floor, run);
  return run.rows[run.rows.length - 1].includes(top[0]) ? run.rows : [...run.rows, top];
}

/** The step of a staircase cell i is on: its row, which step it is (1 from the bottom) and how many there are. */
export function stepOf(floor: Floor, run: StairRun, i: number): { row: number[]; n: number; of: number } | null {
  const rows = stepRows(floor, run);
  const k = rows.findIndex((r) => r.includes(i));
  return k < 0 ? null : { row: rows[k], n: k + 1, of: rows.length };
}

/**
 * A step raised or lowered by `by` (Properties: Raise, Lower). Its ceiling keeps a player's room above it where
 * nothing is over it; under the floor above, a step a player would not fit on is refused. Returns the map, or why not.
 */
export function moveStep(level: Level, f: number, row: readonly number[], by: number): Level | string {
  const floor = level.floors[f];
  const above = level.floors[f + 1];
  const W = floor.width;
  const h = floor.cells[row[0]].floorHeight + by;
  if (h > MAX_HEIGHT || h < -MAX_HEIGHT) return 'a step cannot go that far';
  const ceil = new Map<number, number>();
  for (const i of row) {
    const c = floor.cells[i];
    const lid = lidOver(level, f, i);
    if (lid.solid && h !== lid.at && h + PLAYER_HEIGHT > Math.max(lid.at, c.ceilingHeight))
      return `a player would not fit on it under ${above!.name} at ${i % W}, ${Math.floor(i / W)}`;
    ceil.set(
      i,
      lid.solid && h < lid.at
        ? Math.max(c.ceilingHeight, Math.min(h + HEIGHT_STEPS_PER_WALL, lid.at))
        : clampHeight(Math.max(c.ceilingHeight, h + HEIGHT_STEPS_PER_WALL)),
    );
  }
  const cells = floor.cells.slice();
  for (const i of row) cells[i] = { ...cells[i], floorHeight: h, ceilingHeight: ceil.get(i)! };
  return replaceFloor(level, { ...floor, cells });
}

/**
 * One step taken out (Properties: Delete step; Delete with the step selected): it becomes floor at the height the
 * stairs start from. The top or bottom step: the stairs are one step shorter. A step in between leaves a gap the map
 * check reports, with a fix that puts it back (the cells keep the staircase's number, so the check knows them).
 */
export function deleteStep(level: Level, f: number, run: StairRun, row: readonly number[]): Level {
  const floor = level.floors[f];
  const rows = stepRows(floor, run);
  const k = rows.findIndex((r) => r.includes(row[0]));
  const end = k === 0 || k === rows.length - 1;
  const cells = floor.cells.slice();
  for (const i of row) {
    const { stairs, ...c } = cells[i];
    cells[i] = { ...c, ...(end || !stairs ? {} : { stairs }), floorHeight: run.base, ceilingHeight: run.ceiling };
  }
  return replaceFloor(level, { ...floor, cells });
}

export interface StepProblem {
  floor: number;
  /** The step's middle cell (the problem's place), its row, which step it is, of how many. */
  at: CellPos;
  row: number[];
  n: number;
  of: number;
  /** Its height now, and the height it needs (the map check's fix puts it there). */
  height: number;
  to: number;
  /** 'gap': lower than the step before it (taken out); 'high': too high to climb onto, or past. */
  kind: 'gap' | 'high';
}

/**
 * Steps that break their staircase (the map check, STAIR S5): one step of hand-built stairs (cells sharing a stair
 * number, Cell.stairs, in straight rows) that a player cannot climb onto or past, where that step alone at another
 * height mends them: a step taken out (a gap) or raised or lowered too far. Unnumbered stairs, and numbered cells
 * that are not straight rows of even height (crossings, odd shapes), are left alone: no guesses.
 */
export function stepProblems(level: Level): StepProblem[] {
  const out: StepProblem[] = [];
  level.floors.forEach((floor, f) => {
    const W = floor.width;
    const groups = new Map<number, number[]>();
    floor.cells.forEach((c, i) => {
      if (c.kind === 'floor' && c.stairs) groups.set(c.stairs, [...(groups.get(c.stairs) ?? []), i]);
    });
    for (const cells of groups.values()) {
      const rows = straightRows(floor, cells);
      if (!rows || rows.rows.length < 2) continue;
      const H = rows.rows.map((r) => floor.cells[r[0]].floorHeight);
      // The floor before the bottom step (along the stairs), when there is plain floor there.
      const b0 = rows.rows[0].map((i) => i - rows.step);
      const bc = b0.every((j) => j >= 0 && j < floor.cells.length && Math.abs((j % W) - ((j + rows.step) % W)) <= 1) ? b0.map((j) => floor.cells[j]) : [];
      const B = bc.length && bc.every((c) => c.kind === 'floor' && !c.stairs && c.floorHeight === bc[0].floorHeight) ? bc[0].floorHeight : null;
      const dir = Math.sign(H[H.length - 1] - (B ?? H[0]));
      if (!dir) continue;
      const bad = (x: number, y: number) => Math.sign(y - x) === -dir || Math.abs(y - x) > MAX_STEP_UP;
      const diffs = H.slice(1)
        .map((h, k) => Math.abs(h - H[k]))
        .filter((d) => d > 0 && d <= MAX_STEP_UP);
      const rise = diffs.length ? diffs.sort((p, q) => p - q)[Math.floor(diffs.length / 2)] : 1;
      const fits = (k: number): number | null => {
        const prev = k > 0 ? H[k - 1] : B;
        if (prev === null) return null;
        if (k === H.length - 1) return prev + dir * rise;
        const d = H[k + 1] - prev;
        if (Math.sign(d) !== dir || Math.abs(d) < 2 || Math.abs(d) > 2 * MAX_STEP_UP) return null;
        return prev + dir * Math.ceil(Math.abs(d) / 2);
      };
      const seen = new Set<number>();
      for (let k = 0; k < H.length; k++) {
        const prev = k > 0 ? H[k - 1] : B;
        if (prev === null || !bad(prev, H[k])) continue;
        // The step that, alone at another height, mends it: this one, or the one before.
        for (const j of [k, k - 1]) {
          if (j < 0 || seen.has(j)) continue;
          const to = fits(j);
          if (to === null) continue;
          const after = H.map((h, q) => (q === j ? to : h));
          const prevOk = (q: number) => {
            const p = q > 0 ? after[q - 1] : B;
            return p === null || !bad(p, after[q]);
          };
          if (!after.every((_, q) => prevOk(q))) continue;
          seen.add(j);
          const row = rows.rows[j];
          const mid = row[Math.floor(row.length / 2)];
          out.push({
            floor: f,
            at: { x: mid % W, y: Math.floor(mid / W) },
            row,
            n: j + 1,
            of: H.length,
            height: H[j],
            to,
            kind: Math.sign(to - H[j]) === dir ? 'gap' : 'high',
          });
          break;
        }
      }
    }
  });
  return out;
}

/** The map check's id for a step problem ("stairs-step:<floor>:<x>,<y>"). */
export const stepProblemId = (p: StepProblem) => `stairs-step:${p.floor}:${p.at.x},${p.at.y}`;

/** Cells in straight rows across one axis, each row one height, the rows side by side: bottom to top as the cells lie. */
function straightRows(floor: Floor, cells: number[]): { rows: number[][]; step: number } | null {
  const W = floor.width;
  for (const axis of ['x', 'y'] as const) {
    const key = (i: number) => (axis === 'x' ? i % W : Math.floor(i / W));
    const lane = (i: number) => (axis === 'x' ? Math.floor(i / W) : i % W);
    const by = new Map<number, number[]>();
    for (const i of cells) by.set(key(i), [...(by.get(key(i)) ?? []), i]);
    const ks = [...by.keys()].sort((p, q) => p - q);
    if (ks[ks.length - 1] - ks[0] !== ks.length - 1) continue;
    const rows = ks.map((k) => by.get(k)!.sort((p, q) => lane(p) - lane(q)));
    const lanes = rows[0].map(lane).join();
    if (!rows.every((r) => r.map(lane).join() === lanes && r.every((i) => floor.cells[i].floorHeight === floor.cells[r[0]].floorHeight))) continue;
    // One row across x: as likely the stairs' lanes along y (looked at next).
    if (rows.length < 2 && axis === 'x') continue;
    const lo = lanes.split(',').map(Number);
    if (lo[lo.length - 1] - lo[0] !== lo.length - 1) continue;
    // Bottom to top: the end nearer the floor they start from first (the lower end).
    const first = floor.cells[rows[0][0]].floorHeight;
    const last = floor.cells[rows[rows.length - 1][0]].floorHeight;
    const step = axis === 'x' ? 1 : W;
    return last >= first ? { rows, step } : { rows: rows.reverse(), step: -step };
  }
  return null;
}

/** The map check's fix (one undo step, never by itself): the step put back at the height it needs. */
export function putStepBack(level: Level, p: StepProblem): Level {
  const r = moveStep(level, p.floor, p.row, p.to - p.height);
  return typeof r === 'string' ? level : r;
}
