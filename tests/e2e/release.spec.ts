/**
 * Releases (spec 1, §11.6 and §11.7), through the editor as the owner uses it:
 * - the representative project (Campaign 1: Episode 1 with two maps, Episode 2 with one; a Horde map; two Arena maps)
 *   exported in full and opened offline on its own: every map plays (campaign progression; Horde, Deathmatch and Team
 *   with bots);
 * - an "itch demo" preset (Campaign 1, first map only) saved in Export, kept through save and reopen, exported: only that
 *   is in the file, nothing refers to what was left out, every file it needs is there, and only the modes with maps are
 *   offered;
 * - Import from Another Project between two projects with overlapping names and shared file names: nothing is
 *   overwritten, clashes become "(Imported)", references and pictures work, it saves, reopens and exports.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Project } from '../../src/project/types';
import { readZip } from '../../src/project/zip';
import { backupBase64, representativeGame } from '../fixtures/release-project';
import { collectErrors, openTab } from './helpers';

/** The project and files inside an exported game. */
async function inside(file: string): Promise<{ project: Project; text: string; files: string[] }> {
  const html = readFileSync(file, 'latin1');
  const m = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html);
  expect(m, 'the game data is inside the page').toBeTruthy();
  const zip = await readZip(new Uint8Array(Buffer.from(m![1], 'base64')));
  const text = new TextDecoder().decode(zip.get('project.json')!);
  return { project: JSON.parse(text) as Project, text, files: [...zip.keys()].filter((k) => k.startsWith('assets/')).map((k) => k.slice(7)) };
}

/**
 * Open an exported game in the editor as a project (Open → Import): it reads with nothing to repair, so nothing in it
 * refers to anything that is not in it. (The app's own reader runs in the page.)
 */
async function readsClean(page: Page, file: string): Promise<void> {
  const id = await page.evaluate((b) => window.sfm.importBackup(b), readFileSync(file).toString('base64'));
  expect(id).toBeTruthy();
  await expect(page.getByTestId('editor')).toBeVisible();
  // A project that needed repairs opens with a note that lists them.
  await page.waitForTimeout(300);
  await expect(page.getByText('Imported with repairs')).toHaveCount(0);
}

async function openEditorWith(page: Page, base64: string): Promise<string> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const id = await page.evaluate((b) => window.sfm.importBackup(b), base64);
  expect(id).toBeTruthy();
  await expect(page.getByTestId('editor')).toBeVisible();
  return id!;
}

async function exportHtml(page: Page, path: string): Promise<string> {
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  await download.saveAs(path);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  return path;
}

/** Close the page and open the app again (it may open the last project by itself), then that project. */
async function reopen(page: Page, id: string): Promise<void> {
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if ((await page.evaluate(() => window.sfm.getProject()?.id ?? null)) !== id) await page.evaluate((x) => window.sfm.openProject(x), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.id)).toBe(id);
}

/** The exported game in a browser with no network; every request that is not the file itself is recorded. */
async function openGame(browser: Browser, file: string): Promise<{ game: Page; errors: string[]; requests: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, requests, close: () => ctx.close() };
}

/** Past story slides and episode cards until a map plays. */
async function untilPlaying(game: Page, levelId?: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const sc = await game.evaluate(() => window.sfm.shell.screen());
    // The buttons a player presses; story slides are skipped (a story over the map too).
    if (sc === 'episode-done') await game.getByTestId('episode-done-go').click();
    else if (sc === 'card') await game.getByTestId('episode-card-go').click();
    else if (sc !== 'play') await game.evaluate(() => window.sfm.shell.skipStory());
    else if (await game.evaluate(() => window.sfm.shell.skipStory())) {
      // a story over the map, skipped
    } else if (await game.getByTestId('play-next').isVisible())
      await game.getByTestId('play-next').click(); // the map's score, then on
    else {
      const at = await game.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
      if ((!levelId || at === levelId) && (await game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return;
    }
    await game.waitForTimeout(300);
  }
  throw new Error(`Not playing ${levelId ?? 'a map'}: ${await game.evaluate(() => window.sfm.shell.screen())}`);
}

/** Walk onto the exit (cell 29, 23 in the fixture's maps). */
async function takeExit(game: Page): Promise<void> {
  await game.evaluate(() => {
    const p = window.sfm.play;
    // The guard's greeting (a dialogue when the map starts) is read to its end first.
    for (let i = 0; i < 20; i++) {
      if (p.dialogue()) p.dialogueNext();
      else p.simulate({}, 0.1);
    }
    p.teleport(28.5, 23.5);
    p.face(0);
    p.simulate({ forward: 1 }, 0.6);
  });
}

/** The title screen's button for a mode (Deathmatch and Team are both under Multiplayer). */
const TITLE_BUTTON: Record<string, string> = { coop: 'title-coop', horde: 'title-horde', deathmatch: 'title-multiplayer', team: 'title-multiplayer' };

/** The title screen offers these modes (Campaign is New game / Start). */
async function titleOffers(game: Page): Promise<string[]> {
  const out: string[] = [];
  for (const [mode, id] of [
    ['campaign', 'title-new'],
    ['coop', 'title-coop'],
    ['horde', 'title-horde'],
    ['versus', 'title-multiplayer'],
  ])
    if (await game.getByTestId(id).isVisible()) out.push(mode);
  return out;
}

/** The maps the open multiplayer screen offers. */
const mapCards = (game: Page) =>
  game
    .getByTestId('mp-map')
    .getByRole('radio')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

/** Play a multiplayer mode with bots on a map, from the title screen. */
async function playWithBots(game: Page, mode: string, mapName: string): Promise<void> {
  await game.getByTestId(TITLE_BUTTON[mode]).click();
  await game.getByTestId('mp-bots-menu').click();
  const pick = game.getByTestId(`mp-mode-${mode}`);
  if (await pick.isVisible()) await pick.click();
  const card = game.getByTestId('mp-map').getByRole('radio', { name: mapName });
  await card.click();
  await expect(card).toHaveAttribute('aria-checked', 'true');
  await game.getByTestId('mp-start-bots').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  expect(await game.evaluate(() => window.sfm.play.match()?.mode)).toBe(mode);
}

test('11.6: full export and an itch demo preset, each opened offline on its own', async ({ browser }) => {
  test.setTimeout(420_000);
  const rep = representativeGame();
  const ids: Record<string, string> = Object.fromEntries(rep.ids.maps.map((id, i) => [['Gate', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two'][i], id]));
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await openEditorWith(page, await backupBase64(rep));

  // Export: the summary counts each map once, and each type it has.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  const row = (id: string) => page.getByTestId(`export-summary-${id}`).locator('td').last();
  const summary = async () =>
    Object.fromEntries(
      await Promise.all(
        ['campaigns', 'episodes', 'campaign-maps', 'coop-maps', 'horde-maps', 'deathmatch-maps', 'team-maps', 'unique-maps', 'assets'].map(
          async (k) => [k, Number(await row(k).textContent())] as const,
        ),
      ),
    );
  expect(await summary()).toEqual({
    campaigns: 1,
    episodes: 2,
    'campaign-maps': 3,
    'coop-maps': 3,
    'horde-maps': 1,
    'deathmatch-maps': 2,
    'team-maps': 2,
    'unique-maps': 6,
    assets: 7,
  });
  await expect(page.getByTestId('export-include-choice')).toHaveValue('all');
  await page.screenshot({ path: test.info().outputPath('01-export-everything.png') });
  // One click: everything.
  const full = await exportHtml(page, test.info().outputPath('Release Test.html'));

  // Choose What to Include: Campaign 1, first map only; saved as the "itch demo" preset.
  await page.getByTestId('export-choose').click();
  await expect(page.getByTestId('export-include-tree')).toBeVisible();
  await page.getByTestId(`export-pick-${rep.ids.campaign}`).check();
  await page.getByTestId(`export-pick-${ids.Gate}`).check();
  await expect(row('unique-maps')).toHaveText('1');
  expect(await summary()).toEqual({
    campaigns: 1,
    episodes: 1,
    'campaign-maps': 1,
    'coop-maps': 1,
    'horde-maps': 0,
    'deathmatch-maps': 0,
    'team-maps': 0,
    'unique-maps': 1,
    assets: 4,
  });
  await page.getByTestId('export-preset-name').fill('itch demo');
  await page.getByTestId('export-preset-save').click();
  await expect(page.getByTestId('export-include-choice').locator('option:checked')).toHaveText('Preset: itch demo');
  await page.screenshot({ path: test.info().outputPath('02-itch-demo-preset.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-dialog')).toBeHidden();

  // Saved with the project: still there after closing and opening it again.
  const projectId = await page.evaluate(() => window.sfm.getProject()!.id);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await reopen(page, projectId);
  const presets = await page.evaluate(() => window.sfm.exportPreset.list());
  expect(presets.map((p) => [p.name, p.campaigns, p.maps, p.includes.maps, p.problems])).toEqual([['itch demo', [rep.ids.campaign], [ids.Gate], ['Gate'], []]]);

  // Export with the preset: the window starts on Everything; the preset is one choice away.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-include-choice')).toHaveValue('all');
  await page.getByTestId('export-include-choice').selectOption({ label: 'Preset: itch demo' });
  await expect(row('unique-maps')).toHaveText('1');
  await expect(page.getByTestId('export-problems')).not.toContainText('deleted');
  const demo = await exportHtml(page, test.info().outputPath('Release Test (itch demo).html'));
  await page.keyboard.press('Escape');
  // Both files open again as projects with nothing to repair.
  await page.locator('[data-tip="Open another project"]').click();
  await readsClean(page, full);
  await page.locator('[data-tip="Open another project"]').click();
  await readsClean(page, demo);
  expect(errors).toEqual([]);
  await ctx.close();

  // What is inside each file.
  const f = await inside(full);
  expect(f.project.levels.map((l) => l.name)).toEqual(['Gate', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two']);
  expect(f.files.length).toBe(7);
  expect(f.project.settings.export.presets).toBeUndefined();
  const d = await inside(demo);
  expect(d.project.levels.map((l) => l.name)).toEqual(['Gate']);
  expect(d.project.episodes.map((e) => [e.name, e.levels])).toEqual([['Episode 1', [ids.Gate]]]);
  expect(d.project.campaigns.map((c) => c.name)).toEqual(['Campaign 1']);
  expect(d.project.assets.map((a) => a.name).sort()).toEqual(['bell.wav', 'card.png', 'gate.png', 'slide.png']);
  // Every file it needs is there, and nothing else.
  expect(d.files.sort()).toEqual(d.project.assets.map((a) => a.file ?? a.id).sort());
  // Nothing left out is named anywhere in it.
  for (const gone of [ids.Yard, ids.Tower, ids['The Pit'], ids['Arena One'], ids['Arena Two'], 'eps_rep_2', 'tex_rep_yard', 'tex_rep_pit', 'tex_rep_arena'])
    expect(d.text, gone).not.toContain(gone);
  expect(d.project.story.documents).toEqual([]);
  expect(d.project.levels[0].story.events.find((e) => e.name === 'Shortcut')!.actions).toEqual([{ do: 'end' }]);
  // Only Campaign and Co-op maps are in it (the game offers only those: checked in the game below).
  expect(d.project.levels.map((l) => l.modes)).toEqual([{ campaign: true, coop: true, deathmatch: false, team: false, horde: false }]);
  expect(readFileSync(demo).length).toBeLessThan(readFileSync(full).length);

  // The demo on its own, offline: the title, the intro (with its picture), the map, and the end after its exit.
  {
    const { game, errors: gameErrors, requests, close } = await openGame(browser, demo);
    await expect(game.getByTestId('title-name')).toHaveText('Campaign 1'); // a campaign's game is titled with its name
    await game.getByTestId('title-new').click();
    // Episode 1's card (its cover picture came with it), then the map's intro with its slide picture.
    await expect(game.getByTestId('episode-card')).toBeVisible();
    await game.getByTestId('episode-card-go').click();
    await expect(game.getByTestId('story-slide-title')).toHaveText('Welcome');
    await expect(game.getByTestId('story-sequence').locator('img').first()).toBeVisible();
    await expect
      .poll(() =>
        game
          .getByTestId('story-sequence')
          .locator('img')
          .first()
          .evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth),
      )
      .toBe(32);
    await untilPlaying(game, ids.Gate);
    // The guard's greeting (its dialogue and speaker came with the map).
    await expect.poll(() => game.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null)).toBe('Halt!');
    await game.screenshot({ path: test.info().outputPath('03-demo-playing.png') });
    await takeExit(game);
    // The demo's only map is done: no next map; the game ends there.
    await expect(game.getByTestId('play-from-start').or(game.getByTestId('episode-done-go')).or(game.getByTestId('play-done-time')).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(game.getByTestId('play-next')).toHaveCount(0);
    await game.screenshot({ path: test.info().outputPath('03b-demo-done.png') });
    await close();
    expect(gameErrors).toEqual([]);
    expect(requests).toEqual([]);
  }
  {
    const { game, errors: gameErrors, close } = await openGame(browser, demo);
    // The title offers only what the demo has maps for: Campaign and Co-op; no Horde, no Multiplayer (Deathmatch, Team).
    expect(await titleOffers(game)).toEqual(['campaign', 'coop']);
    await game.screenshot({ path: test.info().outputPath('04-demo-title.png') });
    await game.getByTestId('title-coop').click();
    await game.getByTestId('mp-bots-menu').click();
    expect(await mapCards(game)).toEqual(['Gate']);
    for (const m of ['horde', 'deathmatch', 'team']) {
      const b = game.getByTestId(`mp-mode-${m}`);
      if (await b.count()) await expect(b).toBeDisabled();
    }
    await game.screenshot({ path: test.info().outputPath('04-demo-coop.png') });
    await close();
    expect(gameErrors).toEqual([]);
  }

  // The full game on its own, offline: the campaign from its first map through Episode 1 into Episode 2.
  {
    const { game, errors: gameErrors, requests, close } = await openGame(browser, full);
    expect(await titleOffers(game)).toEqual(['campaign', 'coop', 'horde', 'versus']);
    await game.getByTestId('title-new').click();
    await untilPlaying(game, ids.Gate);
    await takeExit(game);
    await untilPlaying(game, ids.Yard);
    await takeExit(game);
    await untilPlaying(game, ids.Tower);
    await game.screenshot({ path: test.info().outputPath('05-full-episode-2.png') });
    await close();
    expect(gameErrors).toEqual([]);
    expect(requests).toEqual([]);
  }
  // …and every multiplayer mode on its maps, with bots.
  for (const [mode, map] of [
    ['horde', 'The Pit'],
    ['deathmatch', 'Arena One'],
    ['team', 'Arena Two'],
    ['coop', 'Yard'],
  ] as const) {
    const { game, errors: gameErrors, close } = await openGame(browser, full);
    await playWithBots(game, mode, map);
    await game.screenshot({ path: test.info().outputPath(`06-full-${mode}.png`) });
    await close();
    expect(gameErrors).toEqual([]);
  }
});

test('11.7: Import from Another Project, with overlapping names and shared file names', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  // "There": the same file names with other pictures (slide.png and bell.wav are the same files), other ids, and map
  // names that partly overlap.
  const there = representativeGame('b', { title: 'There', maps: ['Gate', 'Sewers', 'Tower', 'Nest', 'Arena One', 'Courtyard'] }, 60);
  const here = representativeGame('a', { title: 'Here', maps: ['Gate', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two'] });
  await openEditorWith(page, await backupBase64(there));
  const thereId = await page.evaluate(() => window.sfm.getProject()!.id);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
  const hereId = await page.evaluate((b) => window.sfm.importBackup(b), await backupBase64(here));
  await expect(page.getByTestId('editor')).toBeVisible();
  const before = await page.evaluate(() => window.sfm.getProject()!);

  // Import from Another Project → a project saved here → tick everything → the preview → Import.
  await openTab(page, 'maps');
  await page.getByTestId('import-maps').click();
  await expect(page.getByTestId('import-source-dialog')).toBeVisible();
  await page.getByTestId(`import-source-project-${thereId}`).click();
  await expect(page.getByTestId('import-parts-dialog')).toBeVisible();
  await expect(page.getByTestId('import-parts-go')).toBeDisabled();
  await page.getByTestId('import-parts-all').click();
  const preview = page.getByTestId('import-preview');
  await expect(preview).toBeVisible();
  await expect(page.getByTestId('import-preview-maps')).toContainText('Maps: 6');
  await expect(page.getByTestId('import-preview-campaigns')).toContainText('Campaigns: 1');
  await expect(page.getByTestId('import-preview-episodes')).toContainText('Episodes: 2');
  const conflicts = page.getByTestId('import-preview-conflicts');
  for (const line of [
    'Map "Gate" becomes "Gate (Imported)"',
    'Map "Tower" becomes "Tower (Imported)"',
    'Map "Arena One" becomes "Arena One (Imported)"',
    'Episode "Episode 1" becomes "Episode 1 (Imported)"',
    'Campaign "Campaign 1" becomes "Campaign 1 (Imported)"',
    'Picture "gate.png" becomes "gate.png (Imported)"',
  ])
    await expect(conflicts).toContainText(line);
  await expect(conflicts).not.toContainText('"Sewers"');
  // The same files byte for byte are not copied again.
  await expect(page.getByTestId('import-preview-assets')).toContainText('2 are already in this project');
  await page.screenshot({ path: test.info().outputPath('06-import-preview.png') });
  await page.getByTestId('import-parts-go').click();
  await expect(page.getByTestId('import-parts-dialog')).toBeHidden();

  const p = await page.evaluate(() => window.sfm.getProject()!);
  // Nothing that was here was overwritten.
  expect(p.levels.slice(0, 6)).toEqual(before.levels);
  expect(p.episodes.slice(0, 2)).toEqual(before.episodes);
  expect(p.campaigns.slice(0, 1)).toEqual(before.campaigns);
  expect(p.assets.slice(0, before.assets.length)).toEqual(before.assets);
  expect(p.story.sequences.slice(0, 2)).toEqual(before.story.sequences);
  expect(p.levels.map((l) => l.name)).toEqual([
    'Gate',
    'Yard',
    'Tower',
    'The Pit',
    'Arena One',
    'Arena Two',
    'Gate (Imported)',
    'Sewers',
    'Tower (Imported)',
    'Nest',
    'Arena One (Imported)',
    'Courtyard',
  ]);
  expect(p.campaigns.map((c) => c.name)).toEqual(['Campaign 1', 'Campaign 1 (Imported)']);
  // References: the imported campaign plays the imported maps; their walls, card picture, intro and dialogue are the imported ones.
  const imp = p.campaigns[1];
  const eps = imp.episodes.map((id) => p.episodes.find((e) => e.id === id)!);
  expect(eps.map((e) => e.levels.map((id) => p.levels.find((l) => l.id === id)!.name))).toEqual([['Gate (Imported)', 'Sewers'], ['Tower (Imported)']]);
  const gate2 = p.levels[6];
  const wall = gate2.floors[0].cells.find((c) => c.kind === 'wall')!.wall;
  expect(p.assets.find((a) => a.id === wall)?.name).toBe('gate.png (Imported)');
  expect(p.assets.find((a) => a.id === gate2.picture)?.name).toBe('card.png (Imported)');
  const intro = p.story.sequences.find((q) => q.id === gate2.story.intro)!;
  expect(intro.name).toBe('Intro (Imported)');
  // slide.png and bell.wav were the same files: the imported intro uses the ones here.
  expect(intro.slides[0].image).toBe('spr_a_slide');
  expect(intro.slides[0].sound).toBe('snd_a_bell');
  expect(p.assets.filter((a) => a.name.startsWith('slide.png')).length).toBe(1);
  // One undo takes the whole import back out, and redo puts it back.
  await page.evaluate(() => window.sfm.undo());
  expect((await page.evaluate(() => window.sfm.getProject()!)).levels.length).toBe(6);
  await page.evaluate(() => window.sfm.redo());
  expect((await page.evaluate(() => window.sfm.getProject()!)).levels.length).toBe(12);

  // It saves and opens again as it is.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await reopen(page, hereId!);
  const reopened = await page.evaluate(() => window.sfm.getProject()!);
  expect(reopened.levels).toEqual(p.levels);
  expect(reopened.assets).toEqual(p.assets);
  // The other project is unchanged.
  const other = await page.evaluate((id) => window.sfm.importPreview(id), thereId);
  expect(other!.maps.length).toBe(6);

  // The result exports and plays: the imported campaign, with its imported pictures inside.
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-target').selectOption(`campaign:${imp.id}`);
  const file = await exportHtml(page, test.info().outputPath('Here with There.html'));
  const g = await inside(file);
  expect(g.project.levels.length).toBe(12);
  expect(g.files.sort()).toEqual(g.project.assets.map((a) => a.file ?? a.id).sort());
  expect(g.files).toContain(p.assets.find((a) => a.id === wall)!.file);
  await page.keyboard.press('Escape');
  const ctx = page.context();
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  // Two campaigns: New game opens Campaign Select (spec 1 §6.2), on the campaign the export plays, the imported one (QSV-3).
  const select = game.getByTestId('campaign-select');
  await expect(select).toBeVisible();
  await expect(select.locator('[data-testid^="campaign-select-card-"][aria-pressed="true"]')).toContainText('Campaign 1 (Imported)');
  await game.getByTestId('campaign-select-play').click();
  await untilPlaying(game, gate2.id);
  await takeExit(game);
  await untilPlaying(game, p.levels[7].id);
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
});

test('10.5: sfm.importProject from a backup file, a choice of parts, and clear errors', async ({ page }) => {
  test.setTimeout(120_000);
  const there = representativeGame('b', { title: 'There', maps: ['Gate', 'Sewers', 'Tower', 'Nest', 'Arena One', 'Courtyard'] }, 60);
  await openEditorWith(page, await backupBase64(representativeGame('a')));
  const file = await backupBase64(there);
  const r = await page.evaluate(({ f, ep }) => window.sfm.importProject(f, { episodes: [ep] }), { f: file, ep: there.ids.episodes[1] });
  expect(r!.imported).toBe(3); // Episode 2, its map and its ending (a story sequence)
  expect(r!.story.sequences).toBe(1);
  expect(r!.maps).toEqual(['Tower (Imported)']);
  expect(r!.episodes).toEqual(['Episode 2 (Imported)']);
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(7);
  // Unknown ids and unreadable files are said plainly.
  await expect(page.evaluate((f) => window.sfm.importProject(f, { maps: ['lvl_nope'] }), file)).rejects.toThrow(/has no map "lvl_nope"/);
  expect(await page.evaluate(() => window.sfm.importProject(btoa('not a project at all')))).toBeNull();
  expect(await page.evaluate(() => window.sfm.lastError()?.code)).toBe('import_failed');
  // Export presets through the API, and exporting with one.
  const camp = await page.evaluate(() => window.sfm.getProject()!.campaigns[0].id);
  const first = await page.evaluate(() => window.sfm.getProject()!.levels[0].id);
  const saved = await page.evaluate(({ c, m }) => window.sfm.exportPreset.save('itch demo', { campaigns: [c], maps: [m] }), { c: camp, m: first });
  expect(saved!.id).toMatch(/^pre_/);
  expect(await page.evaluate(() => window.sfm.exportSummary('itch demo')!.summary.uniqueMaps)).toBe(1);
  const out = await page.evaluate(() => window.sfm.exportGame({ preset: 'itch demo' }));
  expect(out!.name).toBe('Release Test.html');
  expect(out!.summary.uniqueMaps).toBe(1);
  expect(await page.evaluate(() => window.sfm.exportGame({ preset: 'nope' }))).toBeNull();
  expect(await page.evaluate(() => window.sfm.lastError()?.code)).toBe('no_such_preset');
  expect(await page.evaluate(() => window.sfm.exportPreset.delete('itch demo'))).toBe(true);
  expect(await page.evaluate(() => window.sfm.exportPreset.list())).toEqual([]);
});
