/**
 * Critic 5 (API) probe for API-38: furniture never blocks the way. Every room style, on rooms of odd
 * shapes with ways in at odd places, through applyRoomStyle, addRoomPreset + connect and buildLevel.
 * Reachability is judged by the critic's own walker (a quarter-cell grid, the player's 0.24 radius,
 * the game's prop bodies), independent of the app's keepTheWay and checker; the checker is compared.
 */
import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';

export const REACH = String.raw`
window.__reach = function (o) {
  o = o || {};
  const sfm = window.sfm;
  const level = sfm.getLevel();
  const f = level.floors[o.floor || 0];
  const W = f.width, H = f.height, S = 4, R = o.r == null ? 0.24 : o.r;
  if (!window.__props) window.__props = new Map(sfm.props().map((p) => [p.id, p]));
  const P = window.__props;
  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? f.cells[y * W + x] : null);
  const walk = (c) => !!c && c.kind === 'floor' && !c.window && c.floor !== 'open';
  const radius = (t) => {
    if (o.noBodies) return 0;
    if (t.type === 'decoration') {
      if (t.props.solid !== true) return 0;
      const p = P.get(t.props.art);
      if (p) {
        if (p.mount !== 'stand') return 0;
        const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(8, t.props.size)) : p.size;
        return Math.min(Math.max(0.45, size * 0.4), size * 0.3);
      }
      const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(4, t.props.size)) : o.decoSize || 1.5;
      return Math.min(0.45, size * 0.3);
    }
    if (t.type === 'computer') return 0.32;
    return 0;
  };
  const bodies = [];
  for (const t of f.things) {
    const r = radius(t);
    if (r > 0) bodies.push({ x: t.x, y: t.y, r, id: t.id, art: t.props.art });
  }
  const near = new Map();
  for (const b of bodies) {
    const reach = Math.ceil(b.r + R) + 1;
    for (let y = Math.floor(b.y) - reach; y <= Math.floor(b.y) + reach; y++)
      for (let x = Math.floor(b.x) - reach; x <= Math.floor(b.x) + reach; x++) {
        const k = y * W + x;
        if (!near.has(k)) near.set(k, []);
        near.get(k).push(b);
      }
  }
  // In water the player wades or swims up to its top, and climbs out from there (the game lets them).
  const top = (a) => a.floorHeight + (a.water && typeof a.water.depth === 'number' ? a.water.depth : 0);
  const canStep = (a, b) => b.floorHeight - top(a) <= 2 && Math.min(a.ceilingHeight, b.ceilingHeight) - Math.max(a.floorHeight, b.floorHeight) >= 6;
  const SW = W * S, SH = H * S;
  const run = (keys) => {
    const pass = (c) => !c.door || o.allDoors || !c.door.key || keys.has(c.door.key);
    const free = new Uint8Array(SW * SH);
    for (let cy = 0; cy < H; cy++)
      for (let cx = 0; cx < W; cx++) {
        const c = at(cx, cy);
        if (!walk(c) || !pass(c)) continue;
        const solidN = [];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const n = at(cx + dx, cy + dy);
            if (!walk(n) || !pass(n) || !canStep(c, n)) solidN.push([cx + dx, cy + dy]);
          }
        const bl = near.get(cy * W + cx) || [];
        for (let sy = 0; sy < S; sy++)
          for (let sx = 0; sx < S; sx++) {
            const px = cx + (sx + 0.5) / S, py = cy + (sy + 0.5) / S;
            let ok = true;
            for (const [nx, ny] of solidN) {
              const ddx = Math.max(nx - px, 0, px - (nx + 1)), ddy = Math.max(ny - py, 0, py - (ny + 1));
              if (Math.hypot(ddx, ddy) < R) { ok = false; break; }
            }
            if (ok) for (const b of bl) if (Math.hypot(px - b.x, py - b.y) < b.r + R) { ok = false; break; }
            if (ok) free[(cy * S + sy) * SW + cx * S + sx] = 1;
          }
      }
    const st = f.things.find((t) => t.type === 'player_start');
    const seen = new Uint8Array(SW * SH);
    if (!st) return { seen, start: false };
    const q = [];
    // Seed: the free quarter-cells of the start's cell (the player stands somewhere in it).
    const scx = Math.floor(st.x), scy = Math.floor(st.y);
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const j = (scy * S + sy) * SW + scx * S + sx;
      if (free[j]) { seen[j] = 1; q.push(j); }
    }
    while (q.length) {
      const i = q.pop();
      const sx = i % SW, sy = (i - sx) / SW;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = sx + dx, ny = sy + dy;
        if (nx < 0 || ny < 0 || nx >= SW || ny >= SH) continue;
        const j = ny * SW + nx;
        if (seen[j] || !free[j]) continue;
        const ca = at(Math.floor(sx / S), Math.floor(sy / S)), cb = at(Math.floor(nx / S), Math.floor(ny / S));
        if (ca !== cb && !canStep(ca, cb)) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
    return { seen, start: q.length === 0 };
  };
  const touched = (seen, x, y, d) => {
    for (let cy = Math.floor(y - d); cy <= Math.floor(y + d); cy++)
      for (let cx = Math.floor(x - d); cx <= Math.floor(x + d); cx++)
        for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
          if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
          const px = cx + (sx + 0.5) / S, py = cy + (sy + 0.5) / S;
          if (seen[(cy * S + sy) * SW + cx * S + sx] && Math.hypot(px - x, py - y) <= d) return true;
        }
    return false;
  };
  const keys = new Set();
  let seen;
  for (let round = 0; round < 4; round++) {
    seen = run(keys).seen;
    let more = false;
    for (const t of f.things) {
      if (!t.type.startsWith('key_')) continue;
      const k = t.type.slice(4);
      if (!keys.has(k) && touched(seen, t.x, t.y, 0.6)) { keys.add(k); more = true; }
    }
    if (!more) break;
  }
  const exits = f.things.filter((t) => t.type === 'exit');
  const keyThings = f.things.filter((t) => t.type.startsWith('key_'));
  const goals = o.goals || [];
  return {
    exit: exits.length ? exits.some((t) => touched(seen, t.x, t.y, 0.6)) : null,
    keys: Object.fromEntries(keyThings.map((t) => [t.type + '@' + Math.floor(t.x) + ',' + Math.floor(t.y), touched(seen, t.x, t.y, 0.6)])),
    goals: goals.map((g) => touched(seen, g.x + 0.5, g.y + 0.5, 0.75)),
    bodies: bodies.length,
  };
};
`;

/** The shapes: each builds its rooms and ways in, a start in a first room and the exit beyond the room(s) to furnish. */
export const SHAPES = String.raw`
window.__shapes = {
  // Two rooms joined by sfm.connect at a corner row (top, bottom) or the middle.
  connectTop: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 3 }, { x: 21, y: 3 }); s.placePlayerStart(4, 6, 0); s.placeThing(27, 7, 'exit'); return [{ x: 5, y: 5 }, { x: 25, y: 5 }]; },
  connectBottom: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 8 }, { x: 21, y: 8 }); s.placePlayerStart(4, 4, 0); s.placeThing(27, 3, 'exit'); return [{ x: 5, y: 5 }, { x: 25, y: 5 }]; },
  // A pass-through room entered at its top-left corner and left at its bottom-right corner (two doors).
  twoCornerDoors: (s) => {
    s.createRoom(2, 2, 8, 8); s.createRoom(14, 2, 10, 10); s.createRoom(14, 16, 10, 8);
    s.connect({ x: 8, y: 3 }, { x: 15, y: 3 }); s.connect({ x: 22, y: 10 }, { x: 22, y: 17 }, { bend: 'vertical-first' });
    s.placeDoor(14, 3); s.placeDoor(22, 11);
    s.placePlayerStart(4, 5, 0); s.placeThing(18, 20, 'exit'); return [{ x: 18, y: 6 }];
  },
  // A long room 3 cells tall: ways in through both short walls, at opposite corners.
  shortWalls: (s) => {
    s.createRoom(2, 2, 8, 8); s.createRoom(14, 2, 16, 5); s.createRoom(34, 2, 8, 8);
    s.connect({ x: 8, y: 3 }, { x: 15, y: 3 }); s.connect({ x: 28, y: 5 }, { x: 35, y: 5 });
    s.placePlayerStart(4, 5, 0); s.placeThing(38, 7, 'exit'); return [{ x: 20, y: 4 }];
  },
  // A 3 × 3 room between two corridors (in at one corner, out at the opposite one).
  threeByThree: (s) => {
    s.createRoom(2, 2, 8, 8); s.createRoom(14, 2, 5, 5); s.createRoom(24, 2, 8, 8);
    s.connect({ x: 8, y: 3 }, { x: 15, y: 3 }); s.connect({ x: 17, y: 5 }, { x: 25, y: 5 });
    s.placePlayerStart(4, 5, 0); s.placeThing(28, 7, 'exit'); return [{ x: 16, y: 4 }];
  },
  // An L-shaped room: in at the top of its upright, out at the end of its foot.
  lShape: (s) => {
    s.createRoom(2, 2, 8, 8); s.createRoom(14, 2, 14, 12); s.createRoom(32, 8, 8, 8);
    const cut = []; for (let y = 3; y <= 7; y++) for (let x = 21; x <= 26; x++) cut.push({ x, y });
    s.paint(cut, 'wall');
    s.connect({ x: 8, y: 3 }, { x: 15, y: 3 }); s.connect({ x: 26, y: 12 }, { x: 33, y: 12 });
    s.placePlayerStart(4, 5, 0); s.placeThing(36, 12, 'exit'); return [{ x: 17, y: 10 }];
  },
  // A ring three cells wide round a block of wall: in on the left side low, out on the right side high.
  ring: (s) => {
    s.createRoom(2, 2, 8, 12); s.createRoom(14, 2, 14, 12); s.createRoom(32, 2, 8, 8);
    const cut = []; for (let y = 6; y <= 9; y++) for (let x = 18; x <= 23; x++) cut.push({ x, y });
    s.paint(cut, 'wall');
    s.connect({ x: 8, y: 10 }, { x: 15, y: 10 }); s.connect({ x: 26, y: 4 }, { x: 33, y: 4 });
    s.placePlayerStart(4, 5, 0); s.placeThing(36, 6, 'exit'); return [{ x: 16, y: 4 }];
  },
  // Two rooms sharing a wall with a gap two cells wide near a corner (two rooms) or three wide (one room).
  gap2: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(11, 2, 10, 8); s.paint([{ x: 11, y: 7 }, { x: 11, y: 8 }], 'floor'); s.placePlayerStart(4, 4, 0); s.placeThing(18, 4, 'exit'); return [{ x: 5, y: 5 }, { x: 16, y: 5 }]; },
  gap3: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(11, 2, 10, 8); s.paint([{ x: 11, y: 6 }, { x: 11, y: 7 }, { x: 11, y: 8 }], 'floor'); s.placePlayerStart(4, 3, 0); s.placeThing(18, 3, 'exit'); return [{ x: 5, y: 5 }]; },
  // A locked door: the key lies in a corner of the room to furnish.
  keyInCorner: (s) => {
    s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 3 }, { x: 21, y: 3 });
    s.placeDoor(20, 3, { key: 'red' }); s.placeThing(3, 8, 'key_red'); s.placePlayerStart(4, 4, 0); s.placeThing(27, 7, 'exit');
    return [{ x: 5, y: 5 }];
  },
  // A wide corridor (2) into a small room from its side, at a corner.
  wideCorner: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 7 }, { x: 21, y: 7 }, { width: 2 }); s.placePlayerStart(4, 3, 0); s.placeThing(27, 3, 'exit'); return [{ x: 5, y: 4 }, { x: 25, y: 4 }]; },
  // Everything at once by one rectangle round the whole map part (rooms and corridor together).
  bigRect: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 5 }, { x: 21, y: 5 }); s.placePlayerStart(4, 4, 0); s.placeThing(27, 7, 'exit'); return [{ x: 1, y: 1, w: 31, h: 10 }]; },
};
`;

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await page.addScriptTag({ content: REACH + SHAPES });
}

const OUT = '.agents/critic5-api/probe-furniture.json';
const log: Record<string, unknown> = {};
test.afterAll(() => fs.writeFileSync(OUT, JSON.stringify(log, null, 1)));

test('P1 applyRoomStyle furniture, every style, odd shapes: the exit and keys stay reachable', async ({ page }) => {
  test.setTimeout(600_000);
  await open(page, 'P1');
  const shapes = await page.evaluate(() => Object.keys((window as never as { __shapes: object }).__shapes));
  const fails: unknown[] = [];
  const quiet: unknown[] = [];
  let runs = 0;
  for (const shape of shapes) {
    const r = await page.evaluate(async (shape) => {
      const sfm = window.sfm;
      const w = window as never as { __shapes: Record<string, (s: typeof sfm) => unknown[]>; __reach: (o?: object) => { exit: boolean; keys: Record<string, boolean>; bodies: number } };
      await sfm.newProject('P1 ' + shape, 'empty');
      const rooms = w.__shapes[shape](sfm);
      const base = w.__reach();
      const presets = sfm.roomPresets().map((p) => p.id);
      const fails: unknown[] = [];
      const quiet: unknown[] = [];
      let runs = 0;
      const things0 = sfm.things().length;
      for (const id of presets) {
        for (const mode of ['each', 'all'] as const) {
          const targets = mode === 'each' ? rooms : [rooms];
          let added = 0;
          for (const t of targets) {
            const res = sfm.applyRoomStyle(t as never, id, { furniture: true });
            added += res?.furniture ?? 0;
          }
          runs++;
          const now = w.__reach();
          const blocked = now.exit === false || Object.values(now.keys).some((v) => !v);
          if (blocked) {
            const ids = sfm.problems().map((p) => p.id.split(':')[0]);
            const lvl = sfm.getLevel()!.floors[0];
            fails.push({
              shape,
              id,
              mode,
              added,
              now,
              checker: ids.filter((x) => /exit|unreach|key/.test(x)),
              solid: lvl.things.filter((t) => t.type === 'decoration' && t.props.solid === true).map((t) => `${String(t.props.art)}@${t.x},${t.y}`),
            });
          }
          for (let k = 0; k < targets.length; k++) sfm.undo();
          if (sfm.things().length !== things0) {
            quiet.push({ shape, id, undo: 'things left after undo', n: sfm.things().length });
            break;
          }
        }
      }
      return { base, fails, quiet, runs };
    }, shape);
    runs += r.runs;
    if (r.base.exit !== true || Object.values(r.base.keys).some((v) => !v)) fails.push({ shape, base: r.base, note: 'shape itself not passable' });
    fails.push(...r.fails);
    quiet.push(...r.quiet);
  }
  log.P1 = { runs, fails, quiet };
  expect.soft(quiet).toEqual([]);
  expect(fails).toEqual([]);
});

test('P2 addRoomPreset then connect at odd places: the furnished room never seals a way (or the checker says so)', async ({ page }) => {
  test.setTimeout(600_000);
  await open(page, 'P2');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const w = window as never as { __reach: (o?: object) => { exit: boolean; keys: Record<string, boolean> } };
    const presets = sfm.roomPresets().map((p) => p.id);
    const out: unknown[] = [];
    let silent = 0;
    let blockedRuns = 0;
    let runs = 0;
    // Ways in: [from, to] on the furnished room B (inside x 15..24, y 3..10): corner rows/columns and off-middle.
    const ways: [string, () => void][] = [
      ['west top row', () => sfm.connect({ x: 8, y: 3 }, { x: 15, y: 3 })],
      ['west row 4', () => sfm.connect({ x: 8, y: 4 }, { x: 15, y: 4 })],
      ['west bottom row', () => sfm.connect({ x: 8, y: 10 }, { x: 15, y: 10 })],
    ];
    const outs: [string, () => void, { x: number; y: number }][] = [
      ['east row 9', () => sfm.connect({ x: 24, y: 9 }, { x: 31, y: 9 }), { x: 34, y: 9 }],
      ['south col 16', () => sfm.connect({ x: 16, y: 10 }, { x: 16, y: 16 }, { bend: 'vertical-first' }), { x: 16, y: 19 }],
      ['east row 4', () => sfm.connect({ x: 24, y: 4 }, { x: 31, y: 4 }), { x: 34, y: 4 }],
    ];
    for (const id of presets) {
      for (const [wn, way] of ways)
        for (const [on, outWay, exitAt] of outs) {
          runs++;
          sfm.batch('p2', () => {
            sfm.createRoom(2, 2, 8, 10);
            sfm.addRoomPreset(14, 2, 12, 10, id);
            sfm.createRoom(30, 2, 8, 10);
            sfm.createRoom(12, 15, 10, 8);
            way();
            outWay();
            sfm.placePlayerStart(4, 6, 0);
            sfm.placeThing(exitAt.x, exitAt.y, 'exit');
          });
          const now = w.__reach();
          if (!now.exit) {
            blockedRuns++;
            const checker = sfm.problems().map((p) => p.id.split(':')[0]).filter((x) => /exit|unreach/.test(x));
            if (!checker.length) silent++;
            if (out.length < 40) out.push({ id, wn, on, checker });
          }
          sfm.undo();
        }
    }
    return { runs, blockedRuns, silent, out };
  });
  log.P2 = r;
  // A furnished room joined later by the API's own corridor: the checker must at least say the exit is cut off.
  expect(r.silent).toBe(0);
});

test('P3 buildLevel with every preset, rooms off-line and side by side, locked links: the exit and every key reachable', async ({ page }) => {
  test.setTimeout(600_000);
  await open(page, 'P3');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const w = window as never as { __reach: (o?: object) => { exit: boolean; keys: Record<string, boolean> } };
    const presets = sfm.roomPresets().map((p) => p.id);
    const plans = [
      // Offset side by side: the shared rows sit at a corner of each room.
      (p: string) => ({
        rooms: [
          { id: 'a', x: 2, y: 2, w: 10, h: 8, preset: p },
          { id: 'b', x: 16, y: 7, w: 10, h: 10, preset: p },
          { id: 'c', x: 30, y: 14, w: 9, h: 9, preset: p },
        ],
        links: [
          { from: 'a', to: 'b', key: 'red' as const },
          { from: 'b', to: 'c', door: true },
        ],
        start: 'a',
        exit: 'c',
      }),
      // Rooms sharing walls (no corridor), three wide links, a diagonal one.
      (p: string) => ({
        rooms: [
          { id: 'a', x: 2, y: 2, w: 9, h: 9, preset: p },
          { id: 'b', x: 10, y: 2, w: 12, h: 6, preset: p },
          { id: 'c', x: 26, y: 12, w: 8, h: 8, preset: p },
        ],
        links: [
          { from: 'a', to: 'b', width: 3 },
          { from: 'b', to: 'c', key: 'blue' as const, width: 2 },
        ],
        start: 'a',
        exit: 'c',
      }),
      // A 3 × 3 room (5 × 5 with walls) in the middle, entered from above and left at the side.
      (p: string) => ({
        rooms: [
          { id: 'a', x: 10, y: 2, w: 8, h: 7, preset: p },
          { id: 'b', x: 12, y: 12, w: 5, h: 5, preset: p },
          { id: 'c', x: 22, y: 13, w: 10, h: 8, preset: p },
        ],
        links: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'c', key: 'yellow' as const },
        ],
        start: 'a',
        exit: 'c',
      }),
    ];
    const out: unknown[] = [];
    let runs = 0;
    let bad = 0;
    let silent = 0;
    for (const id of presets)
      for (const [pi, plan] of plans.entries()) {
        runs++;
        const res = sfm.buildLevel({ ...plan(id), name: 'P', width: 48, height: 32 } as never, { replace: true });
        const now = w.__reach();
        const blocked = now.exit === false || Object.values(now.keys).some((v) => !v);
        if (blocked) {
          bad++;
          const checker = res.problems.map((p) => p.message);
          if (!sfm.problems().some((p) => /^(exit|unreach|key)/.test(p.id))) silent++;
          if (out.length < 40) out.push({ id, pi, now, checker, notes: res.notes });
        }
      }
    return { runs, bad, silent, out };
  });
  log.P3 = r;
  expect.soft(r.silent, 'blocked and the checker silent').toBe(0);
  expect(r.bad).toBe(0);
});
