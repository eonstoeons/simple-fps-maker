/**
 * STARTW (owner, 2026-12-11): Game settings → Weapons → Starting weapon, in the real window. Choosing the shotgun ticks
 * its Start with box and says "In hand: Shotgun"; Playtest starts with it in hand; saved and reloaded it is kept;
 * unticking its box sets the choice back to Automatic, and Playtest starts with the pistol again.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.setTimeout(180_000);
const SHOTS = '.agents/start-weapon/shots';

async function weaponsTab(page: Page): Promise<void> {
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Weapons').click();
  await expect(page.getByTestId('gs-start-weapon')).toBeVisible();
}
async function heldInPlaytest(page: Page): Promise<string> {
  const ok = await page.evaluate(() => window.sfm.play.start());
  if (!ok) console.log('play.start refused:', await page.evaluate(() => window.sfm.lastError()));
  expect(ok).toBeTruthy();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const w = await page.evaluate(() => window.sfm.play.state()!.weapon);
  await page.screenshot({ path: `${SHOTS}/play-${w}.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  return w;
}

test('Starting weapon: choose it, it is ticked and held in Playtest, kept after reload, and back to automatic', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('Start weapon', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.buildLevel({ rooms: [{ id: 'hall', x: 2, y: 2, w: 14, h: 7 }], start: 'hall', exit: 'hall' }));
  expect(await heldInPlaytest(page)).toBe('pistol');

  await weaponsTab(page);
  await expect(page.getByTestId('gs-start-weapon')).toHaveValue('');
  await expect(page.getByTestId('gs-weapon-shotgun-start')).not.toBeChecked();
  await page.getByTestId('gs-start-weapon').selectOption('shotgun');
  await expect(page.getByTestId('gs-weapon-shotgun-start')).toBeChecked();
  await expect(page.getByTestId('gs-start-weapons')).toContainText('In hand: Shotgun');
  await page.screenshot({ path: `${SHOTS}/weapons-tab.png` });
  await page.getByTestId('game-settings-done').click();
  expect(await heldInPlaytest(page)).toBe('shotgun');

  // Saved and opened again: kept.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.player.startWeapon)).toBe('shotgun');
  // (Reopened on its first map: go back to the one with the player start.)
  await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    window.sfm.switchMap(p.levels.find((l) => l.floors.some((f) => f.things.some((t) => t.type === 'player_start')))!.id);
  });
  expect(await heldInPlaytest(page)).toBe('shotgun');

  // Unticking its Start with box: back to automatic (one undo step brings it back).
  await weaponsTab(page);
  await expect(page.getByTestId('gs-start-weapon')).toHaveValue('shotgun');
  await page.getByTestId('gs-weapon-shotgun-start').uncheck();
  await expect(page.getByTestId('gs-start-weapon')).toHaveValue('');
  await expect(page.getByTestId('gs-start-weapons')).toContainText('In hand: Pistol');
  await page.getByTestId('game-settings-done').click();
  expect(await heldInPlaytest(page)).toBe('pistol');
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.player.startWeapon)).toBe('shotgun');
  // Scripts: a weapon id sets it, null sets it back to automatic, anything else is refused and changes nothing.
  const api = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setGameSettings({ player: { startWeapon: 'rocket' } } as never);
    const set = sfm.gameSettings().player.startWeapon;
    let refused = '';
    try {
      sfm.setGameSettings({ player: { startWeapon: 'banana' } } as never);
    } catch (e) {
      refused = (e as Error).message;
    }
    const after = sfm.gameSettings().player.startWeapon;
    sfm.setGameSettings({ player: { startWeapon: null } } as never);
    return { set, refused, after, cleared: sfm.gameSettings().player.startWeapon ?? null };
  });
  console.log(JSON.stringify(api));
  expect(api.set).toBe('rocket');
  expect(api.refused).toContain('player.startWeapon must be a weapon id');
  expect(api.after).toBe('rocket');
  expect(api.cleared).toBeNull();
  expect(errors).toEqual([]);
});
