/**
 * PBS: Pure Boomer Shooter Mode, done the owner's way with the real mouse and keys. Tick the box in the Generate
 * window, name the map, pick a theme, Generate. On the locked map, drawing, deleting and moving in 2D and putting down
 * or erasing in 3D are refused with the note, and nothing changes. Regenerate, New seed (and Ctrl+Z / Ctrl+Y between
 * them). Play and walk to the exit. Save, reopen: still locked. Make an editable copy and edit it. Export the map
 * and play it offline.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const SHOTS = process.env.SFM_SHOTS ?? '.agents/pbs/shots';
const OUT = resolve('.agents/pbs/exports');
const NAME = 'Brimstone Yard';
const SEED = 'PBS1-E2E1';

/** What the map holds (everything the lock keeps), to compare before and after an attempt. */
const content = (page: Page) =>
  page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return JSON.stringify({ floors: l.floors, environment: { ...l.environment, music: null }, w: l.width, h: l.height, g: l.generated });
  });
const level = (page: Page) => page.evaluate(() => window.sfm.getLevel()!);
const seg = (page: Page, id: string, label: string) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

/** Show map cell (x, y) in the middle of the 2D map, `zoom` pixels a cell. */
async function showCell(page: Page, x: number, y: number, zoom = 22): Promise<void> {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  await page.evaluate(([x, y, zoom, w, h]) => window.sfm.setView({ zoom, x: w / 2 - (x + 0.5) * zoom, y: h / 2 - (y + 0.5) * zoom }), [
    x,
    y,
    zoom,
    box.width,
    box.height,
  ] as const);
}

/** The attempt changes nothing on the map and the "locked" note shows. */
async function expectRefused(page: Page, what: string, attempt: () => Promise<void>): Promise<void> {
  const before = await content(page);
  await attempt();
  await page.waitForTimeout(250);
  expect(await content(page), what).toBe(before);
  await expect(page.getByTestId('toasts'), what).toContainText('locked');
  await page.screenshot({ path: `${SHOTS}/refused-${what.replace(/\W+/g, '-')}.png` });
  // The same note is said again only after a few seconds: let it go before the next attempt.
  await page.waitForTimeout(3300);
}

/** Point at a spot of the 3D view and click (on an object in front of it: picked up, then Delete). */
async function click3d(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x - 3, p.y - 3);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-aim', /floor|object|wall/);
  const aim = await page.getByTestId('view3d-wrap').getAttribute('data-aim');
  console.log('3D aim', aim);
  await page.mouse.click(p.x, p.y);
  if (aim === 'object') await page.keyboard.press('Delete');
}

/** A bot (QA's way): walk to each key the exit needs, then the exit: turn, walk, open doors, shoot what blocks. */
const walkToExit = (page: Page) =>
  page.evaluate(() => {
    const sfm = window.sfm;
    const p = sfm.play;
    p.holdTime(true);
    const f = sfm.getLevel()!.floors[0];
    const W = f.width;
    const H = f.height;
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? null : f.cells[y * W + x]);
    const keys = new Set<string>();
    const log = { steps: 0, stuck: 0, keys: [] as string[], finished: false, notes: [] as string[] };
    const step = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const ca = at(a.x, a.y)!;
      const cb = at(b.x, b.y);
      if (!cb || cb.kind !== 'floor' || cb.window) return false;
      if (cb.ceilingHeight - cb.floorHeight < 5) return false;
      if (cb.floorHeight - ca.floorHeight > 2 && !cb.lift && !ca.lift) return false;
      if (cb.door?.remote) return false;
      if (cb.door?.key && !keys.has(cb.door.key)) return false;
      return true;
    };
    const bfs = (from: { x: number; y: number }, goal: (x: number, y: number) => boolean) => {
      const prev = new Int32Array(W * H).fill(-2);
      const q = [from.y * W + from.x];
      prev[q[0]] = -1;
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % W;
        const y = (i - x) / W;
        if (goal(x, y)) {
          const out: { x: number; y: number }[] = [];
          for (let k = i; k !== -1; k = prev[k]) out.unshift({ x: k % W, y: Math.floor(k / W) });
          return out;
        }
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const j = (y + dy) * W + (x + dx);
          if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || prev[j] !== -2) continue;
          if (!step({ x, y }, { x: x + dx, y: y + dy })) continue;
          prev[j] = i;
          q.push(j);
        }
      }
      return null;
    };
    const me = () => {
      const s = p.state()!;
      return { x: Math.floor(s.x), y: Math.floor(s.y) };
    };
    const go = (route: { x: number; y: number }[]) => {
      for (const c of route.slice(1)) {
        p.setCondition(300, 200);
        const cell = at(c.x, c.y)!;
        if (cell.door) {
          const s = p.state()!;
          p.face((Math.atan2(c.y + 0.5 - s.y, c.x + 0.5 - s.x) * 180) / Math.PI, 0);
          p.use(0.05);
          p.simulate({}, 1.2);
        }
        let ok = false;
        for (let k = 0; k < 70 && !ok; k++) {
          const s = p.state()!;
          if (s.finished) return true;
          const dx = c.x + 0.5 - s.x;
          const dy = c.y + 0.5 - s.y;
          if (Math.hypot(dx, dy) < 0.35) ok = true;
          else {
            p.face((Math.atan2(dy, dx) * 180) / Math.PI, 0);
            if (k === 25 || k === 50) p.fire(0.6);
            p.simulate({ forward: Math.hypot(dx, dy) < 0.7 ? 0.5 : 1 }, 0.05);
          }
        }
        log.steps++;
        if (!ok) {
          log.stuck++;
          const s = p.state()!;
          if (log.notes.length < 10) log.notes.push(`stuck at ${s.x.toFixed(1)},${s.y.toFixed(1)} → ${c.x},${c.y}`);
          p.teleport(c.x + 0.5, c.y + 0.5);
        }
        for (const k of p.state()!.keys) keys.add(k);
        if (p.state()!.finished) return true;
      }
      return false;
    };
    const exits = new Set(f.things.filter((t) => t.type === 'exit').map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
    for (let round = 0; round < 10; round++) {
      let route = bfs(me(), (x, y) => exits.has(y * W + x));
      if (!route) {
        const want = new Set(f.things.filter((t) => t.type.startsWith('key_') && !keys.has(t.type.slice(4))).map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
        route = bfs(me(), (x, y) => want.has(y * W + x));
      }
      if (!route) {
        log.notes.push(`no way on, keys [${[...keys]}]`);
        break;
      }
      if (go(route)) break;
      p.simulate({}, 0.3);
      for (const k of p.state()!.keys) keys.add(k);
      if (p.state()!.finished) break;
    }
    log.finished = !!p.state()?.finished;
    log.keys = [...keys];
    return log;
  });

test('Pure Boomer Shooter Mode: generate, the lock in 2D and 3D, regenerate, play to the exit, save and reopen, editable copy, export offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  mkdirSync(OUT, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.boomer.on');
    localStorage.removeItem('sfm.boomer.last');
  });
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('PBS browser test');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();

  // ---- The Generate window: tick the box, name the map, pick a theme, a seed and a size, Generate.
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await page.getByTestId('pbs-mode').click();
  await expect(page.getByTestId('pbs-section')).toBeVisible();
  await page.getByTestId('pbs-name').click();
  await page.keyboard.type(NAME);
  await page.getByTestId('pbs-theme').selectOption('hell');
  await page.getByTestId('pbs-seed').click();
  await page.keyboard.type(SEED);
  await seg(page, 'pbs-size', 'Small').click();
  await page.screenshot({ path: `${SHOTS}/generate-window.png` });
  await page.getByTestId('pbs-generate').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('pbs-banner')).toBeVisible();
  await expect(page.getByTestId('pbs-badge')).toHaveText(/Generated · locked/);
  const first = await level(page);
  expect(first.name).toBe(NAME);
  expect(first.generated).toMatchObject({ kind: 'boomer', locked: true, settings: { theme: 'hell', seed: SEED, size: 'small' } });
  await expect(page.getByTestId('map-row').filter({ hasText: NAME }).getByTestId('map-locked')).toBeVisible();
  const id = first.id;
  await page.screenshot({ path: `${SHOTS}/locked-map.png` });

  // ---- 2D: draw a room, delete an object, move an object: refused, with the note.
  await page.getByTestId('view-mode-map').click();
  const f = first.floors[0];
  const open = f.cells.findIndex((c, i) => c.kind === 'floor' && i % f.width > 3 && i % f.width < f.width - 8 && Math.floor(i / f.width) > 3);
  const ox = open % f.width;
  const oy = Math.floor(open / f.width);
  await showCell(page, ox + 2, oy + 2);
  await page.locator('.tool-btn[data-tool="room"]').click();
  await expectRefused(page, '2D draw a room', () => dragCells(page, [ox, oy], [ox + 5, oy + 5]));
  const thing = f.things.find((t) => /^(pickup_|ammo_)/.test(t.type))!;
  await showCell(page, Math.floor(thing.x), Math.floor(thing.y), 32);
  await page.locator('.tool-btn[data-tool="select"]').click();
  const tp = await cellPoint(page, Math.floor(thing.x), Math.floor(thing.y));
  await page.mouse.click(tp.x, tp.y);
  await expectRefused(page, '2D delete', () => page.keyboard.press('Delete'));
  await expectRefused(page, '2D move', async () => {
    await page.mouse.move(tp.x, tp.y);
    await page.mouse.down();
    await page.mouse.move(tp.x + 70, tp.y + 40, { steps: 10 });
    await page.mouse.up();
  });

  // ---- 3D: put an object down, erase the floor: refused, with the note.
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const start = f.things.find((t) => t.type === 'player_start')!;
  // Look down at a bare floor cell (nothing on it or next to it, the start marker included) from 2 cells away, over
  // bare floor of the same height: the nearest such spot to the start. (LVX-6: it looked only in a straight line out
  // from the start, and some maps, e.g. this seed's, have a weapon, decorations or a doorway in each direction.)
  const sx = Math.floor(start.x);
  const sy = Math.floor(start.y);
  const bare = (x: number, y: number, h: number) => {
    const c = f.cells[y * f.width + x];
    return (
      x >= 0 &&
      x < f.width &&
      !!c &&
      c.kind === 'floor' &&
      !c.door &&
      !c.water &&
      c.floorHeight === h &&
      !f.things.some((t) => Math.abs(Math.floor(t.x) - x) <= 1 && Math.abs(Math.floor(t.y) - y) <= 1)
    );
  };
  let aim: { x: number; y: number; yaw: number; cx: number; cy: number; z: number } | null = null;
  const spots = Array.from({ length: f.width * f.height }, (_, i) => ({ x: i % f.width, y: Math.floor(i / f.width) })).sort(
    (p, q) => Math.hypot(p.x - sx, p.y - sy) - Math.hypot(q.x - sx, q.y - sy),
  );
  for (const { x, y } of spots) {
    const h = f.cells[y * f.width + x].floorHeight;
    for (const [dx, dy, yaw] of [
      [1, 0, 0],
      [0, 1, 90],
      [-1, 0, 180],
      [0, -1, 270],
    ])
      // The camera 2 cells short of the spot, looking along (dx, dy), nothing between.
      if (!aim && bare(x, y, h) && bare(x - dx, y - dy, h) && bare(x - 2 * dx, y - 2 * dy, h))
        aim = { x: x + 0.5, y: y + 0.5, yaw, cx: x - 2 * dx + 0.5, cy: y - 2 * dy + 0.5, z: h };
    if (aim) break;
  }
  expect(aim, 'a bare floor cell near the start').not.toBeNull();
  await page.evaluate(([x, y, z, yaw]) => window.sfm.view.setCamera({ x, y, z, yaw, pitch: -35 }), [aim!.cx, aim!.cy, aim!.z + 4, aim!.yaw] as const);
  await page.waitForTimeout(400);
  const sp = await page.evaluate(([x, y]) => window.sfm.view.screenPoint(x, y), [aim!.x, aim!.y] as const);
  expect(sp, 'the floor near the start shows in the 3D view').not.toBeNull();
  await openTab(page, 'objects');
  await page.getByTestId('thing-pickup_medkit').click();
  if (!(await page.getByTestId('view3d-canvas').isVisible())) await page.getByTestId('view-mode-3d').click();
  await expectRefused(page, '3D put down a medkit', () => click3d(page, sp!));
  await page.locator('.tool-btn[data-tool="erase"]').click();
  await expectRefused(page, '3D erase', () => click3d(page, sp!));
  await page.getByTestId('view-mode-map').click();
  await page.locator('.tool-btn[data-tool="select"]').click();

  // ---- Regenerate (the same seed: the same map), New seed (a new map, same id and name); Ctrl+Z and Ctrl+Y.
  const before = await content(page);
  await page.getByTestId('pbs-regenerate').click();
  await expect(page.getByTestId('toasts')).toContainText('it is the same map');
  expect(await content(page)).toBe(before);
  await page.getByTestId('pbs-new-seed').click();
  await expect.poll(async () => (await level(page)).generated?.settings.seed, { timeout: 60_000 }).not.toBe(SEED);
  const second = await level(page);
  expect([second.id, second.name, second.generated?.locked]).toEqual([id, NAME, true]);
  expect(await content(page)).not.toBe(before);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // keys to the editor, not a button
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await level(page)).generated?.settings.seed).toBe(SEED);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await level(page)).generated?.settings.seed).toBe(second.generated!.settings.seed);
  await page.screenshot({ path: `${SHOTS}/new-seed.png` });

  // ---- Play from the strip, and walk to the exit.
  await page.getByTestId('pbs-play').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  await page.screenshot({ path: `${SHOTS}/play-start.png` });
  const walk = await walkToExit(page);
  console.log('walk', JSON.stringify(walk));
  expect(walk.finished, JSON.stringify(walk.notes)).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/play-exit.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // ---- Save (Ctrl+S), reload the page, open the project again: still locked, still refused.
  const saved = await content(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home'))).toBeVisible({ timeout: 60_000 });
  if (await page.getByTestId('home').isVisible()) await page.getByTestId('project-card').first().click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page
    .getByTestId('map-row')
    .filter({ hasText: new RegExp(`^${NAME}`) })
    .first()
    .click();
  await expect(page.getByTestId('pbs-banner')).toBeVisible();
  expect(await content(page)).toBe(saved);
  await showCell(page, ox + 2, oy + 2);
  await page.locator('.tool-btn[data-tool="room"]').click();
  await expectRefused(page, 'after reopening draw a room', () => dragCells(page, [ox, oy], [ox + 5, oy + 5]));

  // ---- Make an editable copy: an ordinary map next to it, that edits; the generated one stays locked.
  await page.getByTestId('pbs-copy').click();
  await expect(page.getByTestId('pbs-banner')).toHaveCount(0);
  const copy = await level(page);
  expect(copy.name).toBe(`${NAME} (editable)`);
  expect(copy.generated).toBeUndefined();
  const copyBefore = await content(page);
  const n0 = copy.floors[0].things.length;
  const thing2 = copy.floors[0].things.find((t) => /^(pickup_|ammo_)/.test(t.type))!;
  await showCell(page, Math.floor(thing2.x), Math.floor(thing2.y), 32);
  await page.locator('.tool-btn[data-tool="select"]').click();
  const tp2 = await cellPoint(page, Math.floor(thing2.x), Math.floor(thing2.y));
  await page.mouse.click(tp2.x, tp2.y);
  await page.keyboard.press('Delete');
  await expect.poll(() => content(page)).not.toBe(copyBefore);
  expect((await level(page)).floors[0].things.some((t) => t.id === thing2.id)).toBe(false);
  await page.screenshot({ path: `${SHOTS}/editable-copy.png` });
  const original = await page.evaluate((id) => window.sfm.getProject()!.levels.find((l) => l.id === id)!, id);
  expect(original.generated?.locked).toBe(true);
  expect([original.floors[0].things.length, (await level(page)).floors[0].things.length]).toEqual([n0, n0 - 1]);

  // ---- Export the generated map as a web page; play it in a browser with no network.
  await page
    .getByTestId('map-row')
    .filter({ hasText: new RegExp(`^${NAME}`) })
    .first()
    .click();
  await expect(page.getByTestId('pbs-banner')).toBeVisible();
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-target').selectOption(`map:${id}`);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, `pbs-${Date.now()}.html`);
  await download.saveAs(file);
  const foes = (await level(page)).floors[0].things.filter((t) => t.type.startsWith('enemy_') || t.type.startsWith('boss_')).length;

  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  for (let i = 0; i < 12; i++) {
    const sc = await game.evaluate(() => window.sfm.shell.screen());
    if (sc === 'play' && (await game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) break;
    if (sc === 'episode-done') await game.getByTestId('episode-done-go').click();
    else if (sc !== 'play') await game.evaluate(() => window.sfm.shell.skipStory());
    await game.waitForTimeout(400);
  }
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(id);
  const played = await game.evaluate(() => window.sfm.play.state()!);
  expect(played.enemies.length).toBeGreaterThan(0);
  console.log('exported game: enemies', played.enemies.length, 'on the map', foes);
  // Walk a little with W (turning if a wall is in the way): the game runs offline.
  let walked = 0;
  for (let turn = 0; turn < 4 && walked < 0.2; turn++) {
    const a = await game.evaluate(() => window.sfm.play.state()!);
    if (turn) await game.evaluate((deg) => window.sfm.play.face(deg), (a.yaw * 180) / Math.PI + 90);
    await game.keyboard.down('w');
    await game.waitForTimeout(900);
    await game.keyboard.up('w');
    const b = await game.evaluate(() => window.sfm.play.state()!);
    walked = Math.hypot(b.x - a.x, b.y - a.y);
  }
  expect(walked).toBeGreaterThan(0.2);
  await game.screenshot({ path: `${SHOTS}/exported-offline.png` });
  await ctx.close();
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
});
