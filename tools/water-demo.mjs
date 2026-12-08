/**
 * A worked example of water written by script (see docs/SFM_API.md, "Water").
 *
 *   npm run build                       (makes release/Simple FPS Maker.html)
 *   npm run map:water [-- out.sfm]      (builds the map, checks it, swims it, saves it)
 *
 * One big hall split by a wall. A murky stream flows south past the start; a
 * deep clear pool (a health pack floats in it, a Hellhound swims after you, a
 * zombie stays on the shore) has a flooded passage under the wall to a second
 * pool, where an armour vest has sunk to the bottom. Off that pool, a secret
 * underwater alcove holds an invulnerability sphere. A sewer pool of acid and
 * a shallow pool of blood sit by the walls. The exit is past the second pool.
 * Open the .sfm file in Simple FPS Maker - Retro with Open → Import.
 */
import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const app = resolve(process.env.SFM_APP ?? 'release/Simple FPS Maker.html');
const out = resolve(process.argv[2] ?? 'release/Water Demo.sfm');
if (!existsSync(app)) {
  console.error(`No app at ${app}. Run "npm run build" first, or set SFM_APP to the app's .html file.`);
  process.exit(1);
}

async function launch() {
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch {
    return chromium.launch(); // Playwright's own Chromium: npx playwright install chromium
  }
}

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(pathToFileURL(app).href);
await page.waitForFunction(() => window.sfm && document.querySelector('[data-testid="home"]'));

const report = await page.evaluate(async () => {
  const sfm = window.sfm;
  await sfm.newProject('Water Demo', 'empty');
  const cells = (x0, y0, x1, y1) => {
    const r = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.push({ x, y });
    return r;
  };

  // The hall (inside x 3…34, y 3…18), split by a wall at x 23…25 with a gap at y 9…10.
  sfm.createRoom(2, 2, 34, 18, { roomHeight: 24, wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
  sfm.paint([...cells(23, 3, 25, 8), ...cells(23, 11, 25, 18)], 'wall');
  sfm.placePlayerStart(5, 10, 0);

  // A murky stream flowing south past the start: wade through it (it pushes you).
  sfm.setWater(cells(9, 3, 10, 18), { depth: 'shallow', colour: 'murky', current: { dir: 'south', speed: 1.5 } });

  // The first pool: deep and clear. Painting water digs the floor down 16 steps.
  sfm.setWater(cells(13, 5, 20, 14), { depth: 'deep', colour: 'clear' });

  // The gap in the wall, flooded, with a low ceiling: swim under, holding your breath.
  sfm.setWater(cells(21, 9, 25, 10), { depth: 'deep' });
  sfm.select(cells(23, 9, 25, 10));
  sfm.setHeights({ ceilingHeight: -8 });
  sfm.setLight(45);

  // The second pool: things sink here.
  sfm.setWater(cells(26, 7, 29, 12), { depth: 'deep', sink: true });

  // A secret alcove off it, under water.
  sfm.setWater(cells(30, 7, 31, 8), { depth: 'deep', sink: true });
  sfm.select(cells(30, 7, 31, 8));
  sfm.setHeights({ ceilingHeight: -8 });
  sfm.setLight(35);
  sfm.setSecret(cells(30, 7, 31, 8), true);

  // Acid in a sewer pool, and a shallow pool of blood with a pulsing light.
  sfm.setWater(cells(14, 16, 19, 18), { depth: 8, colour: 'sewer', hazard: 'acid' });
  sfm.setWater(cells(30, 15, 33, 18), { depth: 4, colour: 'blood' });
  sfm.setLightEffect(cells(30, 15, 33, 18), 'pulse');

  // Things to find, and things that want you.
  sfm.placeThing(16, 7, 'pickup_health');
  sfm.placeThing(27, 11, 'pickup_armor');
  sfm.placeThing(31, 8, 'power_invuln');
  sfm.placeThing(6, 4, 'weapon_shotgun');
  sfm.placeThing(21, 4, 'enemy_hound', { angle: 180 });
  sfm.placeThing(12, 16, 'enemy_zombie', { angle: 180 });
  sfm.placeThing(33, 4, 'exit');

  return { problems: sfm.problems().map((p) => `${p.severity}: ${p.message}`) };
});
console.log('Map checker:', report.problems.length ? report.problems : 'no problems');

// ---- play-test: wade, dive into the pool, swim the passage, climb out by the exit.
const played = await page.evaluate(async () => {
  const p = window.sfm.play;
  if (!(await p.start())) return { started: false };
  p.holdTime(true);
  p.teleport(9.5, 6.5);
  const wading = p.simulate({}, 0.2).water.in;
  // Teleporting into the pool puts the player on its bottom; swim east along it.
  p.teleport(18.5, 9.5);
  p.face(0);
  let s = p.simulate({ forward: 1 }, 2.2);
  const under = s.water.under;
  s = p.simulate({ forward: 1 }, 2.2);
  const passed = s.x > 26;
  s = p.simulate({ forward: 1, rise: 1 }, 3);
  const out = !s.water.in;
  // The secret alcove off the second pool.
  p.teleport(28.5, 7.5);
  p.face(0);
  s = p.simulate({ forward: 1 }, 1.2);
  const secret = s.secrets.found === 1;
  p.stop();
  return { started: true, wading, passed, under, climbedOut: out, secret };
});
console.log('Play test:', played);

const file = await page.evaluate(() => window.sfm.backupFile());
writeFileSync(out, Buffer.from(file.base64, 'base64'));
console.log(`Saved ${out} (${file.bytes} bytes). Open it in Simple FPS Maker - Retro with Open → Import.`);

await browser.close();
if (report.problems.some((p) => p.startsWith('error')) || !played.started || !played.passed || !played.secret) process.exit(1);
