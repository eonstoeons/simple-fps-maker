/**
 * CKGEN: checkpoints on VERT's upper floors (owner, multi-level buildings: checkpoints may sit upstairs, all reachable).
 * The rule (analyse.ts, upper floors on): a spot on a floor over a room is allowed, never under a floor; enemies on
 * other floors count (no line of sight test); stair tops and landings stay clear. It goes with VERT's V2 switch
 * (STOREY_SWITCH.on): off, everything is exactly as before. Here the switch is turned on for these tests only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { generateMap, type GenResult } from '../generator';
import { STOREY_SWITCH } from '../generator/storeys';
import { checkpointsOf } from '../checkpoints';
import { defaultSettings } from '../defaults';
import { headlessGame } from '../playable/headless';
import { isFoe } from '../rules';
import { cellSpan, columnIndex, SPAN_ROOF } from '../space';
import { OPEN, PLAYER_HEIGHT, type Level, type Thing } from '../types';
import { spawnWorld, validateSpawn } from '../../runtime/spawnSafety';
import type { Story } from '../story';
import { analyse, BAD, CK_UPPER, NEAR, nodeOfSpot } from './analyse';
import { checkCheckpoints } from './index';

const was = { ...STOREY_SWITCH };
const wasUpper = CK_UPPER.on;
afterEach(() => {
  Object.assign(STOREY_SWITCH, was);
  CK_UPPER.on = wasUpper;
});

const storyOf = (r: GenResult): Story => ({ sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] });

/** Campaign maps with storeys (VERT's switch on), from a few codes: those that got a floor above (`floors` or more). */
function storeyMaps(count: number, floors = 2): GenResult[] {
  STOREY_SWITCH.on = true;
  CK_UPPER.on = true;
  const out: GenResult[] = [];
  // VERT's own seeds first (V2 on, 14:5x), then a few more.
  for (const o of [
    { theme: 'random', size: 'large', complexity: 4, place: 'auto', code: '74XQ-ERB2' },
    { theme: 'random', size: 'medium', complexity: 4, code: 'E2XQ-ERB2' },
  ] as const) {
    if (out.length >= count) break;
    const r = generateMap({ mode: 'campaign', checkpoints: 'normal', music: false, ...o });
    if (r.level.floors.length >= floors) out.push(r);
  }
  const themes = ['military', 'scifi', 'industrial', 'horror'];
  for (let k = 0; k < 16 && out.length < count; k++) {
    const r = generateMap({
      mode: 'campaign',
      theme: themes[k % themes.length],
      size: 'large',
      complexity: 5,
      route: 'exploring',
      checkpoints: 'normal',
      code: `CKUP-${1000 + k}`,
      music: false,
    });
    if (r.level.floors.length >= floors) out.push(r);
  }
  return out;
}

/** A walkable span above this cell's own (the cell is under a floor). */
function underAFloor(level: Level, an: ReturnType<typeof analyse>, f: number, x: number, y: number): boolean {
  const space = an.nav.space;
  const own = cellSpan(space, f, x, y);
  const col = columnIndex(space, x, y);
  if (own < 0 || col < 0) return false;
  for (let s = space.first[col]; s < space.first[col] + space.count[col]; s++)
    if (s !== own && !(space.flags[s] & SPAN_ROOF) && space.top[s] - space.bottom[s] >= PLAYER_HEIGHT && space.bottom[s] > space.bottom[own]) return true;
  void level;
  return false;
}

/** Stairs on any floor, or an opening in a floor, within 2 cells (the ruling: none near a checkpoint under a floor). */
function stairsOrOpeningNear(level: Level, x: number, y: number): boolean {
  for (const fl of level.floors)
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= level.width || yy >= level.height) continue;
        const c = fl.cells[yy * level.width + xx];
        if (c && c.kind === 'floor' && (c.stairs != null || c.floor === OPEN)) return true;
      }
  return false;
}

/** The spawn validator's own head room test on a spot (no 'ceiling' reason). */
function headRoom(level: Level, f: number, x: number, y: number): boolean {
  const v = validateSpawn(spawnWorld(level), { floor: f, x: x + 0.5, y: y + 0.5 });
  return !v.reasons.some((r) => r.code === 'ceiling');
}

/** A spot allowed under a floor meets the ruling: full head room (the validator), no stairs or opening within 2 cells. */
function underFloorOk(level: Level, f: number, x: number, y: number): void {
  expect(headRoom(level, f, x, y), `floor ${f} (${x}, ${y}): head room`).toBe(true);
  expect(stairsOrOpeningNear(level, x, y), `floor ${f} (${x}, ${y}): stairs or an opening within 2 cells`).toBe(false);
}

const CLOSED = BAD.stacked | BAD.opening | BAD.stair;

describe('checkpoints on upper floors (VERT storeys)', () => {
  it('off (the default until V2 is on): a floor over a room is still no place for one, as before', () => {
    const [r] = storeyMaps(1);
    expect(r, 'no storey map in 16 codes').toBeTruthy();
    const story = storyOf(r);
    const off = analyse(r.level, { mode: 'campaign', story, upperFloors: false });
    const on = analyse(r.level, { mode: 'campaign', story, upperFloors: true });
    expect(off.upper).toBe(false);
    expect(on.upper).toBe(true);
    // Every upper-floor cell over a walkable room is 'stacked' when off; when on, only cells under a floor are.
    let overRoom = 0;
    let freedOn = 0;
    for (let f = 1; f < r.level.floors.length; f++)
      for (let i = 0; i < off.bad[f].length; i++) {
        if (!(off.bad[f][i] & BAD.stacked)) continue;
        overRoom++;
        if (!(on.bad[f][i] & BAD.stacked)) freedOn++;
      }
    expect(overRoom).toBeGreaterThan(0);
    expect(freedOn).toBeGreaterThan(0);
    // The ground under a floor: off, never (as before); on, only as the ruling allows (checked on up to 40 cells).
    const W = r.level.width;
    let under = 0;
    let checked = 0;
    for (let i = 0; i < on.bad[0].length; i++) {
      const x = i % W;
      const y = Math.floor(i / W);
      if (r.level.floors[0].cells[i].kind !== 'floor' || !underAFloor(r.level, on, 0, x, y)) continue;
      under++;
      expect(off.bad[0][i] & BAD.stacked, `(${x}, ${y}) under a floor, off`).toBeTruthy();
      if (!(on.bad[0][i] & CLOSED) && checked++ < 40) underFloorOk(r.level, 0, x, y);
    }
    expect(under).toBeGreaterThan(0);
  }, 120_000);

  it('on: every checkpoint is reachable, under a floor only as the ruling allows, clear of enemies on every floor; the strict check passes', () => {
    const maps = storeyMaps(4);
    expect(maps.length, 'storey maps found').toBeGreaterThan(0);
    checkPads(maps, 'two floors');
  }, 120_000);

  it("VERT's stacks of 3 and 4 floors (STOREY_SWITCH.stack, on for this test only): a middle floor can hold a checkpoint", () => {
    STOREY_SWITCH.stack = true;
    const maps = storeyMaps(3, 3);
    expect(maps.length, 'maps with 3 or more floors found in VERT seeds and 16 codes').toBeGreaterThan(0);
    checkPads(maps, 'stacks');
    // The middle floor of a stack (floor 1 under floor 2): some of its open cells are allowed (under a solid floor, as
    // the ruling says), and every one checked meets the ruling; cells next to stairs or an opening never are.
    let middle = 0;
    for (const r of maps) {
      const on = analyse(r.level, { mode: 'campaign', story: storyOf(r), upperFloors: true });
      let checked = 0;
      for (let i = 0; i < on.bad[1].length; i++) {
        const x = i % r.level.width;
        const y = Math.floor(i / r.level.width);
        if (nodeOfSpot(on.nav, 1, x, y) < 0) continue;
        if (stairsOrOpeningNear(r.level, x, y)) expect(on.bad[1][i] & BAD.opening, `floor 1 (${x}, ${y}) near stairs`).toBeTruthy();
        if (!underAFloor(r.level, on, 1, x, y) || on.bad[1][i] & CLOSED) continue;
        middle++;
        if (checked++ < 40) underFloorOk(r.level, 1, x, y);
      }
    }
    expect(middle, 'open cells allowed on a middle floor, under the floor above').toBeGreaterThan(0);
  }, 180_000);

  function checkPads(maps: GenResult[], what: string): void {
    let pads = 0;
    let upstairs = 0;
    for (const r of maps) {
      const story = storyOf(r);
      const an = analyse(r.level, { mode: 'campaign', story, upperFloors: true });
      const report = checkCheckpoints(r.level, { mode: 'campaign', story, generated: true, upperFloors: true });
      expect(
        report.failed.map((f) => f.message),
        r.level.name,
      ).toEqual([]);
      for (const c of checkpointsOf(r.level)) {
        pads++;
        if (c.floor > 0) upstairs++;
        const x = Math.floor(c.thing.x);
        const y = Math.floor(c.thing.y);
        const node = nodeOfSpot(an.nav, c.floor, x, y);
        expect(node, `cp${c.n} on open floor`).toBeGreaterThanOrEqual(0);
        expect(an.reached[node], `cp${c.n} reachable`).toBeTruthy();
        if (underAFloor(r.level, an, c.floor, x, y)) underFloorOk(r.level, c.floor, x, y);
        r.level.floors.forEach((fl, g) => {
          if (g === c.floor) return;
          for (const t of fl.things)
            if (isFoe(t)) expect(Math.hypot(t.x - c.thing.x, t.y - c.thing.y), `cp${c.n} vs ${t.type} on floor ${g}`).toBeGreaterThan(NEAR.otherFloor);
        });
      }
    }
    console.log(
      `upper floors (${what}): ${maps.length} maps (floors ${maps.map((r) => r.level.floors.length).join(',')}), ${pads} checkpoints, ${upstairs} upstairs`,
    );
  }

  it('a checkpoint upstairs brings the player back upstairs, in Normal and in Persistent', () => {
    const [r] = storeyMaps(1);
    expect(r).toBeTruthy();
    const story = storyOf(r);
    const an = analyse(r.level, { mode: 'campaign', story, upperFloors: true });
    const W = r.level.width;
    // A clear, reachable cell on the first floor above.
    let spot: { x: number; y: number } | null = null;
    for (let i = 0; i < an.bad[1].length && !spot; i++) {
      const x = i % W;
      const y = Math.floor(i / W);
      const node = nodeOfSpot(an.nav, 1, x, y);
      if (an.bad[1][i] === 0 && node >= 0 && an.reached[node]) spot = { x, y };
    }
    expect(spot, 'a clear upstairs cell').toBeTruthy();
    const pad: Thing = { id: 'cp_upstairs', type: 'checkpoint', x: spot!.x + 0.5, y: spot!.y + 0.5, angle: 0, props: { order: 50 } } as Thing;
    const level: Level = {
      ...r.level,
      floors: r.level.floors.map((f, k) =>
        k === 1 ? { ...f, things: [...f.things.filter((t) => !isFoe(t)), pad] } : { ...f, things: f.things.filter((t) => !isFoe(t)) },
      ),
    };
    for (const respawn of ['normal', 'persistent'] as const) {
      const settings = { ...defaultSettings('ckup', level.id), checkpointRespawn: respawn };
      const g = headlessGame(level, { settings });
      g.teleport(pad.x, pad.y, 1);
      g.simulate({}, 0.3);
      expect(g.state().checkpoint, `${respawn}: taken`).toBeGreaterThan(0);
      g.teleport(spot!.x + 0.5, spot!.y + 0.5, 0);
      g.damage(1000);
      expect(g.backToCheckpoint(), `${respawn}: back`).toBe(true);
      const s = g.state();
      expect(s.floor, `${respawn}: floor`).toBe(1);
      expect(Math.hypot(s.x - pad.x, s.y - pad.y), `${respawn}: on the pad`).toBeLessThan(0.75);
    }
  }, 120_000);
});
