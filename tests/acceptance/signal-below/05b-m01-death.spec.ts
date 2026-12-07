/**
 * THE SIGNAL BELOW, Part 14: dying and coming back, with the real controls. Opens the backup of 04, plays MISSION 01
 * from the editor's Play button, watches the opening, saves through the pause menu (and tries F5), walks into reception
 * and lets the zombie there win (no shooting). On the death screen: F9, a plain click on "Load your save", then Esc and
 * the Load button; then Restart (Enter). Read-only: sfm.play.state() and sfm.getLevel() to steer and check.
 * Changes nothing in the project, so it makes no backup.
 */
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { BACKUPS, collectErrors, importBackup, note, openTab, shot } from './helpers';
import { MAPS } from './names';
import { Pilot, readGrid } from './play';

function mark(what: string, ok: boolean | null, detail: string) {
  note(`05b: RESULT ${what}: ${ok === null ? 'NOT TESTED' : ok ? 'PASSED' : 'FAILED'} (${detail})`);
}

async function text(page: Page, id: string): Promise<string> {
  const el = page.getByTestId(id);
  return (await el.count()) ? (await el.first().innerText({ timeout: 300 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
}

test('part 14: die in MISSION 01 and come back', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-04-m01-story.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();
  const pilot = new Pilot(page, await readGrid(page));
  pilot.answers = [0];
  pilot.shotPrefix = 'p14b';

  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()?.frames ?? 0)), { timeout: 30_000 }).toBeGreaterThan(2);
  // The opening plays out (watched, not skipped).
  await pilot.story();
  await pilot.calibrate();
  await pilot.lock();

  // A save: F5, then the pause menu's Quick save.
  await page.keyboard.press('F5');
  await page.waitForTimeout(600);
  const afterF5 = await text(page, 'play-message');
  mark('Quick save with F5 (at the start)', /saved/i.test(afterF5), `message "${afterF5}"`);
  await page.keyboard.press('Escape');
  if (!(await page.getByTestId('play-menu').isVisible().catch(() => false))) {
    await page.waitForTimeout(300);
    if (!(await page.getByTestId('play-menu').isVisible().catch(() => false))) await page.keyboard.press('Escape');
  }
  await page.getByTestId('play-quicksave').click();
  await page.waitForTimeout(300);
  const saved = await page.getByTestId('play-quickload').isEnabled();
  const savedMsg = await text(page, 'play-message');
  mark("Quick save with the pause menu's button", saved, `Load enabled: ${saved}; message "${savedMsg}"`);
  await page.getByTestId('play-resume').click();
  await page.waitForTimeout(300);
  await pilot.lock();
  const start = await pilot.state();
  note(`05b: saved at ${start.x.toFixed(1)},${start.y.toFixed(1)}, health ${start.health}`);

  // Into reception, then stand still beside the zombie until it wins.
  await pilot.goTo(19, 36, 'into reception', { fight: false });
  let s = await pilot.state();
  const zombie = s.enemies.find((e) => e.type === 'zombie' && e.health > 0);
  if (zombie) await pilot.goTo(Math.floor(zombie.x) - 1, Math.floor(zombie.y), 'next to the reception zombie', { fight: false });
  const t0 = Date.now();
  while (Date.now() - t0 < 180_000) {
    s = await pilot.state();
    if (s.dead) break;
    if (s.story.dialogue) await pilot.story();
    const z = s.enemies.find((e) => e.type === 'zombie' && e.health > 0 && Math.hypot(e.x - s.x, e.y - s.y) < 12);
    if (z && Math.hypot(z.x - s.x, z.y - s.y) > 1.5) await pilot.goTo(Math.floor(z.x), Math.floor(z.y), 'towards the zombie', { fight: false });
    await page.waitForTimeout(500);
  }
  s = await pilot.state();
  note(`05b: dead: ${s.dead} at ${s.x.toFixed(1)},${s.y.toFixed(1)} after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  expect(s.dead, 'the zombie should win').toBe(true);
  await page.waitForTimeout(800);
  await shot(page, 'p14b-death-screen');
  const lockedAtDeath = await page.evaluate(() => document.pointerLockElement !== null);
  const loadShown = await page.getByTestId('play-dead-load').isVisible().catch(() => false);
  note(`05b: death screen: "Load your save" shown: ${loadShown}; mouse still captured by the game: ${lockedAtDeath}`);

  // 1. F9.
  await page.keyboard.press('F9');
  await page.waitForTimeout(1200);
  s = await pilot.state();
  mark('Quick load with F9 after a death', !s.dead, s.dead ? 'still dead' : `alive at ${s.x.toFixed(1)},${s.y.toFixed(1)}`);

  // 2. A plain click on "Load your save", as a player would right after dying.
  if (s.dead && loadShown) {
    const clicked = await page
      .getByTestId('play-dead-load')
      .click({ timeout: 4000 })
      .then(() => 'clicked')
      .catch((e: Error) => {
        const by = /data-testid="([^"]+)"[^>]*>…<\/button> intercepts pointer events/.exec(e.message)?.[1];
        return by ? `the click did not reach it (${by} was hit instead)` : `no click (${e.message.split('\n')[0]})`;
      });
    await page.waitForTimeout(1200);
    s = await pilot.state();
    mark(`The death screen's "Load your save", clicked straight away`, !s.dead, `mouse captured at death: ${lockedAtDeath}; ${clicked}; ${s.dead ? 'still dead' : 'alive'}`);
  }

  // 3. Esc first (frees the mouse, or opens the pause menu), then Load.
  if (s.dead) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const locked = await page.evaluate(() => document.pointerLockElement !== null);
    const menu = await page.getByTestId('play-menu').isVisible().catch(() => false);
    await shot(page, 'p14b-death-after-esc');
    const button = menu ? page.getByTestId('play-quickload') : page.getByTestId('play-dead-load');
    const how = await button
      .click({ timeout: 4000 })
      .then(() => 'clicked')
      .catch((e: Error) => `no click (${e.message.split('\n')[0]})`);
    await page.waitForTimeout(1200);
    s = await pilot.state();
    mark(
      'Loading the quick save after a death: Esc, then the Load button',
      !s.dead,
      `after Esc: mouse captured ${locked}, pause menu open ${menu}; ${menu ? "the menu's Load" : '"Load your save"'}: ${how}; ${s.dead ? 'still dead' : `alive at ${s.x.toFixed(1)},${s.y.toFixed(1)}, health ${s.health}`}`,
    );
    if (!s.dead) {
      mark('The load puts the player back where the save was made', Math.hypot(s.x - start.x, s.y - start.y) < 0.5 && s.health === start.health, `saved at ${start.x.toFixed(1)},${start.y.toFixed(1)} health ${start.health}; now ${s.x.toFixed(1)},${s.y.toFixed(1)} health ${s.health}`);
      if (menu) await page.getByTestId('play-resume').click({ timeout: 3000 }).catch(() => {});
    }
  }

  note(`05b: console errors: ${JSON.stringify(errors)}`);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').first().click({ timeout: 10_000 }).catch(() => {});
});
