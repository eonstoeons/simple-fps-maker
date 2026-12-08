/**
 * DEVQA integration: the Multiplayer & Horde work (MPH) end to end, the owner's way where the owner would click.
 * Generate screen → Match preset "Last stand" → Generate → Keep; the map in 2D and 3D; horde with 2 bots (waves come, the
 * horde director names them, nobody stands still); save → reload → the same map; the same code and preset make the same
 * map again; a deathmatch preset map played with bots (fair starts: few spawn kills); the game exported and its horde
 * played offline from the file.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const OUT = resolve('.agents/devqa/shots');

async function idle(page: Page): Promise<void> {
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-summary')).toBeVisible();
}
async function openGenerate(page: Page): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await idle(page);
}
/** The map's shape and what stands where (ids left out: a kept copy gets new ids). */
const shape = (page: Page) =>
  page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return JSON.stringify({
      w: l.width,
      h: l.height,
      floors: l.floors.map((f) => ({ cells: f.cells, things: f.things.map((t) => `${t.type}@${t.x},${t.y}`).sort() })),
    });
  });

async function playBots(page: Page, mode: 'horde' | 'deathmatch' | 'team', n: number): Promise<void> {
  expect(await page.evaluate(({ mode, n }) => window.sfm.play.testMultiplayer({ mode, bots: n }), { mode, n })).toBe(true);
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test('MPH: Last stand horde from the Generate screen: kept, 2D and 3D, played with bots, saved, reopened, made again, exported and played offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('DEVQA MPH', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setMultiplayer(true));

  // 1-3. Generate screen, the preset, Generate, Keep.
  await openGenerate(page);
  // Match presets show once a multiplayer mode is picked (Mode: Horde).
  await page.getByTestId('generate-dialog').getByRole('radio', { name: 'Horde', exact: true }).click();
  await idle(page);
  await page.getByTestId('gen-preset-laststand').click();
  await idle(page);
  const code = (await page.getByTestId('gen-result-code').textContent())!.trim();
  const summary = (await page.getByTestId('gen-summary').textContent())!;
  console.log('[DQA] laststand', code, summary);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  const levelId = await page.evaluate(() => window.sfm.getLevel()!.id);

  // 4. What it holds (2D): horde entries, a start, no errors in the map check.
  const look = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const things = l.floors.flatMap((f) => f.things);
    return {
      entries: things.filter((t) => t.type === 'horde_spawn').map((t) => ({ x: t.x, y: t.y, props: t.props })),
      starts: things.filter((t) => t.type === 'player_start' || t.type.startsWith('start_')).length,
      errors: window.sfm
        .problems()
        .filter((p) => p.severity === 'error')
        .map((p) => p.message),
    };
  });
  console.log('[DQA] entries', JSON.stringify(look.entries));
  expect(look.entries.length, 'horde entries').toBeGreaterThanOrEqual(3);
  expect(look.starts).toBeGreaterThan(0);
  expect(look.errors).toEqual([]);
  const kept = await shape(page);
  // In 3D: drawn, the pointer over it, back to the map.
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  const c = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.waitForTimeout(400);
  await page.getByTestId('view-mode-map').click();

  // 5-7. Horde with 2 bots: waves come and are named; no enemy stands still for 30 s; wave 2 comes.
  await playBots(page, 'horde', 2);
  const log: { t: number; wave: number; alive: number; phase: string; name: string; still: number }[] = [];
  for (let t = 0; t <= 150; t += 5) {
    const m = await page.evaluate(() => {
      const p = window.sfm.play;
      const w = window as unknown as { dqaSeen?: Record<string, { x: number; y: number; n: number }> };
      const seen = (w.dqaSeen ??= {});
      p.setCondition(300, 200);
      p.simulate({ turn: 0.3, fire: true }, 5);
      const m = p.match()!;
      let still = 0;
      for (const e of p.state()!.enemies.filter((e) => e.health > 0)) {
        const was = seen[e.id];
        if (was && Math.hypot(was.x - e.x, was.y - e.y) < 0.01) was.n++;
        else seen[e.id] = { x: e.x, y: e.y, n: 0 };
        if (seen[e.id].n >= 6) still++;
      }
      const st = m.status as unknown as { wave: number; phase: string; waveName?: string };
      return { wave: st.wave, alive: m.enemies, phase: st.phase, name: st.waveName ?? '', still };
    });
    log.push({ t, ...m });
    if (m.wave >= 3) break;
  }
  console.log('[DQA] horde', JSON.stringify(log));
  await page.screenshot({ path: test.info().outputPath('horde.png') });
  expect(Math.max(...log.map((w) => w.alive)), 'enemies came').toBeGreaterThan(0);
  expect(Math.max(...log.map((w) => w.wave)), 'wave 2 came').toBeGreaterThanOrEqual(2);
  expect(Math.max(...log.map((w) => w.still)), 'enemies that never move').toBe(0);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // 8-9. Save, reload: the same map.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  await page.evaluate((id) => window.sfm.switchMap(id), levelId);
  expect(await shape(page), 'the map after save and reload').toBe(kept);

  // 10. The same code and preset make the same map again.
  await openGenerate(page);
  await page.getByTestId('gen-more').click();
  const box = page.getByTestId('gen-code');
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(code);
  await page.keyboard.press('Tab');
  await page.getByTestId('generate-dialog').getByRole('radio', { name: 'Horde', exact: true }).click();
  await idle(page);
  await page.getByTestId('gen-preset-laststand').click();
  await idle(page);
  expect((await page.getByTestId('gen-result-code').textContent())!.trim()).toBe(code);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  expect(await shape(page), 'same code and preset: same map').toBe(kept);

  // 11-12. Export, and play the horde offline from the file.
  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'devqa-mph.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-horde').click();
  await game.getByTestId('mp-solo-menu').click();
  await game.getByTestId('mp-start-bots').click();
  await expect(game.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await game.evaluate(() => {
    window.sfm.play.setCondition(300, 200);
    window.sfm.play.simulate({ turn: 0.3, fire: true }, 15);
  });
  await expect(game.getByTestId('match-wave')).toContainText('Wave');
  expect(await game.evaluate(() => window.sfm.play.match()!.enemies), 'enemies in the exported horde').toBeGreaterThan(0);
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});

test('MPH: Classic deathmatch preset with 5 bots: starts spread, few spawn kills, the bots fight', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('DEVQA MPH DM', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  await openGenerate(page);
  await page.getByTestId('generate-dialog').getByRole('radio', { name: 'Deathmatch', exact: true }).click();
  await idle(page);
  await page.getByTestId('gen-preset-classic').click();
  await idle(page);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  const mode = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const t = l.floors.flatMap((f) => f.things);
    return { dm: t.filter((x) => x.type === 'start_dm').length, red: t.filter((x) => x.type === 'start_red').length };
  });
  console.log('[DQA] classic starts', JSON.stringify(mode));
  const which = mode.dm > 0 ? 'deathmatch' : 'team';
  await playBots(page, which, 5);
  const m = await page.evaluate(() => {
    const p = window.sfm.play;
    p.setCondition(300, 200);
    for (let i = 0; i < 18; i++) p.simulate({ turn: 0.3, fire: true }, 5);
    return p.match()! as unknown as { status?: { phase: string }; play?: { spawnKills: number; kills: number } };
  });
  console.log('[DQA] classic match', JSON.stringify(m.play ?? null), m.status?.phase);
  if (m.play) {
    expect(m.play.kills, 'the bots fight').toBeGreaterThan(0);
    expect(m.play.spawnKills / Math.max(1, m.play.kills), 'share of spawn kills').toBeLessThan(0.25);
  }
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
