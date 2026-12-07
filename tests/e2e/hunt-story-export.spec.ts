/**
 * Story overhaul audit (2026-12-07), part 3: the same 2-episode campaign exported with the app's own
 * Export → web page, opened from disk with no network. Every test here fails on the audited build, for the
 * reason its name gives. See docs/qa/STORY_AUDIT.md.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? '.agents/story-audit/shots';
const OUT = resolve('.agents/story-audit/exports');

// (Not serial: each test runs even when the one before fails; a failed test makes beforeAll export again.)

let file = '';
let ids: { A: string; B: string; diary: string; camp: string; radioCut: string };
/** What the editor's Playtest did with the dialogue line that plays a cutscene. */
let playtestRadio: { line: string | null; cutscene: string | null } = { line: null, cutscene: null };

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Story Export Audit', 'empty');
    const A = sfm.getProject()!.levels[0].id;
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
    const diary = sfm.story.addDocument('Diary', { title: 'Day 1', text: 'Episode one diary.' });
    sfm.placeThing(9, 8, 'document', { props: { doc: diary } });
    const B = sfm.addMap('empty', 'Map B');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    // A radio call over the action whose line plays a cutscene (sfm.addLine takes the action; the Playtest plays it).
    const radioCut = sfm.story.addCutscene('Radio shot', [{ do: 'text', text: 'Radio cutscene', seconds: 3 }]);
    const radio = sfm.addDialogue('Radio', { pause: false });
    sfm.addLine(radio, 'Look at this.', { actions: [{ do: 'cutscene', id: radioCut }] });
    sfm.triggerDialogue(radio, { enter: { x: 12, y: 5, w: 2, h: 8 } });
    const ep1 = sfm.story.addEpisode('Episode One', [A], { intro: seq('Episode One intro'), ending: seq('Episode One ending') });
    const ep2 = sfm.story.addEpisode('Episode Two', [B], { intro: seq('Episode Two intro'), ending: seq('Episode Two ending') });
    const camp = sfm.story.addCampaign('Audit Campaign', [ep1, ep2], { intro: seq('Campaign opening') });
    return { A, B, diary, camp, radioCut };
  });
  // The Playtest of map B: the radio line and its cutscene.
  await page.evaluate((b) => window.sfm.switchMap(b), ids.B);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  playtestRadio = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(12.5, 8.5);
    p.simulate({}, 0.3);
    return { line: p.dialogue()?.line.text ?? null, cutscene: p.state()!.story.cutscene };
  });
  await page.evaluate(() => window.sfm.play.stop());
  // Export → web page, playing the campaign.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-target').selectOption(`campaign:${ids.camp}`);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  file = resolve(OUT, `hunt-story-${Date.now()}.html`);
  await download.saveAs(file);
  await ctx.close();
});

/** The exported game in a new browser with no network. */
async function openGame(browser: Browser): Promise<{ game: Page; errors: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, close: () => ctx.close() };
}

/** Click through story slides and episode cards until a map is being played; then hold time. */
async function untilPlaying(game: Page): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const sc = await game.evaluate(() => window.sfm.shell.screen());
    if (sc === 'play' && (await game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) break;
    if (sc === 'episode-done') await game.getByTestId('episode-done-go').click();
    else if (sc !== 'play') await game.evaluate(() => window.sfm.shell.skipStory());
    await game.waitForTimeout(300);
  }
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
}

test('STY-33: a dialogue line that plays a cutscene plays it in the exported game, as it does in the Playtest', async ({ browser }) => {
  test.setTimeout(120_000);
  const { game, errors, close } = await openGame(browser);
  // Episode 2 from the title screen's episode select.
  await game.getByTestId('title-episode-1').click();
  await game.getByTestId('title-new').click();
  await untilPlaying(game);
  expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.B);
  const exported = await game.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(12.5, 8.5);
    p.simulate({}, 0.3);
    return { line: p.dialogue()?.line.text ?? null, cutscene: p.state()!.story.cutscene };
  });
  await game.screenshot({ path: `${SHOTS}/STY-33-export-radio-line.png` });
  expect({ playtest: playtestRadio, exported }).toEqual({
    playtest: { line: 'Look at this.', cutscene: 'Radio shot' },
    exported: { line: 'Look at this.', cutscene: 'Radio shot' },
  });
  expect(errors).toEqual([]);
  await close();
});

test('STY-37: Continue keeps the journal: a document read before quitting is still in it', async ({ browser }) => {
  test.setTimeout(120_000);
  const { game, errors, close } = await openGame(browser);
  await game.getByTestId('title-new').click();
  await untilPlaying(game);
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(8.3, 8.5);
    p.face(0);
    p.use(0.1);
  });
  await expect(game.getByTestId('doc-reader')).toBeVisible();
  await game.getByTestId('doc-close').click();
  expect(await game.evaluate(() => window.sfm.shell.journal())).toEqual([ids.diary]);
  // Quit to the title screen and Continue, as a player who comes back later.
  await game.keyboard.press('Escape');
  await game.getByTestId('play-exit').click();
  await expect(game.getByTestId('title-continue')).toBeVisible();
  await game.getByTestId('title-continue').click();
  await untilPlaying(game);
  await game.keyboard.press('j');
  await game.waitForTimeout(300);
  await game.screenshot({ path: `${SHOTS}/STY-37-journal-after-continue.png` });
  expect(await game.evaluate(() => window.sfm.shell.journal()), 'the journal after Continue').toEqual([ids.diary]);
  expect(errors).toEqual([]);
  await close();
});
