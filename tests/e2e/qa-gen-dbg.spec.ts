import { expect, test } from '@playwright/test';
test.use({ actionTimeout: 30_000 });
test(`dbg team row`, async ({ page }) => {
  test.setTimeout(200_000);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('dbg', 'empty'));
  await page.evaluate(() => window.sfm.generateMap({ mode: 'team', code: 'VMPG-QSD2' }));
  const rows = await page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    const W = f.width;
    const out: string[] = [`W ${W} H ${f.height}`];
    for (let y = 0; y < 12; y++) {
      let row = '';
      for (let x = 8; x < 32; x++) {
        const c = f.cells[y * W + x];
        const th = f.things.find((t) => Math.floor(t.x) === x && Math.floor(t.y) === y);
        row += (c.kind !== 'floor' ? ' ##' : c.window ? ' WW' : c.water ? ' ~~' : `${c.stairs ? 's' : c.door ? 'D' : ' '}${String(c.floorHeight).padStart(2)}`) + (th ? th.type.replace('start_', '').slice(0, 1) : ' ');
      }
      out.push(String(y).padStart(2) + row);
    }
    return out;
  });
  console.log(rows.join('\n'));
});
