/**
 * Maps of the biggest size (512 × 512):
 * - made with the New map dialog, built and painted at the far corner with the mouse, play-tested there,
 *   saved, reopened, exported for the web, and the exported game played offline from file://;
 * - online co-op between two browsers: the guest gets the big map, and what happens at its far corner
 *   (where the guest is, an enemy shot, the exit) is the same on both computers.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cell, cellPoint, clickCell, collectErrors, dragCells, newProject, openTab, markMapsFor, titleButton, type MpMode } from './helpers';

// Two browsers on one computer: plain local addresses (not mDNS names), so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const BIG = 512;

/** Show the map's far (bottom right) corner at this zoom. */
async function showFarCorner(page: Page, zoom: number) {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  await page.evaluate(([zoom, w, h, big]) => window.sfm.setView({ zoom, x: Math.round(w - big * zoom - 60), y: Math.round(h - big * zoom - 60) }), [
    zoom,
    box.width,
    box.height,
    BIG,
  ] as const);
  // The far corner cell is on screen.
  const p = await cellPoint(page, BIG - 1, BIG - 1);
  expect(p.x).toBeLessThan(box.x + box.width);
  expect(p.y).toBeLessThan(box.y + box.height);
}

test('a 512 × 512 map: made in the editor, painted at its far corner, played there, saved, reopened, and its web export played offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'Big Map', 'starter-room');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));

  // ---- the New map dialog offers the biggest size, and says big maps take longer
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await expect(page.getByTestId('new-map-dialog')).toContainText('Big maps take longer to save, open and export');
  await page.getByTestId('template-starter-room').click();
  await page
    .getByTestId('new-map-size')
    .getByRole('radio', { name: `${BIG} × ${BIG}` })
    .click();
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-row')).toHaveCount(2);
  const big = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return { id: l.id, w: l.width, h: l.height, floors: l.floors.length };
  });
  expect(big).toMatchObject({ w: BIG, h: BIG, floors: 1 });
  // The template's room is still at the top left.
  expect((await cell(page, 20, 20))!.kind).toBe('floor');

  // ---- at the far corner: a room, a wall stroke inside it, and the player start
  await showFarCorner(page, 16);
  await page.keyboard.press('r');
  await dragCells(page, [BIG - 18, BIG - 18], [BIG - 2, BIG - 2]);
  expect((await cell(page, BIG - 10, BIG - 10))!.kind).toBe('floor');
  expect((await cell(page, BIG - 2, BIG - 2))!.kind).toBe('wall');
  await page.keyboard.press('b');
  await dragCells(page, [BIG - 14, BIG - 12], [BIG - 8, BIG - 12]);
  for (let x = BIG - 14; x <= BIG - 8; x++) expect((await cell(page, x, BIG - 12))!.kind).toBe('wall');
  await page.keyboard.press('p');
  await clickCell(page, BIG - 10, BIG - 6);
  const start = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'player_start')!);
  expect([start.x, start.y]).toEqual([BIG - 9.5, BIG - 5.5]);
  // An exit there too, so the map can be finished.
  await page.evaluate((big) => window.sfm.placeThing(big - 4, big - 4, 'exit'), BIG);
  const errorProblems = await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error'));
  expect(errorProblems).toEqual([]);

  // ---- play-test it there
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(1);
  const played = await page.evaluate(() => {
    const p = window.sfm.play;
    const a = p.state()!;
    p.face(270); // north, towards the wall stroke
    const b = p.simulate({ forward: 1 }, 1.5);
    return { a: { x: a.x, y: a.y, health: a.health }, b: { x: b.x, y: b.y, frames: b.frames } };
  });
  expect(played.a.x).toBeCloseTo(BIG - 9.5, 0);
  expect(played.a.y).toBeCloseTo(BIG - 5.5, 0);
  expect(played.a.health).toBeGreaterThan(0);
  // It walked north and was stopped by the painted wall (row BIG - 12).
  expect(played.b.y).toBeLessThan(played.a.y - 2);
  expect(played.b.y).toBeGreaterThan(BIG - 11);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // ---- the big map becomes the start map; saved and opened again, all of it is there
  await page.getByTestId('map-row').nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Make this the start map' }).click();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  await page.evaluate((id) => window.sfm.switchMap(id), big.id);
  const back = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return { w: l.width, h: l.height, start: l.floors[0].things.find((t) => t.type === 'player_start') };
  });
  expect(back).toMatchObject({ w: BIG, h: BIG, start: { x: BIG - 9.5, y: BIG - 5.5 } });
  expect((await cell(page, BIG - 11, BIG - 12))!.kind).toBe('wall');
  expect((await cell(page, BIG - 10, BIG - 10))!.kind).toBe('floor');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  // ---- exported for the web
  const out = mkdtempSync(join(tmpdir(), 'sfm-big-'));
  const ctx = await browser.newContext();
  try {
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    await page.getByTestId('export-platform-html').click();
    await expect(page.getByTestId('export-size')).toBeVisible({ timeout: 60_000 });
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
    const file = join(out, download.suggestedFilename());
    await download.saveAs(file);
    await expect(page.getByTestId('export-done')).toContainText('Saved', { timeout: 60_000 });
    console.log(`[big] web export of a ${BIG} × ${BIG} map: ${(statSync(file).size / 1024 / 1024).toFixed(2)} MB`);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);

    // ---- the exported game, offline from file://: it starts at the far corner and plays
    const net: string[] = [];
    await ctx.setOffline(true);
    await ctx.route(/^(https?|wss?|ftp):/, (r) => {
      net.push(r.request().url());
      return r.abort();
    });
    const game = await ctx.newPage();
    const gameErrors = collectErrors(game);
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 120_000 });
    await game.getByTestId('title-new').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const offline = await game.evaluate(() => {
      const p = window.sfm.play;
      const a = p.state()!;
      p.face(270);
      const b = p.simulate({ forward: 1 }, 1.5);
      return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
    });
    expect(offline.a.x).toBeCloseTo(BIG - 9.5, 0);
    expect(offline.a.y).toBeCloseTo(BIG - 5.5, 0);
    expect(offline.b.y).toBeLessThan(offline.a.y - 2);
    expect(offline.b.y).toBeGreaterThan(BIG - 11);
    expect(gameErrors).toEqual([]);
    expect(net, 'network requests').toEqual([]);
  } finally {
    await ctx.close();
    rmSync(out, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- online, on the biggest map

const match = (page: Page) => page.evaluate(() => window.sfm.play.match());

async function openMultiplayer(page: Page, name: string, mode: MpMode = 'coop') {
  // Spec 1 §6.1: the title screen offers a mode only when a map is for it.
  await markMapsFor(page, mode);
  const started = await page.evaluate(async () => (await window.sfm.play.startGame('maps', 60_000)) || window.sfm.lastError()?.message);
  expect(started).toBe(true);
  await page.getByTestId(titleButton(mode)).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

/** A second browser joins the host's game (its own project is a small one: it gets the host's copy). */
async function connectGuest(page: Page, browser: Browser) {
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const guest = await ctx.newPage();
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(guest, 'Guesty');
  await guest.getByTestId('mp-join-menu').click();
  await guest.getByTestId('mp-invite-input').fill(invite);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  await page.getByTestId('mp-reply-input').fill(reply);
  await page.getByTestId('mp-connect').click();
  await expect(guest.getByTestId('mp-guest-ready')).toBeVisible({ timeout: 60_000 });
  return { ctx, guest };
}

test('online co-op on a 512 × 512 map: the guest gets the whole map, and the far corner is the same on both computers', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // Rooms at the four corners and the middle, joined by long corridors. The game starts at the far corner,
  // with a zombie and the exit there. (A guest cannot jump across the map: the host only believes it walking.)
  const built = await page.evaluate(async (big) => {
    const sfm = window.sfm;
    await sfm.newProject('Big co-op', 'empty');
    const r = (id: string, x: number, y: number, preset?: string) => ({ id, x, y, w: 14, h: 12, preset });
    const res = sfm.buildLevel(
      {
        width: big,
        height: big,
        rooms: [
          r('home', 4, 4),
          r('east', big - 20, 4, 'office'),
          r('mid', 250, 250, 'warehouse'),
          r('west', 4, big - 20, 'lab'),
          r('far', big - 20, big - 20),
        ],
        links: [
          { from: 'home', to: 'east' },
          { from: 'home', to: 'mid' },
          { from: 'mid', to: 'west' },
          { from: 'mid', to: 'far', door: true },
        ],
        start: 'far',
        exit: 'far',
      },
      { replace: true },
    );
    // The far room's inside: x and y from big - 19 to big - 8 (x) and big - 10 (y).
    sfm.placePlayerStart(big - 18, big - 15, 0);
    sfm.placeThing(big - 11, big - 15, 'enemy_zombie', { angle: 180 });
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    const l = sfm.getLevel()!;
    const exit = l.floors[0].things.find((t) => t.type === 'exit')!;
    return { notes: res.notes, w: l.width, h: l.height, exit: { x: exit.x, y: exit.y }, errors: sfm.problems().filter((p) => p.severity === 'error') };
  }, BIG);
  expect(built).toMatchObject({ notes: [], w: BIG, h: BIG, errors: [] });
  expect(Math.min(built.exit.x, built.exit.y)).toBeGreaterThan(BIG - 20);

  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser);
  const guestErrors = collectErrors(guest);
  try {
    await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('mp-start-online').click();
    await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
    await expect.poll(async () => (await match(guest))?.online, { timeout: 30_000 }).toBe('guest');
    // Both start at the far corner, on both computers: the guest plays the host's big map (its own project is 48 × 48).
    for (const p of [page, guest]) {
      const m = (await match(p))!;
      expect(m.fighters).toHaveLength(2);
      for (const f of m.fighters) expect(Math.min(f.x, f.y)).toBeGreaterThan(BIG - 22);
    }
    await expect.poll(async () => (await match(guest))!.enemies, { timeout: 10_000 }).toBe(1);

    // The guest steps up beside the start, facing the zombie: the host sees it there.
    const there = await guest.evaluate((big) => {
      const p = window.sfm.play;
      p.give('shotgun');
      p.teleport(big - 16.5, big - 14.5);
      p.face(0);
      const s = p.simulate({}, 0.2);
      return { x: s.x, y: s.y };
    }, BIG);
    expect(there.x).toBeCloseTo(BIG - 16.5, 0);
    expect(there.y).toBeCloseTo(BIG - 14.5, 0);
    await expect
      .poll(async () => {
        const g = (await match(page))!.fighters.find((f) => f.name === 'Guesty')!;
        return Math.hypot(g.x - there.x, g.y - there.y);
      })
      .toBeLessThan(1);

    // The guest shoots the zombie: the host's game counts it dead, and the kill is the guest's.
    for (let i = 0; i < 12 && (await match(page))!.enemies > 0; i++) {
      await guest.evaluate(() => {
        window.sfm.play.setCondition(100, 100);
        window.sfm.play.face(0);
        window.sfm.play.fire(0.9);
      });
      await page.waitForTimeout(300);
    }
    expect((await match(page))!.enemies).toBe(0);
    await expect.poll(async () => (await match(page))!.status!.scores.find((l) => l.name === 'Guesty')!.kills).toBe(1);
    await expect.poll(async () => (await match(guest))!.enemies, { timeout: 10_000 }).toBe(0);

    // The guest reaches the exit at the far corner: the map is over for both.
    await guest.evaluate(({ x, y }) => {
      window.sfm.play.teleport(x, y);
      window.sfm.play.simulate({}, 0.1);
    }, built.exit);
    await expect(page.getByTestId('match-over')).toBeVisible({ timeout: 15_000 });
    await expect(guest.getByTestId('match-over')).toBeVisible({ timeout: 15_000 });
    expect(hostErrors).toEqual([]);
    expect(guestErrors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
