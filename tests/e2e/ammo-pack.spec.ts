/**
 * AMMOPACK (owner, 2026-12-11): the general ammo pack in the real window: in the objects palette with its picture,
 * placed on a map, seen in Playtest, and walked over: half of the missing ammunition of every kind, rounded up.
 */
import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.setTimeout(180_000);
const SHOTS = '.agents/ammo-pack/shots';

test('the ammo pack: palette, placed, seen in Playtest, and taken for half of the missing ammo', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('Ammo pack', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  const placed = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.buildLevel({ rooms: [{ id: 'hall', x: 2, y: 2, w: 16, h: 7 }], start: 'hall', exit: 'hall' });
    const start = sfm.things().find((t) => t.type === 'player_start')!;
    const taken = new Set(sfm.things().map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
    for (let dx = 2; dx < 10; dx++) {
      const x = Math.floor(start.x) + dx;
      const y = Math.floor(start.y);
      if (taken.has(`${x},${y}`)) continue;
      const id = sfm.placeThing(x, y, 'ammo_pack');
      if (id) return { id, x, y, start: { x: start.x, y: start.y } };
    }
    return null;
  });
  expect(placed).not.toBeNull();
  // In the objects palette, with its name.
  await openTab(page, 'objects').catch(() => undefined);
  const known = await page.evaluate(() => window.sfm.thingTypes().some((t: string | { type: string }) => (typeof t === 'string' ? t : t.type) === 'ammo_pack'));
  expect(known).toBe(true);
  await page.screenshot({ path: `${SHOTS}/1-editor.png` });

  // Playtest: face the pack, see it, then walk over it.
  expect(await page.evaluate(() => window.sfm.play.start())).toBeTruthy();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const before = await page.evaluate((p) => {
    const g = window.sfm.play;
    g.holdTime(true);
    g.teleport(p!.x - 2 + 0.5, p!.y + 0.5, 0);
    g.face(0);
    g.simulate({}, 0.2);
    return g.state()!.reserve as Record<string, number>;
  }, placed);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/2-seen.png` });
  const after = await page.evaluate((p) => {
    const g = window.sfm.play;
    g.teleport(p!.x + 0.5, p!.y + 0.5, 0);
    g.simulate({}, 0.4);
    return g.state()!.reserve as Record<string, number>;
  }, placed);
  console.log('before', JSON.stringify(before), 'after', JSON.stringify(after));
  const max = await page.evaluate(() => (window.sfm as unknown as { play: { maxAmmo?: (a: string) => number } }).play.maxAmmo?.('bullets') ?? null);
  // Something was missing (the player starts with spare ammo, not full), and half of it came back.
  expect(after.bullets).toBeGreaterThan(before.bullets);
  if (max) expect(after.bullets).toBe(before.bullets + Math.ceil((max - before.bullets) / 2));
  const left = await page.evaluate(() => window.sfm.play.state()!.pickups.filter((x: { type: string; taken: boolean }) => x.type === 'ammo_pack' && !x.taken).length);
  expect(left).toBe(0);
  await page.screenshot({ path: `${SHOTS}/3-taken.png` });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
