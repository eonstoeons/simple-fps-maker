/**
 * Music made in the app, in the game: a tune plays as the map's music, its three layers
 * follow the action, stings mark the moments, and an exported game plays its tunes and
 * its title music without any sound files.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = resolve('test-results/music');
const audio = (page: Page) => page.evaluate(() => window.sfm.play.state()!.audio);

test('a made tune plays on the map, its layers follow the action, and stings mark the moments', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const spots = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Tune test', 'empty');
    sfm.createRoom(4, 4, 30, 10, { roomHeight: 16 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(31, 8, 'enemy_zombie', { angle: 0 });
    sfm.placeThing(9, 8, 'key_red');
    sfm.placeThing(7, 11, 'exit');
    return { key: [9.5, 8.5], exit: [7.5, 11.5] };
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // A built-in tune by its id: added to the project and set on the map in one undo step.
  expect(await page.evaluate(() => window.sfm.setMapMusic('hospital-ward'))).toBe(true);
  const tune = await page.evaluate(() => window.sfm.sounds()[0]);
  expect(tune.kind).toBe('music');
  expect(tune.recipe?.genre).toBe('horror');
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.music)).toBe(tune.id);
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate(() => [window.sfm.sounds().length, window.sfm.getLevel()!.environment.music])).toEqual([0, null]);
  await page.evaluate(() => window.sfm.redo());
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.music)).toBe(tune.id);

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  // Made when the map starts: the calm layer first, then the tension and fight layers.
  await expect.poll(() => audio(page).then((a) => [a.music, a.musicLayer, a.layersReady]), { timeout: 30_000 }).toEqual(['playing', 0, true]);

  const step = (s: number) => page.evaluate((s) => window.sfm.play.simulate({}, s).audio.musicLayer, s);
  // Hurt: the fight layer at once; calm again a step at a time once it has been quiet a while.
  await page.evaluate(() => window.sfm.play.damage(5));
  expect(await step(0.5)).toBe(2);
  expect(await step(11)).toBe(1);
  expect(await step(7)).toBe(0);
  // An enemy awake but far off: tension. Close by: the fight.
  await page.evaluate(() => window.sfm.play.wakeAll());
  expect(await step(0.5)).toBe(1);
  await page.evaluate(() => window.sfm.play.teleport(24.5, 8.5));
  expect(await step(0.5)).toBe(2);

  // Stings: the key, then the exit.
  await page.evaluate((k) => window.sfm.play.teleport(k[0], k[1]), spots.key);
  await step(0.3);
  expect((await audio(page)).stings).toContain('item');
  await page.evaluate((e) => window.sfm.play.teleport(e[0], e[1]), spots.exit);
  await step(0.5);
  expect(await page.evaluate(() => window.sfm.play.state()!.finished)).toBe(true);
  expect((await audio(page)).stings).toContain('victory');
  expect(errors).toEqual([]);
});

test('the script calls make tunes, variations and title music, and check what they are given', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Script tunes', 'starter-room');
    const lib = sfm.musicLibrary();
    const styles = sfm.musicStyles();
    const made = sfm.makeMusic({ genre: 'industrial', mood: 'dread', energy: 40, seed: 12, name: 'Pump room' });
    const again = sfm.makeMusic({ genre: 'industrial', mood: 'dread', energy: 40, seed: 12, name: 'Pump room' });
    const v1 = sfm.musicVariation(made, 1);
    const v2 = sfm.musicVariation('title-theme', 2);
    const title = sfm.setTitleMusic('title-theme');
    const errs: string[] = [];
    for (const f of [
      () => sfm.makeMusic({ genre: 'polka' as never }),
      () => sfm.makeMusic({ energy: 300 }),
      () => sfm.setMapMusic('hospital-wrd'),
      () => sfm.musicVariation('nothing-like-it'),
    ])
      try {
        f();
      } catch (e) {
        errs.push((e as Error).message);
      }
    const sounds = sfm.sounds();
    return {
      lib: lib.length,
      genres: styles.genres.length,
      moods: styles.moods.length,
      same: made === again,
      names: sounds.map((s) => s.name),
      madeRecipe: sounds.find((s) => s.id === made)!.recipe,
      variationsDiffer: sounds.find((s) => s.id === v1)!.recipe!.seed !== sounds.find((s) => s.id === made)!.recipe!.seed,
      v2Name: sounds.find((s) => s.id === v2)!.name,
      title,
      titleMusic: sfm.gameSettings().titleMusic,
      titleName: sounds.find((s) => s.id === sfm.gameSettings().titleMusic)?.name,
      errs,
    };
  });
  expect(r.lib).toBeGreaterThanOrEqual(30);
  expect([r.genres, r.moods]).toEqual([9, 10]);
  expect(r.same).toBe(true);
  expect(r.madeRecipe).toMatchObject({ genre: 'industrial', mood: 'dread', intensity: 0.4, seed: 12, name: 'Pump room' });
  expect(r.variationsDiffer).toBe(true);
  expect(r.v2Name).toMatch(/variation 2/);
  expect(r.title).toBe(true);
  expect(r.titleName).toBeTruthy();
  expect(r.names).toHaveLength(4);
  expect(r.errs).toHaveLength(4);
  expect(r.errs[0]).toMatch(/genre/);
  expect(r.errs[1]).toMatch(/energy must be from 0 to 100/);
  expect(r.errs[2]).toMatch(/hospital-ward/);
  expect(r.errs[3]).toMatch(/no tune/);
});

test('an exported game plays its made title music and map music, with no sound files', async ({ browser }) => {
  test.setTimeout(150_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  // Note every <audio> the page makes (the title screen's music is one).
  await ctx.addInitScript(() => {
    const A = window.Audio;
    const made: HTMLAudioElement[] = [];
    (window as unknown as { madeAudio: HTMLAudioElement[] }).madeAudio = made;
    window.Audio = function (src?: string) {
      const a = new A(src);
      made.push(a);
      return a;
    } as unknown as typeof Audio;
    window.Audio.prototype = A.prototype;
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const exit = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Tune export', 'starter-room');
    sfm.setMapMusic(sfm.makeMusic({ genre: 'scifi', mood: 'driving', energy: 70, seed: 7 }));
    sfm.setTitleMusic('title-theme');
    const start = sfm.getLevel()!.floors[0].things.find((t) => t.type === 'player_start')!;
    const [x, y] = [Math.floor(start.x), Math.floor(start.y)];
    const at = [
      [x + 2, y],
      [x - 2, y],
      [x, y + 2],
      [x, y - 2],
    ].find(([ex, ey]) => sfm.placeThing(ex, ey, 'exit'))!;
    return at;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  mkdirSync(OUT, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await expect(page.getByTestId('export-dialog')).not.toContainText('missing');
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Tune export.html');
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');

  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  // The title music: made into sound in the page, then played like a file.
  await expect
    .poll(() => game.evaluate(() => (window as unknown as { madeAudio: HTMLAudioElement[] }).madeAudio.filter((a) => a.src.startsWith('blob:')).length), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  await game.getByTestId('title-new').click();
  for (
    let i = 0;
    i < 6 &&
    (await game
      .getByTestId('story-next')
      .isVisible()
      .catch(() => false));
    i++
  )
    await game.getByTestId('story-next').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await expect.poll(() => audio(game).then((a) => [a.music, a.musicLayer >= 0, a.layersReady]), { timeout: 30_000 }).toEqual(['playing', true, true]);
  await game.evaluate((e) => {
    window.sfm.play.setCondition(200, 200);
    window.sfm.play.teleport(e[0] + 0.5, e[1] + 0.5);
    window.sfm.play.simulate({}, 0.5);
  }, exit);
  await expect.poll(() => audio(game).then((a) => a.stings)).toContain('victory');
  expect(errors).toEqual([]);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
