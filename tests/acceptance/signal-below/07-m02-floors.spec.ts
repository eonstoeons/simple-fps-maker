/**
 * THE SIGNAL BELOW, phase B, part 6 (1 of 3): MISSION 02's three floors, built by hand on map "M02 CONTAINMENT".
 * Opens Mission 01's finished backup (04) with Open → Import, then: "+ Below" twice in the floor strip, each floor renamed
 * in Map settings, the Room tool (styles and textures), the Door tool (red and blue keys), "Opens only with a switch"
 * on two doors (the cell's Properties), the Window tool, the Stairs tool as it is now (drag, let go; Tall and 2 wide
 * under "Optional…"), the Wall tool round the stair openings, the Player Start tool and the new Level Exit tool.
 * Ends with Save and a backup: .agents/acceptance/signal-below-07-m02-floors.sfm.
 * Read-only checks: sfm.getCell / getLevel / problems.
 */
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { door, floor, openMap, room, say, stairs, tag, walls } from './build';
import { BACKUPS, backup, cell, clickCell, collectErrors, commit, dragCells, importBackup, save, serious, shot } from './helpers';
import { B1_DOORS, B1_ROOMS, B1_SHAFT, B1_WINDOWS, B2_DOORS, B2_ROOMS, EXIT, F, FLOOR_NAMES, G_DOORS, G_ROOMS, G_SHAFT, START, STAIRS_B1_B2, STAIRS_G_B1 } from './m02-plan';
import { MAPS } from './names';

test('part 6: MISSION 02, three floors, rooms, doors, stairs, start and exit', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  tag('07a');
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-04-m01-story.sfm'));
  await openMap(page, MAPS[1]);

  // ---- Two floors below the ground floor: "+ Below" twice.
  await page.getByTestId('floor-add-bottom').click();
  await page.getByTestId('floor-add-bottom').click();
  const floors = await page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => ({ name: f.name, elevation: f.elevation })));
  say(`floors after + Below twice: ${JSON.stringify(floors)}`);
  expect(floors.map((f) => f.elevation)).toEqual([-20, -10, 0]);
  // Each floor gets its name in Map settings (nothing selected): the floor strip's tooltip and the caption show it.
  for (const i of [F.B2, F.B1, F.G]) {
    await floor(page, i);
    await page.keyboard.press('Escape');
    await commit(page, 'prop-floor-name', FLOOR_NAMES[i]);
  }
  say(`floor names: ${JSON.stringify(await page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => f.name)))}`);

  // ---- G, Research labs: ten rooms, ten doors, the player start in the elevator arrival.
  await floor(page, F.G);
  for (const r of G_ROOMS) await room(page, r);
  for (const d of G_DOORS) await door(page, d);
  await page.locator('[data-tool="start"]').click();
  await dragCells(page, START.at, START.toward);
  await shot(page, 'b07-01-g-rooms');

  // ---- B1, Containment: nine rooms, nine doors (red and blue), two windows into the specimen chambers.
  await floor(page, F.B1);
  for (const r of B1_ROOMS) await room(page, r);
  for (const d of B1_DOORS) await door(page, d);
  await page.locator('[data-tool="window"]').click();
  for (const w of B1_WINDOWS) {
    await clickCell(page, w[0], w[1]);
    say(`window at ${w} → ${JSON.stringify(await cell(page, w[0], w[1]))}`);
  }
  await shot(page, 'b07-02-b1-rooms');

  // ---- B2, Lower maintenance: seven rooms, six doors (two open only from the story), the Level Exit.
  await floor(page, F.B2);
  for (const r of B2_ROOMS) await room(page, r);
  for (const d of B2_DOORS) await door(page, d);
  await page.locator('[data-tool="exit"]').click();
  await clickCell(page, EXIT[0], EXIT[1]);
  const exits = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'exit').map((t) => [t.x, t.y]));
  say(`Level Exit tool → exits on B2: ${JSON.stringify(exits)}`);
  expect(exits.length).toBe(1);
  await shot(page, 'b07-03-b2-rooms');

  // ---- Stairs G ↔ B1: drawn on B1 (in decontamination) up to G's stairwell floor; walls round the opening on G.
  await floor(page, STAIRS_G_B1.floor);
  const s1 = await stairs(page, STAIRS_G_B1.from, STAIRS_G_B1.to);
  await shot(page, 'b07-04-stairs-b1');
  await floor(page, F.G);
  const holeG: string[] = [];
  for (let y = 37; y <= 44; y++) holeG.push(`y${y}: ${(await cell(page, 43, y))?.floor}`);
  say(`G cells over the stairs (x43): ${holeG.join(' | ')}`);
  await walls(page, G_SHAFT);
  await shot(page, 'b07-05-g-shaft');

  // ---- Stairs B1 ↔ B2: drawn on B2 (in the electrical room) up to B1's restricted stairwell floor.
  await floor(page, STAIRS_B1_B2.floor);
  const s2 = await stairs(page, STAIRS_B1_B2.from, STAIRS_B1_B2.to);
  await floor(page, F.B1);
  const holeB1: string[] = [];
  for (let y = 39; y <= 46; y++) holeB1.push(`y${y}: ${(await cell(page, 33, y))?.floor}`);
  say(`B1 cells over the stairs (x33): ${holeB1.join(' | ')}`);
  await walls(page, B1_SHAFT);
  await shot(page, 'b07-06-b1-shaft');

  // Both staircases climb by 10 to the floor above (read-only cell heights).
  expect(s1.some((l) => /floor\/10 floor\/10/.test(l))).toBe(true);
  expect(s2.some((l) => /floor\/10 floor\/10/.test(l))).toBe(true);

  const problems = await serious(page);
  say(`problems after building: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'b07-07-problems');
  await save(page);
  await backup(page, 'signal-below-07-m02-floors.sfm');
  say(`console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
