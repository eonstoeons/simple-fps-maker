/**
 * QA (QPL): the game's basics after the modes and multiplayer changes, played on a two-map game: spawn, walk, jump,
 * climb stairs, pick up and fire a weapon, kill an enemy, a door that needs the red keycard (opened with the real E
 * key), a checkpoint, dying and coming back there from the death screen (real mouse), the map's music, and the exit
 * going on to the next map.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

test('play basics: spawn, move, jump, stairs, weapon, enemy, keycard door, checkpoint, death and back, music, exit to the next map', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('QA Basics', 'empty');
    const first = sfm.getProject()!.levels[0].id;
    // Map 2 first (so map 1 can be built last and stays open).
    const second = sfm.addMap('empty', 'Second')!;
    sfm.switchMap(second);
    if (!sfm.createRoom(30, 30, 10, 10)) throw new Error(sfm.lastError()?.message ?? 'room');
    sfm.placePlayerStart(34, 34, 0);
    sfm.placeThing(37, 37, 'exit');
    sfm.switchMap(first);
    // Room A (inside x 3…30, y 3…12) with stairs, a shotgun, a zombie and the red key; room B through a red door.
    sfm.createRoom(2, 2, 30, 12, { roomHeight: 40 });
    sfm.placePlayerStart(4, 8, 0);
    sfm.createStairs({ x: 8, y: 4 }, { x: 15, y: 4 }, { stepHeight: 1, width: 2 });
    sfm.placeThing(6, 11, 'weapon_shotgun');
    sfm.placeThing(27, 11, 'enemy_zombie', { angle: 180 });
    sfm.placeThing(20, 12, 'key_red');
    sfm.createRoom(31, 2, 12, 12, { roomHeight: 40 });
    const door = sfm.placeDoor(31, 8, { key: 'red' });
    sfm.placeThing(35, 8, 'checkpoint');
    sfm.placeThing(40, 8, 'exit');
    sfm.setMapMusic(sfm.makeMusic({ mood: 'tense', genre: 'industrial', seed: 7, name: 'QA tune' }));
    // Story events: a message when every enemy is down, and one (and a story flag) on walking in through the door.
    const floor = sfm.floors()[0].id;
    sfm.story.addEvent('Clear', { kind: 'all_killed' }, [{ do: 'message', text: 'Room clear.' }]);
    sfm.story.addEvent('Watched', { kind: 'enter', area: { floor, x: 32, y: 6, w: 2, h: 5 } }, [
      { do: 'message', text: 'You feel watched.' },
      { do: 'flag', flag: 'watched', on: true },
    ]);
    return { first, second, door };
  });
  expect(ids.door).toBe(true);
  expect(
    await page.evaluate(() =>
      window.sfm
        .problems()
        .filter((p) => p.severity === 'error')
        .map((p) => p.id),
    ),
  ).toEqual([]);
  expect(await page.evaluate(() => window.sfm.play.start(20_000))).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Spawn at the player start, full health, a pistol.
  let s = await state(page);
  expect([Math.floor(s.x), Math.floor(s.y)]).toEqual([4, 8]);
  expect(s.health).toBe(100);
  expect(s.dead).toBe(false);
  expect(s.owned).toContain('pistol');
  const ground = s.z;

  // Walk east.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.5));
  expect(s.x).toBeGreaterThan(5);
  // Jump: up, then down on the floor again.
  const jump = await page.evaluate(() => {
    const p = window.sfm.play;
    const up = p.simulate({ jump: true }, 0.15);
    const air = { z: up.z, onGround: up.onGround };
    const down = p.simulate({}, 1.2);
    return { air, down: { z: down.z, onGround: down.onGround } };
  });
  expect(jump.air.z).toBeGreaterThan(ground);
  expect(jump.air.onGround).toBe(false);
  expect(jump.down.onGround).toBe(true);
  expect(jump.down.z).toBeCloseTo(ground, 1);

  // Stairs: walk up them to the top step (one wall up).
  const top = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(7.2, 4.5);
    p.face(0);
    // Stop on the top step (the stairs end in the air: no landing).
    let r = p.state()!;
    for (let i = 0; i < 40 && r.x < 15.2; i++) r = p.simulate({ forward: 1 }, 0.1);
    return { x: r.x, z: r.z, onGround: r.onGround };
  });
  expect(top.x).toBeGreaterThan(15);
  expect(top.onGround).toBe(true);
  // 8 stairs of 1 step: one wall up.
  expect(top.z - ground).toBeCloseTo(8, 1);

  // The shotgun: picked up by walking onto it, chosen, fired.
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 11.5);
    p.simulate({}, 0.3);
    return p.simulate({ weapon: 'shotgun' }, 1);
  });
  expect(s.owned).toContain('shotgun');
  expect(s.weapon).toBe('shotgun');
  const shots = s.shots;
  s = await page.evaluate(() => window.sfm.play.fire(0.1));
  expect(s.shots).toBeGreaterThan(shots);

  // The zombie: shot until it falls.
  const kills = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(23.5, 11.5);
    p.face(0);
    for (let i = 0; i < 60; i++) {
      p.setCondition(100, 0);
      const z = p.state()!.enemies.find((e) => e.type === 'zombie')!;
      if (z.health <= 0) break;
      p.fire(0.2);
      p.simulate({}, 0.6);
    }
    return p.state()!.kills;
  });
  expect(kills).toBe(1);
  await expect(page.getByTestId('play-message')).toContainText('Room clear.');

  // The red door: shut without the key, open with it (the E key, game time running).
  const doorOpen = async () => (await state(page)).doors.find((d) => d.x === 31 && d.y === 8)!.open;
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(30.4, 8.5);
    p.face(0);
    p.use(0.1);
    p.simulate({}, 1);
  });
  expect(await doorOpen()).toBe(0);
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(20.5, 12.5);
    p.simulate({}, 0.3);
    p.teleport(30.4, 8.5);
    p.face(0);
    return p.simulate({}, 0.1);
  });
  expect(s.keys).toContain('red');
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.getByTestId('play-canvas').click();
  await page.keyboard.press('e');
  await expect.poll(doorOpen, { timeout: 10_000 }).toBeGreaterThan(0.9);
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Through the door: the area's story event; then the checkpoint.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(32.5, 8.5);
    p.simulate({ forward: 1 }, 0.2);
  });
  await expect(page.getByTestId('play-message')).toContainText('You feel watched.');
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(35.5, 8.5);
    return p.simulate({}, 0.3);
  });
  expect(s.checkpoint).toBe(1);

  // Death: the death screen; its first button brings the player back at the checkpoint.
  await page.evaluate(() => {
    window.sfm.play.teleport(38.5, 11.5);
    window.sfm.play.damage(1000);
    window.sfm.play.simulate({}, 0.1);
  });
  expect((await state(page)).dead).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await expect(page.getByTestId('play-dead-checkpoint')).toBeEnabled({ timeout: 5_000 });
  await page.getByTestId('play-dead-checkpoint').click();
  await expect.poll(async () => (await state(page)).dead).toBe(false);
  s = await state(page);
  expect(Math.hypot(s.x - 35.5, s.y - 8.5)).toBeLessThan(1.5);
  expect(s.health).toBeGreaterThan(0);
  expect(s.keys).toContain('red');

  // The map's music plays.
  await expect.poll(async () => (await state(page)).audio.music, { timeout: 20_000 }).toBe('playing');

  // The exit: the map is done; Next goes on to map 2, at its player start.
  await page.evaluate(() => {
    window.sfm.play.teleport(40.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('play-next-problem')).toHaveCount(0);
  await page.getByTestId('play-next').click();
  await expect
    .poll(
      async () => {
        const st = await page.evaluate(() => window.sfm.play.state());
        return st && !st.finished ? [Math.floor(st.x), Math.floor(st.y)] : null;
      },
      { timeout: 20_000 },
    )
    .toEqual([34, 34]);
  expect(errors).toEqual([]);
});
