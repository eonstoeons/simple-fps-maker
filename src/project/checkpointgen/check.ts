/**
 * CKGEN: the checkpoint checker and its fixes (owner spec Part 7), on the final map data.
 *
 * Rules (codes): unreachable (every checkpoint can be got to); softlock (coming back there in the state it saves, the
 * exit can still be reached; co-op: also in any later state); order (numbers go up along the way to the exit);
 * backwards (it cannot be reached before the progress it comes after); side (on the main way, not in a side room,
 * dead end or secret); spot (none of the forbidden places: doorway, hazard, water, lift, teleporter, object,
 * cramped spot, enemy or hidden spawn, ambush area, boss arena, start, exit, walkway); facing (it does not face a
 * wall); close (no two in the same room or next to each other); count (no more than the density allows).
 *
 * Generated maps: every rule must pass (a failing generated checkpoint is moved, or removed and the rest renumbered;
 * the map is never handed out with one). Hand-made maps: reported only; unreachable and softlock are errors, the
 * rest advice. Nothing here ever changes a hand-placed checkpoint unless the owner asks (fixCheckpoints).
 */
import { checkpointsOf, storedOrder } from '../checkpoints';
import { appearsInMode } from '../multiplayer';
import type { Level, Thing } from '../types';
import { analyse, nodeOfSpot, phaseIndex, progressWords, type AnalyseOptions, type Analysis, ON_WAY } from './analyse';
import { checkpointOrder } from './order';
import { maxCount, sizeOfMap, type CheckpointDensity } from './density';
import { angleGap, faceForward, opensAhead, spotNear, spotProblems, tooClose, wayOnAngle, type Spot } from './place';
import type { SizeId } from '../generator/rules';

export type CheckpointRule = 'unreachable' | 'softlock' | 'order' | 'backwards' | 'side' | 'spot' | 'facing' | 'close' | 'count' | 'mode' | 'unchecked';

export const RULE_WORDS: Record<CheckpointRule, string> = {
  unreachable: 'Every checkpoint can be reached from the start',
  softlock: 'The exit can still be reached after coming back to each checkpoint',
  order: 'Checkpoint numbers go up along the way to the exit',
  backwards: 'No checkpoint can be reached before the progress it comes after',
  side: 'Checkpoints are on the main way, not in side rooms, dead ends or secrets',
  spot: 'No checkpoint is in a doorway, hazard, water, lift, fight, trap, crowded spot or next to the start or exit',
  facing: 'Every checkpoint faces the way on (not a wall, and not back the way the player came)',
  close: 'No two checkpoints are in the same room or next to each other',
  count: 'The number of checkpoints suits the map',
  mode: "Every checkpoint appears in this map's mode",
  unchecked: 'The way through the map could be followed',
};

export interface CheckpointFinding {
  rule: CheckpointRule;
  /** 'error': the map is not safe to use (generated: never handed out); 'warning': advice. */
  severity: 'error' | 'warning';
  message: string;
  /** The checkpoint it is about. */
  thing?: string;
  n?: number;
  floor?: number;
  x?: number;
  y?: number;
  /** The one-click fix: move it to a safe spot nearby, remove it, turn it, renumber all, or none. */
  fix: 'move' | 'remove' | 'turn' | 'renumber' | null;
  /** The fix in plain words. */
  suggestion?: string;
}

export interface CheckpointReport {
  /** No errors (warnings allowed). */
  ok: boolean;
  /** Safe to use: no errors. */
  safe: boolean;
  checked: number;
  /** The rules every checkpoint passed, in plain words. */
  passed: string[];
  failed: CheckpointFinding[];
  warnings: CheckpointFinding[];
  /** The way through could be followed (order, side and backwards rules need it). */
  routed: boolean;
  /** Each checkpoint's place on the main way (route index; -1: off it). */
  order: { id: string; n: number; routeIndex: number }[];
}

export interface CheckOptions extends AnalyseOptions {
  /** A generated map: every rule is an error. */
  generated?: boolean;
  density?: CheckpointDensity;
  size?: SizeId;
  analysis?: Analysis;
}

/**
 * Facing (CKQA): a checkpoint turned more than this many degrees from the way on where it stands faces back the way the
 * player came. Wider than a right angle so that a placed pad, turned to the nearest of eight directions that opens
 * ahead, is never called wrong by a step's difference in where the checker puts it on the way.
 */
const FACING_OFF = 120;

interface Cp {
  thing: Thing;
  floor: number;
  n: number;
  x: number;
  y: number;
  node: number;
  /** Route index it belongs to (by the progress it always has, then the nearest step). */
  i: number;
}

/** A checkpoint's place on the main way: never before the first step whose progress it always has. */
function placeOf(an: Analysis, node: number): number {
  if (!an.ok || node < 0 || !an.reached[node]) return -1;
  const near = an.nearIdx[node];
  const ph = phaseIndex(an, an.need[node]);
  if (near < 0) return -1;
  return Math.max(near, ph);
}

function cps(an: Analysis, level: Level): Cp[] {
  return checkpointsOf(level).map((c) => {
    const x = Math.floor(c.thing.x);
    const y = Math.floor(c.thing.y);
    const node = nodeOfSpot(an.nav, c.floor, x, y);
    return { thing: c.thing, floor: c.floor, n: c.n, x, y, node, i: placeOf(an, node) };
  });
}

/** Check a map's checkpoints. */
export function checkCheckpoints(level: Level, o: CheckOptions = {}): CheckpointReport {
  const list0 = checkpointsOf(level);
  const empty: CheckpointReport = { ok: true, safe: true, checked: 0, passed: [], failed: [], warnings: [], routed: true, order: [] };
  if (!list0.length) return empty;
  const an = o.analysis ?? analyse(level, o);
  const strict = !!o.generated;
  const findings: CheckpointFinding[] = [];
  const list = cps(an, level);
  const sev = (hard: boolean): 'error' | 'warning' => (hard || strict ? 'error' : 'warning');
  const at = (c: Cp) => ({ thing: c.thing.id, n: c.n, floor: c.floor, x: c.x, y: c.y });
  const flr = (c: Cp) => (level.floors.length > 1 ? ` on ${level.floors[c.floor]?.name || `floor ${c.floor + 1}`}` : '');
  if (!an.ok)
    findings.push({
      rule: 'unchecked',
      severity: sev(false),
      message: `Checkpoints could not be checked against the way through: ${an.why}`,
      fix: null,
    });
  // "Appears in" set to other modes only: never used on this map (the game leaves it out). CKP-27.
  const playMode = an.mode === 'coop' ? 'coop' : 'single';
  const unused = new Set(list.filter((c) => !appearsInMode(c.thing, playMode)).map((c) => c.thing.id));
  for (const c of list) {
    const name = `Checkpoint ${c.n}${flr(c)}`;
    if (unused.has(c.thing.id)) {
      findings.push({
        rule: 'mode',
        severity: sev(false),
        message: `${name} is set to appear only in other modes ("Appears in"), so it is never used on this ${an.mode === 'coop' ? 'Co-op' : 'Campaign'} map.`,
        ...at(c),
        fix: strict ? 'remove' : null,
        suggestion: `Set its "Appears in" to include ${an.mode === 'coop' ? 'Co-op' : 'Single player'}, or remove it.`,
      });
      continue;
    }
    if (c.node < 0 || !an.reached[c.node]) {
      if (an.solved.incomplete && c.node >= 0) continue;
      findings.push({
        rule: 'unreachable',
        severity: 'error',
        message: `${name} cannot be reached from the player start.`,
        ...at(c),
        fix: strict ? 'remove' : 'move',
        suggestion: 'Move it onto the way to the exit.',
      });
      continue;
    }
    if (an.unsafe[c.node])
      findings.push({
        rule: 'softlock',
        severity: 'error',
        message: `${name} can save the game where the exit can no longer be reached, so a player who dies would be stuck.`,
        ...at(c),
        fix: 'move',
        suggestion: 'Move it to a place the exit can always be reached from.',
      });
    else if (an.mode === 'coop' && an.coopUnsafe[c.node])
      findings.push({
        rule: 'softlock',
        severity: 'error',
        message: `${name}: in co-op, a player coming back there later can be shut in (a door the map shuts cuts it off from the exit).`,
        ...at(c),
        fix: 'move',
        suggestion: 'Move it past the door that shuts.',
      });
    if (!an.ok) continue;
    const problems = spotProblems(an, c.floor, c.x, c.y);
    const side = problems.filter((p) => /side room|off the main way|secret/.test(p));
    // Generated maps: on the main way itself, where the player walks (QA2-4/5, coordinator: within one cell of it).
    if (strict && !side.length && an.reached[c.node] && an.nearDist[c.node] > ON_WAY)
      side.push('beside the way rather than on it (a player can walk past without touching it)');
    const back = problems.filter((p) => /before the progress/.test(p));
    const spot = problems.filter((p) => !side.includes(p) && !back.includes(p) && !/never get to|unable to finish|shut in/.test(p));
    if (side.length)
      findings.push({ rule: 'side', severity: sev(false), message: `${name} is ${side[0]}.`, ...at(c), fix: 'move', suggestion: 'Move it onto the main way.' });
    if (back.length) {
      const near = an.nearIdx[c.node];
      const lost = near >= 0 ? an.route[near].state & an.monoMask & ~an.need[c.node] : 0;
      const what = lost ? progressWords(an, lost) : 'progress it comes after';
      findings.push({
        rule: 'backwards',
        severity: sev(false),
        message: `${name} can be reached before ${what}, so a player could save there without it and lose it after dying.`,
        ...at(c),
        fix: 'move',
        suggestion: `Move it to a place only reached after ${what}.`,
      });
    }
    if (spot.length)
      findings.push({
        rule: 'spot',
        severity: sev(false),
        message: `${name} is ${spot.slice(0, 2).join(', and ')}.`,
        ...at(c),
        fix: 'move',
        suggestion: 'Move it to clear, safe floor nearby.',
      });
    // Facing: the way on, not a wall.
    if (!opensAhead(an, c.floor, c.x, c.y, c.thing.angle)) {
      findings.push({
        rule: 'facing',
        severity: sev(false),
        message: `${name} faces a wall, so a player coming back there looks at the wall.`,
        ...at(c),
        fix: 'turn',
        suggestion: 'Turn it to face the way on.',
      });
    } else if (!side.length && c.i >= 0) {
      // Nor back the way the player came (CKQA): more than FACING_OFF degrees from the way on where it stands on the way.
      const want = wayOnAngle(an, c.floor, c.x, c.y, Math.min(c.i, an.route.length - 1));
      const off = want === null ? 0 : angleGap(c.thing.angle, want);
      if (off > FACING_OFF)
        findings.push({
          rule: 'facing',
          severity: sev(false),
          message: `${name} faces back the way the player came (${Math.round(off)} degrees from the way on), so a player coming back there looks the wrong way.`,
          ...at(c),
          fix: 'turn',
          suggestion: 'Turn it to face the way on.',
        });
    }
  }
  if (an.ok) {
    // Order: the numbers are the player's path order (Block 7: checkpointOrder, the same rule renumbering uses).
    const path = checkpointOrder(level, { ...o, analysis: an });
    const first = path.order.find((r) => r.n !== list.find((c) => c.thing.id === r.id)?.n);
    if (first) {
      const b = list.find((c) => c.thing.id === first.id)!;
      const a = list.find((c) => c.n === first.n);
      findings.push({
        rule: 'order',
        severity: sev(false),
        message: a
          ? `Checkpoint ${b.n} comes before checkpoint ${a.n} on the way to the exit, so reaching ${b.n} first makes ${a.n} do nothing.`
          : `Checkpoint ${b.n} is out of order on the way to the exit.`,
        ...at(b),
        fix: 'renumber',
        suggestion: 'Renumber the checkpoints by player progression.',
      });
    }
    // Two or more that can be reached in either order (coordinator ruling): said, never moved.
    for (const w of path.warnings.filter((x) => x.includes('either order')))
      findings.push({
        rule: 'order',
        severity: sev(false),
        message: w,
        fix: null,
        suggestion: 'Keep one checkpoint after both steps, and remove the others in between.',
      });
    // Close together.
    for (let k = 0; k < list.length; k++)
      for (let j = k + 1; j < list.length; j++) {
        const a = list[k];
        const b = list[j];
        if (a.i < 0 || b.i < 0 || unused.has(a.thing.id) || unused.has(b.thing.id)) continue;
        if (tooClose(an, a, b))
          findings.push({
            rule: 'close',
            severity: sev(false),
            message: `Checkpoints ${a.n} and ${b.n} are right next to each other (or in the same room); one is enough there.`,
            ...at(b),
            fix: strict ? 'remove' : 'move',
            suggestion: `Remove checkpoint ${b.n} or move it further along.`,
          });
      }
    if (o.density) {
      const most = maxCount(o.density, o.size ?? sizeOfMap(level));
      if (list.length > most)
        findings.push({
          rule: 'count',
          severity: sev(false),
          message: `The map has ${list.length} checkpoints; ${o.density === 'off' ? 'checkpoints are set to Off' : `${o.density[0].toUpperCase()}${o.density.slice(1)} allows up to ${most}`}.`,
          fix: 'remove',
          suggestion: 'Remove the extra checkpoints.',
        });
    }
  }
  const failed = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warning');
  const bad = new Set(findings.map((f) => f.rule));
  const rules: CheckpointRule[] = [
    'unreachable',
    'softlock',
    'order',
    'backwards',
    'side',
    'spot',
    'facing',
    'close',
    'mode',
    ...(o.density ? (['count'] as const) : []),
  ];
  return {
    ok: !failed.length,
    safe: !failed.length,
    checked: list.length,
    passed: an.ok
      ? rules.filter((r) => !bad.has(r)).map((r) => RULE_WORDS[r])
      : rules.filter((r) => (r === 'unreachable' || r === 'softlock') && !bad.has(r)).map((r) => RULE_WORDS[r]),
    failed,
    warnings,
    routed: an.ok,
    order: list.map((c) => ({ id: c.thing.id, n: c.n, routeIndex: c.i })),
  };
}

/**
 * Renumber a map's checkpoints by the player's path (Block 7: checkpointOrder in ./order.ts, the one rule). Nothing
 * moves. With no way through the numbers stay, and the note says why.
 */
export function renumberByPath(level: Level, o: AnalyseOptions & { analysis?: Analysis } = {}): { level: Level; changed: number; notes: string[] } {
  if (checkpointsOf(level).length < 2) return { level, changed: 0, notes: [] };
  const r = checkpointOrder(level, o);
  if (!r.ok) return { level, changed: 0, notes: [`Checkpoint order needs fixing: ${r.why}`] };
  return { level: r.level, changed: r.changed, notes: r.warnings };
}

export interface FixResult {
  level: Level;
  /** What was done, one plain sentence each. */
  done: string[];
  /** Problems left. */
  report: CheckpointReport;
}

/**
 * Fix checkpoint problems. Safe fixes always: turn one that faces a wall, renumber by the way through. Moving one
 * to the nearest safe spot at the same progress, and removing one with no safe spot (then renumbering): only with
 * `move` / `remove` (the editor asks first on hand-made maps; generated maps always allow both). Bounded rounds.
 */
export function fixCheckpoints(level: Level, o: CheckOptions & { move?: boolean; remove?: boolean } = {}): FixResult {
  const done: string[] = [];
  let lv = level;
  for (let round = 0; round < 4; round++) {
    const an = analyse(lv, o);
    const report = checkCheckpoints(lv, { ...o, analysis: an });
    const all = [...report.failed, ...report.warnings];
    if (!all.length || !an.ok) return { level: lv, done, report };
    let changed = false;
    // Turn.
    for (const f of all.filter((x) => x.fix === 'turn')) {
      const c = cps(an, lv).find((k) => k.thing.id === f.thing);
      if (!c || c.i < 0) continue;
      const a = faceForward(an, c.floor, c.x, c.y, Math.min(c.i, an.route.length - 1));
      if (a !== null && a !== c.thing.angle) {
        lv = withThing(lv, c.thing.id, (t) => ({ ...t, angle: a }));
        done.push(`Turned checkpoint ${c.n} to face the way on.`);
        changed = true;
      }
    }
    // Move or remove.
    const handled = new Set<string>();
    for (const f of all) {
      if (!f.thing || handled.has(f.thing) || (f.fix !== 'move' && f.fix !== 'remove')) continue;
      handled.add(f.thing);
      const c = cps(an, lv).find((k) => k.thing.id === f.thing);
      if (!c) continue;
      const others = cps(an, lv).filter((k) => k.thing.id !== f.thing && k.i >= 0);
      const spot = f.fix === 'move' && o.move ? nearestSafe(an, c, others) : null;
      if (spot) {
        lv = moveThing(lv, c.thing.id, spot.floor, (t) => ({ ...t, x: spot.x + 0.5, y: spot.y + 0.5, angle: spot.angle }));
        done.push(`Moved checkpoint ${c.n} to a safe spot nearby (${spot.x}, ${spot.y}).`);
        changed = true;
      } else if (o.remove) {
        lv = { ...lv, floors: lv.floors.map((fl) => ({ ...fl, things: fl.things.filter((t) => t.id !== c.thing.id) })) };
        done.push(
          `Removed checkpoint ${c.n}: ${f.message
            .replace(/^Checkpoints? \d+(?:(?:, | and )\d+)*(?: on .+? (?=is |are |can |comes |faces ))? ?/, '')
            .replace(/^is /, 'it was ')
            .replace(/^are /, 'they were ')
            .replace(/^can /, 'it could ')}`,
        );
        changed = true;
      }
    }
    // Renumber (after removals too: no gaps, numbers up along the way).
    const before = lv;
    lv = tidyNumbers(lv);
    const rn = renumberByPath(lv, o);
    if (rn.changed) {
      lv = rn.level;
      done.push(`Renumbered ${rn.changed} checkpoint${rn.changed === 1 ? '' : 's'} so the numbers go up along the way to the exit.`);
    }
    if (!changed && lv === before && !rn.changed) return { level: lv, done, report };
  }
  return { level: lv, done, report: checkCheckpoints(lv, o) };
}

/** Numbers 1..N in present order (after a removal). */
function tidyNumbers(level: Level): Level {
  const want = new Map<string, number>();
  checkpointsOf(level).forEach((c) => {
    if (storedOrder(c.thing) !== c.n) want.set(c.thing.id, c.n);
  });
  if (!want.size) return level;
  return withThings(level, (t) => (want.has(t.id) ? { ...t, props: { ...t.props, order: want.get(t.id)! } } : t));
}

function withThing(level: Level, id: string, f: (t: Thing) => Thing): Level {
  return withThings(level, (t) => (t.id === id ? f(t) : t));
}

/** A thing changed and put on floor `to` (a safe spot can be on another floor: CKQA (a)). */
function moveThing(level: Level, id: string, to: number, f: (t: Thing) => Thing): Level {
  const from = level.floors.findIndex((fl) => fl.things.some((t) => t.id === id));
  if (from < 0) return level;
  if (from === to) return withThing(level, id, f);
  const t = f(level.floors[from].things.find((x) => x.id === id)!);
  return {
    ...level,
    floors: level.floors.map((fl, k) =>
      k === from ? { ...fl, things: fl.things.filter((x) => x.id !== id) } : k === to ? { ...fl, things: [...fl.things, t] } : fl,
    ),
  };
}

function withThings(level: Level, f: (t: Thing) => Thing): Level {
  return { ...level, floors: level.floors.map((fl) => ({ ...fl, things: fl.things.map(f) })) };
}

/** The nearest safe spot on the main way at the same progress as checkpoint c (searching out from its place). */
function nearestSafe(an: Analysis, c: Cp, others: Cp[]): Spot | null {
  const L = an.route.length;
  let from = c.i;
  if (from < 0) {
    // Off the main way: start from the first step with the progress it always has.
    from = c.node >= 0 && an.reached[c.node] ? Math.max(0, phaseIndex(an, an.need[c.node])) : -1;
    if (from < 0) return null;
  }
  for (let d = 0; d <= 40; d++)
    for (const i of d ? [from + d, from - d] : [from]) {
      if (i < 10 || i >= L - 10) continue;
      const s = spotNear(an, i);
      if (!s) continue;
      if (others.some((k) => tooClose(an, { floor: s.floor, x: s.x, y: s.y, i }, k))) continue;
      return s;
    }
  return null;
}

/**
 * Generated maps (one call per generator path, after the final layout and story, before the final gate): check the
 * map's checkpoints and fix what fails (move, else remove and renumber), a few rounds at most. `ok` false: a
 * checkpoint problem is left and the map must not be handed out (the generator then makes the next variation).
 */
export function settleCheckpoints(level: Level, o: CheckOptions = {}): { level: Level; ok: boolean; done: string[]; report: CheckpointReport } {
  if (!checkpointsOf(level).length)
    return { level, ok: true, done: [], report: { ok: true, safe: true, checked: 0, passed: [], failed: [], warnings: [], routed: true, order: [] } };
  const first = checkCheckpoints(level, { ...o, generated: true });
  if (first.ok) return { level, ok: true, done: [], report: first };
  const fix = fixCheckpoints(level, { ...o, generated: true, move: true, remove: true });
  return { level: fix.level, ok: fix.report.ok, done: fix.done, report: fix.report };
}
