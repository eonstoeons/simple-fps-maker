import { expect, test } from '@playwright/test';
test.use({ actionTimeout: 30_000 });
for (const run of [2])
test(`dbg horde stuck enemies ${run}`, async ({ page }) => {
  test.setTimeout(200_000);
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('dbg', 'empty'));
  await page.evaluate(() => window.sfm.generateMap({ mode: 'horde', code: '8HQN-RYD2' }));
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  expect(await page.evaluate(() => window.sfm.play.testMultiplayer({ mode: 'horde', bots: 2 }))).toBe(true);
  await page.getByTestId('mp-start-bots').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const info = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    type E = { id: string; type: string; x: number; y: number; z?: number; health: number; mode?: string };
    const hist = new Map<string, { x: number; y: number; t: number }[]>();
    const waves: number[] = [];
    for (let t = 0; t < 150; t += 5) {
      p.setCondition(300, 200);
      p.simulate({ turn: 0.3, fire: true }, 5);
      const s = p.state()! as unknown as { enemies: E[] };
      for (const e of s.enemies.filter((e) => e.health > 0)) {
        const h = hist.get(e.id) ?? [];
        h.push({ x: e.x, y: e.y, t });
        hist.set(e.id, h);
      }
      waves.push(p.match()!.status!.wave);
    }
    const s = p.state()! as unknown as { enemies: E[] };
    const stuck = s.enemies
      .filter((e) => e.health > 0)
      .map((e) => {
        const h = hist.get(e.id)!;
        const old = h.find((q) => q.t <= h.at(-1)!.t - 30);
        return { id: e.id, type: e.type, x: e.x.toFixed(2), y: e.y.toFixed(2), z: e.z, mode: e.mode, moved30: old ? Math.hypot(old.x - e.x, old.y - e.y).toFixed(2) : 'n/a', nav: p.navDistance(e.x, e.y, e.z ?? 0), alive: h.length * 5 };
      });
    // Moved to the middle of their cell: do they walk now?
    const before = stuck.map((q) => ({ ...q }));
    for (const q of stuck) p.moveEnemy(q.id, Math.floor(Number(q.x)) + 0.5, Math.floor(Number(q.y)) + 0.5);
    p.simulate({}, 10);
    const after = (p.state()! as unknown as { enemies: E[] }).enemies.filter((e) => stuck.some((q) => q.id === e.id)).map((e) => ({ id: e.id, x: e.x.toFixed(2), y: e.y.toFixed(2), health: e.health }));
    return { waves: waves.join(','), before, after };
  });
  console.log(run, JSON.stringify(info));
  await page.evaluate(() => window.sfm.play.stop());
});
