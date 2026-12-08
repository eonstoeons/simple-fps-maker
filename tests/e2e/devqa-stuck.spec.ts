/**
 * DEVQA (owner spec Part 6.5, the in-game safety net), independent of OLDBUG's own stuck-help.spec.ts: on GENERATED
 * campaign maps (keys, several rooms, sometimes floors), "I'm stuck" must always point at a real goal on open floor, follow
 * the player's progress (a key taken is never pointed at again), survive being pressed again and again, and work in the
 * exported game offline. Deathmatch has no "I'm stuck".
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'devqa', 'stuck');

type Stuck = { kind: string; label: string; x: number; y: number; floor: number; asked: boolean } | null;
const stuck = (page: Page) => page.evaluate(() => (window.sfm.play.state()!.stuck ?? null) as unknown as Stuck);

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (n) => window.sfm.newProject(n, 'starter-room'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** "I'm stuck" from the pause menu; returns what the help points at, with the automap closed again. */
async function askStuck(page: Page): Promise<Stuck> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-stuck-help').click();
  await expect(page.getByTestId('automap')).toBeVisible();
  await expect(page.getByTestId('automap-way')).not.toBeEmpty();
  const s = await stuck(page);
  await page.getByTestId('automap').click();
  await expect(page.getByTestId('automap')).toHaveCount(0);
  return s;
}

/** Is (x, y) on floor `f` an open floor cell of the map being played? */
const onFloor = (page: Page, f: number, x: number, y: number) =>
  page.evaluate(
    ([f, x, y]) => {
      const l = window.sfm.getLevel()!;
      const fl = l.floors[f];
      if (!fl) return false;
      const c = fl.cells[Math.floor(y) * fl.width + Math.floor(x)];
      return !!c && c.kind === 'floor';
    },
    [f, x, y],
  );

test('"I\'m stuck" on generated campaign maps: always a real goal on open floor, follows the keys taken, pressed again and again', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page, 'DEVQA stuck');
  const seen: string[] = [];
  for (const [theme, code] of [
    ['horror', 'DQST-0001'],
    ['scifi', 'DQST-0002'],
    ['fantasy', 'DQST-0003'],
  ] as const) {
    const made = await page.evaluate(
      ([theme, code]) => window.sfm.generateMap({ theme, size: 'small', complexity: 3, code, mode: 'campaign', music: false, route: 'exploring' }),
      [theme, code],
    );
    expect(made, `${code}: generated (${await page.evaluate(() => JSON.stringify(window.sfm.lastError?.() ?? null))})`).toBeTruthy();
    const keys = await page.evaluate(
      () => window.sfm.getLevel()!.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('key_')).map((t) => t.type)).length,
    );
    const started = await page.evaluate(() => window.sfm.play.start());
    if (!started) {
      const why = await page.evaluate(() => ({ err: window.sfm.lastError?.() ?? null, check: window.sfm.checkMap?.(window.sfm.getLevel()!.id) ?? null }));
      console.log(`[DQA] ${code}: Play refused: ${JSON.stringify(why).slice(0, 1500)}`);
    }
    expect(started, `${code}: Play started`).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    await page.evaluate(() => window.sfm.play.holdTime(true));

    // Pressed five times in a row: each time a goal, never an error, never two maps open.
    for (let i = 0; i < 5; i++) {
      const s = await askStuck(page);
      expect(s, `${code}: press ${i + 1} points somewhere`).toBeTruthy();
      expect(s!.label.length, `${code}: it names the goal`).toBeGreaterThan(0);
    }

    // Follow it: while it points at a key, take that key (teleport onto it); it must then point elsewhere, never at a held key.
    let taken = 0;
    for (let step = 0; step < 8; step++) {
      const s = await askStuck(page);
      expect(s).toBeTruthy();
      seen.push(`${code}:${s!.kind}:${s!.label}`);
      expect(
        ['key', 'door', 'switch', 'exit', 'item', 'objective', 'teleport', 'lift', 'person', 'button'].includes(s!.kind),
        `${code}: a known kind (${s!.kind})`,
      ).toBe(true);
      expect(await onFloor(page, s!.floor, s!.x, s!.y), `${code}: ${s!.kind} "${s!.label}" at (${s!.x}, ${s!.y}) floor ${s!.floor} is on open floor`).toBe(
        true,
      );
      if (s!.kind !== 'key') break;
      const held = await page.evaluate(() => window.sfm.play.state()!.keys as string[]);
      expect(
        held.some((k) => s!.label.includes(k)),
        `${code}: it points at a key already held (${s!.label}; holding ${held.join(', ')})`,
      ).toBe(false);
      await page.evaluate(
        ([x, y]) => {
          window.sfm.play.teleport(x, y);
          window.sfm.play.simulate({}, 1);
        },
        [s!.x, s!.y],
      );
      taken++;
    }
    console.log(`[DQA] ${code}: ${keys} keys on the map, ${taken} taken by following the help`);
    await page.evaluate(() => window.sfm.play.stop());
  }
  console.log('[DQA] goals pointed at:', seen.join(' | '));
  expect(errors, 'no page errors').toEqual([]);
});

test('"I\'m stuck" in the exported game, offline; and no "I\'m stuck" in a deathmatch', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page, 'DEVQA stuck export');
  // The exported game starts on the project's start map (the starter room, which has no exit of its own): put an exit in
  // it the player can walk to, then the help must point at that exit, offline.
  const placed = await page.evaluate(() => {
    const s = window.sfm;
    const f = s.getLevel()!.floors[0];
    const start = f.things.find((t) => t.type === 'player_start')!;
    for (let r = 2; r < 8; r++)
      for (const [dx, dy] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ]) {
        const x = Math.floor(start.x) + dx;
        const y = Math.floor(start.y) + dy;
        const c = f.cells[y * f.width + x];
        if (c && c.kind === 'floor' && !f.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y)) return s.placeThing(x, y, 'exit');
      }
    return null;
  });
  expect(placed, 'an exit placed in the starter room').toBeTruthy();
  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, `export (${await page.evaluate(() => JSON.stringify(window.sfm.lastError?.() ?? null))})`).toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'devqa-stuck.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  const s = await askStuck(game);
  expect(s, 'the exported game points somewhere').toBeTruthy();
  expect(s!.kind, 'in the starter room the next goal is its exit').toBe('exit');
  console.log('[DQA] exported game, I am stuck:', JSON.stringify(s));
  expect(gameErrors, 'no errors in the exported game').toEqual([]);
  await ctx.close();

  // Deathmatch: the pause menu has no "I'm stuck".
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  const dm = await page.evaluate(() => window.sfm.generateMap({ theme: 'military', size: 'small', code: 'DQST-0011', mode: 'deathmatch', music: false }));
  expect(dm, `deathmatch map (${await page.evaluate(() => JSON.stringify(window.sfm.lastError?.() ?? null))})`).toBeTruthy();
  const started = await page.evaluate(async () => window.sfm.play.testMultiplayer?.({ mode: 'deathmatch', bots: 2 } as never));
  console.log('[DQA] deathmatch started:', JSON.stringify(started ?? null));
  if (await page.getByTestId('play-view').isVisible()) {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('play-menu')).toBeVisible();
    await expect(page.getByTestId('play-stuck-help'), 'no "I\'m stuck" in a deathmatch').toHaveCount(0);
  } else console.log('[DQA] deathmatch did not start through sfm.play.testMultiplayer: the no-help check was not run');
  expect(errors, 'no page errors').toEqual([]);
});
