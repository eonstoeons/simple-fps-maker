/**
 * The weapon sound, explosion and reload polish (owner, 2026-12-10) in an exported game, offline: a shot, a
 * fitted reload, a weapon switch cutting a reload short, a library weapon whose sound was changed (the
 * self-loading combat shotgun now plays the auto-shotgun sound) and a rocket's sized explosion all play from
 * the file alone, with no errors.
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'tidy', 'pw-files');

test('an exported game plays the polished shots, reloads and explosions offline', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Sound polish', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(12, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    // A library weapon in the map, so the exported game keeps it.
    sfm.placeThing(14, 10, 'weapon_combat_shotgun');
    await sfm.save();
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'sound-polish.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  expect(errors).toEqual([]);

  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  const audio = () => game.evaluate(() => window.sfm.play.state()!.audio);
  expect((await audio()).on).toBe(true);

  // A shot, then a reload fitted to the pump-action shotgun (shells, then the pump), played to its end.
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.give('shotgun');
    p.simulate({ weapon: 'shotgun' }, 0.4);
    p.fire(0.05);
    p.simulate({}, 1);
    p.simulate({ reload: true }, 0.05);
    p.simulate({}, 2.5);
  });
  let a = await audio();
  expect(a.recent).toContain('shotgun');
  expect(a.recent).toContain('reload');

  // A reload cut short by a weapon switch.
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.fire(0.05);
    p.simulate({}, 1);
    p.simulate({ reload: true }, 0.05);
    p.simulate({ weapon: 'pistol' }, 0.5);
  });
  a = await audio();
  expect(a.recent.slice(-3)).toContain('switch');

  // The self-loading combat shotgun: the auto-shotgun sound (no pump after every shot).
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.give('combat_shotgun' as never);
    p.simulate({ weapon: 'combat_shotgun' as never }, 0.4);
    p.fire(0.05);
    p.simulate({}, 0.5);
  });
  a = await audio();
  expect(a.shots).toContain('auto-shotgun');

  // A rocket into the far wall: its explosion, sized by its blast.
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.give('rocket');
    p.simulate({ weapon: 'rocket' }, 0.4);
    p.fire(0.05);
    p.simulate({}, 3);
  });
  a = await audio();
  expect(a.recent).toContain('explosion');
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
