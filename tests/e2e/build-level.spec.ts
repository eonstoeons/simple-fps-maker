/**
 * sfm.buildLevel: a whole map from a short plan, as one undo step, with no problems,
 * and it plays from the start through the locked door to the exit. sfm.addRoomPreset:
 * a furnished room, and a clear error for a style that does not exist.
 */
import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

test('sfm.buildLevel makes a playable map from a plan in one undo step', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const built = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Built', 'empty');
    const maps = sfm.getProject()!.levels.length;
    const r = sfm.buildLevel({
      name: 'Research wing',
      environment: { sky: 'night', ambientLight: 10 },
      rooms: [
        { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
        { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
        { id: 'store', x: 16, y: 16, w: 10, h: 8, preset: 'storage' },
      ],
      links: [
        { from: 'lobby', to: 'lab', door: true, key: 'red' },
        { from: 'lab', to: 'store', door: 'door_scifi' },
      ],
      things: [
        { type: 'weapon_shotgun', room: 'lobby' },
        { type: 'enemy_zombie', room: 'lab', count: 2 },
        { type: 'pickup_health', room: 'store', count: 2 },
      ],
      start: 'lobby',
      exit: 'store',
    });
    return { ...r, maps, mapsAfter: sfm.getProject()!.levels.length, open: sfm.getLevel()!.name };
  });
  expect(built.notes).toEqual([]);
  expect(built.problems).toEqual([]);
  expect(built.mapsAfter).toBe(built.maps + 1);
  expect(built.open).toBe('Research wing');
  await page.screenshot({ path: `${SHOTS}/b-build-level.png` });

  // Play it: the key in the lobby, through the red door, on to the exit.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  const run = await page.evaluate(() => {
    const sfm = window.sfm;
    const p = sfm.play;
    p.holdTime(true);
    const things = sfm.getLevel()!.floors[0].things;
    const key = things.find((t) => t.type === 'key_red')!;
    const exit = things.find((t) => t.type === 'exit')!;
    p.setCondition(200, 200);
    p.teleport(key.x, key.y);
    let s = p.simulate({}, 0.1);
    const hasKey = s.keys.includes('red');
    // In the corridor, just before the locked door into the lab.
    const f = sfm.getLevel()!.floors[0];
    const at = f.cells.findIndex((c) => c.door?.key === 'red');
    const door = { x: at % f.width, y: Math.floor(at / f.width) };
    p.teleport(door.x - 0.5, door.y + 0.5);
    p.face(0, 0);
    p.use(0.05);
    s = p.simulate({}, 1.2);
    s = p.simulate({ forward: 1 }, 0.8);
    const through = s.x > door.x + 1.1;
    p.setCondition(200, 200);
    p.teleport(exit.x, exit.y);
    s = p.simulate({}, 0.1);
    return { hasKey, through, finished: s.finished };
  });
  expect(run).toEqual({ hasKey: true, through: true, finished: true });
  await page.evaluate(() => window.sfm.play.stop());

  // One undo takes the whole built map away again.
  const afterUndo = await page.evaluate(() => {
    window.sfm.undo();
    return window.sfm.getProject()!.levels.length;
  });
  expect(afterUndo).toBe(built.maps);
  expect(errors).toEqual([]);
});

test('sfm.addRoomPreset: a furnished room, and a clear error for a style that is not there', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Preset', 'empty');
    const ok = sfm.addRoomPreset(2, 2, 12, 9, 'ward');
    const things = sfm.getLevel()!.floors[0].things.length;
    let error = '';
    try {
      sfm.addRoomPreset(20, 2, 8, 8, 'hospital');
    } catch (e) {
      error = (e as Error).message;
    }
    const small = sfm.addRoomPreset(30, 2, 2, 2, 'ward');
    return { ok, things, error, small, why: sfm.lastError()?.code, styles: sfm.roomPresets().length };
  });
  expect(r.ok).toBe(true);
  expect(r.things).toBeGreaterThanOrEqual(4);
  expect(r.error).toMatch(/no room style "hospital"/);
  expect(r.error).toMatch(/ward/);
  expect(r.small).toBe(false);
  expect(r.why).toBe('too_small');
  expect(r.styles).toBeGreaterThanOrEqual(15);
});

test('a scripted change (sfm.batch) is listed in Activity in plain words, with Show', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Changed', 'empty');
    sfm.batch('AI: two rooms', () => {
      sfm.createRoom(2, 2, 8, 8);
      sfm.createRoom(14, 2, 8, 8);
      sfm.connect({ x: 9, y: 5 }, { x: 14, y: 5 });
      sfm.placeThing(17, 5, 'enemy_zombie');
    });
  });
  await expect(page.getByTestId('toasts')).toContainText('AI: two rooms');
  await page.getByTestId('bottom-panel').getByRole('tab', { name: 'Activity' }).click();
  // The change's own entry (Version History's 'kept Before AI or Script Change' note can land above it: RECOV).
  const item = page.getByTestId('activity-list').locator('li').filter({ hasText: /^.*AI: two rooms:/ }).first();
  await expect(item).toContainText(/AI: two rooms: \d+ cells and 1 object on Map 1, Ground floor\. Ctrl\+Z undoes all of it\./);
  await item.getByTestId('activity-show').click();
  await page.screenshot({ path: `${SHOTS}/b-activity.png` });
  expect(errors).toEqual([]);
});
