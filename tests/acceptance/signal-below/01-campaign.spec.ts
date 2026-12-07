/**
 * THE SIGNAL BELOW, part 4: a new project, three maps, three episodes (the missions) and the campaign,
 * all made with the editor's buttons, dialogs and fields. Saved (Save button) after the new project and
 * after the campaign; ends with a backup: .agents/acceptance/signal-below-01-campaign.sfm.
 * Read-only check at the end: sfm.getProject() (episodes, their maps, the campaign).
 */
import { expect, test } from '@playwright/test';
import { backup, collectErrors, commit, home, newProject, note, openTab, save, setToggle, shot } from './helpers';

import { EPISODES, MAPS, PROJECT } from './names';

test('part 4: a new project, three missions as episodes, and the campaign', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, PROJECT, 'empty');
  // Save 1: the new project.
  await save(page);
  await shot(page, 'p4-01-new-project');

  // The first map is renamed in the Maps tab (double-click the row → Rename).
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().dblclick();
  await expect(page.getByTestId('prompt-dialog')).toBeVisible();
  await page.getByTestId('prompt-dialog').getByRole('textbox').fill(MAPS[0]);
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('map-row').first()).toContainText(MAPS[0]);

  // Two more maps: Add map → name → Empty → Add map.
  for (const name of MAPS.slice(1)) {
    await page.getByTestId('add-map').click();
    const dlg = page.getByTestId('new-map-dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('textbox').fill(name);
    await dlg.getByTestId('template-empty').click();
    await dlg.getByTestId('create-map').click();
    await expect(page.getByTestId('map-list')).toContainText(name);
  }
  await shot(page, 'p4-02-three-maps');
  // Back to mission 1's map.
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();

  // Episodes: New episode opens its window; name it, keep only its own map.
  await openTab(page, 'campaigns');
  await shot(page, 'p4-03-campaigns-tab-empty');
  const firstEpisodeMaps: string[] = [];
  for (let i = 0; i < 3; i++) {
    await page.getByTestId('episode-new').click();
    const dlg = page.getByTestId('episode-dialog');
    await expect(dlg).toBeVisible();
    await commit(page, 'episode-name', EPISODES[i]);
    await commit(page, 'episode-description', ['Reception and administration. Find the Level 1 keycard.', 'Research and containment levels below.', 'The lowest levels: the source of the signal.'][i]);
    const list = dlg.getByTestId('episode-maps');
    const listed = await list.locator('li .ordered-name').allTextContents();
    if (i === 0) firstEpisodeMaps.push(...listed);
    // Take out every map that is not this mission's (the first new episode takes every map: see the log, STY-38).
    for (const name of listed) if (name !== MAPS[i]) await list.getByRole('button', { name: `Take out ${name}` }).click();
    if (!(await list.locator('li .ordered-name').allTextContents()).includes(MAPS[i])) {
      await list.getByTestId('episode-maps-add-choice').selectOption({ label: MAPS[i] });
      await list.getByTestId('episode-maps-add').click();
    }
    await expect(list.locator('li .ordered-name')).toHaveText([MAPS[i]]);
    await shot(page, `p4-04-episode-${i + 1}`);
    await page.getByTestId('episode-done').click();
  }
  note(`01-campaign: the first New episode listed these maps: ${JSON.stringify(firstEpisodeMaps)}`);

  // The campaign: New campaign takes the episodes in order; name, description, what the player keeps.
  await page.getByTestId('campaign-new').click();
  const cd = page.getByTestId('campaign-dialog');
  await expect(cd).toBeVisible();
  await commit(page, 'campaign-name', PROJECT);
  await commit(page, 'campaign-description', 'Research Facility 09 has gone silent. Something is coming through the lower levels.');
  await expect(cd.getByTestId('campaign-episodes').locator('li .ordered-name')).toHaveText(EPISODES);
  // Keep everything from map to map and from one mission into the next (the brief's carry-over).
  for (const k of ['maps', 'episodes'])
    for (const what of ['health', 'weapons', 'ammo']) {
      await setToggle(page, `campaign-carry-${k}-${what}`, true);
    }
  await shot(page, 'p4-05-campaign');
  await page.getByTestId('campaign-done').click();
  await shot(page, 'p4-06-campaigns-tab');

  // Save 2: the campaign.
  await save(page);

  // Read-only check of what the editor made.
  const made = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const mapName = (id: string) => p.levels.find((l) => l.id === id)?.name ?? '(missing)';
    return {
      maps: p.levels.map((l) => l.name),
      episodes: p.episodes.map((e) => ({ name: e.name, maps: e.levels.map(mapName) })),
      campaigns: p.campaigns.map((c) => ({
        name: c.name,
        episodes: c.episodes.map((id) => p.episodes.find((e) => e.id === id)?.name),
        carryMaps: c.carryMaps,
        carryEpisodes: c.carryEpisodes,
      })),
    };
  });
  note(`01-campaign: ${JSON.stringify(made)}`);
  expect(made.maps).toEqual(MAPS);
  expect(made.episodes).toEqual(EPISODES.map((name, i) => ({ name, maps: [MAPS[i]] })));
  expect(made.campaigns).toHaveLength(1);
  expect(made.campaigns[0].episodes).toEqual(EPISODES);

  await backup(page, 'signal-below-01-campaign.sfm');
  expect(errors).toEqual([]);
});
