/**
 * Critic 5 (API) probe: buildLevel with room presets: which plans block, does the checker say so, and does the game agree.
 * Superseded: its 49 "silent" cases were the walker's mistake (it did not let the player wade out of a water pit);
 * after that fix P3 in critic5-api-probe-furniture.spec.ts finds 0 silent cases. Kept for the record.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'node:fs';

const src = fs.readFileSync('tests/e2e/critic5-api-probe-furniture.spec.ts', 'utf8');
const REACH = src.slice(src.indexOf('String.raw`') + 11, src.indexOf('`;'));

test('P3b silent buildLevel blockages, checked against the game', async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(() => window.sfm.newProject('P3b', 'empty'));
  await page.addScriptTag({ content: REACH });
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const w = window as never as { __reach: (o?: object) => { exit: boolean; keys: Record<string, boolean> } };
    const presets = sfm.roomPresets().map((p) => p.id);
    const plans = [
      (p: string) => ({ rooms: [{ id: 'a', x: 2, y: 2, w: 10, h: 8, preset: p }, { id: 'b', x: 16, y: 7, w: 10, h: 10, preset: p }, { id: 'c', x: 30, y: 14, w: 9, h: 9, preset: p }], links: [{ from: 'a', to: 'b', key: 'red' }, { from: 'b', to: 'c', door: true }], start: 'a', exit: 'c' }),
      (p: string) => ({ rooms: [{ id: 'a', x: 2, y: 2, w: 9, h: 9, preset: p }, { id: 'b', x: 10, y: 2, w: 12, h: 6, preset: p }, { id: 'c', x: 26, y: 12, w: 8, h: 8, preset: p }], links: [{ from: 'a', to: 'b', width: 3 }, { from: 'b', to: 'c', key: 'blue', width: 2 }], start: 'a', exit: 'c' }),
      (p: string) => ({ rooms: [{ id: 'a', x: 10, y: 2, w: 8, h: 7, preset: p }, { id: 'b', x: 12, y: 12, w: 5, h: 5, preset: p }, { id: 'c', x: 22, y: 13, w: 10, h: 8, preset: p }], links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', key: 'yellow' }], start: 'a', exit: 'c' }),
    ];
    const silent: { id: string; pi: number; noBodies: boolean; deco15: boolean; deco10: boolean; game: number | null; solid: string[] }[] = [];
    for (const id of presets)
      for (const [pi, plan] of plans.entries()) {
        sfm.buildLevel({ ...plan(id), name: 'P', width: 48, height: 32 } as never, { replace: true });
        const now = w.__reach();
        const blocked = now.exit === false || Object.values(now.keys).some((v) => !v);
        if (!blocked || sfm.problems().some((p) => /^(exit|unreach|key)/.test(p.id))) continue;
        const nb = w.__reach({ noBodies: true });
        const d10 = w.__reach({ decoSize: 1.0 });
        silent.push({
          id,
          pi,
          noBodies: nb.exit === true,
          deco15: false,
          deco10: d10.exit === true && Object.values(d10.keys).every(Boolean),
          game: null,
          solid: sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'decoration' && t.props.solid === true).map((t) => `${String(t.props.art)}@${t.x},${t.y}`),
        });
      }
    // The game's own judgement for the first few: enemy-map distance from the exit to the player.
    for (const s of silent.slice(0, 12)) {
      sfm.buildLevel({ ...plans[s.pi](s.id), name: 'P', width: 48, height: 32 } as never, { replace: true });
      const exit = sfm.things().find((t) => t.type === 'exit')!;
      await sfm.play.start();
      sfm.play.holdTime(true);
      sfm.play.simulate({}, 0.05);
      s.game = sfm.play.navDistance(exit.x, exit.y);
      sfm.play.stop();
    }
    return silent;
  });
  fs.writeFileSync('.agents/critic5-api/probe-build.json', JSON.stringify(r, null, 1));
  expect(r).toEqual([]);
});
