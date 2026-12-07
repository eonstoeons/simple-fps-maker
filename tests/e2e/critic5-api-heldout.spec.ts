/**
 * Critic 5 (API) held-out tests for round 5: API-38, API-39, API-40/12, API-41, API-42, and the LOW
 * rows API-29, API-31, API-33, API-43, API-44. Written from the rows in tests/BUGS.md, the docs
 * (docs/SFM_API.md, docs/AI_GUIDE.md) and the code's own promises, not from the builders' tests.
 * Some of these fail on purpose: each failing one is a bug named in critic 5's report.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { cellPoint } from './helpers';

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ------------------------------------------------------------------------------------------------
// C5-1 (API-38 row: furniture softlock, "checker silent"; its fix added the exit-blocked check):
// one big solid prop from the library (a cargo container) placed in a corridor two cells wide fills
// it. The player cannot get past; the checker must say so, as it does for furniture.
test('C5-1 a big solid prop filling a two-wide corridor: the player is stuck and the checker says so', async ({ page }) => {
  await open(page, 'C5-1');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.createRoom(22, 2, 10, 8);
    sfm.connect({ x: 10, y: 5 }, { x: 23, y: 5 }, { width: 2 });
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(28, 7, 'exit');
    const big = sfm.props().find((p) => p.id === 'cargo_container') ?? sfm.props().find((p) => p.solid && p.size >= 3.5)!;
    sfm.placeThing(16, 5, 'decoration', { props: { art: big.id } } as never);
    const problems = sfm.problems().map((p) => `${p.id}: ${p.message}`);
    // Play: try every lane along the corridor, eastward from its west end.
    await sfm.play.start();
    sfm.play.holdTime(true);
    let furthest = 0;
    for (const y of [5.3, 5.6, 6.0, 6.4, 6.7]) {
      sfm.play.teleport(13.5, y);
      sfm.play.face(0);
      sfm.play.simulate({ forward: 1 }, 3);
      furthest = Math.max(furthest, sfm.play.state()!.x);
    }
    sfm.play.stop();
    return { prop: { id: big.id, size: big.size }, problems, furthest };
  });
  fs.writeFileSync('.agents/critic5-api/heldout-c5-1.json', JSON.stringify(r, null, 1));
  expect(r.furthest, 'the prop really blocks the corridor in play').toBeLessThan(17);
  expect(r.problems.join('\n'), 'the checker names what stands in the way').toMatch(/exit-blocked|stand in the way|cannot get past/);
});

// ------------------------------------------------------------------------------------------------
// C5-2 (build.ts promise: "Take out any [furniture] that blocks a way in"; docs: a preset gives a
// room its look and furniture): buildLevel with a preset and rooms off-line, so a corridor meets a
// room at its corner. The level buildLevel makes is finishable: nothing blocks the way to the exit.
test('C5-2 buildLevel with furnished rooms whose corridors meet at a corner: nothing blocks the exit', async ({ page }) => {
  await open(page, 'C5-2');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const out: Record<string, string[]> = {};
    for (const preset of ['server', 'cafeteria', 'apartment']) {
      const res = sfm.buildLevel(
        {
          name: 'Corners',
          width: 48,
          height: 32,
          rooms: [
            { id: 'a', x: 2, y: 2, w: 10, h: 8, preset },
            { id: 'b', x: 16, y: 7, w: 10, h: 10, preset },
            { id: 'c', x: 30, y: 14, w: 9, h: 9, preset },
          ],
          links: [
            { from: 'a', to: 'b', key: 'red' },
            { from: 'b', to: 'c', door: true },
          ],
          start: 'a',
          exit: 'c',
        } as never,
        { replace: true } as never,
      );
      void res;
      out[preset] = sfm.problems().filter((p) => p.id.startsWith('exit-blocked')).map((p) => p.message);
    }
    return out;
  });
  fs.writeFileSync('.agents/critic5-api/heldout-c5-2.json', JSON.stringify(r, null, 1));
  expect(r).toEqual({ server: [], cafeteria: [], apartment: [] });
});

// ------------------------------------------------------------------------------------------------
// C5-3 (API-38 fix as documented: "Furniture keeps every way through the room open"): every room
// style's furniture, put in by applyRoomStyle, in rooms joined at their corners and in a 3 x 3 room
// with a key in a corner: the checker never finds the exit or a key cut off.
test('C5-3 every style’s furniture keeps the way to the exit and the key open', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'C5-3');
  const bad = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.createRoom(20, 2, 10, 8);
    sfm.createRoom(14, 14, 5, 5);
    sfm.connect({ x: 10, y: 3 }, { x: 21, y: 3 }); // meets both rooms at a corner row
    sfm.connect({ x: 24, y: 8 }, { x: 16, y: 15 }); // down into the 3 x 3 room
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeDoor(16, 14, { key: 'red' } as never);
    sfm.placeThing(28, 8, 'key_red');
    sfm.placeThing(17, 17, 'exit');
    const base = sfm.problems().filter((p) => /^(exit|unreach|key)/.test(p.id)).length;
    const out: string[] = [];
    for (const { id } of sfm.roomPresets()) {
      const steps = sfm.history().undo.length;
      sfm.applyRoomStyle([{ x: 5, y: 5 }, { x: 25, y: 5 }, { x: 16, y: 16 }], id, { furniture: true });
      const now = sfm.problems().filter((p) => /^(exit|unreach|key)/.test(p.id));
      if (now.length > base) out.push(`${id}: ${now.map((p) => p.message).join(' | ')}`);
      while (sfm.history().undo.length > steps) sfm.undo();
    }
    return { base, out };
  });
  expect(bad.base).toBe(0);
  expect(bad.out).toEqual([]);
});

// ------------------------------------------------------------------------------------------------
// C5-4 (API-39 row and its docs: "floors that hurt keep their look"; replaceTexture "takes the
// hurt with it"): lava, acid and slime made with setHazard, on any picture, through restyle, reset
// and replace: a floor that hurts either looks like it or the checker names it (hidden-hazard).
test('C5-4 a floor that hurts never looks harmless without a warning, whatever restyles it', async ({ page }) => {
  await open(page, 'C5-4');
  const lies = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(20, 2, 12, 10);
    sfm.connect({ x: 13, y: 5 }, { x: 21, y: 5 });
    const pool = [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 5, y: 6 },
      { x: 6, y: 6 },
    ];
    const out: string[] = [];
    const looks = /lava|magma|acid|slime|toxic|poison|hazard|ooze|sludge|molten|contaminated/;
    for (const kind of ['lava', 'acid', 'slime'] as const)
      for (const picture of [`floor_${kind}`, 'floor_tile', null])
        for (const [name, op] of [
          ['restyle', () => sfm.applyRoomStyle({ x: 8, y: 8 }, 'lab')],
          ['restyle own look', () => sfm.applyRoomStyle({ x: 8, y: 8 }, { floor: 'floor_wood' })],
          ['reset', () => sfm.resetRoomTextures({ x: 8, y: 8 })],
          ['replace its picture', () => sfm.replaceTexture(sfm.getCell(5, 5)!.floor, 'floor_tile', { surface: 'floor' })],
          ['replace on every map', () => sfm.replaceTexture(sfm.getCell(5, 5)!.floor, 'floor_wood', { map: 'all' })],
        ] as const) {
          const steps = sfm.history().undo.length;
          sfm.select(pool);
          if (picture) sfm.setTexture('floor', picture);
          sfm.setHazard(pool, kind, !picture);
          sfm.select([]);
          try {
            op();
          } catch {
            // refused is fine
          }
          const hidden = sfm.problems().some((p) => p.id.startsWith('hidden-hazard'));
          for (const c of pool) {
            const cell = sfm.getCell(c.x, c.y)!;
            const hurts = cell.hazard && cell.hazard !== 'none' ? cell.hazard : /floor_(lava|acid|slime)$/.test(cell.floor) ? 'picture' : null;
            if (hurts && !looks.test(cell.floor) && !hidden) out.push(`${kind} on ${picture ?? 'its own'} then ${name}: ${cell.floor} hurts (${hurts}), checker silent`);
          }
          while (sfm.history().undo.length > steps) sfm.undo();
        }
    return out;
  });
  expect(lies).toEqual([]);
});

// C5-4b (SFM_API replaceTexture: "Replacing floor_lava, floor_acid or floor_slime on a floor made to
// hurt with it (setHazard) takes the hurt with it: the floor then hurts only if its new picture does").
test('C5-4b replacing the picture of a lava, acid or slime floor takes the hurt with it', async ({ page }) => {
  await open(page, 'C5-4b');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const out: Record<string, unknown> = {};
    for (const kind of ['lava', 'acid', 'slime'] as const) {
      const steps = sfm.history().undo.length;
      sfm.setHazard([{ x: 5, y: 5 }], kind);
      sfm.replaceTexture(`floor_${kind}`, 'floor_tile', { surface: 'floor' });
      const c = sfm.getCell(5, 5)!;
      out[kind] = { floor: c.floor, hazard: c.hazard ?? null };
      while (sfm.history().undo.length > steps) sfm.undo();
    }
    return out;
  });
  expect(r).toEqual({
    lava: { floor: 'floor_tile', hazard: null },
    acid: { floor: 'floor_tile', hazard: null },
    slime: { floor: 'floor_tile', hazard: null },
  });
});

// ------------------------------------------------------------------------------------------------
// C5-5 (API-39, the classic game template's lava hall): restyle and reset keep the lava looking like
// lava, and in play it still burns; water that burns (acid sewer) keeps its water and its burn.
test('C5-5 lava in the classic template and acid water stay visible through restyle and reset', async ({ page }) => {
  await open(page, 'C5-5');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('C5-5 classic', 'classic');
    const W = sfm.getLevel()!.floors[0].width;
    const lava = sfm.getLevel()!.floors[0].cells.flatMap((c, i) => (c.floor === 'floor_lava' ? [{ x: i % W, y: Math.floor(i / W) }] : []));
    const at = lava[0];
    sfm.applyRoomStyle({ x: at.x, y: at.y }, 'office');
    const afterStyle = sfm.getCell(at.x, at.y)!.floor;
    sfm.resetRoomTextures({ x: at.x, y: at.y });
    const afterReset = sfm.getCell(at.x, at.y)!.floor;
    // Acid water in a room of its own.
    sfm.createRoom(2, 36, 10, 8);
    const pool = [
      { x: 5, y: 39 },
      { x: 6, y: 39 },
    ];
    sfm.setWater(pool, { depth: 'shallow', colour: 'sewer', hazard: 'acid' });
    sfm.applyRoomStyle({ x: 8, y: 40 }, 'sewer');
    sfm.resetRoomTextures({ x: 8, y: 40 });
    const water = sfm.getCell(5, 39)!.water as { hazard?: string } | undefined;
    return { count: lava.length, afterStyle, afterReset, water: water?.hazard ?? null };
  });
  expect(r.count).toBeGreaterThan(0);
  expect(r.afterStyle).toBe('floor_lava');
  expect(r.afterReset).toBe('floor_lava');
  expect(r.water).toBe('acid');
});

// ------------------------------------------------------------------------------------------------
// API-40 / API-12 (row: "the API hold sticks after a release the browser never reports: every
// script call answers busy for ever and hovering the map keeps painting"; the task: an API call
// waiting on a hold always goes on, and hover never paints).

const mouse = (cdp: CDPSession, type: string, x: number, y: number, buttons: number, pointerType: 'mouse' | 'pen' = 'mouse') =>
  cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: 1, pointerType } as never);

const busyNow = (page: Page) =>
  page.evaluate(() => {
    try {
      window.sfm.select([{ x: 5, y: 5 }]);
    } catch {
      // the code says
    }
    return window.sfm.lastError()?.code ?? null;
  });

/** newProject asked for while the recovery copy is slow to write, so the owner's hold starts while it waits. */
const askSwapSlowly = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { made: string; before: string; slowed?: boolean };
    if (!w.slowed) {
      w.slowed = true;
      const was = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
      Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
        configurable: true,
        get() {
          return was.get!.call(this);
        },
        set(fn: ((ev: Event) => void) | null) {
          was.set!.call(this, fn && ((ev: Event) => setTimeout(() => fn.call(this, ev), 1200)));
        },
      });
    }
    window.sfm.createRoom(44, 2, 6, 6);
    w.before = window.sfm.getProject()!.id;
    w.made = 'waiting';
    window.sfm.newProject('After the hold', 'empty').then(
      () => (w.made = 'done'),
      (e) => (w.made = 'failed: ' + String(e).slice(0, 60)),
    );
  });
const swapped = async (page: Page) => {
  for (let i = 0; i < 80; i++) {
    const m = await page.evaluate(() => (window as unknown as { made: string }).made);
    if (m !== 'waiting') return m;
    await page.waitForTimeout(100);
  }
  return 'still waiting after 8 s';
};
const stillOld = (page: Page) => page.evaluate(() => window.sfm.getProject()!.id === (window as unknown as { before: string }).before);

async function editorWithRooms(page: Page, name: string): Promise<CDPSession> {
  await open(page, name);
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 14, 12);
    window.sfm.createRoom(30, 2, 10, 8);
  });
  return page.context().newCDPSession(page);
}

test('C5-6 a pen whose lift the browser never reports: hovering paints nothing, scripts go on, a waiting swap goes on', async ({ page }) => {
  const cdp = await editorWithRooms(page, 'C5-6');
  await page.evaluate(() => window.sfm.setTool('wall'));
  const a = await cellPoint(page, 20, 20);
  const b = await cellPoint(page, 24, 20);
  await mouse(cdp, 'mouseMoved', a.x, a.y, 0, 'pen');
  await askSwapSlowly(page);
  await mouse(cdp, 'mousePressed', a.x, a.y, 1, 'pen');
  await mouse(cdp, 'mouseMoved', b.x, b.y, 1, 'pen');
  expect(await busyNow(page)).toBe('busy');
  await page.waitForTimeout(1700);
  expect(await stillOld(page), 'the swap waits while the pen is down').toBe(true);
  for (const y of [22, 24, 26]) {
    const p = await cellPoint(page, 24, y);
    await mouse(cdp, 'mouseMoved', p.x, p.y, 0, 'pen');
  }
  const painted = await page.evaluate(() => [22, 24, 26].map((y) => window.sfm.getCell(24, y)!.kind));
  expect(painted).toEqual(['empty', 'empty', 'empty']);
  expect(await busyNow(page)).toBeNull();
  expect(await swapped(page)).toBe('done');
});

test('C5-7 every map drag whose release is lost (window blur, tab hidden, or the mouse back with no button): scripts and a waiting swap go on, hover paints nothing', async ({ page }) => {
  test.setTimeout(240_000);
  const cdp = await editorWithRooms(page, 'C5-7');
  const bad: string[] = [];
  for (const [tool, from, to] of [
    ['wall', [20, 18], [24, 18]],
    ['room', [18, 16], [26, 24]],
    ['select', [18, 16], [24, 22]],
    ['corridor', [16, 6], [24, 6]],
  ] as const)
    for (const ending of ['blur', 'hidden', 'no button'] as const) {
      await page.evaluate((t) => window.sfm.setTool(t as never), tool);
      const a = await cellPoint(page, from[0], from[1]);
      const b = await cellPoint(page, to[0], to[1]);
      await mouse(cdp, 'mouseMoved', a.x, a.y, 0);
      await askSwapSlowly(page);
      await mouse(cdp, 'mousePressed', a.x, a.y, 1);
      await mouse(cdp, 'mouseMoved', b.x, b.y, 1);
      const during = await busyNow(page);
      await page.waitForTimeout(1600);
      const waited = await stillOld(page);
      if (ending === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      if (ending === 'hidden')
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
          document.dispatchEvent(new Event('visibilitychange'));
          delete (document as unknown as Record<string, unknown>).hidden;
        });
      // Blur or hidden alone ends the hold, before the mouse comes back over the map.
      const freed = ending === 'no button' ? null : await busyNow(page);
      for (const y of [32, 34]) {
        const p = await cellPoint(page, 22, y);
        await mouse(cdp, 'mouseMoved', p.x, p.y, 0);
      }
      const painted = await page.evaluate(() => [32, 34].filter((y) => window.sfm.getCell(22, y)!.kind !== 'empty').length);
      const after = await busyNow(page);
      const made = await swapped(page);
      const got = JSON.stringify({ during, waited, freed, painted, after, made });
      if (got !== JSON.stringify({ during: 'busy', waited: true, freed: null, painted: 0, after: null, made: 'done' })) bad.push(`${tool} / ${ending}: ${got}`);
      await page.evaluate(() => {
        window.sfm.createRoom(2, 2, 14, 12);
        window.sfm.createRoom(30, 2, 10, 8);
      });
    }
  expect(bad).toEqual([]);
});

test('C5-8 a number box typed in, then the window really loses focus: scripts and a waiting swap go on', async ({ page, context }) => {
  const cdp = await editorWithRooms(page, 'C5-8');
  await page.evaluate(() => {
    window.sfm.setTool('select');
    window.sfm.selectRoom(5, 5);
  });
  const box = page.getByTestId('prop-floor-height').locator('input');
  await box.click();
  await askSwapSlowly(page);
  await box.fill('');
  await page.keyboard.type('3');
  expect(await busyNow(page)).toBe('busy');
  await page.waitForTimeout(1600);
  expect(await stillOld(page)).toBe(true);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const other = await context.newPage();
  await other.bringToFront();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.hasFocus())).toBe(false);
  expect(await busyNow(page)).toBeNull();
  expect(await swapped(page)).toBe('done');
  await other.close();
});

// The map drops a lost hold when the mouse comes back with no button held (MapCanvas: "Letting go
// anywhere ... always ends the hold, so it can never stay stuck"); a slider held the same way
// keeps every script busy, and a waiting swap waiting, until the owner happens to click.
test('C5-9 the Light slider whose release is lost: moving the mouse with no button held frees scripts', async ({ page }) => {
  const cdp = await editorWithRooms(page, 'C5-9');
  await page.evaluate(() => {
    window.sfm.setTool('select');
    window.sfm.selectRoom(5, 5);
  });
  const box = (await page.getByTestId('prop-light').boundingBox())!;
  const y = box.y + box.height / 2;
  await mouse(cdp, 'mouseMoved', box.x + box.width * 0.8, y, 0);
  await askSwapSlowly(page);
  await mouse(cdp, 'mousePressed', box.x + box.width * 0.8, y, 1);
  await mouse(cdp, 'mouseMoved', box.x + box.width * 0.5, y, 1);
  expect(await busyNow(page)).toBe('busy');
  await page.waitForTimeout(1600);
  const m = await cellPoint(page, 24, 22);
  await mouse(cdp, 'mouseMoved', m.x, m.y, 0);
  await mouse(cdp, 'mouseMoved', m.x + 40, m.y, 0);
  expect(await busyNow(page), 'scripts once the mouse is back with no button held').toBeNull();
  expect(await swapped(page)).toBe('done');
});

// ------------------------------------------------------------------------------------------------
// API-41 (row: "right-click menu and Properties sliders act on the live selection: a script that
// changes the selection meanwhile redirects the owner's action").
test('C5-10 "Restyle this room…" from the right-click menu restyles the room the owner clicked, not the one a script selects meanwhile', async ({ page }) => {
  await open(page, 'C5-10');
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 12, 10);
    window.sfm.createRoom(20, 2, 12, 10);
    window.sfm.setTool('select');
  });
  const was = await page.evaluate(() => window.sfm.getCell(25, 6)!.floor);
  const p = await cellPoint(page, 6, 6);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Restyle this room/ }).click();
  await expect(page.getByTestId('restyle-dialog')).toBeVisible();
  await page.evaluate(() => {
    try {
      window.sfm.selectRoom(25, 6);
    } catch {
      // refused is fine
    }
  });
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-go').click();
  const r = await page.evaluate(() => ({ clicked: window.sfm.getCell(6, 6)!.floor, other: window.sfm.getCell(25, 6)!.floor }));
  expect(r.other, 'the room the owner never picked').toBe(was);
  expect(r.clicked, 'the room the owner right-clicked').not.toBe(was);
});

test('C5-11 the Replace dialog replaces on the map it was opened on, even if a script switches map meanwhile', async ({ page }) => {
  await open(page, 'C5-11');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const first = sfm.getProject()!.levels[0].id;
    const second = sfm.addMap('empty', 'Second');
    sfm.createRoom(2, 2, 12, 10);
    sfm.switchMap(first);
    return { first, second, was: sfm.getCell(6, 6)!.floor };
  });
  await page.getByTestId('open-commands').click();
  await page.getByTestId('command-input').fill('Replace a texture everywhere');
  await page.getByTestId('command-item').filter({ hasText: 'Replace a texture everywhere' }).first().click();
  await expect(page.getByTestId('replace-texture-dialog')).toBeVisible();
  if (!(await page.getByTestId('replace-texture-go').isEnabled())) {
    await page.getByTestId('replace-texture-to').click();
    await page.locator('[role=option][data-testid^="tex-option-floor_"]').nth(2).click();
  }
  await page.evaluate((id) => {
    try {
      window.sfm.switchMap(id);
    } catch {
      // refused is fine
    }
  }, ids.second);
  await page.getByTestId('replace-texture-go').click();
  const r = await page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    const floor = (id: string) => {
      const f = p.levels.find((l) => l.id === id)!.floors[0];
      return f.cells[6 * f.width + 6].floor;
    };
    return { first: floor(ids.first), second: floor(ids.second) };
  }, ids);
  expect(r.second, 'the map a script switched to').toBe(ids.was);
  expect(r.first, 'the map the owner had open').not.toBe(ids.was);
});

// ------------------------------------------------------------------------------------------------
// API-42 (fix as documented in AI_GUIDE: "two rooms joined by sfm.connect stay two rooms, and the
// corridor is an area of its own"; "sfm.selectRoom(x, y) and a double-click in the editor pick the
// same cells"): the API's room, the editor's double-click and the menu's "Select this room" agree.
test('C5-12 one meaning of a room: selectRoom, applyRoomStyle, resetRoomTextures, double-click and the menu agree', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 'C5-12');
  const shapes: [string, string, [number, number][]][] = [
    ['connected', "s.createRoom(2,2,10,8); s.createRoom(20,2,10,8); s.connect({x:10,y:5},{x:21,y:5});", [[4, 4], [15, 5], [25, 5]]],
    ['L shape', "s.createRoom(2,2,14,12); const c=[]; for(let y=3;y<=7;y++) for(let x=9;x<=14;x++) c.push({x,y}); s.paint(c,'wall');", [[4, 4], [12, 11]]],
    ['gap of two', "s.createRoom(2,2,10,8); s.createRoom(11,2,10,8); s.paint([{x:11,y:4},{x:11,y:5}],'floor');", [[4, 4], [11, 4], [16, 6]]],
    ['ring', "s.createRoom(2,2,14,12); const c=[]; for(let y=6;y<=9;y++) for(let x=6;x<=11;x++) c.push({x,y}); s.paint(c,'wall');", [[3, 3], [13, 12]]],
  ];
  const diffs: string[] = [];
  for (const [name, build, at] of shapes) {
    await page.evaluate(async (src) => {
      await window.sfm.newProject('C5-12', 'empty');
      new Function('s', src)(window.sfm);
      window.sfm.setTool('select');
    }, build);
    for (const [x, y] of at) {
      // What is selected: light it, see which cells changed, put it back.
      const lit = () =>
        page.evaluate(() => {
          const sfm = window.sfm;
          const before = sfm.getLevel()!.floors[0].cells.map((c) => c.light);
          const steps = sfm.history().undo.length;
          sfm.setLight(7);
          const got = sfm
            .getLevel()!
            .floors[0].cells.flatMap((c, i) => (c.light !== before[i] ? [i] : []))
            .join(',');
          while (sfm.history().undo.length > steps) sfm.undo();
          sfm.select([]);
          return got;
        });
      const styled = await page.evaluate(
        ([x, y]) => {
          const sfm = window.sfm;
          sfm.select([]);
          const before = sfm.getLevel()!.floors[0].cells.map((c) => c.light);
          const steps = sfm.history().undo.length;
          sfm.applyRoomStyle({ x, y }, { light: 7 });
          const got = sfm
            .getLevel()!
            .floors[0].cells.flatMap((c, i) => (c.light !== before[i] ? [i] : []))
            .join(',');
          while (sfm.history().undo.length > steps) sfm.undo();
          return got;
        },
        [x, y],
      );
      await page.evaluate(([x, y]) => window.sfm.selectRoom(x, y), [x, y]);
      const picked = await lit();
      const p = await cellPoint(page, x, y);
      await page.mouse.dblclick(p.x, p.y);
      const dbl = await lit();
      await page.mouse.click(p.x, p.y, { button: 'right' });
      await page.getByRole('menuitem', { name: /Select this room/ }).click();
      const menu = await lit();
      // AI_GUIDE: "two rooms joined by sfm.connect stay two rooms, and the corridor is an area of its own".
      if (name === 'connected') {
        const want = x === 15 ? 10 : 48;
        if (styled.split(',').length !== want) diffs.push(`connected at ${x},${y}: applyRoomStyle changes ${styled.split(',').length} cells, not the ${want} of ${x === 15 ? 'the corridor' : 'one room'}`);
      }
      for (const [way, cells] of [
        ['selectRoom', picked],
        ['double-click', dbl],
        ['menu Select this room', menu],
      ] as const)
        if (cells !== styled) diffs.push(`${name} at ${x},${y}: ${way} picks ${cells.split(',').length} cells, applyRoomStyle ${styled.split(',').length}`);
    }
  }
  expect(diffs).toEqual([]);
});

// ------------------------------------------------------------------------------------------------
// API-29 (row: "values accepted then cut on reopen ... 201st episode"; SFM_API: "a project keeps up
// to 200 episodes"): copying an episode is a way to add one too.
test('C5-13 a 201st episode by copyEpisode is refused, or kept after reopen', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'C5-13');
  const made = await page.evaluate(async () => {
    const sfm = window.sfm;
    const story = (sfm as unknown as { story: Record<string, (...a: unknown[]) => unknown> }).story;
    const map = sfm.getProject()!.levels[0].id;
    const eps: string[] = [];
    for (let i = 0; i < 200; i++) eps.push(story.addEpisode(`Episode ${i}`, [map]) as string);
    let said = 'taken';
    try {
      const v = story.copyEpisode(eps[0], 'One too many');
      if (v === null || v === false) said = 'refused';
    } catch (e) {
      said = 'threw: ' + String((e as Error).message).slice(0, 100);
    }
    await sfm.save();
    return { id: sfm.getProject()!.id, said, episodes: (sfm.getProject() as unknown as { episodes: unknown[] }).episodes.length };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  const after = await page.evaluate(async (id) => {
    if (window.sfm.getProject()?.id !== id) await window.sfm.openProject(id);
    return (window.sfm.getProject() as unknown as { episodes: unknown[] }).episodes.length;
  }, made.id);
  expect(after, `copyEpisode ${made.said}; ${made.episodes} episodes before reopen`).toBe(made.episodes);
});

// C5-13b (API-29 row and SFM_API limits): one past each limit is refused at once.
test('C5-13b the 101st objective, 201st episode, 101st campaign, a lift past 128, music name 81 and credits 6001 are refused', async ({ page }) => {
  await open(page, 'C5-13b');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const story = (sfm as unknown as { story: Record<string, (...a: unknown[]) => unknown> }).story;
    sfm.createRoom(2, 2, 12, 10);
    const map = sfm.getProject()!.levels[0].id;
    const said = (f: () => unknown) => {
      try {
        const v = f();
        return v === null || v === false ? 'refused' : 'taken';
      } catch {
        return 'threw';
      }
    };
    for (let i = 0; i < 100; i++) story.addObjective(`Objective ${i}`);
    const eps: string[] = [];
    for (let i = 0; i < 200; i++) eps.push(story.addEpisode(`Episode ${i}`, [map]) as string);
    for (let i = 0; i < 100; i++) story.addCampaign(`Campaign ${i}`, [eps[i]]);
    return {
      objective: said(() => story.addObjective('One too many')),
      episode: said(() => story.addEpisode('One too many', [map])),
      campaign: said(() => story.addCampaign('One too many', [eps[0]])),
      lift: said(() => sfm.setLift([{ x: 4, y: 4 }], { to: 129 })),
      music: said(() => sfm.makeMusic({ name: 'm'.repeat(81) } as never)),
      credits: said(() => sfm.setHud({ credits: 'c'.repeat(6001) })),
    };
  });
  expect(r).toEqual({ objective: 'threw', episode: 'threw', campaign: 'threw', lift: 'threw', music: 'threw', credits: 'threw' });
});

// API-33 (row: "a dialogue line's when may name a thing that doesn't exist; accepted and never
// shown; checker silent"; SFM_API: thing is "the id placeThing gave an enemy"): the game only counts
// enemies as killed, so a line that waits for a medkit to be killed never shows.
test('C5-14 a line waiting for a medkit to be killed is refused, or the checker names it', async ({ page }) => {
  await open(page, 'C5-14');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(10, 8, 'exit');
    const medkit = sfm.placeThing(6, 6, 'pickup_health')!;
    const d = sfm.addDialogue('Waits');
    sfm.triggerDialogue(d, 'start');
    const before = sfm.problems().length;
    try {
      sfm.addLine(d, 'Never', { when: { if: 'killed', thing: medkit } });
    } catch {
      return 'refused';
    }
    return sfm.problems().length > before ? 'named' : 'accepted, checker silent';
  });
  expect(r).not.toBe('accepted, checker silent');
});

// API-44 (row: "restyle/reset replace sky ceilings (undocumented)"): a ceiling open to the sky either
// stays open through restyle and reset, or the docs of those calls say it is replaced.
test('C5-15 sky ceilings through restyle and reset: kept, or documented', async ({ page }) => {
  await open(page, 'C5-15');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.select([{ x: 5, y: 5 }]);
    sfm.setTexture('ceiling', 'sky');
    sfm.select([]);
    sfm.applyRoomStyle({ x: 4, y: 4 }, 'lab');
    const styled = sfm.getCell(5, 5)!.ceiling;
    sfm.undo();
    sfm.resetRoomTextures({ x: 4, y: 4 });
    return { styled, reset: sfm.getCell(5, 5)!.ceiling };
  });
  const docs = fs.readFileSync('docs/SFM_API.md', 'utf8') + fs.readFileSync('docs/AI_GUIDE.md', 'utf8');
  const style = docs.slice(docs.indexOf('#### `applyRoomStyle('), docs.indexOf('#### `resetRoomTextures('));
  const reset = docs.slice(docs.indexOf('#### `resetRoomTextures('), docs.indexOf('#### `resetRoomTextures(') + 1500);
  const says = (s: string) => /sky/i.test(s.replace(/\('sky': open to the sky\)/g, ''));
  expect(r.styled === 'sky' || says(style), `restyle turned the sky ceiling into ${r.styled}; the docs do not say`).toBe(true);
  expect(r.reset === 'sky' || says(reset), `reset turned the sky ceiling into ${r.reset}; the docs do not say`).toBe(true);
});

// API-43 and API-44 limits (rows: a 50,000-word search froze; a boss name of 100k letters was
// taken; 80 emoji were refused as "160 letters" with no word on why).
test('C5-16 limits: names over 40 refused by every call, emoji counted and said so, huge searches answer at once', async ({ page }) => {
  await open(page, 'C5-16');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const said = (f: () => unknown) => {
      try {
        const v = f();
        return v === null || v === false ? 'refused' : 'taken';
      } catch (e) {
        return 'threw: ' + String((e as Error).message);
      }
    };
    const z = sfm.placeThing(7, 5, 'enemy_zombie')!;
    const out: Record<string, string | number> = {
      boss40: said(() => sfm.placeThing(5, 5, 'enemy_zombie', { props: { boss: true, name: 'b'.repeat(40) } } as never)),
      boss41: said(() => sfm.placeThing(5, 6, 'enemy_zombie', { props: { boss: true, name: 'b'.repeat(41) } } as never)),
      setProps41: said(() => sfm.setThingProps(z, { boss: true, name: 'b'.repeat(41) } as never)),
      plan41: said(() =>
        sfm.buildLevel({ rooms: [{ id: 'a', x: 20, y: 20, w: 8, h: 8 }], things: [{ type: 'enemy_zombie', room: 'a', props: { boss: true, name: 'b'.repeat(41) } }], start: 'a' } as never),
      ),
      emoji20: said(() => sfm.placeThing(6, 5, 'enemy_zombie', { props: { boss: true, name: '👹'.repeat(20) } } as never)),
      emoji21: said(() => sfm.placeThing(6, 6, 'enemy_zombie', { props: { boss: true, name: '👹'.repeat(21) } } as never)),
      search201: said(() => sfm.textures({ search: 'a'.repeat(201) })),
      words21: said(() => sfm.textures({ search: Array.from({ length: 21 }, (_, i) => 'w' + i).join(' ') })),
    };
    let slowest = 0;
    for (const fn of ['textures', 'creatures', 'props'] as const) {
      const t0 = performance.now();
      try {
        (sfm[fn] as (f: unknown) => unknown)({ search: 'a '.repeat(50_000), match: 'any' });
      } catch {
        // refused is fine
      }
      slowest = Math.max(slowest, performance.now() - t0);
    }
    out.slowest = Math.round(slowest);
    return out;
  });
  expect(r.boss40).toBe('taken');
  expect(r.emoji20).toBe('taken');
  for (const k of ['boss41', 'setProps41', 'plan41', 'emoji21', 'search201', 'words21']) expect(String(r[k]), k).toMatch(/^threw|refused/);
  expect(String(r.emoji21)).toMatch(/emoji/);
  expect(Number(r.slowest)).toBeLessThan(1000);
});

// API-31 (row: walls and ceilings of 'open' accepted; fix: refused outside floors and ceilings):
// the calls C4-10 does not cover refuse them too.
test('C5-17 fill, replaceTexture on steps and doors, connect and buildLevel links refuse open and sky in the wrong place', async ({ page }) => {
  await open(page, 'C5-17');
  const took = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(30, 2, 8, 8);
    sfm.select([{ x: 4, y: 8 }]);
    sfm.setHeights({ floorHeight: 2 });
    sfm.select([]);
    const took: string[] = [];
    const t = (name: string, f: () => unknown) => {
      try {
        const v = f();
        if (v !== false && v !== null) took.push(name);
      } catch {
        // refused
      }
    };
    t("fill floor 'sky'", () => sfm.fill(5, 5, 'floor', 'sky'));
    t("replaceTexture step → 'open'", () => sfm.replaceTexture('wall_concrete', 'open', { surface: 'step' }));
    t("replaceTexture door → 'sky'", () => sfm.replaceTexture('door_metal', 'sky', { surface: 'door' }));
    t("replaceTexture every surface → 'open'", () => sfm.replaceTexture('wall_concrete', 'open'));
    t("applyRoomStyle wall 'sky'", () => sfm.applyRoomStyle({ x: 5, y: 5 }, { wall: 'sky' }));
    t("connect wall 'open'", () => sfm.connect({ x: 13, y: 5 }, { x: 31, y: 5 }, { wall: 'open' } as never));
    t("buildLevel link wall 'sky'", () =>
      sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8 }, { id: 'b', x: 20, y: 2, w: 8, h: 8 }], links: [{ from: 'a', to: 'b', wall: 'sky' }], start: 'a' } as never),
    );
    return took;
  });
  expect(took).toEqual([]);
});
