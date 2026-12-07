/**
 * The stairs acceptance tests of the build-system spec (spec 2, §14.3 A–N), done the owner's way: storeys,
 * rooms and stairs drawn with the mouse, walked in Playtest with sfm.play, saved and reopened, and played in an
 * exported game. A staircase that looks right but cannot be walked fails.
 *
 * A: a ground floor. B: an upper floor. C: stairs between them. D: the upper floor has the opening.
 * E: the upper-floor surface over stairs removed by hand. F: the whole opening is there. G: nothing invisible
 * blocks the stairs. H: they reach the upper landing. I: walked up. J: walked off onto the upper floor.
 * K: walked down. L: after Save and reopening. M: in the exported game. N: other directions, widths, step
 * heights and elevations (a raised upper floor, a basement reached by stairs dragged down from above).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cellPoint, clickCell, collectErrors, newProject } from './helpers';

const OUT = resolve(process.env.SFM_SHOTS ?? 'test-results', 'stairs-acceptance');
/** Floor heights in steps: one storey is 10 (FLOOR_SPACING); the player is 6 tall and climbs 2. */
const RISE = 10;
const HEAD = 6;

async function fresh(page: Page, name: string, zoom = 16) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'empty');
  await page.evaluate((z) => window.sfm.setView({ zoom: z, x: 20, y: 20 }), zoom);
}

async function drag(page: Page, key: string | null, from: [number, number], to: [number, number]) {
  if (key) await page.keyboard.press(key);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
}

/** The Stairs tool's optional settings, set by hand. */
async function stairsOptions(page: Page, o: { width?: number; step?: 'Low' | 'Tall'; dir?: 'Auto' | 'Up' | 'Down' }) {
  await page.keyboard.press('s');
  const more = page.getByTestId('opt-stairs-more');
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  if (o.dir) await page.getByTestId('opt-stairs-dir').getByRole('radio', { name: o.dir, exact: true }).click();
  if (o.step) await page.getByTestId('opt-stairs-step').getByRole('radio', { name: o.step, exact: true }).click();
  if (o.width) await page.getByTestId('opt-stairs-width').getByRole('radio', { name: String(o.width), exact: true }).click();
}

/** A ground floor and n - 1 floors above it, each one big room drawn by hand (the floors above `upTo` wide); the player start on the ground floor. */
async function storeys(page: Page, n: number, upTo = 40) {
  await drag(page, 'r', [2, 2], [40, 30]);
  for (let i = 1; i < n; i++) {
    await page.getByTestId('floor-add-top').click();
    await expect(page.getByTestId(`floor-${i}`)).toHaveAttribute('aria-selected', 'true');
    await drag(page, 'r', [2, 2], [upTo, 30]);
  }
  await page.getByTestId('floor-0').click();
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
}

type Cellish = number | string;
/** The cells from a to b (a straight line) on floor f: floor heights, 'hole' for an opening, or the cell kind. */
async function line(page: Page, a: [number, number], b: [number, number], f: number): Promise<Cellish[]> {
  return page.evaluate(
    ([a, b, f]) => {
      const floor = window.sfm.getLevel()!.floors[f];
      const out: (number | string)[] = [];
      const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      for (let k = 0; k <= n; k++) {
        const c = floor.cells[(a[1] + Math.sign(b[1] - a[1]) * k) * floor.width + a[0] + Math.sign(b[0] - a[0]) * k];
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : c.floorHeight);
      }
      return out;
    },
    [a, b, f] as const,
  );
}

/**
 * One staircase: drawn from `from` to `to` (the way up); lanes `lanes` cells to the right of the drag line
 * when looking up it (the Stairs tool centres wider stairs: width 2 adds one lane, width 3 one each side).
 */
interface Flight {
  from: [number, number];
  to: [number, number];
  width: 1 | 2 | 3;
  step: 'Low' | 'Tall';
}
const unit = (f: Flight) => [Math.sign(f.to[0] - f.from[0]), Math.sign(f.to[1] - f.from[1])] as const;
const angleOf = (f: Flight) => {
  const [dx, dy] = unit(f);
  return dx > 0 ? 0 : dx < 0 ? 180 : dy > 0 ? 90 : 270;
};
/** The lanes across the stairs, as offsets from the drag line (planStairs: first = -floor((width - 1) / 2)). */
const lanes = (f: Flight) => Array.from({ length: f.width }, (_, k) => k - Math.floor((f.width - 1) / 2));
const across = (f: Flight, p: [number, number], o: number): [number, number] => {
  const [dx] = unit(f);
  return dx !== 0 ? [p[0], p[1] + o] : [p[0] + o, p[1]];
};
const along = (f: Flight, p: [number, number], k: number): [number, number] => {
  const [dx, dy] = unit(f);
  return [p[0] + dx * k, p[1] + dy * k];
};

/**
 * D, F, H: on every lane the stairs climb to the floor above (top stair at RISE), every stair the player's
 * head would not fit under has an opening over it, the top stair has floor over it (the landing), and the
 * opening goes no further than the stairs (the floor over the cells before them and beside them stays).
 */
async function checkOpening(page: Page, f: Flight, rise = RISE) {
  const n = Math.max(Math.abs(f.to[0] - f.from[0]), Math.abs(f.to[1] - f.from[1]));
  for (const o of lanes(f)) {
    const a = across(f, f.from, o);
    const b = across(f, f.to, o);
    const low = await line(page, a, b, 0);
    const up = await line(page, a, b, 1);
    expect(low[n], `H: the top stair reaches the landing (lane ${o})`).toBe(rise);
    for (let k = 0; k <= n; k++) {
      const h = low[k] as number;
      expect(typeof h, `stair ${k} on lane ${o} is floor`).toBe('number');
      if (k === n) expect(up[k], 'the landing stays').not.toBe('hole');
      else if (h + HEAD > rise) expect(up[k], `D/F: opening over stair ${k} (height ${h}) on lane ${o}`).toBe('hole');
    }
    // Not farther than intended: the cell before the stairs and the landing beyond keep their floor upstairs.
    expect((await line(page, along(f, a, -1), along(f, a, -1), 1))[0]).not.toBe('hole');
    expect((await line(page, along(f, b, 1), along(f, b, 1), 1))[0]).not.toBe('hole');
  }
  // Beside the stairs (one cell out on either side), the floor upstairs stays.
  const side = [Math.min(...lanes(f)) - 1, Math.max(...lanes(f)) + 1];
  for (const o of side) expect(await line(page, across(f, f.from, o), across(f, f.to, o), 1)).not.toContain('hole');
}

/** Walk in Playtest: from a cell on a floor, facing `angle`, for `secs` seconds. */
async function walk(page: Page, at: [number, number], floor: number, angle: number, secs = 4) {
  return page.evaluate(
    ([at, floor, angle, secs]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(at[0] + 0.5, at[1] + 0.5, floor);
      p.face(angle);
      const s = p.simulate({ forward: 1 }, secs);
      return { x: s.x, y: s.y, z: s.z, floor: s.floor };
    },
    [at, floor, angle, secs] as const,
  );
}

/** I, J, K (and G): up from the floor before the stairs onto the floor above, and back down from the landing. */
async function walkFlight(page: Page, f: Flight, lowFloor = 0) {
  const start = along(f, f.from, -2);
  const up = await walk(page, start, lowFloor, angleOf(f));
  expect(up.floor, `I/J: walked up ${angleOf(f)}° and off onto the floor above (${JSON.stringify(up)})`).toBe(lowFloor + 1);
  const landing = along(f, f.to, 1);
  const down = await walk(page, landing, lowFloor + 1, (angleOf(f) + 180) % 360);
  expect(down.floor, `K: walked down ${angleOf(f)}° (${JSON.stringify(down)})`).toBe(lowFloor);
}

async function play(page: Page) {
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
}
async function stop(page: Page) {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Four staircases, one each way, widths 1 to 3, low and tall steps. */
const FLIGHTS: Flight[] = [
  { from: [5, 5], to: [16, 5], width: 1, step: 'Low' },
  { from: [36, 9], to: [26, 9], width: 2, step: 'Low' },
  { from: [6, 12], to: [6, 22], width: 3, step: 'Low' },
  { from: [36, 27], to: [36, 21], width: 1, step: 'Tall' },
];

test('A–L, N: two storeys by hand; stairs up in all four directions (widths 1–3, low and tall steps) open the floor above just enough and are walked up and down, also after Save and reopening', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await fresh(page, 'Stairs A-L');
  await storeys(page, 2);
  for (const f of FLIGHTS) {
    await stairsOptions(page, { width: f.width, step: f.step, dir: 'Auto' });
    await drag(page, null, f.from, f.to);
  }
  for (const f of FLIGHTS) await checkOpening(page, f);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => p.id))).toEqual([]);
  await play(page);
  for (const f of FLIGHTS) await walkFlight(page, f);
  await stop(page);
  // L: saved, the page reloaded, the project opened again.
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const before = await page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));
  await page.reload();
  // The last project may open again by itself; else Open it from the list.
  const open = page.getByRole('button', { name: /^Open Stairs A-L/ });
  await expect(page.getByTestId('editor').or(open)).toBeVisible({ timeout: 30_000 });
  if (!(await page.getByTestId('editor').isVisible())) await open.click({ timeout: 5_000 }).catch(() => {});
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)))).toBe(before);
  await play(page);
  for (const f of FLIGHTS) await walkFlight(page, f);
  await stop(page);
  expect(errors).toEqual([]);
});

test('E–G: stairs built with Direction Up leave the floor above whole; the owner erases its surface over them by hand, and they are walked up through the hole', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Stairs E-G');
  await storeys(page, 2);
  const f: Flight = { from: [8, 10], to: [17, 10], width: 1, step: 'Low' };
  await stairsOptions(page, { dir: 'Up', width: 1, step: 'Low' });
  await drag(page, null, f.from, f.to);
  expect(await line(page, f.from, f.to, 0)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(await line(page, f.from, f.to, 1)).not.toContain('hole');
  // E: Floor 2, the Erase tool dragged over the floor above the stairs (not over the landing).
  await page.getByTestId('floor-1').click();
  await drag(page, 'e', f.from, along(f, f.to, -1));
  const up = await line(page, f.from, f.to, 1);
  // F: all of it, and only it.
  expect(up.slice(0, -1).every((c) => c === 'empty' || c === 'hole'), `F: ${up}`).toBe(true);
  expect(up[up.length - 1]).toBe(0);
  expect(await line(page, along(f, f.from, -1), along(f, f.from, -1), 1)).toEqual([0]);
  await page.getByTestId('floor-0').click();
  await play(page);
  await walkFlight(page, f);
  await stop(page);
  expect(errors).toEqual([]);
});

test('N: other elevations: a raised upper floor (stairs climb 12) and a basement reached by stairs dragged DOWN from the ground floor; walked both ways', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fresh(page, 'Stairs N');
  // The upper floor covers only the west half: east of it there is nothing above the ground floor.
  await storeys(page, 2, 24);
  // The upper floor's room raised 2 steps: Select it all, PgUp twice.
  await page.getByTestId('floor-1').click();
  await drag(page, 'v', [3, 3], [23, 29]);
  await page.getByTestId('map-canvas').focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press('PageUp');
  expect(await line(page, [10, 10], [12, 10], 1)).toEqual([2, 2, 2]);
  await page.getByTestId('floor-0').click();
  const raised: Flight = { from: [6, 6], to: [19, 6], width: 2, step: 'Low' };
  await stairsOptions(page, { dir: 'Auto', width: 2, step: 'Low' });
  await drag(page, null, raised.from, raised.to);
  await checkOpening(page, raised, RISE + 2);
  // A basement under the ground floor, one big room, then stairs dragged on the ground floor the way down.
  await page.getByTestId('floor-add-bottom').click();
  await drag(page, 'r', [2, 2], [40, 30]);
  await page.getByTestId('floor-1').click();
  const down: [number, number][] = [
    [36, 20],
    [26, 20],
  ];
  await stairsOptions(page, { dir: 'Auto', width: 1, step: 'Low' });
  await drag(page, null, down[0], down[1]);
  // Built on the basement, climbing back up to where the drag started; the ground floor has the opening.
  const basement: Flight = { from: down[1], to: down[0], width: 1, step: 'Low' };
  const low = await line(page, basement.from, basement.to, 0);
  expect(low[low.length - 1], `the basement stairs: ${low}`).toBe(RISE);
  const ground = await line(page, basement.from, basement.to, 1);
  expect(ground, `the ground floor over them: ${ground}`).toContain('hole');
  expect(ground[ground.length - 1]).toBe(0);
  const problems = await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => p.id));
  expect(problems.filter((p) => !p.startsWith('unreachable')), 'no stairs problems').toEqual([]);
  await play(page);
  // The basement stairs (floors 0 → 1) and the raised upper floor (now floors 1 → 2).
  await walkFlight(page, basement, 0);
  await walkFlight(page, raised, 1);
  await stop(page);
  expect(errors).toEqual([]);
});

test('M: the stairs work in the exported game (the web page, opened on its own)', async ({ page, context }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  await fresh(page, 'Stairs M');
  await storeys(page, 2);
  const f: Flight = { from: [6, 8], to: [17, 8], width: 2, step: 'Low' };
  await stairsOptions(page, { dir: 'Auto', width: 2, step: 'Low' });
  await drag(page, null, f.from, f.to);
  await page.getByTestId('floor-1').click();
  await page.keyboard.press('x');
  await clickCell(page, 30, 20);
  await page.getByTestId('floor-0').click();
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, download.suggestedFilename());
  await download.saveAs(file);
  const game = await context.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 30_000 });
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  await walkFlight(game, f);
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
});
