/**
 * The sweep: every creature and every prop in the real packs
 * (src/assets/builtin/creatures and props), placed on test maps in batches and
 * played for a few seconds. For each one it checks that its pictures loaded,
 * that it moves (or stays put) as its pack says, that a shot kills a creature,
 * and that nothing crashes; and for props, that every view and mount shows.
 *
 * Writes test-results/sweep/creatures.json and props.json: one entry per
 * creature or prop, with "problems" listing what went wrong (empty when fine).
 * Run it on its own: npx playwright test tests/e2e/sweep.spec.ts
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

// SFM_SWEEP_OUT moves it elsewhere (other test runs empty test-results while they start).
const OUT = resolve(process.env.SFM_SWEEP_OUT || 'test-results/sweep');
const PARTS = join(OUT, 'parts');
const ROOT = resolve('src/assets/builtin');
const CREATURE_BATCH = 16;
const PROP_BATCH = 36;

interface Listed {
  id: string;
  pack: string;
}

/** The ids in the pack files (the app may still leave some out; the sweep reports those). */
function listed(kind: 'creatures' | 'props'): Listed[] {
  const dir = join(ROOT, kind);
  if (!existsSync(dir)) return [];
  const out: Listed[] = [];
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    try {
      const json = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>;
      const items = json[kind];
      if (items && typeof items === 'object' && !Array.isArray(items)) for (const id of Object.keys(items)) out.push({ id, pack: f });
    } catch {
      out.push({ id: `(${f})`, pack: f });
    }
  }
  return out;
}

const batches = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

const CREATURES = listed('creatures');
const PROPS = listed('props');

/** Warnings the app printed that name `id`. */
function watchWarnings(page: Page): string[] {
  const out: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'warning' || m.type() === 'error') out.push(m.text());
  });
  page.on('pageerror', (e) => out.push(`crash: ${String(e)}`));
  return out;
}

test.beforeAll(() => {
  mkdirSync(PARTS, { recursive: true });
});

// Each map writes its part; they are joined after every run (a failed map restarts the worker, which runs this again).
test.afterAll(() => {
  for (const kind of ['creatures', 'props'] as const) {
    if (!existsSync(PARTS)) continue;
    const count = Math.ceil((kind === 'creatures' ? CREATURES.length / CREATURE_BATCH : PROPS.length / PROP_BATCH) - 1e-9);
    const parts = readdirSync(PARTS)
      .filter((f) => f.startsWith(`${kind}-`) && Number(/(\d+)/.exec(f)![1]) <= count)
      .sort((a, b) => Number(/(\d+)/.exec(a)![1]) - Number(/(\d+)/.exec(b)![1]));
    if (!parts.length) continue;
    const all = parts.flatMap((f) => JSON.parse(readFileSync(join(PARTS, f), 'utf8')) as unknown[]);
    writeFileSync(join(OUT, `${kind}.json`), JSON.stringify(all, null, 1) + '\n');
  }
});

batches(CREATURES, CREATURE_BATCH).forEach((batch, n) => {
  test(`creatures, map ${n + 1}: ${batch[0].id} … ${batch.at(-1)!.id}`, async ({ page }) => {
    test.setTimeout(120_000);
    const warnings = watchWarnings(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    // A big room, the creatures 8 cells apart on a 4 × 4 grid, swimmers in a deep pool each.
    const known = await page.evaluate(
      async ({ ids, name }) => {
        const sfm = window.sfm;
        const lib = new Map(sfm.creatures().map((c) => [c.id, c]));
        await sfm.newProject(name, 'empty');
        sfm.createRoom(2, 2, 40, 40, { roomHeight: 40 });
        sfm.placePlayerStart(4, 4, 45);
        const placed: Record<string, { x: number; y: number; thing: string | null }> = {};
        const health: Record<string, { health: number }> = {};
        ids.forEach((id, i) => {
          const c = lib.get(id);
          if (!c) return;
          const x = 8 + 8 * (i % 4);
          const y = 8 + 8 * Math.floor(i / 4);
          if (c.moves === 'swim') sfm.setWater({ x: x - 2, y: y - 2, w: 5, h: 5 }, { depth: 'deep' });
          // Facing away from the player start (up and to the left of them all), so the first two seconds are calm: since
          // 92b2c6a a hostile creature that sees the player at once leaps (z up) or, a flier, dives to bite.
          placed[id] = { x, y, thing: sfm.placeThing(x, y, c.type as never, { angle: 45 }) };
          health[id] = { health: 1 };
        });
        // One hit kills any of them: this checks dying, not how tough they are.
        sfm.setGameSettings({ enemies: health } as never);
        return { placed, lib: Object.fromEntries([...lib].filter(([id]) => ids.includes(id))) };
      },
      { ids: batch.map((b) => b.id), name: `Sweep creatures ${n + 1}` },
    );
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));

    // Calm for two seconds, then everyone wakes for three, then each is shot.
    const run = await page.evaluate((known) => {
      const sfm = window.sfm;
      type E = NonNullable<ReturnType<typeof sfm.play.state>>['enemies'][number];
      const byThing = (s: ReturnType<typeof sfm.play.state>, thing: string | null) => s!.enemies.find((e) => e.id === thing) as E | undefined;
      const out: Record<
        string,
        { loaded: boolean; start: E | null; calm: E[]; awake: E[]; dead: boolean; shots: number; counts: boolean | null; shot: string[] }
      > = {};
      let s = sfm.play.simulate({}, 0.05);
      for (const [id, p] of Object.entries(known.placed)) {
        const e = byThing(s, p.thing);
        out[id] = { loaded: !!e?.loaded, start: e ?? null, calm: [], awake: [], dead: false, shots: 0, counts: e ? e.counts : null, shot: [] };
      }
      for (let t = 0; t < 2; t += 0.25) {
        s = sfm.play.simulate({}, 0.25);
        for (const [id, p] of Object.entries(known.placed)) {
          const e = byThing(s, p.thing);
          if (e) {
            out[id].calm.push(e);
            out[id].loaded &&= e.loaded;
          }
        }
      }
      sfm.play.wakeAll();
      for (let t = 0; t < 3; t += 0.25) {
        sfm.play.setCondition(100, 100);
        s = sfm.play.simulate({}, 0.25);
        for (const [id, p] of Object.entries(known.placed)) {
          const e = byThing(s, p.thing);
          if (e) {
            out[id].awake.push(e);
            out[id].loaded &&= e.loaded;
          }
        }
      }
      // Shoot each from three cells away, aiming at its middle.
      for (const [id, p] of Object.entries(known.placed)) {
        const c = known.lib[id];
        for (let i = 0; i < 4; i++) {
          // The pistol holds 12: after a dozen shots it reloads (1.1 s), and a shot fired meanwhile is no shot at all.
          for (let k = 0; k < 40 && sfm.play.state()!.reloading; k++) {
            sfm.play.setCondition(100, 100);
            sfm.play.simulate({}, 0.1);
          }
          s = sfm.play.state()!;
          const e = byThing(s, p.thing);
          if (!e || e.mode === 'dead') break;
          if (c.moves === 'swim') {
            // Like a player would: into its pool after it (from dry land, its middle can be under the pool's rim).
            const cx = p.x + 0.5;
            const cy = p.y + 0.5;
            const far = Math.hypot(e.x - cx, e.y - cy) >= 1.2;
            const a = far ? 0 : Math.atan2(cy - e.y, cx - e.x) || 0;
            sfm.play.teleport(far ? cx : e.x + Math.cos(a) * 1.5, far ? cy : e.y + Math.sin(a) * 1.5);
          } else {
            // From three cells away (a tiny one from closer), on a side that is not in someone's pool.
            const r = c.height < 3 ? 1.2 : Math.max(3, c.radius + 2);
            for (let k = 0; k < 4; k++) {
              const back = Math.atan2(20 - e.y, 20 - e.x) + (k * Math.PI) / 2;
              sfm.play.teleport(e.x + Math.cos(back) * r, e.y + Math.sin(back) * r);
              if (sfm.play.state()!.z > -1) break;
            }
          }
          s = sfm.play.simulate({}, 0);
          const d = Math.hypot(e.x - s!.x, e.y - s!.y);
          // At its middle, then at the top (the part that shows over a pool's rim or a low wall).
          const mid = e.z + (i % 2 ? Math.max(c.height / 2, c.height - 1) : c.height / 2);
          sfm.play.setCondition(100, 100);
          sfm.play.face((Math.atan2(e.y - s!.y, e.x - s!.x) * 180) / Math.PI, Math.atan((mid - s!.eyeZ) / 8 / Math.max(0.5, d)));
          sfm.play.fire(0.05);
          out[id].shots++;
          s = sfm.play.simulate({}, 0.3);
          const after = byThing(s, p.thing);
          // What happened, for the report: its health before and after, how far, how high, where it was aimed.
          out[id].shot.push(`health ${e.health}->${after?.health ?? '?'} at ${d.toFixed(1)} cells, z ${e.z.toFixed(1)} (eye ${s!.eyeZ}), ${e.mode}`);
        }
        out[id].dead = byThing(sfm.play.state(), p.thing)?.mode === 'dead';
      }
      sfm.play.setCondition(100, 100);
      s = sfm.play.simulate({}, 1.5);
      return { out, kills: s!.kills, frames: s!.frames };
    }, known);

    const results = batch.map(({ id, pack }) => {
      const problems: string[] = [];
      const c = known.lib[id];
      const r = run.out[id];
      const mentions = warnings.filter((w) => w.includes(`"${id}"`) || w.startsWith('crash'));
      problems.push(...mentions);
      if (!c) return { id, pack, problems: problems.length ? problems : ['the app left it out (see the warning in the console, or run the unit tests)'] };
      if (!r?.start) return { id, pack, problems: [...problems, 'it could not be placed or did not appear in the game'] };
      if (!r.loaded) problems.push('its sheet did not load (a checkerboard was shown)');
      const floor = r.start.z;
      const moved = (list: typeof r.calm) => Math.max(0, ...list.map((e) => Math.hypot(e.x - r.start!.x, e.y - r.start!.y)));
      const climbed = (list: typeof r.calm) => Math.max(0, ...list.map((e) => Math.abs(e.z - r.start!.z)));
      if (c.moves === 'static') {
        if (moved([...r.calm, ...r.awake]) > 0.01) problems.push(`it should never move, but moved ${moved([...r.calm, ...r.awake]).toFixed(2)} cells`);
      } else if (c.numbers.speed > 0) {
        if (moved(r.awake) < 0.2 && climbed(r.awake) < 0.5) problems.push('it did not move once it was awake');
      }
      if (c.moves === 'fly') {
        const hover = r.calm.slice(-3).map((e) => e.z);
        if (!hover.length || Math.min(...hover) < floor + Math.min(1, c.flyHeight * 0.5) - 0.01)
          problems.push(`it should hover ${c.flyHeight} steps up, but was at ${Math.min(...hover).toFixed(1)}`);
      }
      if (c.moves === 'walk') {
        const off = r.calm.filter((e) => e.mode !== 'dead' && Math.abs(e.z - 0) > 0.6);
        if (off.length) problems.push(`it walked off the floor (z ${off[0].z.toFixed(1)})`);
      }
      if (c.moves === 'swim') {
        const p = known.placed[id];
        const out = [...r.calm, ...r.awake].filter((e) => Math.abs(e.x - (p.x + 0.5)) > 2.6 || Math.abs(e.y - (p.y + 0.5)) > 2.6);
        if (out.length) problems.push('it left its pool');
      }
      if (!r.dead) problems.push(`${r.shots} shots did not kill it: ${r.shot.join('; ')}`);
      return {
        id,
        pack,
        name: c.name,
        group: c.group,
        temper: c.temper,
        moves: c.moves,
        size: c.size,
        loaded: r.loaded,
        movedCalm: Number(moved(r.calm).toFixed(2)),
        movedAwake: Number(moved(r.awake).toFixed(2)),
        killed: r.dead,
        counts: r.counts,
        problems,
      };
    });
    mkdirSync(PARTS, { recursive: true });
    writeFileSync(join(PARTS, `creatures-${n + 1}.json`), JSON.stringify(results, null, 1));
    expect(run.frames).toBeGreaterThan(0);
    expect(results.filter((r) => r.problems.length).map((r) => `${r.id} (${r.pack}): ${r.problems.join('; ')}`)).toEqual([]);
  });
});

batches(PROPS, PROP_BATCH).forEach((batch, n) => {
  test(`props, map ${n + 1}: ${batch[0].id} … ${batch.at(-1)!.id}`, async ({ page }) => {
    test.setTimeout(120_000);
    const warnings = watchWarnings(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    // Wall props along the north and south walls; the others on a grid, facing west.
    const known = await page.evaluate(
      async ({ ids, name }) => {
        const sfm = window.sfm;
        const lib = new Map(sfm.props().map((p) => [p.id, p]));
        await sfm.newProject(name, 'empty');
        sfm.createRoom(2, 2, 40, 40, { roomHeight: 40 });
        sfm.placePlayerStart(4, 20, 0);
        const placed: Record<string, { x: number; y: number; angle: number; thing: string | null }> = {};
        let wall = 0;
        let free = 0;
        for (const id of ids) {
          const p = lib.get(id);
          if (!p) continue;
          let x: number;
          let y: number;
          let angle: number;
          if (p.mount === 'wall') {
            x = 4 + 2 * (wall % 18);
            y = wall < 18 ? 3 : 40;
            angle = wall < 18 ? 270 : 90;
            wall++;
          } else {
            x = 8 + 4 * (free % 8);
            y = 8 + 4 * Math.floor(free / 8);
            angle = 180;
            free++;
          }
          placed[id] = { x, y, angle, thing: sfm.placeThing(x, y, 'decoration', { angle, props: { art: id } }) };
        }
        return { placed, lib: Object.fromEntries([...lib].filter(([id]) => ids.includes(id))) };
      },
      { ids: batch.map((b) => b.id), name: `Sweep props ${n + 1}` },
    );
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    const run = await page.evaluate((known) => {
      const sfm = window.sfm;
      let s = sfm.play.simulate({}, 1);
      const out: Record<string, { found: boolean; loaded: boolean; onWall: boolean; front: string; back: string }> = {};
      for (const [id, p] of Object.entries(known.placed)) {
        const prop = known.lib[id];
        const at = () => sfm.play.state()!.props.find((q) => q.id === p.thing);
        const now = s!.props.find((q) => q.id === p.thing);
        out[id] = { found: !!now, loaded: !!now?.loaded, onWall: !!now?.onWall, front: '', back: '' };
        if (!now || prop.mount === 'wall') continue;
        // From the front (west of it) and from behind (east).
        sfm.play.teleport(p.x + 0.5 - 2, p.y + 0.5);
        sfm.play.face(0);
        out[id].front = at()?.texture ?? '';
        out[id].loaded &&= !!at()?.loaded;
        sfm.play.teleport(p.x + 0.5 + 2, p.y + 0.5);
        sfm.play.face(180);
        out[id].back = at()?.texture ?? '';
        out[id].loaded &&= !!at()?.loaded;
      }
      s = sfm.play.simulate({}, 0.5);
      return { out, frames: s!.frames };
    }, known);
    const results = batch.map(({ id, pack }) => {
      const p = known.lib[id];
      const r = run.out[id];
      const problems = warnings.filter((w) => w.includes(`"${id}"`) || w.startsWith('crash'));
      if (!p) return { id, pack, problems: problems.length ? problems : ['the app left it out (see the warning in the console, or run the unit tests)'] };
      if (!r?.found) return { id, pack, problems: [...problems, 'it could not be placed or did not appear in the game'] };
      if (!r.loaded) problems.push('its picture did not load (a checkerboard was shown)');
      if (p.mount === 'wall' && !r.onWall) problems.push('it did not find the wall beside it');
      if (p.mount !== 'wall' && p.views === 5 && (r.front !== `prop/${id}/v0` || r.back !== `prop/${id}/v4`))
        problems.push(`its views are wrong: ${r.front} from the front, ${r.back} from behind`);
      if (p.mount !== 'wall' && p.views === 1 && r.front !== `prop/${id}/v0`) problems.push(`it showed ${r.front}`);
      return { id, pack, name: p.name, group: p.group, mount: p.mount, views: p.views, size: p.size, loaded: r.loaded, onWall: r.onWall, problems };
    });
    mkdirSync(PARTS, { recursive: true });
    writeFileSync(join(PARTS, `props-${n + 1}.json`), JSON.stringify(results, null, 1));
    expect(run.frames).toBeGreaterThan(0);
    expect(results.filter((r) => r.problems.length).map((r) => `${r.id} (${r.pack}): ${r.problems.join('; ')}`)).toEqual([]);
  });
});

test('the sweep found something to check', () => {
  test.skip(!CREATURES.length && !PROPS.length, 'no packs yet');
  expect(CREATURES.length + PROPS.length).toBeGreaterThan(0);
});
