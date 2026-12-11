/**
 * Critic 7 (story): held-out tests for STY-48 (Friendly), STY-41 (keys the story gives), STY-46/47 (an episode's own
 * events, in co-op too), ACC-1, ACC-3, ACC-4, ACC-5, ACC-6 and ACC-7.
 *
 * Everything is made the way the owner makes it: New project, the library tabs, clicks on the map, the Properties
 * panel, the Story and Episodes tabs, Game settings, Backup, Export. window.sfm is only used to read what happened
 * (getLevel, problems, play.state) and to drive the running game (teleport, face, simulate, fire, use, damage), plus
 * play.startGame to reach the title screen's Multiplayer menu (the editor has no button for it).
 * Tests whose names start with "NEW BUG" show bugs found in this round: they fail until those are fixed.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { clickCell, collectErrors, newProject, openTab, markMapsFor, titleButton, type MpMode } from './helpers';

const DIR = resolve('.agents/critic7-story');
const SHOTS = resolve(DIR, 'shots');
mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/heldout-${name}.png` });

// ---------------------------------------------------------------- helpers (clicks and typing)

async function home(page: Page, touch = 'off'): Promise<void> {
  await page.addInitScript((t) => localStorage.setItem('sfm.play.touch', t), touch);
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
}

async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

async function select(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await clickCell(page, x, y);
}

async function placeCreature(page: Page, search: string, kind: string, x: number, y: number): Promise<string> {
  await openTab(page, 'enemies');
  await page.getByTestId('things-enemies-search').fill(search);
  await page.getByTestId(`thing-${kind}`).click();
  await clickCell(page, x, y);
  const id = await page.evaluate(
    ([t, cx, cy]) =>
      window.sfm
        .getLevel()!
        .floors[0].things.find((q) => q.type === t && Math.floor(q.x) === cx && Math.floor(q.y) === cy)?.id ?? null,
    [kind, x, y] as const,
  );
  expect(id, `${kind} placed at ${x},${y}`).not.toBeNull();
  return id!;
}

async function placeObject(page: Page, tab: string, kind: string, x: number, y: number): Promise<void> {
  await page.keyboard.press('Escape');
  await openTab(page, tab);
  await page.getByTestId(`thing-${kind}`).click();
  await clickCell(page, x, y);
  await page.keyboard.press('Escape');
}

async function gameSettings(page: Page, tab: string): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await clickCell(page, 44, 44);
  await page.getByTestId('open-game-settings').click();
  const tabs = page.getByTestId('game-settings-tabs');
  if (!(await tabs.getByText(tab, { exact: true }).isVisible())) await page.getByTestId('gs-basics-note').getByRole('button').click();
  await tabs.getByText(tab, { exact: true }).click();
}

/** New event (on the map, or the episode picked in Story for) with a trigger and one message. */
async function messageEvent(page: Page, newId: string, trigger: string, text: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId(newId).click();
  await page.getByTestId('event-trigger').selectOption(trigger);
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill(text);
  await page.getByTestId('event-action-0-text').press('Enter');
}

async function backup(page: Page, name: string): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Backup', exact: true }).click()]);
  const file = resolve(DIR, name);
  await download.saveAs(file);
  return file;
}

async function importSfm(page: Page, file: string, touch = 'off'): Promise<void> {
  await home(page, touch);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(file);
  const ask = page.getByTestId('confirm-dialog');
  await expect(page.getByTestId('editor').or(ask).first()).toBeVisible({ timeout: 60_000 });
  if (await ask.isVisible().catch(() => false)) await ask.getByRole('button', { name: /replace/i }).click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
}

/** After a page reload: the editor (straight away, or from the home screen's project card). */
async function backToEditor(page: Page): Promise<void> {
  for (let i = 0; i < 120; i++) {
    if (await page.getByTestId('editor').isVisible()) return;
    if (await page.getByTestId('project-card').first().isVisible())
      await page
        .getByTestId('project-card')
        .first()
        .click({ timeout: 2000 })
        .catch(() => {});
    await page.waitForTimeout(500);
  }
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playing(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

/** Click on through title cards, story screens and score screens until a map plays (or the game ends). */
async function through(page: Page): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const sc = await page.evaluate(() => window.sfm.shell?.screen?.() ?? 'play');
    if (sc === 'card') await page.getByTestId('episode-card-go').click();
    else if (sc === 'sequence') await page.getByTestId('story-next').click();
    else if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
    else if (sc === 'play' && (await page.evaluate(() => window.sfm.play.state()?.frames ?? 0)) > 2) return;
    else await page.waitForTimeout(300);
  }
}

/** The toolbar's Export → web page, saved; then opened from the file with no network in a fresh browser. */
async function exportOffline(page: Page, browser: Browser, name: string): Promise<{ game: Page; ctx: BrowserContext; errors: string[] }> {
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(DIR, `${name}-${Date.now()}.html`);
  await download.saveAs(file);
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, ctx, errors };
}

// ---------------------------------------------------------------- STY-48: the camp

/** Inside the starter room is x 18…29, y 19…27; the start is at (19, 23) facing east. */
const FRIENDS: Record<string, [string, string, number, number]> = {
  zombie: ['', 'enemy_zombie', 21, 20],
  soldier: ['', 'enemy_soldier', 21, 26],
  warlord: ['', 'enemy_boss', 27, 20],
  demonlord: ['demon lord', 'enemy_boss_demon_lord', 27, 26],
  orc: ['orc', 'enemy_fantasy_orc', 24, 20],
  tiger: ['tiger', 'enemy_tiger', 24, 26],
};
const CAMP = resolve(DIR, 'heldout-camp.sfm');
const lineOf = (k: string) => `Hello from ${k}.`;

/**
 * The camp, made by hand: six creatures made Friendly (name and a line each), one real enemy (asleep, sight 1) placed
 * first, a spare enemy the Easy enemy count (0) leaves out, an exit, "every enemy is defeated → All clear.",
 * multiplayer on. Saved as a backup for the other tests.
 */
async function buildCamp(page: Page): Promise<Record<string, string>> {
  await home(page);
  await newProject(page, 'Friends', 'starter-room');
  const ids: Record<string, string> = {};
  ids.target = await placeCreature(page, '', 'enemy_zombie', 29, 23);
  ids.spare = await placeCreature(page, '', 'enemy_zombie', 29, 27);
  for (const [k, [q, t, x, y]] of Object.entries(FRIENDS)) ids[k] = await placeCreature(page, q, t, x, y);
  for (const [x, y] of [
    [29, 23],
    [29, 27],
  ] as const) {
    await select(page, x, y);
    await page.getByTestId('prop-enemy-ambush').check({ force: true });
    await type(page, 'prop-enemy-sight', '1');
  }
  for (const [k, [, , x, y]] of Object.entries(FRIENDS)) {
    await select(page, x, y);
    await expect(page.getByTestId('prop-enemy-friendly'), `${k}: the Friendly switch is there`).toBeVisible();
    await page.getByTestId('prop-enemy-friendly').check({ force: true });
    await expect(page.getByTestId('prop-enemy-friendly')).toBeChecked();
    // A friend has no boss switch or ambush.
    await expect(page.getByTestId('prop-enemy-boss')).toHaveCount(0);
    await expect(page.getByTestId('prop-enemy-ambush')).toHaveCount(0);
    await type(page, 'prop-npc-name', `Friend ${k}`);
    await type(page, 'talk-line-0', lineOf(k));
  }
  await placeObject(page, 'objects', 'exit', 18, 19);
  await messageEvent(page, 'story-events-new', 'all_killed', 'All clear.');
  await page.getByTestId('story-event-done').click();
  await gameSettings(page, 'Difficulty');
  await page.getByTestId('gs-edit-difficulty').getByRole('radio').first().click();
  await type(page, 'gs-diff-enemyCount', '0');
  const tabs = page.getByTestId('game-settings-tabs');
  if (!(await tabs.getByText('Multiplayer', { exact: true }).isVisible())) await page.getByTestId('gs-basics-note').getByRole('button').click();
  await tabs.getByText('Multiplayer', { exact: true }).click();
  await page.getByTestId('gs-mp-advanced').check({ force: true });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  return ids;
}

const campIds = async (page: Page): Promise<Record<string, string>> =>
  page.evaluate((spots) => {
    const things = window.sfm.getLevel()!.floors[0].things;
    const at = (x: number, y: number) => things.find((t) => t.type.startsWith('enemy_') && Math.floor(t.x) === x && Math.floor(t.y) === y)!.id;
    const out: Record<string, string> = { target: at(29, 23), spare: at(29, 27) };
    for (const [k, v] of Object.entries(spots)) out[k] = at(v[2], v[3]);
    return out;
  }, FRIENDS);

/** The checks in a running game. `spare`: the spare enemy is there (not on Easy with the enemy count at 0). */
async function friendsPlay(page: Page, ids: Record<string, string>, label: string, spare: boolean): Promise<void> {
  await playing(page);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const here = await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => `${e.id}:${e.counts}`));
  const want = [`${ids.target}:true`, ...(spare ? [`${ids.spare}:true`] : []), ...Object.keys(FRIENDS).map((k) => `${ids[k]}:false`)];
  expect(here.sort(), `${label}: every friend is there and counts as no enemy`).toEqual(want.sort());

  // Up close to each friend for 12 seconds (firing at the west wall behind the player, where no one stands, by the
  // two in the west column): never hurt. Nobody (the player, a bot) hurts a friend meanwhile.
  const friendHealth = () =>
    page.evaluate((fs) => Object.fromEntries(fs.map((id) => [id, window.sfm.play.state()!.enemies.find((q) => q.id === id)!.health])), Object.keys(FRIENDS).map((k) => ids[k]));
  const healthBefore = await friendHealth();
  for (const [k, [, , fx]] of Object.entries(FRIENDS)) {
    const r = await page.evaluate(
      ([id, shoot]) => {
        const p = window.sfm.play;
        const e = p.state()!.enemies.find((q) => q.id === id)!;
        const before = p.state()!.health;
        p.teleport(e.x - 1.2, e.y);
        p.face(180);
        let s = p.state()!;
        let boss = false;
        for (let i = 0; i < 12; i++) {
          if (shoot) p.fire(0.1);
          s = p.simulate({}, 1);
          boss = boss || !!document.querySelector('[data-testid="play-boss"]');
        }
        return { before, after: s.health, boss };
      },
      [ids[k], fx === 21] as const,
    );
    expect(r.after, `${label}: ${k} never hurts the player`).toBe(r.before);
    expect(r.boss, `${label}: no boss bar for ${k}`).toBe(false);
  }
  expect(await friendHealth(), `${label}: no friend was hurt (by the player's shots at the wall, or a bot)`).toEqual(healthBefore);
  if (label === 'coop') {
    const m = await page.evaluate(() => window.sfm.play.match()!);
    expect(m.fighters.length).toBeGreaterThan(1);
    for (const f of m.fighters) expect(f.dead, `${label}: ${f.name} alive`).toBe(false);
  }
  // Each one talks (walk up, Use). Friends stroll about, so another one may stand in between: up to 4 tries.
  for (const k of Object.keys(FRIENDS)) {
    const said = await page.evaluate(
      ([id, want]) => {
        const p = window.sfm.play;
        const heard: (string | null)[] = [];
        // From the west, the east, then above and below (each way round): someone may stand on one side.
        const sides = [
          [-1.1, 0, 0],
          [1.1, 0, 180],
          [0, -1.1, 90],
          [0, -1.1, 270],
          [0, 1.1, 270],
          [0, 1.1, 90],
        ];
        for (const [dx, dy, a] of sides) {
          const e = p.state()!.enemies.find((q) => q.id === id)!;
          p.teleport(e.x + dx, e.y + dy);
          p.face(a);
          p.use(0.1);
          heard.push(p.dialogue()?.line.text ?? null);
          for (let i = 0; i < 6 && p.dialogue(); i++) p.dialogueNext();
          if (heard[heard.length - 1] === want) break;
          p.simulate({}, 0.6);
        }
        return heard;
      },
      [ids[k], lineOf(k)] as const,
    );
    expect(said, `${label}: ${k} talks`).toContain(lineOf(k));
  }
  // Every enemy (the target, and the spare when there) is killed: "All clear." though every friend lives; 1 or 2 kills.
  const kills = await page.evaluate(
    (foes) => {
      const p = window.sfm.play;
      // The pistol, from right beside each enemy: no friend that strolls near gets the shot (a shotgun blast would hit one).
      for (const id of foes)
        for (let i = 0; i < 80; i++) {
          const e = p.state()!.enemies.find((q) => q.id === id)!;
          if (e.health <= 0) break;
          p.teleport(e.x - 0.9, e.y);
          p.face(0);
          p.fire(0.05);
          p.simulate({}, 0.4);
        }
      const s = p.simulate({}, 1);
      return { kills: s.kills, foesLeft: s.enemies.filter((e) => e.counts && e.health > 0).length, friendsAlive: s.enemies.filter((e) => !e.counts && e.health > 0).length };
    },
    spare ? [ids.target, ids.spare] : [ids.target],
  );
  // In co-op the bots may have killed the enemy first: the player's kills are then fewer.
  if (label === 'coop') expect({ ...kills, kills: 0 }).toEqual({ kills: 0, foesLeft: 0, friendsAlive: 6 });
  else expect(kills).toEqual({ kills: spare ? 2 : 1, foesLeft: 0, friendsAlive: 6 });
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await expect(page.getByTestId('play-message')).toContainText('All clear.', { timeout: 10_000 });
  await shot(page, `sty48-${label}-all-clear`);
}

test('STY-48: six kinds made Friendly by hand (zombie, soldier, Warlord, Demon lord, orc, tiger) talk, never hurt, are no enemies and are never thinned: Playtest on Easy, bot co-op, offline export', async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await buildCamp(page);
  await backup(page, 'heldout-camp.sfm');
  const ids = await campIds(page);
  // Nothing in the map check about it (only the "too tall" notes for the two big ones).
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info'))).toEqual([]);

  // Playtest, switched to Easy in the pause menu.
  await page.getByTestId('play-button').click();
  await playing(page);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-difficulty-easy').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.enemies.length ?? 0), { timeout: 60_000 }).toBe(7);
  await friendsPlay(page, ids, 'playtest-easy', false);
  // The score screen at the exit: 1 enemy of 1.
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(18.5, 19.5);
    window.sfm.play.simulate({}, 0.5);
    window.sfm.play.holdTime(false);
  });
  await expect(page.getByTestId('play-done-kills')).toHaveText('1 / 1', { timeout: 15_000 });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Co-op with bots, on Easy.
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(page, 'coop');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton('coop')).click();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-difficulty').selectOption('easy');
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await friendsPlay(page, ids, 'coop', false);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);

  // The exported game, offline, on its usual difficulty (Medium: the spare is there too).
  const { game, ctx, errors: gameErrors } = await exportOffline(page, browser, 'heldout-camp');
  await game.getByTestId('title-new').click();
  await through(game);
  await friendsPlay(game, ids, 'export', true);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});

test('STY-48: shooting a friend: it runs, then dies; no kill is counted and "every enemy" still waits for the enemy', async ({ page }) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await importSfm(page, CAMP);
  const ids = await campIds(page);
  await page.getByTestId('play-button').click();
  await playing(page);
  const r = await page.evaluate((id) => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.give('shotgun');
    const modes: string[] = [];
    for (let i = 0; i < 30; i++) {
      const e = p.state()!.enemies.find((q) => q.id === id)!;
      if (e.health <= 0) break;
      p.teleport(e.x - 2, e.y);
      p.face(0);
      p.fire(0.05);
      const s = p.simulate({}, 0.4);
      modes.push(s.enemies.find((q) => q.id === id)!.mode);
    }
    const s = p.simulate({}, 1);
    return { modes, kills: s.kills, health: s.health, dead: s.enemies.find((q) => q.id === id)!.health <= 0 };
  }, ids.soldier);
  expect(r.dead).toBe(true);
  expect(r.modes, 'it runs when hurt').toContain('flee');
  expect(r.kills, 'a friend is no kill').toBe(0);
  expect(r.health, 'it never fought back').toBe(100);
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('play-message').filter({ hasText: 'All clear.' })).toHaveCount(0);
  await shot(page, 'sty48-friend-shot');
  expect(errors).toEqual([]);
});

test('STY-48: Friendly off and on again with undo and redo keeps the name and line; horde and deathmatch with bots run without the friends', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await importSfm(page, CAMP);
  const props = (x: number, y: number) =>
    page.evaluate(([cx, cy]) => window.sfm.getLevel()!.floors[0].things.find((t) => Math.floor(t.x) === cx && Math.floor(t.y) === cy)!.props, [x, y] as const);
  await select(page, 21, 26);
  await page.getByTestId('prop-enemy-friendly').uncheck({ force: true });
  expect((await props(21, 26)).friendly).toBeUndefined();
  await expect(page.getByTestId('talk-section')).toHaveCount(0);
  await expect(page.getByTestId('prop-enemy-ambush')).toBeVisible();
  await page.keyboard.press('Control+z');
  expect((await props(21, 26)).friendly).toBe(true);
  await page.keyboard.press('Control+y');
  expect((await props(21, 26)).friendly).toBeUndefined();
  await page.getByTestId('prop-enemy-friendly').check({ force: true });
  await expect(page.getByTestId('talk-line-0')).toHaveValue(lineOf('soldier'));
  await expect(page.getByTestId('prop-npc-name')).toHaveValue('Friend soldier');

  for (const mode of ['horde', 'deathmatch']) {
    // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
    await markMapsFor(page, mode as MpMode);
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId(titleButton(mode as MpMode)).click();
    await page.getByTestId('mp-name').fill('Tester');
    await page.getByTestId('mp-bots-menu').click();
    await page.getByTestId(`mp-mode-${mode}`).click();
    await page.getByTestId('mp-start-bots').click();
    await expect(page.getByTestId('play-view')).toBeVisible();
    await playing(page);
    await page.waitForTimeout(4000);
    const friends = await page.evaluate(() => window.sfm.play.state()!.enemies.filter((e) => !e.counts).length);
    expect(friends, `${mode}: no story, so no friends`).toBe(0);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  }
  expect(errors).toEqual([]);
});

test('NEW BUG (STY-48): a friend made an enemy, the project saved and opened again, then made Friendly again has lost its line', async ({ page }) => {
  test.setTimeout(200_000);
  await importSfm(page, CAMP);
  await select(page, 21, 26);
  await page.getByTestId('prop-enemy-friendly').uncheck({ force: true });
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toContainText('saved', { timeout: 15_000 });
  await page.reload();
  await backToEditor(page);
  await select(page, 21, 26);
  await page.getByTestId('prop-enemy-friendly').check({ force: true });
  await shot(page, 'newbug-friend-line-lost');
  // Before saving, turning it on again brings the line back (see the test above); after a reload it is an empty box,
  // and the words sit unused in Story → Dialogues ("Friend soldier talks").
  await expect(page.getByTestId('talk-line-0')).toHaveValue(lineOf('soldier'));
});

test('NEW BUG (STY-48): touch controls with auto-fire shoot a friend the player is only looking at', async ({ page }) => {
  test.setTimeout(200_000);
  // The player's own options: on-screen controls on, auto-fire on.
  await page.addInitScript(() => localStorage.setItem('sfm.play.layout', JSON.stringify({ autoFire: true, aimAssist: true })));
  await importSfm(page, CAMP, 'on');
  const ids = await campIds(page);
  await page.getByTestId('play-button').click();
  await playing(page);
  const r = await page.evaluate((id) => {
    const p = window.sfm.play;
    p.holdTime(true);
    const e = p.state()!.enemies.find((q) => q.id === id)!;
    p.teleport(e.x - 3, e.y);
    p.face(0);
    let s = p.state()!;
    for (let i = 0; i < 20; i++) s = p.simulate({}, 0.25);
    return { before: e.health, after: s.enemies.find((q) => q.id === id)!.health, shots: s.shots };
  }, ids.orc);
  await shot(page, 'newbug-autofire-friend');
  expect(r.shots, 'the player never pressed fire').toBe(0);
  expect(r.after).toBe(r.before);
});

test('STY-48: an old project with no Friendly anywhere has the same enemies, counted the same, on Easy, Medium and Hard as in the app before the switch (f0b6f5e)', async ({
  page,
  browser,
}) => {
  test.setTimeout(400_000);
  const sfm = resolve('.agents/acceptance/signal-below-08-m03-story.sfm');
  const census = async (p: Page, url: string) => {
    await p.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    await p.goto(url, { timeout: 120_000 });
    await expect(p.getByTestId('home').or(p.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
    if (await p.getByTestId('editor').isVisible()) await p.getByRole('button', { name: 'Open', exact: true }).click();
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByTestId('import-project').click()]);
    await chooser.setFiles(sfm);
    await expect(p.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
    const out: Record<string, string[]> = {};
    for (const id of await p.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.id))) {
      await p.evaluate((l) => window.sfm.switchMap(l), id);
      expect(await p.evaluate(() => window.sfm.play.start(30_000))).toBe(true);
      for (const d of ['easy', 'medium', 'hard'] as const) {
        expect(await p.evaluate((dd) => window.sfm.play.setDifficulty(dd, 30_000), d)).toBe(true);
        out[`${id}/${d}`] = await p.evaluate(() =>
          window.sfm.play
            .state()!
            .enemies.map((e) => `${e.id}:${e.type}:${e.counts}`)
            .sort(),
        );
      }
      await p.evaluate(() => window.sfm.play.stop());
    }
    return out;
  };
  const now = await census(page, '/');
  const ctx = await browser.newContext();
  const old = await census(await ctx.newPage(), pathToFileURL(resolve(DIR, 'old/sfm-f0b6f5e.html')).href);
  await ctx.close();
  expect(Object.keys(now).length).toBe(9);
  expect(now).toEqual(old);
});

// ---------------------------------------------------------------- STY-41: keys the story gives

/** Two Rooms: the door at (28, 21) locked red (Properties → Needs key), an exit in the far room. */
async function lockedRooms(page: Page): Promise<void> {
  await home(page);
  await newProject(page, 'Keys', 'two-rooms');
  await select(page, 28, 21);
  await page.getByRole('radio', { name: 'Red', exact: true }).click();
  await placeObject(page, 'objects', 'exit', 38, 21);
}

/** A person at (x, y) whose answer "Yes please." gives the red key (written in their Properties). */
async function guard(page: Page, x: number, y: number): Promise<void> {
  await placeObject(page, 'story', 'npc', x, y);
  await select(page, x, y);
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await type(page, 'prop-npc-name', 'Guard');
  await type(page, 'talk-line-0', 'Need this?');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-0-text', 'Yes please.');
  await page.getByTestId('talk-answer-0-does').selectOption('give');
  await page.getByTestId('talk-answer-0-give').selectOption('key_red');
  await page.keyboard.press('Escape');
}

const keyWarnings = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .problems()
      .map((p) => p.id.split(':')[0])
      .filter((id) => id === 'locked-no-key' || id === 'exit-unreachable'),
  );

/** Talk to the guard, answer, open the red door with Use, walk to the exit: the map is finished. */
async function guardPlays(page: Page): Promise<void> {
  await playing(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(10.9, 21.5);
    p.face(0);
    p.use(0.1);
    const line = p.dialogue()?.line.text ?? null;
    p.dialogueNext();
    p.choose(0);
    for (let i = 0; i < 5 && p.dialogue(); i++) p.dialogueNext();
    const keys = p.simulate({}, 0.5).keys;
    p.teleport(27.3, 21.5);
    p.face(0);
    p.use(0.2);
    let s = p.simulate({}, 1.5);
    for (let i = 0; i < 40 && !s.finished; i++) {
      s = p.simulate({ forward: 1 }, 0.25);
      if (s.x > 30) p.teleport(38.5, 21.5);
    }
    return { line, keys, finished: s.finished };
  });
  expect(r).toEqual({ line: 'Need this?', keys: ['red'], finished: true });
}

test('STY-41: the guard whose answer gives the red key: the map check stops reporting the door as soon as the answer is written; play and the offline export get through', async ({
  page,
  browser,
}) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await lockedRooms(page);
  expect(await keyWarnings(page)).toEqual(['locked-no-key', 'exit-unreachable']);
  await guard(page, 12, 21);
  await shot(page, 'sty41-guard-written');
  // The owner looks at Problems now: nothing about the red door.
  expect(await keyWarnings(page), 'right after writing the answer').toEqual([]);
  // (FXC: with no problems left the panel shows "No problems on this map" instead of the list, so look for either.)
  await expect(page.getByTestId('problem-list').or(page.getByTestId('no-problems'))).toBeVisible();
  await expect(page.getByTestId('problem-list').filter({ hasText: 'red' })).toHaveCount(0, { timeout: 3000 });

  await page.getByTestId('play-button').click();
  await guardPlays(page);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  const { game, ctx, errors: gameErrors } = await exportOffline(page, browser, 'heldout-keys');
  await game.getByTestId('title-new').click();
  await through(game);
  await guardPlays(game);
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});

test('STY-41: the map check counts the guard only while he is there; any map edit after writing the answer shows the real state, and undo of that edit brings back the stale warning', async ({
  page,
}) => {
  test.setTimeout(200_000);
  await lockedRooms(page);
  await guard(page, 12, 21);
  const afterAnswer = await keyWarnings(page);
  await placeObject(page, 'objects', 'pickup_health', 9, 18);
  expect(await keyWarnings(page), 'after an unrelated map edit').toEqual([]);
  await page.keyboard.press('Control+z');
  const afterUndo = await keyWarnings(page);
  // The guard deleted: nothing starts his dialogue, so the door is reported again.
  await select(page, 12, 21);
  await page.keyboard.press('Delete');
  expect(await keyWarnings(page), 'nobody gives the key now').toEqual(['locked-no-key', 'exit-unreachable']);
  // What the owner saw before touching the map, and after undoing an unrelated edit: the same answer must give the same check.
  expect({ afterAnswer, afterUndo }).toEqual({ afterAnswer: [], afterUndo: [] });
});

test('NEW BUG (STY-41): a guard who stands behind the very door his key opens: the map check says nothing, though the door, the guard and the exit cannot be reached', async ({
  page,
}) => {
  test.setTimeout(200_000);
  await lockedRooms(page);
  await guard(page, 34, 21);
  await placeObject(page, 'objects', 'pickup_health', 9, 18);
  // STY-67: since the map checker gates Play (DQA-11..14), a map whose locked door can never open is not
  // played at all: Play is refused and names the door (the guard behind it is never reached). Before that
  // gate this test played the map and found the guard's nav distance -1.
  await page.getByTestId('play-button').click();
  const notice = page.getByTestId('notice-dialog');
  await expect(notice.getByText('Not ready to play yet')).toBeVisible();
  await expect(notice).toContainText('The red door at (28, 21) never opens');
  await expect(page.getByTestId('play-view')).toBeHidden();
  await shot(page, 'newbug-guard-behind-door');
  await notice.getByRole('button', { name: 'OK' }).click();
  expect(await keyWarnings(page)).toEqual(['locked-no-key', 'exit-unreachable']);
});

test('STY-41: a cutscene with a "give the red key" step, played by an event at the start: no warning, and the key is had in play', async ({ page }) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await lockedRooms(page);
  await openTab(page, 'story');
  await page.getByTestId('story-cutscenes-new').click();
  await page.getByTestId('cutscene-add-kind').selectOption('give');
  await page.getByTestId('cutscene-add-step').click();
  await page.locator('[data-testid^="cutscene-step-0"][data-testid$="give"]').selectOption('key_red');
  await page.getByTestId('story-cutscene-done').click();
  // Played by nothing yet: the map check says so (it never plays).
  expect(await page.evaluate(() => window.sfm.problems().some((p) => p.id.startsWith('cutscene-never-plays')))).toBe(true);
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('cutscene');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-cut').selectOption({ index: 1 });
  await page.getByTestId('story-event-done').click();
  expect(await keyWarnings(page)).toEqual([]);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => p.id))).toEqual([]);
  await page.getByTestId('play-button').click();
  await playing(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.keys), { timeout: 15_000 }).toEqual(['red']);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-46, STY-47, ACC-1: an episode's own events

async function addMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await page.getByTestId('new-map-dialog').locator('input.text-input').fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
  await placeObject(page, 'objects', 'exit', 29, 23);
}

async function goMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: name }).first().click();
  await expect.poll(() => page.evaluate(() => window.sfm.getLevel()!.name)).toBe(name);
}

const NIGHTS = resolve(DIR, 'heldout-nights.sfm');

/**
 * Map 1, Yard, Tower in "Night"; Beach in "Day"; Loose in none. Night's own event: when the map starts, "Night falls."
 * and a flag night_seen. A document only for Night, opened at the start of Tower and of Beach (each map's own event).
 */
async function buildNights(page: Page): Promise<void> {
  await home(page);
  await newProject(page, 'Nights', 'starter-room');
  await placeObject(page, 'objects', 'exit', 29, 23);
  for (const n of ['Yard', 'Tower', 'Beach', 'Loose']) await addMap(page, n);
  // ACC-1: the first New episode takes Map 1 (being edited) only.
  await goMap(page, 'Map 1');
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  const maps = page.getByTestId('episode-maps').locator('.ordered-name');
  await expect(maps).toHaveText(['Map 1']);
  await type(page, 'episode-name', 'Night');
  for (const m of ['Yard', 'Tower']) {
    await page.getByTestId('episode-maps-add-choice').selectOption({ label: m });
    await page.getByTestId('episode-maps-add').click();
  }
  await expect(maps).toHaveText(['Map 1', 'Yard', 'Tower']);
  await page.getByTestId('episode-done').click();
  // ACC-1: Map 1 is in Night now: the next New episode starts empty.
  await page.getByTestId('episode-new').click();
  await expect(maps).toHaveCount(0);
  await type(page, 'episode-name', 'Day');
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Beach' });
  await page.getByTestId('episode-maps-add').click();
  await page.getByTestId('episode-done').click();

  // STY-46: Story for → Episode: Night → New episode event.
  await openTab(page, 'story');
  await page.getByTestId('story-map-pick').selectOption({ label: 'Episode: Night' });
  await expect(page.getByTestId('story-where')).toContainText('The episode Night (3 maps)');
  await page.getByTestId('story-episode-events-new').click();
  await expect(page.getByTestId('event-episode-note')).toBeVisible();
  // Only what works on every map.
  const triggers = await page
    .getByTestId('event-trigger')
    .locator('option')
    .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  expect(triggers.sort()).toEqual(['all_killed', 'finish', 'flag', 'start', 'time']);
  const actions = await page
    .getByTestId('event-add-kind')
    .locator('option')
    .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  for (const one of ['door', 'show', 'hide', 'cutscene', 'teleport', 'spawn']) expect(actions, one).not.toContain(one);
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill('Night falls.');
  await page.getByTestId('event-action-0-text').press('Enter');
  await page.getByTestId('event-add-kind').selectOption('flag');
  await page.getByTestId('event-add-action').click();
  const flagBox = page.locator('[data-testid^="event-action-1"] input').first();
  await flagBox.fill('night_seen');
  await flagBox.press('Enter');
  await shot(page, 'sty46-episode-event');
  await page.getByTestId('story-event-done').click();
  // A document only for Night.
  await page.getByTestId('story-map-pick').selectOption({ label: 'Tower' });
  await page.getByTestId('story-docs-new').click();
  await page.getByTestId('doc-scope').selectOption({ label: 'Only in Night' });
  await type(page, 'doc-title-input', 'Night log');
  // The event's document picker lists documents by name (not title): name it too.
  await type(page, 'doc-name', 'Night log');
  await page.getByTestId('story-doc-done').click();
  for (const m of ['Tower', 'Beach']) {
    await page.getByTestId('story-map-pick').selectOption({ label: m });
    await page.getByTestId('story-events-new').click();
    await page.getByTestId('event-trigger').selectOption('start');
    await page.getByTestId('event-add-kind').selectOption('document');
    await page.getByTestId('event-add-action').click();
    await page.getByTestId('event-action-0-doc').selectOption({ label: 'Night log' });
    await page.getByTestId('story-event-done').click();
  }
  // Multiplayer on (for co-op).
  await gameSettings(page, 'Multiplayer');
  await page.getByTestId('gs-mp-advanced').check({ force: true });
  await page.keyboard.press('Escape');
}

const nightEventId = (page: Page) => page.evaluate(() => window.sfm.getProject()!.episodes.find((e) => e.name === 'Night')!.story!.events[0].id);

test('ACC-1 + STY-46: an episode event made by clicking runs on each of Night\'s three maps and on no other, in Playtest; undo and redo work on it', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await buildNights(page);
  await backup(page, 'heldout-nights.sfm');
  const ev = await nightEventId(page);
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => `${e.name}:${e.levels.length}`))).toEqual(['Night:3', 'Day:1']);
  // Not on any map's own list.
  expect(await page.evaluate((id) => window.sfm.getProject()!.levels.some((l) => l.story.events.some((e) => e.id === id)), ev)).toBe(false);
  // Undo the flag action (one step), redo it.
  await openTab(page, 'story');
  await page.getByTestId('story-map-pick').selectOption({ label: 'Episode: Night' });
  const count = () => page.evaluate(() => window.sfm.getProject()!.episodes[0].story?.events[0]?.actions.length ?? 0);
  expect(await count()).toBe(2);
  await page.getByTestId(`story-episode-events-open-${ev}`).click();
  await page.getByTestId('event-add-kind').selectOption('sound');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('story-event-done').click();
  expect(await count()).toBe(3);
  await page.getByTestId('undo-button').click();
  expect(await count()).toBe(2);
  await page.getByTestId('redo-button').click();
  expect(await count()).toBe(3);
  await page.getByTestId('undo-button').click();

  for (const [m, runs] of [
    ['Map 1', true],
    ['Yard', true],
    ['Tower', true],
    ['Beach', false],
    ['Loose', false],
  ] as const) {
    await page.getByTestId('story-map-pick').selectOption({ label: m });
    await page.getByTestId('play-button').click();
    await through(page);
    await playing(page);
    await page.evaluate(() => window.sfm.play.simulate({}, 1));
    const st = await page.evaluate(() => window.sfm.play.state()!.story);
    expect(st.fired.includes(ev), `${m}: Night's event ran`).toBe(runs);
    expect(st.flags.includes('night_seen'), `${m}: the flag`).toBe(runs);
    if (runs) await expect(page.getByTestId('play-message')).toContainText('Night falls.', { timeout: 5000 });
    // The Night-only log: opens on Tower (Night), not on Beach (Day).
    if (m === 'Tower') await expect(page.getByTestId('doc-reader')).toBeVisible({ timeout: 5000 });
    if (m === 'Beach') await expect(page.getByTestId('doc-reader')).toHaveCount(0);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('STY-46: in the exported game, offline, from New game: the episode event runs on Night\'s maps and not on Day\'s', async ({ page, browser }) => {
  test.setTimeout(400_000);
  await importSfm(page, NIGHTS);
  const ev = await nightEventId(page);
  const names = await page.evaluate(() => Object.fromEntries(window.sfm.getProject()!.levels.map((l) => [l.id, l.name])));
  const { game, ctx, errors } = await exportOffline(page, browser, 'heldout-nights');
  await game.getByTestId('title-new').click();
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await through(game);
    if ((await game.evaluate(() => window.sfm.shell?.screen?.())) !== 'play') break;
    const here = await game.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
    await game.evaluate(() => window.sfm.play.simulate({}, 1));
    const fired = await game.evaluate((id) => window.sfm.play.state()!.story.fired.includes(id), ev);
    seen.push(`${names[here!]}:${fired}`);
    // Close a document if one opened, then to the exit.
    if (await game.getByTestId('doc-close').isVisible().catch(() => false)) await game.getByTestId('doc-close').click();
    await game.evaluate(() => {
      window.sfm.play.holdTime(true);
      window.sfm.play.teleport(29.5, 23.5);
      window.sfm.play.simulate({}, 0.5);
      window.sfm.play.holdTime(false);
    });
    const next = game.getByTestId('play-next');
    if (await next.isVisible({ timeout: 10_000 }).catch(() => false)) await next.click();
    else break;
  }
  await game.screenshot({ path: `${SHOTS}/heldout-sty46-export-last.png` });
  expect(seen.slice(0, 4)).toEqual(['Map 1:true', 'Yard:true', 'Tower:true', 'Beach:false']);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('STY-47: co-op with bots: Night\'s event runs on Tower and not on Beach; the Night-only log opens on Tower, not on Beach', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await importSfm(page, NIGHTS);
  const ev = await nightEventId(page);
  for (const [m, runs] of [
    ['Tower', true],
    ['Beach', false],
  ] as const) {
    // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
    await markMapsFor(page, 'coop');
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId(titleButton('coop')).click();
    await page.getByTestId('mp-name').fill('Tester');
    await page.getByTestId('mp-bots-menu').click();
    await page.getByTestId('mp-mode-coop').click();
    await page.getByTestId('mp-mission').click();
    // Spec 1 §6.7: the map is picked from cards (radio buttons named after the map).
    await page.getByTestId('mp-map').getByRole('radio', { name: m, exact: true }).click();
    await expect(page.getByTestId('mp-map').getByRole('radio', { name: m, exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('mp-start-bots').click();
    await expect(page.getByTestId('play-view')).toBeVisible();
    await playing(page);
    await page.waitForTimeout(1500);
    const st = await page.evaluate(() => window.sfm.play.state()!.story);
    expect(st.fired.includes(ev), `co-op ${m}: Night's event`).toBe(runs);
    if (runs) {
      await expect(page.getByTestId('doc-reader')).toBeVisible({ timeout: 5000 });
      await shot(page, 'sty47-coop-tower');
    } else await expect(page.getByTestId('doc-reader')).toHaveCount(0);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ACC-3: a hidden key

test('ACC-3: a red key ticked Hidden in its Properties is not there until an event shows it; then it is picked up (Playtest on Easy and Medium, offline export)', async ({
  page,
  browser,
}) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Vault', 'starter-room');
  await placeObject(page, 'objects', 'key_red', 24, 23);
  await select(page, 24, 23);
  await expect(page.getByTestId('prop-hidden')).not.toBeChecked();
  await page.getByTestId('prop-hidden').check({ force: true });
  await expect(page.getByTestId('prop-hidden')).toBeChecked();
  expect(await page.evaluate(() => window.sfm.problems().some((p) => p.id.startsWith('hidden-never-shown')))).toBe(true);
  // An event: 2 seconds after the start, show the key (picked on the map).
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('time');
  await page.getByTestId('event-seconds').fill('2');
  await page.getByTestId('event-seconds').press('Enter');
  await page.getByTestId('event-add-kind').selectOption('show');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-thing').click();
  await clickCell(page, 24, 23);
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  await page.getByTestId('story-event-done').click();
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('hidden-never-shown')))).toEqual([]);
  await placeObject(page, 'objects', 'exit', 29, 27);

  const plays = async (p: Page, label: string) => {
    await playing(p);
    const r = await p.evaluate(() => {
      const g = window.sfm.play;
      g.holdTime(true);
      g.teleport(24.5, 23.5);
      const before = g.simulate({}, 0.5);
      const after = g.simulate({}, 2.5);
      return { before: before.keys, seenBefore: before.pickups.some((k) => k.type === 'key_red'), after: after.keys };
    });
    expect(r, label).toEqual({ before: [], seenBefore: false, after: ['red'] });
  };
  await page.getByTestId('play-button').click();
  await plays(page, 'playtest medium');
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.keyboard.press('Escape');
  await page.getByTestId('play-difficulty-easy').click();
  await plays(page, 'playtest easy');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  const { game, ctx, errors: gameErrors } = await exportOffline(page, browser, 'heldout-vault');
  await game.getByTestId('title-new').click();
  await through(game);
  await plays(game, 'export');
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ACC-4: what an objective can be about

test('ACC-4: an objective\'s object list: enemies for "Defeat", the journal by title for "Read", keys and pickups for "Take"; a friend is a person, not an enemy; no barrels', async ({
  page,
}) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Targets', 'starter-room');
  for (const x of [20, 22, 24, 26, 28]) await placeCreature(page, '', 'enemy_zombie', x, 20);
  await placeCreature(page, '', 'enemy_soldier', 20, 26);
  await select(page, 20, 26);
  await page.getByTestId('prop-enemy-friendly').check({ force: true });
  await type(page, 'prop-npc-name', 'Rook');
  await placeObject(page, 'objects', 'key_red', 22, 26);
  for (const x of [24, 25, 26]) await placeObject(page, 'objects', 'barrel', x, 26);
  // A ninth thing an objective can be about (the search shows from 9 on).
  await placeObject(page, 'objects', 'pickup_health', 26, 23);
  // A document with a title: its Properties → New, the title typed (its name stays "New note").
  await placeObject(page, 'story', 'document', 28, 26);
  await select(page, 28, 26);
  await page.getByTestId('prop-doc-new').click();
  await type(page, 'doc-title-input', 'Personal journal');
  await page.getByTestId('story-doc-done').click();
  await page.keyboard.press('Escape');

  await gameSettings(page, 'HUD');
  await page.getByTestId('gs-objective-add').click();
  const pick = page.getByTestId('gs-objective-thing-0');
  const options = async () => (await pick.locator('option').allInnerTexts()).slice(1);
  await page.getByTestId('gs-objective-goal-0').selectOption('kill');
  expect(await options()).toEqual(['Zombie · 20,20', 'Zombie · 22,20', 'Zombie · 24,20', 'Zombie · 26,20', 'Zombie · 28,20']);
  await page.getByTestId('gs-objective-goal-0').selectOption('read');
  expect(await options()).toEqual(['Personal journal (document) · 28,26']);
  await page.getByTestId('gs-objective-goal-0').selectOption('take');
  const take = await options();
  expect(take[0]).toBe('Red key · 22,26');
  expect(take.length).toBe(2);
  expect(take[1]).toMatch(/26,23$/);
  await page.getByTestId('gs-objective-goal-0').selectOption('reach');
  const all = await options();
  expect(all.some((o) => /barrel/i.test(o))).toBe(false);
  expect(all).toContain('Rook (soldier) · 20,26');
  const groups = await pick.locator('optgroup').evaluateAll((g) => g.map((x) => x.getAttribute('label')));
  expect(groups).toEqual(['Enemies', 'People', 'Keys', 'Weapons and pickups', 'Documents and computers']);
  await page.getByTestId('gs-objective-thing-0-search').fill('rook');
  expect(await options()).toEqual(['Rook (soldier) · 20,26']);
  await shot(page, 'acc4-objective');
  expect(errors).toEqual([]);
});

test('CONCERN (ACC-4, as the row designs it): "Get to an object" can no longer be about a landmark (a decoration)', async ({ page }) => {
  test.setTimeout(200_000);
  await home(page);
  await newProject(page, 'Landmark', 'starter-room');
  await openTab(page, 'decorations');
  const first = page.getByTestId('deco-builtin-grid').locator('[data-testid^="deco-"]').first();
  const kind = (await first.getAttribute('data-testid'))!.replace(/^deco-/, '');
  await first.click();
  await clickCell(page, 26, 22);
  await page.keyboard.press('Escape');
  await gameSettings(page, 'HUD');
  await page.getByTestId('gs-objective-add').click();
  await page.getByTestId('gs-objective-goal-0').selectOption('reach');
  const opts = (await page.getByTestId('gs-objective-thing-0').locator('option').allInnerTexts()).slice(1);
  await shot(page, 'newbug-acc4-landmark');
  expect(opts.length, `the ${kind} at 26,22 is something to get to`).toBeGreaterThan(0);
});

// ---------------------------------------------------------------- ACC-5: wall signs

test('ACC-5: a new wall sign that says STORAGE is a plain board (no EXIT kind, no running figure); one that says EXIT keeps the EXIT look', async ({ page }) => {
  test.setTimeout(200_000);
  await home(page);
  await newProject(page, 'Signs', 'starter-room');
  const signAt = async (x: number, y: number, words: string) => {
    await placeObject(page, 'story', 'sign', x, y);
    await select(page, x, y);
    await type(page, 'prop-sign-text', words);
    return page.getByTestId('prop-sign-template').inputValue();
  };
  expect(await signAt(18, 21, 'STORAGE')).toBe('room');
  expect(await signAt(18, 25, 'RESTRICTED ACCESS LOWER LEVEL')).toBe('room');
  expect(await signAt(29, 21, 'EMERGENCY EXIT')).toBe('exit');
  await page.keyboard.press('Escape');
  await page.getByTestId('play-button').click();
  await playing(page);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(20.5, 23.0);
    window.sfm.play.face(180);
    window.sfm.play.simulate({}, 0.3);
  });
  await shot(page, 'acc5-signs-in-play');
});

// ---------------------------------------------------------------- ACC-6, ACC-7: F5, F9 and the death screen

async function deathScreen(p: Page, label: string): Promise<void> {
  await playing(p);
  // Mouse-look on (a click on the view), as players play.
  await p.getByTestId('play-view').click({ position: { x: 800, y: 400 } });
  await expect.poll(() => p.evaluate(() => document.pointerLockElement !== null), { message: `${label}: mouse-look is on` }).toBe(true);
  await p.keyboard.press('F5');
  await expect(p.getByTestId('play-message')).toContainText('Game saved', { timeout: 5000 });
  const savedHealth = await p.evaluate(() => window.sfm.play.state()!.health);
  await p.evaluate(() => window.sfm.play.damage(500));
  await expect(p.getByTestId('play-dead')).toBeVisible({ timeout: 10_000 });
  // The mouse is free, and after a moment Load your save takes a real mouse click.
  expect(await p.evaluate(() => document.pointerLockElement === null), `${label}: the mouse is free`).toBe(true);
  const load = p.getByTestId('play-dead-load');
  await expect(load).toBeEnabled({ timeout: 3000 });
  await shot(p, `acc7-${label}-death`);
  const box = (await load.boundingBox())!;
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(p.getByTestId('play-dead')).toHaveCount(0, { timeout: 5000 });
  expect(await p.evaluate(() => window.sfm.play.state()!), `${label}: back at the save`).toMatchObject({ dead: false, health: savedHealth });
  // F9 on the death screen loads too.
  await p.evaluate(() => window.sfm.play.damage(500));
  await expect(p.getByTestId('play-dead')).toBeVisible({ timeout: 10_000 });
  await p.waitForTimeout(900);
  await p.keyboard.press('F9');
  await expect(p.getByTestId('play-dead')).toHaveCount(0, { timeout: 5000 });
  expect(await p.evaluate(() => window.sfm.play.state()!.dead)).toBe(false);
}

test('ACC-6/7: F5 saves; after a death the mouse is free and "Load your save" loads with a mouse click; F9 on the death screen loads (Playtest and offline export)', async ({
  page,
  browser,
}) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Saves', 'starter-room');
  await placeObject(page, 'objects', 'exit', 29, 27);
  await page.getByTestId('play-button').click();
  await deathScreen(page, 'playtest');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  const { game, ctx, errors: gameErrors } = await exportOffline(page, browser, 'heldout-saves');
  await game.getByTestId('title-new').click();
  await through(game);
  await deathScreen(game, 'export');
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});

// keep the import used (the backups are read by later tests through the file chooser)
void readFileSync;
