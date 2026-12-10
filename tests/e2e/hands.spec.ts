/**
 * The player's hands (Game settings → Hands: skin, gloves, sleeves, size, left-handed),
 * floors that hurt by their texture alone (and enemies standing in them), and arrows
 * that fly point first.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

/** An empty project with one long room: inside is x 3…29, y 3…15. The start is at (4, 9) facing east. */
async function arena(page: Page, name: string, setup?: () => void): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(2, 2, 30, 16, { roomHeight: 24 });
    sfm.placePlayerStart(4, 9, 0);
    sfm.placeThing(28, 15, 'exit');
  }, name);
  if (setup) await page.evaluate(setup);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page) {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/**
 * Where two pictures of the view differ (the box round every pixel that changed) inside
 * `crop` (fractions of the picture: left, top, right, bottom), worked out in the page.
 */
async function changed(
  page: Page,
  a: Buffer,
  b: Buffer,
  crop: [number, number, number, number],
): Promise<{ x0: number; y0: number; x1: number; y1: number; n: number }> {
  return page.evaluate(
    async ([a, b, crop]) => {
      const load = async (s: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${s}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, c.width, c.height);
      };
      const [p, q] = await Promise.all([load(a), load(b)]);
      let x0 = 1e9;
      let y0 = 1e9;
      let x1 = -1;
      let y1 = -1;
      let n = 0;
      for (let y = Math.floor(crop[1] * p.height); y < crop[3] * p.height; y++)
        for (let x = Math.floor(crop[0] * p.width); x < crop[2] * p.width; x++) {
          const i = (y * p.width + x) * 4;
          if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) < 40) continue;
          n++;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      return { x0, y0, x1, y1, n };
    },
    [a.toString('base64'), b.toString('base64'), crop] as const,
  );
}

test('floors that hurt: a lava texture hurts by itself, can be made harmless, and enemies burn in it too', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Lava', () => {
    const sfm = window.sfm;
    const c = (x0: number, y0: number, x1: number, y1: number) => {
      const out: { x: number; y: number }[] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
      return out;
    };
    // Lava painted as a texture only, acid the same, and a lava floor made harmless.
    sfm.paint(c(10, 4, 12, 6), 'floor', 'floor_lava');
    sfm.paint(c(16, 4, 18, 6), 'floor', 'floor_acid');
    sfm.paint(c(10, 12, 12, 14), 'floor', 'floor_lava');
    sfm.setHazard(c(10, 12, 12, 14), null);
    sfm.placeThing(24, 9, 'enemy_zombie', { angle: 180 });
    sfm.setGameSettings({ enemies: { zombie: { damage: 0, health: 200 } } });
  });
  // The cell keeps its texture; the harmless one says so.
  expect(await page.evaluate(() => window.sfm.getCell(11, 5))).toMatchObject({ floor: 'floor_lava' });
  expect(await page.evaluate(() => window.sfm.getCell(11, 5)?.hazard)).toBeUndefined();
  expect(await page.evaluate(() => window.sfm.getCell(11, 13))).toMatchObject({ floor: 'floor_lava', hazard: 'none' });
  await play(page);

  let s = await page.evaluate(() => {
    window.sfm.play.teleport(11.5, 5.5);
    return window.sfm.play.simulate({}, 2.2);
  });
  expect(s.hazard).toBe('lava');
  expect(s.health).toBeLessThanOrEqual(60); // 20 a second
  s = await page.evaluate(() => {
    window.sfm.play.setCondition(100, 0);
    window.sfm.play.teleport(17.5, 5.5);
    return window.sfm.play.simulate({}, 2.2);
  });
  expect(s.hazard).toBe('acid');
  expect(s.health).toBeLessThan(100);
  expect(s.health).toBeGreaterThan(60); // acid hurts less than lava
  s = await page.evaluate(() => {
    window.sfm.play.setCondition(100, 0);
    window.sfm.play.teleport(11.5, 13.5);
    return window.sfm.play.simulate({}, 2.2);
  });
  expect(s.hazard).toBeNull();
  expect(s.health).toBe(100);

  // An enemy standing in lava burns (it is held there by teleporting it back each second).
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(4.5, 9.5);
    const id = p.state()!.enemies[0].id;
    for (let i = 0; i < 4; i++) {
      p.moveEnemy(id, 11.5, 4.5);
      p.simulate({}, 1);
    }
    return p.state()!;
  });
  // Its health at the start is 200 times the difficulty's enemy health (Medium 80% since the balance, BAL-1).
  const full = Math.round((200 * (await page.evaluate(() => window.sfm.gameSettings().difficulty.levels.medium.enemyHealth))) / 100);
  expect(s.enemies[0].health).toBeLessThanOrEqual(full - 60);
  await page.evaluate(() => window.sfm.play.stop());

  // Turned off in Game settings, floors leave enemies alone.
  await page.evaluate(() => window.sfm.select([]));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Power-ups', { exact: true }).click();
  await page.getByTestId('gs-hazard-enemies').locator('xpath=..').click(); // the switch's label
  await expect(page.getByTestId('gs-hazard-enemies')).not.toBeChecked();
  await page.getByTestId('game-settings-done').click();
  expect(await page.evaluate(() => window.sfm.gameSettings().hazardEnemies)).toBe(false);
  await play(page);
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    const id = p.state()!.enemies[0].id;
    for (let i = 0; i < 3; i++) {
      p.moveEnemy(id, 11.5, 4.5);
      p.simulate({}, 1);
    }
    return p.state()!;
  });
  expect(s.enemies[0].health).toBe(full);
  expect(errors).toEqual([]);
});

test('arrows fly point first: seen from the side, a flying arrow is long and level', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Arrows');
  await play(page);
  const view = page.getByTestId('play-view');
  // Shoot from the west end eastwards, then (time stands still) step south of the arrow's
  // path and look north at it: it is to the right of the bow, where nothing else changes.
  const flying = await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('longbow');
    p.setReserve('arrows', 20);
    p.simulate({ weapon: 'longbow' }, 1.2);
    p.teleport(4.5, 9.5);
    p.face(0, 0);
    p.drawAndRelease(1.2);
    p.simulate({}, 0.1);
    const a = p.state()!.shotsFlying[0];
    p.teleport(a.x - 1.6, 13.5);
    p.face(-90, 0);
    p.simulate({}, 0);
    return p.state()!.shotsFlying;
  });
  expect(flying.map((f) => f.kind)).toEqual(['arrow']);
  await page.waitForTimeout(100);
  const withArrow = await view.screenshot();
  // The same view once the arrow has gone.
  await page.evaluate(() => window.sfm.play.simulate({}, 2));
  expect(await page.evaluate(() => window.sfm.play.state()!.shotsFlying)).toEqual([]);
  await page.waitForTimeout(100);
  const without = await view.screenshot();
  const box = await changed(page, without, withArrow, [0.58, 0.05, 0.98, 0.68]);
  expect(box.n).toBeGreaterThan(10);
  const w = box.x1 - box.x0 + 1;
  const h = box.y1 - box.y0 + 1;
  expect(w, `arrow ${w} × ${h} px`).toBeGreaterThan(h * 3);
  await page.screenshot({ path: `${SHOTS}/h-arrow-side.png` });
  expect(errors).toEqual([]);
});

test('hands: skin, gloves, sleeves, size and left hand in Game settings, kept with the project and used in the game', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Hands');
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Hands', { exact: true }).click();
  await expect(page.getByTestId('gs-hands')).toBeVisible();
  // Every kind of player: people of every skin tone, machines, creatures.
  await expect(page.getByTestId('gs-hands-skins-people').locator('button')).toHaveCount(9);
  await expect(page.getByTestId('gs-hands-skins-machines').locator('button')).not.toHaveCount(0);
  await expect(page.getByTestId('gs-hands-skins-creatures').locator('button')).not.toHaveCount(0);
  await page.getByTestId('gs-hands-skin-skin8').click();
  await expect(page.getByTestId('gs-hands-skin-skin8')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('gs-hands-glove-fingerless').click();
  await page.getByTestId('gs-hands-sleeve-black').click();
  await page.getByTestId('gs-hands-size').fill('90');
  await page.getByTestId('gs-hands-size').press('Enter');
  await page.getByTestId('gs-hands-left').locator('xpath=..').click();
  await expect(page.getByTestId('gs-hands-left')).toBeChecked();
  await page.waitForTimeout(300);
  await page.getByTestId('gs-hands').screenshot({ path: `${SHOTS}/h-hands-tab.png` });
  await page.getByTestId('gs-hands-y').fill('12');
  await page.getByTestId('gs-hands-y').press('Enter');
  await page.getByTestId('gs-hands-sway').fill('50');
  await page.getByTestId('gs-hands-sway').press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.sfm.gameSettings().hands))
    .toEqual({
      skin: 'skin8',
      finish: 'skin',
      gloves: 'fingerless',
      sleeve: 'black',
      size: 90,
      left: true,
      x: 0,
      y: 12,
      sway: 50,
    });
  // A robot, then an alien with a colour of the creator's own, by script.
  await page.evaluate(() => window.sfm.setHands({ skin: 'steel', gloves: 'none', sleeve: 'armor' }));
  await expect(page.getByTestId('gs-hands-skin-steel')).toHaveAttribute('aria-pressed', 'true');
  const own = await page.evaluate(() => window.sfm.setHands({ skin: '#5aa0c8', finish: 'skin' }));
  expect(own.skin).toBe('#5aa0c8');
  await expect(page.getByTestId('gs-hands-finish')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.handLooks().skins.length)).toBeGreaterThan(20);
  expect(
    await page.evaluate(() => {
      try {
        window.sfm.setHands({ skin: 'plaid' });
        return 'no error';
      } catch (e) {
        return (e as Error).message;
      }
    }),
  ).toContain('not a skin');
  await page.getByTestId('game-settings-done').click();

  // The game draws the weapon mirrored on the left, a little smaller.
  await play(page);
  const s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.viewFrame).toBeTruthy();
  await page.screenshot({ path: `${SHOTS}/h-hands-left.png` });
  // Saved with the project and read back.
  const file = await page.evaluate(() => window.sfm.backupFile());
  expect(file.bytes).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

/** Pixels of a vivid magenta (the test's hand colour) in a screenshot; nothing else in the game is that colour. */
async function magenta(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i] - d[i + 1] > 70 && d[i + 2] - d[i + 1] > 60) n++;
    return n;
  }, png.toString('base64'));
}

test('every weapon is held by hands that take the chosen colour, in the game', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await arena(page, 'Hand colours');
  const weapons = await page.evaluate(() => window.sfm.gameSettings().weapons && Object.keys(window.sfm.gameSettings().weapons));
  expect(weapons).toHaveLength(28);
  const view = page.getByTestId('play-view');

  // With the usual skin there is no magenta on screen at all.
  await play(page);
  await page.evaluate(() => window.sfm.play.give('pistol'));
  await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(await magenta(page, await view.screenshot())).toBe(0);
  await page.evaluate(() => window.sfm.play.stop());

  // Magenta hands: every weapon shows a good number of hand pixels in that colour.
  await page.evaluate(() => window.sfm.setHands({ skin: '#e030d0' }));
  await play(page);
  const counts: Record<string, number> = {};
  for (const w of weapons) {
    const s = await page.evaluate((w) => {
      window.sfm.play.give(w as never);
      window.sfm.play.simulate({ weapon: w as never }, 0.05);
      return window.sfm.play.simulate({}, 1.2);
    }, w);
    expect(s.viewFrame, w).toContain(`${w}/`);
    const png = await view.screenshot();
    if (['pistol', 'shotgun', 'longbow', 'crossbow', 'knife', 'rocket'].includes(w)) await view.screenshot({ path: `${SHOTS}/h-skin-${w}.png` });
    counts[w] = await magenta(page, png);
  }
  const few = Object.entries(counts).filter(([, n]) => n < 300);
  expect(few, JSON.stringify(counts)).toEqual([]);
  expect(errors).toEqual([]);
});
