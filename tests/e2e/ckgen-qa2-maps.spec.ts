/**
 * CKGEN's copy of QA2's checkpoint review (tests/e2e/qa2-checkpoints.spec.ts; QA2 has stopped and its rows QA2-4..8
 * passed to CKGEN), so the same four maps are measured the same way after CKGEN's changes, with the boss bar added
 * (QA2-7: whether the boss's health bar shows standing on the pad, on coming back, and 3 s later).
 * Read the results with QA2's own review tool, copied: node .agents/ckgen/qa2/tools/ckreview.mjs ck-straight ...
 *
 * QA2 (independent QA director): fresh-eyes checkpoint placement review (owner checkpoint spec Part 11.6).
 * Generates one campaign map per test through the real app (sfm.generateMap), then:
 *   - dumps the map (QA2 harness format, for .agents/qa2/tools) and the checkpoint list;
 *   - screenshots the editor's top-down view;
 *   - in play: for every checkpoint, a shot a few steps before it (facing it), a shot standing on it, and a shot
 *     right after dying and coming back at it, then lets 3 s of game time run there and records health and enemies.
 * Output: .agents/qa2/out/ck/<id>/ (map.json, result.json, *.png). Run one map at a time (-g "<id>"), through runheavy.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const OUT = 'C:/Users/User/Documents/SIMPLE-FPS-MAKER/.agents/ckgen/qa2/out/ck';

const MAPS: Record<string, Record<string, unknown>> = {
  'ck-straight': { theme: 'military', mode: 'campaign', size: 'medium', complexity: 3, route: 'straightforward', checkpoints: 'normal', code: 'QA2K-101S' },
  'ck-explore': { theme: 'fantasy', mode: 'campaign', size: 'large', complexity: 4, route: 'exploring', checkpoints: 'normal', code: 'QA2K-201E' },
  'ck-complex': { theme: 'scifi', mode: 'campaign', size: 'large', complexity: 5, route: 'complex', checkpoints: 'normal', code: 'QA2K-301C' },
  'ck-many': { theme: 'horror', mode: 'campaign', size: 'large', complexity: 4, route: 'exploring', checkpoints: 'many', code: 'QA2K-401M' },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** Same compact format as .agents/qa2/gen.test.ts, so lib.mjs reads it. */
function dump(id: string, opts: Record<string, unknown>, lv: Any) {
  const cellsOf = (floor: Any) => {
    const n = floor.cells.length;
    const k = new Array(n);
    const fh = new Array(n);
    const ch = new Array(n);
    const li = new Array(n);
    const fl: (string | 0)[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const c = floor.cells[i];
      k[i] = c.kind === 'wall' ? 1 : c.kind === 'floor' ? 2 : 0;
      fh[i] = c.floorHeight;
      ch[i] = c.ceilingHeight;
      li[i] = c.light;
      let f = '';
      if (c.door) f += c.door.key ? 'D' : c.door.remote ? 'R' : 'd';
      if (c.door?.key) f += c.door.key[0];
      if (c.window) f += 'w';
      if (c.secret) f += 's';
      if (c.lift) f += 'l';
      if (c.water) f += 'a';
      if (c.hazard && c.hazard !== 'none') f += 'h';
      else if (!c.hazard && /lava|acid|slime|nukage/.test(c.floor)) f += 'h';
      if (c.ceiling === 'sky') f += 'k';
      if (c.stairs != null) f += 't';
      fl[i] = f || 0;
    }
    return { k, fh, ch, li, fl };
  };
  return {
    id,
    src: 'app',
    opts,
    W: lv.width,
    H: lv.height,
    floors: lv.floors.map((f: Any) => ({
      elevation: f.elevation,
      cells: cellsOf(f),
      things: f.things.map((t: Any) => ({ type: t.type, x: t.x, y: t.y, a: t.angle, p: t.props, ...(t.links ? { links: t.links } : {}) })),
    })),
    env: lv.environment,
  };
}

/** Walkable path (doors open, windows shut) on one floor from a to b; [] if none. */
function path(lv: Any, floor: number, a: [number, number], b: [number, number]): number[] {
  const W = lv.width;
  const cells = lv.floors[floor].cells;
  const ok = (i: number) => cells[i]?.kind === 'floor' && !cells[i].window;
  const s = Math.floor(a[1]) * W + Math.floor(a[0]);
  const t = Math.floor(b[1]) * W + Math.floor(b[0]);
  const prev = new Int32Array(cells.length).fill(-2);
  prev[s] = -1;
  const q = [s];
  while (q.length) {
    const i = q.shift()!;
    if (i === t) break;
    for (const j of [i + 1, i - 1, i + W, i - W]) if (j >= 0 && j < cells.length && prev[j] === -2 && ok(j)) ((prev[j] = i), q.push(j));
  }
  if (prev[t] === -2) return [];
  const out = [t];
  for (let c = prev[t]; c >= 0; c = prev[c]) out.push(c);
  return out.reverse();
}

async function shot(page: Page, file: string) {
  await page.evaluate(() => window.sfm.play.simulate({}, 0.02));
  await page.screenshot({ path: file });
}

for (const [id, opts] of Object.entries(MAPS)) {
  test(`CKGEN: QA2's checkpoint review, ${id}`, async ({ page }) => {
    test.setTimeout(540_000);
    const dir = `${OUT}/${id}`;
    mkdirSync(dir, { recursive: true });
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
    const gen = await page.evaluate(async (o) => {
      await window.sfm.newProject('QA2 checkpoints', 'empty');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (window.sfm as any).generateMap(o);
    }, opts);
    await expect(page.getByTestId('editor')).toBeVisible();
    const lv: Any = await page.evaluate(() => window.sfm.getLevel());
    writeFileSync(`${dir}/map.json`, JSON.stringify(dump(id, opts, lv)));
    writeFileSync(`${dir}/generated.json`, JSON.stringify(gen, null, 1));

    // Top-down: fit the map, then the whole map.
    await page
      .getByTestId('map-canvas')
      .click({ position: { x: 5, y: 5 } })
      .catch(() => {});
    await page.keyboard.press('Escape');
    await page.keyboard.press('0');
    await page.waitForTimeout(300);
    await page.getByTestId('map-canvas').screenshot({ path: `${dir}/editor-fit.png` });

    const cps = lv.floors
      .flatMap((f: Any, fi: number) => f.things.filter((t: Any) => t.type === 'checkpoint').map((t: Any) => ({ ...t, floor: fi })))
      .sort((a: Any, b: Any) => (a.props?.order ?? 0) - (b.props?.order ?? 0));
    const start = lv.floors.flatMap((f: Any, fi: number) => f.things.filter((t: Any) => t.type === 'player_start').map((t: Any) => ({ ...t, floor: fi })))[0];

    await page.getByTestId('play-button').click();
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await shot(page, `${dir}/start.png`);

    const results: Any[] = [];
    let from: Any = start;
    for (const cp of cps) {
      const n = cp.props?.order;
      const r: Any = { n, x: cp.x, y: cp.y, floor: cp.floor, angle: cp.angle, look: cp.props };
      // A few steps before it, on the way from the previous checkpoint (or the start), facing it.
      const p = from && from.floor === cp.floor ? path(lv, cp.floor, [from.x, from.y], [cp.x, cp.y]) : [];
      let bx = cp.x - 4 * Math.cos((cp.angle * Math.PI) / 180);
      let by = cp.y - 4 * Math.sin((cp.angle * Math.PI) / 180);
      if (p.length > 6) {
        const c = p[p.length - 6];
        bx = (c % lv.width) + 0.5;
        by = Math.floor(c / lv.width) + 0.5;
      }
      r.before = { x: bx, y: by, pathLen: p.length };
      await page.evaluate(
        ([bx, by, f, cx, cy]) => {
          const pl = window.sfm.play;
          pl.setCondition(100, 100);
          pl.teleport(bx, by, f);
          pl.face((Math.atan2(cy - by, cx - bx) * 180) / Math.PI);
        },
        [bx, by, cp.floor, cp.x, cp.y] as const,
      );
      await shot(page, `${dir}/cp${n}-before.png`);
      // Standing on it.
      const on: Any = await page.evaluate(
        ([x, y, f, a]) => {
          const pl = window.sfm.play;
          pl.teleport(x, y, f);
          pl.simulate({}, 0.15);
          return pl.face(a);
        },
        [cp.x, cp.y, cp.floor, cp.angle ?? 0] as const,
      );
      r.reached = on.checkpoint;
      // The boss bar (QA2-7): the HUD draws it while a boss is awake.
      const bossBar = async () => {
        await page.waitForTimeout(150);
        return (await page.getByTestId('play-boss').count()) > 0;
      };
      r.bossBarOn = await bossBar();
      await page.screenshot({ path: `${dir}/cp${n}-on.png` });
      // Die and come back.
      await page.evaluate(() => window.sfm.play.damage(1000));
      const back = page.getByTestId('play-dead-checkpoint');
      let respawned = false;
      try {
        await expect(back).toBeEnabled({ timeout: 10_000 });
        await back.click();
        await expect(page.getByTestId('play-dead')).toHaveCount(0, { timeout: 10_000 });
        respawned = true;
      } catch {
        r.respawnError = 'no Back to checkpoint button';
      }
      if (respawned) {
        const s: Any = await page.evaluate(() => window.sfm.play.simulate({}, 0.02));
        r.respawn = { x: s.x, y: s.y, floor: s.floor, yawDeg: Math.round(((s.yaw * 180) / Math.PI) * 10) / 10, health: s.health };
        await page.screenshot({ path: `${dir}/cp${n}-respawn.png` });
        const near = (st: Any) =>
          st.enemies
            .filter((e: Any) => e.health > 0)
            .map((e: Any) => ({ type: e.type, d: Math.round(Math.hypot(e.x - st.x, e.y - st.y) * 10) / 10, awake: e.awake, mode: e.mode }))
            .filter((e: Any) => e.d < 16)
            .sort((a: Any, b: Any) => a.d - b.d);
        r.enemiesAtRespawn = near(s);
        r.bossBarRespawn = await bossBar();
        const after: Any = await page.evaluate(() => window.sfm.play.simulate({}, 3));
        r.after3s = { health: after.health, dead: after.dead, enemies: near(after), bossBar: await bossBar() };
        if (after.dead) {
          await page
            .getByTestId('play-dead-checkpoint')
            .click()
            .catch(() => {});
        }
      }
      results.push(r);
      from = cp;
    }
    writeFileSync(`${dir}/result.json`, JSON.stringify({ id, opts, checkpoints: results, errors }, null, 1));
    expect(cps.length).toBeGreaterThan(0);
  });
}
