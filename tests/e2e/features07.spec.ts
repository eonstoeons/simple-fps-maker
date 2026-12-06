/**
 * 0.7: lifts, secret areas, floors that hurt, exploding barrels, teleporters,
 * power-ups and their settings, the Warlord boss, the automap, quick save and
 * load, copy and paste in the editor, and the Special cell settings.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

type S = NonNullable<Awaited<ReturnType<typeof state>>>;
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** An empty project with one long, tall room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<S> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  return state(page);
}

/** Step onto a cell and let a moment pass, so pickups, secrets and teleporters notice. */
const go = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      window.sfm.play.teleport(x, y);
      return window.sfm.play.simulate({}, 0.05);
    },
    [x, y] as const,
  );

const cells = (x0: number, y0: number, x1: number, y1: number) => {
  const out: { x: number; y: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

test('a lift carries the player up to a ledge, waits, and comes back; a switch can call it', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Lift');
  const sw = await page.evaluate(
    (c) => {
      const sfm = window.sfm;
      // A ledge two walls up at the east end, and a lift beside it.
      sfm.select(c.ledge);
      sfm.setHeights({ floorHeight: 16 });
      sfm.setLift(c.lift, { to: 16, wait: 2 });
      return sfm.placeThing(5, 5, 'switch', { angle: 270 });
    },
    { ledge: cells(18, 5, 22, 12), lift: cells(16, 7, 17, 8) },
  );
  expect(sw).not.toBeNull();
  let ids = await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
  expect(ids).not.toContain('unreachable');
  expect(await page.evaluate(() => window.sfm.getCell(16, 7)?.lift)).toEqual({ to: 16, wait: 2, speed: 16 });

  let s = await play(page);
  expect(s.lifts).toHaveLength(1);
  expect(s.lifts[0]).toMatchObject({ pos: 0, low: 0, high: 16 });
  // Stand on it and press E: it rises with the player.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(16.5, 7.5);
    window.sfm.play.face(0);
    return window.sfm.play.use(0.5);
  });
  expect(s.lifts[0].moving).toBe(true);
  await page.screenshot({ path: `${SHOTS}/f-lift-rising.png` });
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.8));
  expect(s.lifts[0].pos).toBe(16);
  expect(s.z).toBeCloseTo(16, 1);
  // Walk off onto the ledge.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.6));
  expect(s.x).toBeGreaterThan(18);
  expect(s.z).toBeCloseTo(16, 1);
  await page.screenshot({ path: `${SHOTS}/f-lift-top.png` });
  // It waits, then goes back down by itself.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 4));
  expect(s.lifts[0].pos).toBe(0);
  // A linked switch calls it, and keeps it up while it is on.
  await page.evaluate(() => window.sfm.play.stop());
  await page.evaluate((id) => window.sfm.linkSwitch(id!, 16, 7), sw);
  ids = await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
  expect(ids).not.toContain('switch-bad-link');
  await play(page);
  s = await page.evaluate(() => {
    window.sfm.play.teleport(5.5, 5.5);
    window.sfm.play.face(270);
    return window.sfm.play.use(3.5);
  });
  expect(s.lifts[0].pos).toBe(16);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 4));
  expect(s.lifts[0].pos, 'held up by the switch').toBe(16);
  expect(errors).toEqual([]);
});

test('secret areas are counted, lava hurts, and the hazard suit protects', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Secrets and lava');
  await page.evaluate(
    (c) => {
      const sfm = window.sfm;
      sfm.setSecret(c.secret);
      sfm.setHazard(c.lava, 'lava');
      sfm.setLightEffect(c.lava, 'fire');
      sfm.placeThing(8, 11, 'power_suit');
      sfm.placeThing(21, 8, 'exit');
    },
    { secret: cells(9, 5, 10, 6), lava: cells(13, 5, 14, 12) },
  );
  expect(await page.evaluate(() => window.sfm.getCell(13, 7))).toMatchObject({ hazard: 'lava', floor: 'floor_lava', lightFx: 'fire' });

  let s = await play(page);
  expect(s.secrets).toEqual({ found: 0, total: 1 });
  s = await go(page, 10.5, 6.5);
  expect(s.secrets.found).toBe(1);
  await expect(page.getByTestId('play-message')).toContainText('secret');
  // Lava: hurts every second while standing on it.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(13.5, 8.5);
    window.sfm.play.face(0);
    return window.sfm.play.simulate({}, 2.2);
  });
  expect(s.hazard).toBe('lava');
  expect(s.health).toBeLessThan(80);
  await page.screenshot({ path: `${SHOTS}/f-lava.png` });
  // The suit: no harm while it lasts; the HUD counts it down.
  await page.evaluate(() => window.sfm.play.setCondition(100));
  s = await go(page, 8.5, 11.5);
  expect(s.powers.map((p) => p.id)).toEqual(['suit']);
  await expect(page.getByTestId('play-power-suit')).toBeVisible();
  s = await page.evaluate(() => {
    window.sfm.play.teleport(13.5, 8.5);
    return window.sfm.play.simulate({}, 3);
  });
  expect(s.health).toBe(100);
  // The score screen counts the secret.
  s = await go(page, 21.5, 8.5);
  expect(s.finished).toBe(true);
  await expect(page.getByTestId('play-done-secrets')).toHaveText('1 / 1');
  await page.screenshot({ path: `${SHOTS}/f-score-secrets.png` });
  expect(errors).toEqual([]);
});

test('exploding barrels go off when shot, set each other off, and hurt enemies', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Barrels');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(14, 8, 'barrel');
    sfm.placeThing(15, 9, 'barrel');
    sfm.placeThing(16, 10, 'enemy_soldier', { props: { ambush: true } });
  });
  let s = await play(page);
  expect(s.barrels).toHaveLength(2);
  const before = s.enemies[0].health;
  await page.screenshot({ path: `${SHOTS}/f-barrels.png` });
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.face(0);
    return p.fire(0.3);
  });
  expect(s.barrels[0].health).toBeLessThan(20);
  // Shoot until it goes off.
  for (let i = 0; i < 10 && !s.barrels[0].gone; i++) s = await page.evaluate(() => window.sfm.play.fire(0.4));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  expect(
    s.barrels.every((b) => b.gone),
    'the second barrel went off too',
  ).toBe(true);
  expect(s.enemies[0].health).toBeLessThan(before);
  expect(s.health, 'the player was far enough away').toBe(100);
  expect(errors).toEqual([]);
});

test('a teleporter sends the player to its destination, across a gap the map checker understands', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Teleport', 'empty');
    sfm.createRoom(0, 0, 8, 12);
    sfm.createRoom(13, 0, 10, 12);
    sfm.placePlayerStart(3, 6, 0);
    sfm.placeThing(20, 3, 'exit');
    const before = sfm.problems().map((p) => p.id.split(':')[0]);
    const t = sfm.placeTeleporter(5, 6, 18, 6, { angle: 180 });
    sfm.placeThing(20, 9, 'enemy_zombie', { props: { ambush: true } });
    const after = sfm.problems().map((p) => p.id.split(':')[0]);
    return { before, after, t };
  });
  expect(ids.before).toContain('exit-unreachable');
  expect(ids.after).not.toContain('exit-unreachable');
  expect(ids.t).not.toBeNull();
  let s = await play(page);
  expect(s.teleporters).toEqual([{ id: ids.t!.teleporter, x: 5.5, y: 6.5, to: ids.t!.destination }]);
  await page.screenshot({ path: `${SHOTS}/f-teleporter.png` });
  // Someone standing where the player arrives is crushed.
  await page.evaluate((id) => window.sfm.play.moveEnemy(id, 18.5, 6.5), s.enemies[0].id);
  s = await go(page, 5.5, 6.5);
  expect(s.x).toBeCloseTo(18.5, 1);
  expect(s.y).toBeCloseTo(6.5, 1);
  expect(s.yaw).toBeCloseTo(180, 0);
  expect(s.enemies[0].mode, 'whoever stood there is crushed').toBe('dead');
  await page.screenshot({ path: `${SHOTS}/f-teleported.png` });
  expect(errors).toEqual([]);
});

test('power-ups work with the numbers set in Game settings, with timers on the HUD', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Power-ups');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setGameSettings({ powerups: { speed: { amount: 2, seconds: 4 }, mega: { amount: 100, max: 200 }, backpack: { amount: 2 } } });
    sfm.placeThing(8, 5, 'power_invuln');
    sfm.placeThing(8, 7, 'power_speed');
    sfm.placeThing(8, 9, 'power_mega');
    sfm.placeThing(8, 11, 'power_backpack');
    sfm.placeThing(10, 5, 'power_map');
    sfm.placeThing(10, 7, 'power_damage');
    sfm.placeThing(10, 9, 'power_goggles');
  });
  expect(await page.evaluate(() => window.sfm.powerUps().find((p) => p.id === 'speed')!.settings.amount)).toBe(2);
  let s = await play(page);
  // How far the player walks in half a second without speed boots.
  const walk = async () => {
    const st = await page.evaluate(() => {
      window.sfm.play.teleport(12.5, 11.5);
      window.sfm.play.face(0);
      return window.sfm.play.simulate({ forward: 1 }, 0.5);
    });
    return st.x - 12.5;
  };
  const normal = await walk();
  const ammoCap = s.maxAmmo.bullets;
  s = await go(page, 8.5, 5.5);
  expect(s.powers[0]).toMatchObject({ id: 'invuln' });
  s = await page.evaluate(() => window.sfm.play.damage(50));
  expect(s.health).toBe(100);
  await expect(page.getByTestId('play-power-invuln')).toBeVisible();
  await expect(page.getByTestId('play-tint')).toBeVisible();
  s = await go(page, 8.5, 7.5);
  expect(await walk()).toBeGreaterThan(normal * 1.7);
  s = await go(page, 8.5, 9.5);
  expect(s.health).toBe(200);
  s = await go(page, 8.5, 11.5);
  expect(s.maxAmmo.bullets).toBe(ammoCap * 2);
  s = await go(page, 10.5, 5.5);
  expect(s.mapRevealed).toBe(true);
  s = await go(page, 10.5, 7.5);
  s = await go(page, 10.5, 9.5);
  expect(s.powers.map((p) => p.id)).toEqual(expect.arrayContaining(['invuln', 'damage', 'speed', 'goggles']));
  await page.screenshot({ path: `${SHOTS}/f-powerups.png` });
  // Speed boots wear off after 4 seconds.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 4.5));
  expect(s.powers.map((p) => p.id)).not.toContain('speed');
  await expect(page.getByTestId('play-power-speed')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the Warlord shows a boss bar and fires rockets; any enemy can be made a boss', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Boss');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    // Facing away, so it cannot spot the player in the moment before the test holds time.
    const boss = sfm.placeThing(20, 8, 'enemy_boss', { angle: 0 })!;
    const demon = sfm.placeThing(20, 11, 'enemy_demon', { angle: 180 })!;
    sfm.setThingProps(demon, { boss: true, name: 'Big Red', hidden: true });
    return { boss, demon };
  });
  let s = await play(page);
  await expect(page.getByTestId('play-boss')).toBeHidden();
  s = await page.evaluate(() => window.sfm.play.wakeAll());
  await expect(page.getByTestId('play-boss')).toContainText('Warlord');
  let rockets = 0;
  for (let i = 0; i < 16 && s.health === 100; i++) {
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
    rockets = Math.max(rockets, s.fireballs);
    if (i === 4) await page.screenshot({ path: `${SHOTS}/f-boss.png` });
  }
  expect(rockets).toBeGreaterThan(0);
  expect(s.health).toBeLessThan(100);
  // Hurting it shortens the bar.
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.setCondition(100);
    p.give('rocket');
    p.setReserve('rockets', 20);
    const st = p.state()!;
    const e = st.enemies[0];
    p.face((Math.atan2(e.y - st.y, e.x - st.x) * 180) / Math.PI);
    return p.fire(1.5);
  });
  expect(s.enemies[0].health).toBeLessThan(1500);
  const width = await page.locator('.play-boss-bar > span').evaluate((el) => (el as HTMLElement).style.width);
  expect(parseFloat(width)).toBeLessThan(100);
  expect(ids.demon).toBeTruthy();
  expect(errors).toEqual([]);
});

test('Tab shows the automap; F5 saves the game and F9 loads it', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Map and saves');
  await page.evaluate(() => {
    window.sfm.createRoom(4, 16, 8, 6);
    window.sfm.connect({ x: 7, y: 13 }, { x: 7, y: 16 }, { width: 1 });
    window.sfm.placeDoor(7, 14);
  });
  let s = await play(page);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('automap')).toBeVisible();
  const map = await page.evaluate(() => window.sfm.play.automap());
  expect(map.seen.filter(Boolean).length).toBeGreaterThan(50);
  expect(map.doors).toHaveLength(1);
  await page.screenshot({ path: `${SHOTS}/f-automap.png` });
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('automap')).toBeHidden();
  // Save, get hurt, load.
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('saved');
  s = await page.evaluate(() => {
    window.sfm.play.damage(40);
    window.sfm.play.teleport(15.5, 10.5);
    return window.sfm.play.simulate({}, 0.1);
  });
  expect(s.health).toBeLessThan(100);
  await page.keyboard.press('F9');
  await expect(page.getByTestId('play-message')).toContainText('loaded');
  s = await state(page);
  expect(s.health).toBe(100);
  expect(s.x).toBeCloseTo(6.5, 1);
  // The pause menu has them too.
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('play-quickload')).toBeEnabled();
  await page.getByTestId('play-map').click();
  await expect(page.getByTestId('automap')).toBeVisible();
  expect(errors).toEqual([]);
});

test('copy and paste part of a map, and the Special settings of a cell', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Copy paste');
  await page.evaluate(
    (c) => {
      const sfm = window.sfm;
      sfm.select(c);
      sfm.setHeights({ floorHeight: 3 });
      sfm.placeThing(6, 6, 'pickup_health');
      sfm.select(c);
    },
    cells(5, 5, 7, 6),
  );
  await page.getByTestId('map-canvas').click({ position: { x: 5, y: 5 }, trial: true });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await clickCell(page, 14, 9); // first move: the copy follows the mouse
  await expect.poll(() => page.evaluate(() => window.sfm.getCell(15, 10)?.floorHeight)).toBe(3);
  const things = await page.evaluate(() => window.sfm.things().filter((t) => t.type === 'pickup_health'));
  expect(things).toHaveLength(2);
  expect(things.some((t) => t.x === 15.5 && t.y === 10.5)).toBe(true);
  // Special: make the selected cell a lift, lava, a secret, flickering.
  await page.evaluate(() => window.sfm.select([{ x: 12, y: 8 }]));
  await expect(page.getByTestId('prop-special')).toBeVisible();
  await page.getByTestId('prop-lift').dispatchEvent('click');
  await expect.poll(() => page.evaluate(() => window.sfm.getCell(12, 8)?.lift?.to)).toBe(8);
  await page.getByTestId('prop-secret').dispatchEvent('click');
  await page.getByTestId('prop-hazard').getByText('Lava').click();
  await page.getByTestId('prop-light-fx').getByText('Flicker', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.getCell(12, 8))).toMatchObject({ secret: true, hazard: 'lava', floor: 'floor_lava', lightFx: 'flicker' });
  await page.screenshot({ path: `${SHOTS}/f-special-props.png` });
  // Power-ups in the library, and their settings.
  await openTab(page, 'powerups');
  await expect(page.getByTestId('thing-grid-powerups').locator('.thing-card')).toHaveCount(12);
  await page.getByTestId('powerups-settings').click();
  await expect(page.getByTestId('gs-powerups')).toBeVisible();
  const box = page.getByTestId('gs-power-speed-amount');
  await box.fill('2.5');
  await box.blur();
  expect(await page.evaluate(() => window.sfm.gameSettings().powerups.speed.amount)).toBe(2.5);
  await page.screenshot({ path: `${SHOTS}/f-powerup-settings.png` });
  expect(errors).toEqual([]);
});

test('a script can save the project as a backup file and open it again', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Scripted');
  const out = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.setLift([{ x: 10, y: 8 }], { to: 8 });
    sfm.placeTeleporter(6, 11, 20, 6, { angle: 90 });
    const file = await sfm.backupFile();
    const id = await sfm.importBackup(file.base64);
    return { name: file.name, head: file.base64.slice(0, 4), bytes: file.bytes, id, open: sfm.getProject()!, lift: sfm.getCell(10, 8)?.lift };
  });
  expect(out.name).toBe('Scripted.sfm');
  expect(out.head).toBe('UEsD'); // a zip file
  expect(out.bytes).toBeGreaterThan(500);
  expect(out.id).toBe(out.open.id);
  expect(out.open.name).toBe('Scripted (imported)');
  expect(out.lift).toMatchObject({ to: 8 });
  expect(await page.evaluate(() => window.sfm.things().filter((t) => t.type.startsWith('teleport')).length)).toBe(2);
  expect(errors).toEqual([]);
});
