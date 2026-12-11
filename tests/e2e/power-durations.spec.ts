/**
 * PWR (owner spec, 2026-12-11), through the real app: how long power-ups last. The Power-ups section's five durations
 * (30 s by default, a saved other number shown as Custom, kept after a save and reload), what they do in play (timed
 * ones wear off on time, the round ends with the map, the entire game comes along to the next map, a placed
 * power-up's own duration wins, a quick save keeps them), and the generators' Power-ups option (off by default; on
 * shows the five durations with 30 s chosen).
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });
type S = NonNullable<Awaited<ReturnType<typeof state>>>;
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const power = (s: S, id: string) => s.powers.find((p) => p.id === id);
const go = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      window.sfm.play.teleport(x, y);
      return window.sfm.play.simulate({}, 0.05);
    },
    [x, y] as const,
  );

/** An empty project with one long room: inside is x 5…22, y 5…12; the start at (6, 8). */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible();
  await page.evaluate(async (name) => {
    await window.sfm.newProject(name, 'empty');
    window.sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    window.sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('the Power-ups section: five durations, 30 seconds by default, Custom for another number, kept after a reload', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Durations');
  await page.evaluate(() => window.sfm.setGameSettings({ powerups: { goggles: { seconds: 120 } } }));
  await openTab(page, 'powerups');
  await page.getByTestId('powerups-settings').click();
  await expect(page.getByTestId('gs-powerups')).toBeVisible();
  const speed = page.getByTestId('gs-power-speed-lasts');
  await expect(speed).toHaveValue('30');
  await expect(speed.locator('option')).toHaveText(['15 s', '30 s', '60 s', 'Until the end of the round', 'Entire game / campaign']);
  // Every timed one starts at 30 s; the instant ones have no duration.
  for (const id of ['invuln', 'berserk', 'damage', 'suit', 'invis']) await expect(page.getByTestId(`gs-power-${id}-lasts`)).toHaveValue('30');
  await expect(page.getByTestId('gs-power-mega-lasts')).toHaveCount(0);
  // A saved other number: Custom, with its seconds to change.
  await expect(page.getByTestId('gs-power-goggles-lasts')).toHaveValue('custom');
  await expect(page.getByTestId('gs-power-goggles-seconds')).toBeVisible();
  await speed.selectOption('game');
  await page.getByTestId('gs-power-invuln-lasts').selectOption('15');
  await page.getByTestId('gs-power-damage-lasts').selectOption('round');
  await page.getByTestId('gs-power-goggles-lasts').selectOption('60');
  await expect(page.getByTestId('gs-power-goggles-seconds')).toHaveCount(0);
  const read = () =>
    page.evaluate(() => {
      const p = window.sfm.gameSettings().powerups;
      return { speed: p.speed.lasts, invuln: [p.invuln.seconds, p.invuln.lasts], damage: p.damage.lasts, goggles: [p.goggles.seconds, p.goggles.lasts] };
    });
  const want = { speed: 'game', invuln: [15, undefined], damage: 'round', goggles: [60, undefined] };
  expect(await read()).toEqual(want);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  expect(await read()).toEqual(want);
  expect(errors).toEqual([]);
});

test('in play: timed ones wear off on time, the round and the entire game last, a placed one’s own duration wins, a quick save keeps them', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Durations in play');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setGameSettings({ powerups: { speed: { seconds: 15 }, damage: { lasts: 'round' }, berserk: { lasts: 'game' } } });
    sfm.placeThing(8, 6, 'power_speed');
    sfm.placeThing(10, 6, 'power_damage');
    sfm.placeThing(12, 6, 'power_berserk');
    const g = sfm.placeThing(14, 6, 'power_goggles')!;
    sfm.setThingProps(g, { lasts: '60' });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await go(page, 8.5, 6.5);
  await go(page, 10.5, 6.5);
  await go(page, 12.5, 6.5);
  let s = await go(page, 14.5, 6.5);
  expect(power(s, 'speed')?.left).toBeCloseTo(14.85, 0);
  expect(power(s, 'damage')).toMatchObject({ left: null, lasts: 'round' });
  expect(power(s, 'berserk')).toMatchObject({ left: null, lasts: 'game' });
  // Its own 60 s, not the game settings' 30 s.
  expect(power(s, 'goggles')?.left).toBeGreaterThan(59);
  await expect(page.getByTestId('play-power-damage')).toBeVisible();
  // A quick save keeps which last the round and which the game.
  expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(true);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 15.2));
  expect(power(s, 'speed'), 'speed boots wore off at 15 s').toBeUndefined();
  expect(power(s, 'goggles')).toBeDefined();
  s = await page.evaluate(() => window.sfm.play.simulate({}, 45));
  expect(power(s, 'goggles'), 'the goggles wore off at 60 s').toBeUndefined();
  expect(power(s, 'damage')).toMatchObject({ left: null, lasts: 'round' });
  expect(power(s, 'berserk')).toMatchObject({ left: null, lasts: 'game' });
  s = (await page.evaluate(() => window.sfm.play.quickLoad()))!;
  expect(power(s, 'speed')?.left).toBeGreaterThan(14);
  expect(power(s, 'damage')).toMatchObject({ left: null, lasts: 'round' });
  expect(power(s, 'berserk')).toMatchObject({ left: null, lasts: 'game' });
  expect(errors).toEqual([]);
});

/** Two maps: on the first a speed power-up for the entire game and a damage boost for the round, and an exit. */
async function twoMaps(page: Page, name: string): Promise<void> {
  await arena(page, name);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const a = sfm.placeThing(8, 6, 'power_speed')!;
    sfm.setThingProps(a, { lasts: 'game' });
    const b = sfm.placeThing(10, 6, 'power_damage')!;
    sfm.setThingProps(b, { lasts: 'round' });
    sfm.placeThing(20, 10, 'exit');
    sfm.addMap('empty', 'Second');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  });
}

/** From the title screen: take both power-ups on the first map, leave by the exit, and say what works on the second. */
async function acrossMaps(page: Page): Promise<void> {
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 20_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await go(page, 8.5, 6.5);
  let s = await go(page, 10.5, 6.5);
  expect(power(s, 'speed')).toMatchObject({ left: null, lasts: 'game' });
  expect(power(s, 'damage')).toMatchObject({ left: null, lasts: 'round' });
  const first = await page.evaluate(() => window.sfm.shell.position()?.levelId);
  await page.evaluate(() => {
    window.sfm.play.holdTime(false);
    window.sfm.play.teleport(20.5, 10.5);
  });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('play-next').click();
  await expect.poll(() => page.evaluate(() => window.sfm.shell.position()?.levelId), { timeout: 20_000 }).not.toBe(first);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 20_000 }).toBeGreaterThan(2);
  s = await state(page);
  expect(power(s, 'speed'), 'the entire game: still working on the next map').toMatchObject({ left: null, lasts: 'game' });
  expect(power(s, 'damage'), 'the round: ended with the map').toBeUndefined();
}

test('the entire game comes along to the next map; the round ends with the map', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await twoMaps(page, 'Durations across maps');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await acrossMaps(page);
  expect(errors).toEqual([]);
});

test('in a web export opened with no network: the same', async ({ browser }) => {
  test.setTimeout(400_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  // Exporting reads the app's script again; Chrome's disk cache can fail to keep it (as story-goto does).
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await twoMaps(page, 'Exported durations');
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'power-durations-exports');
  mkdirSync(out, { recursive: true });
  const file = resolve(out, `durations-${Date.now()}.html`);
  await download.saveAs(file);
  await ctx.close();
  const off = await browser.newContext();
  await off.setOffline(true);
  const game = await off.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await acrossMaps(game);
  expect(errors).toEqual([]);
  await off.close();
});

test('the map and campaign generators: Power-ups off by default; on shows the five durations, 30 s chosen', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Generator power-ups', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await expect(page.getByTestId('gen-powerups')).not.toBeChecked();
  await expect(page.getByTestId('gen-powerups-lasts')).toHaveCount(0);
  await page.getByTestId('gen-powerups').check({ force: true });
  await expect(seg(page, 'gen-powerups-lasts', '30 s')).toHaveAttribute('aria-checked', 'true');
  // Turned on while the first map was still being made (it is made as the screen opens): still on once it is made
  // (before, the finished map's options undid a choice made meanwhile).
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-powerups')).toBeChecked();
  await expect(page.getByTestId('gen-powerups-lasts').locator('button[role="radio"]')).toHaveText(['15 s', '30 s', '60 s', 'Until the end of the round', 'Entire game / campaign']);
  await seg(page, 'gen-powerups-lasts', 'Entire game').click();
  await expect(seg(page, 'gen-powerups-lasts', 'Entire game')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('gen-powerups').uncheck({ force: true });
  await expect(page.getByTestId('gen-powerups-lasts')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  await expect(page.getByTestId('cg-powerups')).not.toBeChecked();
  await page.getByTestId('cg-powerups').check({ force: true });
  await expect(seg(page, 'cg-powerups-lasts', '30 s')).toHaveAttribute('aria-checked', 'true');
  await seg(page, 'cg-powerups-lasts', '60 s').click();
  await expect(seg(page, 'cg-powerups-lasts', '60 s')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  // A generated map with the option on (the same option the dialogs set): its power-ups carry their duration.
  const r = await page.evaluate(() => {
    const m = window.sfm.generateMap({ mode: 'campaign', theme: 'military', size: 'small', code: 'PWR-0001', music: false, powerups: '60' });
    const things = window.sfm.getLevel()!.floors.flatMap((f) => f.things);
    return { ok: !!m?.ok, placed: (m?.powerups ?? []).length, lasts: things.filter((t) => t.type.startsWith('power_') && t.props.lasts).map((t) => t.props.lasts) };
  });
  expect(r.ok).toBe(true);
  expect(r.placed).toBeGreaterThanOrEqual(1);
  expect(r.lasts.length).toBe(r.placed);
  expect(new Set(r.lasts)).toEqual(new Set(['60']));
  expect(errors).toEqual([]);
});
