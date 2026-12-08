/**
 * VERT: generated buildings of several floors are real, walkable floors (storeys.ts). On seeded campaign maps, with
 * stacking on (as shipped; roofs off) and with stacking off (V2 only): every floor above the ground is reached from the
 * start and leads back (the game's own space and step rules); its stairs lead somewhere; the map check finds no hole,
 * open edge, open pit or low ceiling; the game's own Mover walks every flight up and down from the cell in front of its
 * foot with the map's solid things in the way; nothing solid stands on a flight or the way to its foot (VQA-1); no ground prop reaches through a floor above; a map's
 * first variation never fails its check because of its storeys (the gallery open pit); floors are named and stacked in
 * order; versus maps stay on one floor; a map with floors above keeps its checkpoints; the same code makes the same floors.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { buildOnce, codeFrom, DEFAULT_CONTEXT, generateMap, normalizeOptions, type GenOptions, type GenResult } from './index';
import { STOREY_SWITCH, type StoreyPart } from './storeys';
import { checkpointsOf } from '../checkpoints';
import { RULES } from './rules';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import { deadEndStairs } from '../stairs';
import { validateLevel } from '../validate';
import { bodyReaches, solidRadius } from '../presets';
import { decorationSize } from '../../assets/builtin';
import { getProp } from '../../assets/library';
import { FLOOR_SPACING, HEIGHT_STEPS_PER_WALL, OPEN, type Level, type Thing } from '../types';
import { Mover, type Body, type PlayerState } from '../../runtime/player';

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Spans from which the player can walk to `target`. */
function back(space: Space, target: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  seen[target] = 1;
  const stack = [target];
  while (stack.length) {
    const t = stack.pop()!;
    const c = space.column[t];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let s = space.first[nc]; s < space.first[nc] + space.count[nc]; s++)
        if (!seen[s] && canStepSpans(space, s, t)) {
          seen[s] = 1;
          stack.push(s);
        }
    }
  }
  return seen;
}

/** What is wrong with a map's floors above the ground (empty: nothing). */
function upperProblems(level: Level, space: Space): string[] {
  const out: string[] = [];
  const sf = level.floors.findIndex((f) => f.things.some((t) => t.type === 'player_start'));
  const st = level.floors[sf].things.find((t) => t.type === 'player_start')!;
  const s0 = cellSpan(space, sf, Math.floor(st.x), Math.floor(st.y));
  const fwd = reachableSpans(space, s0);
  const home = back(space, s0);
  level.floors.forEach((fl, f) => {
    if (f === 0) return;
    if (!fl.cells.some((c) => c.kind === 'floor' && c.floor !== OPEN)) out.push(`${fl.name} is empty`);
    fl.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || c.floor === OPEN) return;
      const x = i % fl.width;
      const y = (i - x) / fl.width;
      const s = cellSpan(space, f, x, y);
      if (s < 0 || !fwd[s]) out.push(`${fl.name} (${x}, ${y}) not reached`);
      else if (!home[s]) out.push(`${fl.name} (${x}, ${y}) no way back`);
    });
  });
  for (const d of deadEndStairs(level, space)) out.push(`stairs lead nowhere at (${d.at.x}, ${d.at.y}) on floor ${d.floor}`);
  for (const p of validateLevel(level, () => true))
    if (/^(open-to-void|open-pit|low-ceiling|stairs-dead-end|unreachable|thing-unreachable)/.test(p.id)) out.push(p.id);
  return out;
}

/** How far a solid thing reaches, as the game makes its body (0: not solid). */
const reachOf = (t: Thing) => (t.type === 'barrel' ? 0.22 : t.type === 'npc' ? 0.3 : t.type === 'computer' ? 0.32 : solidRadius(t));
/** How tall a standing decoration is (height steps), as the game makes its picture and body. */
const tallOf = (t: Thing) => {
  const art = typeof t.props.art === 'string' ? t.props.art : '';
  const prop = getProp(art);
  const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(prop ? 8 : 4, t.props.size)) : decorationSize(art);
  return size * HEIGHT_STEPS_PER_WALL;
};
/** How tall a solid thing's body is (height steps), as the game makes it. */
const bodyHeight = (t: Thing) => (t.type === 'barrel' ? 3.8 : t.type === 'decoration' ? tallOf(t) : HEIGHT_STEPS_PER_WALL);

/** Walk the game's Mover through cell centres (1/60 s ticks, at most 0.08 a tick). */
function walk(mover: Mover, p: PlayerState, path: number[], W: number): void {
  for (const k of path) {
    const tx = (k % W) + 0.5;
    const ty = Math.floor(k / W) + 0.5;
    for (let n = 0; n < 300; n++) {
      const dx = tx - p.x;
      const dy = ty - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.04) break;
      const s = Math.min(d, 0.08);
      mover.move(p, (dx / d) * s, (dy / d) * s, 1 / 60);
    }
  }
  for (let n = 0; n < 90; n++) mover.move(p, 0, 0, 1 / 60);
}

/** The cell in front of a flight's foot, when it is floor at the foot's height (else the foot itself). */
function approach(level: Level, f: number, flight: number[]): number {
  const W = level.width;
  const fc = level.floors[f].cells;
  const foot = flight[0];
  const app = 2 * foot - flight[1];
  return app >= 0 && app < fc.length && Math.abs((app % W) - (foot % W)) <= 1 && fc[app].kind === 'floor' && fc[app].floorHeight === fc[foot].floorHeight
    ? app
    : foot;
}

/** Every flight walked up and down by the Mover, solid things in the way (empty: nothing went wrong). */
function flightProblems(level: Level, space: Space, parts: readonly StoreyPart[]): string[] {
  const out: string[] = [];
  const W = level.width;
  const bodies: Body[] = [];
  level.floors.forEach((fl) => {
    for (const t of fl.things) {
      const r = reachOf(t);
      if (r <= 0) continue;
      const c = fl.cells[Math.floor(t.y) * W + Math.floor(t.x)];
      bodies.push({ x: t.x, y: t.y, z: fl.elevation + (c?.floorHeight ?? 0), r, h: bodyHeight(t), solid: true });
    }
  });
  const mover = new Mover(
    space,
    () => [],
    () => bodies,
  );
  for (const part of parts) {
    if (!part.flight) continue;
    const f = part.floor - 1;
    const low = level.floors[f].elevation;
    const from = approach(level, f, part.flight);
    const p: PlayerState = { x: (from % W) + 0.5, y: Math.floor(from / W) + 0.5, z: low, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: low + 5 };
    const at = (k: number) => Math.abs(p.x - ((k % W) + 0.5)) < 0.2 && Math.abs(p.y - (Math.floor(k / W) + 0.5)) < 0.2;
    walk(mover, p, part.flight, W);
    if (!at(part.flight[6]) || Math.abs(p.z - part.z) > 0.01)
      out.push(`up to ${part.kind} on floor ${part.floor}: ended at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, z ${p.z.toFixed(2)})`);
    walk(mover, p, [...part.flight.slice(0, 6).reverse(), from], W);
    if (!at(from) || Math.abs(p.z - low) > 0.01)
      out.push(`down from ${part.kind} on floor ${part.floor}: ended at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, z ${p.z.toFixed(2)})`);
  }
  return out;
}

/**
 * Solid things reaching into a flight or the cell in front of its foot (VQA-1): on the floor below, its foot, its five
 * steps and that cell; on the floor it reaches, its landing. (The cell under the landing, on the floor below, is not
 * on the way: a prop there stands under the landing, no taller than the room under it.)
 */
function blockedFlights(level: Level, parts: readonly StoreyPart[]): string[] {
  const out: string[] = [];
  const W = level.width;
  for (const part of parts) {
    if (!part.flight) continue;
    const f = part.floor - 1;
    const ways: [number, number[]][] = [
      [f, [...part.flight.slice(0, 6), approach(level, f, part.flight)]],
      [part.floor, [part.flight[6]]],
    ];
    for (const [g, cells] of ways)
      for (const t of level.floors[g]?.things ?? []) {
        const r = reachOf(t);
        if (r <= 0) continue;
        const hit = cells.find((k) => bodyReaches(t.x, t.y, r, { x: k % W, y: Math.floor(k / W) }));
        if (hit !== undefined)
          out.push(`${t.type} at (${t.x}, ${t.y}) on floor ${g} reaches (${hit % W}, ${Math.floor(hit / W)}) of the flight to floor ${part.floor}`);
      }
  }
  return out;
}

const SETTINGS = ['indoor', 'fortress', 'town', 'mixed'] as const;
const OPTIONS: Partial<GenOptions>[] = [];
for (let k = 0; k < 12; k++)
  OPTIONS.push({
    mode: 'campaign',
    size: k % 2 ? 'large' : 'medium',
    setting: SETTINGS[Math.floor(k / 2) % 4],
    code: codeFrom(5200 + k * 11),
    theme: 'random',
  });

const was = { ...STOREY_SWITCH };
const set = (stack: boolean) => {
  STOREY_SWITCH.on = true;
  STOREY_SWITCH.stack = stack;
  // (Roofs stay off, as shipped: no independent test has covered them yet.)
  STOREY_SWITCH.roofs = false;
  STOREY_SWITCH.bridges = false;
};
afterAll(() => Object.assign(STOREY_SWITCH, was));

describe('VERT: buildings of several floors (storeys.ts)', () => {
  set(true);
  const stacked = OPTIONS.map((o) => ({ o, r: generateMap(o) }));
  set(false);
  const plain = OPTIONS.map((o) => ({ o, r: generateMap(o) }));
  const all: { o: Partial<GenOptions>; r: GenResult }[] = [...stacked, ...plain];

  it('most of these maps get a building of two floors or more, some of three or more, and every map passes its checks', () => {
    expect(stacked.filter((m) => m.r.level.floors.length > 1).length).toBeGreaterThanOrEqual(6);
    expect(stacked.some((m) => m.r.level.floors.length > 2)).toBe(true);
    for (const m of all) expect(m.r.ok, `${m.o.code}: ${m.r.check.failures.join('; ')}`).toBe(true);
  });

  it('every floor above is walked to from the start and back, none empty; stairs lead somewhere; no holes, pits or open edges', () => {
    for (const m of all) if (m.r.level.floors.length > 1) expect(upperProblems(m.r.level, buildSpace(m.r.level)), m.o.code).toEqual([]);
  });

  it('the game’s Mover walks every flight up and down from the cell in front of its foot, solid things in the way', () => {
    for (const m of all) expect(flightProblems(m.r.level, buildSpace(m.r.level), m.r.storeys ?? []), m.o.code).toEqual([]);
  });

  it('nothing solid stands on a flight, its foot, the cell in front of it or its landing (VQA-1)', () => {
    for (const m of all) expect(blockedFlights(m.r.level, m.r.storeys ?? []), m.o.code).toEqual([]);
  });

  it('no standing decoration on the ground reaches through a floor above (an unseen blocker upstairs)', () => {
    for (const m of all) {
      const fl = m.r.level.floors;
      if (fl.length < 2) continue;
      const W = m.r.level.width;
      for (const t of fl[0].things) {
        if (t.type !== 'decoration' || (getProp(String(t.props.art ?? ''))?.mount ?? 'stand') !== 'stand') continue;
        const k = Math.floor(t.y) * W + Math.floor(t.x);
        const above = fl.slice(1).find((f) => f.cells[k].kind === 'wall' || (f.cells[k].kind === 'floor' && f.cells[k].floor !== OPEN));
        if (!above) continue;
        const z = fl[0].elevation + (fl[0].cells[k].kind === 'floor' ? fl[0].cells[k].floorHeight : 0);
        expect(z + tallOf(t), `${m.o.code}: ${String(t.props.art)} at (${t.x}, ${t.y})`).toBeLessThanOrEqual(
          above.elevation + (above.cells[k].kind === 'floor' ? above.cells[k].floorHeight : 0),
        );
      }
    }
  });

  it('floors are stacked in order, FLOOR_SPACING apart, named Floor 2, Floor 3… (or Roof)', () => {
    for (const m of all)
      m.r.level.floors.forEach((f, n) => {
        expect(f.elevation, m.o.code).toBe(n * FLOOR_SPACING);
        if (n > 0) expect([`Floor ${n + 1}`, 'Roof'], m.o.code).toContain(f.name);
      });
  });

  it('a first variation never fails its check because of its storeys (the gallery open pit)', () => {
    for (const o of OPTIONS.slice(0, 8)) {
      const g = normalizeOptions(o);
      STOREY_SWITCH.on = false;
      const off = buildOnce(g, DEFAULT_CONTEXT, 0);
      set(true);
      const on = buildOnce(g, DEFAULT_CONTEXT, 0);
      if (!off.check.ok || off.score.total < RULES.bar) continue;
      expect(on.check.failures, o.code).toEqual([]);
      expect(on.score.total, o.code).toBeGreaterThanOrEqual(RULES.bar);
    }
  }, 60000);

  it('a map with floors above still gets its checkpoints (CKORD-004: stairs must not take every safe spot)', () => {
    for (const m of all)
      if (m.r.storeys?.length) expect(checkpointsOf(m.r.level).length, `${m.o.code}: ${(m.r.checkpointNotes ?? []).join(' ')}`).toBeGreaterThan(0);
  });

  it('the same code makes the same floors', () => {
    set(true);
    const m = stacked.find((x) => x.r.level.floors.length > 2) ?? stacked.find((x) => x.r.level.floors.length > 1)!;
    expect(JSON.stringify(generateMap(m.o).level.floors)).toBe(JSON.stringify(m.r.level.floors));
  }, 60000);

  it('deathmatch, team and horde maps stay on one floor', () => {
    set(true);
    for (const mode of ['deathmatch', 'team', 'horde'] as const)
      expect(generateMap({ mode, size: 'large', complexity: 5, code: codeFrom(77) }).level.floors.length, mode).toBe(1);
  }, 60000);
});
