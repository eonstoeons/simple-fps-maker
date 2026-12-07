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

const setTool = (page: Page, tool: Tool) => page.evaluate((t) => window.sfm.setTool(t), tool);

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

/** Press on one spot, move to another, let go. */
async function drag3d(page: Page, cam: Cam, from: Spot, to: Spot, cell: string): Promise<void> {
  const a = await spot(page, cam, from);
  const b = await spot(page, cam, to);
  await page.mouse.move(a.x - 2, a.y);
  await page.mouse.move(a.x, a.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-cell', cell);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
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
}

async function parity(page: Page, c: Case): Promise<void> {
  const errors = collectErrors(page);
  await fresh(page);
  await c.setup?.(page);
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
  await expect.poll(() => savedMap(page)).toEqual(onMap);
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
    after: (p) => p.getByTestId('prop-water-kind').getByRole('radio', { name: 'Shallow' }).click(),
  });
});

// ---------------------------------------------------------------- drags: room, wall, floor, raise and lower, stairs, corridor

test('Room: a drag on the floor builds a room', async ({ page }) => {
  await parity(page, {
    tool: 'room',
    map: (p) => dragCells(p, [12, 21], [15, 23]),
    view: (p) => drag3d(p, GROUND, [12.5, 21.5, 0], [15.5, 23.5, 0], '0:12,21'),
    shot: 'room',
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
