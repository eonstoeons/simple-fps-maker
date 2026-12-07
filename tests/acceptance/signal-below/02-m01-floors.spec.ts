/**
 * THE SIGNAL BELOW, part 5 (1 of 3): MISSION 01's two floors, built by hand on map "M01 THE ARRIVAL".
 * Opens the backup of 01-campaign with Open → Import, then: Room tool (styles and textures), Door tool
 * (keys and door looks), Window tool, "+ Above" for Floor 2, the Opening floor and the Wall tool for the
 * stair shaft, the Stairs tool "To floor above", the Player Start tool. Ends with Save and a backup:
 * .agents/acceptance/signal-below-02-m01-floors.sfm. Read-only checks: sfm.getCell / getLevel / problems.
 */
import { expect, test, type Page } from '@playwright/test';
import { MAPS } from './names';
import {
  BACKUPS,
  backup,
  cell,
  clickCell,
  collectErrors,
  dragCells,
  importBackup,
  note,
  openTab,
  pickFloor,
  save,
  serious,
  shot,
  tool,
} from './helpers';
import { F1_DOORS, F1_ROOMS, F1_WINDOW, F2_DOORS, F2_OPENING, F2_ROOMS, F2_SHAFT_WALLS, START, STAIRS, type Rect } from './m01-plan';
import { resolve } from 'node:path';

/** Click a texture card in a library tab: it becomes the brush for that slot. */
async function brush(page: Page, tab: 'walls' | 'floors' | 'ceilings', id: string): Promise<void> {
  await openTab(page, tab);
  await page.getByTestId('tex-search').fill('');
  const card = page.getByTestId(`tex-${id}`).or(page.getByTestId(`door-tex-${id}`));
  await card.first().scrollIntoViewIfNeeded();
  await card.first().click();
}

async function room(page: Page, r: Rect): Promise<void> {
  if (r.wall) await brush(page, 'walls', r.wall);
  if (r.floor) await brush(page, 'floors', r.floor);
  if (r.ceiling) await brush(page, 'ceilings', r.ceiling);
  await tool(page, 'room');
  await page.getByTestId('opt-room-style').selectOption(r.style ?? '');
  await dragCells(page, r.from, r.to);
  const mid = await cell(page, Math.floor((r.from[0] + r.to[0]) / 2), Math.floor((r.from[1] + r.to[1]) / 2));
  note(`02: ${r.name} ${JSON.stringify(r.from)}-${JSON.stringify(r.to)} style ${r.style ?? 'plain'} → middle cell ${mid?.kind} floor ${mid?.floor} ceiling ${mid?.ceiling}`);
}

async function door(page: Page, d: { at: [number, number]; key?: 'Red' | 'Yellow'; tex?: string; what: string }): Promise<void> {
  if (d.tex) await brush(page, 'walls', d.tex);
  await tool(page, 'door');
  await page.getByTestId('tool-options').getByRole('radio', { name: d.key ?? 'None' }).click();
  await clickCell(page, d.at[0], d.at[1]);
  const c = await cell(page, d.at[0], d.at[1]);
  note(`02: door ${d.what} at ${d.at} → ${JSON.stringify(c?.door)} (cell ${c?.kind})`);
  expect(c?.door, `a door at ${d.at} (${d.what})`).toBeTruthy();
  if (d.key) expect(c?.door?.key).toBe(d.key.toLowerCase());
}

test('part 5: MISSION 01, both floors, doors, a window and the stairs', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-01-campaign.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();
  await expect(page.getByTestId('map-row').filter({ hasText: MAPS[0] })).toHaveClass(/\bon\b/);

  // ---- Ground floor: eleven rooms.
  for (const r of F1_ROOMS) await room(page, r);
  await shot(page, 'p5-01-ground-rooms');
  for (const d of F1_DOORS) await door(page, d);
  await tool(page, 'window');
  await clickCell(page, F1_WINDOW[0], F1_WINDOW[1]);
  note(`02: window at ${F1_WINDOW} → ${JSON.stringify(await cell(page, F1_WINDOW[0], F1_WINDOW[1]))}`);
  // The player starts outside, facing the entrance.
  await tool(page, 'start');
  await dragCells(page, START.at, START.toward);
  await shot(page, 'p5-02-ground-doors');

  // ---- Floor 2: "+ Above" in the floor strip.
  await page.getByTestId('floor-add-top').click();
  const floors = await page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => ({ name: f.name, elevation: f.elevation })));
  note(`02: floors after + Above: ${JSON.stringify(floors)}`);
  expect(floors).toHaveLength(2);
  await pickFloor(page, 1);
  for (const r of F2_ROOMS) await room(page, r);
  for (const d of F2_DOORS) await door(page, d);
  // The stair shaft: an opening over the stairs, walls round it.
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('opening');
  await page.getByTestId('tex-open').click();
  await tool(page, 'floor');
  for (let x = F2_OPENING.from[0]; x <= F2_OPENING.to[0]; x++) await dragCells(page, [x, F2_OPENING.from[1]], [x, F2_OPENING.to[1]]);
  await page.getByTestId('tex-search').fill('');
  await tool(page, 'wall');
  for (const [a, b] of F2_SHAFT_WALLS) await dragCells(page, a, b);
  const shaft = await cell(page, 43, 25);
  note(`02: Floor 2 cell over the stairs (43,25) → ${JSON.stringify(shaft)}`);
  await shot(page, 'p5-03-floor2');

  // ---- Back on the ground floor: the stairs, climbing to Floor 2.
  await pickFloor(page, 0);
  // The floor brush is still "Opening (hole)" from the shaft: stairs take the floor brush for their steps, so it is
  // set back to concrete first (the first run built the stairs as holes: ACC-2). Side walls take the wall brush.
  await brush(page, 'floors', 'floor_concrete');
  await brush(page, 'walls', 'wall_concrete');
  await tool(page, 'stairs');
  const opts = page.getByTestId('tool-options');
  // Build B (2026-12-07 04:07) made stairs simple: no "To floor above" any more; the stairs fit themselves to the floor
  // above when it has floor where the drag ends (Direction "Auto", the default). Step height and width are folded
  // under "Optional…".
  await page.getByTestId('opt-stairs-more').click();
  await opts.getByRole('radio', { name: 'Tall' }).click();
  await opts.getByRole('radio', { name: '2', exact: true }).click();
  await dragCells(page, STAIRS.from, STAIRS.to);
  const steps: string[] = [];
  for (let y = STAIRS.from[1] - 1; y <= STAIRS.to[1] + 1; y++) {
    const a = await cell(page, 42, y);
    const b = await cell(page, 43, y);
    const c = await cell(page, 44, y);
    steps.push(`y${y}: x42 ${a?.kind}/${a?.floorHeight} x43 ${b?.kind}/${b?.floorHeight} x44 ${c?.kind}/${c?.floorHeight}`);
  }
  note(`02: stairs → ${steps.join(' | ')}`);
  await shot(page, 'p5-04-stairs');
  expect((await cell(page, 43, STAIRS.to[1]))?.floorHeight).toBe(10);

  // The map checker after building (read-only).
  const problems = await serious(page);
  note(`02: problems after building: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'p5-05-problems');

  await save(page);
  await backup(page, 'signal-below-02-m01-floors.sfm');
  note(`02: console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
