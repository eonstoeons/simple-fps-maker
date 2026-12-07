/**
 * Rows the acceptance tester logged while building Missions 02 and 03 of "THE SIGNAL BELOW":
 * - ACC-14: an event started by using a switch keeps its own "Show a message" (no "Nothing seems to happen" over it);
 * - ACC-11: "Change the darkness" to N% dark takes N% of the map's light away, in a lit room too (Playtest and export);
 * - ACC-12: an objective on a flag typed in capitals completes when the event turns the flag on;
 * - ACC-13: the death screen's buttons sit below the crosshair, wait a moment for clicks, and the save comes first;
 * - ACC-10: a door cut after the room was furnished moves the solid furniture in front of it aside, and Undo puts it back.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/acc-rows';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/acc-rows-${name}.png` });

/** A new project with one room (inside x 5..22, y 5..12), lit at `light`; start at 6,8 facing east, an exit at 20,8. */
async function room(page: Page, light = 75): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (light) => {
    const sfm = window.sfm;
    await sfm.newProject('Acceptance rows 2', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.selectRoom(10, 8);
    sfm.setLight(light);
    sfm.select([]);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
  }, light);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playing(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

/** The mean brightness (0-255) of the middle of the game's picture (no HUD), from a screenshot. */
async function brightness(page: Page): Promise<number> {
  await page.waitForTimeout(250);
  const b = (await page.getByTestId('play-view').boundingBox())!;
  const png = await page.screenshot({ clip: { x: b.x + b.width * 0.2, y: b.y + b.height * 0.15, width: b.width * 0.6, height: b.height * 0.45 } });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return sum / (d.length / 4);
  }, png.toString('base64'));
}

test('ACC-14: a switch whose use starts an event shows the event’s message; a switch that does nothing still says so', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  const lever = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(22, 7, 'switch', { angle: 0 });
    sfm.placeThing(22, 11, 'switch', { angle: 0 });
    const [lever] = sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'switch' && Math.floor(t.y) === 7);
    sfm.story.addEvent('Power', { kind: 'use', thing: lever.id }, [{ do: 'message', text: 'POWER RESTORED. ELEVATOR CONTROL ONLINE.' }]);
    return lever.id;
  });
  expect(lever).toBeTruthy();
  await page.getByTestId('play-button').click();
  await playing(page);
  const used = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(22.2, 7.5);
    p.face(0);
    p.use();
    return p.simulate({}, 0.2).story.fired;
  });
  expect(used.length).toBe(1);
  const msg = page.getByTestId('play-message');
  await expect(msg).toContainText('POWER RESTORED');
  await expect(msg).not.toContainText('Nothing seems to happen');
  await shot(page, 'acc14-event-message');
  // The other switch has no event, door or lift.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 4);
    p.teleport(22.2, 11.5);
    p.face(0);
    p.use();
  });
  await expect(msg).toContainText('The switch clicks. Nothing seems to happen.');
  expect(errors).toEqual([]);
});

/**
 * Darkness 0 → 60% → 0 (stepping into the far corners runs the events): the brightness of the same view at each, and
 * the game's own value.
 */
async function darkens(page: Page, where: string): Promise<void> {
  await playing(page);
  const at = async (corner: [number, number] | null) => {
    const s = await page.evaluate((corner) => {
      const p = window.sfm.play;
      p.holdTime(true);
      if (corner) {
        p.teleport(corner[0], corner[1]);
        p.simulate({}, 0.2);
      }
      p.teleport(8.5, 8.5);
      p.face(0);
      return p.simulate({}, 0.2).story.darkness;
    }, corner);
    return { darkness: s, light: await brightness(page) };
  };
  const before = await at(null);
  const dark = await at([21.5, 12.5]);
  const after = await at([21.5, 5.5]);
  console.log(`${where}: brightness ${before.light.toFixed(1)} (0% dark) → ${dark.light.toFixed(1)} (60% dark) → ${after.light.toFixed(1)} (0% again)`);
  expect(before.darkness).toBe(0);
  expect(dark.darkness).toBe(60);
  expect(after.darkness).toBe(0);
  expect(before.light, where).toBeGreaterThan(30);
  // 60% of the map's light gone: the picture is clearly darker (fog and the HUD aside), and comes back.
  expect(dark.light, where).toBeLessThan(before.light * 0.6);
  expect(Math.abs(after.light - before.light), where).toBeLessThan(3);
}

test('ACC-11: "Change the darkness" to 60% dark darkens a lit room, in Playtest and in the exported game', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await room(page, 75);
  await page.evaluate(() => {
    const floor = window.sfm.floors()[0].id;
    window.sfm.story.addEvent('Lights fail', { kind: 'enter', area: { floor, x: 21, y: 12, w: 2, h: 1 } }, [{ do: 'light', level: 60 }]);
    window.sfm.story.addEvent('Lights back', { kind: 'enter', area: { floor, x: 21, y: 5, w: 2, h: 1 } }, [{ do: 'light', level: 0 }]);
  });
  await page.getByTestId('play-button').click();
  await darkens(page, 'Playtest');
  await shot(page, 'acc11-playtest-dark');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'acc-rows');
  mkdirSync(out, { recursive: true });
  const file = resolve(out, `dark-${Date.now()}.html`);
  await download.saveAs(file);
  expect(errors).toEqual([]);

  const ctx = await browser.newContext({ viewport: page.viewportSize() ?? undefined });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await darkens(game, 'export');
  expect(gameErrors).toEqual([]);
  await ctx.close();
});

test('ACC-11: the event editor shows the darkness as "% dark", 0 being the map as built', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  const dlg = page.getByTestId('story-event-dialog');
  await expect(dlg).toBeVisible();
  await dlg.getByTestId('event-add-kind').selectOption('light');
  await dlg.getByTestId('event-add-action').click();
  const slider = dlg.locator('[data-testid^="event-action-"][data-testid$="-light"]');
  await expect(slider).toHaveValue('50');
  await expect(dlg).toContainText('50% dark');
  await slider.fill('0');
  await expect(dlg).toContainText('0% dark (the map as built)');
  await shot(page, 'acc11-event-dialog');
  expect(errors).toEqual([]);
});

test('ACC-12: an objective on a flag typed in capitals completes when an event turns the flag on', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await page.evaluate(() => window.sfm.story.addEvent('Terminal', { kind: 'time', seconds: 1 }, [{ do: 'flag', flag: 'signal_discovered', on: true }]));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('HUD').click();
  await page.getByTestId('gs-objective-add').click();
  await page.getByTestId('gs-objective-text-0').fill('Find out where the signal comes from');
  await page.getByTestId('gs-objective-goal-0').selectOption('flag');
  const flag = page.getByTestId('gs-objective-flag-0');
  await flag.fill('SIGNAL_DISCOVERED');
  // While typing it stays as typed; leaving the box stores it as flags are stored.
  expect(await page.evaluate(() => window.sfm.getLevel()!.story.objectives![0].flag)).toBe('SIGNAL_DISCOVERED');
  await flag.press('Tab');
  await expect(flag).toHaveValue('signal_discovered');
  // An objective stored in capitals (an older project, or a script) completes as well.
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.story.addObjective('The signal again', 'flag', { flag: 'Signal_Discovered' });
  });
  expect(await page.evaluate(() => window.sfm.getLevel()!.story.objectives!.map((o) => o.flag))).toEqual(['signal_discovered', 'signal_discovered']);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-button').click();
  await playing(page);
  const ids = await page.evaluate(() => window.sfm.getLevel()!.story.objectives!.map((o) => o.id));
  await expect(page.getByTestId(`play-objective-${ids[0]}`)).toHaveAttribute('data-done', 'no');
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.simulate({}, 1.5);
  });
  await expect(page.getByTestId(`play-objective-${ids[0]}`)).toHaveAttribute('data-done', 'yes');
  await shot(page, 'acc12-objective-done');
  expect(errors).toEqual([]);
});

test('ACC-13: the death screen waits a moment for clicks, its buttons sit below the crosshair, the save comes first', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await page.getByTestId('play-button').click();
  await playing(page);
  const view = (await page.getByTestId('play-view').boundingBox())!;
  const middle = view.y + view.height / 2;

  // No save: Restart is the only button, below the middle, and takes no click for a moment.
  await page.evaluate(() => window.sfm.play.damage(1000));
  const restart = page.getByTestId('play-dead-restart');
  await expect(restart).toBeVisible();
  await expect(restart).toBeDisabled();
  // A late click in the middle (where the crosshair is) does nothing.
  await page.mouse.click(view.x + view.width / 2, middle);
  expect((await page.evaluate(() => window.sfm.play.state()!)).dead).toBe(true);
  await expect(restart).toBeEnabled();
  const r = (await restart.boundingBox())!;
  expect(r.y, 'Restart starts well below the middle').toBeGreaterThan(middle + 40);
  await expect(restart).toHaveClass(/btn-primary/);
  await expect(page.getByTestId('play-dead')).toContainText('to restart');
  await shot(page, 'acc13-death-no-save');
  await restart.click();
  await expect(page.getByTestId('play-dead')).toHaveCount(0);

  // With a save: "Load your save" comes first and is the main button; Enter loads it too.
  const saved = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(12.5, 9.5);
    return p.simulate({}, 0.1);
  });
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('Game saved');
  await page.evaluate(() => {
    window.sfm.play.teleport(18.5, 6.5);
    window.sfm.play.damage(1000);
  });
  const load = page.getByTestId('play-dead-load');
  await expect(load).toBeVisible();
  await expect(load).toHaveClass(/btn-primary/);
  await expect(restart).not.toHaveClass(/btn-primary/);
  await expect(restart).toContainText('Restart the map');
  const order = await page
    .getByTestId('play-dead')
    .locator('button')
    .evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')));
  expect(order).toEqual(['play-dead-load', 'play-dead-restart']);
  expect((await load.boundingBox())!.y).toBeGreaterThan(middle + 40);
  await expect(page.getByTestId('play-dead')).toContainText('to load your save');
  await shot(page, 'acc13-death-with-save');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  const back = await page.evaluate(() => window.sfm.play.state()!);
  expect(back.dead).toBe(false);
  expect(Math.hypot(back.x - saved.x, back.y - saved.y)).toBeLessThan(0.3);
  expect(errors).toEqual([]);
});

test('ACC-10: a door cut after the room was furnished moves the solid chair in front of it aside; Undo puts it back', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const chair = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Door later', 'empty');
    // Two rooms sharing the wall x = 13 (inside x 5..12 and 14..21, y 5..10); a solid chair right where the door will go.
    sfm.createRoom(4, 4, 10, 8, { roomHeight: 32 });
    sfm.createRoom(13, 4, 10, 8, { roomHeight: 32 });
    sfm.placePlayerStart(6, 6, 0);
    sfm.placeThing(12, 7, 'decoration', { props: { art: 'deco_chair', solid: true } });
    sfm.placeThing(6, 10, 'decoration', { props: { art: 'deco_plant', solid: true } });
    return sfm.getLevel()!.floors[0].things.find((t) => t.props.art === 'deco_chair')!.id;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const where = (id: string) =>
    page.evaluate((id) => {
      const t = window.sfm.getLevel()!.floors[0].things.find((x) => x.id === id);
      return t ? `${Math.floor(t.x)},${Math.floor(t.y)}` : null;
    }, id);
  await page.locator('[data-tool="door"]').click();
  await clickCell(page, 13, 7);
  await expect.poll(() => page.evaluate(() => !!window.sfm.getCell(13, 7)?.door)).toBe(true);
  await expect(page.getByTestId('toasts')).toContainText('The office chair in front of the new way through moved aside');
  const moved = await where(chair);
  expect(moved).not.toBe('12,7');
  expect(moved).not.toBeNull();
  const [mx, my] = moved!.split(',').map(Number);
  expect(Math.abs(mx - 13) + Math.abs(my - 7)).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => /stand in the way/.test(p.message)))).toEqual([]);
  await shot(page, 'acc10-door-cut');
  // One undo: the door and the chair's move together.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => !!window.sfm.getCell(13, 7)?.door)).toBe(false);
  expect(await where(chair)).toBe('12,7');
  expect(errors).toEqual([]);
});
