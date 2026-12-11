/**
 * ADROP (owner, 2026-12-11): "sometimes when enemies die they'll drop ammo packs". An enemy with no drop of its own
 * leaves a small ammo pack (half an ammo pickup) for the difficulty's share of enemies (Game settings > Difficulty,
 * "Enemies that drop ammo"); which ones is fixed by their ids. An enemy with its own drop (the soldier) drops it as before.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** The game's own choice (FNV-1a of the enemy's id, 0..99), worked out here on its own. */
const percentOf = (name: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return (h >>> 0) % 100;
};

/** A corridor: the player at its west end facing east, a row of zombies and a soldier at the far end. */
async function corridor(page: Page, drops: number) {
  await page.goto('/');
  return page.evaluate(async (drops) => {
    const s = window.sfm;
    await s.newProject('Ammo drops', 'empty');
    s.createRoom(2, 2, 44, 5);
    s.placePlayerStart(4, 4);
    for (let x = 10; x <= 38; x += 2) s.placeThing(x, 4, 'enemy_zombie');
    s.placeThing(42, 4, 'enemy_soldier');
    s.setGameSettings({ difficulty: { default: 'medium', levels: { medium: { enemyHealth: 1, enemyAmmoDrops: drops } } } });
    const things = s.getLevel()!.floors[0].things;
    return { zombies: things.filter((t) => t.type === 'enemy_zombie').map((t) => t.id), soldier: things.find((t) => t.type === 'enemy_soldier')!.id };
  }, drops);
}

/** Shoot down the corridor until every enemy is dead; the ammo packs left lying. */
async function shootAll(page: Page) {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  for (let i = 0; i < 80; i++) {
    const alive = await page.evaluate(() => {
      const p = window.sfm.play;
      p.face(0);
      p.setCondition(200, 200);
      p.fire(0.05);
      p.simulate({}, 0.35);
      return p.state()!.enemies.filter((e) => e.counts && e.mode !== 'dead' && e.health > 0).length;
    });
    if (!alive) break;
  }
  return page.evaluate(() => {
    const st = window.sfm.play.state()!;
    return {
      alive: st.enemies.filter((e) => e.counts && e.mode !== 'dead' && e.health > 0).length,
      packs: st.pickups.filter((p) => p.type.startsWith('ammo_') && !p.taken).map((p) => ({ type: p.type, x: p.x, y: p.y })),
    };
  });
}

test('a share of the enemies leave a small ammo pack for the weapon in hand; the soldier drops its own as before', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  // Half of them here, so a run with none (ids are new each run) is next to impossible.
  const ids = await corridor(page, 50);
  const dropping = ids.zombies.filter((id) => percentOf(id) < 50);
  expect(dropping.length).toBeGreaterThan(0);
  const r = await shootAll(page);
  expect(r.alive).toBe(0);
  // The zombies the game picked, and the soldier's own drop.
  expect(r.packs.length, `zombies that drop: ${dropping.length} of ${ids.zombies.length}`).toBe(dropping.length + 1);
  expect(new Set(r.packs.map((p) => p.type))).toEqual(new Set(['ammo_bullets']));
  // A zombie's pack gives half an ammo pickup (30 bullets at 100%: 15).
  const before = await page.evaluate(() => window.sfm.play.state()!.reserve.bullets);
  const pack = r.packs.find((p) => Math.abs(p.x - 42.5) > 1);
  expect(pack, "a zombie's pack").toBeTruthy();
  const after = await page.evaluate((pk) => {
    window.sfm.play.teleport(pk.x, pk.y);
    window.sfm.play.simulate({}, 0.2);
    return window.sfm.play.state()!.reserve.bullets;
  }, pack!);
  expect(after - before).toBe(15);
  expect(errors).toEqual([]);
});

test('at 0% no enemy without a drop of its own drops anything', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await corridor(page, 0);
  const r = await shootAll(page);
  expect(r.alive).toBe(0);
  expect(r.packs.length, 'only the soldier\'s own').toBe(1);
  expect(errors).toEqual([]);
});
