/**
 * The Weapon Studio, used through its window: describe a full-auto gun, read what was understood, add it; make its
 * pictures with the built-in weapon maker (added to the library, nothing replaced) and make only its reload again;
 * place it on the map with "Place on the map"; play it (holding fire keeps shooting at its own rate, the game shows
 * the weapon's own pictures); switch it to semi-automatic (one shot a press); save and open again; export the game and
 * play the weapon in the exported page, offline.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clickCell, collectErrors, openTab } from './helpers';

const FILES = resolve('test-results/weapon-studio');

async function openStudio(page: Page) {
  await openTab(page, 'library');
  await page.getByTestId('lib-weapon-studio').click();
  await expect(page.getByTestId('weapon-studio')).toBeVisible();
}

/** Hold fire for `hold` seconds with the weapon in hand; the shots fired and what the game showed. */
async function fire(page: Page, id: string, hold: number) {
  return page.evaluate(
    ({ id, hold }) => {
      const p = window.sfm.play;
      p.give(id as never);
      // Switch to it and let it come up.
      p.simulate({ weapon: id as never }, 0.8);
      const before = p.state()!.shots;
      const s = p.simulate({ fire: true }, hold);
      const frame = s.viewFrame;
      const loaded = s.viewFrameLoaded;
      const held = s.shots - before;
      p.simulate({}, 0.4);
      // Press again after letting go.
      const again = p.simulate({ fire: true }, 0.1).shots - before;
      p.simulate({}, 0.3);
      return { weapon: s.weapon, held, again, frame, loaded };
    },
    { id, hold },
  );
}

test('Weapon Studio: describe a full-auto gun, make its pictures, place and fire it; semi-automatic; saved, reopened and exported', async ({ page, browser }) => {
  test.setTimeout(300_000);
  mkdirSync(FILES, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    await window.sfm.newProject('Weapon studio test', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openStudio(page);

  // Describe it; read; add.
  await page.getByTestId('wst-describe').fill('A black tactical submachine gun, full auto, 12 shots a second, 30 round magazine');
  await page.getByTestId('wst-read').click();
  // A submachine gun is full auto already: the reading says so whether the words or the kind decided it.
  await expect(page.getByTestId('wst-understood-firing')).toContainText('full auto (holding fire keeps shooting), 12 shots a second');
  await expect(page.getByTestId('wst-understood-changes')).toContainText('magazine');
  // A pistol is semi-automatic until the words make it full auto: then it is listed as a change.
  await page.getByTestId('wst-describe').fill('a full auto pistol');
  await page.getByTestId('wst-read').click();
  await expect(page.getByTestId('wst-understood-changes')).toContainText('full auto');
  await expect(page.getByTestId('wst-understood-firing')).toContainText('full auto');
  await page.getByTestId('wst-describe').fill('A black tactical submachine gun, full auto, 12 shots a second, 30 round magazine');
  await page.getByTestId('wst-read').click();
  await expect(page.getByTestId('wst-understood-firing')).toContainText('12 shots a second');
  await page.getByTestId('wst-create').click();
  await expect(page.getByTestId('wst-numbers')).toBeVisible();
  await expect(page.getByTestId('wst-firemode').getByRole('radio', { name: 'Full auto' })).toHaveAttribute('aria-checked', 'true');
  const made = await page.evaluate(() => window.sfm.getProject()!.weapons!.map((w) => ({ id: w.id, category: w.category, stats: w.stats, words: w.look.words })));
  expect(made).toHaveLength(1);
  const id = made[0].id;
  expect(id).toMatch(/^ws_/);
  expect(made[0].category).toBe('smg');
  expect(made[0].stats.fireMode).toBe('auto');
  expect(made[0].stats.shotsPerSecond).toBe(12);
  expect(made[0].stats.magazine).toBe(30);

  // The balance lab: tried in the real game, five targets, and the project untouched by it.
  const projectBefore = await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.weapons));
  await page.getByTestId('wst-tabs').getByRole('radio', { name: 'Balance lab' }).click();
  await page.getByTestId('wst-lab-run').click();
  await expect(page.getByTestId('wst-lab-results')).toBeVisible();
  for (const t of ['near', 'mid', 'far', 'moving', 'armored']) await expect(page.getByTestId(`wst-lab-${t}`)).toBeVisible();
  const mid = await page.getByTestId('wst-lab-mid').locator('td').allInnerTexts();
  expect(Number(mid[1])).toBeGreaterThan(30); // 12 a second, 30 a magazine: more than one magazine in 8 s
  expect(Number(mid[3])).toBeGreaterThan(0);
  expect(await page.evaluate(() => JSON.stringify(window.sfm.getProject()!.weapons))).toBe(projectBefore);
  await expect(page.getByTestId('wst-lab-stale')).toHaveCount(0);

  // Its pictures: a new sprite sheet and pickup in the library.
  const assetsBefore = await page.evaluate(() => window.sfm.getProject()!.assets.length);
  await page.getByTestId('wst-tabs').getByRole('radio', { name: 'Look' }).click();
  await page.getByTestId('wst-make-art').click();
  await expect(page.getByTestId('wst-message')).toContainText('nothing was replaced', { timeout: 60_000 });
  await expect(page.getByTestId('wst-preview').locator('img').first()).toBeVisible();
  const art1 = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const w = p.weapons![0];
    const sheet = p.assets.find((a) => a.id === w.look.sheet);
    return { sheet: w.look.sheet, pickup: w.look.pickup, anims: sheet?.sheet?.animations.map((a) => `${a.name}:${a.frames.length}`) ?? [], assets: p.assets.length };
  });
  expect(art1.sheet).toBeTruthy();
  expect(art1.pickup).toBeTruthy();
  expect(art1.assets).toBe(assetsBefore + 2);
  expect(art1.anims.map((a) => a.split(':')[0])).toEqual(['idle', 'fire', 'reload', 'reloadempty', 'aim', 'aimfire']);

  // Only the reload again: a new sheet, the old one still in the library.
  await page.getByTestId('wst-again-reload').click();
  await expect(page.getByTestId('wst-message')).toContainText('only reload made again', { timeout: 60_000 });
  const art2 = await page.evaluate((old) => {
    const p = window.sfm.getProject()!;
    return { sheet: p.weapons![0].look.sheet, oldKept: p.assets.some((a) => a.id === old), assets: p.assets.length };
  }, art1.sheet);
  expect(art2.sheet).not.toBe(art1.sheet);
  expect(art2.oldKept).toBe(true);
  expect(art2.assets).toBe(art1.assets + 1);

  // Place it on the map with the window's button.
  await page.getByTestId('wst-place').click();
  await expect(page.getByTestId('weapon-studio')).toBeHidden();
  const start = await page.evaluate(() => {
    const t = window.sfm.getLevel()!.floors[0].things.find((x) => x.type === 'player_start')!;
    return { x: Math.floor(t.x), y: Math.floor(t.y) };
  });
  await clickCell(page, start.x + 1, start.y);
  await expect.poll(() => page.evaluate((type) => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === type).length, `weapon_${id}`)).toBe(1);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error').map((p) => p.message))).toEqual([]);

  // Play: full auto keeps shooting while fire is held, at its own rate; the game draws its own pictures.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const auto = await fire(page, id, 1);
  expect(auto.weapon).toBe(id);
  expect(auto.held).toBeGreaterThanOrEqual(10);
  expect(auto.held).toBeLessThanOrEqual(14);
  expect(auto.frame).toMatch(new RegExp(`^${id}/`));
  expect(auto.loaded).toBe(true);
  await page.evaluate(() => window.sfm.play.stop());

  // Semi-automatic: one shot a press, however long fire is held.
  await openStudio(page);
  await page.getByTestId('wst-firemode').getByRole('radio', { name: 'Semi-automatic' }).click();
  await page.getByTestId('wst-save').click();
  await expect(page.getByTestId('wst-message')).toContainText('Saved');
  expect(await page.evaluate(() => window.sfm.getProject()!.weapons![0].stats.fireMode)).toBe('semi');
  await page.getByTestId('wst-close').click();
  await expect(page.getByTestId('weapon-studio')).toBeHidden();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const semi = await fire(page, id, 1);
  expect(semi.held).toBe(1);
  expect(semi.again).toBe(2);
  await page.evaluate(() => window.sfm.play.stop());

  // Saved and opened again: the weapon, its pictures and the placed one are all there.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const pid = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  // The app may open the last project again by itself; open it if not.
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.sfm?.getProject === 'function')).toBe(true);
  if ((await page.evaluate(() => window.sfm.getProject()?.id ?? null)) !== pid) await page.evaluate(async (p) => window.sfm.openProject(p), pid);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()?.id)).toBe(pid);
  const kept = await page.evaluate((type) => {
    const p = window.sfm.getProject()!;
    const w = p.weapons?.[0];
    return {
      id: w?.id,
      fireMode: w?.stats.fireMode,
      sheet: !!w && p.assets.some((a) => a.id === w.look.sheet),
      placed: window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === type).length,
    };
  }, `weapon_${id}`);
  expect(kept).toEqual({ id, fireMode: 'semi', sheet: true, placed: 1 });

  // Exported: the weapon plays in the exported page, offline, with its own pictures.
  const out = await page.evaluate(async () => {
    const r = await window.sfm.exportGame();
    return r ? { base64: r.base64, bytes: r.bytes } : { error: window.sfm.lastError() };
  });
  if (!('base64' in out) || !out.base64) throw new Error(`export failed: ${JSON.stringify(out)}`);
  const file = join(FILES, 'weapon-studio-game.html');
  writeFileSync(file, Buffer.from(out.base64, 'base64'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.getByTestId('title-new').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => game.evaluate(() => !!window.sfm.play.state()), { timeout: 20_000 }).toBe(true);
  const exported = await fire(game, id, 1);
  expect(exported.weapon).toBe(id);
  expect(exported.held).toBe(1);
  expect(exported.frame).toMatch(new RegExp(`^${id}/`));
  expect(exported.loaded).toBe(true);
  await ctx.close();
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
});
