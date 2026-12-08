/**
 * CKGEN, through the real UI: the Checkpoint button on the tool strip (beside Player Start, key K), checkpoints numbered
 * by the player's path as the map is edited (Block 7: placed backwards, they still read 1, 2, 3 from the start), a typed
 * number switches the map to "Numbers as you set them" with a one-click way back, the checkpoint buttons (Place
 * checkpoints for me, Renumber, Check, Fix), and the checkpoint behavior choice (Blocks 5 and 6) in the Checkpoint tool,
 * Game settings and the map generator, kept through save and reload.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? '.agents/ckgen/shots';
mkdirSync(SHOTS, { recursive: true });

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

/** The checkpoints on the map: "x,y" → number. */
const numbers = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      window.sfm
        .getLevel()!
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type === 'checkpoint')
        .map((t) => [`${Math.floor(t.x)},${Math.floor(t.y)}`, t.props.order]),
    ),
  );

const respawn = (page: Page) => page.evaluate(() => window.sfm.getProject()!.settings.checkpointRespawn ?? 'normal');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('the Checkpoint tool: placed backwards, numbered by the path; a typed number, then back to the path', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Checkpoint path', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(26, 12, 'exit');
    sfm.select([]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // The button on the tool strip picks the Place Object tool with Checkpoint, and shows the checkpoint options.
  const tool = page.getByTestId('tool-checkpoint');
  await expect(tool).toHaveAttribute('data-key', 'K');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-tool="thing"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('cp-place-for-me').first()).toBeVisible();
  await expect(page.getByTestId('tool-checkpoint-respawn')).toBeVisible();

  // Placed from the exit end back to the start: the numbers follow the way from the start.
  for (const [x, y] of [
    [22, 8],
    [16, 8],
    [10, 8],
  ] as const)
    await clickCell(page, x, y);
  await expect.poll(() => numbers(page), { timeout: 5_000 }).toEqual({ '10,8': 1, '16,8': 2, '22,8': 3 });
  await expect(page.getByTestId('prop-checkpoint-name')).toHaveText('Checkpoint 1');
  await expect(page.getByTestId('map-cp-order')).toHaveCount(0);
  await page.keyboard.press('0');
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/path-1-2-3.png` });

  // One undo takes the last checkpoint away (the renumbering is not a step of its own).
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => numbers(page)).toEqual({ '16,8': 1, '22,8': 2 });
  await page.keyboard.press('Control+y');
  await expect.poll(() => numbers(page)).toEqual({ '10,8': 1, '16,8': 2, '22,8': 3 });

  // A number typed in Properties: the map keeps the numbers as set, and says so.
  await page.locator('[data-tool="select"]').click();
  await clickCell(page, 22, 8);
  await expect(page.getByTestId('prop-checkpoint-name')).toHaveText('Checkpoint 3');
  const order = page.getByTestId('prop-checkpoint-order').locator('input');
  await order.fill('1');
  await order.press('Enter');
  await expect.poll(() => numbers(page)).toEqual({ '22,8': 1, '10,8': 2, '16,8': 3 });
  await expect(page.getByTestId('cp-order-manual').first()).toBeVisible();
  await page.waitForTimeout(800);
  expect(await numbers(page), 'typed numbers are not renumbered').toEqual({ '22,8': 1, '10,8': 2, '16,8': 3 });
  expect(await page.evaluate(() => window.sfm.getLevel()!.checkpointNumbers)).toBe('manual');

  // One click: numbered by the player's path again.
  await page.getByTestId('cp-order-by-path').first().click();
  await expect.poll(() => numbers(page)).toEqual({ '10,8': 1, '16,8': 2, '22,8': 3 });
  expect(await page.evaluate(() => window.sfm.getLevel()!.checkpointNumbers ?? null)).toBe(null);

  // Check checkpoint order: says what it found, on screen.
  await page.getByTestId('cp-check').first().click();
  await expect(page.getByTestId('toasts')).toContainText(/checkpoint/i);
  expect(errors).toEqual([]);
});

test('Place checkpoints for me, then the checkpoint behavior in the tool and Game settings, kept after reload', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Checkpoint helper', 'empty');
    // A long hall (inside x 3..44 on the 48-cell map): start at the west end, the exit at the east end.
    sfm.createRoom(2, 4, 44, 8, { roomHeight: 32 });
    sfm.placePlayerStart(4, 8, 0);
    sfm.placeThing(43, 8, 'exit');
    sfm.select([]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('tool-checkpoint').click();
  await page.getByTestId('cp-place-density').first().selectOption('many');
  await page.getByTestId('cp-place-for-me').first().click();
  await expect(page.getByTestId('toasts')).toContainText(/Placed \d+ checkpoint/);
  const placed = await numbers(page);
  const ns = Object.values(placed).sort();
  expect(ns.length).toBeGreaterThan(0);
  expect(ns).toEqual(ns.map((_, i) => i + 1));
  // In path order: further east is a higher number.
  const xs = Object.entries(placed)
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map(([k]) => Number(k.split(',')[0]));
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
  // One undo takes them all away.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => numbers(page)).toEqual({});
  await page.keyboard.press('Control+y');
  await expect.poll(() => numbers(page)).toEqual(placed);

  // The behavior: Normal for a new project; changed in the Checkpoint tool, seen in Game settings.
  expect(await respawn(page)).toBe('normal');
  await page.getByTestId('tool-checkpoint').click();
  await page.getByTestId('tool-checkpoint-respawn').selectOption('persistent');
  expect(await respawn(page)).toBe('persistent');
  await page.getByTestId('open-game-settings').click();
  await expect(seg(page, 'gs-checkpoint-respawn', 'Persistent World Respawn')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gs-checkpoint-respawn-note')).toContainText(
    'Defeated enemies, opened doors, collected items, and completed objectives remain preserved.',
  );
  await seg(page, 'gs-checkpoint-respawn', 'Normal Checkpoints').click();
  expect(await respawn(page)).toBe('normal');
  await seg(page, 'gs-checkpoint-respawn', 'Persistent World Respawn').click();
  await page.getByTestId('game-settings-done').click();
  // Switching kept the checkpoints as they were.
  expect(await numbers(page)).toEqual(placed);

  // Saved and reloaded: still Persistent World Respawn, the same checkpoints.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  expect(await respawn(page)).toBe('persistent');
  expect(await numbers(page)).toEqual(placed);
  expect(errors).toEqual([]);
});

test('the map generator: checkpoint density and behavior; hidden for versus modes; the kept map has checkpoints', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Checkpoint generator', 'empty');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await seg(page, 'gen-mode', 'Campaign').click();
  // Medium: a small map can be too tight for any safe spot (it then says so in its notes and has none).
  await seg(page, 'gen-size', 'Medium').click();
  await page.getByTestId('gen-more').click();
  await expect(seg(page, 'gen-checkpoint-respawn', 'Normal Checkpoints')).toHaveAttribute('aria-checked', 'true');
  await seg(page, 'gen-checkpoint-respawn', 'Persistent World Respawn').click();
  await expect(page.getByTestId('gen-checkpoint-respawn-note')).not.toContainText('Co-op');
  await seg(page, 'gen-mode', 'Co-op').click();
  await expect(page.getByTestId('gen-checkpoint-respawn-note')).toContainText('Co-op always keeps the world.');
  await seg(page, 'gen-mode', /^Deathmatch$/).click();
  await expect(page.getByTestId('gen-checkpoint-respawn')).toHaveCount(0);
  await expect(page.getByTestId('gen-checkpoints')).toHaveCount(0);
  await seg(page, 'gen-mode', 'Campaign').click();
  await seg(page, 'gen-checkpoints', 'Many').click();
  await expect(seg(page, 'gen-checkpoint-respawn', 'Persistent World Respawn')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('generate-dialog').screenshot({ path: `${SHOTS}/generator-checkpoints.png` });
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-keep')).toBeEnabled();
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  const n = await page.evaluate(
    () =>
      window.sfm
        .getLevel()!
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type === 'checkpoint').length,
  );
  expect(n, 'checkpoints on the kept map').toBeGreaterThan(0);
  expect(await respawn(page)).toBe('persistent');
  const check = await page.evaluate(() => window.sfm.checkCheckpoints());
  expect(check?.failed ?? [], 'the kept map passes the checkpoint check').toEqual([]);
  expect(errors).toEqual([]);
});

test('the campaign generator and the game pack: checkpoints and behavior, Normal for every new one, co-op says it keeps the world', async ({ page }) => {
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Checkpoint campaign', 'empty');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');

  // Campaign generator: density and behavior, Normal by default.
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  await expect(seg(page, 'cg-checkpoints', 'Normal')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'cg-checkpoint-respawn', 'Normal Checkpoints')).toHaveAttribute('aria-checked', 'true');
  await seg(page, 'cg-checkpoint-respawn', 'Persistent World Respawn').click();
  await expect(page.getByTestId('cg-checkpoint-respawn-note')).toContainText('remain preserved');
  await seg(page, 'cg-checkpoints', 'Many').click();
  await expect(seg(page, 'cg-checkpoints', 'Many')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('campaign-gen-dialog').screenshot({ path: `${SHOTS}/campaign-checkpoints.png` });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0);
  // Not built: the project is still Normal, and opening it again starts at Normal (never carried over).
  expect(await respawn(page)).toBe('normal');
  await page.getByTestId('generate-campaign').click();
  await expect(seg(page, 'cg-checkpoint-respawn', 'Normal Checkpoints')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // Game pack: the same choice under the campaign, with the co-op note when co-op is on.
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-dialog')).toBeVisible();
  const camp = page.getByTestId('pack-campaign');
  if (!(await camp.isChecked())) await camp.locator('xpath=..').click();
  await expect(seg(page, 'pack-checkpoint-respawn', 'Normal Checkpoints')).toHaveAttribute('aria-checked', 'true');
  const coop = page.getByTestId('pack-coop');
  if (!(await coop.isChecked())) await coop.locator('xpath=..').click();
  await expect(page.getByTestId('pack-checkpoint-respawn-note')).toContainText('Co-op always keeps the world.');
  await expect(page.getByTestId('pack-checkpoints')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pack-dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});
