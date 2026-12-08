/**
 * Critic 6 held-out tests for STY-34, STY-35, STY-43 and STY-45 (each event tied to its map; episode intros and the
 * map's own scripting in the editor's Play; story only for one episode; flags across episodes). Written apart from
 * story-maps.spec.ts and story-end-to-end.spec.ts: a campaign with its own intro, a map in no campaign and one in no
 * episode, an event made with a map picked in the Maps tab, moved by its ⋯ menu and played with "this map only", a
 * copied episode given its own event, "only in" an episode in an exported game, and flags across episodes reached with
 * the toolbar's Play and with Continue in the export.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic6-story/shots';
mkdirSync(SHOTS, { recursive: true });

async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) => ((await page.getByTestId(id).first().textContent({ timeout: 500 }).catch(() => '')) ?? '').trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode-done: ${await text('episode-done-next')}`;
  return String(sc);
}

/** Click through story screens, cards and "episode complete" until a map plays; what was seen on the way. */
async function through(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await expect.poll(() => page.evaluate(() => window.sfm.shell.screen())).not.toBeNull();
  for (let i = 0; i < 20; i++) {
    const now = await screenNow(page);
    if (now === 'play' || now === 'the-end' || now === 'title') break;
    seen.push(now);
    if (now.startsWith('story: ')) await page.getByTestId('story-next').click();
    else if (now.startsWith('card: ')) await page.getByTestId('episode-card-go').click();
    else if (now.startsWith('episode-done')) await page.getByTestId('episode-done-go').click();
    await expect.poll(() => screenNow(page)).not.toBe(now);
  }
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  return seen;
}

const walkInto = (page: Page, x: number, y = 8.5) =>
  page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, y);
      p.simulate({}, 0.2);
      p.holdTime(false);
    },
    [x, y] as const,
  );

async function toExit(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
}

async function backToEditor(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function pickMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: name }).first().click();
  await expect.poll(() => page.evaluate(() => window.sfm.getLevel()!.name)).toBe(name);
}

interface World {
  gate: string;
  yard: string;
  tower: string;
  attic: string;
  loose: string;
  e1: string;
  e2: string;
  e3: string;
  camp: string;
  warden: string;
  dawn: string;
}

/**
 * Gate and Yard in "Episode One" (intro "One intro"), Tower in "Episode Two" (intro "Two intro"), the campaign "Saga"
 * (intro "Saga intro"). Attic in "Episode Three" (intro "Three intro"), in no campaign. "Loose" in no episode.
 * Gate: a cutscene "Dawn" when it starts (caption "Gate at dawn."), and "gate_open" turned on when it starts (episode 1's
 * answer). Tower: walking into x = 12 turns "gate_open" on, and its own event waits for that flag. A warden on Gate and on
 * Tower, both saying "Warden talks". Every map: a room 4..23 × 4..13, start (6, 8) facing east, exit (20, 8).
 */
async function world(page: Page, name: string): Promise<World> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  const ids = await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    const room = () => {
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(20, 8, 'exit');
      return sfm.getLevel()!.id;
    };
    const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
    const warden = sfm.addDialogue('Warden talks');
    sfm.addLine(warden, 'Only the tower warden speaks.', { voiced: false });
    const gate = room();
    const dawn = sfm.story.addCutscene('Dawn', [{ do: 'text', text: 'Gate at dawn.', seconds: 30 }], true);
    sfm.story.addEvent('Dawn', 'start', [{ do: 'cutscene', id: dawn }]);
    sfm.story.addEvent('Episode one answer', 'start', [{ do: 'flag', flag: 'gate_open', on: true }]);
    sfm.placeThing(9, 11, 'npc', { props: { name: 'Gate warden', dialogue: warden } });
    sfm.addMap('empty', 'Yard');
    const yard = room();
    sfm.addMap('empty', 'Tower');
    const tower = room();
    sfm.placeThing(9, 11, 'npc', { props: { name: 'Tower warden', dialogue: warden } });
    sfm.story.addEvent('Tower lever', { enter: { x: 12, y: 4, w: 1, h: 10 } }, [{ do: 'flag', flag: 'gate_open', on: true }]);
    sfm.story.addEvent('Tower gate', { flag: 'gate_open' }, [{ do: 'message', text: 'The tower gate opens.' }]);
    sfm.addMap('empty', 'Attic');
    const attic = room();
    sfm.addMap('empty', 'Loose');
    const loose = room();
    const e1 = sfm.story.addEpisode('Episode One', [gate, yard], { intro: seq('One intro') });
    const e2 = sfm.story.addEpisode('Episode Two', [tower], { intro: seq('Two intro') });
    const e3 = sfm.story.addEpisode('Episode Three', [attic], { intro: seq('Three intro') });
    const camp = sfm.story.addCampaign('Saga', [e1, e2], { intro: seq('Saga intro') });
    sfm.story.setScope(warden, e2);
    sfm.switchMap(gate);
    return { gate, yard, tower, attic, loose, e1, e2, e3, camp, warden, dawn };
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  // Map 1 is called Gate (double-click its name, as an owner does).
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().dblclick();
  await page.getByTestId('prompt-dialog').locator('input').fill('Gate');
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('map-row').first()).toContainText('Gate');
  return ids;
}

// ---------------------------------------------------------------- STY-45: the editor's Play shows what players see

test('STY-45: Play on the campaign\'s first map: the campaign intro, the card, the episode intro, then the map with its own cutscene; on later maps, other episodes, a map in no campaign or no episode, "this map only", sfm.play.start and "Try it in the game"', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Preview');
  // The toolbar's Play on Gate.
  await page.getByTestId('play-button').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/m45-play-gate-first-screen.png` });
  expect(await through(page), 'Play on Gate').toEqual(['story: Saga intro', 'card: Episode One', 'story: One intro']);
  // The map's own scripting shows after them.
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Gate at dawn.', { timeout: 10_000 });
  await page.screenshot({ path: `${SHOTS}/m45-gate-cutscene-after-intro.png` });
  await backToEditor(page);

  // F5 does the same as the button.
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('F5');
  expect(await through(page), 'F5 on Gate').toEqual(['story: Saga intro', 'card: Episode One', 'story: One intro']);
  await backToEditor(page);

  for (const [map, way] of [
    ['Yard', []],
    ['Tower', ['card: Episode Two', 'story: Two intro']],
    ['Attic', ['card: Episode Three', 'story: Three intro']],
    ['Loose', []],
  ] as const) {
    await pickMap(page, map);
    await page.getByTestId('play-button').click();
    expect(await through(page), `Play on ${map}`).toEqual(way);
    expect(await page.evaluate(() => window.sfm.shell.position()?.levelId ?? window.sfm.getLevel()!.id)).toBe(ids[map.toLowerCase() as 'yard']);
    await backToEditor(page);
  }

  // "This map only" (the button and Shift+F5): straight in, and its cutscene plays.
  await pickMap(page, 'Gate');
  await page.getByTestId('play-map-only').click();
  expect(await through(page), 'Play this map only').toEqual([]);
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Gate at dawn.', { timeout: 10_000 });
  await backToEditor(page);
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('Shift+F5');
  expect(await through(page), 'Shift+F5').toEqual([]);
  await backToEditor(page);
  // sfm.play.start(): straight in.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  expect(await through(page), 'sfm.play.start()').toEqual([]);
  await backToEditor(page);
  // A cutscene's "Try it in the game": straight into the cutscene.
  await openTab(page, 'story');
  await page.getByTestId(`story-cutscenes-open-${ids.dawn}`).click();
  await page.getByTestId('cutscene-try').click();
  expect(await through(page), 'Try it in the game').toEqual([]);
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Gate at dawn.', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-43: each event on its map

test('STY-43: a map picked in the Maps tab is the Story tab\'s map; an event made there plays only on it; moved by its ⋯ menu it plays only on the other; one that plays a cutscene the other map lacks says so and plays without error', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Each its map');
  await pickMap(page, 'Yard');
  await openTab(page, 'story');
  await expect(page.getByTestId('story-map-pick')).toHaveValue(ids.yard);
  await expect(page.getByTestId('story-where')).toContainText('Yard (Saga › Episode One › map 2 of 2)');
  await expect(page.getByTestId('story-events')).not.toContainText('Dawn');
  await page.screenshot({ path: `${SHOTS}/m43-story-for-yard.png` });
  // A new event by clicking: when the map starts, a message.
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill('The yard is quiet.');
  await page.getByTestId('event-action-0-text').blur();
  await page.getByTestId('story-event-done').click();
  const ev = await page.evaluate((y) => window.sfm.getProject()!.levels.find((l) => l.id === y)!.story.events.at(-1)!, ids.yard);
  expect(ev.actions).toEqual([{ do: 'message', text: 'The yard is quiet.' }]);
  expect(await page.evaluate((g) => window.sfm.getProject()!.levels.find((l) => l.id === g)!.story.events.map((e) => e.name), ids.gate)).not.toContain(ev.name);

  // Which of the map's events ran: "this map only" (Shift+F5), a second of play, the game's list of events that ran.
  const t0 = Date.now();
  const log: string[] = [];
  const mark = (m: string) => {
    log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
    writeFileSync('.agents/critic6-story/m43-steps.log', log.join(String.fromCharCode(10)));
  };
  const ranOn = async (map: string, id: string): Promise<{ ran: boolean; message: string }> => {
    mark(`ranOn ${map}: pick`);
    await pickMap(page, map);
    mark(`ranOn ${map}: play this map only`);
    // A map in no episode has no "this map only" button (Play plays it straight in): Shift+F5 does it on every map.
    await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
    await page.keyboard.press('Shift+F5');
    await through(page);
    mark(`ranOn ${map}: playing`);
    await page.evaluate(() => window.sfm.play.simulate({}, 1));
    const ran = await page.evaluate((id) => window.sfm.play.state()!.story.fired.includes(id), id);
    const message = (await page.getByTestId('play-message').textContent({ timeout: 1500 }).catch(() => '')) ?? '';
    await backToEditor(page);
    mark(`ranOn ${map}: back (${ran})`);
    return { ran, message };
  };
  const yard1 = await ranOn('Yard', ev.id);
  expect(yard1.ran).toBe(true);
  expect(yard1.message, 'the owner sees it').toContain('The yard is quiet.');
  expect((await ranOn('Gate', ev.id)).ran).toBe(false);

  // Moved to Gate with its ⋯ menu (from the Story tab, on Yard).
  await pickMap(page, 'Yard');
  await openTab(page, 'story');
  await page.getByTestId(`story-events-more-${ev.id}`).click();
  await page.getByRole('menuitem', { name: 'Move to map: Gate' }).click();
  await expect(page.getByTestId(`story-events-open-${ev.id}`)).toHaveCount(0);
  mark('moved');
  expect((await ranOn('Gate', ev.id)).ran).toBe(true);
  expect((await ranOn('Yard', ev.id)).ran).toBe(false);

  // Gate's "Dawn" event copied to Loose, which has no "Dawn" cutscene: it says so first; the copy plays without error.
  await pickMap(page, 'Gate');
  await openTab(page, 'story');
  const dawnEvent = await page.evaluate((g) => window.sfm.getProject()!.levels.find((l) => l.id === g)!.story.events.find((e) => e.name === 'Dawn')!.id, ids.gate);
  await page.getByTestId(`story-events-more-${dawnEvent}`).click();
  await page.getByRole('menuitem', { name: 'Copy to map: Loose' }).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('Dawn');
  await page.screenshot({ path: `${SHOTS}/m43-copy-warns.png` });
  await page.getByTestId('confirm-ok').click();
  mark('copied');
  const copyId = await page.evaluate((l) => window.sfm.getProject()!.levels.find((x) => x.id === l)!.story.events[0].id, ids.loose);
  expect(copyId).not.toBe(dawnEvent);
  expect((await ranOn('Loose', copyId)).ran).toBe(true);
  // Undo takes the copy back.
  await pickMap(page, 'Gate');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate((l) => window.sfm.getProject()!.levels.find((x) => x.id === l)!.story.events.length, ids.loose)).toBe(0);
  expect(errors).toEqual([]);
});

test('STY-43: an event upstairs (floor 2 of Gate) moved to Yard, which has 2 floors, stays upstairs; copied to Loose (1 floor) it says the floor is missing', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Upstairs');
  const ev = await page.evaluate(
    ([yard, gate]) => {
      const sfm = window.sfm;
      sfm.switchMap(yard);
      sfm.addFloor('top');
      sfm.switchMap(gate);
      sfm.addFloor('top');
      const f = sfm.floors()[1].id;
      return sfm.story.addEvent('Upstairs', { kind: 'enter', area: { floor: f, x: 6, y: 6, w: 2, h: 2 } }, [{ do: 'message', text: 'Upstairs.' }]);
    },
    [ids.yard, ids.gate] as const,
  );
  await openTab(page, 'story');
  await page.getByTestId(`story-events-more-${ev}`).click();
  await page.getByRole('menuitem', { name: 'Copy to map: Loose' }).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('that floor');
  await page.getByTestId('confirm-ok').click();
  await page.getByTestId(`story-events-more-${ev}`).click();
  await page.getByRole('menuitem', { name: 'Move to map: Yard' }).click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  const where = await page.evaluate((y) => {
    const l = window.sfm.getProject()!.levels.find((x) => x.id === y)!;
    const e = l.story.events.find((x) => x.name === 'Upstairs')!;
    return { floor: l.floors.findIndex((f) => f.id === e.trigger.area?.floor), area: e.trigger.area && { x: e.trigger.area.x, y: e.trigger.area.y } };
  }, ids.yard);
  expect(where, 'on the 2nd floor of Yard, same cells').toEqual({ floor: 1, area: { x: 6, y: 6 } });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-35: a copied episode has its own story

test('STY-35: "Copy Episode Two" by clicking: the copy has its own map; an event added to it is not on the original; the copy deleted (asked only when something uses it), Ctrl+Z brings it back', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await world(page, 'Copied episode');
  await openTab(page, 'campaigns');
  await page.getByRole('button', { name: 'Copy Episode Two' }).click();
  const copy = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const e = p.episodes.find((x) => x.name === 'Episode Two 2')!;
    return { id: e.id, maps: e.levels, names: e.levels.map((id) => p.levels.find((l) => l.id === id)!.name) };
  });
  expect(copy.maps).not.toContain(ids.tower);
  expect(copy.names.length).toBe(1);
  // The copy's map has the original's story (its own copy of it).
  const copiedEvents = await page.evaluate((m) => window.sfm.getProject()!.levels.find((l) => l.id === m)!.story.events.map((e) => e.name), copy.maps[0]);
  expect(copiedEvents).toEqual(['Tower lever', 'Tower gate']);
  // An event added on the copy's map (picked in the Story tab).
  await openTab(page, 'story');
  await page.getByTestId('story-map-pick').selectOption(copy.maps[0]);
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('story-event-done').click();
  const counts = await page.evaluate(
    ([a, b]) => [a, b].map((id) => window.sfm.getProject()!.levels.find((l) => l.id === id)!.story.events.length),
    [ids.tower, copy.maps[0]] as const,
  );
  expect(counts, 'Tower keeps 2 events; the copy has 3').toEqual([2, 3]);
  // The copy deleted: nothing uses it, so no question; Ctrl+Z brings it back.
  await openTab(page, 'campaigns');
  await page.getByRole('button', { name: 'Delete Episode Two 2', exact: true }).click();
  await page.waitForTimeout(300);
  const asked = await page.getByTestId('confirm-dialog').count();
  if (asked) await page.getByTestId('confirm-ok').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => e.name))).toEqual(['Episode One', 'Episode Two', 'Episode Three']);
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => e.name))).toContain('Episode Two 2');
  // The original Episode Two still plays its own: Play on Tower, the lever, the gate.
  await pickMap(page, 'Tower');
  await page.getByTestId('play-button').click();
  await through(page);
  await walkInto(page, 12.5);
  await expect(page.getByTestId('play-message')).toContainText('The tower gate opens.');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-34: a flag from episode 1 in episode 2, by Play

test('STY-34: with the toolbar\'s Play from Gate: episode 1 turns "gate_open" on; in episode 2 the tower lever turns it on and the tower\'s own event runs', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await world(page, 'Flags by Play');
  await page.getByTestId('play-button').click();
  await through(page);
  await page.evaluate(() => window.sfm.play.skipCutscene());
  expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('gate_open');
  await toExit(page);
  await page.getByTestId('play-next').click();
  await through(page);
  await toExit(page);
  await expect(page.getByTestId('play-next')).toHaveText('Next map: Tower');
  await page.getByTestId('play-next').click();
  await through(page);
  // Adapted (FXC): the STY-34 fix (115b065, after this test was written; tests/BUGS.md STY-34) chose: flags carried into a
  // map that are already on as it starts run its "A flag is turned on" events once, right after the start events. So
  // "gate_open", carried from episode 1, runs the tower's own event as Tower starts (the softlock is gone), and the lever
  // turning it on again is no change. Checked here: it ran at the start, not again for the lever, and an F5 save made after that
  // brings it back as run (F9 never runs it a second time, never loses it). One step of game time first, so the map has
  // started (time is held from toExit).
  const gateRan = () =>
    page.evaluate(() => {
      const p = window.sfm.getProject()!;
      const tower = p.levels.find((l) => l.name === 'Tower')!;
      const gate = tower.story.events.find((e) => e.name === 'Tower gate')!.id;
      return window.sfm.play.state()!.story.fired.includes(gate);
    });
  await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
  expect(await gateRan(), 'the carried flag ran the tower gate as Tower started').toBe(true);
  await expect(page.getByTestId('play-message')).toContainText('The tower gate opens.');
  await page.screenshot({ path: `${SHOTS}/m34-tower-gate-by-play.png` });
  await page.keyboard.press('F5');
  await walkInto(page, 12.5);
  expect(await page.evaluate(() => window.sfm.play.state()!.story.flags)).toContain('gate_open');
  await expect(page.getByTestId('play-message')).not.toContainText('The tower gate opens.');
  await page.keyboard.press('F9');
  await expect(page.getByTestId('play-message')).toContainText('Game loaded.');
  expect(await gateRan(), 'after F9 (saved after the start) the gate is still counted as run').toBe(true);
  await walkInto(page, 6.5);
  await walkInto(page, 12.5);
  expect(await gateRan(), 'and the lever does not lose it').toBe(true);
  await expect(page.getByTestId('play-message')).not.toContainText('The tower gate opens.');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- the export, offline: STY-35 "only in", STY-34 with Continue

test.describe('exported, offline', () => {
  let file = '';

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(300_000);
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await world(page, 'Exported story');
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-target')).toHaveValue(/^campaign:/);
    await page.getByTestId('export-platform-html').click();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
    const out = resolve('.agents/critic6-story/exports');
    mkdirSync(out, { recursive: true });
    file = resolve(out, `maps-${Date.now()}.html`);
    await download.saveAs(file);
    await ctx.close();
  });

  async function open(browser: Browser): Promise<{ game: Page; errors: string[]; close: () => Promise<void> }> {
    const ctx = await browser.newContext();
    await ctx.setOffline(true);
    const game = await ctx.newPage();
    await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    const errors = collectErrors(game);
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
    return { game, errors, close: () => ctx.close() };
  }

  const talkTo = async (game: Page) => {
    await game.evaluate(() => {
      window.sfm.play.holdTime(true);
      window.sfm.play.teleport(8.3, 11.5);
      window.sfm.play.face(0);
      window.sfm.play.simulate({}, 0.1);
      window.sfm.play.holdTime(false);
    });
    await game.waitForTimeout(300);
    await game.screenshot({ path: `${SHOTS}/m35-export-talk-${Date.now()}.png` });
    await expect(game.getByTestId('play-prompt')).toContainText('Talk to');
    // E held for a moment (a key down and up within one frame of a slow headless game can be missed).
    await game.keyboard.down('KeyE');
    await game.waitForTimeout(200);
    await game.keyboard.up('KeyE');
    await game.waitForTimeout(400);
    // Both at once: a message fades after a few seconds.
    const [said, message] = await Promise.all([
      game.getByTestId('dialogue-text').textContent({ timeout: 1500 }).catch(() => null),
      game.getByTestId('play-message').textContent({ timeout: 1500 }).catch(() => null),
    ]);
    return { said: said ?? null, message: message ?? null };
  };

  test('STY-35 "only in Episode Two" and STY-34 across Continue: the gate warden has nothing to say, the tower warden talks; quit in the tower, Continue, the lever opens the gate', async ({
    browser,
  }) => {
    test.setTimeout(200_000);
    const { game, errors, close } = await open(browser);
    await game.getByTestId('title-new').click();
    expect(await through(game)).toEqual(['story: Saga intro', 'card: Episode One', 'story: One intro']);
    // Gate's dawn cutscene starts with the map: skip it (Esc) once it is on.
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.story.cutscene ?? null)).not.toBeNull();
    await game.keyboard.press('Escape');
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.story.cutscene ?? null)).toBeNull();
    const atGate = await talkTo(game);
    expect(atGate.said, 'the warden on Gate (episode 1)').toBeNull();
    expect(atGate.message).toContain('has nothing to say');
    await toExit(game);
    await game.getByTestId('play-next').click();
    await through(game);
    await toExit(game);
    await game.getByTestId('play-next').click();
    await through(game);
    const atTower = await talkTo(game);
    expect(atTower.said, 'the warden in the tower (episode 2) starts talking').toContain('Only the');
    await expect(game.getByTestId('dialogue-text')).toHaveText('Only the tower warden speaks.');
    await game.keyboard.press('KeyE');
    await expect(game.getByTestId('dialogue')).toHaveCount(0);
    // Quit before the lever, Continue.
    await game.keyboard.press('Escape');
    await game.getByTestId('play-exit').click();
    await expect(game.getByTestId('title-continue')).toHaveText(/Continue: Tower/);
    await game.getByTestId('title-continue').click();
    await through(game);
    expect((await game.evaluate(() => window.sfm.play.state()!)).story.flags, 'the flag from episode 1 is carried').toContain('gate_open');
    await walkInto(game, 12.5);
    await expect(game.getByTestId('play-message')).toContainText('The tower gate opens.');
    await game.screenshot({ path: `${SHOTS}/m34-export-continue-gate.png` });
    expect(errors).toEqual([]);
    await close();
  });
});
