/**
 * DEVQA integration: Pure Boomer Shooter Mode (PBS) end to end, where the owner clicks.
 * Generate window → the Pure Boomer Shooter Mode box → name and seed → Generate; the map is locked against the map tools,
 * the 3D Eraser, Delete and scripts, but can be renamed, made again (New seed, undone with one Undo) and played; it stays
 * locked through save → reload; Make an editable copy gives an ordinary map; the exported game plays it offline.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, dragCells, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const OUT = resolve('.agents/devqa/shots');
const tool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
/** The map's floors as text, keys sorted (a reopened file may write an object's keys in another order: DQA-4). */
const mapText = (page: Page) =>
  page.evaluate(() => {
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
    return JSON.stringify(sorted(window.sfm.getLevel()!.floors));
  });
/** The same without ids (a copy gets new ids for its floors and things). */
const shapeText = (page: Page) =>
  page.evaluate(() => {
    const bare = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(bare)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.keys(v)
                .filter((k) => k !== 'id')
                .sort()
                .map((k) => [k, bare((v as Record<string, unknown>)[k])]),
            )
          : v;
    return JSON.stringify(bare(window.sfm.getLevel()!.floors));
  });
const lvl = (page: Page) =>
  page.evaluate(() => ({ id: window.sfm.getLevel()!.id, name: window.sfm.getLevel()!.name, n: window.sfm.getProject()!.levels.length }));

/** Every way the owner (and a script) might change the map; returns what changed. */
async function tryEdits(page: Page): Promise<string[]> {
  const changed: string[] = [];
  const before = await mapText(page);
  await page.getByTestId('view-mode-map').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 16, x: 16, y: 16 }));
  // Room tool drag.
  await tool(page, 'room');
  await dragCells(page, [3, 3], [9, 9]);
  if ((await mapText(page)) !== before) changed.push('Room tool');
  // Eraser drag.
  await tool(page, 'erase');
  await dragCells(page, [4, 4], [12, 12]);
  if ((await mapText(page)) !== before) changed.push('Eraser');
  // Select a box, Delete.
  await tool(page, 'select');
  await dragCells(page, [2, 2], [20, 20]);
  await page.keyboard.press('Delete');
  if ((await mapText(page)) !== before) changed.push('Select + Delete');
  await page.keyboard.press('Escape');
  // A script.
  const s = await page.evaluate(() => ({ ok: window.sfm.createRoom(2, 2, 6, 6), err: window.sfm.lastError()?.message ?? '' }));
  const scriptChanged = (await mapText(page)) !== before;
  console.log(`[DQA] sfm.createRoom on the locked map: returned ${s.ok}, lastError "${s.err}", map changed: ${scriptChanged}`);
  if (scriptChanged) changed.push(`sfm.createRoom changed the map`);
  else if (s.ok) changed.push('sfm.createRoom said done but changed nothing (no lastError)');
  // 3D: the Eraser on whatever is in the middle of the view.
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await tool(page, 'erase');
  const c = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(c.x + c.width / 2 - 3, c.y + c.height * 0.65);
  await page.mouse.move(c.x + c.width / 2, c.y + c.height * 0.65);
  await page.mouse.click(c.x + c.width / 2, c.y + c.height * 0.65);
  await page.waitForTimeout(300);
  if ((await mapText(page)) !== before) changed.push('3D Eraser');
  await page.getByTestId('view-mode-map').click();
  return changed;
}

test('PBS: generated, locked against every edit, renamed, new seed undone, played, saved and reopened locked, editable copy, exported and played offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('DEVQA PBS', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  // The owner's own first map gets an exit, so the exported game goes on to the generated one.
  await page.evaluate(() => {
    const st = window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'player_start')!;
    window.sfm.placeThing(Math.floor(st.x) + 2, Math.floor(st.y), 'exit');
  });
  const start = await lvl(page);

  // 1-3. The Generate window, the box, name and seed, Generate.
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await page.getByTestId('pbs-mode').check();
  await expect(page.getByTestId('pbs-section')).toBeVisible();
  await page.getByTestId('pbs-name').fill('DQA Boomer');
  await page.getByTestId('pbs-seed').fill('DQA1-0001');
  await page.getByTestId('pbs-generate').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId('pbs-banner')).toBeVisible();
  await expect(page.getByTestId('pbs-summary')).toContainText('DQA1-0001');
  const made = await lvl(page);
  expect(made.n).toBe(start.n + 1);
  expect(made.name).toBe('DQA Boomer');
  const first = await mapText(page);

  // 4. Locked against every way of editing.
  const changed = await tryEdits(page);
  console.log('[DQA] edits that got through the lock:', JSON.stringify(changed));
  expect.soft(changed, 'edits that changed a locked map').toEqual([]);
  expect(await mapText(page)).toBe(first);

  // 5. Rename (allowed), still locked.
  await page.getByTestId('pbs-rename').click();
  await page.getByTestId('pbs-rename-input').fill('DQA Boomer Two');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lvl(page)).name).toBe('DQA Boomer Two');
  expect(await mapText(page)).toBe(first);

  // 6. Regenerate from the same seed: the same map. New seed: another map, same map id; one Undo brings the first back.
  await page.getByTestId('pbs-regenerate').click();
  await page.waitForTimeout(1500);
  expect(await mapText(page), 'same seed and settings: same map').toBe(first);
  await page.getByTestId('pbs-new-seed').click();
  await expect.poll(() => mapText(page), { timeout: 60_000 }).not.toBe(first);
  expect((await lvl(page)).id, 'New seed keeps the map id').toBe(made.id);
  await page.keyboard.press('Control+z');
  await expect.poll(() => mapText(page)).toBe(first);
  await expect(page.getByTestId('pbs-summary')).toContainText('DQA1-0001');

  // 7. Play it.
  await page.getByTestId('pbs-play').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const st = await page.evaluate(() => {
    const s = window.sfm.play.state()!;
    return { health: s.health, enemies: s.enemies.length, difficulty: (s as unknown as { difficulty?: string }).difficulty };
  });
  console.log('[DQA] PBS play', JSON.stringify(st));
  expect(st.enemies).toBeGreaterThan(4);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // 8. Save → reload: the same map, still locked.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  await page.evaluate((id) => window.sfm.switchMap(id), made.id);
  await expect(page.getByTestId('pbs-banner')).toBeVisible();
  expect(await mapText(page), 'after reload').toBe(first);
  const changed2 = await tryEdits(page);
  expect.soft(changed2, 'edits that changed the locked map after reload').toEqual([]);

  // 9. Make an editable copy: an ordinary map; the locked one stays.
  const firstShape = await shapeText(page);
  await page.getByTestId('pbs-copy').click();
  await expect.poll(async () => (await lvl(page)).id).not.toBe(made.id);
  await expect(page.getByTestId('pbs-banner')).toBeHidden();
  expect(await shapeText(page), 'the copy has the same content (ids aside)').toBe(firstShape);
  await page.getByTestId('view-mode-map').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 16, x: 16, y: 16 }));
  await tool(page, 'erase');
  await dragCells(page, [4, 4], [12, 12]);
  expect(await mapText(page), 'the copy can be edited').not.toBe(first);
  await page.evaluate((id) => window.sfm.switchMap(id), made.id);
  expect(await mapText(page), 'the locked map is as it was').toBe(first);

  // 10. Export, play offline: New game reaches the boomer map (it is the second map) and it runs.
  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'devqa-pbs.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const reached = await game.evaluate(async (id) => {
    for (let k = 0; k < 4; k++) {
      if (window.sfm.shell.position()?.levelId === id) return true;
      const p = window.sfm.play;
      p.holdTime(true);
      const exit = p.automap().exits[0];
      if (!exit) return false;
      p.setCondition(200, 200);
      p.teleport(Math.floor(exit.x) + 0.5, Math.floor(exit.y) + 0.5);
      p.simulate({}, 0.4);
      await new Promise((r) => setTimeout(r, 1500));
      (document.querySelector('[data-testid="play-next"]') as HTMLElement | null)?.click();
      await new Promise((r) => setTimeout(r, 1500));
      for (let s = 0; s < 4 && window.sfm.shell.screen() !== 'play'; s++) window.sfm.shell.skipStory();
      await new Promise((r) => setTimeout(r, 1000));
    }
    return window.sfm.shell.position()?.levelId === id;
  }, made.id);
  console.log('[DQA] exported game reached the boomer map:', reached);
  expect(reached, 'the exported game plays the boomer map').toBe(true);
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});
