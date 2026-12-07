/**
 * Spec 1 §10 and §9: the map type and mode calls (sfm.mapTypes, setMapTypes, mapsByType, setMultiplayer, newMap,
 * addMapToEpisode, removeMapFromEpisode, moveMapInEpisode, play.fromTitle, play.testMultiplayer), and the checker's
 * mode problems with their Fix it buttons in the Problems panel.
 */
import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

test('the map type calls: newMap, mapTypes, setMapTypes, mapsByType, setMultiplayer, and episodes take only Campaign maps', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('API', 'starter-room');
    const first = sfm.getLevel()!.id;
    const waves = sfm.newMap({ type: 'horde', name: 'Waves' });
    const pit = sfm.newMap({ type: 'arena', name: 'Pit' });
    const again = sfm.mapTypes(first);
    const setTo = sfm.setMapTypes(pit.id, { team: false, horde: true });
    let typo = '';
    try {
      sfm.setMapTypes(pit.id, { hord: true } as never);
    } catch (e) {
      typo = (e as Error).message;
    }
    const hordeMaps = sfm.mapsByType('horde').map((m) => m.name);
    sfm.setMultiplayer(false);
    const off = { enabled: sfm.gameSettings().multiplayer.enabled, kept: sfm.mapTypes(waves.id).horde };
    sfm.setMultiplayer(true);
    // Episodes: only Campaign maps.
    const ep = sfm.story.addEpisode('Episode 1', [first]);
    let refused = '';
    try {
      sfm.story.addEpisode('Episode 2', [waves.id]);
    } catch (e) {
      refused = (e as Error).message;
    }
    const notCampaign = sfm.addMapToEpisode(ep, waves.id);
    const why = sfm.lastError()?.code;
    const made = sfm.addMapToEpisode(ep, waves.id, { index: 0, makeCampaign: true });
    const order1 = sfm.getProject()!.episodes[0].levels.slice();
    const nowCampaign = sfm.mapTypes(waves.id).campaign;
    sfm.moveMapInEpisode(ep, waves.id, 1);
    const order2 = sfm.getProject()!.episodes[0].levels.slice();
    sfm.removeMapFromEpisode(ep, waves.id);
    const order3 = sfm.getProject()!.episodes[0].levels.slice();
    return { first, waves, pit, again, setTo, typo, hordeMaps, off, refused, notCampaign, why, made, order1, nowCampaign, order2, order3 };
  });
  expect(r.waves.types).toEqual({ campaign: false, coop: false, deathmatch: false, team: false, horde: true });
  expect(r.waves.markers).toMatchObject({ player_start: 1, horde_spawn: 2 });
  expect(r.pit.markers).toMatchObject({ start_dm: 4, start_red: 2, start_blue: 2 });
  expect(r.again).toEqual({ campaign: true, coop: true, deathmatch: false, team: false, horde: false });
  expect(r.setTo).toEqual({ campaign: false, coop: false, deathmatch: true, team: false, horde: true });
  expect(r.typo).toMatch(/"hord" is not a map type. Did you mean 'horde'/);
  expect(r.hordeMaps).toEqual(['Waves', 'Pit']);
  expect(r.off).toEqual({ enabled: false, kept: true });
  expect(r.refused).toContain('This map is not currently marked as a Campaign map.');
  expect(r.notCampaign).toBe(false);
  expect(r.why).toBe('not_campaign');
  expect(r.made).toBe(true);
  expect(r.order1).toEqual([r.waves.id, r.first]);
  expect(r.nowCampaign).toBe(true);
  expect(r.order2).toEqual([r.first, r.waves.id]);
  expect(r.order3).toEqual([r.first]);
  // help() knows the new calls.
  expect(await page.evaluate(() => window.sfm.help('newMap'))).toContain("'arena'");
  expect(errors).toEqual([]);
});

test('checker: a Horde map with no entries and an Arena map with starts for one team; Fix it adds them', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Checks', 'starter-room');
    sfm.newMap({ type: 'horde', name: 'Waves' });
    for (const t of sfm.getLevel()!.floors[0].things.filter((x) => x.type === 'horde_spawn')) sfm.removeThing(t.id);
  });
  await expect(page.getByTestId('problem-horde-no-entries')).toBeVisible();
  await page.getByTestId('fix-horde-no-entries').click();
  await expect(page.getByTestId('problem-horde-no-entries')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'horde_spawn').length)).toBe(2);
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.newMap({ type: 'arena', name: 'Pit' });
    for (const t of sfm.getLevel()!.floors[0].things.filter((x) => x.type === 'start_blue')) sfm.removeThing(t.id);
  });
  await expect(page.getByTestId('problem-team-starts-one-side')).toBeVisible();
  await page.getByTestId('fix-team-starts-one-side').click();
  await expect(page.getByTestId('problem-team-starts-one-side')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'start_blue').length)).toBe(2);
  // Play from the title screen and Test Multiplayer, by API.
  expect(await page.evaluate(() => window.sfm.play.fromTitle())).toBe(true);
  await expect(page.getByTestId('title-horde')).toBeVisible();
  await page.evaluate(() => window.sfm.play.stop());
  expect(await page.evaluate(() => window.sfm.play.testMultiplayer({ mode: 'horde', bots: 2 }))).toBe(false);
  expect(await page.evaluate(() => window.sfm.play.testMultiplayer({ mode: 'deathmatch', bots: 2 }))).toBe(true);
  await expect(page.getByTestId('mp-bots-count')).toHaveText('2');
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
