/**
 * Critic 5 (API) probe for API-38 across floors: the Courtyard House, with the exit put upstairs. The
 * ground room holding the stairs, and the room upstairs where they arrive, are restyled with furniture
 * in every style; the game's own route map (play.navDistance, which knows floors) and the checker judge.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'node:fs';

test('P7 furniture never cuts the stairs to an exit upstairs', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('P7', 'courtyard-house' as never);
    sfm.switchFloor(1);
    sfm.placeThing(18, 12, 'exit');
    sfm.switchFloor(0);
    const lv = sfm.getLevel()!;
    const z = lv.floors[1].elevation + lv.floors[1].cells[12 * lv.floors[1].width + 18].floorHeight;
    const judge = async () => {
      await sfm.play.start();
      sfm.play.holdTime(true);
      sfm.play.simulate({}, 0.05);
      const d = sfm.play.navDistance(18.5, 12.5, z);
      sfm.play.stop();
      return d;
    };
    const base = { nav: await judge(), checker: sfm.problems().map((p) => p.id.split(':')[0]) };
    const presets = sfm.roomPresets().map((p) => p.id);
    const fails: unknown[] = [];
    let runs = 0;
    for (const [floor, cell] of [[0, { x: 10, y: 15 }], [1, { x: 16, y: 25 }]] as const)
      for (const id of presets) {
        sfm.switchFloor(floor);
        const res = sfm.applyRoomStyle(cell, id, { furniture: true });
        sfm.switchFloor(0);
        runs++;
        const checker = sfm.problems().map((p) => p.id.split(':')[0]).filter((x) => /exit|unreach/.test(x));
        const nav = runs % 4 === 0 || checker.length ? await judge() : null;
        if (checker.length || nav === -1) fails.push({ floor, id, added: res?.furniture, checker, nav });
        sfm.switchFloor(floor);
        if (res) sfm.undo();
        sfm.switchFloor(0);
      }
    return { base, z, runs, fails };
  });
  fs.writeFileSync('.agents/critic5-api/probe-floors.json', JSON.stringify(r, null, 1));
  expect(r.base.nav).toBeGreaterThan(0);
  expect(r.fails).toEqual([]);
});
