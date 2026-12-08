import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, newProject, openTab } from './helpers';

/** Screenshots for reviewing the look; written next to the test results. */
const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

async function starterRoom(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'starter-room');
}

async function startPlay(page: Page): Promise<void> {
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);
}

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** The highest the player's feet get during the next `ms` of real time (the game runs live). */
function watchHighest(page: Page, ms = 700): Promise<number> {
  return page.evaluate(
    (ms) =>
      new Promise<number>((done) => {
        let top = 0;
        const t0 = performance.now();
        const look = () => {
          top = Math.max(top, window.sfm.play.state()!.z);
          if (performance.now() - t0 < ms) requestAnimationFrame(look);
          else done(top);
        };
        look();
      }),
    ms,
  );
}

test('places weapons and pickups on the map from the library', async ({ page }) => {
  const errors = collectErrors(page);
  await starterRoom(page, 'Armory');

  // Weapons tab: 28 weapon cards (guns, bows, crossbows); clicking one picks the Place Object tool.
  await openTab(page, 'weapons');
  await expect(page.getByTestId('thing-grid-weapons').locator('.thing-card')).toHaveCount(28);
  await page.getByTestId('thing-weapon_shotgun').click();
  await expect(page.getByTestId('tool-options')).toContainText('Place Object');
  await clickCell(page, 22, 23);
  let things = await page.evaluate(() => window.sfm.things());
  expect(things.find((t) => t.type === 'weapon_shotgun')).toMatchObject({ x: 22.5, y: 23.5 });

  // A wall cell is refused, with a hint.
  await clickCell(page, 17, 23);
  things = await page.evaluate(() => window.sfm.things());
  expect(things.filter((t) => t.type !== 'player_start')).toHaveLength(1);

  // Objects tab: health and armor (5), 8 ammo boxes, the max ammo box, a battery, 3 keys, switch, button, exit, checkpoint, barrel, teleporter and its destination, 2 wall stations; drag the health pack onto the room.
  // (27 since the Checkpoint object joined the tab in cccfd17, on purpose.)
  await openTab(page, 'objects');
  await expect(page.getByTestId('thing-grid-objects').locator('.thing-card')).toHaveCount(27);
  await expect(page.getByTestId('thing-checkpoint')).toBeVisible();
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const at = await cellPoint(page, 24, 21);
  await page.getByTestId('thing-pickup_health').dragTo(page.getByTestId('map-canvas'), {
    targetPosition: { x: at.x - box.x, y: at.y - box.y },
  });
  things = await page.evaluate(() => window.sfm.things());
  expect(things.find((t) => t.type === 'pickup_health')).toMatchObject({ x: 24.5, y: 21.5 });

  // The small picker above the map chooses what the tool places.
  await page.getByTestId('pick-pickup_armor').click();
  await clickCell(page, 26, 25);
  for (const [x, y, type] of [
    [20, 20, 'weapon_knife'],
    [21, 26, 'weapon_pistol'],
    [24, 26, 'weapon_rifle'],
    [27, 21, 'weapon_minigun'],
    [28, 26, 'weapon_rocket'],
  ] as const)
    expect(await page.evaluate(([x, y, type]) => window.sfm.placeThing(x, y, type), [x, y, type] as const)).not.toBeNull();
  things = await page.evaluate(() => window.sfm.things());
  expect(things.map((t) => t.type).sort()).toEqual(
    [
      'player_start',
      'pickup_armor',
      'pickup_health',
      'weapon_knife',
      'weapon_minigun',
      'weapon_pistol',
      'weapon_rifle',
      'weapon_rocket',
      'weapon_shotgun',
    ].sort(),
  );
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('thing')))).toEqual([]);

  // Zoom in and look at the icons on the map.
  await page.evaluate(() => window.sfm.setView({ zoom: 44, x: -17 * 44 + 120, y: -18 * 44 + 60 }));
  await page.screenshot({ path: `${SHOTS}/w01-editor-pickups.png` });

  // Select the shotgun: the properties panel names it and can delete it; Undo brings it back.
  await page.keyboard.press('v');
  await clickCell(page, 22, 23);
  await expect(page.getByTestId('properties').locator('h2')).toHaveText('Shotgun');
  await page.screenshot({ path: `${SHOTS}/w02-editor-shotgun-selected.png` });
  await page.getByTestId('prop-thing-delete').click();
  things = await page.evaluate(() => window.sfm.things());
  expect(things.some((t) => t.type === 'weapon_shotgun')).toBe(false);
  expect((await page.evaluate(() => window.sfm.history())).undo.at(-1)).toBe('Delete shotgun');
  await page.evaluate(() => window.sfm.undo());
  things = await page.evaluate(() => window.sfm.things());
  expect(things.some((t) => t.type === 'weapon_shotgun')).toBe(true);

  // Painting a wall over a pickup removes it; the map checker warns about one left in a wall by a move.
  await page.evaluate(() => window.sfm.paint([{ x: 24, y: 21 }], 'wall'));
  things = await page.evaluate(() => window.sfm.things());
  expect(things.some((t) => t.type === 'pickup_health')).toBe(false);

  // Saved with the project and still there after reopening.
  await page.evaluate(() => window.sfm.save());
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  things = await page.evaluate(() => window.sfm.things());
  expect(things.filter((t) => t.type !== 'player_start')).toHaveLength(7);
  expect(errors).toEqual([]);
});

test('in the game: pick up weapons, health and armor; shoot, reload, switch, rockets', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await starterRoom(page, 'Range');
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    // The steps below are timed for the walking speed before 0.8 (3.4 cells a second).
    window.sfm.setGameSettings({ player: { walkSpeed: 3.4, runSpeed: 5.6 } });
    // In a row east of the start (19.5, 23.5), which faces east.
    window.sfm.placeThing(21, 23, 'weapon_shotgun');
    window.sfm.placeThing(23, 23, 'pickup_health');
    window.sfm.placeThing(25, 23, 'pickup_armor');
    window.sfm.placeThing(27, 23, 'weapon_rocket');
  });
  await startPlay(page);
  // Game time moves only when the test says so, however busy the computer is.
  await page.evaluate(() => window.sfm.play.holdTime());

  let s = await state(page);
  expect(s).toMatchObject({ weapon: 'pistol', owned: ['knife', 'pistol'], health: 100, armor: 0, ammo: 12, dead: false });
  expect(s.pickups.filter((p) => !p.taken)).toHaveLength(4);
  await expect(page.getByTestId('play-health')).toHaveText('100');
  await expect(page.getByTestId('play-ammo')).toContainText('12');
  await expect(page.getByTestId('play-weapon')).toHaveText('Pistol');
  expect(s.viewFrame).toBe('pistol/idle');
  await page.screenshot({ path: `${SHOTS}/w03-game-start.png` });

  // The pistol: one shot, one round, a puff on the far wall (the room's east wall is x = 30).
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.shots).toBe(1);
  expect(s.ammo).toBe(11);
  expect(s.viewFrame).toBe('pistol/fire1');
  expect(s.puffs).toBe(1);
  expect(s.lastHit!.x).toBeGreaterThan(29.8);
  expect(s.lastHit!.x).toBeLessThanOrEqual(30);
  await page.screenshot({ path: `${SHOTS}/w04-pistol-fire.png` });

  // Walk over the shotgun: it is picked up and taken in hand.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.8));
  expect(s.owned).toContain('shotgun');
  expect(s.pickups.find((p) => p.type === 'weapon_shotgun')!.taken).toBe(true);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.weapon).toBe('shotgun');
  expect(s.ammo).toBe(8);
  await expect(page.getByTestId('play-weapon')).toHaveText('Shotgun');

  // A health pack is left alone at full health, taken when hurt.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.4));
  expect(s.x).toBeGreaterThan(23.2);
  expect(s.pickups.find((p) => p.type === 'pickup_health')!.taken).toBe(false);
  s = await page.evaluate(() => {
    window.sfm.play.setCondition(60);
    return window.sfm.play.simulate({}, 0.1);
  });
  expect(s.health).toBe(85);
  expect(s.pickups.find((p) => p.type === 'pickup_health')!.taken).toBe(true);
  await expect(page.getByTestId('play-health')).toHaveText('85');

  // Armor.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.6));
  expect(s.armor).toBe(100);
  await expect(page.getByTestId('play-armor')).toHaveText('100');

  // The shotgun fires a spread of pellets.
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.ammo).toBe(7);
  expect(s.viewFrame).toBe('shotgun/fire1');
  expect(s.puffs).toBeGreaterThanOrEqual(4);
  await page.screenshot({ path: `${SHOTS}/w05-shotgun-fire.png` });
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  expect(s.viewFrame).toBe('shotgun/fire2');

  // Reload.
  s = await page.evaluate(() => window.sfm.play.simulate({ reload: true }, 0.5));
  expect(s.reloading).toBe(true);
  await expect(page.getByTestId('play-ammo')).toContainText('Reloading');
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1.6));
  expect(s.reloading).toBe(false);
  expect(s.ammo).toBe(8);

  // Switching: the knife (no ammo), then the next weapon; a weapon not found yet cannot be chosen.
  s = await page.evaluate(() => window.sfm.play.simulate({ weapon: 'knife' }, 0.5));
  expect(s.weapon).toBe('knife');
  expect(s.ammo).toBeNull();
  await expect(page.getByTestId('play-ammo')).toHaveText('—');
  s = await page.evaluate(() => window.sfm.play.fire(0.12));
  expect(s.viewFrame).toBe('knife/fire2');
  s = await page.evaluate(() => window.sfm.play.simulate({ cycle: 1 }, 0.5));
  expect(s.weapon).toBe('pistol');
  s = await page.evaluate(() => window.sfm.play.simulate({ weapon: 'minigun' }, 0.5));
  expect(s.weapon).toBe('pistol');

  // Empty the pistol: it reloads by itself.
  s = await page.evaluate(() => window.sfm.play.fire(4));
  expect(s.shots).toBeGreaterThanOrEqual(13);

  // The rocket launcher: a rocket flies and explodes on the wall.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.5));
  expect(s.owned).toContain('rocket');
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.weapon).toBe('rocket');
  s = await page.evaluate(() => {
    window.sfm.play.teleport(20.5, 23.5, 0);
    window.sfm.play.face(0);
    return window.sfm.play.fire(0.03);
  });
  expect(s.rockets).toBe(1);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  await page.screenshot({ path: `${SHOTS}/w06-rocket-flying.png` });
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.65));
  expect(s.rockets).toBe(0);
  expect(s.explosions).toBe(1);
  expect(s.health).toBe(85); // far from the blast
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
  await page.screenshot({ path: `${SHOTS}/w07-explosion.png` });

  // Too close to the wall: the blast hurts, and armor soaks up part of it.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(29.2, 23.5, 0);
    window.sfm.play.face(0);
    window.sfm.play.simulate({}, 1.3);
    return window.sfm.play.fire(0.2);
  });
  expect(s.health).toBeLessThan(85);
  expect(s.armor).toBeLessThan(100);
  expect(s.health).toBeGreaterThan(40);

  // Every weapon has its own pictures in the player's hands.
  for (const w of ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'] as const) {
    s = await page.evaluate((w) => {
      window.sfm.play.teleport(20.5, 23.5, 0);
      window.sfm.play.face(0);
      window.sfm.play.give(w);
      return window.sfm.play.simulate({ weapon: w }, 0.5);
    }, w);
    expect(s.weapon).toBe(w);
    expect(s.viewFrame).toBe(`${w}/idle`);
    await page.screenshot({ path: `${SHOTS}/w08-hands-${w}.png` });
  }
  // The minigun spins up before it fires, then fires fast.
  s = await page.evaluate(() => window.sfm.play.simulate({ weapon: 'minigun' }, 0.5));
  expect(s.weapon).toBe('minigun');
  const before = s.shots;
  s = await page.evaluate(() => window.sfm.play.fire(0.3));
  expect(s.shots).toBe(before); // still spinning up
  s = await page.evaluate(() => window.sfm.play.fire(1));
  expect(s.shots - before).toBeGreaterThanOrEqual(14);
  await page.screenshot({ path: `${SHOTS}/w08-minigun-firing.png` });

  // Dying, then restarting with Enter: everything is back as it was.
  s = await page.evaluate(() => window.sfm.play.damage(500));
  expect(s.dead).toBe(true);
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/w09-dead.png` });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-dead')).toBeHidden();
  s = await state(page);
  expect(s).toMatchObject({ dead: false, health: 100, armor: 0, weapon: 'pistol', owned: ['knife', 'pistol'], ammo: 12 });
  expect(s.pickups.every((p) => !p.taken)).toBe(true);
  expect(errors).toEqual([]);
});

test('keyboard layouts: Space jumps (standard) or shoots (alternative), V jumps', async ({ page }) => {
  const errors = collectErrors(page);
  await starterRoom(page, 'Controls');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));

  // In a room of normal height (8 steps) a jump bumps the ceiling two steps up.
  await startPlay(page);
  let s = await page.evaluate(() => window.sfm.play.simulate({ jump: true }, 0.2));
  expect(s.z).toBeLessThanOrEqual(2);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();

  // Raise the ceiling to 10 steps (as high as walls go on a one-floor map): room for a full jump.
  await page.evaluate(() => {
    window.sfm.selectRoom(20, 23);
    window.sfm.setHeights({ ceilingHeight: 10 });
    window.sfm.select([]);
  });
  await startPlay(page);
  await expect(page.getByTestId('play-hint')).toContainText('Space jump');

  // A jump goes about three height steps up and lands again.
  s = await page.evaluate(() => window.sfm.play.simulate({ jump: true }, 0.2));
  expect(s.z).toBeGreaterThan(2.5);
  expect(s.z).toBeLessThan(3.3);
  expect(s.onGround).toBe(false);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  expect(s.z).toBe(0);
  expect(s.onGround).toBe(true);

  // Standard: Space jumps and does not shoot.
  let high = watchHighest(page);
  await page.keyboard.press('Space');
  expect(await high).toBeGreaterThan(1.5);
  expect((await state(page)).shots).toBe(0);

  // Switch to the alternative layout in the pause menu.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-controls-alternative').click();
  await expect(page.getByTestId('play-controls-note')).toContainText('V to jump');
  await expect(page.getByTestId('play-controls-note')).toContainText('arrow keys to look up, down, left and right');
  await page.screenshot({ path: `${SHOTS}/w10-controls-menu.png` });
  expect(await page.evaluate(() => localStorage.getItem('sfm.play.controls'))).toBe('alternative');
  await page.getByTestId('play-resume').click();

  // Alternative: Space shoots (holding it keeps shooting), V jumps.
  high = watchHighest(page, 500);
  await page.keyboard.down('Space');
  await page.waitForTimeout(450);
  await page.keyboard.up('Space');
  expect(await high).toBe(0);
  s = await state(page);
  expect(s.shots).toBeGreaterThanOrEqual(2);
  high = watchHighest(page);
  await page.keyboard.press('v');
  expect(await high).toBeGreaterThan(1.5);

  // Alternative: the arrow keys look up, down, left and right (without walking).
  const hold = async (key: string, ms = 300) => {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
  };
  let before = await state(page);
  await hold('ArrowUp');
  s = await state(page);
  expect(s.pitch).toBeGreaterThan(before.pitch + 0.15);
  expect(Math.hypot(s.x - before.x, s.y - before.y), 'looking up does not walk').toBeLessThan(0.05);
  before = s;
  await hold('ArrowDown', 500);
  s = await state(page);
  expect(s.pitch).toBeLessThan(before.pitch - 0.25);
  before = s;
  await hold('ArrowLeft');
  s = await state(page);
  const turned = ((s.yaw - before.yaw + 540) % 360) - 180; // degrees, negative is to the left
  expect(turned).toBeLessThan(-15);
  // Q aims down the sights (on for new games) while held, like the right mouse button.
  await page.keyboard.down('q');
  await expect.poll(async () => (await state(page)).aim.t).toBe(1);
  await page.keyboard.up('q');
  await expect.poll(async () => (await state(page)).aim.t).toBe(0);

  // R reloads, number keys and T change weapons.
  await page.keyboard.press('r');
  await expect.poll(async () => (await state(page)).reloading).toBe(true);
  await page.keyboard.press('1');
  await expect.poll(async () => (await state(page)).weapon).toBe('knife');
  await page.keyboard.press('t');
  await expect.poll(async () => (await state(page)).weapon).toBe('pistol');

  // The choice is remembered for the next playtest.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await startPlay(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-controls-alternative')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('play-exit').click();

  // The creator can turn jumping off for the whole game.
  await expect(page.getByTestId('prop-allow-jump')).toBeChecked();
  await page.locator('label.toggle', { has: page.getByTestId('prop-allow-jump') }).click();
  await expect(page.getByTestId('prop-allow-jump')).not.toBeChecked();
  await startPlay(page);
  s = await page.evaluate(() => window.sfm.play.simulate({ jump: true }, 0.2));
  expect(s.allowJump).toBe(false);
  expect(s.z).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-controls-note')).toContainText('Jumping is off');
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('touch buttons: fire, jump, reload, switch weapon', async ({ page }) => {
    const errors = collectErrors(page);
    await starterRoom(page, 'Thumbs');
    await page.evaluate(() => {
      localStorage.setItem('sfm.play.touch', 'on');
      window.sfm.placeThing(22, 23, 'pickup_armor');
      window.sfm.selectRoom(20, 23);
      window.sfm.setHeights({ ceilingHeight: 10 });
    });
    await startPlay(page);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/w11-phone-hud.png` });

    // Hold the fire button.
    const fire = (await page.getByTestId('touch-fire').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7 }] });
    await touch('touchStart', fire.x + fire.width / 2, fire.y + fire.height / 2);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SHOTS}/w12-phone-firing.png` });
    await touch('touchEnd', fire.x + fire.width / 2, fire.y + fire.height / 2);
    let s = await state(page);
    expect(s.shots).toBeGreaterThanOrEqual(2);
    expect(s.ammo).toBeLessThan(12);
    await page.waitForTimeout(400);
    expect((await state(page)).shots).toBe(s.shots); // stopped when released

    // Reload, jump and switch weapons.
    await page.getByTestId('touch-reload').tap();
    await expect.poll(async () => (await state(page)).reloading).toBe(true);
    const high = watchHighest(page);
    await page.getByTestId('touch-jump').tap();
    expect(await high).toBeGreaterThan(1.5);
    await page.getByTestId('touch-switch').tap();
    await expect.poll(async () => (await state(page)).weapon).not.toBe('pistol');
    await page.getByTestId('play-slot-2').tap();
    await expect.poll(async () => (await state(page)).weapon).toBe('pistol');
    expect(errors).toEqual([]);
  });
});
