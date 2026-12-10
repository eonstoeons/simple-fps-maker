/**
 * The Music window: open it from the map's Atmosphere, browse and search the built-in
 * tunes, listen (Making… then playing, the same button stops), make a tune and use it
 * on the map, make another like it, set the title music, and undo the last change.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

async function start(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (n) => {
    await window.sfm.newProject(n, 'starter-room');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const mapMusic = (page: Page) =>
  page.evaluate(() => {
    const id = window.sfm.getLevel()!.environment.music;
    const a = window.sfm.getProject()!.assets.find((x) => x.id === id);
    return a ? { id: a.id, name: a.name, kind: a.kind, recipe: a.recipe ?? null } : null;
  });

const tunes = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .getProject()!
      .assets.filter((a) => a.kind === 'music' && a.recipe)
      .map((a) => ({ id: a.id, name: a.name, seed: a.recipe!.seed, mood: a.recipe!.mood, genre: a.recipe!.genre, intensity: a.recipe!.intensity })),
  );

test('Music window: browse, listen, make a tune, use it on the map and the title screen, undo', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Tunes');

  // Atmosphere → Music… opens the window.
  await page.getByTestId('prop-music-browse').click();
  const dialog = page.getByTestId('music-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('music-now-map')).toContainText('No music');

  // 40 built-in tunes, grouped by style, with each style's honest note (38, then Wild Country and First Hunters came
  // with the wildlife and dinosaur creatures; RR-2).
  const rows = dialog.locator('[data-testid^="music-tune-"]');
  await expect(rows).toHaveCount(40);
  await expect(page.getByTestId('music-tune-wild-country')).toBeVisible();
  await expect(page.getByTestId('music-tune-first-hunters')).toBeVisible();
  await expect(page.getByTestId('music-group-action')).toContainText('not a real band');
  await dialog.screenshot({ path: `${SHOTS}/music-library.png` });

  // The search looks at names, descriptions, tags, moods and styles.
  await page.getByTestId('music-search').fill('boss');
  const found = await rows.count();
  expect(found).toBeGreaterThan(0);
  expect(found).toBeLessThan(40);
  await expect(page.getByTestId('music-tune-boss-fight')).toBeVisible();
  await expect(page.getByTestId('music-tune-hospital-ward')).toHaveCount(0);
  await page.getByTestId('music-search').fill('sci-fi synth');
  await expect(page.getByTestId('music-tune-starfall')).toBeVisible();
  await expect(page.getByTestId('music-tune-the-crypt')).toHaveCount(0);
  await page.getByTestId('music-search').fill('zzzz');
  await expect(rows).toHaveCount(0);
  await expect(dialog).toContainText('No tune matches');
  await page.getByTestId('music-search').fill('');
  await expect(rows).toHaveCount(40);

  // Listen: Making… while the tune is made, then it plays; the same button stops it.
  const listen = page.getByTestId('music-listen-hospital-ward');
  await listen.click();
  await expect(listen).toHaveText(/Making…/);
  await expect(listen).toHaveText(/Stop/, { timeout: 20_000 });
  await listen.click();
  await expect(listen).toHaveText(/Listen/);

  // Make your own: mood, style (with its note), energy, a new tune, a name, use it on the map.
  await page.getByTestId('music-tabs').getByRole('radio', { name: 'Make your own' }).click();
  await expect(page.getByTestId('music-maker')).toBeVisible();
  await page.getByTestId('music-mood').selectOption('heroic');
  await page.getByTestId('music-genre').selectOption('scifi');
  await expect(page.getByTestId('music-genre-note')).toContainText('Synthesis is at home here');
  await page.getByTestId('music-energy').fill('70');
  await page.getByTestId('music-new').click();
  await page.getByTestId('music-name').fill('Space Hero');
  const makerListen = page.getByTestId('music-maker-listen');
  await makerListen.click();
  await expect(makerListen).toHaveText(/Stop/, { timeout: 20_000 });
  // Hearing another layer plays the same tune again, in that layer.
  await page.getByTestId('music-layer').getByRole('radio', { name: 'Fight' }).click();
  await expect(makerListen).toHaveText(/Making…|Stop/);
  await expect(makerListen).toHaveText(/Stop/, { timeout: 20_000 });
  await dialog.screenshot({ path: `${SHOTS}/music-maker.png` });

  const before = (await tunes(page)).length;
  await page.getByTestId('music-maker-use').click();
  // Changing nothing else, the button says it is on the map now.
  await expect(page.getByTestId('music-maker-use')).toContainText('On this map');
  await expect(page.getByTestId('music-note')).toContainText('"Space Hero" now plays on this map');
  await expect(makerListen).toHaveText(/Stop/);
  const hero = await mapMusic(page);
  expect(hero).not.toBeNull();
  expect(hero!.kind).toBe('music');
  expect(hero!.name).toBe('Space Hero');
  expect(hero!.recipe).toMatchObject({ mood: 'heroic', genre: 'scifi', intensity: 0.7 });
  expect((await tunes(page)).length).toBe(before + 1);
  await expect(page.getByTestId('prop-music')).toHaveValue(hero!.id);
  await expect(page.getByTestId('prop-music').locator('option:checked')).toHaveText('Space Hero');
  await expect(page.getByTestId('music-now-map')).toContainText('Space Hero');
  // Adding the tune and using it was one undo step.
  expect(await page.evaluate(() => window.sfm.history().undo.at(-1))).toBe('Music: Space Hero');

  // Another like this: the same style, a new tune, kept in My files.
  await page.getByTestId('music-variation').click();
  await expect(page.getByTestId('music-name')).toHaveValue('Space Hero (variation 1)');
  await expect(makerListen).toHaveText(/Listen/); // the old tune stopped
  await page.getByTestId('music-maker-keep').click();
  await expect(page.getByTestId('music-maker-keep')).toContainText('In your files');
  const kept = (await tunes(page)).find((t) => t.name === 'Space Hero (variation 1)');
  expect(kept).toBeDefined();
  expect(kept).toMatchObject({ mood: 'heroic', genre: 'scifi', intensity: 0.7 });
  expect(kept!.seed).not.toBe((await tunes(page)).find((t) => t.name === 'Space Hero')!.seed);
  await page.getByTestId('music-variation').click();
  await expect(page.getByTestId('music-name')).toHaveValue('Space Hero (variation 2)');

  // Another like a built-in tune, then use it for the title screen.
  await page.getByTestId('music-tabs').getByRole('radio', { name: 'Built-in tunes' }).click();
  await page.getByTestId('music-like-boss-fight').click();
  await expect(page.getByTestId('music-maker')).toBeVisible();
  await expect(page.getByTestId('music-name')).toHaveValue('The Gatekeeper (variation 1)');
  await expect(page.getByTestId('music-mood')).toHaveValue('frantic');
  await expect(page.getByTestId('music-genre')).toHaveValue('action');
  await page.getByTestId('music-maker-title').click();
  const title = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return p.assets.find((a) => a.id === p.settings.titleMusic) ?? null;
  });
  expect(title?.name).toBe('The Gatekeeper (variation 1)');
  expect(title?.recipe?.genre).toBe('action');
  await expect(page.getByTestId('music-now-title')).toContainText('The Gatekeeper (variation 1)');

  // One undo takes the last change back: no title music, and that tune is gone again.
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.titleMusic ?? null)).toBeNull();
  expect((await tunes(page)).some((t) => t.name === 'The Gatekeeper (variation 1)')).toBe(false);
  await expect(page.getByTestId('music-now-title')).toContainText('No music');
  expect((await mapMusic(page))!.id).toBe(hero!.id);

  // A built-in tune on the map.
  await page.getByTestId('music-tabs').getByRole('radio', { name: 'Built-in tunes' }).click();
  await page.getByTestId('music-use-hospital-ward').click();
  await expect(page.getByTestId('music-use-hospital-ward')).toContainText('On this map');
  const ward = await mapMusic(page);
  expect(ward?.name).toBe('Ward 13');
  expect(ward?.recipe?.seed).toBe(1301);

  // Closing the window stops any tune being heard.
  await page.getByTestId('music-listen-the-crypt').click();
  await expect(page.getByTestId('music-listen-the-crypt')).toHaveText(/Making…|Stop/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('prop-music-play')).toHaveAttribute('aria-label', 'Listen');
  await expect(page.getByTestId('prop-music').locator('option:checked')).toHaveText('Ward 13');
  expect(errors).toEqual([]);
});

test('Music window: My files and Find a command open it; made tunes say so in My files; it fits a small window', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Tunes 2');
  // A made tune in My files: "Made in the app", no broken length and no download.
  await page.getByTestId('prop-music-browse').click();
  await page.getByTestId('music-use-title-theme').click();
  await page.keyboard.press('Escape');
  const tune = (await mapMusic(page))!;
  await openTab(page, 'library');
  const row = page.getByTestId(`sound-${tune.id}`);
  await expect(row).toContainText('Made in the app');
  await expect(row).toContainText('used 1×');
  await expect(page.getByTestId(`sound-download-${tune.id}`)).toHaveCount(0);
  await page.getByTestId(`sound-play-${tune.id}`).click();
  await expect(page.getByTestId(`sound-play-${tune.id}`)).toHaveAttribute('aria-label', 'Stop');
  await page.getByTestId(`sound-play-${tune.id}`).click();

  // Make music in My files.
  await page.getByTestId('lib-make-music').click();
  await expect(page.getByTestId('music-dialog')).toBeVisible();
  await expect(page.getByTestId('music-now-map')).toContainText('Title Screen');
  await page.getByTestId('music-done').click();
  await expect(page.getByTestId('music-dialog')).toBeHidden();

  // Find a command (Ctrl+K): "music".
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill('music');
  await expect(page.getByTestId('command-list')).toContainText('Music: listen to and make tunes');
  await page.getByTestId('command-list').getByText('Music: listen to and make tunes').click();
  await expect(page.getByTestId('music-dialog')).toBeVisible();

  // A small window: everything still fits and can be reached.
  await page.setViewportSize({ width: 1280, height: 720 });
  const box = (await page.getByTestId('music-dialog').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(720);
  await expect(page.getByTestId('music-done')).toBeInViewport();
  await page.getByTestId('music-dialog').screenshot({ path: `${SHOTS}/music-library-720.png` });
  await page.getByTestId('music-tabs').getByRole('radio', { name: 'Make your own' }).click();
  await page.getByTestId('music-more').click();
  await expect(page.getByTestId('music-speed')).toBeVisible();
  await page.getByTestId('music-dialog').screenshot({ path: `${SHOTS}/music-maker-720.png` });
  await expect(page.getByTestId('music-maker-keep')).toBeVisible();
  expect(errors).toEqual([]);
});
