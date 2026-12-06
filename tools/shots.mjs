// Screenshot tour of the built single-file editor, for checking the look.
// Usage: node tools/shots.mjs [outDir]   (run `npm run build` first)
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const out = resolve(process.argv[2] ?? 'test-results/shots');
mkdirSync(out, { recursive: true });
const file = pathToFileURL(resolve('release/Simple FPS Maker.html')).href;
const profile = mkdtempSync(join(tmpdir(), 'sfm-shots-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chrome',
  headless: true,
  viewport: process.env.SFM_VIEW ? { width: +process.env.SFM_VIEW.split('x')[0], height: +process.env.SFM_VIEW.split('x')[1] } : { width: 1600, height: 940 },
  acceptDownloads: true,
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });

await page.goto(file);
await page.waitForSelector('[data-testid=home]');
await page.waitForTimeout(400);
await shot('01-home-empty');

await page.click('[data-testid=new-project]');
await page.waitForSelector('[data-testid=new-project-dialog]');
await page.click('[data-testid=template-two-rooms]');
await page.waitForTimeout(200);
await shot('02-new-project');
await page.fill('[data-testid=project-name-input]', 'Test Facility');
await page.click('[data-testid=create-project]');
await page.waitForSelector('[data-testid=editor]');
await page.waitForTimeout(800);
await shot('03-editor-two-rooms');

// Heights layer + select the big room.
await page.keyboard.press('Shift+H');
await page.evaluate(() => window.sfm.selectRoom(32, 22));
await page.waitForTimeout(300);
await shot('04-heights-selected-room');

await page.keyboard.press('Escape');
await page.keyboard.press('Shift+H');
await page.keyboard.press('s');
await page.waitForTimeout(200);
await shot('05-stairs-tool');

await page.keyboard.press('c');
await page.waitForTimeout(300);
await shot('06-ceiling-view');
await page.keyboard.press('v');

await page.click('[data-testid=tab-maps]');
await page.waitForTimeout(200);
await shot('07-maps-panel');

await page.click('[data-testid=tab-enemies]');
await page.waitForTimeout(200);
await shot('08-later-panel');

// Right-click menu on the door, then its properties.
await page.keyboard.press('Escape');
const box = await page.locator('[data-testid=map-canvas]').boundingBox();
const at = async (x, y) => {
  const v = await page.evaluate(() => window.sfm.getView());
  return { x: box.x + v.x + (x + 0.5) * v.zoom, y: box.y + v.y + (y + 0.5) * v.zoom };
};
let p = await at(28, 21);
await page.mouse.click(p.x, p.y, { button: 'right' });
await page.waitForTimeout(200);
await shot('09-context-menu');
await page.keyboard.press('Escape');
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(200);
await shot('10-door-properties');

// Live preview while dragging a room.
await page.keyboard.press('r');
p = await at(8, 32);
const q = await at(18, 40);
await page.mouse.move(p.x, p.y);
await page.mouse.down();
await page.mouse.move(q.x, q.y, { steps: 8 });
await page.waitForTimeout(150);
await shot('11-room-drag-preview');
await page.mouse.up();

await page.click('[data-testid=open-settings]').catch(() => {});
await page.waitForTimeout(250);
await shot('12-settings');
await page.keyboard.press('Escape');

// A two-floor map: Floor 2 with the ground floor showing faintly underneath, and rain.
await page.keyboard.press('Control+s');
await page.waitForTimeout(400);
await page.evaluate(() => window.sfm.newProject('Courtyard House', 'courtyard-house'));
await page.waitForTimeout(400);
await page.click('[data-testid=floor-1]');
await page.keyboard.press('v');
await page.waitForTimeout(300);
await shot('14-floor-2-over-ground');
await page.click('[data-testid=play-button]');
await page.waitForFunction(() => (window.sfm.play.state()?.frames ?? 0) > 2);
await page.evaluate(() => {
  window.sfm.play.teleport(25.5, 14.5, 1);
  window.sfm.play.face(20, -0.35);
  window.sfm.play.simulate({}, 0.4);
});
await shot('15-playtest-balcony');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await shot('16-pause-menu');
await page.click('[data-testid=play-exit]');

await page.keyboard.press('Control+s');
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Open', exact: true }).click();
await page.waitForTimeout(500);
await shot('13-home-with-project');

console.log(JSON.stringify({ out, errors }, null, 2));
await ctx.close();
