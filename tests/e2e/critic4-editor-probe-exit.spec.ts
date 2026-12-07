/**
 * Critic 4 (editor) probes: the Level Exit tool. Two episodes, the first with two maps; Playtest and exported game.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cellPoint, clickCell, collectErrors, dragCells } from './helpers';

const SHOTS = '.agents/critic4-editor/shots';

async function walkToExit(page: Page, angle: number): Promise<boolean> {
  await page.evaluate((a) => window.sfm.play.face(a), angle);
  await page.keyboard.down('w');
  const ok = await page
    .getByTestId('play-done')
    .waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  await page.keyboard.up('w');
  return ok;
}

async function untilMap(page: Page, id: string): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const sc = await page.evaluate(() => window.sfm.shell.screen());
    const at = await page.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
    seen.push(`${sc}@${at}`);
    if (sc === 'play' && at === id && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return seen;
    if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
    else if (sc !== 'play') await page.evaluate(() => window.sfm.shell.skipStory());
    await page.waitForTimeout(300);
  }
  return seen;
}

const exits = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .getLevel()!
      .floors.flatMap((f, i) => f.things.filter((t) => t.type === 'exit').map((t) => [i, t.x, t.y])),
  );

test('E1 tool strip, X key, several exits, move, delete, map check, shortcuts', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Exit probe', 'empty');
    window.sfm.createRoom(4, 4, 20, 10);
    window.sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const strip = await page.locator('[data-testid="tool-strip"] [data-tool]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tool')}|${e.getAttribute('aria-label') ?? ''}|${e.getAttribute('data-tip') ?? e.getAttribute('title') ?? ''}`));
  console.log('E1 strip', JSON.stringify(strip));
  const probs = await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}: ${p.message} | ${p.hint}`));
  console.log('E1 problems', JSON.stringify(probs));
  await page.locator('[data-tool="exit"]').hover();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/e1-01-exit-tool-hover.png` });
  await page.locator('[data-tool="start"]').click();
  await clickCell(page, 6, 8);
  await page.keyboard.press('x');
  console.log('E1 tool after x', await page.evaluate(() => (window as unknown as { sfm: { tool?: () => string } }).sfm.tool?.() ?? document.querySelector('[data-tool][aria-pressed="true"]')?.getAttribute('data-tool')));
  await page.screenshot({ path: `${SHOTS}/e1-02-exit-tool-options.png` });
  await clickCell(page, 12, 8);
  await clickCell(page, 12, 8); // click again on the same exit: selects, no second exit
  await clickCell(page, 18, 10);
  await clickCell(page, 6, 8); // on the player start
  console.log('E1 exits after clicks', JSON.stringify(await exits(page)));
  console.log('E1 things', JSON.stringify(await page.evaluate(() => window.sfm.things().map((t) => [t.type, t.x, t.y]))));
  await page.screenshot({ path: `${SHOTS}/e1-03-exits.png` });
  // move
  await dragCells(page, [12, 8], [15, 6]);
  console.log('E1 exits after drag', JSON.stringify(await exits(page)));
  // Del on selected exit
  await clickCell(page, 18, 10);
  console.log('E1 props title', await page.getByTestId('properties').locator('.panel-head h2').innerText());
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  console.log('E1 exits after Del', JSON.stringify(await exits(page)));
  await page.keyboard.press('Control+z');
  console.log('E1 exits after undo', JSON.stringify(await exits(page)));
  // X while typing in the map name
  const name = page.getByTestId('properties').getByRole('textbox').first();
  await page.keyboard.press('Escape');
  await page.getByTestId('map-canvas').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('v');
  const tb = page.getByTestId('properties').locator('input').first();
  console.log('E1 first text input', await tb.getAttribute('data-testid'), await tb.inputValue().catch(() => ''));
  await tb.click();
  await page.keyboard.type('xXx');
  console.log('E1 tool after typing x', await page.evaluate(() => document.querySelector('[data-tool][aria-pressed="true"]')?.getAttribute('data-tool')), await tb.inputValue().catch(() => ''));
  await page.keyboard.press('Escape');
  void name;
  // Ctrl+X cuts a selection and does not pick the exit tool
  await page.keyboard.press('v');
  await page.evaluate(() => window.sfm.select([{ x: 8, y: 8 }, { x: 9, y: 8 }]));
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Control+x');
  console.log('E1 after ctrl+x tool', await page.evaluate(() => document.querySelector('[data-tool][aria-pressed="true"]')?.getAttribute('data-tool')), JSON.stringify(await page.evaluate(() => [window.sfm.getCell(8, 8)?.kind, window.sfm.getCell(9, 8)?.kind])));
  await page.keyboard.press('Control+z');
  // an exit on the player start: does the game end at once?
  await page.evaluate(() => window.sfm.switchMap(window.sfm.getProject()!.levels[0].id));
  console.log('E1 problems with exit on start', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}: ${p.message}`))));
  await page.evaluate(() => window.sfm.play.start());
  await page.waitForTimeout(1500);
  console.log('E1 play-done visible at start', await page.getByTestId('play-done').isVisible().catch(() => false), JSON.stringify(await page.evaluate(() => { const s = window.sfm.play.state(); return s ? { x: s.x, y: s.y, finished: (s as unknown as { finished?: boolean }).finished } : null; })));
  await page.screenshot({ path: `${SHOTS}/e1-05-exit-on-start-play.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // exit on an opening, in a wall, outside
  await page.keyboard.press('x');
  await clickCell(page, 4, 8);
  await clickCell(page, 30, 30);
  console.log('E1 toasts', await page.getByTestId('toasts').innerText().catch(() => ''));
  // map check with exit unreachable: wall it off
  console.log('E1 problems end', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  // Shift+X, Alt+X: nothing odd
  await page.keyboard.press('v');
  await page.keyboard.press('Shift+X');
  console.log('E1 tool after Shift+X', await page.evaluate(() => document.querySelector('[data-tool][aria-pressed="true"]')?.getAttribute('data-tool')));
  // key list
  await page.keyboard.press('?');
  await page.waitForTimeout(300);
  const keyList = await page.locator('[role="dialog"]').innerText().catch(() => '');
  console.log('E1 key list mentions exit', /exit/i.test(keyList), keyList.split('\n').filter((l) => /exit|X\b/i.test(l)).slice(0, 6).join(' / '));
  await page.screenshot({ path: `${SHOTS}/e1-04-keylist.png` });
  await page.keyboard.press('Escape');
  // Fix it for no-exit on a fresh map
  await page.evaluate(() => {
    window.sfm.addMap('empty', 'Fixit');
    window.sfm.createRoom(4, 4, 12, 8);
    window.sfm.placePlayerStart(6, 6, 0);
  });
  const fix = page.getByRole('button', { name: /Fix it/ }).first();
  if (await fix.count()) {
    // Adapted (FXA): the Problems tab was already open with the Fix it button showing; clicking an open tab
    // folds the panel away (as in 0.9.0), which hid the button. Open it only when it is not open.
    const tab = page.getByTestId('bottom-tab-problems');
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click().catch(() => {});
    await fix.click();
    console.log('E1 exits after Fix it', JSON.stringify(await exits(page)));
  }
  console.log('E1 errors', JSON.stringify(errors));
});

test('E2 campaign: two maps in episode 1, one in episode 2; playtest and exported offline', async ({ page, browser }) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  const ids: Record<string, string> = {};
  ids.A = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Exit campaign', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
    return sfm.getProject()!.levels[0].id;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const startAndExit = async (exitX: number) => {
    await page.keyboard.press('p');
    await clickCell(page, 6, 8);
    await page.keyboard.press('x');
    await clickCell(page, exitX, 8);
  };
  await startAndExit(14);
  ids.A2 = await page.evaluate(() => {
    const id = window.sfm.addMap('empty', 'Map A2');
    window.sfm.createRoom(4, 4, 20, 10);
    window.sfm.setView({ zoom: 30, x: 20, y: 20 });
    return id;
  });
  await startAndExit(16);
  ids.B = await page.evaluate(() => {
    const id = window.sfm.addMap('empty', 'Map B');
    window.sfm.createRoom(4, 4, 20, 10);
    window.sfm.setView({ zoom: 30, x: 20, y: 20 });
    return id;
  });
  await startAndExit(18);
  const camp = await page.evaluate((ids) => {
    const sfm = window.sfm;
    const e1 = sfm.story.addEpisode('Episode One', [ids.A, ids.A2]);
    const e2 = sfm.story.addEpisode('Episode Two', [ids.B]);
    const c = sfm.story.addCampaign('Two chapters', [e1, e2]);
    sfm.switchMap(ids.A);
    return c;
  }, ids);
  console.log('E2 problems per map', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  await page.getByTestId('play-button').click();
  // Adapted (FXA): Play on an episode's first map shows the episode's title card first, on purpose (commit 4d468a8,
  // the Play button's tip says so); Begin goes past it.
  await expect(page.getByTestId('episode-card-title')).toHaveText('Episode One');
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  console.log('E2 at start', await page.evaluate(() => JSON.stringify(window.sfm.shell.position())));
  console.log('E2 A done', await walkToExit(page, 0), await page.getByTestId('play-done').innerText().catch(() => ''));
  await page.screenshot({ path: `${SHOTS}/e2-01-map-a-done.png` });
  await page.getByTestId('play-next').click();
  console.log('E2 to A2', JSON.stringify(await untilMap(page, ids.A2)));
  console.log('E2 A2 done', await walkToExit(page, 0), await page.getByTestId('play-done').innerText().catch(() => ''));
  await page.screenshot({ path: `${SHOTS}/e2-02-map-a2-done.png` });
  await page.getByTestId('play-next').click();
  console.log('E2 to B', JSON.stringify(await untilMap(page, ids.B)));
  console.log('E2 B done', await walkToExit(page, 0), await page.getByTestId('play-done').innerText().catch(() => ''));
  await page.screenshot({ path: `${SHOTS}/e2-03-the-end.png` });
  console.log('E2 next count at end', await page.getByTestId('play-next').count());
  await page.getByTestId('play-done-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();

  // Playtest starting from the middle map (A2): goes on to B
  await page.evaluate((id) => window.sfm.switchMap(id), ids.A2);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  console.log('E2b start pos', await page.evaluate(() => JSON.stringify(window.sfm.shell.position())));
  console.log('E2b A2 done', await walkToExit(page, 0), await page.getByTestId('play-done').innerText().catch(() => ''));
  await page.getByTestId('play-next').click();
  console.log('E2b to B', JSON.stringify(await untilMap(page, ids.B)));
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Export the campaign and play offline
  const out = resolve('.agents/critic4-editor/exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-target').selectOption(`campaign:${camp}`);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, `exit-campaign.html`);
  await download.saveAs(file);
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  console.log('X to A', JSON.stringify(await untilMap(game, ids.A)));
  console.log('X A done', await walkToExit(game, 0), await game.getByTestId('play-done').innerText().catch(() => ''));
  await game.getByTestId('play-next').click();
  console.log('X to A2', JSON.stringify(await untilMap(game, ids.A2)));
  console.log('X A2 done', await walkToExit(game, 0), await game.getByTestId('play-done').innerText().catch(() => ''));
  await game.getByTestId('play-next').click();
  console.log('X to B', JSON.stringify(await untilMap(game, ids.B)));
  console.log('X B done', await walkToExit(game, 0), await game.getByTestId('play-done').innerText().catch(() => ''));
  await game.screenshot({ path: `${SHOTS}/e2-04-exported-the-end.png` });
  console.log('X errors', JSON.stringify(gameErrors));
  await ctx.close();
  console.log('E2 errors', JSON.stringify(errors));
  void cellPoint;
});
