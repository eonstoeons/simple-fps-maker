/**
 * QA (QGN): generated maps really play. One map per mode from the codes the builders hand the owner: campaign and
 * co-op walked start → keys → exit by a bot of QA's own (not the builders' walk bot) and the exit ends the map;
 * horde with bots: waves come; deathmatch and team with bots: the bots fight, the starts are fair (spread out, out of
 * each other's sight, every one reachable; team starts mirrored).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ actionTimeout: 30_000 });
const SHOTS = process.env.SFM_SHOTS ?? '.agents/qgn/shots';

async function fresh(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('QGN play', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function make(page: Page, opts: Record<string, unknown>) {
  const r = await page.evaluate((o) => window.sfm.generateMap(o as never), opts);
  expect(r, JSON.stringify(opts)).not.toBeNull();
  expect(r!.ok).toBe(true);
  const errs = await page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.severity === 'error')
      .map((p) => p.message),
  );
  expect(errs).toEqual([]);
  return r!;
}

/** In the page: walk to every key the exit needs and then the exit, as a player: turn, walk, open doors, shoot what blocks. */
const walkToExit = (page: Page) =>
  page.evaluate(() => {
    const sfm = window.sfm;
    const p = sfm.play;
    p.holdTime(true);
    const f = sfm.getLevel()!.floors[0];
    const W = f.width;
    const H = f.height;
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? null : f.cells[y * W + x]);
    const keys = new Set<string>();
    const log = { steps: 0, stuck: 0, stuckMap: 0, doors: 0, keys: [] as string[], finished: false, route: 0, notes: [] as string[], endedAt: '' };
    const step = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const ca = at(a.x, a.y)!;
      const cb = at(b.x, b.y);
      if (!cb || cb.kind !== 'floor' || cb.window) return false;
      if (cb.ceilingHeight - cb.floorHeight < 5) return false;
      if (cb.floorHeight - ca.floorHeight > 2 && !cb.lift && !ca.lift) return false;
      if (cb.door?.remote) return false;
      if (cb.door?.key && !keys.has(cb.door.key)) return false;
      return true;
    };
    const bfs = (from: { x: number; y: number }, goal: (x: number, y: number) => boolean) => {
      const prev = new Int32Array(W * H).fill(-2);
      const q = [from.y * W + from.x];
      prev[q[0]] = -1;
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % W;
        const y = (i - x) / W;
        if (goal(x, y)) {
          const out: { x: number; y: number }[] = [];
          for (let k = i; k !== -1; k = prev[k]) out.unshift({ x: k % W, y: Math.floor(k / W) });
          return out;
        }
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const j = (y + dy) * W + (x + dx);
          if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || prev[j] !== -2) continue;
          if (!step({ x, y }, { x: x + dx, y: y + dy })) continue;
          prev[j] = i;
          q.push(j);
        }
      }
      return null;
    };
    const me = () => {
      const s = p.state()!;
      return { x: Math.floor(s.x), y: Math.floor(s.y) };
    };
    const go = (route: { x: number; y: number }[]) => {
      for (const c of route.slice(1)) {
        p.setCondition(300, 200);
        const cell = at(c.x, c.y)!;
        if (cell.door) {
          const s = p.state()!;
          p.face((Math.atan2(c.y + 0.5 - s.y, c.x + 0.5 - s.x) * 180) / Math.PI, 0);
          p.use(0.05);
          p.simulate({}, 1.2);
          log.doors++;
        }
        let ok = false;
        for (let k = 0; k < 70 && !ok; k++) {
          const s = p.state()!;
          if (s.finished) return true;
          const dx = c.x + 0.5 - s.x;
          const dy = c.y + 0.5 - s.y;
          if (Math.hypot(dx, dy) < 0.35) ok = true;
          else {
            p.face((Math.atan2(dy, dx) * 180) / Math.PI, 0);
            if (k === 25 || k === 50) p.fire(0.6);
            p.simulate({ forward: Math.hypot(dx, dy) < 0.7 ? 0.5 : 1 }, 0.05);
          }
        }
        log.steps++;
        if (!ok) {
          log.stuck++;
          const s = p.state()!;
          const foes = s.enemies.filter((e) => e.health > 0 && Math.hypot(e.x - s.x, e.y - s.y) < 2.5).length;
          if (!foes) log.stuckMap++;
          if (log.notes.length < 10) log.notes.push(`stuck at ${s.x.toFixed(1)},${s.y.toFixed(1)} → ${c.x},${c.y}${foes ? ` (${foes} foes near)` : ''}`);
          p.teleport(c.x + 0.5, c.y + 0.5);
        }
        for (const k of p.state()!.keys) keys.add(k);
        if (p.state()!.finished) return true;
      }
      return false;
    };
    const exits = new Set(f.things.filter((t) => t.type === 'exit').map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
    for (let round = 0; round < 10; round++) {
      let route = bfs(me(), (x, y) => exits.has(y * W + x));
      if (!route) {
        const want = new Set(f.things.filter((t) => t.type.startsWith('key_') && !keys.has(t.type.slice(4))).map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
        route = bfs(me(), (x, y) => want.has(y * W + x));
      }
      if (!route) {
        log.notes.push(`no way on, keys [${[...keys]}]`);
        break;
      }
      log.route += route.length;
      if (go(route)) break;
      p.simulate({}, 0.3);
      for (const k of p.state()!.keys) keys.add(k);
      if (p.state()!.finished) break;
    }
    log.finished = !!p.state()?.finished;
    log.keys = [...keys];
    return log;
  });

for (const [mode, code] of [
  ['campaign', 'ZB2P-CVB2'],
  ['coop', '8HQN-RYD2'],
] as const) {
  test(`generated ${mode} ${code}: walked start → keys → exit, and the exit ends the map`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectErrors(page);
    await fresh(page);
    const r = await make(page, { mode, code });
    console.log(mode, r.summary.line);
    expect(await page.evaluate(() => window.sfm.play.start(20000))).toBe(true);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/play-${mode}-start.png` });
    const w = await walkToExit(page);
    console.log(mode, JSON.stringify(w));
    expect(w.finished, JSON.stringify(w.notes)).toBe(true);
    expect(w.keys.length).toBe(r.summary.keys);
    // Stuck on the map itself (no enemy in the way): hardly ever.
    expect(w.stuckMap, JSON.stringify(w.notes)).toBeLessThanOrEqual(Math.max(2, Math.round(w.steps * 0.02)));
    // The map's end shows (what a player sees when they reach the exit).
    await page.evaluate(() => window.sfm.play.holdTime(false));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/play-${mode}-end.png` });
    await page.evaluate(() => window.sfm.play.stop());
    expect(errors).toEqual([]);
  });
}

/** Can a ray from a to b pass over the cells (no wall, no shut door, no high step in the way)? */
const sight = (page: Page, pts: { x: number; y: number }[], near = 1e9) =>
  page.evaluate(
    ([pts, near]) => {
      const f = window.sfm.getLevel()!.floors[0];
      const W = f.width;
      const seen: [number, number][] = [];
      for (let a = 0; a < pts.length; a++)
        for (let b = a + 1; b < pts.length; b++) {
          const A = pts[a];
          const B = pts[b];
          const n = Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) * 4);
          let clear = true;
          for (let k = 1; k < n && clear; k++) {
            const x = Math.floor(A.x + ((B.x - A.x) * k) / n);
            const y = Math.floor(A.y + ((B.y - A.y) * k) / n);
            const c = f.cells[y * W + x];
            if (!c || c.kind !== 'floor' || c.door || c.ceilingHeight - c.floorHeight < 6) clear = false;
          }
          if (clear && Math.hypot(B.x - A.x, B.y - A.y) <= near) seen.push([a, b]);
        }
      return seen;
    },
    [pts, near] as const,
  );

/** Path lengths between the starts over walkable cells (keys ignored: versus maps have none). */
const spread = (page: Page, pts: { x: number; y: number }[]) =>
  page.evaluate((pts) => {
    const f = window.sfm.getLevel()!.floors[0];
    const W = f.width;
    const H = f.height;
    const dist = (s: { x: number; y: number }) => {
      const d = new Int32Array(W * H).fill(-1);
      const q = [Math.floor(s.y) * W + Math.floor(s.x)];
      d[q[0]] = 0;
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % W;
        const y = (i - x) / W;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          const c = f.cells[j];
          if (d[j] >= 0 || c.kind !== 'floor' || c.window || c.door?.remote || c.ceilingHeight - c.floorHeight < 5) continue;
          if (c.floorHeight - f.cells[i].floorHeight > 2 && !c.lift && !f.cells[i].lift) continue;
          d[j] = d[i] + 1;
          q.push(j);
        }
      }
      return d;
    };
    const out: number[][] = [];
    for (const a of pts) {
      const d = dist(a);
      out.push(pts.map((b) => d[Math.floor(b.y) * W + Math.floor(b.x)]));
    }
    return out;
  }, pts);

async function bots(page: Page, mode: 'horde' | 'deathmatch' | 'team', n: number): Promise<void> {
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  expect(await page.evaluate(({ mode, n }) => window.sfm.play.testMultiplayer({ mode, bots: n }), { mode, n })).toBe(true);
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  expect(await page.evaluate(() => window.sfm.play.match()?.mode)).toBe(mode);
}

test('generated horde 8HQN-RYD2 with bots: entries reachable, waves come', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page);
  const r = await make(page, { mode: 'horde', code: '8HQN-RYD2' });
  console.log('horde', r.summary.line);
  const things = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.map((t) => ({ type: t.type, x: t.x, y: t.y })));
  const entries = things.filter((t) => t.type === 'horde_spawn');
  const start = things.find((t) => t.type === 'player_start')!;
  const d = await spread(page, [start, ...entries]);
  expect(
    d[0].slice(1).every((v) => v > 0),
    `entries reachable from the start: ${d[0]}`,
  ).toBe(true);
  await bots(page, 'horde', 2);
  const waves: { t: number; wave: number; alive: number; left: number; phase: string; still: string[] }[] = [];
  for (let t = 0; t <= 150; t += 5) {
    const m = await page.evaluate(() => {
      const p = window.sfm.play;
      const w = window as unknown as { qgnSeen?: Record<string, { x: number; y: number; n: number }> };
      const seen = (w.qgnSeen ??= {});
      p.setCondition(300, 200);
      p.simulate({ turn: 0.3, fire: true }, 5);
      const m = p.match()!;
      // QGN-2: an enemy that has not moved at all for 30 s (6 looks) since it came in.
      const still: string[] = [];
      for (const e of p.state()!.enemies.filter((e) => e.health > 0)) {
        const was = seen[e.id];
        if (was && Math.hypot(was.x - e.x, was.y - e.y) < 0.01) was.n++;
        else seen[e.id] = { x: e.x, y: e.y, n: 0 };
        if (seen[e.id].n >= 6) still.push(`${e.id} at ${e.x.toFixed(2)},${e.y.toFixed(2)}`);
      }
      return { wave: m.status!.wave, alive: m.enemies, left: m.status!.enemiesLeft, phase: m.status!.phase, still };
    });
    waves.push({ t, ...m });
  }
  console.log('horde waves', JSON.stringify(waves));
  await page.screenshot({ path: `${SHOTS}/play-horde.png` });
  expect(Math.max(...waves.map((w) => w.alive))).toBeGreaterThan(0);
  expect(
    waves.flatMap((w) => w.still),
    'enemies that never move',
  ).toEqual([]);
  expect(Math.max(...waves.map((w) => w.wave))).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

for (const [mode, code, n] of [
  ['deathmatch', '8HQN-RYD2', 5],
  ['team', 'VMPG-QSD2', 5],
] as const) {
  test(`generated ${mode} ${code} with bots: fair starts, the bots fight`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectErrors(page);
    await fresh(page);
    const r = await make(page, { mode, code });
    console.log(mode, r.summary.line);
    const lv = await page.evaluate(() => {
      const l = window.sfm.getLevel()!;
      return { W: l.width, H: l.height, things: l.floors[0].things.map((t) => ({ type: t.type, x: t.x, y: t.y })) };
    });
    const starts = lv.things.filter((t) => (mode === 'deathmatch' ? t.type === 'start_dm' : t.type === 'start_red' || t.type === 'start_blue'));
    expect(starts.length).toBeGreaterThanOrEqual(mode === 'deathmatch' ? 8 : 4);
    const d = await spread(page, starts);
    const flat = d.flatMap((row, a) => row.filter((_, b) => b !== a));
    expect(
      flat.every((v) => v > 0),
      'every start reaches every other',
    ).toBe(true);
    const seenFar = await sight(page, starts);
    // Close enough to matter at a spawn: within 12 cells.
    const seen = await sight(page, starts, 12);
    console.log(
      mode,
      'start path lengths min',
      Math.min(...flat),
      'max',
      Math.max(...flat),
      'pairs in sight',
      seenFar.length,
      'within 12 cells',
      seen.length,
      'of',
      (starts.length * (starts.length - 1)) / 2,
    );
    if (mode === 'team') {
      // Red and blue: one side mirrors the other (left-right or turned round).
      const red = starts.filter((s) => s.type === 'start_red');
      const blue = starts.filter((s) => s.type === 'start_blue');
      expect(red.length).toBe(blue.length);
      const near = (a: { x: number; y: number }, x: number, y: number) => Math.hypot(a.x - x, a.y - y) < 1.01;
      const mirrored = red.every((s) => blue.some((b) => near(b, lv.W - s.x, s.y) || near(b, lv.W - s.x, lv.H - s.y) || near(b, s.x, lv.H - s.y)));
      expect(mirrored, JSON.stringify({ red, blue, W: lv.W })).toBe(true);
      // Same weapons on each side.
      const arms = lv.things.filter((t) => t.type.startsWith('weapon_') && Math.abs(t.x - lv.W / 2) > 1);
      const left = arms
        .filter((t) => t.x < lv.W / 2)
        .map((t) => t.type)
        .sort();
      const right = arms
        .filter((t) => t.x >= lv.W / 2)
        .map((t) => t.type)
        .sort();
      console.log('team weapons left', left, 'right', right);
      expect(left).toEqual(right);
    } else {
      // Spread out: no two starts very close, and not many in each other's sight.
      expect(Math.min(...flat)).toBeGreaterThanOrEqual(6);
      expect(seen.length).toBeLessThanOrEqual(Math.ceil(starts.length / 4));
    }
    await bots(page, mode, n);
    const fights = await page.evaluate(() => {
      const p = window.sfm.play;
      // QGN-3: where each bot is every 10 s; one that stays in the same cell from 20 s on stands there for good.
      const track: Record<string, string[]> = {};
      for (let t = 0; t < 90; t += 3) {
        p.setCondition(300, 200);
        p.simulate({}, 3);
        if (t % 9 === 0) for (const f of p.match()!.fighters) if (f.kind === 'bot') (track[f.name] ??= []).push(`${Math.floor(f.x)},${Math.floor(f.y)}`);
      }
      const m = p.match()!;
      const still = Object.entries(track)
        .filter(([, v]) => v.slice(2).every((c) => c === v[2]))
        .map(([k, v]) => `${k} at ${v[2]}`);
      return { scores: m.status!.scores.map((s) => ({ name: s.name, frags: s.frags, deaths: s.deaths, team: s.team })), team: m.status!.teamScores, still };
    });
    console.log(mode, 'after 90 s', JSON.stringify(fights));
    await page.screenshot({ path: `${SHOTS}/play-${mode}.png` });
    const frags = fights.scores.reduce((s, x) => s + x.frags, 0);
    expect(frags, 'the bots fight').toBeGreaterThan(0);
    expect(fights.still, 'bots that stand in one cell for a minute').toEqual([]);
    await page.evaluate(() => window.sfm.play.stop());
    expect(errors).toEqual([]);
  });
}
