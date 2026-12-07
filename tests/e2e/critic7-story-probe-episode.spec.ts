/**
 * Critic 7 (story) probe: STY-46 and STY-47 (episode-wide events), ACC-1 (New episode), made through the visible editor.
 * Three maps in "Night", one in "Day", one in no episode; an episode event "Night falls." at the start.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, newProject, openTab } from './helpers';

const DIR = resolve('.agents/critic7-story');
const SHOTS = resolve(DIR, 'shots');
mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/probe-episode-${name}.png` });
const log = (...a: unknown[]) => console.log('[probe]', ...a);

async function addMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await expect(page.getByTestId('new-map-dialog')).toBeVisible();
  await page.getByTestId('new-map-dialog').locator('input.text-input').fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
  await exitHere(page);
}

/** The starter room's far wall: a Level exit there (Objects tab). */
async function exitHere(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await openTab(page, 'objects');
  await page.getByTestId('thing-exit').click();
  await clickCell(page, 29, 23);
  await page.keyboard.press('Escape');
}

async function goMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: name }).first().click();
  await expect.poll(() => page.evaluate(() => window.sfm.getLevel()!.name)).toBe(name);
}

test('probe: ACC-1 and an episode event made by clicking', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await newProject(page, 'Nights', 'starter-room');
  await exitHere(page);
  // Rename the first map? It is "Map 1". Add Yard, Tower (Night), Beach (Day), Loose (none).
  for (const n of ['Yard', 'Tower', 'Beach', 'Loose']) await addMap(page, n);
  log('maps', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.name))));
  // ACC-1: on Map 1, New episode takes Map 1 only.
  await goMap(page, 'Map 1');
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  const maps = page.getByTestId('episode-maps').locator('.ordered-name');
  log('new episode maps', JSON.stringify(await maps.allInnerTexts()));
  await page.getByTestId('episode-name').fill('Night');
  await page.getByTestId('episode-name').blur();
  for (const m of ['Yard', 'Tower']) {
    await page.getByTestId('episode-maps-add-choice').selectOption({ label: m });
    await page.getByTestId('episode-maps-add').click();
  }
  log('night maps', JSON.stringify(await maps.allInnerTexts()));
  await page.getByTestId('episode-done').click();
  // Second New episode, still on Map 1 (in Night now): empty.
  await page.getByTestId('episode-new').click();
  log('second new episode maps (Map 1 in Night)', JSON.stringify(await maps.allInnerTexts()));
  await page.getByTestId('episode-name').fill('Day');
  await page.getByTestId('episode-name').blur();
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Beach' });
  await page.getByTestId('episode-maps-add').click();
  await page.getByTestId('episode-done').click();
  // On Beach? Third New episode from Loose: takes Loose.
  await goMap(page, 'Loose');
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  log('third new episode on Loose', JSON.stringify(await maps.allInnerTexts()));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  log('after undo: episodes', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => `${e.name}:${e.levels.length}`))));
  if (await page.getByTestId('episode-dialog').isVisible()) await page.getByTestId('episode-done').click();
  log('episodes now', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => `${e.name}:${e.levels.length}`))));
  log('campaigns', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.campaigns.map((c) => `${c.name}:${c.episodes.length}`))));

  // STY-46: Story for → Episode: Night.
  await openTab(page, 'story');
  const pick = page.getByTestId('story-map-pick');
  log('story-for options', JSON.stringify(await pick.locator('option').allInnerTexts()));
  await pick.selectOption({ label: 'Episode: Night' });
  log('where', await page.getByTestId('story-where').innerText());
  await shot(page, '01-story-for-episode');
  log('story panel', (await page.locator('.story-panel').innerText()).slice(0, 600));
  await page.getByTestId('story-episode-events-new').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  log('triggers', JSON.stringify(await page.getByTestId('event-trigger').locator('option').allInnerTexts()));
  log('actions', JSON.stringify(await page.getByTestId('event-add-kind').locator('option').allInnerTexts()));
  log('trigger now', await page.getByTestId('event-trigger').inputValue());
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill('Night falls.');
  await page.getByTestId('event-action-0-text').press('Enter');
  // Also: a give action (a shotgun) to see it works per map.
  await page.getByTestId('event-add-kind').selectOption('give');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-1-give').selectOption('weapon_shotgun');
  await shot(page, '02-episode-event');
  await page.getByTestId('story-event-done').click();
  log('episode story', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => e.story ?? null))));
  log('problems', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  // Undo the give, redo.
  await page.keyboard.press('Control+z');
  log('undo', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.episodes[0].story?.events[0]?.actions.length ?? null)));
  await page.keyboard.press('Control+y');
  log('redo', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.episodes[0].story?.events[0]?.actions.length ?? null)));
  // Backup for the play probes.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Backup', exact: true }).click()]);
  await download.saveAs(resolve(DIR, 'nights.sfm'));

  // Playtest each map from the Story picker → Play.
  for (const m of ['Map 1', 'Yard', 'Tower', 'Beach', 'Loose']) {
    await pick.selectOption({ label: m });
    await page.getByTestId('play-button').click();
    await expect.poll(() => page.evaluate(() => window.sfm.shell.screen()), { timeout: 30_000 }).not.toBeNull();
    // Click through any title card or intro.
    for (let i = 0; i < 6; i++) {
      const sc = await page.evaluate(() => window.sfm.shell.screen());
      if (sc === 'play') break;
      if (sc === 'card') await page.getByTestId('episode-card-go').click();
      else if (sc === 'sequence') await page.getByTestId('story-next').click();
      else await page.waitForTimeout(300);
    }
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
    await page.waitForTimeout(1500);
    const msg = await page.getByTestId('play-message').allInnerTexts();
    const owned = await page.evaluate(() => window.sfm.play.state()!.owned);
    log('playtest', m, JSON.stringify(msg), JSON.stringify(owned));
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }
  log('errors', JSON.stringify(errors));
});
