/** Critic 3 (API) probe: how long the room calls take with long lists of rooms. */
import { expect, test } from '@playwright/test';

test('P13 room lists: time per size', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(() => window.sfm.newProject('P13', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.createRoom(1, 1, 44, 44));
  const out: Record<string, string> = {};
  for (const [name, n, code] of [
    ['style', 100, `sfm.applyRoomStyle(list, 'lab')`],
    ['style', 1000, `sfm.applyRoomStyle(list, 'office')`],
    ['style', 4000, `sfm.applyRoomStyle(list, 'lab')`],
    ['replace', 1000, `sfm.replaceTexture('floor_lab', 'floor_grate', { rooms: list })`],
    ['reset', 1000, `sfm.resetRoomTextures(list)`],
    ['furniture', 200, `sfm.applyRoomStyle(list, 'office', { furniture: true })`],
  ] as const) {
    const t0 = Date.now();
    const res = await Promise.race([
      page.evaluate(
        ([n, code]) => {
          const sfm = window.sfm;
          const list = Array.from({ length: n as number }, () => ({ x: 5, y: 5 }));
          const t = performance.now();
          const v = new Function('sfm', 'list', `return ${code}`)(sfm, list);
          return `${Math.round(performance.now() - t)} ms in page: ${JSON.stringify(v).slice(0, 100)}`;
        },
        [n, code] as const,
      ),
      new Promise<string>((r) => setTimeout(() => r('still running after 40 s'), 40_000)),
    ]);
    out[`${name} ${n}`] = `${res} (wall ${Date.now() - t0} ms)`;
    console.log(`${name} ${n}: ${out[`${name} ${n}`]}`);
    if (res.startsWith('still')) break;
  }
  console.log(JSON.stringify(out, null, 1));
});
