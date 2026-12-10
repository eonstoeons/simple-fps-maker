/**
 * SPWN-ED, through the real editor (owner spawn spec Phase 9): a player start Alt-dragged onto the edge of a cell beside
 * a wall (the cell is open floor, but the player's body would be in the wall) is flagged in the Problems panel in plain
 * words, ringed red on the map by "Check spawn points", moved to a safe spot only after the creator says yes (one undo
 * step, said in Activity, ringed amber), and put back by "Undo spawn fix". A co-op start made unsafe by a geometry
 * change (a ceiling lowered over it) is said at once, and its problem's "Fix it" moves it (Ctrl+Z puts it back). The
 * sfm calls (checkSpawns, fixSpawns, undoSpawnFix) give the same answers, with help entries.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? '.agents/spwned/shots';
mkdirSync(SHOTS, { recursive: true });

const startOf = (page: Page) =>
  page.evaluate(() => {
    const t = window.sfm
      .getLevel()!
      .floors.flatMap((f) => f.things)
      .find((x) => x.type === 'player_start')!;
    return { id: t.id, x: t.x, y: t.y };
  });

const thingAt = (page: Page, id: string) =>
  page.evaluate((i) => {
    const t = window.sfm
      .getLevel()!
      .floors.flatMap((f) => f.things)
      .find((x) => x.id === i)!;
    return { x: t.x, y: t.y };
  }, id);

/** Is there a ring of this colour round map point (x, y)? Samples the canvas round a circle of the ring's size. */
/** Open a bottom panel tab (clicking the tab that is already open would fold the panel away). */
async function showTab(page: Page, id: 'problems' | 'activity'): Promise<void> {
  const tab = page.getByTestId(`bottom-tab-${id}`);
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function ringColour(page: Page, x: number, y: number): Promise<string[]> {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  const cx = v.x + x * v.zoom;
  const cy = v.y + y * v.zoom;
  void box;
  return page.evaluate(
    ([cx, cy, z]) => {
      const c = document.querySelector('[data-testid="map-canvas"]') as HTMLCanvasElement;
      const ctx = c.getContext('2d')!;
      const dpr = c.width / c.clientWidth;
      const r = Math.max(4, z * 0.34) + Math.max(5, z * 0.18);
      const out: string[] = [];
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const d = ctx.getImageData(Math.round((cx + Math.cos(a) * r) * dpr), Math.round((cy + Math.sin(a) * r) * dpr), 1, 1).data;
        if (d[0] > 220 && d[1] > 60 && d[1] < 120 && d[2] > 40 && d[2] < 110) out.push('red');
        else if (d[0] > 210 && d[1] > 170 && d[1] < 215 && d[2] < 110) out.push('amber');
      }
      return out;
    },
    [cx, cy, v.zoom] as const,
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('a start Alt-dragged against a wall: flagged, explained, ringed, fixed after asking, undone', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Spawn safety', 'empty');
    sfm.createRoom(4, 4, 16, 10);
    sfm.placePlayerStart(10, 8, 0);
    sfm.placeThing(17, 11, 'exit');
    sfm.select([]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await showTab(page, 'problems');
  await expect(page.locator('[data-testid="problem-spawn-unsafe"]')).toHaveCount(0);

  // The owner's way: the Select tool, Alt held for fine placement, the start dragged onto the left edge of cell (5, 8).
  await page.locator('[data-tool="select"]').click();
  const from = await cellPoint(page, 10, 8);
  const edge = await cellPoint(page, 5, 8);
  const zoom = (await page.evaluate(() => window.sfm.getView())).zoom;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(edge.x - zoom * 0.5, edge.y, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const placed = await startOf(page);
  expect(placed.x).toBe(5);
  // The cell itself is open floor: only the full body check sees the wall.
  expect(await page.evaluate(() => window.sfm.getCell(5, 8)!.kind)).toBe('floor');

  // The Problems panel says so in plain words, with the nearest safe spot and a Fix it.
  const problem = page.locator('[data-testid="problem-spawn-unsafe"]');
  await expect(problem).toHaveCount(1);
  await expect(problem).toContainText('The player start at (5, 8) is not safe.');
  await expect(problem).toContainText('wall');
  await expect(problem).toContainText('Nearest safe spot');
  await expect(problem.getByTestId('fix-spawn-unsafe')).toBeVisible();

  // Check spawn points: a summary, every unsafe one in Activity, a red ring on the map.
  await page.getByTestId('check-spawns').click();
  await expect(page.locator('.toast').filter({ hasText: '1 of 1 spawn point is not safe' })).toBeVisible();
  await expect.poll(() => ringColour(page, placed.x, placed.y)).toContain('red');
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/unsafe-start-red-ring.png` });

  // Fix spawn points: asks first, listing the move; nothing moves until yes.
  await page.getByTestId('fix-spawns').click();
  const ask = page.getByTestId('confirm-ok');
  await expect(ask).toBeVisible();
  await expect(page.getByText(/The player start: from \(5, 8\) to \(\d+, \d+\)/)).toBeVisible();
  expect((await startOf(page)).x).toBe(5);
  await ask.click();
  const moved = await startOf(page);
  expect(moved.x).not.toBe(5);
  expect(Number.isInteger(moved.x - 0.5)).toBe(true);
  expect(await page.evaluate(() => window.sfm.checkSpawns()!.ok)).toBe(true);
  await expect(page.locator('[data-testid="problem-spawn-unsafe"]')).toHaveCount(0);
  await showTab(page, 'activity');
  await expect(page.getByTestId('activity-list')).toContainText('Moved the player start: from (5, 8)');
  await expect.poll(() => ringColour(page, moved.x, moved.y)).toContain('amber');
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/moved-start-amber-ring.png` });

  // Undo spawn fix: back where the creator put it.
  await showTab(page, 'problems');
  await page.getByTestId('undo-spawn-fix').click();
  expect((await startOf(page)).x).toBe(5);
  await expect(page.locator('[data-testid="problem-spawn-unsafe"]')).toHaveCount(1);
  await expect(page.getByTestId('undo-spawn-fix')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// SPWED-2 (2026-12-10): this test lowered the ceiling to 3 steps over the co-op start with sfm.setHeights, but every
// editor tool keeps a ceiling at least the player's height (6) above its floor (ops.setHeights), so the start stayed safe
// and nothing was said (a set-up the editor cannot make). It also hid a real bug: an edit made within the recheck delay
// of a map opening was taken as how the map opened, so it was never said (fixed in spawnWatch.ts; this test acts that
// fast). A ceiling too low (a raw edit) is checked at store
// level (src/editor/spwned-editor.test.ts). A wall drawn ON the start removes the start with the cell, so here the start
// is Alt-placed on its cell's left edge (safe: the cell beside it is floor) and the edit is a wall drawn in that cell.
test('a co-op start made unsafe by a wall drawn beside it: said at once, Fix it moves it, Ctrl+Z puts it back', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const coop = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Spawn recheck', 'empty');
    sfm.createRoom(4, 4, 16, 10);
    sfm.placePlayerStart(8, 8, 0);
    sfm.placeThing(17, 11, 'exit');
    const id = sfm.placeThing(14, 8, 'start_coop')!;
    // Co-op on for this map (the empty template's map is campaign only, and a map's co-op starts are only used in co-op).
    sfm.setMapTypes(sfm.getLevel()!.id, { campaign: true, coop: true });
    sfm.select([]);
    return id;
  });
  await showTab(page, 'problems');
  expect(await page.evaluate(() => window.sfm.checkSpawns()!.ok)).toBe(true);
  await expect(page.locator('[data-testid="problem-spawn-unsafe"]')).toHaveCount(0);

  // The owner's fine placement: the Select tool, Alt held, the co-op start dragged onto the left edge of its cell.
  await page.locator('[data-tool="select"]').click();
  const zoom = (await page.evaluate(() => window.sfm.getView())).zoom;
  const from = await cellPoint(page, 14, 8);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(from.x - zoom * 0.48, from.y, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const edge = await thingAt(page, coop);
  expect(edge.x).toBeLessThan(14.2);
  expect(await page.evaluate(() => window.sfm.checkSpawns()!.ok)).toBe(true);
  await expect(page.locator('[data-testid="problem-spawn-unsafe"]')).toHaveCount(0);

  // A geometry change: a wall drawn in the cell beside it with the Wall tool.
  await page.evaluate(() => window.sfm.setTool('wall'));
  await clickCell(page, 13, 8);
  await page.evaluate(() => window.sfm.setTool('select'));
  expect(await page.evaluate(() => window.sfm.getCell(13, 8)!.kind)).toBe('wall');
  // Rechecked shortly after the change (not every frame), and said at once.
  await expect(page.locator('.toast').filter({ hasText: 'A co-op start at (14, 8) is not safe.' })).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('.toast').filter({ hasText: 'This changed with your last edit.' })).toBeVisible();
  const problem = page.locator('[data-testid="problem-spawn-unsafe"]');
  await expect(problem).toContainText('wall');

  // Its Fix it moves it to the safe spot named (one undo step).
  await problem.getByTestId('fix-spawn-unsafe').click();
  const to = await thingAt(page, coop);
  expect(to).not.toEqual(edge);
  expect(await page.evaluate(() => window.sfm.checkSpawns()!.ok)).toBe(true);
  await page.getByTestId('map-canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => thingAt(page, coop)).toEqual(edge);
  expect(errors).toEqual([]);
});

test('sfm.checkSpawns, sfm.fixSpawns and sfm.undoSpawnFix, with help', async ({ page }) => {
  const errors = collectErrors(page);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Spawn API', 'empty');
    sfm.createRoom(4, 4, 16, 10);
    sfm.placePlayerStart(10, 8, 0);
    sfm.placeThing(17, 11, 'exit');
    // A barrel put down on the start's own cell: a solid object over the start.
    sfm.placeThing(10, 8, 'barrel');
    const before = sfm.checkSpawns()!;
    const fix = sfm.fixSpawns()!;
    const after = sfm.checkSpawns()!;
    const undone = sfm.undoSpawnFix();
    const again = sfm.checkSpawns()!;
    const twice = sfm.undoSpawnFix();
    const err = sfm.lastError();
    const help = ['checkSpawns', 'fixSpawns', 'undoSpawnFix'].map((n) => typeof sfm.help(n));
    return { before, fix, after, undone, again, twice, err, help };
  });
  const start = r.before.spawns.find((s) => s.kind === 'start')!;
  expect(r.before.ok).toBe(false);
  expect(start.reasons.map((x) => x.code)).toContain('prop');
  expect(start.why).toMatch(/^The player start at \(10, 8\) is not safe\. A solid object is in the way\./);
  expect(start.safe).not.toBeNull();
  expect(r.fix.moved).toHaveLength(1);
  expect(r.fix.moved[0].from).toMatchObject({ x: 10.5, y: 8.5 });
  expect(r.fix.moved[0].to).toMatchObject({ x: start.safe!.x, y: start.safe!.y });
  expect(r.after.ok).toBe(true);
  expect(typeof r.undone).toBe('string');
  expect(r.again.ok).toBe(false);
  expect(r.twice).toBeNull();
  expect(r.err?.code).toBe('not_last');
  expect(r.help).toEqual(['string', 'string', 'string']);
  expect(errors).toEqual([]);
});
