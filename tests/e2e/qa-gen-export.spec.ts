/**
 * QA (QGN): generated maps survive save → reopen byte for byte; the exported game (opened offline from a file) plays
 * them; Endless mode in that exported game: several runs, each run's code the same on every map card, map 2 made
 * after map 1, the best run kept after a reload, Random map plays; the Endless tab's settings survive save → reopen.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

test.use({ actionTimeout: 30_000 });
const OUT = resolve(process.env.SFM_SHOTS ?? '.agents/qgn/shots');

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

/** Finish the running map at its exit (as the builders' Endless test does: stand on it). */
const finishHere = (page: Page) =>
  page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const exit = p.automap().exits[0];
    if (!exit) return false;
    p.setCondition(200, 200);
    p.teleport(Math.floor(exit.x) + 0.5, Math.floor(exit.y) + 0.5);
    p.simulate({}, 0.4);
    return !!p.state()?.finished;
  });

test('generated maps: save → reopen unchanged, exported game plays them offline', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('QGN Export', 'starter-room'));
  const made = await page.evaluate(() => {
    const sfm = window.sfm;
    // The owner's own first map gets an exit, so the game goes on to the generated ones.
    const st = sfm.getLevel()!.floors[0].things.find((t) => t.type === 'player_start')!;
    sfm.placeThing(Math.floor(st.x) + 2, Math.floor(st.y), 'exit');
    const a = sfm.generateMap({ mode: 'campaign', code: 'ZB2P-CVB2', theme: 'scifi', size: 'small' });
    const b = sfm.generateMap({ mode: 'horde', code: '8HQN-RYD2', theme: 'zombie', size: 'small' });
    const run = sfm.generateRun({ count: 2, code: 'QGNR-0001', theme: 'fantasy', size: 'small' });
    return { a: a?.mapId, b: b?.mapId, run: run?.mapIds };
  });
  expect(made.a && made.b && made.run?.length === 2).toBeTruthy();
  const snap = () =>
    page.evaluate(() => {
      const p = window.sfm.getProject()!;
      // Keys sorted: the same data whatever order an object's keys were written in.
      const sorted = (v: unknown): unknown =>
        Array.isArray(v)
          ? v.map(sorted)
          : v && typeof v === 'object'
            ? Object.fromEntries(
                Object.keys(v)
                  .sort()
                  .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
              )
            : v;
      return JSON.stringify(
        sorted({ levels: p.levels, episodes: p.episodes, docs: p.story.documents, music: p.assets.filter((a) => a.kind === 'music').map((a) => a.id) }),
      );
    });
  const before = await snap();
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  const after = await snap();
  if (after !== before) {
    // Where they differ, for the report.
    const a = JSON.parse(before);
    const b = JSON.parse(after);
    const diffs: string[] = [];
    const walk = (x: unknown, y: unknown, path: string) => {
      if (diffs.length >= 8) return;
      if (typeof x !== typeof y || x === null || y === null || typeof x !== 'object') {
        if (x !== y) diffs.push(`${path}: ${JSON.stringify(x)?.slice(0, 80)} → ${JSON.stringify(y)?.slice(0, 80)}`);
        return;
      }
      const keys = new Set([...Object.keys(x as object), ...Object.keys(y as object)]);
      for (const k of keys) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
    };
    walk(a, b, '');
    console.log('differs after reopening:', diffs.join(' | '));
  }
  expect(after).toBe(before);
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  // No errors in the Problems panel for any of them.
  const probs = await page.evaluate(
    (ids) => {
      const out: string[] = [];
      for (const id of ids) {
        window.sfm.switchMap(id);
        out.push(
          ...window.sfm
            .problems()
            .filter((p) => p.severity === 'error')
            .map((p) => p.message),
        );
      }
      return out;
    },
    [made.a!, made.b!, ...made.run!],
  );
  expect(probs).toEqual([]);

  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'qgn-generated.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  console.log('export bytes', out!.bytes);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.screenshot({ path: `${OUT}/export-title.png` });
  // New game: play the maps in order, finishing each at its exit; the generated ones are among them.
  await game.getByTestId('title-new').click();
  const played: string[] = [];
  for (let k = 0; k < 6; k++) {
    await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
    const here = await game.evaluate(() => window.sfm.shell.position()?.levelId ?? '');
    played.push(here);
    if (k < 3) await game.screenshot({ path: `${OUT}/export-map-${k + 1}.png` });
    expect(await finishHere(game), `map ${k + 1} finished`).toBe(true);
    const next = game.getByTestId('play-next');
    if (!(await next.isVisible({ timeout: 8000 }).catch(() => false))) break;
    await next.click();
    // Cards and intros between episodes: on past them.
    for (let s = 0; s < 4 && (await game.evaluate(() => window.sfm.shell.screen())) !== 'play'; s++) await game.evaluate(() => window.sfm.shell.skipStory());
  }
  console.log('played in the exported game', played);
  expect(played.filter((id) => [made.a, ...made.run!].includes(id)).length).toBeGreaterThan(0);
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('Endless: Game settings tab kept, then several runs in an exported game offline', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('QGN Endless', 'starter-room'));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Endless').click();
  await page.getByTestId('gs-endless-on').check({ force: true });
  await page.getByTestId('gs-endless-random').check({ force: true });
  await page.getByTestId('gs-endless-theme-horror').check();
  await page.getByTestId('gs-endless-theme-scifi').check();
  await seg(page, 'gs-endless-size', 'Small').click();
  await seg(page, 'gs-endless-complexity', /^1 /).click();
  await seg(page, 'gs-endless-climb', 'Fast').click();
  await page.getByTestId('gs-endless-keep').uncheck({ force: true });
  await page.getByTestId('gs-endless-music').uncheck({ force: true });
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  // Every choice is back on the tab.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Endless').click();
  await expect(page.getByTestId('gs-endless-on')).toBeChecked();
  await expect(page.getByTestId('gs-endless-random')).toBeChecked();
  await expect(page.getByTestId('gs-endless-theme-horror')).toBeChecked();
  await expect(page.getByTestId('gs-endless-theme-scifi')).toBeChecked();
  await expect(page.getByTestId('gs-endless-theme-zombie')).not.toBeChecked();
  await expect(seg(page, 'gs-endless-size', 'Small')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gs-endless-complexity', /^1 /)).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gs-endless-climb', 'Fast')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gs-endless-keep')).not.toBeChecked();
  await expect(page.getByTestId('gs-endless-music')).not.toBeChecked();
  await page.screenshot({ path: `${OUT}/endless-tab-reopened.png` });
  await page.keyboard.press('Escape');
  // Music back on for the game (so music in the exported Endless maps is tried too).
  await page.evaluate(() => window.sfm.setEndless({ music: true }));

  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'qgn-endless.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  const codes: string[] = [];
  let best = 0;
  for (let run = 0; run < 3; run++) {
    if (run === 0) await game.getByTestId('title-endless').click();
    else await game.getByTestId('endless-again').click();
    await expect(game.getByTestId('endless-map')).toContainText('Map 1:', { timeout: 30_000 });
    const code = (await game.getByTestId('endless-code').textContent())!;
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    codes.push(code);
    const maps = run + 1; // run 1 clears 1 map, run 2 clears 2, run 3 clears 3
    const lines: string[] = [];
    for (let n = 0; n < maps; n++) {
      lines.push((await game.getByTestId('endless-map').textContent())!);
      await expect(game.getByTestId('endless-map')).toContainText(/horror|haunt|asylum|hospital|sci|station|lab|space/i);
      await game.getByTestId('endless-play').click();
      await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
      await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
      if (run === 0 && n === 0) await game.screenshot({ path: `${OUT}/endless-run-map1.png` });
      expect(await finishHere(game), `run ${run + 1} map ${n + 1} finished`).toBe(true);
      const next = game.getByTestId('play-next');
      await expect(next).toBeVisible({ timeout: 20_000 });
      await expect(next).toContainText(`Map ${n + 2}`);
      await next.click();
      await expect(game.getByTestId('endless-map')).toContainText(`Map ${n + 2}:`, { timeout: 30_000 });
      await expect(game.getByTestId('endless-stats')).toContainText(`Maps cleared ${n + 1}`);
      // The same run: its code stays, now and a moment later.
      await expect(game.getByTestId('endless-code')).toHaveText(code);
      await game.waitForTimeout(1200);
      await expect(game.getByTestId('endless-code')).toHaveText(code);
    }
    console.log(`run ${run + 1} ${code}:`, JSON.stringify(lines));
    await game.getByTestId('endless-quit').click();
    await expect(game.getByTestId('endless-over')).toBeVisible();
    best = Math.max(best, maps);
    await expect(game.getByTestId('endless-best')).toContainText(`Best run: ${best} maps`);
  }
  expect(new Set(codes).size).toBe(codes.length);
  await game.screenshot({ path: `${OUT}/endless-over.png` });
  // After a reload the best run is still there.
  await game.reload();
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-endless').click();
  await expect(game.getByTestId('endless-map')).toContainText('Map 1:', { timeout: 30_000 });
  await game.getByTestId('endless-quit').click();
  await expect(game.getByTestId('endless-best')).toContainText(`Best run: ${best} maps`);
  await game.getByTestId('endless-back').click();
  // Random map: one map from the allowed themes; finishing it ends it (back to the card's end).
  await game.getByTestId('title-random-map').click();
  await expect(game.getByTestId('endless-map')).toContainText(/horror|haunt|asylum|hospital|sci|station|lab|space/i, { timeout: 30_000 });
  await game.getByTestId('endless-play').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  await game.screenshot({ path: `${OUT}/endless-random-map.png` });
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});
