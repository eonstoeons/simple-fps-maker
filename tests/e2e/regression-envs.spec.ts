/**
 * The three permanent regression environments (spec 3): a small house, a multi-floor facility and a large
 * industrial complex. Each is a deterministic sfm script in tests/e2e/envs/ (also runnable on its own with
 * `npm run sfm -- run tests/e2e/envs/<name>.mjs --check --play`). Each test builds its environment, then checks:
 * the map checker finds no errors or warnings; building it twice gives the same map; it survives Save and
 * reopening unchanged; the Map + 3D and 3D views draw it; and it is walked in Playtest (doors, stairs up and
 * down, floors). The industrial complex also logs how long building and the 3D view's rebuild take.
 */
import { expect, test, type Page } from '@playwright/test';
import facility from './envs/facility.mjs';
import industrial from './envs/industrial.mjs';
import smallHouse from './envs/small-house.mjs';

type Script = (sfm: unknown) => Promise<void>;

/** A new empty project with the environment built in it (one undo step, as `npm run sfm -- run` does). Returns ms taken. */
async function build(page: Page, name: string, script: Script): Promise<number> {
  await page.goto('/');
  // The first time the home screen; the second, the project built before opens again.
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  return page.evaluate(
    async ([name, src]) => {
      await window.sfm.newProject(name, 'empty');
      const fn = (0, eval)(`(${src})`) as (s: typeof window.sfm) => Promise<void>;
      const t0 = performance.now();
      await window.sfm.batch(`Build ${name}`, (s) => fn(s));
      return performance.now() - t0;
    },
    [name, script.toString()] as const,
  );
}

/**
 * The map without its ids (made fresh each time): cells, objects and floor names and heights, with the keys
 * of every object in order (opening a project may list a cell's fields in another order; that is no change).
 */
const snapshot = (page: Page) =>
  page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const sorted = (_k: string, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v;
    return JSON.stringify({
      w: l.width,
      h: l.height,
      floors: l.floors.map((f) => ({
        name: f.name,
        elevation: f.elevation,
        cells: f.cells,
        things: f.things.map(({ id: _id, ...t }) => t),
      })),
    }, sorted);
  });

const problems = (page: Page) => page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => `${p.id}: ${p.message}`));

async function saveAndReopen(page: Page, name: string) {
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.reload();
  // The last project may open again by itself (a big one a moment later); else Open it from the list.
  const open = page.getByRole('button', { name: new RegExp(`^Open ${name}`) });
  await expect(page.getByTestId('editor').or(open)).toBeVisible({ timeout: 30_000 });
  if (!(await page.getByTestId('editor').isVisible())) await open.click({ timeout: 5_000 }).catch(() => {});
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
}

/** Map + 3D, then 3D: the view draws the map (not black, built at least once). */
async function seen3d(page: Page) {
  for (const mode of ['split', '3d'] as const) {
    await page.evaluate((m) => window.sfm.view.setMode(m), mode);
    await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.coverage ?? 0), { timeout: 30_000 }).toBeGreaterThan(0.3);
  }
  await page.evaluate(() => window.sfm.view.setMode('map'));
}

async function play(page: Page) {
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
}
async function stop(page: Page) {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Walk in Playtest from a cell on a floor, facing `angle` (0 east, 90 south), for `secs` seconds; `use` first opens a door. */
async function walk(page: Page, at: [number, number], floor: number, angle: number, secs = 4, use = false) {
  return page.evaluate(
    ([at, floor, angle, secs, use]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.setCondition(100, 100);
      p.teleport(at[0] + 0.5, at[1] + 0.5, floor);
      p.face(angle);
      if (use) {
        p.use(0.2);
        p.simulate({}, 1.5);
      }
      const s = p.simulate({ forward: 1 }, secs);
      return { x: s.x, y: s.y, z: s.z, floor: s.floor };
    },
    [at, floor, angle, secs, use] as const,
  );
}

interface Flight {
  /** The floor the stairs are on, the cell before their bottom, the landing past their top, the way up (degrees). */
  floor: number;
  before: [number, number];
  landing: [number, number];
  angle: number;
}
/** Up from before the stairs onto the floor above, then down from its landing. */
async function walkFlight(page: Page, f: Flight, what: string) {
  const up = await walk(page, f.before, f.floor, f.angle);
  expect(up.floor, `${what}: up (${JSON.stringify(up)})`).toBe(f.floor + 1);
  const down = await walk(page, f.landing, f.floor + 1, (f.angle + 180) % 360);
  expect(down.floor, `${what}: down (${JSON.stringify(down)})`).toBe(f.floor);
}

async function common(page: Page, name: string, script: Script) {
  const first = await snapshot(page);
  expect(await problems(page), 'the map checker').toEqual([]);
  // Deterministic: built again, the same map.
  await build(page, `${name} again`, script);
  expect(await snapshot(page), 'built twice, the same map').toBe(first);
  // Saved and opened again, unchanged.
  await saveAndReopen(page, `${name} again`);
  expect(await snapshot(page), 'after Save and reopening').toBe(first);
  await seen3d(page);
}

test('small house: rooms, doors, windows, furniture; checked, deterministic, saved and reopened, drawn in 3D, walked through its doors', async ({ page }) => {
  test.setTimeout(180_000);
  await build(page, 'Small house', smallHouse as Script);
  const counts = await page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    return { doors: f.cells.filter((c) => c.door).length, windows: f.cells.filter((c) => c.window).length, deco: f.things.filter((t) => t.type === 'decoration').length };
  });
  expect(counts).toEqual({ doors: 7, windows: 7, deco: 12 });
  await common(page, 'Small house', smallHouse as Script);
  await play(page);
  // Through the front door from the yard into the living room, and from the hall into each room.
  expect((await walk(page, [8, 7], 0, 90, 1.5, true)).y, 'into the living room').toBeGreaterThan(9.5);
  expect((await walk(page, [17, 18], 0, 270, 1.5, true)).y, 'into the kitchen').toBeLessThan(16.5);
  expect((await walk(page, [26, 18], 0, 270, 1.5, true)).y, 'up the step into the study').toBeLessThan(16.5);
  expect((await walk(page, [26, 20], 0, 90, 1.5, true)).y, 'into the bathroom').toBeGreaterThan(21.5);
  // A window cannot be walked through.
  expect((await walk(page, [4, 6], 0, 90, 2)).y, 'not through the window').toBeLessThan(8);
  await stop(page);
});

/** The facility's stairs (floor numbers from the bottom: 0 Basement, 1 Ground, 2 Floor 2, 3 Floor 3). */
const FACILITY: Record<string, Flight> = {
  'Basement → Ground (east, 2 wide)': { floor: 0, before: [4, 26], landing: [17, 26], angle: 0 },
  'Basement → Ground, second lane': { floor: 0, before: [4, 27], landing: [17, 27], angle: 0 },
  'Ground → Floor 2 (north)': { floor: 1, before: [36, 24], landing: [36, 11], angle: 270 },
  'Floor 2 → Floor 3 (west, 3 wide, tall steps)': { floor: 2, before: [32, 4], landing: [24, 4], angle: 180 },
  'Floor 2 → Floor 3, outer lane': { floor: 2, before: [32, 5], landing: [24, 5], angle: 180 },
};

test('multi-floor facility: four storeys, three staircases (directions, widths, step heights), openings, a stage, a pit and an atrium; walked floor to floor', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await build(page, 'Facility', facility as Script);
  const floors = await page.evaluate(() => window.sfm.floors().map((f) => [f.name, f.elevation]));
  expect(floors).toEqual([
    ['Basement', -10],
    ['Ground floor', 0],
    ['Floor 2', 10],
    ['Floor 3', 20],
  ]);
  // Each staircase opened the floor above it (sfm.createStairs 'next-floor' cuts the opening, as the editor does).
  const holes = await page.evaluate(() =>
    window.sfm.getLevel()!.floors.map((f) => f.cells.filter((c) => c.kind === 'floor' && c.floor === 'open').length),
  );
  expect(holes[1], 'the ground floor over the basement stairs').toBeGreaterThan(8);
  expect(holes[2], 'Floor 2 over the ground floor stairs, and the atrium').toBeGreaterThan(16 + 4);
  expect(holes[3], 'Floor 3 over the Floor 2 stairs').toBeGreaterThan(3);
  await common(page, 'Facility', facility as Script);
  await play(page);
  for (const [what, f] of Object.entries(FACILITY)) await walkFlight(page, f, what);
  // Up onto the stage and down into the pit (2 steps each, by its step), and out again.
  expect((await walk(page, [23, 20], 1, 270, 0.8)).z, 'onto the stage').toBeCloseTo(2, 0);
  expect((await walk(page, [10, 12], 1, 90, 0.8)).z, 'into the pit').toBeCloseTo(-2, 0);
  expect((await walk(page, [10, 18], 1, 270, 2)).z, 'out of the pit').toBeCloseTo(0, 0);
  // Off the edge of the atrium on Floor 2: down to the ground floor lobby.
  const fall = await walk(page, [20, 23], 2, 0, 1.5);
  expect(fall.floor, `fell through the atrium (${JSON.stringify(fall)})`).toBe(1);
  await stop(page);
});

test('large industrial complex: a 160 × 160 map with three floors and hundreds of objects; built in time, checked, reopened, drawn in 3D, its stairs walked; edits rebuild the 3D view', async ({
  page,
}) => {
  test.setTimeout(420_000);
  const ms = await build(page, 'Industrial', industrial as Script);
  const size = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return { w: l.width, floors: l.floors.length, things: l.floors.reduce((n, f) => n + f.things.length, 0) };
  });
  console.log(`industrial: built in ${Math.round(ms)} ms`, JSON.stringify(size));
  expect(size.w).toBe(160);
  expect(size.floors).toBe(3);
  expect(size.things).toBeGreaterThan(200);
  expect(ms, 'building it takes under 20 s').toBeLessThan(20_000);
  await common(page, 'Industrial', industrial as Script);
  // A wall painted in the 3D view's map: the view builds again.
  await page.evaluate(() => window.sfm.view.setMode('split'));
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
  const before = await page.evaluate(() => window.sfm.view.sample()!.builds);
  await page.evaluate(() => window.sfm.paint([{ x: 15, y: 20 }], 'wall', 'wall_brick'));
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()!.builds), { timeout: 30_000 }).toBeGreaterThan(before);
  console.log(`industrial: 3D rebuild after one wall: ${await page.evaluate(() => window.sfm.view.sample()!.buildMs)} ms`);
  await page.evaluate(() => window.sfm.undo());
  await page.evaluate(() => window.sfm.view.setMode('map'));
  await play(page);
  // Floors from the bottom: 0 the tunnel, 1 the ground floor, 2 the catwalks.
  await walkFlight(page, { floor: 1, before: [20, 10], landing: [7, 10], angle: 180 }, 'hall 1 up to the catwalk (west, 2 wide)');
  await walkFlight(page, { floor: 1, before: [134, 10], landing: [142, 10], angle: 0 }, 'hall 5 up to the catwalk (east, tall steps)');
  await walkFlight(page, { floor: 0, before: [10, 21], landing: [10, 32], angle: 90 }, 'the tunnel up into hall 1 (south, 3 wide)');
  await stop(page);
});
