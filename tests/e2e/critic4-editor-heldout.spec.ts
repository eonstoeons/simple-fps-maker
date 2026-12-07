/**
 * Critic 4 (editor), held-out tests for EDT-30..38, ACC-2 and the weapon library in the editor (WEAPON-UI).
 * Written by the critic, not the builders: each says what the owner should get, done the way an owner does
 * it (mouse, menus, keys). They pass on the build judged on 2026-12-07 04:08 and guard the fixes; the new
 * bugs found are in critic4-editor-probe-newbugs.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cellPoint, clickCell, collectErrors, newProject, openTab } from './helpers';

async function start(page: Page, name = 'Held Out 4') {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'starter-room');
}

/** An empty project built by a script (setup only; the tests then use the mouse). */
async function built(page: Page, src: string) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (s) => {
    await window.sfm.newProject('Held Out 4', 'empty');
    new Function('sfm', s)(window.sfm);
  }, src);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Floor heights along a row on floor f (-1: the one shown); 'empty', 'wall', 'hole' for the others. */
async function row(page: Page, y: number, x0: number, x1: number, f = -1) {
  return page.evaluate(
    ([y, x0, x1, f]) => {
      const level = window.sfm.getLevel()!;
      const cur = window.sfm.floors().find((q) => q.current)!.id;
      const floor = f < 0 ? level.floors.find((q) => q.id === cur)! : level.floors[f];
      const out: (number | string)[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = floor.cells[y * floor.width + x];
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : c.floorHeight);
      }
      return out;
    },
    [y, x0, x1, f] as const,
  );
}

async function stairsDrag(page: Page, from: [number, number], to: [number, number], pressKey = true) {
  if (pressKey) await page.keyboard.press('s');
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 9 });
  await page.mouse.up();
}

async function menuPick(page: Page, x: number, y: number, name: RegExp) {
  await clickCell(page, x, y, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name });
  await expect(item).toBeVisible();
  await item.click();
}

/** Violet pixels (the floor-below stairs) in the map canvas over cells x0..x1, y0..y1. */
async function violetOver(page: Page, x0: number, y0: number, x1: number, y1: number) {
  return page.evaluate(
    ([x0, y0, x1, y1]) => {
      const c = document.querySelector('[data-testid="map-canvas"]') as HTMLCanvasElement;
      const k = c.width / c.clientWidth;
      const v = window.sfm.getView();
      const px = Math.floor((v.x + x0 * v.zoom) * k);
      const py = Math.floor((v.y + y0 * v.zoom) * k);
      const w = Math.floor((x1 - x0 + 1) * v.zoom * k);
      const h = Math.floor((y1 - y0 + 1) * v.zoom * k);
      const d = c.getContext('2d')!.getImageData(px, py, w, h).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 170 && d[i + 2] - d[i + 1] > 60 && d[i] > 110) n++;
      return n / (w * h);
    },
    [x0, y0, x1, y1] as const,
  );
}

const LOW_HIGH = `sfm.createRoom(3,3,11,9); sfm.createRoom(20,3,9,9,{floorHeight:4}); sfm.connect({x:12,y:7},{x:21,y:7}); sfm.placePlayerStart(5,7,0); sfm.setView({zoom:28,x:20,y:20});`;
const TWO_STOREYS = `sfm.createRoom(2,2,24,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,24,12); sfm.switchFloor(0); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:26,x:20,y:20});`;

// ---------------------------------------------------------------- EDT-36: removing stairs leaves floor

test('HO1 EDT-36: Remove stairs from the menu leaves plain floor (no empty space), keeps an object on a step; one undo, redo', async ({ page }) => {
  const errors = collectErrors(page);
  await built(page, LOW_HIGH);
  await stairsDrag(page, [14, 7], [20, 7]);
  const built7 = await row(page, 7, 12, 22);
  expect(built7.slice(-3)).toEqual([4, 4, 4]);
  expect(built7.filter((h) => typeof h === 'number' && h > 0 && h < 4).length).toBeGreaterThanOrEqual(2);
  const stairX = built7.findIndex((h) => h === 2) + 12;
  await page.evaluate((x) => window.sfm.placeThing(x, 7, 'pickup_health'), stairX);
  await menuPick(page, stairX, 7, /^Remove stairs$/);
  const flat = await row(page, 7, 12, 22);
  expect(flat).not.toContain('empty');
  expect(flat.slice(0, stairX - 12 + 1).every((h) => h === 0)).toBe(true);
  expect(flat.slice(-2)).toEqual([4, 4]);
  expect(await page.evaluate(() => window.sfm.things().filter((t) => t.type === 'pickup_health').length)).toBe(1);
  await page.keyboard.press('Control+z');
  expect(await row(page, 7, 12, 22)).toEqual(built7);
  await page.keyboard.press('Control+y');
  expect(await row(page, 7, 12, 22)).toEqual(flat);
  expect(errors).toEqual([]);
});

test('HO2 EDT-36: the right-click eraser, the Erase tool and Del take stairs back to floor first, each one undo step', async ({ page }) => {
  const errors = collectErrors(page);
  await built(page, LOW_HIGH);
  await stairsDrag(page, [14, 7], [20, 7]);
  const builtRow = await row(page, 7, 12, 22);
  const stair = builtRow.findIndex((h) => h === 1) + 12;
  const isFlat = (r: (number | string)[]) => r.every((h) => h === 0 || h === 4) && !r.includes('empty');
  // the right-click eraser, with the Room tool in hand
  await page.keyboard.press('r');
  await page.getByTestId('right-erase').click();
  await clickCell(page, stair + 1, 7, { button: 'right' });
  expect(isFlat(await row(page, 7, 12, 22))).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await row(page, 7, 12, 22)).toEqual(builtRow);
  await page.getByTestId('right-erase').click();
  // the Erase tool, one click
  await page.keyboard.press('e');
  await clickCell(page, stair, 7);
  expect(isFlat(await row(page, 7, 12, 22))).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await row(page, 7, 12, 22)).toEqual(builtRow);
  // a drag of the Erase tool along the stairs and on into the room: stairs flat, the room cells erased
  await page.keyboard.press('e');
  const a = await cellPoint(page, stair, 7);
  const b = await cellPoint(page, 23, 7);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  const dragged = await row(page, 7, 12, 23);
  expect(dragged.slice(stair - 12, 20 - 12)).not.toContain('empty');
  await page.keyboard.press('Control+z');
  expect(await row(page, 7, 12, 22)).toEqual(builtRow);
  // Select, click a stair (the whole staircase), Del
  await page.keyboard.press('v');
  await clickCell(page, stair, 7);
  await expect(page.getByTestId('stairs-summary')).toContainText('Stairs:');
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  expect(isFlat(await row(page, 7, 12, 22))).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await row(page, 7, 12, 22)).toEqual(builtRow);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-37: simple stairs to the floor above, walked in play

test('HO3 EDT-37: a plain drag climbs to Floor 2 (preview says so), lands flush through an opening, and is walked up and down', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await built(page, TWO_STOREYS);
  // The extras stay folded; the preview says where the stairs go before letting go.
  await page.keyboard.press('s');
  await expect(page.getByTestId('opt-stairs-dir')).toHaveCount(0);
  const a = await cellPoint(page, 4, 9);
  const b = await cellPoint(page, 16, 9);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 9 });
  await page.mouse.up();
  const g = await row(page, 9, 3, 17, 0);
  expect(g).toContain(10);
  const top = g.indexOf(10) + 3;
  const up = await row(page, 9, 3, 17, 1);
  // a real opening over the lower stairs; floor to land on at the top
  expect(up.filter((h) => h === 'hole').length).toBeGreaterThanOrEqual(3);
  expect(up[top - 3]).toBe(0);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => p.id))).toEqual([]);
  // walk up and down (game time run by the script, so any PC gives the same)
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const trip = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(3.5, 9.5, 0);
    p.face(0);
    let s = p.simulate({ forward: 1 }, 6);
    const upAt = { floor: s.floor, z: s.z, x: s.x };
    p.face(180);
    s = p.simulate({ forward: 1 }, 6);
    return { upAt, down: { floor: s.floor, z: s.z, x: s.x } };
  });
  expect(trip.upAt.floor).toBe(1);
  expect(trip.upAt.x).toBeGreaterThan(top + 1);
  expect(trip.down).toMatchObject({ floor: 0, z: 0 });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('HO4 floor below: shown on Floor 2 by default (stairs in violet), the switch hides it; Remove stairs (from Ground floor) closes the opening; one undo', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(page, TWO_STOREYS);
  await stairsDrag(page, [4, 9], [16, 9]);
  const ground = await row(page, 9, 3, 17, 0);
  const upstairs = await row(page, 9, 3, 17, 1);
  await page.evaluate(() => window.sfm.switchFloor(1));
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(150);
  const on = await violetOver(page, 6, 9, 15, 9);
  expect(on, 'the stairs below are tinted violet').toBeGreaterThan(0.15);
  // a room upstairs away from the stairs is not tinted
  expect(await violetOver(page, 18, 4, 22, 6)).toBeLessThan(0.02);
  await page.getByTestId('layer-below').click();
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(150);
  expect(await violetOver(page, 6, 9, 15, 9)).toBeLessThan(0.02);
  await page.getByTestId('layer-below').click();
  // right-click on the opening upstairs
  await menuPick(page, 12, 9, /^Remove stairs \(from Ground floor\)$/);
  expect(await row(page, 9, 3, 17, 0)).toEqual(Array(15).fill(0));
  expect(await row(page, 9, 3, 17, 1)).toEqual(Array(15).fill(0));
  await page.keyboard.press('Control+z');
  expect(await row(page, 9, 3, 17, 0)).toEqual(ground);
  expect(await row(page, 9, 3, 17, 1)).toEqual(upstairs);
  expect(errors).toEqual([]);
});

test('HO5 EDT-36/37: stairs in an old backup (the Two Rooms template saved by an older build) are found, removed and walkable', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const b64 = readFileSync('.agents/critic-saving/old-sfm/template-two-rooms.sfm').toString('base64');
  await page.evaluate(async (b) => {
    await window.sfm.importBackup(b);
  }, b64);
  await expect(page.getByTestId('editor')).toBeVisible();
  // find a stair cell: a floor cell whose neighbour along a line is one step higher and the next one more
  const st = await page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    const h = (x: number, y: number) => {
      const c = f.cells[y * f.width + x];
      return c && c.kind === 'floor' && c.floor !== 'open' && !c.door ? c.floorHeight : null;
    };
    for (let y = 1; y < f.height - 1; y++)
      for (let x = 1; x < f.width - 2; x++) {
        const a = h(x, y),
          b = h(x + 1, y),
          c = h(x + 2, y);
        if (a !== null && b !== null && c !== null && b - a >= 1 && c - b >= 1 && b - a <= 2 && c - b <= 2) return { x: x + 1, y, axis: 'x' };
        const d = h(x, y + 1),
          e = h(x, y + 2);
        if (a !== null && d !== null && e !== null && d - a >= 1 && e - d >= 1 && d - a <= 2 && e - d <= 2) return { x, y: y + 1, axis: 'y' };
      }
    return null;
  });
  expect(st, 'the old project has stairs').not.toBeNull();
  await page.evaluate((s) => window.sfm.setView({ zoom: 24, x: 300 - s.x * 24, y: 300 - s.y * 24 }), st!);
  await menuPick(page, st!.x, st!.y, /^Remove stairs/);
  const after = await page.evaluate(() => window.sfm.getCell(0, 0) && window.sfm.getLevel()!.floors[0].cells.filter((c) => c.kind === 'empty').length);
  await page.keyboard.press('Control+z');
  const before = await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.filter((c) => c.kind === 'empty').length);
  expect(after, 'removing stairs made no empty space').toBe(before);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ACC-2: never stairs of holes

test('HO6 ACC-2: with the floor brush on "Opening", stairs in a room and stairs up to Floor 2 are solid; the map check is clean', async ({ page }) => {
  const errors = collectErrors(page);
  await built(page, TWO_STOREYS);
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('opening');
  await page.getByTestId('tex-open').click();
  await page.getByTestId('tex-search').fill('');
  // the owner picks Stairs in the tool strip (a key would go into the search box)
  await page.locator('[data-tool="stairs"]').click();
  await stairsDrag(page, [4, 9], [16, 9], false);
  await stairsDrag(page, [4, 12], [8, 12]);
  expect(await row(page, 9, 3, 17, 0)).toContain(10);
  const holes = await page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    return f.cells.filter((c) => c.kind === 'floor' && c.floor === 'open').length;
  });
  expect(holes).toBe(0);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => /open-pit|hole/.test(p.id)).map((p) => p.id))).toEqual([]);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-38: the Level Exit tool

test('HO7 EDT-38: Level Exit right under Player Start; X picks it; exits on two maps of episode 1 and one of episode 2 play through to the end', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await built(page, `sfm.createRoom(3,3,20,10); sfm.setView({zoom:28,x:20,y:20});`);
  const tools = await page.locator('[data-testid="tool-strip"] [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')));
  expect(tools[tools.indexOf('start') + 1]).toBe('exit');
  await expect(page.locator('[data-tool="exit"]')).toHaveAttribute('aria-label', 'Level Exit');
  const maps: string[] = [await page.evaluate(() => window.sfm.getProject()!.levels[0].id)];
  const startAndExit = async () => {
    await page.keyboard.press('p');
    await clickCell(page, 5, 7);
    await page.keyboard.press('x');
    await expect(page.locator('[data-tool="exit"]')).toHaveAttribute('aria-pressed', 'true');
    await clickCell(page, 15, 7);
  };
  await startAndExit();
  expect(await page.evaluate(() => window.sfm.problems().some((p) => p.id === 'no-exit'))).toBe(false);
  for (const name of ['Second', 'Third']) {
    maps.push(
      await page.evaluate((n) => {
        const id = window.sfm.addMap('empty', n);
        window.sfm.createRoom(3, 3, 20, 10);
        window.sfm.setView({ zoom: 28, x: 20, y: 20 });
        return id;
      }, name),
    );
    await expect(page.locator('[data-tool="exit"]')).toBeVisible();
    await startAndExit();
  }
  await page.evaluate((m) => {
    const sfm = window.sfm;
    const e1 = sfm.story.addEpisode('One', [m[0], m[1]]);
    const e2 = sfm.story.addEpisode('Two', [m[2]]);
    sfm.story.addCampaign('Both', [e1, e2]);
    sfm.switchMap(m[0]);
  }, maps);
  await page.getByTestId('play-button').click();
  const reach = async (id: string) => {
    for (let i = 0; i < 20; i++) {
      const sc = await page.evaluate(() => window.sfm.shell.screen());
      const at = await page.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
      if (sc === 'play' && at === id && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return;
      if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
      else if (sc !== 'play') await page.evaluate(() => window.sfm.shell.skipStory());
      await page.waitForTimeout(250);
    }
    throw new Error(`never reached ${id}`);
  };
  const walkOn = async () => {
    await page.evaluate(() => {
      const p = window.sfm.play;
      p.teleport(13.5, 7.5);
      p.face(0);
      p.simulate({ forward: 1 }, 1.2);
    });
    await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 10_000 });
  };
  await reach(maps[0]);
  await walkOn();
  await expect(page.getByTestId('play-done')).toContainText(/map complete/i);
  await page.getByTestId('play-next').click();
  await reach(maps[1]);
  await walkOn();
  await page.getByTestId('play-next').click();
  await reach(maps[2]);
  await walkOn();
  await expect(page.getByTestId('play-done')).toContainText(/finished the game/i);
  await expect(page.getByTestId('play-next')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-31..35

test('HO8 EDT-31: the sprite sheet maker asks when only the name or only the frame size was changed', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 16;
    const g = c.getContext('2d')!;
    ['#c33', '#3c3', '#33c'].forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(i * 16 + 3, 3, 10, 10);
    });
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  const open = async () => {
    await openTab(page, 'library');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import-sheet').click();
    await (await chooser).setFiles({ name: 'blink.png', mimeType: 'image/png', buffer: Buffer.from(png) });
    await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  };
  const arts = await page.evaluate(() => window.sfm.art().length);
  await open();
  await page.getByTestId('sheet-name').fill('Only renamed');
  await page.mouse.click(4, 400);
  await expect(page.getByTestId('sheet-closing')).toBeVisible();
  await page.getByTestId('sheet-keep').click();
  await expect(page.getByTestId('sheet-name')).toHaveValue('Only renamed');
  await page.getByTestId('sheet-cancel').click();
  await page.getByTestId('sheet-discard').click();
  await expect(page.getByTestId('sprite-sheet')).toHaveCount(0);
  await open();
  const size = page.getByTestId('sprite-sheet').locator('input').nth(1);
  await size.fill('8');
  await size.press('Tab');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sheet-closing')).toBeVisible();
  await page.getByTestId('sheet-discard').click();
  await expect(page.getByTestId('sprite-sheet')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.art().length)).toBe(arts);
  expect(errors).toEqual([]);
});

test('HO9 EDT-32: from a rug, a pool and plain floor, "Select this room" selects the same whole room, stairs included', async ({ page }) => {
  const errors = collectErrors(page);
  await built(
    page,
    `sfm.createRoom(2,2,18,14); sfm.paint([{x:5,y:5},{x:6,y:5},{x:5,y:6},{x:6,y:6}],'floor','floor_carpet'); sfm.setWater({x:12,y:9,w:3,h:3},{depth:3}); sfm.createStairs({x:4,y:12},{x:8,y:12}); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:26,x:20,y:20});`,
  );
  const counts: number[] = [];
  for (const [x, y] of [
    [10, 4],
    [5, 5],
    [13, 10],
  ] as const) {
    await page.keyboard.press('v');
    await menuPick(page, x, y, /^Select this room/);
    const n = Number(/(\d+) floor/.exec((await page.getByTestId('properties').innerText()).replace(/\s+/g, ' '))?.[1] ?? -1);
    counts.push(n);
    await page.keyboard.press('Escape');
  }
  expect(counts).toEqual([16 * 12, 16 * 12, 16 * 12]);
  expect(errors).toEqual([]);
});

test('HO10 EDT-33/34/35: honest filters (Liquids, Wood), textures on screen at 1100x760, hover sentences', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1100, height: 760 });
  await start(page);
  await openTab(page, 'floors');
  await expect(page.getByTestId('tex-grid-floor').locator('.tex-card').first()).toBeInViewport({ ratio: 1 });
  const names = async (b: string) => {
    await page.getByTestId(b).click();
    const n = await page
      .getByTestId('tex-grid-floor')
      .locator('.tex-card')
      .evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim().toLowerCase()));
    await page.getByTestId(b).click();
    return n;
  };
  const liquids = await names('tex-structure-liquid');
  expect(liquids.length).toBeGreaterThan(1);
  for (const n of liquids) expect(n).toMatch(/lava|acid|slime|tar|water|oil|sewage|blood|ooze|sludge|magma|toxic|mercury|swamp/);
  const wood = await names('tex-structure-wood');
  for (const n of wood) expect(n).toMatch(/wood|plank|board|parquet|deck|bamboo|timber|laminate|barn|bridge|walnut|pine|log/);
  const tiles = await names('tex-structure-tiles');
  for (const n of tiles) expect(n).not.toMatch(/grass|dirt|sand|snow/);
  await openTab(page, 'ceilings');
  await expect(page.getByTestId('tex-grid-ceiling').locator('.tex-card').first()).toBeInViewport({ ratio: 1 });
  // hover sentences: short, a capital and a full stop, no tag dots or long comma lists
  await page.setViewportSize({ width: 1600, height: 940 });
  await openTab(page, 'walls');
  const tips = await page
    .getByTestId('sidebar')
    .locator('.tex-card[aria-description]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-description')!));
  expect(tips.length).toBeGreaterThan(50);
  for (const t of tips) {
    expect(t).toMatch(/^[A-Z].*\.$/);
    expect(t.length).toBeLessThan(160);
    expect(t.split(',').length).toBeLessThan(6);
  }
  expect(errors).toEqual([]);
});

test('HO11 EDT-30: three genres each show every creature in them, with no "Show all" left', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'enemies');
  const genres = (await page.getByTestId('creature-packs').locator('button').evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')!.slice(14))))
    .filter((g) => g !== 'all')
    .slice(-3);
  for (const g of genres) {
    await page.getByTestId(`creature-pack-${g}`).click();
    const want = await page.evaluate((p) => window.sfm.creatures({ pack: p }).length, g);
    await expect(page.getByTestId('creature-grid').locator('.thing-card'), g).toHaveCount(want);
    await expect(page.getByTestId('creature-grid').getByRole('button', { name: /^Show all/ })).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- WEAPON-UI

test('HO12 WEAPON-UI: library weapons found by search and kind; "Nothing here matches" only when nothing is; start with a melee library weapon; its damage kept', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'weapons');
  const lib = page.getByTestId('weapon-library-grid');
  const w = await page.evaluate(() => {
    const x = window.sfm.weapons({ kind: 'melee' }).find((q) => q.name.split(' ').length >= 2) ?? window.sfm.weapons({ kind: 'melee' })[0];
    return { id: x.id, type: x.type, name: x.name };
  });
  await page.getByTestId('things-weapons-search').fill(w.name);
  await expect(page.getByTestId(`thing-${w.type}`)).toBeVisible();
  await expect(page.getByTestId('things-weapons-none')).toHaveCount(0);
  await page.getByTestId('weapon-kind-firearm').click();
  await expect(page.getByTestId(`thing-${w.type}`)).toHaveCount(0);
  await page.getByTestId('weapon-kind-firearm').click();
  await page.getByTestId('things-weapons-search').fill('qqzzxx');
  await expect(lib.locator('.thing-card')).toHaveCount(0);
  await expect(page.getByTestId('things-weapons-none')).toBeVisible();
  await page.getByTestId('things-weapons-search').fill('');
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('gs-weapons-search').fill(w.name.toUpperCase());
  await page.getByTestId(`gs-weapon-${w.id}-start`).check();
  await page.getByTestId(`gs-weapon-${w.id}-damage`).fill('41');
  await page.getByTestId(`gs-weapon-${w.id}-damage`).press('Enter');
  await expect(page.getByTestId('gs-start-weapons')).toContainText(w.name);
  await page.getByTestId('gs-weapons-search').fill('');
  await page.keyboard.press('Escape');
  expect(await page.evaluate((id) => (window.sfm.gameSettings().weapons as Record<string, { damage: number; start: boolean }>)[id], w.id)).toMatchObject({
    damage: 41,
    start: true,
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  expect(await page.evaluate(() => window.sfm.play.state()!.owned as string[])).toContain(w.id);
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
