/**
 * VQA (independent tester): the browser frame rate with Heavy enemies (density spec 13 and 16, "never claim performance
 * from unit tests"). Independent of DENS's dens-perf.spec.ts: other maps (several themes and settings, campaign and
 * co-op, Huge and Large), the view turning all the time so the awake enemies are drawn, and on each map a control run
 * with every enemy taken out (the same map's drawing alone), so the enemies' own cost shows.
 *
 * Per map and amount: the real game in this browser, real time, every enemy woken and chasing the player (kept alive),
 * requestAnimationFrame counted for SECONDS seconds after a 3 second settle. Writes .agents/vqa/perf-<tag>.json with
 * the browser's WebGL renderer (a software renderer such as SwiftShader says the numbers are not a real GPU's).
 *   VQA_PERF_MAPS   JSON list of [mode, size, theme, setting, code] (default below)
 *   VQA_PERF_AMOUNTS  comma list (default normal,heavy)
 *   VQA_PERF_TAG    output name
 * It fails only when a map cannot be made or played; the numbers are judged in the report.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ actionTimeout: 60_000 });

const SECONDS = Number(process.env.VQA_PERF_SECONDS ?? 10);
const MAPS: [string, string, string, string, string][] = process.env.VQA_PERF_MAPS
  ? JSON.parse(process.env.VQA_PERF_MAPS)
  : [
      ['campaign', 'huge', 'scifi', 'indoor', 'VQPF-0001'],
      ['campaign', 'huge', 'horror', 'wilderness', 'VQPF-0002'],
      ['coop', 'large', 'fantasy', 'town', 'VQPF-0003'],
    ];
const AMOUNTS = (process.env.VQA_PERF_AMOUNTS ?? 'normal,heavy').split(',');
const TAG = process.env.VQA_PERF_TAG ?? 'run';

async function frames(page: Page, seconds: number) {
  return page.evaluate(
    (seconds) =>
      new Promise<{ fps: number; p95: number; worst: number; over33: number; alive: number; awake: number }>((done) => {
        const p = window.sfm.play;
        const keep = setInterval(() => p.setCondition(300, 200), 400);
        const gaps: number[] = [];
        let last = performance.now();
        const t0 = last;
        let turn = 0;
        const tick = (t: number) => {
          gaps.push(t - last);
          last = t;
          // Turn the view a little every frame: a full turn every 6 seconds.
          turn += 1;
          if (turn % 6 === 0) p.face(((t - t0) / 6000) * 360 % 360);
          if (t - t0 < seconds * 1000) requestAnimationFrame(tick);
          else {
            clearInterval(keep);
            const s = p.state()!;
            const alive = s.enemies.filter((e) => e.health > 0);
            const sorted = [...gaps].sort((a, b) => a - b);
            done({
              fps: Math.round((gaps.length * 10000) / (t - t0)) / 10,
              p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
              worst: Math.round(sorted[sorted.length - 1]),
              over33: gaps.filter((g) => g > 33.4).length,
              alive: alive.length,
              awake: alive.filter((e) => (e as unknown as { mode?: string }).mode !== 'idle').length,
            });
          }
        };
        requestAnimationFrame(tick);
      }),
    seconds,
  );
}

async function measure(page: Page, [mode, size, theme, setting, code]: [string, string, string, string, string], enemyDensity: string) {
  await page.goto('/');
  // The second run reopens the first run's project (Settings: reopen last, on by default): either screen is a start.
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('VQA perf', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  const r = await page.evaluate(
    (o) => window.sfm.generateMap({ ...o, difficulty: 'insane', music: false } as never),
    { mode, size, theme, setting, code, ...(enemyDensity === 'absent' ? {} : { enemyDensity }) },
  );
  expect(r?.ok, JSON.stringify(r?.failures)).toBe(true);
  const foes = await page.evaluate(() => window.sfm.getLevel()!.floors.reduce((n, f) => n + f.things.filter((t) => t.type.startsWith('enemy_')).length, 0));
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.setCondition(300, 200);
    window.sfm.play.wakeAll();
  });
  await page.waitForTimeout(3000);
  const awake = await frames(page, SECONDS);
  await page.evaluate(() => window.sfm.play.stop());
  return { foes, summary: r?.summary?.line ?? null, ...awake };
}

/** The same map with every enemy taken out: the drawing alone (the control). */
async function control(page: Page, m: [string, string, string, string, string], enemyDensity: string) {
  await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    for (const f of l.floors) for (const t of f.things) if (t.type.startsWith('enemy_')) window.sfm.removeThing?.(t.id);
  });
  const left = await page.evaluate(() => window.sfm.getLevel()!.floors.reduce((n, f) => n + f.things.filter((t) => t.type.startsWith('enemy_')).length, 0));
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.waitForTimeout(2000);
  const f = await frames(page, SECONDS);
  await page.evaluate(() => window.sfm.play.stop());
  return { map: m.join(' '), enemyDensity, enemiesLeft: left, ...f };
}

test('VQA: frame rate with every enemy awake, Normal vs Heavy, with a no-enemy control', async ({ page }) => {
  test.setTimeout(560_000);
  await page.goto('/');
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return { renderer: ext ? gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER), cores: navigator.hardwareConcurrency };
  });
  const out: Record<string, unknown> = { gpu, seconds: SECONDS, runs: [] as unknown[] };
  for (const m of MAPS) {
    for (const a of AMOUNTS) {
      const run = await measure(page, m, a);
      (out.runs as unknown[]).push({ map: m.join(' '), enemyDensity: a, ...run });
      if (a === AMOUNTS[AMOUNTS.length - 1]) (out.runs as unknown[]).push({ control: true, ...(await control(page, m, a)) });
      mkdirSync('.agents/vqa', { recursive: true });
      writeFileSync(`.agents/vqa/perf-${TAG}.json`, JSON.stringify(out, null, 2));
    }
  }
  console.log(JSON.stringify(out));
});
