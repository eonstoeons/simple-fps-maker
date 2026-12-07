/**
 * Critic 5 (API) probe for API-38: every template's rooms restyled with every room style's furniture.
 * Judged by the critic's walker (single-floor maps) and the checker's exit and key problems.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'node:fs';

const src = fs.readFileSync('tests/e2e/critic5-api-probe-furniture.spec.ts', 'utf8');
const REACH = src.slice(src.indexOf('String.raw`') + 11, src.indexOf('`;'));

test('P5 every template, every style with furniture, rooms one by one and all at once', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.addScriptTag({ content: REACH });
  const templates = await page.evaluate(() => window.sfm.templates().map((t) => t.id).filter((id) => id !== 'empty'));
  const all: unknown[] = [];
  for (const tpl of templates) {
    const r = await page.evaluate(async (tpl) => {
      const sfm = window.sfm;
      const w = window as never as { __reach: (o?: object) => { exit: boolean | null; keys: Record<string, boolean> } };
      await sfm.newProject('P5 ' + tpl, tpl as never);
      const lv = sfm.getLevel()!;
      const floors = lv.floors.length;
      const f = lv.floors[0];
      // One cell per room: grid samples, kept when the room is new (by its restyle cell count and first wall).
      const cells: { x: number; y: number }[] = [];
      const seen = new Set<string>();
      for (let y = 1; y < f.height - 1; y += 2)
        for (let x = 1; x < f.width - 1; x += 2) {
          const c = f.cells[y * f.width + x];
          if (c.kind !== 'floor' || c.door || c.window || c.floor === 'open') continue;
          sfm.selectRoom(x, y);
          const look = sfm.applyRoomStyle('selection', { light: 1 });
          if (!look) continue;
          const key = String(look.cells) + ':' + JSON.stringify(sfm.getCell(x, y)!.light);
          sfm.undo();
          // the room's identity: the cells applyRoomStyle changed, counted; plus a probe of membership
          const sig = `${look.cells}`;
          let same = false;
          for (const p of cells) {
            sfm.selectRoom(p.x, p.y);
            const before = sfm.getCell(x, y)!.light;
            const l2 = sfm.applyRoomStyle('selection', { light: before === 7 ? 8 : 7 });
            const inSame = sfm.getCell(x, y)!.light !== before;
            if (l2) sfm.undo();
            if (inSame) { same = true; break; }
          }
          if (!same) cells.push({ x, y });
          seen.add(key + sig);
        }
      const probIds = () => sfm.problems().map((p) => p.id.split(':')[0]).filter((x) => /exit|unreach|key/.test(x)).sort();
      const base = { walk: floors === 1 ? w.__reach() : null, checker: probIds() };
      const presets = sfm.roomPresets().map((p) => p.id);
      const fails: unknown[] = [];
      let runs = 0;
      for (const id of presets)
        for (const mode of ['each', 'all'] as const) {
          runs++;
          let added = 0;
          if (mode === 'all') added = sfm.applyRoomStyle(cells, id, { furniture: true })?.furniture ?? 0;
          else for (const c of cells) added += sfm.applyRoomStyle(c, id, { furniture: true })?.furniture ?? 0;
          const walk = floors === 1 ? w.__reach() : null;
          const checker = probIds();
          const walkBad = walk && base.walk && (walk.exit === false && base.walk.exit !== false || Object.entries(walk.keys).some(([k, v]) => !v && base.walk!.keys[k]));
          const checkerNew = checker.filter((x) => !base.checker.includes(x));
          if (walkBad || checkerNew.length) fails.push({ id, mode, added, walk, checkerNew });
          for (let k = 0; k < (mode === 'all' ? 1 : cells.length); k++) sfm.undo();
        }
      return { tpl, floors, rooms: cells, base, runs, fails };
    }, tpl);
    all.push(r);
  }
  fs.writeFileSync('.agents/critic5-api/probe-templates.json', JSON.stringify(all, null, 1));
  const fails = all.flatMap((r) => (r as { fails: unknown[] }).fails);
  expect(fails).toEqual([]);
});
