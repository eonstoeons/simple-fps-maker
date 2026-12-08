/** DEVQA diagnostic (temporary): how the rich project's first map numbers its two checkpoints by path, and why. */
import { test } from '@playwright/test';
import { newProject } from './helpers';
import { buildRich } from './qa-save-helpers';

test('DEVQA diag: rich map checkpoint order', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await newProject(page, 'DQA Rich', 'starter-room');
  const rich = await buildRich(page);
  await page.waitForTimeout(1500);
  const out = await page.evaluate((c1) => {
    const sfm = window.sfm;
    const l = sfm.getProject()!.levels.find((q) => q.id === c1)!;
    const f = l.floors[0];
    const rows: string[] = [];
    for (let y = 16; y <= 30; y++) {
      let r = `${String(y).padStart(2)} `;
      for (let x = 15; x <= 32; x++) {
        const c = f.cells[y * l.width + x];
        const t = f.things.find((q) => Math.floor(q.x) === x && Math.floor(q.y) === y && q.type !== 'decoration');
        r += t
          ? t.type === 'checkpoint'
            ? String(t.props.order)
            : t.type === 'exit'
              ? 'E'
              : t.type.startsWith('start')
                ? 'S'
                : 't'
          : c.kind !== 'floor'
            ? '#'
            : typeof c.stairs === 'number'
              ? '/'
              : '.';
      }
      rows.push(r);
    }
    const start = (l as unknown as { playerStart?: unknown }).playerStart ?? f.things.filter((t) => t.type.startsWith('start')).map((t) => [t.x, t.y]);
    return {
      cps: f.things.filter((t) => t.type === 'checkpoint').map((t) => ({ id: t.id, x: t.x, y: t.y, order: t.props.order })),
      start,
      numbers: (l as unknown as { checkpointNumbers?: string }).checkpointNumbers ?? null,
      check: (sfm as unknown as { checkCheckpoints: (id: string) => unknown }).checkCheckpoints(c1),
      map: rows,
    };
  }, rich.maps.c1);
  console.log(`[DQA] rich c1 cps ${JSON.stringify(out.cps)} start ${JSON.stringify(out.start)} numbers ${out.numbers}`);
  console.log(`[DQA] rich c1 check ${JSON.stringify(out.check).slice(0, 2500)}`);
  console.log(`[DQA] rich c1 map (x 15..32)\n${out.map.join('\n')}`);
});
