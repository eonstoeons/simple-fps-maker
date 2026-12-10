/**
 * The world: lifts (standing at their edge, riding them past walls, calling
 * them from another floor, arriving on them by teleporter, pads on them, held
 * by a switch, kept down by someone in the way, what is dropped on them), quick save and load mid-action (flashlight, breath, health
 * stations, a lit barrel), what carries on from map to map (story flags, the
 * kit on Continue), and the end-of-map score (kills, items).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const sim = (page: Page, controls: Record<string, unknown>, seconds: number) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => window.sfm.newProject(name, 'empty'), name);
}

/** A room (inside x 3..12, y 3..10, ceiling 8). Cell (8, 6) is a lift to 8 with a ceiling of 16 above it. */
async function liftRoom(page: Page, wait = 3): Promise<void> {
  await fresh(page, 'Lift room');
  await page.evaluate((wait) => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.select([{ x: 8, y: 6 }]);
    sfm.setHeights({ ceilingHeight: 16 });
    sfm.setLift([{ x: 8, y: 6 }], { to: 8, wait });
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(11, 9, 'exit');
  }, wait);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/**
 * Ground floor: a room (inside x 3..12, y 3..10, ceiling 8) with a lift at (8, 6) going up 10 to the
 * first floor (its ceiling is 16). First floor: the same room on top, a teleporter at (4, 9) down to (10, 4).
 */
async function twoFloors(page: Page): Promise<void> {
  await fresh(page, 'Two floors');
  const elev = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.select([{ x: 8, y: 6 }]);
    sfm.setHeights({ ceilingHeight: 16 });
    sfm.setLift([{ x: 8, y: 6 }], { to: 10, wait: 2 });
    sfm.placePlayerStart(4, 6, 0);
    sfm.addFloor('top');
    sfm.createRoom(2, 2, 12, 10);
    const tp = sfm.placeTeleporter(4, 9, 10, 4, { destFloor: 0, angle: 0 });
    if (!tp) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.placeThing(11, 9, 'exit');
    return sfm.floors()[1].elevation;
  });
  expect(elev).toBe(10);
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ---------------------------------------------------------------- lifts

test('a player touching the edge of a lift is pushed aside as it rises, and can walk away', async ({ page }) => {
  const errors = collectErrors(page);
  await liftRoom(page);
  await play(page);
  // Centre in cell 7, the body (radius 0.24) reaching 0.14 into the lift cell 8. Facing the lift, press E.
  await page.evaluate(() => {
    window.sfm.play.teleport(7.9, 6.5);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  const up = await sim(page, {}, 1);
  expect(up.lifts[0].pos).toBe(8);
  // Not lifted part-way, and not stuck: still on the floor beside it.
  expect(up.z).toBe(0);
  expect(up.x).toBeLessThan(7.77);
  const after = await sim(page, { forward: -1 }, 1);
  expect(after.x).toBeLessThan(7.5);
  expect(errors).toEqual([]);
});

/**
 * A big creature standing beside a lift at (8, 6), its body reaching over the lift's edge, centre at (x, 6.5).
 * A button in a closed room far away (the creature never sees the player) sends the lift up.
 * Returns the highest the creature got, the highest the lift got, and where the creature ended up.
 */
async function bigBesideLift(page: Page, type: string, x: number, wallEast: boolean) {
  // The second time round, the page may open on the editor (with its recovery copy) instead of the home screen.
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Big beside a lift', 'empty'));
  const id = await page.evaluate(
    ([type, wallEast]) => {
      const sfm = window.sfm;
      sfm.createRoom(2, 2, 12, 10);
      sfm.select([{ x: 8, y: 6 }]);
      sfm.setHeights({ ceilingHeight: 16 });
      sfm.setLift([{ x: 8, y: 6 }], { to: 8, wait: 3 });
      if (wallEast) sfm.paint([{ x: 10, y: 6 }], 'wall');
      const id = sfm.placeThing(11, 9, type as never);
      if (!id) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.createRoom(20, 2, 6, 6);
      sfm.placePlayerStart(22, 4, 0);
      const button = sfm.placeThing(21, 4, 'button', { angle: 180 })!;
      if (!sfm.linkSwitch(button, 8, 6)) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.placeThing(24, 6, 'exit');
      return id;
    },
    [type, wallEast] as const,
  );
  await play(page);
  return page.evaluate(
    ([id, x]) => {
      const p = window.sfm.play;
      p.moveEnemy(id as string, x as number, 6.5);
      p.teleport(21.5, 4.5);
      p.face(180);
      p.use(0.05);
      let maxZ = 0;
      let maxLift = 0;
      for (let i = 0; i < 15; i++) {
        const s = p.simulate({}, 0.1);
        const e = s.enemies.find((q) => q.id === id)!;
        maxZ = Math.max(maxZ, e.z);
        maxLift = Math.max(maxLift, s.lifts[0].pos);
      }
      const e = p.state()!.enemies.find((q) => q.id === id)!;
      return { maxZ, maxLift, x: e.x, z: e.z };
    },
    [id, x] as const,
  );
}

test('the boss beside a lift is pushed clear as it rises, or turns it back; it is never lifted into the air', async ({ page }) => {
  const errors = collectErrors(page);
  // Room to step aside: pushed clear of the lift (by less than its radius, 0.62), and the lift goes up.
  const free = await bigBesideLift(page, 'enemy_boss', 9.3, false);
  expect(free.maxLift).toBe(8);
  expect(free.maxZ).toBe(0);
  expect(free.x).toBeGreaterThanOrEqual(9.62);
  // A wall behind it: the lift turns back at once, and the boss stays on the floor where it was.
  const stuck = await bigBesideLift(page, 'enemy_boss', 9.3, true);
  expect(stuck.maxLift).toBeLessThan(0.5);
  expect(stuck.maxZ).toBe(0);
  expect(stuck.x).toBeCloseTo(9.3, 2);
  expect(errors).toEqual([]);
});

test('the T-rex (the biggest creature) beside a lift is pushed clear as it rises, or turns it back; never lifted into the air', async ({ page }) => {
  const errors = collectErrors(page);
  const free = await bigBesideLift(page, 'enemy_trex', 9.5, false);
  expect(free.maxLift).toBe(8);
  expect(free.maxZ).toBe(0);
  expect(free.x).toBeGreaterThanOrEqual(9.95);
  const stuck = await bigBesideLift(page, 'enemy_trex', 9.02, true);
  expect(stuck.maxLift).toBeLessThan(0.5);
  expect(stuck.maxZ).toBe(0);
  expect(stuck.x).toBeCloseTo(9.02, 2);
  expect(errors).toEqual([]);
});

test('on a lift two cells wide, a rider pulled clear of a low ceiling beside it is not pushed off the seam between its cells', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Wide lift');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const lift = [
      { x: 8, y: 6 },
      { x: 8, y: 7 },
    ];
    sfm.select(lift);
    sfm.setHeights({ ceilingHeight: 16 });
    sfm.setLift(lift, { to: 8, wait: 3 });
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(11, 9, 'exit');
  });
  await play(page);
  // On the seam between the lift's two cells, the body reaching 0.14 over the low-ceilinged cells to the west.
  await page.evaluate(() => {
    window.sfm.play.teleport(8.1, 6.9);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  const top = await sim(page, {}, 1);
  expect(top.lifts[0].pos).toBe(8);
  expect(top.z).toBe(8);
  expect(top.x).toBeGreaterThanOrEqual(8.24);
  expect(top.y).toBeCloseTo(6.9, 3);
  expect(errors).toEqual([]);
});

test('riding a lift near its edge does not carry the player into a wall upstairs', async ({ page }) => {
  const errors = collectErrors(page);
  await twoFloors(page);
  // Upstairs, the cell west of the shaft is a wall.
  await page.evaluate(() => {
    window.sfm.switchFloor(1);
    window.sfm.paint([{ x: 7, y: 6 }], 'wall');
  });
  await play(page);
  // On the lift (centre in cell 8), the body reaching 0.14 into cell 7.
  await page.evaluate(() => {
    window.sfm.play.teleport(8.1, 6.5);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  const top = await sim(page, {}, 1);
  // Taken up, wholly on the lift (clear of the wall).
  expect(top.lifts[0].pos).toBe(10);
  expect(top.z).toBe(10);
  expect(top.x).toBeGreaterThanOrEqual(8.24);
  // Walk east, off the lift, onto the first floor.
  const walked = await sim(page, { forward: 1 }, 0.5);
  expect(walked.x).toBeGreaterThan(8.6);
  expect(walked.floor).toBe(1);
  expect(errors).toEqual([]);
});

test('a lift down from a ledge: stepping on near the ledge, the player rides down and can get off at the bottom', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Lift down');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
    // A ledge 8 high at x 3..7, and a lift at (8, 6) that rests at the ledge's height and goes down to 0.
    const ledge: { x: number; y: number }[] = [];
    for (let y = 3; y <= 10; y++) for (let x = 3; x <= 8; x++) ledge.push({ x, y });
    sfm.select(ledge);
    sfm.setHeights({ floorHeight: 8 });
    sfm.setLift([{ x: 8, y: 6 }], { to: 0, wait: 3 });
    sfm.select([3, 4, 5, 7, 8, 9, 10].map((y) => ({ x: 8, y })));
    sfm.setHeights({ floorHeight: 0 });
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(13, 9, 'exit');
  });
  await play(page);
  // Walked onto the lift from the ledge: centre just inside the lift cell, the body still over the ledge.
  await page.evaluate(() => {
    window.sfm.play.teleport(8.1, 6.5);
    window.sfm.play.face(0);
  });
  expect((await page.evaluate(() => window.sfm.play.state()!)).z).toBe(8);
  await page.evaluate(() => window.sfm.play.use(0.05));
  const down = await sim(page, {}, 1);
  expect(down.lifts[0].pos).toBe(0);
  expect(down.z).toBe(0);
  const off = await sim(page, { forward: 1 }, 0.5);
  expect(off.x).toBeGreaterThan(8.8);
  expect(errors).toEqual([]);
});

test('a lift to the floor above can be called with E from the floor above, which says so', async ({ page }) => {
  const errors = collectErrors(page);
  await twoFloors(page);
  await play(page);
  // From below.
  await page.evaluate(() => {
    window.sfm.play.teleport(7.5, 6.5);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  expect((await sim(page, {}, 0.3)).lifts[0].pos).toBeGreaterThan(0);
  expect((await sim(page, {}, 4)).lifts[0].pos).toBe(0);
  // Upstairs, in front of the shaft, facing it.
  await page.evaluate(() => {
    window.sfm.play.teleport(7.5, 6.5, 1);
    window.sfm.play.face(0);
  });
  const up = await sim(page, {}, 0.05);
  expect(up.floor).toBe(1);
  expect(up.z).toBe(10);
  await expect(page.getByTestId('play-prompt')).toContainText('Use the lift');
  await page.evaluate(() => window.sfm.play.use(0.05));
  const above = await sim(page, {}, 1);
  expect(above.lifts[0].pos).toBe(10);
  // And the player can step onto it up here.
  const on = await sim(page, { forward: 1 }, 0.25);
  expect(on.x).toBeGreaterThan(8.2);
  expect(on.z).toBe(10);
  expect(errors).toEqual([]);
});

test('a teleporter whose destination is on a lift that is up puts the player on the lift, not inside it', async ({ page }) => {
  const errors = collectErrors(page);
  await liftRoom(page, 30);
  await page.evaluate(() => {
    if (!window.sfm.placeTeleporter(4, 9, 8, 6, { angle: 0 })) throw new Error(JSON.stringify(window.sfm.lastError()));
  });
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.teleport(7.5, 6.5);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  expect((await sim(page, {}, 1)).lifts[0].pos).toBe(8);
  // Step onto the teleporter pad.
  await page.evaluate(() => window.sfm.play.teleport(4.5, 9.5));
  const there = await sim(page, {}, 0.2);
  expect(Math.floor(there.x)).toBe(8);
  expect(there.z).toBe(8);
  const walked = await sim(page, { forward: -1 }, 0.5);
  expect(walked.x).toBeLessThan(8.3);
  expect(walked.z).toBe(8);
  // The play API's teleport does the same.
  await page.evaluate(() => window.sfm.play.teleport(8.5, 6.5));
  expect((await page.evaluate(() => window.sfm.play.state()!)).z).toBe(8);
  expect(errors).toEqual([]);
});

/** A lift three cells long, (8..10, 6), going up to 8, and something placed on its far end. */
async function padOnLift(page: Page, place: () => void): Promise<void> {
  await fresh(page, 'Pad on a lift');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const lift = [8, 9, 10].map((x) => ({ x, y: 6 }));
    sfm.select(lift);
    sfm.setHeights({ ceilingHeight: 16 });
    sfm.setLift(lift, { to: 8, wait: 30 });
    sfm.placePlayerStart(4, 6, 0);
  });
  await page.evaluate(place);
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.teleport(8.5, 6.5);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  const top = await sim(page, {}, 1);
  expect(top.lifts[0].pos).toBe(8);
  expect(top.z).toBe(8);
}

test('an exit pad on a lift works while the lift is up', async ({ page }) => {
  const errors = collectErrors(page);
  await padOnLift(page, () => {
    window.sfm.placeThing(10, 6, 'exit');
    window.sfm.placeThing(4, 9, 'exit');
  });
  const s = await sim(page, { forward: 1 }, 0.6);
  expect(s.finished).toBe(true);
  expect(errors).toEqual([]);
});

test('a teleporter pad on a lift works while the lift is up', async ({ page }) => {
  const errors = collectErrors(page);
  await padOnLift(page, () => {
    if (!window.sfm.placeTeleporter(10, 6, 4, 9, { angle: 0 })) throw new Error(JSON.stringify(window.sfm.lastError()));
    window.sfm.placeThing(11, 9, 'exit');
  });
  // Arrived at (4.5, 9.5) on the floor (and walks on east from there).
  const s = await sim(page, { forward: 1 }, 0.6);
  expect(Math.floor(s.y)).toBe(9);
  expect(s.x).toBeLessThan(7);
  expect(s.z).toBe(0);
  expect(errors).toEqual([]);
});

test('a lift a switch holds up, turned back by someone in the way, goes up again once they step off', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Held lift');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    // A lift by the west wall whose ceiling (12) leaves no room for someone riding it to the top (8).
    sfm.select([{ x: 3, y: 6 }]);
    sfm.setHeights({ ceilingHeight: 12 });
    sfm.setLift([{ x: 3, y: 6 }], { to: 8, wait: 1 });
    const sw = sfm.placeThing(3, 7, 'switch', { angle: 180 })!;
    if (!sfm.linkSwitch(sw, 3, 6)) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.placePlayerStart(8, 6, 0);
    sfm.placeThing(11, 9, 'exit');
  });
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.teleport(3.5, 7.5);
    window.sfm.play.face(180);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  // Step onto the rising lift: there is no room at the top for the player, so it turns back.
  await page.evaluate(() => window.sfm.play.teleport(3.5, 6.5));
  const back = await sim(page, {}, 1);
  expect(back.switches[0].on).toBe(true);
  expect(back.lifts[0].pos).toBe(0);
  expect(back.health).toBe(100);
  // Off it: the switch is still on, so it goes up again and stays there.
  await page.evaluate(() => window.sfm.play.teleport(8.5, 6.5));
  const later = await sim(page, {}, 3);
  expect(later.lifts[0].pos).toBe(8);
  expect((await sim(page, {}, 3)).lifts[0].pos).toBe(8);
  expect(errors).toEqual([]);
});

/** A ledge 8 high at x 3..7 with a button on its west wall at (3, 6), a lift at (8, 6) resting at its height that goes down to 0. */
async function ledgeLift(page: Page, name: string, wait: number): Promise<void> {
  await fresh(page, name);
  await page.evaluate((wait) => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
    const ledge: { x: number; y: number }[] = [];
    for (let y = 3; y <= 10; y++) for (let x = 3; x <= 8; x++) ledge.push({ x, y });
    sfm.select(ledge);
    sfm.setHeights({ floorHeight: 8 });
    sfm.setLift([{ x: 8, y: 6 }], { to: 0, wait });
    sfm.select([3, 4, 5, 7, 8, 9, 10].map((y) => ({ x: 8, y })));
    sfm.setHeights({ floorHeight: 0 });
    const button = sfm.placeThing(3, 6, 'button', { angle: 180 })!;
    if (!sfm.linkSwitch(button, 8, 6)) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(13, 9, 'exit');
  }, wait);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('a lift that someone keeps from going back up plays its start sound once, then stays quiet until it moves', async ({ page }) => {
  const errors = collectErrors(page);
  await ledgeLift(page, 'Blocked lift', 0);
  // The boss at the bottom, its body reaching over the lift's edge, with a wall behind it: the lift cannot go back up.
  // The player is in a closed room near by (in earshot; the boss never sees them), with a button that also calls the lift.
  const boss = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.paint(
      [4, 5, 6, 7, 8].map((y) => ({ x: 10, y })),
      'wall',
    );
    const boss = sfm.placeThing(13, 4, 'enemy_boss')!;
    sfm.createRoom(20, 2, 6, 6);
    const button = sfm.placeThing(21, 4, 'button', { angle: 180 })!;
    if (!sfm.linkSwitch(button, 8, 6)) throw new Error(JSON.stringify(sfm.lastError()));
    return boss;
  });
  await play(page);
  const r = await page.evaluate((boss) => {
    const p = window.sfm.play;
    p.moveEnemy(boss, 9.379, 6.5);
    p.teleport(21.5, 4.5);
    p.face(180);
    let played = p.state()!.audio.played;
    let liftSounds = 0;
    const count = (s: ReturnType<typeof p.simulate>) => {
      const n = s.audio.played - played;
      played = s.audio.played;
      if (n > 0) liftSounds += s.audio.recent.slice(-Math.min(n, s.audio.recent.length)).filter((id) => id === 'lift').length;
    };
    // The button sends the lift down, with no wait at the bottom. Ten seconds.
    count(p.use(0.05));
    for (let i = 0; i < 100; i++) count(p.simulate({}, 0.1));
    const stuck = { sounds: liftSounds, pos: p.state()!.lifts[0].pos, boss: p.state()!.enemies[0] };
    // The boss goes away: the lift goes back up, starting once.
    liftSounds = 0;
    p.moveEnemy(boss, 13.5, 9.5);
    for (let i = 0; i < 30; i++) count(p.simulate({}, 0.1));
    return { stuck, sounds: liftSounds, pos: p.state()!.lifts[0].pos };
  }, boss);
  expect(r.stuck.boss.z).toBe(0);
  expect(r.stuck.boss.x).toBeCloseTo(9.379, 2);
  expect(r.stuck.pos).toBe(0);
  expect(r.stuck.sounds).toBe(1);
  expect(r.pos).toBe(8);
  expect(r.sounds).toBe(1);
  expect(errors).toEqual([]);
});

test('what an enemy drops on a raised lift rides it down, and can be picked up there', async ({ page }) => {
  const errors = collectErrors(page);
  await ledgeLift(page, 'Drop on a lift', 3);
  await page.evaluate(() => window.sfm.placeThing(8, 6, 'enemy_soldier', { angle: 0, props: { ambush: true, health: 1 } }));
  await play(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    // A soldier on the raised lift, shot from the ledge.
    p.teleport(4.5, 6.5);
    p.face(0);
    for (let i = 0; i < 10 && p.state()!.enemies[0].mode !== 'dead'; i++) {
      p.fire(0.05);
      p.simulate({}, 0.3);
    }
    const dead = p.simulate({}, 1);
    const drop = dead.pickups.find((pk) => pk.type === 'ammo_bullets')!;
    // The button sends the lift down; the player waits at the bottom, beside it, then steps on.
    p.teleport(3.5, 6.5);
    p.face(180);
    p.use(0.05);
    p.teleport(10.5, 6.5);
    const down = p.simulate({}, 1);
    const bullets = down.reserve.bullets;
    p.face(180);
    const after = p.simulate({ forward: 1 }, 0.6);
    return { dead, drop, down, lowered: down.pickups.find((pk) => pk.type === 'ammo_bullets')!, bullets, after };
  });
  expect(r.dead.enemies[0].mode).toBe('dead');
  expect(r.drop.z).toBe(8);
  expect(r.down.lifts[0].pos).toBe(0);
  expect(r.down.z).toBe(0);
  expect(r.lowered.z).toBe(0);
  expect(r.after.x).toBeLessThan(9);
  expect(r.after.reserve.bullets).toBeGreaterThan(r.bullets);
  expect(errors).toEqual([]);
});

/**
 * A lift at (8, 6) going up 8 (it goes when stepped on, or a button in a closed room near by calls it), with the
 * Warlord at its edge pinned by a wall behind it (made unable to move or hurt, so it stays). The lift is called
 * (the player steps on it and stays, or presses the button) and ten seconds go by: the lift sounds in that time,
 * and where the lift and the player are. Then the Warlord goes away and the lift is called again (the player is
 * still on it, or presses the button again): the lift sounds until it is up.
 */
async function warlordAtLift(page: Page, how: 'step' | 'button', wait: number) {
  // From the second time round, the page may open on the editor (with its recovery copy) instead of the home screen.
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Warlord at a lift', 'empty'));
  const boss = await page.evaluate(
    ([how, wait]) => {
      const sfm = window.sfm;
      sfm.createRoom(2, 2, 12, 10, { roomHeight: 24 });
      sfm.setLift([{ x: 8, y: 6 }], { to: 8, wait, touch: how === 'step' });
      sfm.paint(
        [4, 5, 6, 7, 8].map((y) => ({ x: 10, y })),
        'wall',
      );
      const boss = sfm.placeThing(5, 9, 'enemy_boss', { props: { speed: 0, damage: 0 } })!;
      sfm.createRoom(20, 2, 6, 6);
      const button = sfm.placeThing(21, 4, 'button', { angle: 180 })!;
      if (how === 'button' && !sfm.linkSwitch(button, 8, 6)) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.placePlayerStart(22, 4, 0);
      sfm.placeThing(24, 6, 'exit');
      return boss;
    },
    [how, wait] as const,
  );
  await play(page);
  return page.evaluate(
    ([boss, how]) => {
      const p = window.sfm.play;
      let played = p.state()!.audio.played;
      let sounds = 0;
      const count = (s: ReturnType<typeof p.simulate>) => {
        const n = s.audio.played - played;
        played = s.audio.played;
        if (n > 0) sounds += s.audio.recent.slice(-Math.min(n, s.audio.recent.length)).filter((id) => id === 'lift').length;
      };
      const call = () => {
        if (how === 'step') return count(p.simulate({}, 1 / 60));
        p.teleport(21.5, 4.5);
        p.face(180);
        count(p.use(0.05));
      };
      p.moveEnemy(boss, 9.379, 6.5);
      if (how === 'step') p.teleport(8.5, 6.5);
      call();
      for (let i = 0; i < 100; i++) count(p.simulate({}, 0.1));
      const s = p.state()!;
      const stuck = { sounds, pos: s.lifts[0].pos, boss: s.enemies[0], player: { x: s.x, z: s.z, health: s.health } };
      // The Warlord goes away. Called again: the sounds until the lift is up.
      p.moveEnemy(boss, 4.5, 9.5);
      sounds = 0;
      call();
      for (let i = 0; i < 90 && p.state()!.lifts[0].pos < 8; i++) count(p.simulate({}, 1 / 60));
      return { stuck, sounds, pos: p.state()!.lifts[0].pos };
    },
    [boss, how] as const,
  );
}

for (const how of ['step', 'button'] as const) {
  const kind = how === 'step' ? 'that goes when stepped on' : 'called by a button';
  test(`a lift ${kind}, kept down by the Warlord at its edge, does not start or sound until it can go (wait 0 and 1)`, async ({ page }) => {
    const errors = collectErrors(page);
    for (const wait of [0, 1]) {
      const r = await warlordAtLift(page, how, wait);
      // Pinned there the whole time, and the lift never went: not a single start sound.
      expect(r.stuck.boss.x).toBeCloseTo(9.379, 2);
      expect(r.stuck.boss.z).toBe(0);
      expect(r.stuck.pos).toBe(0);
      expect(r.stuck.sounds).toBe(0);
      if (how === 'step') expect(Math.floor(r.stuck.player.x)).toBe(8);
      expect(r.stuck.player.z).toBe(0);
      // Once it can go, it goes, with one start sound.
      expect(r.pos).toBe(8);
      expect(r.sounds).toBe(1);
    }
    expect(errors).toEqual([]);
  });
}

test('a lift that goes when stepped on, with no room for the player at the top, stays down instead of bobbing', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Low lift');
  await page.evaluate(() => {
    const sfm = window.sfm;
    // The room's ceiling is 8: on a lift going up 4, the player (6 tall) has room only up to 2.
    sfm.createRoom(2, 2, 12, 10);
    sfm.setLift([{ x: 8, y: 6 }], { to: 4, wait: 0, touch: true });
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(11, 9, 'exit');
  });
  await play(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    let played = p.state()!.audio.played;
    let sounds = 0;
    let highest = 0;
    p.teleport(8.5, 6.5);
    for (let i = 0; i < 100; i++) {
      const s = p.simulate({}, 0.1);
      const n = s.audio.played - played;
      played = s.audio.played;
      if (n > 0) sounds += s.audio.recent.slice(-Math.min(n, s.audio.recent.length)).filter((id) => id === 'lift').length;
      highest = Math.max(highest, s.lifts[0].pos);
    }
    const s = p.state()!;
    return { sounds, highest, x: s.x, z: s.z, health: s.health };
  });
  expect(r.highest).toBe(0);
  expect(r.sounds).toBe(0);
  expect(Math.floor(r.x)).toBe(8);
  expect(r.z).toBe(0);
  expect(r.health).toBe(100);
  expect(errors).toEqual([]);
});

test('a floor that hurts does not hurt an enemy standing on a lift, as it does not hurt the player there', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Lava lift');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(20, 2, 5, 5);
    const cells: { x: number; y: number }[] = [];
    for (let y = 3; y <= 5; y++) for (let x = 21; x <= 23; x++) cells.push({ x, y });
    sfm.select(cells);
    sfm.setHeights({ ceilingHeight: 16 });
    sfm.setLift(cells, { to: 4 });
    sfm.setHazard(cells, 'lava');
    sfm.placePlayerStart(4, 6, 0);
    sfm.setThingProps(sfm.placeThing(22, 4, 'enemy_zombie')!, { health: 5 });
    sfm.placeThing(4, 9, 'exit');
  });
  await play(page);
  // Placed health is scaled by the difficulty's enemy health (5 is 4 on the default level): what counts is that the
  // lava takes none of it while the zombie stands on the lift.
  const s0 = await sim(page, {}, 0.05);
  const s = await sim(page, {}, 3);
  expect(s.enemies[0].mode).not.toBe('dead');
  expect(s0.enemies[0].health).toBeGreaterThan(0);
  expect(s.enemies[0].health).toBe(s0.enemies[0].health);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- quick save and load

test('quick load brings back the flashlight, on, with the battery as it was saved', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Battery save');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(11, 9, 'exit');
    sfm.setGameSettings({ flashlight: { battery: true, capacity: 10 } });
  });
  await play(page);
  await page.evaluate(() => window.sfm.play.flashlight());
  const used = await sim(page, {}, 8);
  expect(used.torch!.on).toBe(true);
  expect(used.torch!.battery).toBeLessThan(0.3);
  expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(true);
  await page.evaluate(() => window.sfm.play.flashlight());
  await sim(page, {}, 1);
  const loaded = (await page.evaluate(() => window.sfm.play.quickLoad()))!;
  expect(loaded.torch!.on).toBe(true);
  expect(loaded.torch!.battery).toBeCloseTo(used.torch!.battery, 2);
  expect(errors).toEqual([]);
});

test('quick load under water brings back the breath as it was saved, without a splash as if jumping in', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Breath save');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
    sfm.setWater({ x: 6, y: 4, w: 5, h: 5 }, { depth: 'deep' });
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(13, 9, 'exit');
  });
  await play(page);
  await page.evaluate(() => window.sfm.play.teleport(8.5, 6.5));
  await sim(page, { rise: -1 }, 2);
  const low = await sim(page, { rise: -1 }, 7);
  expect(low.water.under).toBe(true);
  expect(low.water.breath).toBeLessThan(4);
  expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(true);
  const loaded = (await page.evaluate(() => window.sfm.play.quickLoad()))!;
  expect(loaded.water.breath).toBeCloseTo(low.water.breath, 0);
  // In the water, head under, straight away.
  expect(loaded.water.in).toBe(true);
  expect(loaded.water.under).toBe(true);
  expect(loaded.water.muffled).toBe(true);
  // The next moments: no splash and no "into the water" sound.
  const after = await sim(page, {}, 0.3);
  const newSounds = after.audio.played - loaded.audio.played;
  expect(newSounds).toBeLessThanOrEqual(after.audio.recent.length);
  expect(newSounds > 0 ? after.audio.recent.slice(-newSounds) : []).not.toContain('water_in');
  expect(after.fx.kinds.splash ?? 0).toBe(0);
  expect(after.water.under).toBe(true);
  expect(errors).toEqual([]);
});

test('a health station keeps what it gave away across a quick save and load', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Station save');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(6, 6, 0);
    if (!sfm.placeThing(3, 6, 'medic_station', { angle: 180 })) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.placeThing(11, 9, 'exit');
  });
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.setCondition(40);
    window.sfm.play.teleport(3.5, 6.5);
    window.sfm.play.face(180);
  });
  const healed = await page.evaluate(() => window.sfm.play.use(0.1));
  expect(healed.health).toBe(100);
  expect(healed.stations[0].charge).toBe(40);
  expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(true);
  const loaded = (await page.evaluate(() => window.sfm.play.quickLoad()))!;
  expect(loaded.stations[0].charge).toBe(40);
  // Emptied, saved and loaded: still empty.
  await page.evaluate(() => window.sfm.play.setCondition(50));
  const empty = await page.evaluate(() => window.sfm.play.use(0.1));
  expect(empty.stations[0].charge).toBe(0);
  await page.evaluate(() => window.sfm.play.quickSave());
  const again = (await page.evaluate(() => window.sfm.play.quickLoad()))!;
  expect(again.stations[0].charge).toBe(0);
  expect(errors).toEqual([]);
});

test('a barrel whose fuse is lit when the game is quick saved still goes off after loading', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Barrel save');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(12, 8, 'barrel');
    sfm.placeThing(22, 12, 'exit');
  });
  await play(page);
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.play.face(0);
    sfm.play.give('magnum');
    sfm.play.simulate({ weapon: 'magnum' }, 0.5);
    sfm.play.simulate({ fire: true }, 1 / 60); // more than the barrel's health: lit, a short fuse
    const lit = sfm.play.state()!.barrels[0];
    const saved = sfm.play.quickSave();
    sfm.play.simulate({}, 1);
    const afterBlast = sfm.play.state()!.barrels[0];
    sfm.play.quickLoad();
    sfm.play.simulate({}, 2);
    return { lit, saved, afterBlast, afterLoad: sfm.play.state()!.barrels[0] };
  });
  expect(r.lit.health).toBeLessThanOrEqual(0);
  expect(r.lit.gone).toBe(false);
  expect(r.saved).toBe(true);
  expect(r.afterBlast.gone).toBe(true);
  expect(r.afterLoad.gone).toBe(true);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- from map to map

test('a flag set in the first episode is still on in the next episode of a campaign', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Flags carry');
  const camp = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(11, 9, 'exit');
    sfm.story.addEvent('Remember', 'start', [{ do: 'flag', flag: 'met_vance', on: true }]);
    const first = sfm.getProject()!.levels[0].id;
    const second = sfm.addMap('empty', 'Second');
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(11, 9, 'exit');
    const e1 = sfm.story.addEpisode('One', [first]);
    const e2 = sfm.story.addEpisode('Two', [second]);
    return sfm.story.addCampaign('Both', [e1, e2]);
  });
  expect(await page.evaluate((c) => window.sfm.play.startGame('campaign:' + c), camp)).toBe(true);
  await page.getByTestId('title-new').click();
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const s1 = (await page.evaluate(() => window.sfm.play.simulate({}, 0.1)))!;
  expect(s1.story.flags).toContain('met_vance');
  // A weapon taken in episode one: a new campaign keeps nothing but the flags between episodes.
  await page.evaluate(() => {
    window.sfm.play.give('shotgun');
    window.sfm.play.teleport(11.5, 9.5);
    window.sfm.play.simulate({}, 0.1);
  });
  await page.getByTestId('play-next').click();
  await page.getByTestId('episode-done-go').click();
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.shell.position()?.episode)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const s2 = (await page.evaluate(() => window.sfm.play.state()))!;
  expect(s2.story.flags).toContain('met_vance');
  expect(s2.owned).not.toContain('shotgun');
  expect(errors).toEqual([]);
});

test('Continue in an exported game keeps the story flags, weapons, ammunition, health and armour brought into the map', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  // Exporting reads the app's 17 MB script again; Chrome's disk cache can fail to store it (net::ERR_CACHE_WRITE_FAILURE).
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Continue carry', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    sfm.story.addEvent('Remember', 'start', [{ do: 'flag', flag: 'met_vance', on: true }]);
    sfm.addMap('empty', 'Map two');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // Export the web page.
  const out = resolve('test-results/gauntlet-world');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-title').fill('Continue Carry');
  await page.getByTestId('export-title').blur();
  await page.getByTestId('export-platform-html').click();
  await expect(page.getByTestId('export-go')).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(out, `continue-${Date.now()}.html`);
  await download.saveAs(file);
  // Play it: map one sets the flag and gives a shotgun, then on to map two.
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.simulate({}, 0.1);
    p.give('shotgun');
    p.setReserve('shells', 33);
    p.setCondition(63, 40);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await game.getByTestId('play-next').click();
  await expect.poll(() => game.evaluate(() => window.sfm.shell.position()?.level)).toBe(1);
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const before = (await game.evaluate(() => window.sfm.play.state()))!;
  expect(before.story.flags).toContain('met_vance');
  expect(before.owned).toContain('shotgun');
  expect(before.health).toBe(63);
  expect(before.armor).toBe(40);
  expect(before.reserve.shells).toBe(33);
  // Quit, open the game again later, and Continue.
  await game.keyboard.press('Escape');
  await game.getByTestId('play-exit').click();
  await game.reload();
  await game.getByTestId('title-continue').click();
  await expect.poll(() => game.evaluate(() => window.sfm.shell.position()?.level)).toBe(1);
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const after = (await game.evaluate(() => window.sfm.play.state()))!;
  expect(after.story.flags).toContain('met_vance');
  expect(after.owned).toContain('shotgun');
  // Health, armour and ammunition as the map began (not a fresh kit).
  expect(after.health).toBe(before.health);
  expect(after.armor).toBe(before.armor);
  expect(after.reserve).toEqual(before.reserve);
  expect(errors).toEqual([]);
  await ctx.close();
});

// ---------------------------------------------------------------- the score

test('every enemy that dies counts: one a lava floor killed, one its burst killed, one a barrel it set off killed', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Kills');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    // A closed room far away: a bloater on lava, a zombie beside it, a barrel, and a zombie only the barrel reaches.
    sfm.createRoom(20, 2, 8, 5);
    sfm.setHazard([{ x: 22, y: 4 }], 'lava');
    sfm.setGameSettings({ barrels: { health: 1 } });
    sfm.setThingProps(sfm.placeThing(22, 4, 'enemy_bloater')!, { health: 5 });
    sfm.setThingProps(sfm.placeThing(21, 4, 'enemy_zombie')!, { health: 5 });
    sfm.placeThing(24, 4, 'barrel');
    sfm.setThingProps(sfm.placeThing(26, 4, 'enemy_zombie')!, { health: 5 });
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(4, 9, 'exit');
  });
  await play(page);
  const s = await sim(page, {}, 3);
  expect(s.enemies.map((e) => e.mode)).toEqual(['dead', 'dead', 'dead']);
  expect(s.barrels[0].gone).toBe(true);
  expect(s.stats.enemies).toBe(3);
  expect(s.stats.kills).toBe(3);
  expect(errors).toEqual([]);
});

test('a flashlight battery on a map whose flashlight never runs down is not an item to find', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Battery item');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(6, 6, 'pickup_battery');
    sfm.placeThing(8, 6, 'pickup_armor');
    sfm.placeThing(11, 9, 'exit');
  });
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.teleport(5.5, 6.5);
    window.sfm.play.face(0);
  });
  const s = await sim(page, { forward: 1 }, 0.8);
  expect(s.pickups.find((p) => p.type === 'pickup_armor')!.taken).toBe(true);
  expect(s.stats.itemsTotal).toBe(1);
  expect(s.stats.items).toBe(1);
  expect(errors).toEqual([]);
});

test('a taken artifact counts in the item total as well as in the items found', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Artifact item');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(6, 6, 'pickup_armor');
    sfm.placeThing(8, 6, 'artifact', { props: { name: 'Idol' } });
    // One that can only be looked at is not an item to find.
    sfm.placeThing(8, 9, 'artifact', { props: { name: 'Statue', collect: false } });
    sfm.placeThing(11, 9, 'exit');
  });
  await play(page);
  const start = (await page.evaluate(() => window.sfm.play.state()))!;
  expect(start.stats.itemsTotal).toBe(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(5.5, 6.5);
    window.sfm.play.face(0);
  });
  await sim(page, { forward: 1 }, 0.4);
  await page.evaluate(() => {
    window.sfm.play.teleport(7.3, 6.5);
    window.sfm.play.face(0);
  });
  await page.evaluate(() => window.sfm.play.use(0.05));
  await page.getByTestId('artifact-take').click();
  const s = (await page.evaluate(() => window.sfm.play.state()))!;
  expect(s.stats.items).toBe(2);
  expect(s.stats.itemsTotal).toBe(2);
  expect(errors).toEqual([]);
});
