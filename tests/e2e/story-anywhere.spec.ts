/**
 * Story rows from story critic 6, played the way the owner plays them:
 * - STY-31: a "go to" an episode the campaign leaves out (or a map in no episode) goes there, in Playtest and in the
 *   exported game, and play goes on by that episode's own order; a New episode made while a campaign exists joins it;
 * - STY-34: a flag carried in from an earlier map runs the next map's "A flag is turned on" event as that map starts;
 * - STY-49: Play on the last map shows the episode's and the campaign's endings after the exit;
 * - STY-50: an answer that gives things and goes to another map: they arrive with the player;
 * - STY-51: two people with the same name: renaming one leaves the other's name alone;
 * - STY-52: the only line of someone with answers cannot be deleted (it would take the answers with it);
 * - guards: the first campaign becomes what the export plays; Play on a campaign's first map shows its introduction;
 *   answering "go to" in a conversation, or skipping a cutscene that ends the map, leaves the mouse free for the score
 *   screen;
 * - STY-53 polish: what a story sequence opens or ends; a way back from the Playtest episode card; an answer with no
 *   words; F5 in a text box; mouse-look after a cutscene; a cutscene question on a small phone screen.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/story-anywhere';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/story-anywhere-${name}.png` });

/** A new project; each map one room (inside x 5..22, y 5..12), start at 6,8 facing east, an exit at 20,8. Their ids. */
async function maps(page: Page, names: string[]): Promise<string[]> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async (names) => {
    const sfm = window.sfm;
    await sfm.newProject('Story anywhere', 'empty');
    const out: string[] = [];
    names.forEach((n, i) => {
      if (i > 0) sfm.addMap('empty', n);
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(20, 8, 'exit');
      out.push(sfm.getLevel()!.id);
    });
    sfm.switchMap(out[0]);
    return out;
  }, names);
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

const playing = (page: Page) => expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
const where = (page: Page) => page.evaluate(() => window.sfm.shell.position()?.levelId ?? null);

/** Walk onto the exit (time held), then the score screen. */
async function exitMap(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible();
}

/** On into the next map: past the "Episode complete" screen and the episode's title card, if they show, until it plays. */
async function into(page: Page): Promise<void> {
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  await expect
    .poll(
      async () => {
        for (const id of ['episode-done-go', 'episode-card-go']) {
          const b = page.getByTestId(id);
          if (await b.isVisible()) {
            await b.click().catch(() => {});
            return -1;
          }
        }
        return page.evaluate(() => window.sfm.play.state()?.frames ?? 0);
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(2);
}

/** Save the export of the project as an HTML file and open it offline from the file: its page. */
async function exported(page: Page, browser: Browser, name: string): Promise<{ game: Page; close: () => Promise<void>; errors: string[] }> {
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'story-anywhere');
  mkdirSync(out, { recursive: true });
  const file = resolve(out, `${name}-${Date.now()}.html`);
  await download.saveAs(file);
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, close: () => ctx.close(), errors };
}

/**
 * Gate (episode 1, the campaign's only one) turns met_iris on and sends the player to Episode Two (Tower, Roof), which
 * is in no campaign; Tower greets the player when met_iris is on.
 */
async function sideGame(page: Page): Promise<{ gate: string; tower: string; roof: string; hello: string }> {
  const [gate, tower, roof] = await maps(page, ['Gate', 'Tower', 'Roof']);
  const hello = await page.evaluate(
    ([gate, tower, roof]) => {
      const sfm = window.sfm;
      const e1 = sfm.story.addEpisode('Episode One', [gate]);
      const e2 = sfm.story.addEpisode('Episode Two', [tower, roof]);
      sfm.story.addCampaign('The Game', [e1]);
      sfm.switchMap(gate);
      sfm.story.addEvent('Iris', 'start', [{ do: 'flag', flag: 'met_iris', on: true }]);
      const floor = sfm.floors()[0].id;
      sfm.story.addEvent('Up the tower', { kind: 'enter', area: { floor, x: 14, y: 5, w: 1, h: 8 } }, [
        { do: 'goto', episode: e2, level: null, transition: null },
      ]);
      sfm.switchMap(tower);
      const hello = sfm.story.addEvent('Iris waves', { kind: 'flag', flag: 'met_iris' }, [{ do: 'message', text: 'Iris waves from the stairs.' }]);
      sfm.switchMap(gate);
      return hello;
    },
    [gate, tower, roof],
  );
  return { gate, tower, roof, hello };
}

/** Through Gate into Episode Two: Tower (Iris waves as it starts), then Roof, then the end. */
async function playsSide(page: Page, ids: { tower: string; roof: string; hello: string }, test: boolean): Promise<void> {
  await into(page);
  await playing(page);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(14.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible();
  await expect(page.getByTestId('play-next')).toContainText('Tower');
  await page.getByTestId('play-next').click();
  await into(page);
  await playing(page);
  expect(await where(page)).toBe(ids.tower);
  const s = await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    return window.sfm.play.simulate({}, 0.3);
  });
  expect(s.story.flags).toContain('met_iris');
  expect(s.story.fired).toContain(ids.hello);
  await expect(page.getByTestId('play-message')).toContainText('Iris waves from the stairs.');
  await exitMap(page);
  await expect(page.getByTestId('play-next')).toContainText('Roof');
  await page.getByTestId('play-next').click();
  await into(page);
  expect(await where(page)).toBe(ids.roof);
  await exitMap(page);
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-next')).toHaveCount(0);
  await expect(page.getByTestId('play-from-start')).toContainText(test ? 'Play from the start' : 'Continue');
}

test('STY-31/34: a "go to" an episode in no campaign goes there and on through it, with the carried flag, in Playtest and the export', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  const ids = await sideGame(page);
  // The checker: Gate's "go to" is a note (played all the same, then the game ends); Tower's flag event is explained.
  const gateNotes = await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}: ${p.message}`));
  expect(gateNotes).toContain(
    'info: The event "Up the tower" goes to the episode "Episode Two", which is not in the campaign "The Game": it is played there all the same, and the game ends after its last map.',
  );
  await page.evaluate((id) => window.sfm.switchMap(id), ids.tower);
  const towerNotes = await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}: ${p.message}`));
  expect(towerNotes).toContain(
    'info: The event "Iris waves" waits for the flag "met_iris", which only other maps turn on: when it is already on as this map starts (carried from an earlier map), the event runs then, once.',
  );
  expect(towerNotes.some((n) => n.includes('never get to it'))).toBe(false);
  await page.evaluate((id) => window.sfm.switchMap(id), ids.gate);

  await page.getByTestId('play-button').click();
  await playsSide(page, ids, true);
  await shot(page, 'sty31-playtest-end');
  await page.getByTestId('play-done-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);

  const g = await exported(page, browser, 'side');
  await g.game.getByTestId('title-new').click();
  await playsSide(g.game, ids, false);
  expect(g.errors).toEqual([]);
  await g.close();
});

test('STY-31: Continue after a "go to" outside the campaign comes back to that map in the exported game', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const ids = await sideGame(page);
  const g = await exported(page, browser, 'continue');
  const game = g.game;
  await game.getByTestId('title-new').click();
  await into(game);
  await playing(game);
  await game.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(14.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await game.getByTestId('play-next').click();
  await into(game);
  await playing(game);
  expect(await where(game)).toBe(ids.tower);
  await game.reload();
  await expect(game.getByTestId('title-continue')).toContainText('Tower');
  await game.getByTestId('title-continue').click();
  await into(game);
  expect(await where(game)).toBe(ids.tower);
  await exitMap(game);
  await expect(game.getByTestId('play-next')).toContainText('Roof');
  expect(g.errors).toEqual([]);
  await g.close();
});

test('STY-31: a New episode made while there is one campaign joins it; with two, a note says it is in none', async ({ page }) => {
  const errors = collectErrors(page);
  const [gate] = await maps(page, ['Gate', 'Yard']);
  await page.evaluate((gate) => {
    const e1 = window.sfm.story.addEpisode('Episode One', [gate]);
    window.sfm.story.addCampaign('The Game', [e1]);
  }, gate);
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  await expect(page.getByTestId('episode-dialog')).toBeVisible();
  await page.getByTestId('episode-done').click();
  const p = await page.evaluate(() => window.sfm.getProject()!);
  expect(p.campaigns[0].episodes).toEqual(p.episodes.map((e) => e.id));
  await expect(page.getByTestId('toasts')).toContainText('is in the campaign "The Game" too');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes.length)).toBe(1);
  expect(await page.evaluate(() => window.sfm.getProject()!.campaigns[0].episodes.length)).toBe(1);
  // Two campaigns: it joins neither, and says so.
  await page.evaluate(() => window.sfm.story.addCampaign('Another', []));
  await page.getByTestId('episode-new').click();
  await page.getByTestId('episode-done').click();
  await expect(page.getByTestId('toasts')).toContainText('is in no campaign yet');
  expect(await page.evaluate(() => window.sfm.getProject()!.campaigns.map((c) => c.episodes.length))).toEqual([1, 0]);
  expect(errors).toEqual([]);
});

test('STY-49: Play on the last map shows the episode ending, then the campaign ending, then the end', async ({ page }) => {
  const errors = collectErrors(page);
  const [gate] = await maps(page, ['Gate']);
  await page.evaluate((gate) => {
    const sfm = window.sfm;
    const end = sfm.story.addSequence('Episode end', [{ title: 'Episode One is over', text: 'The gate closes behind you.' }]);
    const fin = sfm.story.addSequence('Campaign end', [{ title: 'The end of the game', text: 'Thanks for playing.' }]);
    const e1 = sfm.story.addEpisode('Episode One', [gate], { ending: end });
    sfm.story.addCampaign('The Game', [e1], { ending: fin, titleCards: false });
  }, gate);
  await page.getByTestId('play-button').click();
  await playing(page);
  await exitMap(page);
  const main = page.getByTestId('play-from-start');
  await expect(main).toContainText('Continue to the ending');
  await shot(page, 'sty49-last-map');
  await main.click();
  await expect(page.getByTestId('story-sequence')).toContainText('Episode One is over');
  await page.getByTestId('story-skip').click();
  await expect(page.getByTestId('story-sequence')).toContainText('The end of the game');
  await page.getByTestId('story-skip').click();
  await expect(page.getByTestId('the-end')).toBeVisible();
  await page.getByTestId('the-end-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('STY-50: an answer that gives a shotgun and the red key and goes to the next map: both arrive with the player', async ({ page }) => {
  const errors = collectErrors(page);
  const [gate, yard] = await maps(page, ['Gate', 'Yard']);
  await page.evaluate(
    ([gate, yard]) => {
      const sfm = window.sfm;
      sfm.story.addEpisode('Episode One', [gate, yard]);
      sfm.switchMap(gate);
      const d = sfm.addDialogue('Quartermaster');
      const ask = sfm.addLine(d, 'Take these and go.');
      sfm.addChoice(d, ask, 'Thanks', {
        goto: null,
        actions: [
          { do: 'give', item: 'weapon_shotgun' },
          { do: 'give', item: 'key_red' },
          { do: 'goto', episode: null, level: yard, transition: null },
        ],
      });
      sfm.story.addEvent('Talk', 'start', [{ do: 'dialogue', id: d }]);
    },
    [gate, yard],
  );
  await page.getByTestId('play-button').click();
  await into(page);
  await playing(page);
  await expect(page.getByTestId('dialogue')).toBeVisible();
  await page.evaluate(() => window.sfm.play.choose(0));
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.getByTestId('play-next').click();
  await into(page);
  expect(await where(page)).toBe(yard);
  const s = await page.evaluate(() => window.sfm.play.state()!);
  expect(s.owned).toContain('shotgun');
  expect(s.keys).toContain('red');
  expect(errors).toEqual([]);
});

/** Place someone at (x, 8), name them and write their first line in their Properties panel. */
async function person(page: Page, x: number, name: string, line: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, x, 8);
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await page.getByTestId('prop-npc-name').fill(name);
  await page.getByTestId('prop-npc-name').blur();
  await page.getByTestId('talk-line-0').fill(line);
  await page.getByTestId('talk-line-0').blur();
  await page.keyboard.press('Escape');
}

/** The name over a person's lines. */
const nameOver = (page: Page, x: number) =>
  page.evaluate((x) => {
    const p = window.sfm.getProject()!;
    const t = window.sfm.getLevel()!.floors[0].things.find((q) => q.type === 'npc' && Math.floor(q.x) === x)!;
    const d = p.story.dialogues.find((q) => q.id === t.props.dialogue)!;
    return p.story.speakers.find((s) => s.id === d.lines[0].speaker)?.name ?? null;
  }, x);

test('STY-51: two people called "Guard": renaming one renames only their own lines', async ({ page }) => {
  const errors = collectErrors(page);
  await maps(page, ['Gate']);
  await page.evaluate(() => window.sfm.setView({ zoom: 26, x: 20, y: 20 }));
  await person(page, 10, 'Guard', 'Halt.');
  await person(page, 14, 'Guard', 'Move along.');
  expect([await nameOver(page, 10), await nameOver(page, 14)]).toEqual(['Guard', 'Guard']);
  await page.keyboard.press('v');
  await clickCell(page, 10, 8);
  await page.getByTestId('prop-npc-name').fill('Guard Ana');
  await page.getByTestId('prop-npc-name').blur();
  await expect.poll(() => nameOver(page, 10)).toBe('Guard Ana');
  expect(await nameOver(page, 14)).toBe('Guard');
  await shot(page, 'sty51-two-guards');
  // Alone with a speaker, a rename still renames it (no new speaker).
  const before = await page.evaluate(() => window.sfm.getProject()!.story.speakers.length);
  await page.getByTestId('prop-npc-name').fill('Ana');
  await page.getByTestId('prop-npc-name').blur();
  await expect.poll(() => nameOver(page, 10)).toBe('Ana');
  expect(await page.evaluate(() => window.sfm.getProject()!.story.speakers.length)).toBe(before);
  expect(errors).toEqual([]);
});

test('STY-52: the only line of someone with answers cannot be deleted; without answers it can', async ({ page }) => {
  const errors = collectErrors(page);
  await maps(page, ['Gate']);
  await page.evaluate(() => window.sfm.setView({ zoom: 26, x: 20, y: 20 }));
  await person(page, 10, 'Mara', 'Will you help me?');
  await page.keyboard.press('v');
  await clickCell(page, 10, 8);
  await page.getByTestId('talk-add-answer').click();
  await page.getByTestId('talk-answer-0-text').fill('Yes');
  await page.getByTestId('talk-answer-0-text').blur();
  const del = page.getByTestId('talk-line-0-delete');
  await expect(del).toBeDisabled();
  await expect(del).toHaveAttribute('data-tip', /delete them first/);
  await expect(page.getByTestId('talk-answer-0')).toBeVisible();
  // With a second line, either line can go; the answers stay.
  await page.getByTestId('talk-add-line').click();
  await page.getByTestId('talk-line-1').fill('Please?');
  await page.getByTestId('talk-line-1').blur();
  await expect(del).toBeEnabled();
  await del.click();
  await expect(page.getByTestId('talk-line-0')).toHaveValue('Please?');
  await expect(page.getByTestId('talk-answer-0')).toBeVisible();
  await expect(page.getByTestId('talk-line-0-delete')).toBeDisabled();
  // No answers: the only line can go.
  await page.getByTestId('talk-answer-0-delete').click();
  await expect(page.getByTestId('talk-line-0-delete')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('the first campaign made becomes what the export plays; deleting it plays every map again', async ({ page }) => {
  const [gate] = await maps(page, ['Gate']);
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.export.play)).toBe('maps');
  const camp = await page.evaluate((gate) => window.sfm.story.addCampaign('The Game', [window.sfm.story.addEpisode('Episode One', [gate])]), gate);
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.export.play)).toBe(`campaign:${camp}`);
  await page.evaluate(() => window.sfm.story.addCampaign('Second', []));
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.export.play)).toBe(`campaign:${camp}`);
  await openTab(page, 'campaigns');
  await page.getByLabel('Delete The Game').click();
  const confirm = page.getByTestId('confirm-ok');
  if (await confirm.isVisible({ timeout: 1000 }).catch(() => false)) await confirm.click();
  const second = await page.evaluate(() => window.sfm.getProject()!.campaigns[0].id);
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.export.play)).toBe(`campaign:${second}`);
});

test("Play on a campaign's first map shows the campaign's introduction, then the episode's card", async ({ page }) => {
  const errors = collectErrors(page);
  const [gate, yard] = await maps(page, ['Gate', 'Yard']);
  await page.evaluate(
    ([gate, yard]) => {
      const sfm = window.sfm;
      const intro = sfm.story.addSequence('Opening', [{ title: 'The Signal', text: 'It started with a hum.' }]);
      const e1 = sfm.story.addEpisode('Episode One', [gate, yard]);
      sfm.story.addCampaign('The Game', [e1], { intro });
      sfm.switchMap(gate);
    },
    [gate, yard],
  );
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('story-sequence')).toContainText('It started with a hum.');
  await page.getByTestId('story-skip').click();
  await expect(page.getByTestId('episode-card-title')).toHaveText('Episode One');
  await page.getByTestId('episode-card-go').click();
  await playing(page);
  await page.evaluate(() => window.sfm.play.stop());
  // Not on the second map.
  await page.evaluate((yard) => window.sfm.switchMap(yard), yard);
  await page.getByTestId('play-button').click();
  await playing(page);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('skipping a cutscene that ends the map leaves the mouse free for the score screen', async ({ page }) => {
  const errors = collectErrors(page);
  await maps(page, ['Gate']);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const floor = sfm.floors()[0].id;
    const cut = sfm.story.addCutscene('Leaving', [
      { do: 'camera', floor, x: 12, y: 8, angle: 0, pitch: 0, seconds: 2 },
      { do: 'wait', seconds: 6 },
      { do: 'end' },
    ]);
    sfm.story.addEvent('Go', { kind: 'enter', area: { floor, x: 10, y: 5, w: 1, h: 8 } }, [{ do: 'cutscene', id: cut }]);
  });
  await page.getByTestId('play-button').click();
  await playing(page);
  const locked = () => page.evaluate(() => document.pointerLockElement?.getAttribute('data-testid') ?? null);
  await page.getByTestId('play-canvas').click();
  await expect.poll(locked, 'mouse-look').toBe('play-canvas');
  await page.evaluate(() => window.sfm.play.teleport(10.5, 8.5));
  const skip = page.getByTestId('cutscene-skip');
  await expect(skip).toBeVisible();
  await page.mouse.move(0, 0);
  // The cutscene wants the mouse for its Skip button.
  await expect.poll(locked).toBe(null);
  await skip.click();
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await locked(), 'the mouse on the score screen').toBe(null);
  await page.getByTestId('play-again').click();
  await playing(page);
  expect(errors).toEqual([]);
});

test('answering "go to" in a conversation with mouse-look on leaves the mouse free for the score screen', async ({ page }) => {
  const errors = collectErrors(page);
  const [, yard] = await maps(page, ['Gate', 'Yard']);
  await page.evaluate((yard) => {
    const sfm = window.sfm;
    // Over the action (the game goes on), so after the answer its reply is said while the map is already ending.
    const d = sfm.addDialogue('Lift', { pause: false });
    const ask = sfm.addLine(d, 'Going down?');
    const reply = sfm.addLine(d, 'Hold on tight, the lift is old and the yard is a long way down.', { next: 'end' });
    sfm.addChoice(d, ask, 'Down to the yard', { goto: reply, actions: [{ do: 'goto', episode: null, level: yard, transition: null }] });
    sfm.addChoice(d, ask, 'Not yet', { goto: null });
    sfm.triggerDialogue(d, { enter: { x: 10, y: 5, w: 1, h: 8 } });
  }, yard);
  await page.getByTestId('play-button').click();
  await playing(page);
  const locked = () => page.evaluate(() => document.pointerLockElement?.getAttribute('data-testid') ?? null);
  await page.getByTestId('play-canvas').click();
  await expect.poll(locked, 'mouse-look').toBe('play-canvas');
  await page.evaluate(() => window.sfm.play.teleport(10.5, 8.5));
  const answer = page.getByTestId('dialogue-choice-0');
  await expect(answer).toBeVisible();
  // The question wants the mouse.
  await expect.poll(locked).toBe(null);
  await answer.click();
  // While the reply is said the map is ending: mouse-look does not come back only to be let go for the score screen.
  await expect(page.getByTestId('dialogue')).toContainText('Hold on tight');
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('dialogue')).toContainText('Hold on tight');
  expect(await locked(), 'the mouse while the reply is said').toBe(null);
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  expect(await locked(), 'the mouse on the score screen').toBe(null);
  await expect(page.getByTestId('play-next')).toContainText('Yard');
  await page.getByTestId('play-next').click();
  await into(page);
  expect(await where(page)).toBe(yard);
  expect(errors).toEqual([]);
});

test('STY-53: the Story tab says which campaign or episode opens or ends with a story sequence', async ({ page }) => {
  const errors = collectErrors(page);
  const [gate] = await maps(page, ['Gate']);
  const ids = await page.evaluate((gate) => {
    const sfm = window.sfm;
    const intro = sfm.story.addSequence('Opening', [{ title: 'The Signal', text: 'It started with a hum.' }]);
    const end = sfm.story.addSequence('Closing', [{ title: 'Over', text: 'Quiet again.' }]);
    const spare = sfm.story.addSequence('Spare', [{ title: 'Spare', text: 'Not used.' }]);
    const e1 = sfm.story.addEpisode('Episode One', [gate], { ending: end });
    sfm.story.addCampaign('The Game', [e1], { intro });
    return { intro, end, spare };
  }, gate);
  await openTab(page, 'story');
  await expect(page.getByTestId(`story-seqs-used-${ids.intro}`)).toHaveText('Used as: the campaign "The Game" introduction');
  await expect(page.getByTestId(`story-seqs-used-${ids.end}`)).toHaveText('Used as: the episode "Episode One" ending');
  await expect(page.getByTestId(`story-seqs-used-${ids.spare}`)).toHaveText('Not used on a map yet');
  expect(errors).toEqual([]);
});

test('STY-53: the Playtest episode card has a way back to the editor: a button, and Esc', async ({ page }) => {
  const errors = collectErrors(page);
  const [gate] = await maps(page, ['Gate']);
  await page.evaluate((gate) => window.sfm.story.addCampaign('The Game', [window.sfm.story.addEpisode('Episode One', [gate])]), gate);
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('episode-card')).toBeVisible();
  await expect(page.getByTestId('episode-card-back')).toHaveText(/Back to the editor/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('episode-card')).toHaveCount(0);
  await page.getByTestId('play-button').click();
  await page.getByTestId('episode-card-back').click();
  await expect(page.getByTestId('episode-card')).toHaveCount(0);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('STY-53: an answer with no words shows as "…" in the game, and the checker says so', async ({ page }) => {
  const errors = collectErrors(page);
  await maps(page, ['Gate']);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const d = sfm.addDialogue('Mara');
    const ask = sfm.addLine(d, 'Will you help me?');
    sfm.addChoice(d, ask, 'Yes');
    sfm.addChoice(d, ask, '');
    sfm.story.addEvent('Talk', 'start', [{ do: 'dialogue', id: d }]);
  });
  const problems = await page.evaluate(() => window.sfm.problems().map((p) => p.message));
  expect(problems).toContain('The dialogue "Mara" has an answer with no words (after "Will you help me?"): the player sees only its number.');
  await page.getByTestId('play-button').click();
  await playing(page);
  await expect(page.getByTestId('dialogue-choice-1')).toHaveText('2 …');
  expect(errors).toEqual([]);
});

test('STY-53: F5 in a text box plays (keeping what was typed) instead of reloading; the key list has F5 and Shift+F5', async ({ page }) => {
  const errors = collectErrors(page);
  await maps(page, ['Gate']);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByTestId('settings-dialog')).toContainText('Shift+F5');
  await expect(page.getByTestId('settings-dialog')).toContainText('Play this map only');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-dialog')).toHaveCount(0);
  await page.evaluate(() => window.sfm.setView({ zoom: 26, x: 20, y: 20 }));
  await person(page, 10, 'Mara', 'Hello.');
  await page.keyboard.press('v');
  await clickCell(page, 10, 8);
  await page.evaluate(() => ((window as unknown as { stillHere: boolean }).stillHere = true));
  await page.getByTestId('prop-npc-name').fill('Mara Vance');
  await page.getByTestId('prop-npc-name').press('F5');
  await playing(page);
  expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await nameOver(page, 10)).toBe('Mara Vance');
  expect(errors).toEqual([]);
});

test('STY-53: a cutscene that ends by itself gives mouse-look back (or says to click)', async ({ page }) => {
  const errors = collectErrors(page);
  await maps(page, ['Gate']);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const floor = sfm.floors()[0].id;
    const cut = sfm.story.addCutscene('Look', [
      { do: 'camera', floor, x: 12, y: 8, angle: 0, pitch: 0, seconds: 1 },
      { do: 'wait', seconds: 1 },
    ]);
    sfm.story.addEvent('Look', { kind: 'enter', area: { floor, x: 10, y: 5, w: 1, h: 8 } }, [{ do: 'cutscene', id: cut }]);
  });
  await page.getByTestId('play-button').click();
  await playing(page);
  const locked = () => page.evaluate(() => document.pointerLockElement?.getAttribute('data-testid') ?? null);
  await page.getByTestId('play-canvas').click();
  await expect.poll(locked, 'mouse-look').toBe('play-canvas');
  await page.evaluate(() => window.sfm.play.teleport(10.5, 8.5));
  await expect(page.getByTestId('cutscene-skip')).toBeVisible();
  await expect.poll(locked).toBe(null);
  await expect(page.getByTestId('cutscene-skip')).toHaveCount(0, { timeout: 15_000 });
  await expect
    .poll(async () => (await locked()) ?? ((await page.getByTestId('play-hint').isVisible()) ? await page.getByTestId('play-hint').innerText() : 'nothing'))
    .toMatch(/^play-canvas$|Click to look around/);
  expect(errors).toEqual([]);
});

for (const [w, h] of [
  [640, 360],
  [568, 320],
]) {
  test(`STY-53: at ${w}x${h} a cutscene question starts at its first line`, async ({ page }) => {
    const errors = collectErrors(page);
    await maps(page, ['Gate']);
    await page.evaluate(() => {
      const sfm = window.sfm;
      const d = sfm.addDialogue('Council');
      const ask = sfm.addLine(
        d,
        'The council asks you to choose the road for the caravan before the sun goes down over the hills, and before the wolves come down from the snow. The scouts have not come back, the river is high after the rain, and the elder will not say which way is safe.',
      );
      for (const a of ['The northern pass', 'The river road', 'The old forest track', 'Back to the city walls', 'Wait for the scouts', 'Ask the elder'])
        sfm.addChoice(d, ask, a);
      const cut = sfm.story.addCutscene('Council', [{ do: 'dialogue', id: d }]);
      sfm.story.addEvent('Council', 'start', [{ do: 'cutscene', id: cut }]);
    });
    await page.setViewportSize({ width: w, height: h });
    await page.getByTestId('play-button').click();
    await expect(page.getByTestId('dialogue-choices')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
    await page.waitForTimeout(300);
    const t = await page.getByTestId('dialogue-text').evaluate((el) => ({ top: el.scrollTop, over: el.scrollHeight > el.clientHeight + 1 }));
    await shot(page, `sty53-question-${w}x${h}`);
    expect(t.over, 'the question does not fit (so it scrolls)').toBe(true);
    expect(t.top, 'scrolled to its first line').toBe(0);
    expect(errors).toEqual([]);
  });
}
