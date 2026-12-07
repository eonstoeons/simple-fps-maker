/**
 * Spec 1 §3–§5 in the editor, through the real UI: the MULTIPLAYER switch (nothing deleted), the Multiplayer tab,
 * "This map is for", the episode rule ("Also make this a Campaign map"), the grouped Maps panel with New map per
 * section and starter markers, Play from Title Screen and Test Multiplayer (3 bots, a real match), and everything
 * still there after saving and opening the project again.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const project = (page: Page) => page.evaluate(() => window.sfm.getProject()!);
const markers = (p: Awaited<ReturnType<typeof project>>, name: string, type: string) =>
  p.levels.find((l) => l.name === name)!.floors.reduce((n, f) => n + f.things.filter((t) => t.type === type).length, 0);

/** Show a sidebar tab (clicking the open tab hides the panel, so only click when it is not showing). */
async function showTab(page: Page, id: string): Promise<void> {
  const tab = page.getByTestId(`tab-${id}`);
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (n) => {
    await window.sfm.newProject(n, 'starter-room');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  await showTab(page, 'maps');
}

/** New map through a section's button and the New map dialog. */
async function newMapIn(page: Page, button: string, name: string): Promise<void> {
  await page.getByTestId(button).click();
  await expect(page.getByTestId('new-map-dialog')).toBeVisible();
  await page.getByTestId('new-map-dialog').locator('input.text-input').first().fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
}

test('grouped Maps panel: New map per section makes typed maps with starter markers; badges; one map in two groups', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Groups');
  await expect(page.getByTestId('map-group-campaign')).toContainText('Map 1');
  await expect(page.getByTestId('map-group-campaign').getByTestId('map-types')).toContainText('Campaign');
  await expect(page.getByTestId('map-group-campaign').getByTestId('map-types')).toContainText('Co-op');
  await newMapIn(page, 'add-map-horde', 'The Infestation');
  await newMapIn(page, 'add-map-arena', 'Pit');
  await expect(page.getByTestId('map-group-horde').getByTestId('map-row')).toHaveText(/The Infestation/);
  await expect(page.getByTestId('map-group-arena').getByTestId('map-row')).toHaveText(/Pit/);
  await expect(page.getByTestId('map-group-campaign').getByTestId('map-row')).toHaveCount(1);
  let p = await project(page);
  expect(markers(p, 'The Infestation', 'horde_spawn')).toBe(2);
  expect(markers(p, 'The Infestation', 'player_start')).toBe(1);
  expect(markers(p, 'Pit', 'start_dm')).toBe(4);
  expect(p.levels.find((l) => l.name === 'Pit')!.modes).toEqual({ campaign: false, coop: false, deathmatch: true, team: true, horde: false });
  // Ticking Horde on the arena (Map properties): the same map shows in both groups; folding a group hides its rows.
  await page.getByTestId('map-group-arena').getByTestId('map-row').click();
  await page.getByTestId('prop-map-type-horde').check({ force: true });
  await expect(page.getByTestId('map-group-horde').getByTestId('map-row')).toHaveCount(2);
  await page.getByTestId('map-group-horde-head').click();
  await expect(page.getByTestId('map-group-horde').getByTestId('map-row')).toHaveCount(0);
  await page.getByTestId('map-group-horde-head').click();
  // Unsorted: untick everything.
  for (const t of ['deathmatch', 'team', 'horde']) await page.getByTestId(`prop-map-type-${t}`).uncheck({ force: true });
  await expect(page.getByTestId('map-group-unsorted').getByTestId('map-row')).toHaveText(/Pit/);
  // Automatic: a Deathmatch start placed on the standalone unsorted map turns Deathmatch on (and nothing else).
  const placed = await page.evaluate(() => {
    const sfm = window.sfm;
    const level = sfm.getLevel()!;
    const taken = new Set(level.floors[0].things.map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
    for (let y = 0; y < level.height; y++)
      for (let x = 0; x < level.width; x++) if (sfm.getCell(x, y)?.kind === 'floor' && !taken.has(`${x},${y}`)) return sfm.placeThing(x, y, 'start_dm');
    return null;
  });
  expect(placed).toBeTruthy();
  p = await project(page);
  expect(p.levels.find((l) => l.name === 'Pit')!.modes).toEqual({ campaign: false, coop: false, deathmatch: true, team: false, horde: false });
  // Starters were not added twice; they can be deleted like any marker.
  expect(markers(p, 'The Infestation', 'horde_spawn')).toBe(2);
  expect(errors).toEqual([]);
});

test('the MULTIPLAYER switch hides and brings back multiplayer without deleting anything; it all survives reopening', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Switch');
  await newMapIn(page, 'add-map-horde', 'Waves');
  await page.getByTestId('open-game-settings').click();
  await expect(page.getByTestId('gs-mp-switch')).toContainText("Adds Co-op, Horde and Deathmatch to your game's title screen.");
  await page.getByTestId('game-settings-tabs').getByText('Multiplayer').click();
  await page.getByTestId('gs-mp-horde-waves').fill('7');
  await page.getByTestId('gs-mp-horde-waves').press('Enter');
  await page.getByTestId('gs-mp-horde-waves').blur();
  await expect.poll(() => page.evaluate(() => window.sfm.gameSettings().multiplayer.horde.waves)).toBe(7);
  // The switch is at the top of the dialog, scrolled under the tab's sticky heading now: use it from the keyboard.
  await page.getByTestId('gs-mp-advanced').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('gs-mp-advanced')).not.toBeChecked();
  await expect(page.getByTestId('gs-mp-off-note')).toBeVisible();
  await page.getByTestId('game-settings-done').click();
  // Off: the tab is there with its button; the map keeps its Horde type and markers; only Campaign shows as a type.
  await showTab(page, 'multiplayer');
  await expect(page.getByTestId('mp-off-panel')).toBeVisible();
  let p = await project(page);
  expect(p.settings.multiplayer.enabled).toBe(false);
  expect(p.settings.multiplayer.horde.waves).toBe(7);
  expect(p.levels.find((l) => l.name === 'Waves')!.modes!.horde).toBe(true);
  expect(markers(p, 'Waves', 'horde_spawn')).toBe(2);
  await expect(page.getByTestId('prop-map-type-horde')).toHaveCount(0);
  await expect(page.getByTestId('prop-map-types')).toContainText('kept while multiplayer is off');
  // Save, open another project, open this one again: still off, still all there.
  const id = p.id;
  await page.evaluate(async (pid) => {
    await window.sfm.save();
    await window.sfm.newProject('Other', 'empty');
    await window.sfm.openProject(pid);
  }, id);
  p = await project(page);
  expect(p.settings.multiplayer.enabled).toBe(false);
  expect(p.settings.multiplayer.horde.waves).toBe(7);
  expect(markers(p, 'Waves', 'horde_spawn')).toBe(2);
  // On again from the tab's button: everything back.
  await showTab(page, 'multiplayer');
  await page.getByTestId('mp-turn-on').click();
  await expect(page.getByTestId('thing-horde_spawn')).toBeVisible();
  await showTab(page, 'maps');
  await expect(page.getByTestId('map-group-horde').getByTestId('map-row')).toHaveText(/Waves/);
  await page.evaluate(async () => {
    await window.sfm.save();
  });
  p = await project(page);
  expect(p.settings.multiplayer.enabled).toBe(true);
  expect(p.levels.find((l) => l.name === 'Waves')!.modes).toEqual({ campaign: false, coop: false, deathmatch: false, team: false, horde: true });
  expect(errors).toEqual([]);
});

test('only Campaign maps go in an episode: "Also make this a Campaign map" makes it one and adds it', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Episodes');
  await newMapIn(page, 'add-map-horde', 'Hive');
  await page.getByTestId('episode-new-in-none').click();
  await expect(page.getByTestId('episode-dialog')).toBeVisible();
  // Map 1 (a Campaign map) goes in without a question.
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Map 1' });
  await page.getByTestId('episode-maps-add').click();
  await expect(page.getByTestId('episode-maps-item-0')).toContainText('Map 1');
  // Hive (Horde only) asks first.
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Hive' });
  await page.getByTestId('episode-maps-add').click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('This map is not currently marked as a Campaign map.');
  await expect(page.getByTestId('confirm-ok')).toHaveText('Also make this a Campaign map');
  let p = await project(page);
  expect(p.episodes[0].levels.length).toBe(1);
  await page.getByTestId('confirm-ok').click();
  p = await project(page);
  expect(p.episodes[0].levels.map((id) => p.levels.find((l) => l.id === id)!.name)).toEqual(['Map 1', 'Hive']);
  expect(p.levels.find((l) => l.name === 'Hive')!.modes).toMatchObject({ campaign: true, horde: true });
  // One undo takes both back.
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.sfm.undo());
  p = await project(page);
  expect(p.episodes[0].levels.length).toBe(1);
  expect(p.levels.find((l) => l.name === 'Hive')!.modes!.campaign).toBe(false);
  // The Maps panel shows the episode with its map, in order.
  await showTab(page, 'maps');
  await expect(page.getByTestId('map-group-campaign')).toContainText('Episode 1');
  expect(errors).toEqual([]);
});

test('Play from Title Screen shows the real title screen; Test Multiplayer opens the setup with 3 bots and starts a match', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await fresh(page, 'Play buttons');
  await page.getByTestId('play-from-title').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('title-new')).toBeVisible();
  await page.getByTestId('title-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  // A plain Campaign + Co-op map tests as co-op; an arena as deathmatch.
  await newMapIn(page, 'add-map-arena', 'Arena');
  await page.getByTestId('test-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await expect(page.getByTestId('mp-bots-count')).toHaveText('3');
  await expect(page.getByTestId('mp-mode-deathmatch')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mp-start-bots').click();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.match()))?.fighters.length ?? 0, { timeout: 20_000 }).toBe(4);
  const m = await page.evaluate(() => window.sfm.play.match());
  expect(m!.mode).toBe('deathmatch');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // The project was not changed by the test.
  expect((await project(page)).levels.length).toBe(2);
  expect(errors).toEqual([]);
});

test('team starts: a new Arena map has 4 Deathmatch, 2 red and 2 blue starts; in a Team match each team starts at its colour', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Teams');
  await newMapIn(page, 'add-map-arena', 'Colours');
  const p = await project(page);
  expect(markers(p, 'Colours', 'start_dm')).toBe(4);
  expect(markers(p, 'Colours', 'start_red')).toBe(2);
  expect(markers(p, 'Colours', 'start_blue')).toBe(2);
  // The Multiplayer tab shows the five markers with their names, coloured pictures and hints.
  await showTab(page, 'multiplayer');
  for (const [type, name] of [
    ['start_dm', 'Deathmatch start'],
    ['start_red', 'Red team start'],
    ['start_blue', 'Blue team start'],
    ['start_coop', 'Co-op start'],
    ['horde_spawn', 'Horde entry'],
  ])
    await expect(page.getByTestId(`thing-${type}`)).toContainText(name);
  await expect(page.getByTestId('thing-start_red').locator('svg circle')).toHaveAttribute('fill', '#ff4d4d');
  await expect(page.getByTestId('thing-start_blue').locator('svg circle')).toHaveAttribute('fill', '#3d8bff');
  await page.getByTestId('sidebar').screenshot({ path: '.agents/modes/pw-files/multiplayer-tab.png' });
  // A Team match with 3 bots through Test Multiplayer: the player and bot 2 are red, bots 1 and 3 blue.
  await page.evaluate(() => window.sfm.play.testMultiplayer({ mode: 'team', bots: 3 }));
  await expect(page.getByTestId('mp-mode-team')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mp-start-bots').click();
  const at = await page.evaluate(async () => {
    for (let i = 0; i < 400; i++) {
      const m = window.sfm.play.match();
      if (m && m.fighters.length === 4) {
        window.sfm.play.holdTime(true);
        return m.fighters.map((f) => ({ slot: f.slot, x: f.x, y: f.y }));
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    return null;
  });
  expect(at).not.toBeNull();
  const level = p.levels.find((l) => l.name === 'Colours')!;
  const starts = (type: string) => level.floors[0].things.filter((t) => t.type === type);
  const near = (f: { x: number; y: number }, type: string) => Math.min(...starts(type).map((t) => Math.hypot(t.x - f.x, t.y - f.y)));
  for (const f of at!) {
    const own = f.slot % 2 === 0 ? 'start_red' : 'start_blue';
    const other = f.slot % 2 === 0 ? 'start_blue' : 'start_red';
    expect(near(f, own), `slot ${f.slot} at its team's start`).toBeLessThan(1);
    expect(near(f, other)).toBeGreaterThan(near(f, own));
  }
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
