/**
 * The map's tools in the 3D view (Build mode): the same clicks on the map and in 3D, on two fresh
 * projects, make the same saved map and say the same things. Object and marker tools: Place Object
 * (pickups, enemies, checkpoints, multiplayer starts, switches on a wall, upstairs), Level Exit, Player
 * Start, Pick Textures, and a refusal. The hover highlight shows the cell or the wall's face a click
 * acts on, green, or red where the tool would refuse.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/view3d-shots';
const NORTH = 270;
type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };

async function newCourtyardHouse(page: Page): Promise<void> {
  // A second project: New in the toolbar (the start page would open the last project again).
  if (await page.getByTestId('editor').isVisible()) {
    await page.getByTestId('toolbar').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('dialog', { name: 'Save changes?' }).getByRole('button', { name: 'Save', exact: true }).click();
  } else {
    await page.goto('/');
    await page.getByTestId('new-project').click();
  }
  await page.getByTestId('project-name-input').fill('Courtyard');
  await page.getByTestId('template-courtyard-house').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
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

/** The newest line in Activity (what the editor said last), without its time. */
async function lastSaid(page: Page): Promise<string> {
  // (Clicking the open tab again would fold the panel away.)
  if (!(await page.getByTestId('activity-list').isVisible())) await page.getByTestId('bottom-tab-activity').click();
  return (await page.getByTestId('activity-list').locator('li').first().locator('span').first().innerText()).trim();
}

/** Multiplayer on, so its markers can be placed. */
const withMultiplayer = (page: Page) => page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } }));

/** What to choose before a step: a tool, and for Place Object a card in a library tab. */
type Choice = { tool: 'thing' | 'exit' | 'start' | 'pick'; tab?: string; card?: string };

async function choose(page: Page, c: Choice): Promise<void> {
  if (c.card) {
    // (Clicking the open tab again would fold the library away.)
    const card = page.getByTestId(`thing-${c.card}`);
    if (!(await card.isVisible())) await page.getByTestId(`tab-${c.tab}`).click();
    await card.click();
  }
  await page.evaluate((tool) => window.sfm.setTool(tool), c.tool);
}

interface Step {
  name: string;
  choose: Choice;
  floor: 0 | 1;
  /** On the map: the cell, and where in it (0.5, 0.5: the middle). */
  cell: [number, number];
  at?: [number, number];
  /** In 3D: the camera, the spot to click (cells, height steps), and what the pointer should be on. */
  cam: Cam;
  spot: [number, number, number];
  aim: { aim: string; ok: string; cell: string; face?: string };
  /** Also the same words in Activity. */
  said?: boolean;
}

const GROUND: Cam = { x: 13.5, y: 26.5, z: 6, yaw: NORTH, pitch: -29 };
const UPSTAIRS: Cam = { x: 13.5, y: 25.5, z: 16, yaw: NORTH, pitch: -29 };
const WEST: Cam = { x: 10.5, y: 21, z: 5, yaw: 180, pitch: -5 };

const STEPS: Step[] = [
  {
    name: 'a large medkit',
    choose: { tool: 'thing', tab: 'objects', card: 'pickup_medkit' },
    floor: 0,
    cell: [13, 22],
    cam: GROUND,
    spot: [13.5, 22.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:13,22' },
  },
  {
    name: 'a zombie (it faces the player start)',
    choose: { tool: 'thing', tab: 'enemies', card: 'enemy_zombie' },
    floor: 0,
    cell: [15, 21],
    cam: GROUND,
    spot: [15.5, 21.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:15,21' },
  },
  {
    name: 'a checkpoint (numbered)',
    choose: { tool: 'thing', tab: 'objects', card: 'checkpoint' },
    floor: 0,
    cell: [12, 23],
    cam: GROUND,
    spot: [12.5, 23.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:12,23' },
  },
  {
    name: 'a deathmatch start',
    choose: { tool: 'thing', tab: 'multiplayer', card: 'start_dm' },
    floor: 0,
    cell: [16, 22],
    cam: GROUND,
    spot: [16.5, 22.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:16,22' },
  },
  {
    name: 'a switch, on the west wall (on the map: clicked by that wall)',
    choose: { tool: 'thing', tab: 'objects', card: 'switch' },
    floor: 0,
    cell: [7, 20],
    at: [0.1, 0.5],
    cam: WEST,
    spot: [6.98, 20.5, 3],
    aim: { aim: 'floor', ok: 'true', cell: '0:7,20', face: '180' },
  },
  {
    name: 'the Level Exit',
    choose: { tool: 'exit' },
    floor: 0,
    cell: [14, 24],
    cam: GROUND,
    spot: [14.5, 24.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:14,24' },
  },
  {
    name: 'the Player Start',
    choose: { tool: 'start' },
    floor: 0,
    cell: [12, 24],
    cam: GROUND,
    spot: [12.5, 24.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:12,24' },
  },
  {
    name: 'a large medkit on Floor 2',
    choose: { tool: 'thing', tab: 'objects', card: 'pickup_medkit' },
    floor: 1,
    cell: [13, 21],
    cam: UPSTAIRS,
    spot: [13.5, 21.5, 10],
    aim: { aim: 'floor', ok: 'true', cell: '1:13,21' },
  },
  {
    name: 'a large medkit refused on a wall',
    choose: { tool: 'thing', tab: 'objects', card: 'pickup_medkit' },
    floor: 0,
    cell: [6, 22],
    cam: WEST,
    spot: [6.98, 22.3, 3],
    aim: { aim: 'wall', ok: 'false', cell: '0:6,22', face: '180' },
    said: true,
  },
  {
    name: 'Pick Textures from a wall',
    choose: { tool: 'pick' },
    floor: 0,
    cell: [6, 21],
    cam: WEST,
    spot: [6.98, 21.5, 3],
    aim: { aim: 'wall', ok: 'true', cell: '0:6,21', face: '180' },
    said: true,
  },
  {
    name: 'Pick Textures from a floor',
    choose: { tool: 'pick' },
    floor: 0,
    cell: [9, 20],
    cam: WEST,
    spot: [9.5, 20.5, 0],
    aim: { aim: 'floor', ok: 'true', cell: '0:9,20' },
    said: true,
  },
];

async function onFloor(page: Page, floor: number): Promise<void> {
  await page.evaluate((f) => window.sfm.switchFloor(window.sfm.floors()[f].id), floor);
}

test('the object and marker tools do the same in 3D as on the map: the same saved map and the same words', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);

  // ---- on the map
  await newCourtyardHouse(page);
  await withMultiplayer(page);
  await page.evaluate(() => window.sfm.setView({ zoom: 14, x: 0, y: -60 }));
  const onMap: unknown[] = [];
  const saidOnMap: string[] = [];
  for (const s of STEPS) {
    await choose(page, s.choose);
    await onFloor(page, s.floor);
    const v = await page.evaluate(() => window.sfm.getView());
    const box = (await page.getByTestId('map-canvas').boundingBox())!;
    const [fx, fy] = s.at ?? [0.5, 0.5];
    await page.mouse.click(box.x + v.x + (s.cell[0] + fx) * v.zoom, box.y + v.y + (s.cell[1] + fy) * v.zoom);
    onMap.push(await savedMap(page));
    saidOnMap.push(s.said ? await lastSaid(page) : '');
  }
  await page.screenshot({ path: `${SHOTS}/tools-map.png` });

  // ---- in 3D
  await newCourtyardHouse(page);
  await withMultiplayer(page);
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await page.evaluate(() => window.sfm.setTool('thing'));
  // Any tool but Grab is Build mode in 3D.
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  const wrap = page.getByTestId('view3d-wrap');
  for (const [i, s] of STEPS.entries()) {
    await choose(page, s.choose);
    await page.evaluate((c) => window.sfm.view.setCamera(c), s.cam);
    const p = (await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), s.spot))!;
    expect(p, s.name).not.toBeNull();
    await page.mouse.move(p.x - 2, p.y);
    await page.mouse.move(p.x, p.y);
    await expect(wrap, s.name).toHaveAttribute('data-cell', s.aim.cell);
    await expect(wrap, s.name).toHaveAttribute('data-aim', s.aim.aim);
    await expect(wrap, s.name).toHaveAttribute('data-ok', s.aim.ok);
    await expect(wrap, s.name).toHaveAttribute('data-face', s.aim.face ?? '');
    if (i === 4) await page.screenshot({ path: `${SHOTS}/tools-switch-wall.png` });
    if (i === 8) await page.screenshot({ path: `${SHOTS}/tools-refused-wall.png` });
    if (i === 9) await page.screenshot({ path: `${SHOTS}/tools-pick-wall.png` });
    await page.mouse.click(p.x, p.y);
    await expect.poll(() => savedMap(page), s.name).toEqual(onMap[i]);
    if (s.said) expect(await lastSaid(page), s.name).toBe(saidOnMap[i]);
  }
  await page.screenshot({ path: `${SHOTS}/tools-3d.png` });
  expect(errors).toEqual([]);
});

// In the 3D view any tool but Grab is Build mode (the owner, build 3e19165: a tool picked in the strip did
// nothing in 3D until B was pressed). Before, Build mode was its own switch, off at first.
test('In 3D, Build mode follows the tool: any tool but Grab is on and the hand box names it; Grab turns it off and only looks; the Build button picks the last tool again', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  // The Room tool is on: Build mode is on with it.
  await expect(page.locator('.tool-btn[data-tool="room"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Room: click or drag');
  for (const [tool, text] of [
    ['exit', 'Level Exit'],
    ['start', 'Player Start'],
    ['pick', 'Pick Textures'],
    ['door', 'Door'],
    ['wall', 'Wall: click or drag'],
  ] as const) {
    await page.evaluate((t) => window.sfm.setTool(t), tool);
    await expect(page.getByTestId('view3d-hand-name')).toHaveText(text);
  }
  // Grab: Build mode goes off, and a click only looks round (it changes nothing).
  await page.locator('.tool-btn[data-tool="hand"]').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate((c) => window.sfm.view.setCamera(c), GROUND);
  const p = (await page.evaluate(() => window.sfm.view.screenPoint(13.5, 22.5, 0)))!;
  await page.mouse.move(p.x, p.y);
  const before = await savedMap(page);
  await page.mouse.click(p.x, p.y);
  expect(await savedMap(page)).toEqual(before);
  // The Build button: on again with the tool there was before Grab.
  await page.getByTestId('view3d-build').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Wall: click or drag');
  expect(errors).toEqual([]);
});
