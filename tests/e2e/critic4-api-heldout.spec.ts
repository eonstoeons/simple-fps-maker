/**
 * Critic 4 (API) held-out tests: written by the critic, never seen by the builder. Each states what
 * docs/SFM_API.md, docs/AI_GUIDE.md, tests/BAR.md or tests/BUGS.md promise; a failing test is a bug.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors } from './helpers';

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Three changing calls, made while the owner may be holding the mouse: what each answered. */
function tryCalls(page: Page) {
  return page.evaluate(async () => {
    const sfm = window.sfm;
    const code = () => sfm.lastError()?.code ?? null;
    const out: Record<string, string | null> = {};
    const t = async (n: string, f: () => unknown) => {
      try {
        await f();
        out[n] = code();
      } catch {
        out[n] = code();
      }
    };
    await t('createRoom', () => sfm.createRoom(36, 36, 5, 5));
    await t('select', () => sfm.select([{ x: 38, y: 38 }]));
    await t('placeThing', () => sfm.placeThing(5, 5, 'pickup_health'));
    return out;
  });
}
const BUSY = { createRoom: 'busy', select: 'busy', placeThing: 'busy' };

// ------------------------------------------------------------------------------------------------
// C4-1 (API-12/14/25 "the guard covers every map gesture"): stairs, pan (Grab tool, middle button,
// Space), right-click erase, moving an object, turning the player start and a touch pinch all hold
// the API off; after the release calls work again and the owner's own stroke landed.
test('C4-1 every map gesture holds the API off, and calls work once it ends', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await open(page, 'C4-1');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(8, 6, 'pickup_health');
  });
  const seen: Record<string, unknown> = {};
  const gesture = async (name: string, tool: string, from: [number, number], to: [number, number], button: 'left' | 'middle' | 'right' = 'left', key?: string) => {
    await page.evaluate((t) => window.sfm.setTool(t as never), tool);
    const a = await cellPoint(page, ...from);
    const b = await cellPoint(page, ...to);
    await page.mouse.move(a.x, a.y);
    if (key) await page.keyboard.down(key);
    await page.mouse.down({ button });
    await page.mouse.move(b.x, b.y, { steps: 6 });
    const during = await tryCalls(page);
    await page.mouse.up({ button });
    if (key) await page.keyboard.up(key);
    const after = await page.evaluate(() => {
      const r = window.sfm.select([{ x: 5, y: 5 }]);
      return [r ?? null, window.sfm.lastError()?.code ?? null];
    });
    seen[name] = { during, after };
  };
  await gesture('stairs', 'stairs', [20, 30], [20, 36]);
  await gesture('grab pan', 'hand', [20, 20], [24, 24]);
  await gesture('middle-button pan', 'select', [20, 20], [24, 24], 'middle');
  await gesture('Space pan', 'wall', [20, 20], [24, 24], 'left', 'Space');
  await gesture('move an object', 'select', [8, 6], [10, 8]);
  await gesture('turn the player start', 'start', [4, 4], [6, 6]);
  await page.getByTestId('right-erase').click();
  await gesture('right-click erase', 'select', [20, 20], [24, 20], 'right');
  for (const [name, v] of Object.entries(seen)) {
    expect.soft((v as { during: unknown }).during, `calls during ${name}`).toEqual(BUSY);
    expect.soft((v as { after: unknown }).after, `a call after ${name}`).toEqual([null, null]);
  }
  const landed = await page.evaluate(() => ({ stairs: window.sfm.getCell(20, 33)?.kind, health: window.sfm.things().find((t) => t.type === 'pickup_health') }));
  expect(landed.stairs).toBe('floor');
  expect(landed.health).toMatchObject({ x: 10.5, y: 8.5 });
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------------------------------------
// C4-2 (task rule and the code's own comment in MapCanvas: "Letting go anywhere ... always ends the
// hold, so it can never stay stuck"): the browser does not always report the release (Alt+Tab or a
// system dialog while the button is down: the mouse comes back with no button held). Once the owner
// is no longer holding the mouse and clicks somewhere else, scripts are not told "busy" any more,
// and moving the mouse over the map with no button held draws nothing.
test('C4-2 a release the browser never reported does not keep every script busy', async ({ page }) => {
  await open(page, 'C4-2');
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 12, 10);
    window.sfm.setTool('wall');
  });
  const cdp = await page.context().newCDPSession(page);
  const mouse = (type: string, x: number, y: number, held: boolean) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: 1 } as never);
  const a = await cellPoint(page, 20, 20);
  const b = await cellPoint(page, 24, 20);
  await mouse('mouseMoved', a.x, a.y, false);
  await mouse('mousePressed', a.x, a.y, true);
  await mouse('mouseMoved', b.x, b.y, true);
  expect(await tryCalls(page)).toEqual(BUSY);
  // The window loses focus; the mouse comes back over the map with no button held.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const c = await cellPoint(page, 24, 26);
  await mouse('mouseMoved', c.x, c.y, false);
  const painted = await page.evaluate(() => [24, 25, 26].map((y) => window.sfm.getCell(24, y)?.kind));
  // The owner clicks a button that is not on the map.
  const grid = (await page.getByTestId('right-erase').boundingBox())!;
  await mouse('mouseMoved', grid.x + 5, grid.y + 5, false);
  await mouse('mousePressed', grid.x + 5, grid.y + 5, true);
  await mouse('mouseReleased', grid.x + 5, grid.y + 5, false);
  const after = await tryCalls(page);
  expect.soft(painted, 'moving the mouse with no button held paints nothing').toEqual(['empty', 'empty', 'empty']);
  expect(after, 'scripts once the owner has let go and clicked elsewhere').toEqual({ createRoom: null, select: null, placeThing: null });
});

// ------------------------------------------------------------------------------------------------
// C4-3 (BAR 1: "no control that does something else"; API-12's rule: a script never changes what the
// owner is in the middle of): the owner right-clicks inside their 4 selected cells and picks
// "Erase 4 selected cells" while a script selects another room meanwhile. The menu erases the 4
// cells it named (or the script's select waits/answers busy), never the script's selection.
test('C4-3 a right-click menu item does what it says even when a script selected elsewhere meanwhile', async ({ page }) => {
  await open(page, 'C4-3');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(20, 2, 12, 10);
    sfm.setTool('select');
    sfm.select([
      { x: 4, y: 4 },
      { x: 5, y: 4 },
      { x: 4, y: 5 },
      { x: 5, y: 5 },
    ]);
  });
  const p = await cellPoint(page, 4, 4);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect(page.getByText('Erase 4 selected cells')).toBeVisible();
  await page.evaluate(() => {
    const cells: { x: number; y: number }[] = [];
    for (let y = 3; y < 11; y++) for (let x = 21; x < 31; x++) cells.push({ x, y });
    try {
      window.sfm.select(cells);
    } catch {
      // busy is a fine answer
    }
  });
  await page.getByText('Erase 4 selected cells').click();
  const r = await page.evaluate(() => {
    const kind = (x: number, y: number) => window.sfm.getCell(x, y)?.kind;
    let roomB = 0;
    for (let y = 3; y < 11; y++) for (let x = 21; x < 31; x++) if (kind(x, y) === 'floor') roomB++;
    return { a: [kind(4, 4), kind(5, 4), kind(4, 5), kind(5, 5)], roomB };
  });
  expect(r.roomB, "room B's 80 floor cells, which the owner never picked").toBe(80);
  expect(r.a, 'the 4 cells the menu named').toEqual(['empty', 'empty', 'empty', 'empty']);
});

// ------------------------------------------------------------------------------------------------
// C4-4 (same rule, the Properties panel): the owner drags the Light slider of the room they selected;
// a script selects another room before they let go. The light lands on the owner's room.
test('C4-4 the light slider changes the room the owner was changing, not one a script selected meanwhile', async ({ page }) => {
  await open(page, 'C4-4');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(20, 2, 12, 10);
    sfm.setTool('select');
    sfm.selectRoom(5, 5);
  });
  const slider = page.getByTestId('prop-light');
  await expect(slider).toBeVisible();
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.8, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, y, { steps: 4 });
  await page.evaluate(() => {
    try {
      window.sfm.selectRoom(25, 5);
    } catch {
      // busy is a fine answer
    }
  });
  await page.mouse.move(box.x + box.width * 0.1, y, { steps: 4 });
  await page.mouse.up();
  const r = await page.evaluate(() => ({ a: window.sfm.getCell(5, 5)!.light, b: window.sfm.getCell(25, 5)!.light }));
  expect(r.b, 'the room the script selected keeps its light').toBe(80);
  expect(r.a, "the owner's room got the light they dragged to").toBeLessThan(80);
});

// ------------------------------------------------------------------------------------------------
// C4-5 (BAR 3: every map can be finished, exit reachable; SFM_API applyRoomStyle: furniture goes
// "where it fits (corners and walls, wall middles kept clear)"): two rooms joined by sfm.connect (the
// API's own corridor, no door), start in one, exit in the other. Furnishing the first room never
// blocks the way to the exit.
test('C4-5 furniture from applyRoomStyle never blocks the corridor to the exit', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'C4-5');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.createRoom(20, 2, 10, 8);
    sfm.connect({ x: 10, y: 5 }, { x: 21, y: 5 });
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(27, 7, 'exit');
    const res = sfm.applyRoomStyle({ x: 4, y: 4 }, 'lab', { furniture: true });
    const inCorridor = sfm
      .getLevel()!
      .floors[0].things.filter((t) => t.type === 'decoration' && t.props.solid === true && t.x > 11 && t.x < 20 && Math.floor(t.y) === 5)
      .map((t) => `${String(t.props.art)} at ${t.x}, ${t.y}`);
    await sfm.play.start();
    sfm.play.holdTime(true);
    sfm.play.simulate({}, 0.1);
    const way = sfm.play.navDistance(27.5, 7.5);
    sfm.play.stop();
    return { res, inCorridor, way, problems: sfm.problems().map((p) => p.id.split(':')[0]) };
  });
  expect.soft(r.inCorridor, 'solid furniture standing in the 1-cell corridor').toEqual([]);
  expect(r.way, 'walking distance from the exit to the player (-1: no way)').toBeGreaterThan(0);
});

// ------------------------------------------------------------------------------------------------
// C4-6 (BAR 1: "what the map editor shows is what the game plays"; SFM_API setHazard: "A floor painted
// with floor_lava ... hurts by itself"): restyling or resetting a room with a lava pool never leaves
// a floor that looks harmless but burns. Every cell that hurts still looks like lava afterwards.
test('C4-6 a restyle or reset never leaves invisible lava', async ({ page }) => {
  await open(page, 'C4-6');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    sfm.setHazard(
      [
        { x: 6, y: 8 },
        { x: 7, y: 8 },
      ],
      'lava',
    );
    const lie = () => {
      const out: string[] = [];
      for (let y = 3; y <= 10; y++)
        for (let x = 3; x <= 12; x++) {
          const c = sfm.getCell(x, y)!;
          const hurts = (c.hazard && c.hazard !== 'none') || /^floor_(lava|acid|slime)$/.test(c.floor);
          const looks = /^floor_(lava|acid|slime)$/.test(c.floor);
          if (hurts && !looks) out.push(`(${x}, ${y}) ${c.floor} burns (${c.hazard})`);
        }
      return out;
    };
    const before = lie();
    sfm.applyRoomStyle({ x: 4, y: 4 }, 'lab');
    const restyled = lie();
    sfm.undo();
    sfm.resetRoomTextures({ x: 4, y: 4 });
    const reset = lie();
    sfm.undo();
    sfm.replaceTexture('floor_lava', 'floor_concrete');
    const replaced = lie();
    return { before, restyled, reset, replaced };
  });
  expect(r.before).toEqual([]);
  expect.soft(r.restyled, 'after applyRoomStyle').toEqual([]);
  expect.soft(r.reset, 'after resetRoomTextures').toEqual([]);
  expect.soft(r.replaced, 'after replaceTexture').toEqual([]);
});

// ------------------------------------------------------------------------------------------------
// C4-7 (API-29 row: "music name 81, HUD credits 6001 cut silently" fixed; SFM_API's rule that a call
// never stores what the next load changes): a value the game keeps shorter is refused with its limit,
// or stored exactly as given and kept the same after reopening. Never cut without a word.
test('C4-7 names and texts the game keeps shorter are refused, not cut silently or on reopen', async ({ page }) => {
  await open(page, 'C4-7');
  const made = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const boss = sfm.placeThing(8, 8, 'enemy_zombie')!;
    const levelId = sfm.getProject()!.levels[0].id;
    const given: Record<string, number> = {};
    const tryIt = (k: string, n: number, f: () => unknown) => {
      try {
        f();
        given[k] = n;
      } catch {
        // refused: fine
      }
    };
    tryIt('credits', 6001, () => sfm.setHud({ credits: 'c'.repeat(6001) }));
    tryIt('music', 81, () => sfm.makeMusic({ name: 'm'.repeat(81) }));
    tryIt('objective', 121, () => sfm.story.addObjective('o'.repeat(121), 'kill', { thing: boss }));
    tryIt('episode', 81, () => sfm.story.addEpisode('e'.repeat(81), [levelId]));
    tryIt('episodeText', 2001, () => sfm.story.addEpisode('E', [levelId], { description: 'd'.repeat(2001) }));
    const ep = sfm.story.addEpisode('Plain', [levelId]);
    tryIt('campaign', 81, () => sfm.story.addCampaign('k'.repeat(81), [ep]));
    // The row's counts: a 101st objective, a 201st episode, a 101st campaign.
    const count = (n: number, f: (i: number) => unknown) => {
      let ok = 0;
      for (let i = 0; i < n; i++) {
        try {
          f(i);
          ok++;
        } catch {
          break;
        }
      }
      return ok;
    };
    const counts = {
      objectives: sfm.story.objectives().list.length + count(101, (i) => sfm.story.addObjective(`O${i}`, 'kill', { thing: boss })),
      episodes: sfm.getProject()!.episodes.length + count(201, (i) => sfm.story.addEpisode(`E${i}`, [levelId])),
      campaigns: sfm.getProject()!.campaigns.length + count(101, (i) => sfm.story.addCampaign(`C${i}`, [ep])),
    };
    await sfm.save();
    return { id: sfm.getProject()!.id, given, counts };
  });
  const read = () =>
    page.evaluate(() => {
      const sfm = window.sfm;
      const p = sfm.getProject()!;
      const longest = (xs: number[]) => Math.max(0, ...xs);
      return {
        credits: sfm.hud().credits.length,
        music: longest(p.assets.filter((a) => a.kind === 'music').map((a) => a.name.length)),
        objective: longest(sfm.story.objectives().list.map((o) => o.text.length)),
        episode: longest(p.episodes.map((e) => e.name.length)),
        episodeText: longest(p.episodes.map((e) => e.description.length)),
        campaign: longest(p.campaigns.map((c) => c.name.length)),
      } as Record<string, number>;
    });
  const stored = await read();
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(async (id) => {
    if (window.sfm.getProject()?.id !== id) await window.sfm.openProject(id);
  }, made.id);
  const reopened = await read();
  const countsAfter = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return { objectives: window.sfm.story.objectives().list.length, episodes: p.episodes.length, campaigns: p.campaigns.length };
  });
  for (const [k, n] of Object.entries(made.given)) {
    expect.soft(stored[k], `${k}: ${n} letters accepted, stored`).toBe(n);
    expect.soft(reopened[k], `${k}: ${n} letters accepted, after reopening`).toBe(n);
  }
  expect.soft(countsAfter, 'objectives, episodes and campaigns accepted, after reopening').toEqual(made.counts);
});

// ------------------------------------------------------------------------------------------------
// C4-9 (API-33 row: a line's `when` names a thing that does not exist, "never shown; checker silent"):
// once the enemy a line waits for is removed, the line can never show; the map checker says so,
// as it does for an event on a deleted object (API-21).
test('C4-9 the checker names a dialogue line that waits for a removed enemy', async ({ page }) => {
  await open(page, 'C4-9');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(10, 8, 'exit');
    const boss = sfm.placeThing(8, 8, 'enemy_zombie')!;
    const d = sfm.addDialogue('After the fight');
    sfm.addLine(d, 'The boss is down.', { when: { if: 'killed', thing: boss } });
    sfm.triggerDialogue(d, 'start');
    const before = sfm.problems().length;
    sfm.removeThing(boss);
    return { before, after: sfm.problems().map((p) => `${p.severity}: ${p.message}`) };
  });
  expect(r.before).toBe(0);
  expect(r.after.join('\n')).toMatch(/line|dialogue|After the fight/i);
});

// ------------------------------------------------------------------------------------------------
// C4-10 (API-31's fix: "'open' and 'sky' refused outside floors and ceilings"; SFM_API: 'open' only on
// floors, 'sky' only on ceilings): every call that sets a texture refuses a wall or ceiling of
// 'open' and a floor or wall of 'sky', not only paint and applyRoomStyle.
test('C4-10 every texture call refuses open walls and ceilings and sky floors', async ({ page }) => {
  await open(page, 'C4-10');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const took: string[] = [];
    const t = (name: string, f: () => unknown) => {
      try {
        const v = f();
        if (v !== false && v !== null) took.push(name);
      } catch {
        // refused
      }
    };
    sfm.select([{ x: 2, y: 5 }]);
    t("setTexture('wall', 'open')", () => sfm.setTexture('wall', 'open'));
    sfm.select([{ x: 5, y: 5 }]);
    t("setTexture('ceiling', 'open')", () => sfm.setTexture('ceiling', 'open'));
    t("setTexture('floor', 'sky')", () => sfm.setTexture('floor', 'sky'));
    t("createRoom({ wall: 'open' })", () => sfm.createRoom(20, 2, 6, 6, { wall: 'open' }));
    t("createRoom({ floor: 'sky' })", () => sfm.createRoom(20, 12, 6, 6, { floor: 'sky' }));
    t("buildLevel room wall: 'open'", () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8, wall: 'open' }], start: 'a' }));
    return took;
  });
  expect(r).toEqual([]);
});

// ------------------------------------------------------------------------------------------------
// C4-8 (BAR 2 "nothing freezes"; API-M1/M4's rule that huge input costs nothing): sfm.textures with a
// huge search text answers within a second (or refuses it).
test('C4-8 a huge texture search does not freeze the page', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const ms = await page.evaluate(() => {
    const t0 = performance.now();
    try {
      window.sfm.textures({ search: 'a '.repeat(50_000), match: 'any' });
    } catch {
      // a refusal is fine
    }
    return performance.now() - t0;
  });
  expect(ms).toBeLessThan(1000);
});
