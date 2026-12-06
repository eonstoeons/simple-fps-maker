import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** Screenshots for reviewing the look; written next to the test results. */
const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

async function newCourtyardHouse(page: Page, name = 'Courtyard'): Promise<void> {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill(name);
  await page.getByTestId('template-courtyard-house').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function startPlay(page: Page): Promise<void> {
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);
}

test('plays the map in the real game: stairs between floors, a door, rain', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await startPlay(page);

  let s = (await page.evaluate(() => window.sfm.play.state()))!;
  expect(s.floorName).toBe('Ground floor');
  expect(s.z).toBe(0);
  expect(s.quads).toBeGreaterThan(1000);
  expect(s.rain).toBe(true);
  const look = await page.evaluate(() => window.sfm.play.sample());
  expect(look.coverage).toBeGreaterThan(0.6);
  await page.screenshot({ path: `${SHOTS}/01-start.png` });

  // Walk up the stairs to Floor 2 and back down again.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(8.5, 28.5, 0);
    window.sfm.play.face(0);
    return window.sfm.play.simulate({ forward: 1 }, 0.6);
  });
  expect(s.z).toBeGreaterThan(0);
  expect(s.z).toBeLessThan(10);
  await page.screenshot({ path: `${SHOTS}/02-on-the-stairs.png` });
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 1.6));
  expect(s.z).toBe(10);
  expect(s.floorName).toBe('Floor 2');
  await expect(page.getByTestId('play-floor')).toHaveText('Floor 2');
  s = await page.evaluate(() => {
    window.sfm.play.face(180);
    return window.sfm.play.simulate({ forward: 1 }, 2.5);
  });
  expect(s.z).toBe(0);
  expect(s.floorName).toBe('Ground floor');

  // The door to the courtyard blocks the way until it is opened.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(20.5, 19.5, 0);
    window.sfm.play.face(0);
    return window.sfm.play.simulate({ forward: 1 }, 1);
  });
  expect(s.x).toBeLessThan(22);
  await expect(page.getByText('Open the door')).toBeVisible();
  s = await page.evaluate(() => window.sfm.play.simulate({ use: true }, 1.2));
  expect(s.doors.find((d) => d.x === 22 && d.y === 19 && d.floor === 0)!.open).toBe(1);
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 1.2));
  expect(s.x).toBeGreaterThan(25);

  // Out in the courtyard: rain is falling.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(33.5, 24.5, 0);
    window.sfm.play.face(200, 0.15);
    return window.sfm.play.simulate({}, 0.5);
  });
  expect(s.rainDrops).toBeGreaterThan(300);
  await page.screenshot({ path: `${SHOTS}/03-courtyard-rain.png` });

  // The balcony upstairs looks down into the courtyard.
  await page.evaluate(() => {
    window.sfm.play.teleport(25.5, 14.5, 1);
    window.sfm.play.face(20, -0.35);
    window.sfm.play.simulate({}, 0.3);
  });
  await page.screenshot({ path: `${SHOTS}/04-balcony.png` });

  // Pause menu: rain off, visual styles, back to the editor.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-menu').getByText('Rain', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.play.state()!.rain)).toBe(false);
  for (const preset of ['dos', 'enhanced', 'hires'] as const) {
    await page.getByTestId(`play-preset-${preset}`).click();
    await page.getByTestId('play-resume').click();
    await page.evaluate(() => {
      window.sfm.play.teleport(33.5, 24.5, 0);
      window.sfm.play.face(200, 0.15);
      window.sfm.play.simulate({}, 0.2);
    });
    expect(await page.evaluate(() => window.sfm.play.state()!.preset)).toBe(preset);
    expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.6);
    await page.screenshot({ path: `${SHOTS}/05-style-${preset}.png` });
    await page.keyboard.press('Escape');
  }
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toBeHidden();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('refuses to play a map with no player start, and says why', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Empty');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await page.getByTestId('play-button').click();
  await expect(page.getByText('Not ready to play yet')).toBeVisible();
  await expect(page.getByTestId('notice-dialog').getByText(/There is no player start/)).toBeVisible();
  await expect(page.getByTestId('play-view')).toBeHidden();
});

test('shows a sprite standing on the upper floor', async ({ page }) => {
  await newCourtyardHouse(page, 'Sprites');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await startPlay(page);
  const before = await page.evaluate(() => {
    window.sfm.play.teleport(10.5, 15.5, 1);
    window.sfm.play.face(0);
    return window.sfm.play.sample().center;
  });
  const after = await page.evaluate(() => {
    window.sfm.play.addSprite(12.5, 15.5, 1);
    window.sfm.play.simulate({}, 0);
    return window.sfm.play.sample().center;
  });
  expect(after).not.toEqual(before);
  await page.screenshot({ path: `${SHOTS}/06-sprite.png` });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('plays with on-screen touch controls', async ({ page }) => {
    const errors = collectErrors(page);
    await newCourtyardHouse(page, 'Phone');
    await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'on'));
    await startPlay(page);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    const start = (await page.evaluate(() => window.sfm.play.state()))!;
    // Drag the stick upwards (forwards) on the left side for a moment.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
      });
    await touch('touchStart', 100, 700);
    await touch('touchMove', 100, 670);
    await touch('touchMove', 100, 630);
    await page.waitForTimeout(500);
    await touch('touchEnd', 100, 630);
    const moved = (await page.evaluate(() => window.sfm.play.state()))!;
    expect(Math.hypot(moved.x - start.x, moved.y - start.y)).toBeGreaterThan(0.3);
    await page.screenshot({ path: `${SHOTS}/07-phone.png` });
    await page.getByTestId('touch-pause').tap();
    await expect(page.getByTestId('play-menu')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/08-phone-menu.png` });
    expect(errors).toEqual([]);
  });
});

test('a 64-floor tower: build it, check it, climb it in the game', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Tower', 'empty');
    for (let i = 1; i < 64; i++) window.sfm.addFloor('top');
    for (let f = 0; f < 64; f++) {
      window.sfm.switchFloor(f);
      window.sfm.createRoom(0, 0, 16, 16);
      const row = f % 2 ? 10 : 4;
      if (f < 63) window.sfm.createStairs({ x: 3, y: row }, { x: 7, y: row }, { direction: 'next-floor', stepHeight: 2 });
    }
    window.sfm.switchFloor(0);
    window.sfm.placePlayerStart(10, 7, 0);
  });
  expect(await page.evaluate(() => window.sfm.floors().length)).toBe(64);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info'))).toEqual([]);
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await startPlay(page);

  // Walk up the last flight, from floor 63 to floor 64.
  let s = await page.evaluate(() => {
    window.sfm.play.teleport(2.5, 4.5, 62); // even floors have their stairs on row 4
    window.sfm.play.face(0);
    return window.sfm.play.simulate({ forward: 1 }, 2.2);
  });
  expect(s.floor).toBe(63);
  expect(s.floorName).toBe('Floor 64');
  // And from the very bottom, the first flight still works.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(2.5, 4.5, 0);
    window.sfm.play.face(0);
    return window.sfm.play.simulate({ forward: 1 }, 2.2);
  });
  expect(s.floor).toBe(1);

  // How long one picture takes with all 64 floors loaded (waiting for the graphics card each time).
  const timing = await page.evaluate(() => {
    window.sfm.play.teleport(10.5, 7.5, 40);
    window.sfm.play.face(200, 0.2);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      window.sfm.play.simulate({}, 1 / 60);
      window.sfm.play.sample();
    }
    return { ms: (performance.now() - t0) / 20, quads: window.sfm.play.state()!.quads };
  });
  console.log(`64-floor tower: ${timing.quads} quads, ${timing.ms.toFixed(1)} ms per frame (headless)`);
  expect(timing.ms).toBeLessThan(100);
  await page.screenshot({ path: `${SHOTS}/09-tower-floor-41.png` });
  expect(errors).toEqual([]);
});
