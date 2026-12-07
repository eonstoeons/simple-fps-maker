/**
 * The map's drawing tools in the 3D view's Build mode: for each tool, the same action on the map and
 * in 3D (real mouse clicks and drags), on two fresh projects, makes the same saved map.
 * Paint (wall, floor, ceiling), Door, Window, Lift, Water; Room, Wall and Floor drags, raise and
 * lower, Stairs, Corridor; Select, Erase, Fill, copy and paste.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, dragCells, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/view3d-shots';
const NORTH = 270;
type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };
type Spot = [number, number, number];
type Tool = 'select' | 'room' | 'corridor' | 'stairs' | 'door' | 'window' | 'wall' | 'floor' | 'ceiling' | 'fill' | 'erase';

/** Inside the first room, looking north over the floor (cells 12..16, 21..24 are in sight). */
const GROUND: Cam = { x: 13.5, y: 26.5, z: 6, yaw: NORTH, pitch: -29 };
/** Inside the first room, looking at its west wall. */
const WEST: Cam = { x: 10.5, y: 21, z: 5, yaw: 180, pitch: -5 };

/** A new Courtyard House project (the second one in a test: New in the toolbar, saving the first). */
async function fresh(page: Page): Promise<void> {
  if (await page.getByTestId('editor').isVisible()) {
    await page.getByTestId('toolbar').getByRole('button', { name: 'New', exact: true }).click();
    const save = page.getByRole('dialog', { name: 'Save changes?' });
    if (await save.isVisible().catch(() => false)) await save.getByRole('button', { name: 'Save', exact: true }).click();
  } else {
    await page.goto('/');
    await page.getByTestId('new-project').click();
  }
  await page.getByTestId('project-name-input').fill('Courtyard');
  await page.getByTestId('template-courtyard-house').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('view-mode-map').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 14, x: 0, y: -60 }));
}

/** The map as saved, its made-up ids numbered in order (two projects never share ids). */
const savedMap = (page: Page) =>
  page.evaluate(() => {
    const ids = new Map<string, string>();
    const json = JSON.stringify(window.sfm.getLevel()).replace(/"([a-z]{3}_[0-9a-z]{10})"/g, (_, id: string) => {
      if (!ids.has(id)) ids.set(id, `#${ids.size}`);
      return `"${ids.get(id)}"`;
    });
    return JSON.parse(json) as unknown;
  });

const setTool = (page: Page, tool: Tool | 'thing') => page.evaluate((t) => window.sfm.setTool(t), tool);

/** On the map: a click at a spot (cells, with fractions). */
async function clickMap(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  await page.mouse.click(box.x + v.x + x * v.zoom, box.y + v.y + y * v.zoom);
}

const UPSTAIRS: Cam = { x: 13.5, y: 25.5, z: 16, yaw: NORTH, pitch: -29 };
/** South of the wall row, looking at it. */
const AT_ROW: Cam = { x: 13.5, y: 24, z: 5, yaw: NORTH, pitch: -5 };

async function open3d(page: Page): Promise<void> {
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const build = page.getByTestId('view3d-build');
  if ((await build.getAttribute('aria-pressed')) !== 'true') await build.click();
}

/** Where a map spot (cells, height steps) shows in the 3D view, seen from `cam`. */
async function spot(page: Page, cam: Cam, [x, y, z]: Spot): Promise<{ x: number; y: number }> {
  await page.evaluate((c) => window.sfm.view.setCamera(c), cam);
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `spot ${x}, ${y}, ${z} is in sight`).not.toBeNull();
  return p!;
}

/** Point at a spot (and check the cell a click acts on: "floor:x,y"), then click. */
async function click3d(page: Page, cam: Cam, at: Spot, cell: string): Promise<void> {
  const p = await spot(page, cam, at);
  await page.mouse.move(p.x - 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-cell', cell);
  await page.mouse.click(p.x, p.y);
}

/** Press on one spot, move to another, let go (`shot`: a picture just before letting go). */
async function drag3d(page: Page, cam: Cam, from: Spot, to: Spot, cell: string, shot?: string): Promise<void> {
  const a = await spot(page, cam, from);
  const b = await spot(page, cam, to);
  await page.mouse.move(a.x - 2, a.y);
  await page.mouse.move(a.x, a.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-cell', cell);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  if (shot) await page.screenshot({ path: `${SHOTS}/parity-${shot}.png` });
  await page.mouse.up();
}

interface Case {
  /** Done on the map in both projects before the tool is chosen (a texture, a wall to put a door in…). */
  setup?: (page: Page) => Promise<void>;
  tool: Tool;
  map: (page: Page) => Promise<void>;
  view: (page: Page) => Promise<void>;
  /** Done in both projects after the action (Properties, a key). */
  after?: (page: Page) => Promise<void>;
  shot?: string;
  /**
   * Where 3D deliberately differs from the map (deleting: the owner, build 2892f05, see view3d-delete-owner.spec.ts):
   * the map as it should be after the action in 3D, from the map's result. Left out: the same as on the map.
   */
  in3d?: (onMap: unknown) => unknown;
}

async function parity(page: Page, c: Case): Promise<void> {
  const errors = collectErrors(page);
  await fresh(page);
  await c.setup?.(page);
  await page.getByTestId('view-mode-map').click();
  await setTool(page, c.tool);
  const before = await savedMap(page);
  await c.map(page);
  await c.after?.(page);
  const onMap = await savedMap(page);
  expect(onMap, 'the action changes the map').not.toEqual(before);

  await fresh(page);
  await c.setup?.(page);
  await setTool(page, c.tool);
  await open3d(page);
  await c.view(page);
  if (c.shot) await page.screenshot({ path: `${SHOTS}/parity-${c.shot}.png` });
  await c.after?.(page);
  await expect.poll(() => savedMap(page)).toEqual(c.in3d ? c.in3d(onMap) : onMap);
  expect(errors).toEqual([]);
}

/** A row of wall across the first room (11..15, 20): a door or a window goes in its middle. */
async function wallRow(page: Page): Promise<void> {
  await setTool(page, 'wall');
  await dragCells(page, [11, 20], [15, 20]);
}

async function texture(page: Page, tab: 'floors' | 'ceilings', search: string, id: string): Promise<void> {
  await openTab(page, tab);
  await page.getByTestId('tex-search').fill(search);
  await page.getByTestId(`tex-${id}`).click();
}

// ---------------------------------------------------------------- paint, door, window, lift, water

test('Wall: a click on a floor makes it wall', async ({ page }) => {
  await parity(page, {
    tool: 'wall',
    map: (p) => clickCell(p, 13, 22),
    view: (p) => click3d(p, GROUND, [13.5, 22.5, 0], '0:13,22'),
  });
});

test("Floor: a click on a wall's face makes that wall floor", async ({ page }) => {
  await parity(page, {
    tool: 'floor',
    map: (p) => clickCell(p, 6, 21),
    view: (p) => click3d(p, WEST, [6.98, 21.5, 3], '0:6,21'),
  });
});

test('Ceiling: a click on the ceiling paints it', async ({ page }) => {
  await parity(page, {
    setup: (p) => texture(p, 'ceilings', 'pressed tin', 'ceil_tin'),
    tool: 'ceiling',
    map: (p) => clickCell(p, 13, 22),
    view: (p) => click3d(p, { x: 13.5, y: 25.5, z: 4, yaw: NORTH, pitch: 35 }, [13.5, 22.5, 8], '0:13,22'),
  });
});

test("Door: a click on a wall's face puts a door in it", async ({ page }) => {
  await parity(page, {
    setup: wallRow,
    tool: 'door',
    map: (p) => clickCell(p, 13, 20),
    view: (p) => click3d(p, { x: 13.5, y: 24, z: 5, yaw: NORTH, pitch: -5 }, [13.5, 20.98, 3], '0:13,20'),
    shot: 'door',
  });
});

test("Window: a click on a wall's face cuts a window", async ({ page }) => {
  await parity(page, {
    setup: wallRow,
    tool: 'window',
    map: (p) => clickCell(p, 13, 20),
    view: (p) => click3d(p, { x: 13.5, y: 24, z: 5, yaw: NORTH, pitch: -5 }, [13.5, 20.98, 3], '0:13,20'),
  });
});

test('Lift: a floor selected with a click, then Lift in Properties', async ({ page }) => {
  await parity(page, {
    tool: 'select',
    map: (p) => clickCell(p, 13, 22),
    view: (p) => click3d(p, GROUND, [13.5, 22.5, 0], '0:13,22'),
    after: (p) => p.getByTestId('prop-lift').check({ force: true }),
  });
});

test('Water: a floor selected with a click, then Shallow water in Properties', async ({ page }) => {
  await parity(page, {
    tool: 'select',
    map: (p) => clickCell(p, 14, 23),
    view: (p) => click3d(p, GROUND, [14.5, 23.5, 0], '0:14,23'),
    after: (p) => p.getByTestId('prop-water-kind').getByRole('radio', { name: 'Shallow', exact: true }).click(),
  });
});

// ---------------------------------------------------------------- drags: room, wall, floor, raise and lower, stairs, corridor

test("Room: a drag on the floor builds a room (across the first room's west wall: they join)", async ({ page }) => {
  await parity(page, {
    tool: 'room',
    map: (p) => dragCells(p, [8, 17], [3, 13]),
    view: (p) => drag3d(p, { x: 11.5, y: 15.5, z: 6, yaw: 180, pitch: -25 }, [8.5, 17.5, 0], [3.5, 13.5, 0], '0:8,17', 'room-drag'),
  });
});

test('Wall: a drag paints a row of wall', async ({ page }) => {
  await parity(page, {
    tool: 'wall',
    map: (p) => dragCells(p, [12, 22], [15, 22]),
    view: (p) => drag3d(p, GROUND, [12.5, 22.5, 0], [15.5, 22.5, 0], '0:12,22'),
  });
});

test('Floor: a drag paints a row of floor', async ({ page }) => {
  await parity(page, {
    setup: (p) => texture(p, 'floors', 'terrazzo', 'floor_terrazzo'),
    tool: 'floor',
    map: (p) => dragCells(p, [12, 23], [15, 23]),
    view: (p) => drag3d(p, GROUND, [12.5, 23.5, 0], [15.5, 23.5, 0], '0:12,23'),
  });
});

test('Raise and lower: a box selected with a drag, raised 3 steps and lowered 1 in Properties', async ({ page }) => {
  const more = (p: Page) => p.getByTestId('prop-floor-height').getByRole('button', { name: 'More' });
  await parity(page, {
    tool: 'select',
    map: (p) => dragCells(p, [12, 21], [14, 22]),
    view: (p) => drag3d(p, GROUND, [12.5, 21.5, 0], [14.5, 22.5, 0], '0:12,21'),
    shot: 'selected',
    after: async (p) => {
      for (let i = 0; i < 3; i++) await more(p).click();
      await p.getByTestId('prop-floor-height').getByRole('button', { name: 'Less' }).click();
    },
  });
});

test('Stairs: a drag from the floor up to a raised floor builds stairs', async ({ page }) => {
  await parity(page, {
    // A block raised 4 steps (12..16, 21..22) to climb to.
    setup: (p) =>
      p.evaluate(() => {
        const cells = [];
        for (let x = 12; x <= 16; x++) for (let y = 21; y <= 22; y++) cells.push({ x, y });
        window.sfm.select(cells);
        window.sfm.setHeights({ floorHeight: 4 });
      }),
    tool: 'stairs',
    map: (p) => dragCells(p, [14, 24], [14, 23]),
    view: (p) => drag3d(p, GROUND, [14.5, 24.5, 0], [14.5, 23.5, 0], '0:14,24'),
  });
});

test('Corridor: a drag from one room to the other joins them', async ({ page }) => {
  const east: Cam = { x: 16.5, y: 25.5, z: 6, yaw: 0, pitch: -20 };
  await parity(page, {
    tool: 'corridor',
    map: (p) => dragCells(p, [19, 25], [26, 25]),
    view: (p) => drag3d(p, east, [19.5, 25.5, 0], [26.5, 25.5, 0], '0:19,25'),
    shot: 'corridor',
  });
});

// ---------------------------------------------------------------- select, erase, fill, copy and paste

test('Select: a box dragged, then Del erases it', async ({ page }) => {
  await parity(page, {
    tool: 'select',
    map: (p) => dragCells(p, [12, 21], [13, 22]),
    view: (p) => drag3d(p, GROUND, [12.5, 21.5, 0], [13.5, 22.5, 0], '0:12,21'),
    after: (p) => p.keyboard.press('Delete'),
  });
});

test('Erase: a click erases the floor there', async ({ page }) => {
  await parity(page, {
    tool: 'erase',
    map: (p) => clickCell(p, 13, 22),
    view: (p) => click3d(p, GROUND, [13.5, 22.5, 0], '0:13,22'),
  });
});

test('Fill: a click fills the room with the floor chosen', async ({ page }) => {
  await parity(page, {
    setup: (p) => texture(p, 'floors', 'terrazzo', 'floor_terrazzo'),
    tool: 'fill',
    map: (p) => clickCell(p, 13, 22),
    view: (p) => click3d(p, GROUND, [13.5, 22.5, 0], '0:13,22'),
  });
});

test('Copy and paste: a box selected, Ctrl+C, Ctrl+V, then a click where it goes', async ({ page }) => {
  await parity(page, {
    // Something to copy: a wall cell in the box.
    setup: async (p) => {
      await setTool(p, 'wall');
      await clickCell(p, 12, 21);
    },
    tool: 'select',
    map: async (p) => {
      await dragCells(p, [12, 21], [13, 22]);
      await p.keyboard.press('Control+c');
      await p.keyboard.press('Control+v');
      await clickCell(p, 15, 23);
    },
    view: async (p) => {
      await drag3d(p, GROUND, [12.5, 21.5, 4], [13.5, 22.5, 0], '0:12,21');
      await p.keyboard.press('Control+c');
      await p.keyboard.press('Control+v');
      await click3d(p, GROUND, [15.5, 23.5, 0], '0:15,23');
    },
  });
});

// ---------------------------------------------------------------- Del after selecting in 3D, doors, the Eraser's layers

/** A door in the middle of the wall row (13, 20), put there on the map. */
async function door(page: Page): Promise<void> {
  await wallRow(page);
  await setTool(page, 'door');
  await clickCell(page, 13, 20);
}

const del = (p: Page) => p.keyboard.press('Delete');

test('Del after selecting a zombie in 3D: as on the map', async ({ page }) => {
  await parity(page, {
    setup: (p) => p.evaluate(() => void window.sfm.placeThing(15, 21, 'enemy_zombie')),
    tool: 'select',
    map: (p) => clickCell(p, 15, 21),
    view: (p) => click3d(p, GROUND, [15.5, 21.5, 4], '0:15,21'),
    after: del,
  });
});

test('Del after selecting a medkit in 3D: as on the map', async ({ page }) => {
  await parity(page, {
    setup: (p) => p.evaluate(() => void window.sfm.placeThing(13, 22, 'pickup_medkit')),
    tool: 'select',
    map: (p) => clickCell(p, 13, 22),
    view: (p) => click3d(p, GROUND, [13.5, 22.5, 1], '0:13,22'),
    after: del,
  });
});

test('Del after selecting a barrel placed freely in a cell it shares with a medkit: as on the map', async ({ page }) => {
  await parity(page, {
    setup: async (p) => {
      await p.evaluate(() => void window.sfm.placeThing(14, 22, 'pickup_medkit'));
      await setTool(p, 'thing');
      await open3d(p);
      if ((await p.getByTestId('view3d-snap').innerText()).includes('grid')) await p.getByTestId('view3d-snap').click();
      await openTab(p, 'objects');
      await p.getByTestId('thing-barrel').click();
      await click3d(p, GROUND, [14.3, 22.8, 0], '0:14,22');
      await expect.poll(() => p.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'barrel').length)).toBe(1);
    },
    tool: 'select',
    map: async (p) => {
      const b = (await p.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'barrel')))!;
      await clickMap(p, b.x, b.y);
    },
    view: (p) => click3d(p, GROUND, [14.3, 22.8, 2], '0:14,22'),
    after: del,
  });
});

test('Del after selecting a medkit on Floor 2 in 3D: as on the map', async ({ page }) => {
  await parity(page, {
    setup: (p) =>
      p.evaluate(() => {
        window.sfm.switchFloor(1);
        window.sfm.placeThing(13, 21, 'pickup_medkit');
        window.sfm.switchFloor(0);
      }),
    tool: 'select',
    map: async (p) => {
      await p.evaluate(() => window.sfm.switchFloor(1));
      await clickCell(p, 13, 21);
    },
    view: (p) => click3d(p, UPSTAIRS, [13.5, 21.5, 11], '1:13,21'),
    after: del,
  });
});

// In 3D, deleting a door leaves a doorway (the owner, build 2892f05: one rule deletes in 3D, and empty space
// there would show as a wall that cannot be deleted); on the map the cell becomes empty space, as before.
test('A door selected in 3D shows in Properties, and Backspace takes the door away (a doorway is left; on the map: empty space)', async ({ page }) => {
  await parity(page, {
    in3d: (onMap) => {
      const m = structuredClone(onMap) as { floors: { width: number; cells: Record<string, unknown>[] }[] };
      const f = m.floors[0];
      f.cells[20 * f.width + 13] = { ...f.cells[20 * f.width + 13], kind: 'floor' };
      return m;
    },
    setup: door,
    tool: 'select',
    map: (p) => clickCell(p, 13, 20),
    view: async (p) => {
      await click3d(p, AT_ROW, [13.5, 20.98, 3], '0:13,20');
      await expect(p.getByTestId('prop-door')).toBeVisible();
      await p.screenshot({ path: `${SHOTS}/parity-door-selected.png` });
    },
    after: (p) => p.keyboard.press('Backspace'),
  });
});

test('The Door tool on a door already there gives it the key chosen, as on the map', async ({ page }) => {
  await parity(page, {
    setup: async (p) => {
      await door(p);
      await p.getByTestId('tool-options').getByRole('radio', { name: 'Red' }).click();
    },
    tool: 'door',
    map: (p) => clickCell(p, 13, 20),
    view: (p) => click3d(p, AT_ROW, [13.5, 20.98, 3], '0:13,20'),
  });
});

test('The Window tool on a window fills it back in, as on the map', async ({ page }) => {
  await parity(page, {
    setup: async (p) => {
      await wallRow(p);
      await setTool(p, 'window');
      await clickCell(p, 13, 20);
    },
    tool: 'window',
    map: (p) => clickCell(p, 13, 20),
    view: (p) => click3d(p, AT_ROW, [13.5, 20.98, 4], '0:13,20'),
  });
});

test('The Eraser in 3D takes one layer: a zombie, a door, a wall and stairs each leave floor; the hover names what goes', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page);
  await page.evaluate(() => void window.sfm.placeThing(13, 22, 'enemy_zombie'));
  await door(page);
  await setTool(page, 'erase');
  await open3d(page);
  const wrap = page.getByTestId('view3d-wrap');
  const cell = (x: number, y: number) => page.evaluate(([x, y]) => window.sfm.getCell(x, y)!, [x, y] as const);
  const erase = async (cam: Cam, at: Spot, does: RegExp, shot?: string) => {
    const p = await spot(page, cam, at);
    await page.mouse.move(p.x - 2, p.y);
    await page.mouse.move(p.x, p.y);
    await expect(wrap).toHaveAttribute('data-does', does);
    if (shot) await page.screenshot({ path: `${SHOTS}/erase-${shot}.png` });
    await page.mouse.click(p.x, p.y);
  };
  // Bare floor: said before (it would go to empty space, as on the map; in 3D its words say it becomes the edge of the level), not clicked.
  const bare = await spot(page, GROUND, [14.5, 23.5, 0]);
  await page.mouse.move(bare.x, bare.y);
  await expect(wrap).toHaveAttribute('data-does', 'Erase: this floor (it becomes empty space, the edge of the level)');
  // The zombie goes; its floor stays.
  await erase(GROUND, [13.5, 22.5, 4], /^Erase: zombie$/i, 'zombie');
  await expect.poll(() => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.some((t) => t.type === 'enemy_zombie'))).toBe(false);
  expect((await cell(13, 22)).kind).toBe('floor');
  // The door goes: a doorway.
  await erase(AT_ROW, [13.5, 20.98, 3], /^Erase: this door \(leaves a doorway\)$/, 'door');
  await expect.poll(async () => (await cell(13, 20)).door ?? null).toBeNull();
  expect((await cell(13, 20)).kind).toBe('floor');
  // The house's outer wall (empty space behind it) becomes empty space too, as on the map's Select + Del: the
  // 3D view shows the edge of the level there (the owner, build 2892f05). A wall between rooms opens up to floor
  // (view3d-delete-owner.spec.ts).
  await erase(WEST, [6.98, 21.5, 3], /^Erase: this outer wall \(it becomes the edge of the level\)$/, 'wall');
  await expect.poll(async () => (await cell(6, 21)).kind).toBe('empty');
  // Stairs flatten to floor.
  const h = (await cell(11, 28)).floorHeight;
  expect(h).toBeGreaterThan(0);
  await erase({ x: 11.5, y: 25, z: 6, yaw: 90, pitch: -30 }, [11.5, 28.5, h], /^Erase: these stairs \(they flatten to floor\)$/, 'stairs');
  await expect.poll(async () => (await cell(11, 28)).floorHeight).toBe(0);
  expect((await cell(11, 28)).kind).toBe('floor');
  expect(errors).toEqual([]);
});
