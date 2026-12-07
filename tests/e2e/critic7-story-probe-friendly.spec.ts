/**
 * Critic 7 (story) probe: STY-48 "Friendly", set up only through the visible editor (clicks and typing). window.sfm is
 * used to read state and to drive the Playtest simulation (teleport / face / simulate / fire / use).
 * Exploratory: logs what it sees; the firm checks live in critic7-story-heldout.spec.ts.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, newProject, openTab, markMapsFor, titleButton, type MpMode } from './helpers';

const DIR = resolve('.agents/critic7-story');
const SHOTS = resolve(DIR, 'shots');
mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/probe-friendly-${name}.png` });
const log = (...a: unknown[]) => console.log('[probe]', ...a);

async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

async function placeCreature(page: Page, search: string, type: string, x: number, y: number): Promise<string> {
  await openTab(page, 'enemies');
  const box = page.getByTestId('things-enemies-search');
  await box.fill(search);
  await page.getByTestId(`thing-${type}`).click();
  await clickCell(page, x, y);
  const id = await page.evaluate(
    ([t, cx, cy]) => window.sfm.things().find((q) => q.type === t && Math.floor(q.x) === cx && Math.floor(q.y) === cy)?.id ?? null,
    [type, x, y] as const,
  );
  expect(id, `${type} placed at ${x},${y}`).not.toBeNull();
  return id!;
}

async function select(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await clickCell(page, x, y);
}

test('probe: friendly switch on six kinds, through the editor', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await newProject(page, 'Friends', 'starter-room');
  const lay = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const f = l.floors[0];
    const xs: number[] = [];
    const ys: number[] = [];
    f.cells.forEach((c, i) => {
      if (c.kind === 'floor') {
        xs.push(i % f.width);
        ys.push(Math.floor(i / f.width));
      }
    });
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), view: window.sfm.getView() };
  });
  log('room', JSON.stringify(lay));
  await shot(page, '00-start');

  const ids: Record<string, string> = {};
  ids.zombie = await placeCreature(page, '', 'enemy_zombie', 21, 20);
  ids.soldier = await placeCreature(page, '', 'enemy_soldier', 21, 26);
  ids.warlord = await placeCreature(page, '', 'enemy_boss', 27, 20);
  ids.lordboss = await placeCreature(page, 'demon lord', 'enemy_boss_demon_lord', 27, 26);
  ids.orc = await placeCreature(page, 'orc', 'enemy_fantasy_orc', 24, 20);
  ids.tiger = await placeCreature(page, 'tiger', 'enemy_tiger', 24, 26);
  await shot(page, '01-placed');
  log('ids', JSON.stringify(ids));

  const spots: Record<string, [number, number]> = {
    zombie: [21, 20],
    soldier: [21, 26],
    warlord: [27, 20],
    lordboss: [27, 26],
    orc: [24, 20],
    tiger: [24, 26],
  };
  for (const [k, [x, y]] of Object.entries(spots)) {
    await select(page, x, y);
    const sw = page.getByTestId('prop-enemy-friendly');
    log(k, 'friendly switch visible:', await sw.isVisible(), 'boss switch', await page.getByTestId('prop-enemy-boss').count());
    await sw.check({ force: true });
    await expect(sw).toBeChecked();
    await expect(page.getByTestId('talk-section')).toBeVisible();
    await type(page, 'prop-npc-name', `Friend ${k}`);
    await type(page, 'talk-line-0', `Hello from ${k}.`);
    log(k, 'props', JSON.stringify(await page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.find((t) => t.id === id)!.props, ids[k])));
    if (k === 'warlord') await shot(page, '02-warlord-props');
  }
  log('problems', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}:${p.message}`))));
  log('errors', JSON.stringify(errors));
});

// ---------------------------------------------------------------------------------------------------------------
// The whole camp, through the editor, then a backup; then Playtest on Easy with the enemy count at 0.

const SPOTS: Record<string, [string, string, number, number]> = {
  zombie: ['', 'enemy_zombie', 21, 20],
  soldier: ['', 'enemy_soldier', 21, 26],
  warlord: ['', 'enemy_boss', 27, 20],
  lordboss: ['demon lord', 'enemy_boss_demon_lord', 27, 26],
  orc: ['orc', 'enemy_fantasy_orc', 24, 20],
  tiger: ['tiger', 'enemy_tiger', 24, 26],
};

async function buildCamp(page: Page): Promise<Record<string, string>> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await newProject(page, 'Friends', 'starter-room');
  const ids: Record<string, string> = {};
  // The one real enemy (asleep, short-sighted), placed first; a spare the enemy count may leave out.
  ids.target = await placeCreature(page, '', 'enemy_zombie', 29, 23);
  ids.spare = await placeCreature(page, '', 'enemy_zombie', 29, 27);
  for (const [k, [q, t, x, y]] of Object.entries(SPOTS)) ids[k] = await placeCreature(page, q, t, x, y);
  for (const [x, y] of [
    [29, 23],
    [29, 27],
  ] as const) {
    await select(page, x, y);
    await page.getByTestId('prop-enemy-ambush').check({ force: true });
    await type(page, 'prop-enemy-sight', '1');
  }
  for (const [k, [, , x, y]] of Object.entries(SPOTS)) {
    await select(page, x, y);
    await page.getByTestId('prop-enemy-friendly').check({ force: true });
    await expect(page.getByTestId('prop-enemy-friendly')).toBeChecked();
    await type(page, 'prop-npc-name', `Friend ${k}`);
    await type(page, 'talk-line-0', `Hello from ${k}.`);
  }
  // An exit in the far corner.
  await page.keyboard.press('Escape');
  await openTab(page, 'objects');
  await page.getByTestId('thing-exit').click();
  await clickCell(page, 18, 19);
  // Story: when every enemy is defeated, a message.
  await page.keyboard.press('Escape');
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('all_killed');
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill('All clear.');
  await page.getByTestId('event-action-0-text').press('Enter');
  await page.getByTestId('story-event-done').click();
  // Game settings → Difficulty → Easy: enemy count 0.
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await clickCell(page, 40, 40);
  await page.getByTestId('open-game-settings').click();
  const tabs = page.getByTestId('game-settings-tabs');
  if (!(await tabs.getByText('Difficulty', { exact: true }).isVisible())) await page.getByTestId('gs-basics-note').getByRole('button').click();
  await tabs.getByText('Difficulty', { exact: true }).click();
  await page.getByTestId('gs-edit-difficulty').getByRole('radio').first().click();
  await type(page, 'gs-diff-enemyCount', '0');
  await shot(page, '03-easy-count');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  return ids;
}

test('probe: the camp built by hand, played on Easy', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  const ids = await buildCamp(page);
  log('ids', JSON.stringify(ids));
  const props = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.map((t) => `${t.type}:${JSON.stringify(t.props)}`));
  log('things', JSON.stringify(props, null, 1));
  log('settings easy', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.settings.difficulty.levels.easy)));
  log('events', JSON.stringify(await page.evaluate(() => window.sfm.getLevel()!.story.events)));
  log('problems', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}:${p.message}`))));
  await shot(page, '04-built');

  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  // Easy from the pause menu.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-difficulty-easy').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.waitForTimeout(500);
  log('paused?', await page.evaluate(() => window.sfm.play.state()?.paused));
  if (await page.evaluate(() => window.sfm.play.state()?.paused)) await page.keyboard.press('Escape');
  const st = await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => `${e.id}:${e.type}:${e.counts}:${e.health}:${e.mode}`));
  log('enemies on easy', JSON.stringify(st));
  await page.evaluate(() => window.sfm.play.holdTime(true));
  // Stand next to each friend for 12 s, firing at the wall now and then.
  for (const [k, [, , x, y]] of Object.entries(SPOTS)) {
    const r = await page.evaluate(
      ([fx, fy]) => {
        const p = window.sfm.play;
        const before = p.state()!.health;
        p.teleport(fx - 1.6 + 0.5, fy + 0.5);
        p.face(180);
        let s = p.state()!;
        for (let i = 0; i < 12; i++) {
          p.fire(0.1);
          s = p.simulate({}, 1);
        }
        return { before, after: s.health, dead: s.dead };
      },
      [x, y] as const,
    );
    log('near', k, JSON.stringify(r));
  }
  log('enemies after', JSON.stringify(await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => `${e.type}:${e.health}:${e.mode}:${e.awake}`))));
  await shot(page, '05-after-near');
  log('errors', JSON.stringify(errors));
});

test('probe: talk to each, shoot one friend dead, kill the enemy, score', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  const ids = await buildCamp(page);
  // A backup for the other probes.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Backup', exact: true }).click()]);
  await download.saveAs(resolve(DIR, 'friends.sfm'));
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  for (const k of Object.keys(SPOTS)) {
    const said = await page.evaluate((id) => {
      const sfm = window.sfm;
      const g = sfm.play.state()!.enemies.find((e) => e.id === id)!;
      sfm.play.teleport(g.x - 1.1, g.y);
      sfm.play.face(0);
      sfm.play.use(0.1);
      const d = sfm.play.dialogue();
      const out = d ? `${d.line.text}` : null;
      for (let i = 0; i < 6 && sfm.play.dialogue(); i++) sfm.play.dialogueNext();
      return { out, prompt: document.querySelector('[data-testid="play-prompt"]')?.textContent ?? null };
    }, ids[k]);
    log('talk', k, JSON.stringify(said));
  }
  // Easy (enemy count 0): the spare is left out, the target stays.
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.keyboard.press('Escape');
  await page.getByTestId('play-difficulty-easy').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.enemies.length ?? 0), { timeout: 60_000 }).toBe(7);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  // Shoot the friendly soldier until it dies.
  const shotAt = await page.evaluate((id) => {
    const sfm = window.sfm;
    sfm.play.give('shotgun');
    const out: string[] = [];
    for (let i = 0; i < 30; i++) {
      const g = sfm.play.state()!.enemies.find((e) => e.id === id)!;
      if (g.health <= 0) break;
      sfm.play.teleport(g.x - 2, g.y);
      sfm.play.face(0);
      sfm.play.fire(0.05);
      const s = sfm.play.simulate({}, 0.4);
      const e = s.enemies.find((q) => q.id === id)!;
      out.push(`${e.health}:${e.mode}:${e.awake}:hp${s.health}:k${s.kills}`);
    }
    return out;
  }, ids.soldier);
  log('shoot friend', JSON.stringify(shotAt));
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.waitForTimeout(600);
  await shot(page, '06-friend-shot');
  log('message after friend death', await page.getByTestId('play-message').allInnerTexts());
  await page.evaluate(() => window.sfm.play.holdTime(true));
  // Kill the target: all clear.
  const dead = await page.evaluate((id) => {
    const sfm = window.sfm;
    for (let i = 0; i < 30; i++) {
      const g = sfm.play.state()!.enemies.find((e) => e.id === id)!;
      if (g.health <= 0) return true;
      sfm.play.teleport(g.x - 2, g.y);
      sfm.play.face(0);
      sfm.play.fire(0.05);
      sfm.play.simulate({}, 0.4);
    }
    return false;
  }, ids.target);
  const s = await page.evaluate(() => window.sfm.play.simulate({}, 1));
  log('target dead', dead, 'kills', s.kills, 'alive friends', s.enemies.filter((e) => e.health > 0).map((e) => e.type).join(','));
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await expect(page.getByTestId('play-message')).toContainText('All clear.', { timeout: 10_000 });
  await shot(page, '07-all-clear');
  // To the exit: the score.
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(18.5, 19.5);
    window.sfm.play.simulate({}, 0.5);
    window.sfm.play.holdTime(false);
  });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  log('score kills', await page.getByTestId('play-done-kills').innerText());
  await shot(page, '08-score');
  log('errors', JSON.stringify(errors));
});

async function importSfm(page: Page, file: string, touch = 'off'): Promise<void> {
  await page.addInitScript((t) => localStorage.setItem('sfm.play.touch', t), touch);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(file);
  const ask = page.getByTestId('confirm-dialog');
  await expect(page.getByTestId('editor').or(ask).first()).toBeVisible({ timeout: 60_000 });
  if (await ask.isVisible().catch(() => false)) await ask.getByRole('button', { name: /replace/i }).click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
}

const propsAt = (page: Page, x: number, y: number) =>
  page.evaluate(([cx, cy]) => window.sfm.getLevel()!.floors[0].things.find((t) => Math.floor(t.x) === cx && Math.floor(t.y) === cy)?.props ?? null, [x, y] as const);

test('probe: Friendly off, undo, redo; save and reload; the line after off and reload', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await importSfm(page, resolve(DIR, 'friends.sfm'));
  // The soldier (21,26).
  await select(page, 21, 26);
  log('soldier before', JSON.stringify(await propsAt(page, 21, 26)));
  await page.getByTestId('prop-enemy-friendly').uncheck({ force: true });
  log('soldier off', JSON.stringify(await propsAt(page, 21, 26)), 'talk section', await page.getByTestId('talk-section').count());
  log('problems off', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  await page.keyboard.press('Control+z');
  log('soldier undo', JSON.stringify(await propsAt(page, 21, 26)));
  await page.keyboard.press('Control+y');
  log('soldier redo', JSON.stringify(await propsAt(page, 21, 26)));
  // The warlord: off then on: name, line back?
  await select(page, 27, 20);
  await page.getByTestId('prop-enemy-boss').count().then((n) => log('warlord boss switch while friendly', n));
  await page.getByTestId('prop-enemy-friendly').uncheck({ force: true });
  log('warlord off', JSON.stringify(await propsAt(page, 27, 20)));
  await page.getByTestId('prop-enemy-friendly').check({ force: true });
  log('warlord on again', JSON.stringify(await propsAt(page, 27, 20)), await page.getByTestId('talk-line-0').inputValue());
  // Soldier is off (redo). Save, reload, then turn the soldier back on.
  await page.getByTestId('save-button').click();
  await page.waitForTimeout(1500);
  log('save status', await page.getByTestId('save-status').innerText().catch(() => '?'));
  await page.reload();
  for (let i = 0; i < 120; i++) {
    if (await page.getByTestId('editor').isVisible()) break;
    if (await page.getByTestId('project-card').first().isVisible()) await page.getByTestId('project-card').first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 10_000 });
  log('editor shows', await page.getByTestId('editor').isVisible());
  log('after reload soldier', JSON.stringify(await propsAt(page, 21, 26)));
  log('after reload zombie', JSON.stringify(await propsAt(page, 21, 20)));
  await select(page, 21, 26);
  await page.getByTestId('prop-enemy-friendly').check({ force: true });
  log('soldier on after reload', JSON.stringify(await propsAt(page, 21, 26)), 'line:', await page.getByTestId('talk-line-0').inputValue());
  await shot(page, '09-soldier-on-after-reload');
  log('dialogues', JSON.stringify(await page.evaluate(() => window.sfm.getProject()!.story.dialogues.map((d) => `${d.id}:${d.name}:${d.lines[0]?.text}`))));
  log('errors', JSON.stringify(errors));
});

test('probe: horde and deathmatch with bots on the camp', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await importSfm(page, resolve(DIR, 'friends.sfm'));
  // Multiplayer on, through Game settings.
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await clickCell(page, 40, 40);
  await page.getByTestId('open-game-settings').click();
  const tabs = page.getByTestId('game-settings-tabs');
  if (!(await tabs.getByText('Multiplayer', { exact: true }).isVisible())) await page.getByTestId('gs-basics-note').getByRole('button').click();
  await tabs.getByText('Multiplayer', { exact: true }).click();
  await page.getByTestId('gs-mp-advanced').check({ force: true });
  await page.keyboard.press('Escape');
  for (const mode of ['horde', 'deathmatch', 'coop']) {
    // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
    await markMapsFor(page, mode as MpMode);
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId(titleButton(mode as MpMode)).click();
    await expect(page.getByTestId('mp-screen')).toBeVisible();
    await page.getByTestId('mp-name').fill('Tester');
    await page.getByTestId('mp-bots-menu').click();
    const btn = page.getByTestId(`mp-mode-${mode}`);
    log(mode, 'button', await btn.count(), await btn.isDisabled().catch(() => null));
    if (!(await btn.count()) || (await btn.isDisabled())) {
      log(mode, 'not offered', await page.getByTestId('mp-screen').innerText());
      await page.evaluate(() => window.sfm.play.stop());
      continue;
    }
    await btn.click();
    await page.getByTestId('mp-start-bots').click();
    await expect(page.getByTestId('play-view')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    await page.waitForTimeout(4000);
    const st = await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => `${e.type}:${e.counts}:${e.mode}`));
    log(mode, 'enemies', JSON.stringify(st), 'match', JSON.stringify(await page.evaluate(() => window.sfm.play.match()?.mode ?? null)));
    await shot(page, `10-${mode}`);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  }
  log('errors', JSON.stringify(errors));
});

test('probe: touch controls with auto-fire and aim help next to a friend', async ({ page }) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.layout', JSON.stringify({ autoFire: true, aimAssist: true })));
  await importSfm(page, resolve(DIR, 'friends.sfm'), 'on');
  await page.reload();
  for (let i = 0; i < 120; i++) {
    if (await page.getByTestId('editor').isVisible()) break;
    if (await page.getByTestId('project-card').first().isVisible()) await page.getByTestId('project-card').first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const out: string[] = [];
    for (const type of ['zombie', 'orc', 'tiger']) {
      const e = p.state()!.enemies.find((q) => q.type === (type === 'orc' ? 'fantasy_orc' : type))!;
      p.teleport(e.x - 3, e.y);
      p.face(0);
      let s = p.state()!;
      for (let i = 0; i < 20; i++) s = p.simulate({}, 0.25);
      const after = s.enemies.find((q) => q.id === e.id)!;
      out.push(`${type}: health ${e.health} -> ${after.health} (${after.mode}), shots ${s.shots}`);
    }
    return out;
  });
  log('auto-fire near friends', JSON.stringify(r, null, 1));
  await shot(page, '11-autofire');
  log('touch on?', await page.locator('[data-testid^="touch-"]').count());
  log('errors', JSON.stringify(errors));
});
