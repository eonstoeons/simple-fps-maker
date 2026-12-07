/** critic5-rcw probe: very tall rooms (32 … 64 steps): is the ceiling there, by day and night? */
import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const SHOTS = '.agents/critic5-rcw/shots';
mkdirSync(SHOTS, { recursive: true });

test('T1 rooms 32, 36, 39, 40, 41, 48 and 64 high: the cell kept, and what is overhead in game', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const H = [32, 36, 39, 40, 41, 48, 64];
  const cells = await page.evaluate(async (H) => {
    const sfm = window.sfm;
    await sfm.newProject('Tall rooms', 'empty');
    sfm.setEnvironment({ sky: 'sunny', fogDensity: 0 });
    const out: unknown[] = [];
    H.forEach((h, i) => {
      const ok = sfm.createRoom(1 + i * 10, 1, 9, 9, { ceiling: 'ceil_plaster', roomHeight: h });
      sfm.selectRoom(5 + i * 10, 5);
      sfm.setLight(70);
      const lv = sfm.getProject()!.levels[0] as unknown as { width: number; floors?: { cells: unknown[] }[]; cells?: unknown[] };
      const cellsArr = (lv.floors?.[0]?.cells ?? lv.cells) as Record<string, unknown>[] | undefined;
      const c = cellsArr?.[5 * lv.width + 5 + i * 10];
      out.push({ h, ok: !!ok, err: ok ? null : sfm.lastError(), cell: c ? { ceilingHeight: c.ceilingHeight, ceiling: c.ceiling, floorHeight: c.floorHeight } : null });
    });
    sfm.placePlayerStart(4, 4, 0);
    return { out, problems: sfm.problems().slice(0, 5) };
  }, H);
  console.log('T1 cells', JSON.stringify(cells));
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const seen: unknown[] = [];
  for (const [i, h] of H.entries()) {
    const r = await page.evaluate(
      ([x, i]) => {
        const p = window.sfm.play;
        p.teleport(x, 5.5);
        p.face(0, 1.2);
        const up = p.sample();
        p.face(0, 0);
        const ahead = p.sample();
        return { up: up.center, ahead: ahead.center, z: p.state()!.z, x: p.state()!.x, i };
      },
      [5.5 + i * 10, i] as const,
    );
    await page.evaluate(() => window.sfm.play.face(0, 1.2));
    await page.evaluate(() => window.sfm.play.simulate({}, 0));
    await page.screenshot({ path: `${SHOTS}/tall-h${h}-up.png` });
    seen.push({ h, ...r });
  }
  console.log('T1 seen', JSON.stringify(seen));
});
