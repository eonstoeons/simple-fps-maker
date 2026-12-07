/**
 * window.sfm for AI helpers (version 12): wrong input throws a clear error, "can't do that
 * here" answers false or null with a reason in sfm.lastError(), calls never use or change the
 * editor's brush or tool options, no mouse hints pop up, sfm.batch is one undo step, and
 * sfm.help describes every call.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** An empty project with one room: inside is x 3…10, y 3…8. */
async function start(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    await window.sfm.newProject(name, 'empty');
    window.sfm.createRoom(2, 2, 10, 8);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Run fn in the page; give back what it threw (its message), or null. */
const thrown = (page: Page, fn: () => unknown) =>
  page.evaluate(
    `(() => { try { (${fn.toString()})(); return null; } catch (e) { return { name: e.name, message: e.message, last: window.sfm.lastError() }; } })()`,
  ) as Promise<{
    name: string;
    message: string;
    last: { code: string; message: string; hint: string } | null;
  } | null>;

test('wrong input throws an error that says what is allowed', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Wrong input');
  const steps = await page.evaluate(() => window.sfm.history().undo.length);

  const key = await thrown(page, () => window.sfm.placeDoor(6, 2, { key: 'green' as never }));
  expect(key?.message).toMatch(/opts\.key must be 'red', 'blue', 'yellow' or null, not "green"/);
  expect(key?.last?.code).toBe('bad_input');

  const tex = await thrown(page, () => window.sfm.paint([{ x: 2, y: 2 }], 'wall', 'wall_rusty_hospital'));
  expect(tex?.message).toMatch(/"wall_rusty_hospital" is not a texture\. Did you mean .*'wall_rust'/);
  expect(tex?.message).toContain('sfm.textures()');

  // "spider" became a real library creature (wildlife-insects), so the unknown example is a made-up id.
  const spider = await thrown(page, () => window.sfm.setGameSettings({ enemies: { spidr_beast: { health: 5 } } } as never));
  expect(spider?.message).toMatch(/"spidr_beast" is not an enemy\. .*zombie/);

  const sky = await thrown(page, () => window.sfm.setEnvironment({ sky: 'purple' as never }));
  expect(sky?.name).not.toBe('TypeError');
  expect(sky?.message).toMatch(/'sunny', 'cloudy', 'dusk' or 'night', not "purple"/);

  const doc = await thrown(page, () => window.sfm.story.addDocument({ title: 'Note', text: 'Hi' } as never));
  expect(doc?.message).toMatch(/name must be a string, not an object/);

  const type = await thrown(page, () => window.sfm.placeThing(5, 5, 'spider' as never));
  expect(type?.message).toMatch(/"spider" is not an object type\..*sfm\.thingTypes\(\)/);

  const opt = await thrown(page, () => window.sfm.createRoom(14, 2, 6, 6, { roomheight: 16 } as never));
  expect(opt?.message).toMatch(/no option "roomheight"\. Did you mean "roomHeight"\?/);

  const tpl = await thrown(page, () => window.sfm.addMap('castle' as never));
  expect(tpl?.message).toMatch(/"castle" is not a template\..*'starter-room'.*sfm\.templates\(\)/);

  // Nothing changed.
  expect(await page.evaluate(() => window.sfm.history().undo.length)).toBe(steps);
  expect(await page.evaluate(() => window.sfm.getCell(2, 2)?.wall)).toBe('wall_concrete');
  expect(errors).toEqual([]);
});

test("can't do that here: false or null, a reason in lastError, and nothing changes", async ({ page }) => {
  await start(page, 'Not here');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const steps = sfm.history().undo.length;
    const out: Record<string, { answer: unknown; error: { code: string; message: string; hint: string } | null }> = {};
    const note = (name: string, answer: unknown) => (out[name] = { answer, error: sfm.lastError() });
    note('doorInEmptySpace', sfm.placeDoor(30, 30));
    note('doorInTheOpen', sfm.placeDoor(6, 5));
    note('corridorFromNothing', sfm.connect({ x: 30, y: 30 }, { x: 40, y: 30 }));
    note('stairsToItself', sfm.createStairs({ x: 5, y: 5 }, { x: 5, y: 5 }));
    note('roomTooSmall', sfm.createRoom(20, 20, 2, 2));
    note('roomOffMap', sfm.createRoom(44, 44, 10, 10));
    note('thingInWall', sfm.placeThing(2, 5, 'enemy_zombie'));
    note('thingInEmptySpace', sfm.placeThing(30, 30, 'pickup_health'));
    note('switchInTheOpen', sfm.placeThing(6, 5, 'switch'));
    note('switchWrongWall', sfm.placeThing(3, 3, 'switch', { angle: 90 }));
    note('noSuchThing', sfm.removeThing('thg_nope'));
    note('noSuchFloor', sfm.switchFloor(5));
    note('pasteNothing', sfm.pasteArea(20, 20));
    note('startInWall', sfm.placePlayerStart(2, 2));
    const ok = sfm.placeThing(5, 5, 'pickup_health');
    note('afterSuccess', ok);
    return { out, steps, after: sfm.history().undo.length };
  });
  const o = r.out;
  const expectFail = (name: string, answer: unknown, code: string, words: RegExp) => {
    expect(o[name].answer, name).toBe(answer);
    expect(o[name].error?.code, name).toBe(code);
    expect(o[name].error?.message, name).toMatch(words);
    expect(o[name].error?.hint, name).toBeTruthy();
  };
  expectFail('doorInEmptySpace', false, 'empty_space', /empty space/);
  expectFail('doorInTheOpen', false, 'not_in_wall', /no wall beside it/);
  expectFail('corridorFromNothing', false, 'not_from_a_room', /empty space/);
  expectFail('stairsToItself', false, 'same_point', /same cell/);
  expectFail('roomTooSmall', false, 'too_small', /at least 3 × 3/);
  expectFail('roomOffMap', false, 'off_map', /48 × 48/);
  expectFail('thingInWall', null, 'not_open_floor', /a wall/);
  expectFail('thingInEmptySpace', null, 'not_open_floor', /empty space/);
  expectFail('switchInTheOpen', null, 'no_wall_beside', /no wall beside/);
  expectFail('switchWrongWall', null, 'no_wall_that_side', /south side/);
  expectFail('noSuchThing', false, 'no_such_thing', /thg_nope/);
  expectFail('noSuchFloor', false, 'no_such_floor', /no floor 5/);
  expectFail('pasteNothing', false, 'nothing_copied', /Nothing has been copied/);
  expectFail('startInWall', false, 'not_open_floor', /a wall/);
  expect(typeof o.afterSuccess.answer).toBe('string');
  expect(o.afterSuccess.error).toBeNull();
  // Only the health pack was added.
  expect(r.after).toBe(r.steps + 1);
});

test('no mouse hints pop up during scripted calls', async ({ page }) => {
  await start(page, 'Quiet');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(2, 5, 'enemy_zombie'); // in a wall
    sfm.placeThing(6, 5, 'switch'); // no wall beside it
    const sw = sfm.placeThing(3, 3, 'switch', { angle: 270 })!;
    sfm.linkSwitch(sw, 6, 5); // not a door
    sfm.connect({ x: 11, y: 5 }, { x: 16, y: 5 });
    sfm.placeDoor(13, 5);
    sfm.linkSwitch(sw, 13, 5); // a door: linked
    sfm.placeWindow(30, 30); // nowhere
  });
  await page.waitForTimeout(300);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test("calls never use or change the editor's brush or tool options", async ({ page }) => {
  await start(page, 'Same result');
  // The person picks the Room tool, a brick wall and a floor height of 16.
  await page.evaluate(() => window.sfm.setTool('room'));
  await page.getByTestId('opt-wall').click();
  await page.getByTestId('tex-option-wall_brick').click();
  const height = page.getByTestId('opt-room-floor').locator('input');
  await height.fill('16');
  await height.press('Enter');
  await expect(height).toHaveValue('16');
  const tip = await page.getByTestId('opt-wall').getAttribute('data-tip');

  const cells = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(14, 2, 8, 8); // defaults
    sfm.createRoom(26, 2, 8, 8, { wall: 'wall_stone', floorHeight: 4, roomHeight: 16 });
    sfm.createRoom(14, 14, 8, 8); // defaults again: nothing carried over
    sfm.connect({ x: 17, y: 9 }, { x: 17, y: 14 }, { width: 3, wall: 'wall_metal' });
    sfm.connect({ x: 21, y: 5 }, { x: 26, y: 5 });
    sfm.placeDoor(23, 5);
    return {
      a: sfm.getCell(14, 2),
      aFloor: sfm.getCell(16, 5),
      b: sfm.getCell(26, 2),
      bFloor: sfm.getCell(28, 5),
      c: sfm.getCell(14, 14),
      cFloor: sfm.getCell(16, 16),
      corridorWall: sfm.getCell(22, 4),
      door: sfm.getCell(23, 5),
    };
  });
  expect(cells.a?.wall).toBe('wall_concrete');
  expect(cells.aFloor).toMatchObject({ floor: 'floor_concrete', ceiling: 'ceil_panels', floorHeight: 0, ceilingHeight: 8 });
  expect(cells.b?.wall).toBe('wall_stone');
  expect(cells.bFloor).toMatchObject({ floorHeight: 4, ceilingHeight: 20 });
  expect(cells.c?.wall).toBe('wall_concrete');
  expect(cells.cFloor).toMatchObject({ floorHeight: 0, ceilingHeight: 8 });
  expect(cells.corridorWall?.wall).toBe('wall_concrete');
  expect(cells.door?.door?.texture).toBe('door_metal');

  // The person's choices are as they left them.
  await expect(height).toHaveValue('16');
  expect(await page.getByTestId('opt-wall').getAttribute('data-tip')).toBe(tip);
});

test('sfm.batch: one undo step, undone if it throws, and a record of what changed', async ({ page }) => {
  await start(page, 'Batches');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const before = sfm.history().undo.length;
    const answer = sfm.batch('AI: two more rooms', () => {
      sfm.createRoom(14, 2, 8, 8);
      sfm.createRoom(26, 2, 8, 8);
      sfm.connect({ x: 21, y: 5 }, { x: 26, y: 5 });
      sfm.placeThing(16, 5, 'enemy_zombie');
      return 'built';
    });
    const steps = sfm.history().undo;
    const record = sfm.changes().at(-1);

    let message = '';
    try {
      await sfm.batch('AI: half a room', async () => {
        sfm.createRoom(2, 20, 8, 8);
        await new Promise((r) => setTimeout(r, 20));
        sfm.paint([{ x: 3, y: 21 }], 'wall', 'no_such_texture');
      });
    } catch (e) {
      message = (e as Error).message;
    }
    const rolledBack = sfm.getCell(2, 20)?.kind;
    const failed = sfm.changes().at(-1);
    const stepsAfterFail = sfm.history().undo.length;

    const asyncAnswer = await sfm.batch('AI: later', async () => {
      sfm.createRoom(2, 20, 8, 8);
      await new Promise((r) => setTimeout(r, 20));
      sfm.createRoom(14, 20, 8, 8);
      return 7;
    });
    const stepsAsync = sfm.history().undo;

    let undoInside = '';
    sfm.batch('AI: try undo', () => {
      try {
        sfm.undo();
      } catch (e) {
        undoInside = (e as Error).message;
      }
    });
    const emptyBatchSteps = sfm.history().undo.length;

    sfm.undo(); // takes 'AI: later' away in one step
    const afterUndo = [sfm.getCell(2, 20)?.kind, sfm.getCell(14, 20)?.kind];
    sfm.undo(); // and 'AI: two more rooms'
    const afterSecondUndo = [sfm.getCell(14, 2)?.kind, sfm.getCell(26, 2)?.kind, sfm.things().length];
    return {
      before,
      answer,
      steps,
      record,
      message,
      rolledBack,
      failed,
      stepsAfterFail,
      asyncAnswer,
      stepsAsync,
      undoInside,
      emptyBatchSteps,
      afterUndo,
      afterSecondUndo,
      count: sfm.changes().length,
    };
  });
  expect(r.answer).toBe('built');
  expect(r.steps.length).toBe(r.before + 1);
  expect(r.steps.at(-1)).toBe('AI: two more rooms');
  expect(r.record?.ok).toBe(true);
  expect(r.record?.label).toBe('AI: two more rooms');
  expect(r.record?.floors[0].cells.added).toBeGreaterThan(100);
  expect(r.record?.floors[0].things.added.map((t) => t.type)).toEqual(['enemy_zombie']);

  expect(r.message).toMatch(/"no_such_texture" is not a texture/);
  expect(r.rolledBack).toBe('empty');
  expect(r.failed?.ok).toBe(false);
  expect(r.failed?.error).toMatch(/no_such_texture/);
  expect(r.stepsAfterFail).toBe(r.before + 1);

  expect(r.asyncAnswer).toBe(7);
  expect(r.stepsAsync.length).toBe(r.before + 2);
  expect(r.stepsAsync.at(-1)).toBe('AI: later');
  expect(r.undoInside).toMatch(/cannot be used inside sfm\.batch/);
  expect(r.emptyBatchSteps).toBe(r.before + 2);
  expect(r.afterUndo).toEqual(['empty', 'empty']);
  expect(r.afterSecondUndo).toEqual(['empty', 'empty', 0]);
  expect(r.count).toBe(4);
});

test('sfm.fixProblem does what the Fix it button does, as one undo step', async ({ page }) => {
  await start(page, 'Fixes');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const before = sfm.problems().map((p) => ({ id: p.id, fix: p.fix }));
    const steps = sfm.history().undo.length;
    const start = sfm.fixProblem('no-start');
    const exit = sfm.fixProblem(sfm.problems().find((p) => p.id === 'no-exit')!);
    const after = sfm.problems().map((p) => p.id);
    const again = sfm.fixProblem('no-start');
    const why = sfm.lastError();
    let bad = '';
    try {
      sfm.fixProblem(42 as never);
    } catch (e) {
      bad = (e as Error).message;
    }
    return { before, steps, start, exit, after, again, why, bad, stepsAfter: sfm.history().undo.length, things: sfm.things().map((t) => t.type) };
  });
  expect(r.before.find((p) => p.id === 'no-start')?.fix).toBeTruthy();
  expect(r.start?.problem).toBe('no-start');
  expect(r.start?.did).toMatch(/Placed the player start/);
  expect(r.exit?.did).toMatch(/Placed a level exit/);
  expect(r.after).not.toContain('no-start');
  expect(r.after).not.toContain('no-exit');
  expect(r.stepsAfter).toBe(r.steps + 2);
  expect(r.things).toContain('exit');
  expect(r.again).toBeNull();
  expect(r.why?.code).toBe('no_such_problem');
  expect(r.bad).toMatch(/fixProblem needs a problem id/);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('every template, the ready-to-play games too, can start a project', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const games = sfm.templates().filter((t) => t.group === 'game');
    if (!games.length) return { games: 0, map: null };
    await sfm.newProject('A game', games[0].id);
    return { games: games.length, map: sfm.getLevel()?.name ?? null, problems: sfm.problems().filter((p) => p.severity === 'error').length };
  });
  if (r.games) expect(r.map).toBeTruthy();
});

test('sfm.help lists every call and explains one in full', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    let unknown = '';
    try {
      sfm.help('createRom');
    } catch (e) {
      unknown = (e as Error).message;
    }
    return { all: sfm.help(), one: sfm.help('createRoom'), story: sfm.help('story.addDocument'), unknown, version: sfm.version };
  });
  expect(r.version).toBe(12);
  for (const name of ['createRoom(', 'batch(', 'lastError(', 'play.start(', 'story.addDocument(', 'shell.screen(']) expect(r.all, name).toContain(name);
  expect(r.one).toContain('opts.roomHeight: number = 8');
  expect(r.one).toContain('Example:');
  expect(r.story).toContain('name: string');
  expect(r.unknown).toMatch(/Did you mean 'createRoom'/);
});
