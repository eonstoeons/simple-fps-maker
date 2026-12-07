/**
 * STY-48: "Friendly" on an enemy (Properties). A zombie made friendly in the editor and given a line, and a soldier
 * made friendly through the API, on a map whose story waits for every enemy to be defeated, where the difficulty's
 * enemy count (0 here) leaves out every enemy the story does not need. In Playtest, the exported game opened from
 * the file offline, and a co-op game with a bot, the same each time:
 * - both friends are there (the enemy count never leaves them out) and count as no enemy;
 * - up close for eight seconds neither attacks;
 * - the zombie talks, with his name over his line;
 * - killing the one real enemy is "every enemy defeated": the friends do not hold it up, and are still alive.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, markMapsFor, titleButton } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/friendly';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/friendly-${name}.png` });
const LINE = 'Stay close. They are not all like me.';

interface Ids {
  gus: string;
  rook: string;
  target: string;
  spare: string;
}

/** Inside is x 5…24, y 5…14; the start is at (6, 8) facing east. */
async function camp(page: Page): Promise<Ids> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Friends', 'empty');
    const none = { enemyCount: 0 };
    sfm.setGameSettings({
      difficulty: { levels: { easy: none, medium: none, hard: none, insane: none } },
      multiplayer: { enabled: true, internet: false },
    } as never);
    sfm.createRoom(4, 4, 22, 12, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
    const gus = sfm.placeThing(10, 11, 'enemy_zombie', { angle: 180 })!;
    const rook = sfm.placeThing(10, 6, 'enemy_soldier', { angle: 180, props: { friendly: true, name: 'Rook' } })!;
    // The one enemy the story needs (asleep, short-sighted, weak), and one the enemy count leaves out.
    const target = sfm.placeThing(18, 8, 'enemy_zombie', { angle: 0, props: { ambush: true, sight: 1, health: 5 } })!;
    const spare = sfm.placeThing(23, 13, 'enemy_zombie', { angle: 0, props: { ambush: true, sight: 1 } })!;
    sfm.story.addEvent('All clear', { kind: 'all_killed' }, [{ do: 'message', text: 'All clear.' }]);
    return { gus, rook, target, spare };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

/** Type into a box and leave it (the panel saves on leaving). */
async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

/** The checks, in a running game (Playtest, the exported game or co-op). */
async function friendsPlay(page: Page, ids: Ids, label: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  // Both friends, counted as no enemy, and the enemy the story waits for; the enemy count left the other out.
  const here = await page.evaluate(() =>
    window.sfm.play
      .state()!
      .enemies.map((e) => `${e.id}:${e.counts}`)
      .sort(),
  );
  expect(here, label).toEqual([`${ids.gus}:false`, `${ids.rook}:false`, `${ids.target}:true`].sort());

  // Up close to both for eight seconds: neither attacks (an enemy soldier shoots from there, a zombie walks up and hits).
  const before = await page.evaluate(() => window.sfm.play.state()!.health);
  const after = await page.evaluate(() => {
    window.sfm.play.teleport(10.5, 8.5);
    window.sfm.play.face(90);
    return window.sfm.play.simulate({}, 8).health;
  });
  expect(after, `${label}: not attacked`).toBe(before);
  if (label === 'coop') {
    const m = await page.evaluate(() => window.sfm.play.match()!);
    expect(m.fighters.length, 'the player and the bots').toBeGreaterThan(1);
    for (const f of m.fighters) expect(f.dead, `${label}: ${f.name} alive`).toBe(false);
  }

  // Gus talks: walk up, press Use.
  const said = await page.evaluate((id) => {
    const sfm = window.sfm;
    const g = sfm.play.state()!.enemies.find((e) => e.id === id)!;
    sfm.play.teleport(g.x - 1.1, g.y);
    sfm.play.face(0);
    sfm.play.use(0.1);
    return sfm.play.dialogue()?.line.text ?? null;
  }, ids.gus);
  expect(said, `${label}: Gus talks`).toBe(LINE);
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await expect(page.getByTestId('dialogue-text')).toContainText(LINE, { timeout: 10_000 });
  await expect(page.getByTestId('dialogue-speaker')).toHaveText('Gus');
  await shot(page, `${label}-talk`);
  await page.evaluate(() => {
    for (let i = 0; i < 6 && window.sfm.play.dialogue(); i++) window.sfm.play.dialogueNext();
  });
  await expect(page.getByTestId('dialogue')).toHaveCount(0);

  // The one enemy dies: every enemy is defeated, though both friends live.
  const dead = await page.evaluate((id) => {
    const sfm = window.sfm;
    sfm.play.holdTime(true);
    sfm.play.give('shotgun');
    sfm.play.teleport(15.5, 8.5);
    sfm.play.face(0);
    for (let i = 0; i < 20; i++) {
      if (sfm.play.state()!.enemies.find((e) => e.id === id)!.health <= 0) return true;
      sfm.play.fire(0.05);
      sfm.play.simulate({}, 0.5);
    }
    return false;
  }, ids.target);
  expect(dead, `${label}: the enemy is killed`).toBe(true);
  const s = await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(s.kills).toBe(1);
  expect(s.enemies.filter((e) => (e.id === ids.gus || e.id === ids.rook) && e.health > 0).length, `${label}: the friends live`).toBe(2);
  await expect(page.getByTestId('play-message')).toContainText('All clear.', { timeout: 10_000 });
}

test('a zombie and a soldier made friendly: they talk, never attack, are no enemies to kill, and the enemy count keeps them', async ({ page, browser }) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  const ids = await camp(page);

  // Gus: select him, turn on Friendly, give him a name and a line.
  await page.keyboard.press('v');
  await clickCell(page, 10, 11);
  await expect(page.getByTestId('prop-enemy-friendly')).not.toBeChecked();
  await expect(page.getByTestId('prop-enemy-ambush')).toBeVisible();
  await expect(page.getByTestId('talk-section')).toHaveCount(0);
  await page.getByTestId('prop-enemy-friendly').check({ force: true });
  await expect(page.getByTestId('prop-enemy-friendly')).toBeChecked();
  // A friend has no boss bar or ambush; what he says is written here.
  await expect(page.getByTestId('prop-enemy-ambush')).toHaveCount(0);
  await expect(page.getByTestId('prop-enemy-boss')).toHaveCount(0);
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await type(page, 'prop-npc-name', 'Gus');
  await type(page, 'talk-line-0', LINE);
  // (The switch slides over in a moment.)
  await page.waitForTimeout(400);
  await shot(page, 'editor');
  expect(await page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.find((t) => t.id === id)!.props, ids.gus)).toMatchObject({
    friendly: true,
    name: 'Gus',
  });
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error' || p.id.startsWith('event-no-enemies')))).toEqual([]);

  // Playtest.
  await page.getByTestId('play-button').click();
  await friendsPlay(page, ids, 'playtest');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Co-op with a bot.
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(page, 'coop');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton('coop')).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await friendsPlay(page, ids, 'coop');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });

  // The exported game, opened from the file offline with the editor closed.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'friendly');
  mkdirSync(out, { recursive: true });
  const file = resolve(out, `friends-${Date.now()}.html`);
  await download.saveAs(file);
  expect(errors).toEqual([]);

  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await friendsPlay(game, ids, 'export');
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
