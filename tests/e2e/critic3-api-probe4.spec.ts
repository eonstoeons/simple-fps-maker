/**
 * Critic 3 (API) probes, part 4: how long addArt blocks the page at its limits, and bad input.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('P12 addArt: blocking time at 1024, 2048 and 4096, and odd input', async ({ page }) => {
  test.setTimeout(300_000);
  await open(page, 'P12');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const out: Record<string, unknown> = {};
    const measure = async (name: string, f: () => Promise<unknown>) => {
      let worst = 0;
      let last = performance.now();
      const beat = setInterval(() => {
        const now = performance.now();
        worst = Math.max(worst, now - last);
        last = now;
      }, 10);
      const t0 = performance.now();
      let res: unknown;
      try {
        const v = await f();
        res = typeof v === 'string' ? 'id' : v;
      } catch (e) {
        res = `threw ${(e as Error).message.slice(0, 140)}`;
      }
      const total = performance.now() - t0;
      worst = Math.max(worst, performance.now() - last);
      clearInterval(beat);
      out[name] = { res, totalMs: Math.round(total), longestFreezeMs: Math.round(worst), code: sfm.lastError()?.code ?? null };
    };
    for (const n of [1024, 2048, 4096]) {
      const row = Array(n).fill('#7a6a5a');
      // varied colours: every pixel its own colour string (worst case for the colour cache)
      await measure(`plain ${n}`, () => sfm.addArt(`Plain ${n}`, 'texture', Array(n).fill(row)));
    }
    {
      const n = 2048;
      const rows = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => `#${((x * 7 + y * 13) & 0xffffff).toString(16).padStart(6, '0')}`));
      await measure('varied 2048', () => sfm.addArt('Varied', 'texture', rows));
    }
    await measure('name 100k letters', () => sfm.addArt('N'.repeat(100_000), 'texture', [['#ffffff']]));
    await measure('name number', () => sfm.addArt(5 as never, 'texture', [['#ffffff']]));
    await measure('name blank', () => sfm.addArt('   ', 'sprite', [['#ffffff']]));
    await measure('kind bad', () => sfm.addArt('x', 'sky' as never, [['#ffffff']]));
    await measure('category on sprite', () => sfm.addArt('x', 'sprite', [['#ffffff']], 'floor'));
    await measure('category bad', () => sfm.addArt('x', 'texture', [['#ffffff']], 'roof' as never));
    await measure('rows string', () => sfm.addArt('x', 'texture', 'abc' as never));
    await measure('rows typed array rows', () => sfm.addArt('x', 'texture', [new Uint8Array(1) as never]));
    await measure('colour rgb()', () => sfm.addArt('x', 'texture', [['rgb(1,2,3)']]));
    await measure('colour named', () => sfm.addArt('x', 'texture', [['red']]));
    await measure('colour #abcd', () => sfm.addArt('x', 'texture', [['#abcd']]));
    await measure('rows object', () => sfm.addArt('x', 'texture', { length: 2, 0: ['#fff', '#fff'], 1: ['#fff', '#fff'] } as never));
    await measure('4097 rows of nothing', () => sfm.addArt('x', 'texture', new Array(4097)));
    out.art = sfm.art().map((a) => `${a.kind} ${a.name.length > 30 ? a.name.length + ' letters' : a.name} ${a.width}`);
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
});
