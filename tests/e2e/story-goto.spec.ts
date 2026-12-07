/**
 * Branching between episodes: a dialogue choice "Go to the docks" in episode 1 goes on to episode 3 (skipping 2),
 * with episode 1's ending and episode 3's card and intro, and "Go to the lab" goes on to episode 2. Played as a
 * player would: from the editor's Play button, from the campaign's title screen, in a web export opened with no
 * network, and online in co-op (every player goes there together; deathmatch ignores it).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab } from './helpers';

// Two browsers on one computer (co-op): plain local addresses, so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const SHOTS = process.env.SFM_SHOTS ?? '.agents/story-phase1/shots';

interface Ids {
  cross: string;
  lab: string;
  docks: string;
  e1: string;
  e2: string;
  e3: string;
  camp: string;
  talk: string;
}

/** Where each map's player start is: Crossroads (6, 8), the Lab (12, 6), the Docks (16, 10). */
const STARTS = { cross: [6.5, 8.5], lab: [12.5, 6.5], docks: [16.5, 10.5] } as const;

/**
 * Crossroads (episode 1), Lab (episode 2) and Docks (episode 3) in the campaign "Branches". At the start of
 * Crossroads a dialogue asks "Where now?" with "Go to the docks" and "Go to the lab". `withGoto` false: the choices
 * do not go anywhere yet (the test picks it in the editor).
 */
async function branches(page: Page, name: string, opts: { withGoto?: boolean; multiplayer?: boolean } = {}): Promise<Ids> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(
    async ({ name, withGoto, multiplayer }) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      const room = (x: number, y: number) => {
        sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
        sfm.placePlayerStart(x, y, 0);
        sfm.placeThing(20, 8, 'exit');
        if (multiplayer)
          for (const [sx, sy] of [
            [9, 6],
            [14, 6],
            [9, 11],
            [14, 11],
          ])
            sfm.placeThing(sx, sy, 'start_dm');
        return sfm.getLevel()!.id;
      };
      const cross = room(6, 8);
      sfm.addMap('empty', 'Lab');
      const lab = room(12, 6);
      sfm.addMap('empty', 'Docks');
      const docks = room(16, 10);
      const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
      const e1 = sfm.story.addEpisode('Episode One', [cross], { ending: seq('Episode One ending') });
      const e2 = sfm.story.addEpisode('The Lab', [lab], { intro: seq('Lab intro'), ending: seq('Lab ending') });
      const e3 = sfm.story.addEpisode('The Docks', [docks], { intro: seq('Docks intro') });
      const camp = sfm.story.addCampaign('Branches', [e1, e2, e3]);
      if (multiplayer) sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0 } } });
      sfm.switchMap(cross);
      const talk = sfm.addDialogue('Crossroads');
      const line = sfm.addLine(talk, 'Where now?');
      sfm.addChoice(talk, line, 'Go to the docks', withGoto ? { actions: [{ do: 'goto', episode: e3 }] } : {});
      sfm.addChoice(talk, line, 'Go to the lab', withGoto ? { actions: [{ do: 'goto', episode: e2 }] } : {});
      sfm.triggerDialogue(talk, 'start');
      return { cross, lab, docks, e1, e2, e3, camp, talk };
    },
    { name, withGoto: opts.withGoto !== false, multiplayer: !!opts.multiplayer },
  );
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

/** What the game shows now, as a word and a title ("story: Docks intro"). */
async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) =>
    (
      (await page
        .getByTestId(id)
        .first()
        .textContent({ timeout: 500 })
        .catch(() => '')) ?? ''
    ).trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode complete, next: ${await page.getByTestId('episode-done-next').locator('strong').textContent()}`;
  return String(sc);
}

/** Click on through story slides, "episode complete" and title cards, as a player does, until a map is being played. */
async function throughToPlay(page: Page): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const now = await screenNow(page);
    if (now === 'play') break;
    seen.push(now);
    if (now.startsWith('story: ')) await page.getByTestId('story-next').click();
    else if (now.startsWith('card: ')) await page.getByTestId('episode-card-go').click();
    else if (now.startsWith('episode complete')) await page.getByTestId('episode-done-go').click();
    await expect.poll(() => screenNow(page)).not.toBe(now);
  }
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  return seen;
}

/** The dialogue at the start of Crossroads: the player picks an answer with the mouse. */
async function answer(page: Page, choice: 'Go to the docks' | 'Go to the lab'): Promise<void> {
  await expect(page.getByTestId('dialogue-text')).toHaveText('Where now?', { timeout: 15_000 });
  const i = choice === 'Go to the docks' ? 0 : 1;
  await expect(page.getByTestId(`dialogue-choice-${i}`)).toContainText(choice);
  await page.getByTestId(`dialogue-choice-${i}`).click();
}

/** After the answer the map ends: its score screen offers the place the answer leads to. */
async function nextMap(page: Page, name: string): Promise<void> {
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('play-next')).toHaveText(`Next map: ${name}`);
  const ok = await page.getByTestId('play-next').click({ timeout: 5000 }).then(() => true, () => false); // TEMP-PROBE
  if (!ok) { // TEMP-PROBE
    console.log('DUMP', JSON.stringify(await page.evaluate(() => { // TEMP-PROBE
      const btn = document.querySelector('[data-testid="play-next"]') as HTMLElement; // TEMP-PROBE
      const r = btn.getBoundingClientRect(); // TEMP-PROBE
      const stack = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).slice(0, 6).map((e) => `${e.tagName}.${(e as HTMLElement).className}|${getComputedStyle(e).pointerEvents}|${getComputedStyle(e).visibility}`); // TEMP-PROBE
      const chain: string[] = []; // TEMP-PROBE
      for (let e: HTMLElement | null = btn; e; e = e.parentElement) chain.push(`${e.tagName}.${e.className}|pe=${getComputedStyle(e).pointerEvents}|op=${getComputedStyle(e).opacity}|tf=${getComputedStyle(e).transform}|inert=${e.inert}|sc=${e.scrollTop}`); // TEMP-PROBE
      return { rect: [r.x, r.y, r.width, r.height], win: [innerWidth, innerHeight], stack, chain, active: document.activeElement?.outerHTML.slice(0, 120), lock: !!document.pointerLockElement, dialogs: [...document.querySelectorAll('dialog[open]')].length, top: [...document.querySelectorAll(':modal, :popover-open')].map((e) => e.tagName) }; // TEMP-PROBE
    }))); // TEMP-PROBE
    throw new Error('blocked'); // TEMP-PROBE
  } // TEMP-PROBE
}

/** Is the player standing at (x, y) (the destination map's start)? */
const standsAt = (page: Page, [x, y]: readonly [number, number]) =>
  page.evaluate(([x, y]) => Math.hypot(window.sfm.play.state()!.x - x, window.sfm.play.state()!.y - y) < 4.5, [x, y] as const);

const DOCKS_WAY = ['story: Episode One ending', 'episode complete, next: The Docks', 'card: The Docks', 'story: Docks intro'];
const LAB_WAY = ['story: Episode One ending', 'episode complete, next: The Lab', 'card: The Lab', 'story: Lab intro'];

test('the editor: a choice goes to another episode from its "goes to" drop-down, and Play then takes "Go to the docks" on to episode 3', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await branches(page, 'Choice by clicking', { withGoto: false });
  mkdirSync(SHOTS, { recursive: true });
  await openTab(page, 'story');
  await page.getByTestId(`story-dialogues-open-${ids.talk}`).click();
  const goto0 = page.getByTestId('dlg-line-0-choice-0-goto');
  const options = await goto0.locator('option').allTextContents();
  expect(options).toEqual([
    'The end',
    'Line 1: Where now?',
    'Go to episode: Episode One',
    'Go to episode: The Lab',
    'Go to episode: The Docks',
    'Go to map: Map 1',
    'Go to map: Lab',
    'Go to map: Docks',
  ]);
  expect(await goto0.locator('optgroup').evaluateAll((g) => g.map((x) => (x as HTMLOptGroupElement).label))).toEqual(['Go to episode…', 'Go to map…']);
  await goto0.selectOption({ label: 'Go to episode: The Docks' });
  await page.getByTestId('dlg-line-0-choice-1-goto').selectOption({ label: 'Go to episode: The Lab' });
  await expect(goto0).toHaveValue(`episode:${ids.e3}`);
  await page.getByTestId('dlg-line-0').screenshot({ path: `${SHOTS}/choice-goes-to-episode.png` });
  const saved = await page.evaluate(
    (d) =>
      window.sfm
        .dialogues()
        .find((x) => x.id === d)!
        .lines[0].choices.map((c) => ({ goto: c.goto, actions: c.actions })),
    ids.talk,
  );
  expect(saved).toEqual([
    { goto: null, actions: [{ do: 'goto', episode: ids.e3, level: null, transition: null }] },
    { goto: null, actions: [{ do: 'goto', episode: ids.e2, level: null, transition: null }] },
  ]);
  // Back to a line: the "go to" is taken off again.
  await page.getByTestId('dlg-line-0-choice-1-goto').selectOption({ label: 'The end' });
  expect(await page.evaluate((d) => window.sfm.dialogues().find((x) => x.id === d)!.lines[0].choices[1].actions, ids.talk)).toEqual([]);
  await page.getByTestId('dlg-line-0-choice-1-goto').selectOption({ label: 'Go to episode: The Lab' });
  await page.getByTestId('story-dialogue-done').click();
  // The checker has nothing to say about where the answers go.
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => /^goto-|cutscene-never/.test(p.id)))).toEqual([]);

  // The owner presses Play on Crossroads and answers.
  await page.getByTestId('play-button').click();
  await answer(page, 'Go to the docks');
  await nextMap(page, 'Docks');
  expect(await throughToPlay(page)).toEqual(DOCKS_WAY);
  expect(await page.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 2, level: 0, levelId: ids.docks });
  expect(await standsAt(page, STARTS.docks)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/playtest-docks.png` });
  expect(errors).toEqual([]);
});

test('Play: "Go to the lab" goes on to episode 2; "Play this map only" ends the game on the map instead', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await branches(page, 'Lab by Play');
  await page.getByTestId('play-button').click();
  await answer(page, 'Go to the lab');
  await nextMap(page, 'Lab');
  expect(await throughToPlay(page)).toEqual(LAB_WAY);
  expect(await page.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 1, level: 0, levelId: ids.lab });
  expect(await standsAt(page, STARTS.lab)).toBe(true);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // This map only: the answer still ends the map, and that is the end of the game.
  await page.getByTestId('play-map-only').click();
  await answer(page, 'Go to the docks');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-next')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("from the campaign's title screen: the docks lead to episode 3, the lab to episode 2", async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const ids = await branches(page, 'Title screen branches');
  for (const [choice, name, way, episode, levelId, start] of [
    ['Go to the docks', 'Docks', DOCKS_WAY, 2, ids.docks, STARTS.docks],
    ['Go to the lab', 'Lab', LAB_WAY, 1, ids.lab, STARTS.lab],
  ] as const) {
    expect(await page.evaluate((c) => window.sfm.play.startGame(`campaign:${c}`), ids.camp)).toBe(true);
    await page.getByTestId('title-new').click();
    expect(await throughToPlay(page)).toEqual(['card: Episode One']);
    await answer(page, choice);
    await nextMap(page, name);
    expect(await throughToPlay(page), choice).toEqual(way);
    expect(await page.evaluate(() => window.sfm.shell.position())).toEqual({ episode, level: 0, levelId });
    expect(await standsAt(page, start)).toBe(true);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test.describe('in a web export opened with no network', () => {
  let file = '';
  let ids: Ids;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(300_000);
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage();
    // Exporting reads the app's script again; Chrome's disk cache can fail to keep it (net::ERR_CACHE_WRITE_FAILURE).
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    ids = await branches(page, 'Exported branches');
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    // The export plays the campaign without being told to.
    await expect(page.getByTestId('export-target')).toHaveValue(`campaign:${ids.camp}`);
    await page.getByTestId('export-platform-html').click();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
    const out = resolve(test.info().project.outputDir, 'story-goto-exports');
    mkdirSync(out, { recursive: true });
    file = resolve(out, `branches-${Date.now()}.html`);
    await download.saveAs(file);
    await ctx.close();
  });

  async function openGame(browser: Browser): Promise<{ game: Page; errors: string[]; close: () => Promise<void> }> {
    const ctx = await browser.newContext();
    await ctx.setOffline(true);
    const game = await ctx.newPage();
    const errors = collectErrors(game);
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
    return { game, errors, close: () => ctx.close() };
  }

  test('"Go to the docks": episode 1 ending, episode 3 card and intro, its first map; Continue starts there', async ({ browser }) => {
    test.setTimeout(150_000);
    const { game, errors, close } = await openGame(browser);
    await game.getByTestId('title-new').click();
    expect(await throughToPlay(game)).toEqual(['card: Episode One']);
    await answer(game, 'Go to the docks');
    await nextMap(game, 'Docks');
    expect(await throughToPlay(game)).toEqual(DOCKS_WAY);
    expect(await game.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 2, level: 0, levelId: ids.docks });
    expect(await standsAt(game, STARTS.docks)).toBe(true);
    // Quit and come back later: Continue is on the docks.
    await game.keyboard.press('Escape');
    await game.getByTestId('play-exit').click();
    await expect(game.getByTestId('title-continue')).toHaveText(/Continue: Docks/);
    await game.getByTestId('title-continue').click();
    expect(await throughToPlay(game)).toEqual(['card: The Docks', 'story: Docks intro']);
    expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.docks);
    expect(errors).toEqual([]);
    await close();
  });

  test('"Go to the lab": episode 1 ending, episode 2 card and intro, its first map', async ({ browser }) => {
    test.setTimeout(150_000);
    const { game, errors, close } = await openGame(browser);
    await game.getByTestId('title-new').click();
    expect(await throughToPlay(game)).toEqual(['card: Episode One']);
    await answer(game, 'Go to the lab');
    await nextMap(game, 'Lab');
    expect(await throughToPlay(game)).toEqual(LAB_WAY);
    expect(await game.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 1, level: 0, levelId: ids.lab });
    expect(await standsAt(game, STARTS.lab)).toBe(true);
    expect(errors).toEqual([]);
    await close();
  });
});

test.describe('multiplayer', () => {
  async function openMultiplayer(page: Page, name: string): Promise<void> {
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId('title-multiplayer').click();
    await expect(page.getByTestId('mp-screen')).toBeVisible();
    await page.getByTestId('mp-name').fill(name);
  }

  test('online co-op with one guest: the host answers "Go to the docks" and both players go on to the docks', async ({ page, browser }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    const ids = await branches(page, 'Co-op branches', { multiplayer: true });
    await openMultiplayer(page, 'Hosty');
    await page.getByTestId('mp-host-menu').click();
    await page.getByTestId('mp-mode-coop').click();
    await page.getByTestId('mp-mission').click();
    await page.getByTestId('mp-invite').click();
    const invite = await page.getByTestId('mp-invite-code').inputValue();

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guest = await ctx.newPage();
    const guestErrors = collectErrors(guest);
    await guest.goto('/');
    await expect(guest.getByTestId('home').or(guest.getByTestId('editor'))).toBeVisible();
    await guest.evaluate(async () => {
      await window.sfm.newProject('Guest copy', 'starter-room');
      window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    });
    await openMultiplayer(guest, 'Guesty');
    await guest.getByTestId('mp-join-menu').click();
    await guest.getByTestId('mp-invite-input').fill(invite);
    await guest.getByTestId('mp-make-reply').click();
    const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
    await page.getByTestId('mp-reply-input').fill(reply);
    await page.getByTestId('mp-connect').click();
    await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('mp-start-online').click();
    await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await guest.evaluate(() => window.sfm.play.match()))?.online).toBe('guest');

    // The question shows for both; the host answers.
    await expect(guest.getByTestId('dialogue-text')).toHaveText('Where now?', { timeout: 15_000 });
    await expect(guest.getByTestId('dialogue-host-picks')).toBeVisible();
    await answer(page, 'Go to the docks');
    await expect(page.getByTestId('match-over')).toBeVisible({ timeout: 15_000 });
    await expect(guest.getByTestId('match-over')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('match-next')).toHaveText('Next map: Docks');
    await page.getByTestId('match-next').click();
    // Both on the docks, at its start.
    await expect.poll(() => standsAt(page, STARTS.docks), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => standsAt(guest, STARTS.docks), { timeout: 20_000 }).toBe(true);
    await expect(guest.getByTestId('match-over')).toHaveCount(0);
    expect(ids.docks).toBeTruthy();
    expect(errors).toEqual([]);
    expect(guestErrors).toEqual([]);
    await ctx.close();
  });

  test('deathmatch with a bot: a "go to" when the map starts does nothing', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    const ids = await branches(page, 'Deathmatch branches', { multiplayer: true });
    await page.evaluate((e3) => window.sfm.story.addEvent('Away at once', 'start', [{ do: 'goto', episode: e3 }]), ids.e3);
    await openMultiplayer(page, 'Solo');
    await page.getByTestId('mp-bots-menu').click();
    await page.getByTestId('mp-mode-deathmatch').click();
    await page.getByTestId('mp-bots').fill('1');
    await page.getByTestId('mp-start-bots').click();
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
    const s = await page.evaluate(() => {
      window.sfm.play.holdTime(true);
      return window.sfm.play.simulate({}, 2);
    });
    expect({ fired: s.story.flags.length + s.story.fired.length, over: await page.getByTestId('match-over').count() }).toEqual({ fired: 0, over: 0 });
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
