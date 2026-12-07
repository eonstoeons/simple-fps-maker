/**
 * critic5-rcw probes (not held-out tests): lamp light through floors via a lift shaft or a hole elsewhere in the room,
 * through closed doors, wall lamps, work lights of every size, and tall ceilings by day and night. Screenshots and JSON.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = '.agents/critic5-rcw/shots';
mkdirSync(SHOTS, { recursive: true });

async function home(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

async function start(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}
async function stop(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toHaveCount(0);
}

type View = { x: number; y: number; floor: number; angle: number; pitch: number };
async function bright(page: Page, v: View, shot?: string): Promise<number> {
  const b = await page.evaluate((v) => {
    const p = window.sfm.play;
    p.teleport(v.x, v.y, v.floor);
    p.face(v.angle, v.pitch);
    p.simulate({}, 0);
    return p.sample().brightness;
  }, v);
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}.png` });
  return Math.round(b * 1000) / 1000;
}

/**
 * Two storeys, the same 12 x 8 room on each (inside x 3..14, y 3..10); dark rooms. Variants join the storeys at the
 * far east end (x 13): none, a lift shaft (as in gauntlet-world's twoFloors), or a hole in the floor above.
 * The lamp (a size-2 work light, 10 cells of glow) is at the west end, 7 cells from the join.
 */
async function storeys(page: Page, join: 'none' | 'lift' | 'hole', lampOn: 0 | 1 | null): Promise<void> {
  await page.evaluate(
    async ([join, lampOn]) => {
      const sfm = window.sfm;
      await sfm.newProject(`Storeys ${join}`, 'empty');
      sfm.setEnvironment({ ambientLight: 0 });
      sfm.createRoom(2, 2, 14, 10);
      sfm.selectRoom(6, 6);
      sfm.setLight(10);
      if (join === 'lift') {
        sfm.select([{ x: 13, y: 6 }]);
        sfm.setHeights({ ceilingHeight: 16 });
        sfm.setLift([{ x: 13, y: 6 }], { to: 10, wait: 2 });
      }
      sfm.placePlayerStart(4, 4, 0);
      sfm.addFloor('top');
      sfm.createRoom(2, 2, 14, 10);
      sfm.selectRoom(6, 6);
      sfm.setLight(10);
      if (join === 'hole') {
        sfm.select([{ x: 13, y: 6 }]);
        if (!sfm.setTexture('floor', 'open')) throw new Error(JSON.stringify(sfm.lastError()));
      }
      if (lampOn === 1) sfm.placeThing(5, 6, 'decoration', { props: { art: 'deco_work_light', size: 2 } });
      sfm.switchFloor(0);
      if (lampOn === 0) sfm.placeThing(5, 6, 'decoration', { props: { art: 'deco_work_light', size: 2 } });
    },
    [join, lampOn] as const,
  );
}

test('L1 a lamp downstairs and a lift shaft or hole 7 cells away: is the floor right above the lamp lit through the slab?', async ({ page }) => {
  test.setTimeout(300_000);
  await home(page);
  const res: Record<string, Record<string, number>> = {};
  // Upstairs: looking down at the floor right above the lamp (from 3 cells south of it). Downstairs: looking up at the
  // ceiling right under an upstairs lamp. And the shaft itself.
  const upAbove: View = { x: 5.5, y: 9.5, floor: 1, angle: 270, pitch: -0.75 };
  const downBelow: View = { x: 5.5, y: 9.5, floor: 0, angle: 270, pitch: 0.75 };
  for (const join of ['none', 'lift', 'hole'] as const) {
    for (const lamp of [null, 0, 1] as const) {
      await storeys(page, join, lamp);
      await start(page);
      const key = `${join} lamp ${lamp === null ? 'none' : lamp === 0 ? 'downstairs' : 'upstairs'}`;
      res[key] = {
        upAbove: await bright(page, upAbove, lamp === 0 && join !== 'none' ? `light-L1-${join}-lamp-down-view-up` : lamp === 0 ? 'light-L1-none-lamp-down-view-up' : undefined),
        downBelow: await bright(page, downBelow, lamp === 1 ? `light-L1-${join}-lamp-up-view-down` : undefined),
      };
      await stop(page);
    }
  }
  console.log('L1', JSON.stringify(res, null, 0));
});

test('L2 a lamp beside a closed door: does the room behind the door light up?', async ({ page }) => {
  test.setTimeout(180_000);
  await home(page);
  const res: Record<string, number> = {};
  for (const lamp of [false, true]) {
    for (const door of [false, true]) {
      await page.evaluate(
        async ([lamp, door]) => {
          const sfm = window.sfm;
          await sfm.newProject('Door light', 'empty');
          sfm.setEnvironment({ ambientLight: 0 });
          sfm.createRoom(2, 2, 8, 8);
          sfm.createRoom(9, 2, 8, 8);
          for (const x of [5, 12]) {
            sfm.selectRoom(x, 5);
            sfm.setLight(10);
          }
          if (door) {
            sfm.paint([{ x: 9, y: 5 }], 'floor');
            if (!sfm.placeDoor(9, 5)) throw new Error(JSON.stringify(sfm.lastError()));
          }
          sfm.placePlayerStart(4, 4, 0);
          if (lamp) sfm.placeThing(8, 5, 'decoration', { props: { art: 'deco_work_light' } });
        },
        [lamp, door] as const,
      );
      await start(page);
      res[`lamp ${lamp} door ${door}`] = await bright(page, { x: 12.5, y: 5.5, floor: 0, angle: 180, pitch: -0.25 }, lamp ? `light-L2-door-${door}-from-room-B` : undefined);
      const st = await page.evaluate(() => window.sfm.play.state()!.doors?.map((d: { open?: number }) => d.open) ?? null);
      res[`doors ${lamp} ${door}`] = JSON.stringify(st) as never;
      await stop(page);
    }
  }
  console.log('L2', JSON.stringify(res));
});

test('L3 wall and ceiling lamps on a wall shared by two rooms, and work lights 0.5 to 3 in rooms 12 and 16 high under a storey', async ({ page }) => {
  test.setTimeout(300_000);
  await home(page);
  const res: Record<string, unknown> = {};
  for (const art of ['wall_torch', 'floodlight_wall', 'fluorescent_ceiling', 'chandelier']) {
    for (const lamp of [false, true]) {
      const placed = await page.evaluate(
        async ([art, lamp]) => {
          const sfm = window.sfm;
          await sfm.newProject('Wall lamp', 'empty');
          sfm.setEnvironment({ ambientLight: 0 });
          sfm.createRoom(2, 2, 8, 8);
          sfm.createRoom(9, 2, 8, 8);
          for (const x of [5, 12]) {
            sfm.selectRoom(x, 5);
            sfm.setLight(10);
          }
          sfm.placePlayerStart(4, 4, 0);
          if (!lamp) return null;
          const id = sfm.placeThing(8, 5, 'decoration', { props: { art } });
          return id ? sfm.things().find((t) => t.id === id) ?? id : sfm.lastError();
        },
        [art, lamp] as const,
      );
      await start(page);
      const own = await bright(page, { x: 5.5, y: 5.5, floor: 0, angle: 0, pitch: -0.2 }, lamp ? `light-L3-${art}-own` : undefined);
      const behind = await bright(page, { x: 12.5, y: 5.5, floor: 0, angle: 180, pitch: -0.1 }, lamp ? `light-L3-${art}-behind` : undefined);
      res[`${art} ${lamp}`] = { own, behind, placed: lamp ? placed : undefined };
      await stop(page);
    }
  }
  // Work lights of sizes 0.5 … 3 in a room 12 or 16 high, with a storey above at 20; and the room behind the wall.
  for (const height of [12, 16]) {
    for (const size of [0, 0.5, 1.5, 2.5, 3]) {
      await page.evaluate(
        async ([height, size]) => {
          const sfm = window.sfm;
          await sfm.newProject('Sizes', 'empty');
          sfm.setEnvironment({ ambientLight: 0 });
          sfm.createRoom(2, 2, 8, 8, { roomHeight: height });
          sfm.createRoom(9, 2, 8, 8, { roomHeight: height });
          for (const x of [5, 12]) {
            sfm.selectRoom(x, 5);
            sfm.setLight(10);
          }
          sfm.placePlayerStart(4, 4, 0);
          sfm.addFloor('top');
          sfm.addFloor('top');
          sfm.switchFloor(2);
          sfm.createRoom(2, 2, 8, 8);
          sfm.selectRoom(5, 5);
          sfm.setLight(10);
          sfm.switchFloor(0);
          if (size) sfm.placeThing(6, 5, 'decoration', { props: { art: 'deco_work_light', size } });
        },
        [height, size] as const,
      );
      const floors = await page.evaluate(() => window.sfm.floors().map((f) => f.elevation));
      await start(page);
      const own = await bright(page, { x: 4.5, y: 5.5, floor: 0, angle: 180, pitch: -0.6 }, size === 2.5 ? `light-L3-size${size}-h${height}-own` : undefined);
      const behind = await bright(page, { x: 12.5, y: 5.5, floor: 0, angle: 180, pitch: -0.1 });
      const above = await bright(page, { x: 6.5, y: 8.5, floor: 2, angle: 270, pitch: -0.9 }, size === 2.5 ? `light-L3-size${size}-h${height}-above` : undefined);
      res[`work ${size} h${height}`] = { own, behind, above, floors };
      await stop(page);
    }
  }
  console.log('L3', JSON.stringify(res));
});

/** The mean colour of a small box in the middle of the screen. */
async function middle(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 0);
    const c = document.querySelector('[data-testid=play-canvas]') as HTMLCanvasElement;
    const gl = c.getContext('webgl2')!;
    const W = Math.round(c.width * 0.08);
    const H = Math.round(c.height * 0.08);
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(Math.round((c.width - W) / 2), Math.round((c.height - H) / 2), W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const s = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) s[k] += px[i + k];
    return s.map((v) => Math.round(v / (px.length / 4)));
  });
}

test('L4 tall rooms (8, 16, 24, 32, 40) by night, by day and at sunset: the ceiling is its own plaster, not sky', async ({ page }) => {
  test.setTimeout(300_000);
  await home(page);
  const HEIGHTS = [8, 16, 24, 32, 40];
  const PITCH = 1.15;
  const res: Record<string, number[][]> = {};
  for (const sky of ['night', 'sunny', 'sunset', 'overcast']) {
    const okSky = await page.evaluate(
      async ([sky, heights]) => {
        const sfm = window.sfm;
        await sfm.newProject(`Tall ${sky}`, 'empty');
        try {
          sfm.setEnvironment({ sky: sky as never, fogDensity: 0 });
        } catch (e) {
          return String(e);
        }
        heights.forEach((h, i) => {
          sfm.createRoom(1 + i * 10, 1, 9, 9, { ceiling: 'ceil_plaster', roomHeight: h });
          sfm.selectRoom(5 + i * 10, 5);
          sfm.setLight(70);
        });
        sfm.placePlayerStart(4, 4, 0);
        return 'ok';
      },
      [sky, HEIGHTS] as const,
    );
    if (okSky !== 'ok') {
      res[sky] = [[-1]];
      continue;
    }
    await start(page);
    const out: number[][] = [];
    for (const [i, h] of HEIGHTS.entries()) {
      const x = 1 + i * 10 + 4.5 - (h - 5) / 8 / Math.tan(PITCH);
      await page.evaluate(
        ([x, p]) => {
          window.sfm.play.teleport(x, 5.5);
          window.sfm.play.face(0, p);
        },
        [x, PITCH] as const,
      );
      out.push(await middle(page));
      if (sky === 'night' || sky === 'sunny') await page.screenshot({ path: `${SHOTS}/light-L4-${sky}-h${h}-ceiling.png` });
    }
    res[sky] = out;
    await stop(page);
  }
  console.log('L4', JSON.stringify(res));
});
