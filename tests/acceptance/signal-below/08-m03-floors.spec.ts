/**
 * THE SIGNAL BELOW, phase B, part 7 (1 of 3): MISSION 03's three floors, built by hand on map "M03 THE SOURCE".
 * Opens Mission 02's finished backup (07c) with Open → Import, then the same tools as 07a: "+ Below" twice, floor names,
 * the Room tool (one room 24 steps high with the tool's "Room height", for the 20-step Living reactor), the Door tool
 * (blue and yellow keys), "Opens only with a switch" on two doors, the Stairs tool (Tall, 2 wide, under "Optional…"),
 * the Wall tool round the stair openings, the Player Start tool and the Level Exit tool.
 * Ends with Save and a backup: .agents/acceptance/signal-below-08-m03-floors.sfm.
 * Read-only checks: sfm.getCell / getLevel / problems.
 */
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { door, floor, openMap, room, say, stairs, tag, walls } from './build';
import { BACKUPS, backup, cell, clickCell, collectErrors, commit, dragCells, importBackup, save, serious, shot } from './helpers';
import { EXIT, F, F1_DOORS, F1_ROOMS, F1_SHAFT, F2_DOORS, F2_ROOMS, F2_SHAFT, F3_DOORS, F3_ROOMS, FLOOR_NAMES, START, STAIRS_F1_F2, STAIRS_F2_F3 } from './m03-plan';
import { MAPS } from './names';

test('part 7: MISSION 03, three floors, rooms, doors, stairs, start and exit', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  tag('08a');
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-07-m02-story.sfm'));
  await openMap(page, MAPS[2]);

  await page.getByTestId('floor-add-bottom').click();
  await page.getByTestId('floor-add-bottom').click();
  const floors = await page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => ({ name: f.name, elevation: f.elevation })));
  say(`floors after + Below twice: ${JSON.stringify(floors)}`);
  expect(floors.map((f) => f.elevation)).toEqual([-20, -10, 0]);
  for (const i of [F.F3, F.F2, F.F1]) {
    await floor(page, i);
    await page.keyboard.press('Escape');
    await commit(page, 'prop-floor-name', FLOOR_NAMES[i]);
  }
  say(`floor names: ${JSON.stringify(await page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => f.name)))}`);

  // ---- F1, Lower access.
  await floor(page, F.F1);
  for (const r of F1_ROOMS) await room(page, r);
  for (const d of F1_DOORS) await door(page, d);
  await page.locator('[data-tool="start"]').click();
  await dragCells(page, START.at, START.toward);
  await shot(page, 'b08-01-f1-rooms');

  // ---- F2, Deep facility.
  await floor(page, F.F2);
  for (const r of F2_ROOMS) await room(page, r);
  for (const d of F2_DOORS) await door(page, d);
  await shot(page, 'b08-02-f2-rooms');

  // ---- F3, The source: the arena is 24 steps high.
  await floor(page, F.F3);
  for (const r of F3_ROOMS) await room(page, r);
  for (const d of F3_DOORS) await door(page, d);
  const arena = await cell(page, 12, 33);
  const normal = await cell(page, 28, 31);
  say(`arena middle cell: floor ${arena?.floorHeight} ceiling ${arena?.ceilingHeight}; reactor chamber cell: floor ${normal?.floorHeight} ceiling ${normal?.ceilingHeight}`);
  expect((arena?.ceilingHeight ?? 0) - (arena?.floorHeight ?? 0)).toBeGreaterThanOrEqual(21);
  await page.locator('[data-tool="exit"]').click();
  await clickCell(page, EXIT[0], EXIT[1]);
  const exits = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'exit').map((t) => [t.x, t.y]));
  say(`Level Exit tool → exits on F3: ${JSON.stringify(exits)}`);
  expect(exits.length).toBe(1);
  await shot(page, 'b08-03-f3-rooms');

  // ---- Stairs F1 ↔ F2 (drawn on F2), walls round the opening on F1.
  await floor(page, STAIRS_F1_F2.floor);
  const s1 = await stairs(page, STAIRS_F1_F2.from, STAIRS_F1_F2.to);
  await floor(page, F.F1);
  const hole1: string[] = [];
  for (let y = 39; y <= 46; y++) hole1.push(`y${y}: ${(await cell(page, 27, y))?.floor}`);
  say(`F1 cells over the stairs (x27): ${hole1.join(' | ')}`);
  await walls(page, F1_SHAFT);
  await shot(page, 'b08-04-f1-shaft');

  // ---- Stairs F2 ↔ F3 (drawn on F3), walls round the opening on F2.
  await floor(page, STAIRS_F2_F3.floor);
  const s2 = await stairs(page, STAIRS_F2_F3.from, STAIRS_F2_F3.to);
  await floor(page, F.F2);
  const hole2: string[] = [];
  for (let y = 7; y <= 14; y++) hole2.push(`y${y}: ${(await cell(page, 12, y))?.floor}`);
  say(`F2 cells over the stairs (x12): ${hole2.join(' | ')}`);
  await walls(page, F2_SHAFT);
  await shot(page, 'b08-05-f2-shaft');

  expect(s1.some((l) => /floor\/10 floor\/10/.test(l))).toBe(true);
  expect(s2.some((l) => /floor\/10 floor\/10/.test(l))).toBe(true);

  const problems = await serious(page);
  say(`problems after building: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'b08-06-problems');
  await save(page);
  await backup(page, 'signal-below-08-m03-floors.sfm');
  say(`console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
