/**
 * Weapon feel (src/project/feel.ts), used through the windows and played in the browser:
 * - Game settings → Weapons: the "Shots kick the view" switch (stored only when off, one undo step), a weapon's
 *   "Feel…" (its kind's feel shown, a change kept as a change only, undone, put back "as it comes"), and
 *   "Try it in a test range" (the real game on a range of its own; the project's maps untouched).
 * - In the game: a shot kicks the view and it settles before the next; held fire climbs and stays bounded; the same
 *   shots give the same kicks; the switch off keeps the view still; a pump shotgun throws its shell on the worked
 *   action, a revolver keeps its cases for the reload; no page errors while the weapon pictures tilt and spring.
 * - The Weapon Studio's Feel tab: a change saved with the design and played; "Try it in a test range".
 * - Exported: a changed feel and the view-kick switch play in the exported page, offline.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab } from './helpers';

const FILES = resolve('test-results/weapon-feel');

const sim = (page: Page, seconds: number, controls: Record<string, unknown> = {}) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);

async function starter(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    localStorage.setItem('sfm.play.touch', 'off');
    await window.sfm.newProject(name, 'starter-room');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function weaponsTab(page: Page): Promise<void> {
  await page.getByTestId('open-game-settings').click();
  await expect(page.getByTestId('game-settings')).toBeVisible();
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Weapons' }).click();
}

/** Fire `id` once (switched to and up first); the view's kick right after, and `wait` seconds later (its next shot). */
async function oneShot(page: Page, id: string, wait = 0.6) {
  return page.evaluate(
    ([id, wait]) => {
      const p = window.sfm.play;
      p.give(id as never);
      p.simulate({ weapon: id as never }, 1);
      const shots = p.state()!.shots;
      p.simulate({ fire: true }, 1 / 60);
      const fired = p.state()!.shots - shots;
      const peak = Math.max(...[0, 1, 2, 3, 4].map(() => p.simulate({}, 1 / 60).recoil.up));
      const later = p.simulate({}, wait).recoil.up;
      return { fired, peak, later };
    },
    [id, wait] as const,
  );
}

test('Game settings → Weapons: the view-kick switch and a weapon’s feel, changed, undone, reset and tried in a test range', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await starter(page, 'Feel settings');
  const levels = await page.evaluate(() => window.sfm.getProject()!.levels.length);
  await weaponsTab(page);

  // The switch: on as every game comes; off is stored, one undo step.
  const kick = page.getByTestId('gs-view-kick');
  await expect(kick).toBeChecked();
  expect(await page.evaluate(() => 'viewKick' in window.sfm.getProject()!.settings)).toBe(false);
  expect(await page.evaluate(() => window.sfm.gameSettings().viewKick)).toBe(true);
  await kick.uncheck({ force: true });
  expect(await page.evaluate(() => window.sfm.gameSettings().viewKick)).toBe(false);
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => 'viewKick' in window.sfm.getProject()!.settings)).toBe(false);
  await expect(kick).toBeChecked();

  // The shotgun's feel: a pump's (shell on the worked action), with its kick traced.
  await page.getByTestId('gs-weapon-shotgun-feel').click();
  const ed = page.getByTestId('gs-feel-shotgun-editor');
  await expect(ed).toBeVisible();
  await expect(page.getByTestId('gs-feel-shotgun-editor-casing-kind')).toHaveValue('shell');
  await expect(page.getByTestId('gs-feel-shotgun-editor-casing-when')).toHaveValue('cycle');
  const peak0 = Number(await page.getByTestId('gs-feel-shotgun-editor-trace').getAttribute('data-peak'));
  expect(peak0).toBeGreaterThan(0);
  // Archery numbers are not offered for a gun; the advanced ones come with "More settings".
  await expect(page.getByTestId('gs-feel-shotgun-editor-bow')).toHaveCount(0);
  await expect(page.getByTestId('gs-feel-shotgun-editor-recoil-damping')).toHaveCount(0);
  await page.getByTestId('gs-feel-shotgun-editor-more').check({ force: true });
  await expect(page.getByTestId('gs-feel-shotgun-editor-recoil-damping')).toBeVisible();
  mkdirSync(FILES, { recursive: true });
  await page.getByTestId('gs-feel-shotgun').screenshot({ path: join(FILES, 'gs-feel.png') });

  // A stronger muzzle rise: stored as that change only, traced higher.
  const up = page.getByTestId('gs-feel-shotgun-editor-recoil-up').locator('input');
  await up.fill('8');
  await up.press('Enter');
  expect(await page.evaluate(() => window.sfm.gameSettings().weapons.shotgun.feel)).toEqual({ recoil: { up: 8 } });
  await expect.poll(async () => Number(await page.getByTestId('gs-feel-shotgun-editor-trace').getAttribute('data-peak'))).toBeGreaterThan(peak0);
  // Throws nothing: kept; undone, the shell is back.
  await page.getByTestId('gs-feel-shotgun-editor-casing-kind').selectOption('none');
  expect(await page.evaluate(() => window.sfm.gameSettings().weapons.shotgun.feel)).toEqual({ recoil: { up: 8 }, casing: { kind: 'none' } });
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.gameSettings().weapons.shotgun.feel)).toEqual({ recoil: { up: 8 } });
  // As it comes: nothing stored.
  await page.getByTestId('gs-feel-shotgun-editor-reset').click();
  expect(await page.evaluate(() => 'feel' in window.sfm.gameSettings().weapons.shotgun)).toBe(false);
  // A bow's feel offers drawing and release, and no cases.
  await page.getByTestId('gs-weapons-show').selectOption('all');
  await page.getByTestId('gs-weapons-search').fill('longbow');
  const bow = await page.locator('[data-testid$="-feel"][data-testid^="gs-weapon-"]').first().getAttribute('data-testid');
  if (bow) {
    await page.getByTestId(bow).click();
    const id = bow.replace(/^gs-weapon-/, '').replace(/-feel$/, '');
    await expect(page.getByTestId(`gs-feel-${id}-editor-bow`)).toBeVisible();
    await expect(page.getByTestId(`gs-feel-${id}-editor-casing`)).toHaveCount(0);
  }
  await page.getByTestId('gs-weapons-search').fill('');

  // Try it: the real game on a range of its own, the shotgun in hand; the project's maps are not changed.
  // (Its feel is still open.)
  await expect(page.getByTestId('gs-weapon-shotgun-feel')).toHaveAttribute('aria-expanded', 'true');
  await page.getByTestId('gs-feel-shotgun-try').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const s = await sim(page, 1);
  expect(s.weapon).toBe('shotgun');
  expect(s.enemies.length).toBeGreaterThanOrEqual(3);
  // A pump: the shell comes out as the action is worked, not with the shot.
  const before = s.fx.made.shell ?? 0;
  const shot = await sim(page, 1 / 60, { fire: true });
  expect(shot.fx.made.shell ?? 0).toBe(before);
  expect((await sim(page, 0.5)).fx.made.shell ?? 0).toBe(before + 1);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(levels);
  expect(errors).toEqual([]);
});

test('in the game: shots kick the view and it settles, held fire climbs and stays bounded, the same every time; the switch off keeps it still', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await starter(page, 'Feel play');
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Every kind of gun kicks, and settles before its next shot.
  for (const id of ['pistol', 'magnum', 'shotgun', 'double', 'rifle', 'sniper', 'plasma']) {
    // By its next shot (a sniper rifle fires every 1.3 s).
    const k = await oneShot(page, id, id === 'sniper' ? 1.2 : 0.6);
    expect(k.fired, id).toBe(1);
    expect(k.peak, id).toBeGreaterThan(0.05);
    expect(k.peak, id).toBeLessThan(8);
    expect(k.later, id).toBeLessThan(0.02);
  }

  // Held fire: the climb stays bounded and settles after; the same game gives the same kicks (a new game, the same
  // shots: the variation is seeded by the shots fired, never by chance).
  const hold = () =>
    page.evaluate(() => {
      const p = window.sfm.play;
      p.give('rifle' as never);
      p.simulate({ weapon: 'rifle' as never }, 1.5);
      const ups: number[] = [];
      for (let i = 0; i < 60; i++) ups.push(Math.round(p.simulate({ fire: true }, 1 / 60).recoil.up * 1000) / 1000);
      const after = p.simulate({}, 1.5).recoil.up;
      return { ups, after };
    });
  const a = await hold();
  expect(Math.max(...a.ups)).toBeGreaterThan(0.2);
  expect(Math.max(...a.ups)).toBeLessThan(4);
  expect(a.after).toBeLessThan(0.02);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  for (const id of ['pistol', 'magnum', 'shotgun', 'double', 'rifle', 'sniper', 'plasma']) await oneShot(page, id, id === 'sniper' ? 1.2 : 0.6);
  const b = await hold();
  expect(b.ups).toEqual(a.ups);

  // A revolver keeps its cases until the reload.
  const rev = await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('magnum' as never);
    p.simulate({ weapon: 'magnum' as never }, 1);
    const c0 = p.state()!.fx.made.casing ?? 0;
    p.simulate({ fire: true }, 1 / 60);
    const c1 = p.simulate({}, 0.8).fx.made.casing ?? 0;
    return { c0, c1 };
  });
  expect(rev.c1).toBe(rev.c0);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();

  // The game's switch off: the view and the aim stay still (the weapon picture still kicks).
  await page.evaluate(() => window.sfm.setGameSettings({ viewKick: false }));
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const still = await oneShot(page, 'shotgun');
  expect(still.fired).toBe(1);
  expect(still.peak).toBe(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  expect(errors).toEqual([]);
});

test('Weapon Studio: the Feel tab, kept with the design and played; tried in a test range', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await starter(page, 'Feel studio');
  await openTab(page, 'library');
  await page.getByTestId('lib-weapon-studio').click();
  await expect(page.getByTestId('weapon-studio')).toBeVisible();
  await page.getByTestId('wst-kind').selectOption('assault-rifle');
  await page.getByTestId('wst-create-kind').click();
  await page.getByTestId('wst-tabs').getByRole('radio', { name: 'Feel' }).click();
  await expect(page.getByTestId('wst-feel-editor')).toBeVisible();
  // An assault rifle climbs when fire is held: the climb is offered.
  await expect(page.getByTestId('wst-feel-editor-recoil-climb')).toBeVisible();
  mkdirSync(FILES, { recursive: true });
  await page.getByTestId('weapon-studio').screenshot({ path: join(FILES, 'studio-feel.png') });
  // Muzzle rise is the design's recoil number (also on the Numbers tab); weight goes with the design's feel.
  const up = page.getByTestId('wst-feel-editor-recoil-up').locator('input');
  await up.fill('3');
  await up.press('Enter');
  const w = page.getByTestId('wst-feel-editor-handling-weight').locator('input');
  await w.fill('150');
  await w.press('Enter');
  await expect(page.getByTestId('wst-try')).toBeDisabled();
  await page.getByTestId('wst-save').click();
  const d = await page.evaluate(() => window.sfm.getProject()!.weapons![0]);
  expect(d.stats.recoil).toBe(3);
  expect(d.feel).toEqual({ handling: { weight: 150 } });
  await page.getByTestId('wst-tabs').getByRole('radio', { name: 'Numbers' }).click();
  await expect(page.getByTestId('wst-stat-recoil').locator('input')).toHaveValue('3');
  await page.getByTestId('wst-tabs').getByRole('radio', { name: 'Feel' }).click();
  await expect(page.getByTestId('wst-try')).toBeEnabled();
  await page.getByTestId('wst-try').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const s = await sim(page, 1);
  expect(s.weapon).toBe(d.id);
  const k = await sim(page, 1 / 60, { fire: true });
  expect(k.shots).toBeGreaterThan(0);
  expect((await sim(page, 2 / 60, { fire: true })).recoil.up).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Export the open project and start it in a page of its own, offline; the page (its errors collected) and its browser context. */
async function exported(page: Page, browser: Browser, name: string) {
  const out = await page.evaluate(async () => {
    const r = await window.sfm.exportGame();
    return r ? { base64: r.base64 } : { error: window.sfm.lastError() };
  });
  if (!('base64' in out) || !out.base64) throw new Error(`export failed: ${JSON.stringify(out)}`);
  mkdirSync(FILES, { recursive: true });
  const file = join(FILES, `${name}.html`);
  writeFileSync(file, Buffer.from(out.base64, 'base64'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.getByTestId('title-new').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => game.evaluate(() => !!window.sfm.play.state()), { timeout: 20_000 }).toBe(true);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  return { game, ctx, errors };
}

test('exported: a weapon’s changed feel and the view-kick switch travel with the game and play in the exported page, offline', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await starter(page, 'Feel export');
  // The shotgun throws its shell with the shot (as it comes: as the pump is worked) and kicks harder.
  await page.evaluate(() => window.sfm.setGameSettings({ weapons: { shotgun: { feel: { recoil: { up: 8 }, casing: { when: 'shot' } } } } }));
  const a = await exported(page, browser, 'weapon-feel-game');
  const shot = await a.game.evaluate(() => {
    const p = window.sfm.play;
    p.give('shotgun' as never);
    p.simulate({ weapon: 'shotgun' as never }, 1);
    const shell = p.state()!.fx.made.shell ?? 0;
    const s = p.simulate({ fire: true }, 1 / 60);
    const peak = Math.max(...[0, 1, 2, 3, 4].map(() => p.simulate({}, 1 / 60).recoil.up));
    return { shells: (s.fx.made.shell ?? 0) - shell, peak };
  });
  expect(shot.shells).toBe(1);
  expect(shot.peak).toBeGreaterThan(1);
  const pistol = await oneShot(a.game, 'pistol');
  expect(pistol.fired).toBe(1);
  expect(pistol.peak).toBeGreaterThan(0.05);
  expect(pistol.later).toBeLessThan(0.02);
  await a.ctx.close();
  expect(a.errors).toEqual([]);

  // The game's switch off travels too: the view stays still in the exported page.
  await page.evaluate(() => window.sfm.setGameSettings({ viewKick: false }));
  const b = await exported(page, browser, 'weapon-feel-still');
  const still = await oneShot(b.game, 'shotgun');
  expect(still.fired).toBe(1);
  expect(still.peak).toBe(0);
  await b.ctx.close();
  expect(b.errors).toEqual([]);
  expect(errors).toEqual([]);
});
