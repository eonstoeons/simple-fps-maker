/**
 * DEVQA: export and the shared playability check (DQA-19 / DQA-22, the coordinator's decision of 2026-12-08 ~04:56).
 * An ordinary export never refuses because a map can't be finished: the Export window lists those maps as a warning
 * and its normal button still exports; sfm.exportGame exports and adds stuck: [...] to its result. A project with
 * nothing stuck shows no list and gives stuck: []. Pack exports still refuse a failing map (PACKQA 3c covers that).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (n) => window.sfm.newProject(n, 'starter-room'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

type Exported = { bytes: number; stuck?: unknown[] } | null;
const exportApi = (page: Page) =>
  page.evaluate(async () => {
    const r = (await window.sfm.exportGame({})) as unknown as Exported;
    return { ok: !!r, bytes: r?.bytes ?? 0, stuck: r?.stuck ?? null, err: window.sfm.lastError()?.message ?? null };
  });

async function exportWindow(page: Page): Promise<{ listed: string[]; saved: boolean }> {
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const listed = (await page.getByTestId('export-stuck').isVisible()) ? await page.getByTestId('export-stuck-map').allTextContents() : [];
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const saved = !!(await download.path());
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  return { listed, saved };
}

test('a starter-room project (its map has no exit) exports from the API and the window, with the stuck map listed as a warning', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page, 'DEVQA export stuck');
  const api = await exportApi(page);
  console.log('[DQA] API export, starter room:', JSON.stringify({ ...api, stuck: api.stuck }));
  expect(api.ok, `the API exports (${api.err})`).toBe(true);
  expect(Array.isArray(api.stuck) && api.stuck.length >= 1, 'the result lists the map that cannot be finished').toBe(true);
  expect(JSON.stringify(api.stuck)).toMatch(/exit/i);

  const ui = await exportWindow(page);
  console.log('[DQA] window export, starter room:', JSON.stringify(ui));
  expect(ui.listed.length, 'the window lists the stuck map').toBeGreaterThanOrEqual(1);
  expect(ui.saved, 'the normal export button still saves the game').toBe(true);
  expect(errors, 'no page errors').toEqual([]);
});

test('a project whose maps can all be finished: no stuck list in the window, stuck: [] from the API', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page, 'DEVQA export clean');
  // Give the starter room an exit the player can walk to: the start map is then finishable.
  const placed = await page.evaluate(() => {
    const s = window.sfm;
    const l = s.getLevel()!;
    const f = l.floors[0];
    const start = f.things.find((t) => t.type === 'player_start')!;
    for (let r = 2; r < 8; r++)
      for (const [dx, dy] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ]) {
        const x = Math.floor(start.x) + dx;
        const y = Math.floor(start.y) + dy;
        const c = f.cells[y * f.width + x];
        if (c && c.kind === 'floor' && !f.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y)) return s.placeThing(x, y, 'exit');
      }
    return null;
  });
  expect(placed, 'an exit placed in the starter room').toBeTruthy();
  const check = await page.evaluate(() => window.sfm.checkMap());
  console.log('[DQA] checkMap with an exit:', JSON.stringify(check));
  const api = await exportApi(page);
  console.log('[DQA] API export, finishable:', JSON.stringify(api));
  expect(api.ok, `the API exports (${api.err})`).toBe(true);
  expect(api.stuck, 'nothing stuck').toEqual([]);
  await openTab(page, 'maps');
  const ui = await exportWindow(page);
  expect(ui.listed, 'no stuck list').toEqual([]);
  expect(ui.saved).toBe(true);
  expect(errors, 'no page errors').toEqual([]);
});
