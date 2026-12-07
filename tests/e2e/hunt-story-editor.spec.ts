/**
 * Story overhaul audit (2026-12-07), part 2: what the owner builds by clicking in the editor.
 * Every test here fails on the audited build, for the reason its name gives. See docs/qa/STORY_AUDIT.md.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? '.agents/story-audit/shots';

async function fresh(page: Page, name: string, template: 'starter-room' | 'empty' = 'starter-room'): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(([name, template]) => window.sfm.newProject(name, template as 'starter-room'), [name, template] as const);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('STY-32: a camera step added in the cutscene editor starts where the player begins, not in the corner of the map outside it', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Cutscene camera');
  await openTab(page, 'story');
  await page.getByTestId('story-cutscenes-new').click();
  await expect(page.getByTestId('story-cutscene-dialog')).toBeVisible();
  // "Move the camera" is the step the menu offers first: Add.
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-add-kind').selectOption('text');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-1-text').fill('The owner wrote this caption');
  await page.getByTestId('cutscene-step-1-text').blur();
  await page.getByTestId('story-cutscene-done').click();
  const at = await page.evaluate(() => {
    const l = window.sfm.getProject()!.levels[0];
    const start = l.floors[0].things.find((t) => t.type === 'player_start')!;
    const cam = l.story.cutscenes[0].steps[0] as { do: string; x: number; y: number };
    return { start: { x: start.x, y: start.y }, cam: { x: cam.x, y: cam.y }, cut: l.story.cutscenes[0].id };
  });
  // What the owner sees when it plays: the sky outside the map (screenshot), not the room.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate((id) => {
    window.sfm.play.holdTime(true);
    window.sfm.play.playCutscene(id);
    window.sfm.play.simulate({}, 2.2);
  }, at.cut);
  await page.screenshot({ path: `${SHOTS}/STY-32-camera-default-in-game.png` });
  await page.evaluate(() => window.sfm.play.stop());
  expect(Math.hypot(at.cam.x - at.start.x, at.cam.y - at.start.y), `camera at ${at.cam.x}, ${at.cam.y}; player start at ${at.start.x}, ${at.start.y}`).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});

test("STY-35: copying an episode gives the copy its own story: a cutscene added to the copy's map is not added to the original episode", async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Copy an episode', 'empty');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
  });
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  await page.getByTestId('episode-name').fill('Episode One');
  await page.getByTestId('episode-name').blur();
  await page.getByTestId('episode-done').click();
  const first = await page.evaluate(() => window.sfm.getProject()!.episodes[0].id);
  await page.getByRole('button', { name: 'Copy Episode One' }).click();
  const eps = await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => ({ id: e.id, name: e.name, levels: e.levels })));
  expect(eps.length).toBe(2);
  const copy = eps.find((e) => e.id !== first)!;
  const original = eps.find((e) => e.id === first)!;
  // The owner opens the copy's map and adds a cutscene for the new episode.
  const leaked = await page.evaluate(
    ([copyMap, originalMap]) => {
      const sfm = window.sfm;
      sfm.switchMap(copyMap);
      sfm.story.addCutscene('Only in the copy', [{ do: 'text', text: 'Episode two', seconds: 2 }]);
      return window.sfm
        .getProject()!
        .levels.find((l) => l.id === originalMap)!
        .story.cutscenes.map((c) => c.name);
    },
    [copy.levels[0], original.levels[0]] as const,
  );
  await page.screenshot({ path: `${SHOTS}/STY-35-copied-episode.png` });
  expect({ sameMaps: copy.levels.filter((id) => original.levels.includes(id)).length, originalCutscenes: leaked }).toEqual({
    sameMaps: 0,
    originalCutscenes: [],
  });
  expect(errors).toEqual([]);
});

test('STY-36: exporting a project that has a campaign: the export plays the campaign, or says that "every map" leaves its episodes out', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Export target', 'empty');
  const camp = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const A = sfm.getProject()!.levels[0].id;
    const intro = sfm.story.addSequence('Episode intro', [{ title: 'Episode intro', text: 'It begins.' }]);
    const ep = sfm.story.addEpisode('Episode One', [A], { intro });
    return sfm.story.addCampaign('My Campaign', [ep]);
  });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  const target = await page.getByTestId('export-target').inputValue();
  const dialogText = (await page.getByTestId('export-dialog').textContent()) ?? '';
  await page.screenshot({ path: `${SHOTS}/STY-36-export-default-target.png` });
  const warned = /My Campaign/.test(dialogText.replace(/Campaign: My Campaign/g, ''));
  expect(
    target === `campaign:${camp}` || warned,
    `the export plays "${target}" and the dialog says nothing about "My Campaign" (its episode intro, cards and episode select are left out)`,
  ).toBe(true);
  expect(errors).toEqual([]);
});
