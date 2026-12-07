/**
 * Story overhaul audit (2026-12-07), part 1: episode transitions, the editor's Playtest and story flags.
 * Every test here fails on the audited build, for the reason its name gives. See docs/qa/STORY_AUDIT.md.
 *
 * The owner's set-up: two episodes in a campaign, a dialogue choice that should take the player on to
 * episode 2, and story of its own in each episode.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? '.agents/story-audit/shots';

/** One room with a start at (6, 8) facing east and an exit at (20, 8) on the current map. */
async function room(page: Page, exit = true): Promise<void> {
  await page.evaluate((exit) => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    if (exit) sfm.placeThing(20, 8, 'exit');
  }, exit);
}

async function fresh(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate((name) => window.sfm.newProject(name, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
  await room(page);
  return page.evaluate(() => window.sfm.getProject()!.levels[0].id);
}

/** Click through story slides, episode cards and "episode complete" until a map is being played. */
async function untilPlaying(page: Page): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    const sc = await page.evaluate(() => window.sfm.shell.screen());
    if (sc === 'play' && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) break;
    if (sc !== 'play') {
      const title = await page
        .locator('[data-testid="story-slide-title"], [data-testid="episode-card-title"]')
        .first()
        .textContent({ timeout: 300 })
        .catch(() => '');
      seen.push(`${sc}:${title}`);
      if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
      else await page.evaluate(() => window.sfm.shell.skipStory());
    }
    await page.waitForTimeout(250);
  }
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  return seen;
}

test('STY-30: a Playtest of the last map of episode 1 goes on to episode 2 (its ending, the next intro, its first map), not the next map in the list', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const A = await fresh(page, 'Playtest transitions');
  const ids = await page.evaluate(async (A) => {
    const sfm = window.sfm;
    const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
    const end1 = seq('Episode One ending');
    const intro2 = seq('Episode Two intro');
    // A spare map the owner made next (in no episode), then the map episode 2 starts on.
    const spare = sfm.addMap('empty', 'Spare map');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const C = sfm.addMap('empty', 'Episode Two map');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const ep1 = sfm.story.addEpisode('Episode One', [A], { ending: end1 });
    const ep2 = sfm.story.addEpisode('Episode Two', [C], { intro: intro2 });
    sfm.story.addCampaign('The Campaign', [ep1, ep2]);
    sfm.switchMap(A);
    return { spare, C };
  }, A);
  // The owner presses Play on map A (the last and only map of episode 1) and walks to the exit.
  await page.getByTestId('play-button').click();
  // STY-45: Play on an episode's first map shows the episode's title card first.
  await expect(page.getByTestId('episode-card-title')).toHaveText('Episode One');
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/STY-30-playtest-done.png` });
  await page.getByTestId('play-next').click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/STY-30-playtest-after-next.png` });
  const after = await page.evaluate(() => ({ screen: window.sfm.shell.screen(), at: window.sfm.shell.position()?.levelId }));
  // Episode 1 is over: its ending plays (or at least the game goes on into episode 2's map, not the spare one).
  expect(after, 'after "Next" on the last map of episode 1 in a Playtest').toEqual({ screen: 'sequence', at: ids.C });
  expect(errors).toEqual([]);
});

test("STY-34: an episode's own flag event runs in that episode, even when an earlier episode set a flag of the same name", async ({ page }) => {
  const errors = collectErrors(page);
  const A = await fresh(page, 'Flags per episode');
  const ids = await page.evaluate(async (A) => {
    const sfm = window.sfm;
    // Episode 1: a conversation whose answer turns "gate_open" on (here: at once, by an event).
    sfm.story.addEvent('Episode 1 gate', 'start', [{ do: 'flag', flag: 'gate_open', on: true }]);
    // Episode 2 (the owner copied the conversation, flag names and all): its own gate opens when ITS flag turns on.
    const B = sfm.addMap('empty', 'Episode Two map');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    sfm.story.addEvent('Episode 2 answer', { time: 1 }, [{ do: 'flag', flag: 'gate_open', on: true }]);
    const gate = sfm.story.addEvent('Episode 2 gate', { flag: 'gate_open' }, [{ do: 'message', text: 'The episode 2 gate opens.' }]);
    const ep1 = sfm.story.addEpisode('Episode One', [A]);
    const ep2 = sfm.story.addEpisode('Episode Two', [B]);
    const camp = sfm.story.addCampaign('Two episodes', [ep1, ep2]);
    sfm.switchMap(A);
    return { B, gate, camp };
  }, A);
  expect(await page.evaluate((c) => window.sfm.play.startGame(`campaign:${c}`), ids.camp)).toBe(true);
  await page.getByTestId('title-new').click();
  await untilPlaying(page);
  await page.evaluate(() => {
    window.sfm.play.simulate({}, 0.5);
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await page.getByTestId('play-next').click();
  await untilPlaying(page);
  expect(await page.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.B);
  const s = await page.evaluate(() => window.sfm.play.simulate({}, 2));
  await page.screenshot({ path: `${SHOTS}/STY-34-episode2-gate.png` });
  expect({ flagsAtStartOfEpisode2: s.story.flags, gateRan: s.story.fired.includes(ids.gate) }, "episode 2's flag event").toEqual({
    flagsAtStartOfEpisode2: ['gate_open'],
    gateRan: true,
  });
  expect(errors).toEqual([]);
});

test("STY-31: a dialogue choice can send the player to another episode (the choice's 'goes to' offers the campaign's episodes)", async ({ page }) => {
  const errors = collectErrors(page);
  const A = await fresh(page, 'Choice to an episode');
  const talk = await page.evaluate(async (A) => {
    const sfm = window.sfm;
    const B = sfm.addMap('empty', 'Lab');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const C = sfm.addMap('empty', 'Docks');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const e1 = sfm.story.addEpisode('Episode One', [A]);
    const e2 = sfm.story.addEpisode('The Lab', [B]);
    const e3 = sfm.story.addEpisode('The Docks', [C]);
    sfm.story.addCampaign('Branches', [e1, e2, e3]);
    sfm.switchMap(A);
    const d = sfm.addDialogue('Crossroads');
    const line = sfm.addLine(d, 'Where now?');
    sfm.addChoice(d, line, 'Go to the docks');
    sfm.addChoice(d, line, 'Go to the lab');
    return d;
  }, A);
  await openTab(page, 'story');
  await page.getByTestId(`story-dialogues-open-${talk}`).click();
  const goto = page.getByTestId('dlg-line-0-choice-0-goto');
  await expect(goto).toBeVisible();
  const options = await goto.locator('option').allTextContents();
  await page.screenshot({ path: `${SHOTS}/STY-31-choice-goes-to.png` });
  // "Go to the docks" must be able to load episode 3 (skipping episode 2): today a choice only goes to a line or the end.
  expect(options.some((o) => /docks/i.test(o)), `the choice's "goes to" options: ${options.join(' | ')}`).toBe(true);
  expect(errors).toEqual([]);
});
