/**
 * Props from the library (prop packs) in the Decorations tab and in play: each
 * mount (standing, flat on a wall, flat on the floor, hanging from the ceiling),
 * the five views of a prop seen from around it, big (two-tile) props, solid
 * props, lights that flicker or stay steady, and the map check for a wall prop
 * with no wall. Uses the tiny test pack in tests/fixtures/packs.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { clickCell, collectErrors, openTab, problemIds } from './helpers';
import { useTestPacks } from './packs';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/prop-shots';
mkdirSync(SHOTS, { recursive: true });

type State = NonNullable<Awaited<ReturnType<typeof window.sfm.play.state>>>;

const sim = (page: Page, seconds: number, controls: Record<string, unknown> = {}) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);
const view = (page: Page, x: number, y: number, angle: number, pitch = 0) =>
  page.evaluate(
    ([x, y, a, p]) => {
      window.sfm.play.teleport(x, y);
      window.sfm.play.face(a, p);
      return window.sfm.play.simulate({}, 0.05);
    },
    [x, y, angle, pitch] as const,
  );
const propOf = (s: State, art: string) => s.props.find((p) => p.art === art)!;
/** Just the middle of the game view, where the prop is. */
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, clip: { x: 500, y: 220, width: 600, height: 460 } });

test.beforeEach(async ({ page }) => {
  await useTestPacks(page);
});

test('props in the Decorations tab: grouped, searched, placed and set up', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Prop Tab', 'empty');
    window.sfm.createRoom(2, 2, 20, 12);
    window.sfm.placePlayerStart(4, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'decorations');
  // The built-in decorations stay; the library's props follow under their groups.
  await expect(page.getByTestId('deco-builtin-grid')).toBeVisible();
  await expect(page.getByTestId('prop-group-test-boxes').locator('h3')).toContainText('Test boxes');
  await expect(page.getByTestId('prop-group-test-lights')).toContainText('Test hanging lamp');
  const crate = page.getByTestId('deco-fx_crate');
  await crate.scrollIntoViewIfNeeded();
  await expect(crate.locator('img')).toHaveAttribute('data-loaded', 'yes');
  await page.screenshot({ path: `${SHOTS}/01-decorations-tab.png` });
  await page.getByTestId('deco-search').fill('numbered');
  await expect(page.getByTestId('deco-fx_crate')).toBeVisible();
  await expect(page.getByTestId('deco-fx_rug')).toHaveCount(0);
  await page.getByTestId('deco-search').fill('ceiling');
  await expect(page.getByTestId('deco-fx_lamp')).toBeVisible();
  await expect(page.getByTestId('deco-fx_crate')).toHaveCount(0);
  await page.getByTestId('deco-search').fill('');

  // Place the crate: solid (it stands in the way), and drawn on the map.
  await page.getByTestId('deco-fx_crate').click();
  await clickCell(page, 12, 8);
  const placed = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'decoration')!);
  expect(placed.props).toEqual({ art: 'fx_crate', solid: true });
  await page.keyboard.press('v');
  await clickCell(page, 12, 8);
  await expect(page.getByTestId('prop-libprop')).toBeVisible();
  await expect(page.getByTestId('prop-deco-summary')).toContainText('stands on the floor, and looks different from each side');
  await page.getByTestId('prop-deco-art').selectOption('fx_torch');
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'decoration')!.props.art)).toBe('fx_torch');
  await page.screenshot({ path: `${SHOTS}/02-prop-properties.png` });
  expect(errors).toEqual([]);
});

test('each mount and the five views in play, big and solid props, and lights', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // One room, inside x 3…30, y 3…14, three walls high.
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Props', 'empty');
    sfm.createRoom(2, 2, 30, 14, { roomHeight: 24 });
    sfm.placePlayerStart(4, 8, 0);
    return {
      crate: sfm.placeThing(10, 8, 'decoration', { angle: 180, props: { art: 'fx_crate' } }),
      poster: sfm.placeThing(3, 4, 'decoration', { angle: 180, props: { art: 'fx_poster' } }),
      rug: sfm.placeThing(20, 8, 'decoration', { angle: 270, props: { art: 'fx_rug' } }),
      lamp: sfm.placeThing(16, 12, 'decoration', { props: { art: 'fx_lamp' } }),
      statue: sfm.placeThing(26, 5, 'decoration', { props: { art: 'fx_statue' } }),
      torch: sfm.placeThing(26, 12, 'decoration', { props: { art: 'fx_torch' } }),
      lost: sfm.placeThing(16, 5, 'decoration', { props: { art: 'fx_poster' } }),
    };
  });
  expect(Object.values(ids).every(Boolean)).toBe(true);
  // A wall prop out in the open is flagged on the map.
  expect(await problemIds(page)).toContain('prop-off-wall');
  await page.screenshot({ path: `${SHOTS}/10-props-on-the-map.png` });

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  let s = await sim(page, 0.1);
  expect(s.props.length).toBe(7);
  expect(s.props.every((p) => p.loaded)).toBe(true);
  expect(propOf(s, 'fx_poster').onWall).toBe(true);
  expect(s.props.find((p) => p.id === ids.lost)!.onWall).toBe(false);

  // The crate from five sides: the front (view 0), front-side, side, back-side and back (view 4).
  // It faces west (180°); the player stands 2.5 cells out and looks at it.
  for (let k = 0; k <= 4; k++) {
    const a = ((180 + 45 * k) * Math.PI) / 180;
    s = await view(page, 10.5 + Math.cos(a) * 2.5, 8.5 + Math.sin(a) * 2.5, 45 * k);
    expect(propOf(s, 'fx_crate').texture).toBe(`prop/fx_crate/v${k}`);
    expect(propOf(s, 'fx_crate').flip).toBe(false);
    await shot(page, `11-crate-view-${k}`);
  }
  // From the other side, views 1 to 3 are mirrored.
  {
    const a = ((180 - 90) * Math.PI) / 180;
    s = await view(page, 10.5 + Math.cos(a) * 2.5, 8.5 + Math.sin(a) * 2.5, 270);
    expect(propOf(s, 'fx_crate').texture).toBe('prop/fx_crate/v2');
    expect(propOf(s, 'fx_crate').flip).toBe(true);
  }

  // Flat on the west wall, facing into the room.
  s = await view(page, 6.5, 4.5, 180);
  await shot(page, '12-wall-poster');
  // Flat on the floor; its arrow points north (the way it faces), away from a player south of it looking north and down.
  s = await view(page, 20.5, 10.6, 270, -0.45);
  await shot(page, '13-floor-rug');
  // Hanging from the ceiling, lit and flickering.
  s = await view(page, 13.2, 12.5, 0, 0.35);
  await shot(page, '14-ceiling-lamp');
  const flick: number[] = [];
  for (let i = 0; i < 12; i++) flick.push(propOf(await sim(page, 0.07), 'fx_lamp').light);
  expect(Math.max(...flick) - Math.min(...flick)).toBeGreaterThan(0.05);
  expect(Math.min(...flick)).toBeGreaterThan(0.5);
  // A steady light does not flicker.
  const steady: number[] = [];
  for (let i = 0; i < 6; i++) steady.push(propOf(await sim(page, 0.07), 'fx_torch').light);
  expect(new Set(steady).size).toBe(1);
  // A big (two-tile) statue, two cells tall, and the torch.
  s = await view(page, 20.5, 8.5, 4);
  await page.screenshot({ path: `${SHOTS}/15-big-statue-and-torch.png` });
  // Solid: walking into the statue stops the player.
  await view(page, 23.5, 5.5, 0);
  s = await sim(page, 2, { forward: 1 });
  expect(s.x).toBeGreaterThan(25);
  expect(s.x).toBeLessThan(26);
  // The poster that has no wall stands up instead.
  s = await view(page, 16.5, 8.5, 270);
  await shot(page, '16-poster-without-a-wall');
  expect(errors).toEqual([]);
});
