/**
 * A worked example of building a map with a script (see docs/MAP_SCRIPTING.md).
 *
 *   npm run build                         (makes release/Simple FPS Maker.html)
 *   npm run map:example [-- out.sfm]      (builds the map, checks it, plays it, saves it)
 *
 * It opens the single-file app in Chrome (or Playwright's own Chromium), drives it
 * through window.sfm, and writes a backup file (.sfm) that opens in the editor with
 * Open → Import. Copy this file to start your own map script.
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const app = resolve(process.env.SFM_APP ?? 'release/Simple FPS Maker.html');
const out = resolve(process.argv[2] ?? 'release/Scripted Example.sfm');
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

// ---- build the map. Everything inside page.evaluate runs in the app, with window.sfm.
const report = await page.evaluate(async () => {
  const sfm = window.sfm;
  await sfm.newProject('Scripted Example', 'empty');

  // Rooms: createRoom(x, y, w, h) includes its walls, so the inside is x+1 … x+w-2.
  sfm.createRoom(2, 2, 12, 10, { roomHeight: 24 }); // start hall, inside x 3..12, y 3..10
  sfm.createRoom(18, 2, 12, 10, { roomHeight: 24, wall: 'wall_brick' }); // east hall, inside x 19..28
  sfm.connect({ x: 13, y: 6 }, { x: 18, y: 6 }, { width: 1 }); // corridor through both walls
  sfm.placeDoor(15, 6, { key: 'red' }); // a red-key door in the corridor
  sfm.placePlayerStart(4, 6, 0);

  // A ledge 2 walls up in the east hall, with a lift to it.
  const cells = (x0, y0, x1, y1) => {
    const r = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.push({ x, y });
    return r;
  };
  sfm.select(cells(25, 3, 28, 10));
  sfm.setHeights({ floorHeight: 16 });
  sfm.setLift(cells(23, 5, 24, 6), { to: 16, wait: 3 });
  sfm.placeThing(27, 4, 'exit');

  // A lava pit with firelight, a secret corner and a power-up in it.
  sfm.setHazard(cells(7, 8, 9, 10), 'lava');
  sfm.setLightEffect(cells(7, 8, 9, 10), 'fire');
  sfm.setSecret(cells(11, 9, 12, 10));
  sfm.placeThing(12, 10, 'power_mega');

  // The red key for the corridor door, and a teleporter as a shortcut past the lava.
  sfm.placeThing(8, 3, 'key_red');
  sfm.placeTeleporter(3, 9, 10, 4, { angle: 180 });

  // Things to fight, and barrels to shoot.
  sfm.placeThing(21, 8, 'enemy_soldier', { angle: 180 });
  sfm.placeThing(26, 7, 'enemy_demon', { angle: 180, props: { ambush: true } });
  sfm.placeThing(20, 3, 'barrel');
  sfm.placeThing(21, 3, 'barrel');
  sfm.placeThing(5, 3, 'weapon_shotgun');
  sfm.placeThing(5, 10, 'power_speed');
  sfm.setGameSettings({ powerups: { speed: { seconds: 20 } } });

  return { problems: sfm.problems().map((p) => `${p.severity}: ${p.message}`) };
});
console.log('Map checker:', report.problems.length ? report.problems : 'no problems');

// ---- play-test it: ride the lift and reach the exit.
const played = await page.evaluate(async () => {
  const p = window.sfm.play;
  if (!(await p.start())) return { started: false, finished: false };
  p.holdTime(true);
  p.teleport(23.5, 5.5);
  p.face(0);
  p.use(0.2); // press E on the lift
  const up = p.simulate({}, 1.2);
  p.teleport(27.5, 4.5, 0);
  const end = p.simulate({}, 0.1);
  p.stop();
  return { liftTop: up.z, finished: end.finished };
});
console.log('Play test:', played);

// ---- save the project as a backup file the editor can import.
const file = await page.evaluate(() => window.sfm.backupFile());
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(file.base64, 'base64'));
console.log(`Saved ${out} (${file.bytes} bytes). Open it in Simple FPS Maker - Retro with Open → Import.`);

await browser.close();
if (report.problems.some((p) => p.startsWith('error')) || !played.finished) process.exit(1);
