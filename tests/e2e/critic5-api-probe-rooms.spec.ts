/**
 * Critic 5 (API) probe for API-41 and API-42.
 * API-41: what the owner picked through the right-click menu stays what they act on, also when the
 * menu opens a dialog (Restyle this room…), and the Replace dialog's "This map".
 * API-42: one meaning of "a room" for double-click, the menu's Select this room, Restyle and Reset
 * (editor), and sfm.selectRoom / applyRoomStyle / resetRoomTextures (API), on odd shapes.
 */
import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { cellPoint } from './helpers';

test.use({ actionTimeout: 10_000 });

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('R1 "Restyle this room…" from the right-click menu restyles that room even if a script selects another meanwhile', async ({ page }) => {
  await open(page, 'R1');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(20, 2, 12, 10);
    sfm.setTool('select');
  });
  const was = await page.evaluate(() => window.sfm.getCell(25, 6)!.floor);
  const p = await cellPoint(page, 6, 6);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Restyle this room/ }).click();
  await expect(page.getByTestId('restyle-dialog')).toBeVisible();
  const script = await page.evaluate(() => {
    try {
      const n = window.sfm.selectRoom(25, 6);
      return { n, code: window.sfm.lastError()?.code ?? null };
    } catch (e) {
      return { n: null, code: String(e) };
    }
  });
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-go').click();
  const r = await page.evaluate(() => ({ a: window.sfm.getCell(6, 6)!.floor, b: window.sfm.getCell(25, 6)!.floor }));
  fs.writeFileSync('.agents/critic5-api/probe-rooms-r1.json', JSON.stringify({ script, r }, null, 1));
  await page.screenshot({ path: '.agents/critic5-api/shots/r1-restyle-after-script-select.png' });
  expect(r.b, 'room B, which the owner never picked, keeps its floor').toBe(was);
  expect(r.a, 'the room the owner right-clicked got the lab floor').not.toBe(was);
});

test('R2 the Replace dialog replaces on the map it was opened on, even if a script switches map meanwhile', async ({ page }) => {
  await open(page, 'R2');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    const first = sfm.getProject()!.levels[0].id;
    const second = sfm.addMap('empty', 'Second');
    sfm.createRoom(2, 2, 12, 10);
    sfm.switchMap(first);
    return { first, second, was: sfm.getCell(6, 6)!.floor };
  });
  // Open the dialog the way the owner does: the command palette entry for it.
  await page.getByTestId('open-commands').click();
  await page.getByTestId('command-input').fill('Replace a texture everywhere');
  await page.getByTestId('command-item').filter({ hasText: 'Replace a texture everywhere' }).first().click();
  await expect(page.getByTestId('replace-texture-dialog')).toBeVisible();
  const from = await page.getByTestId('replace-texture-from').inputValue();
  if (!(await page.getByTestId('replace-texture-go').isEnabled())) {
    // The brush floor is the same as the one to replace: pick any other in the picker.
    await page.getByTestId('replace-texture-to').click();
    await page.locator('[role=option][data-testid^="tex-option-floor_"]').nth(2).click();
  }
  const script = await page.evaluate((id) => {
    try {
      return { ok: window.sfm.switchMap(id), code: window.sfm.lastError()?.code ?? null };
    } catch (e) {
      return { ok: null, code: String(e) };
    }
  }, ids.second);
  await page.getByTestId('replace-texture-go').click();
  const r = await page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    const floor = (id: string) => {
      const f = p.levels.find((l) => l.id === id)!.floors[0];
      return f.cells[6 * f.width + 6]?.floor;
    };
    return { first: floor(ids.first), second: floor(ids.second) };
  }, ids);
  fs.writeFileSync('.agents/critic5-api/probe-rooms-r2.json', JSON.stringify({ script, r, from, was: ids.was }, null, 1));
  expect(r.first, 'the map the owner had open when they opened the dialog got the new floor').not.toBe(ids.was);
  expect(r.second, 'the map the script switched to keeps its floor').toBe(ids.was);
});

/** Shapes for API-42: each builds one map; `at` are cells to ask about. */
const SHAPES = String.raw`
window.__roomShapes = {
  lShape: (s) => { s.createRoom(2, 2, 14, 12); const c = []; for (let y = 3; y <= 7; y++) for (let x = 9; x <= 14; x++) c.push({ x, y }); s.paint(c, 'wall'); return [{ x: 4, y: 4 }, { x: 12, y: 11 }]; },
  uShape: (s) => { s.createRoom(2, 2, 16, 12); const c = []; for (let y = 3; y <= 9; y++) for (let x = 7; x <= 11; x++) c.push({ x, y }); s.paint(c, 'wall'); return [{ x: 4, y: 4 }, { x: 15, y: 4 }, { x: 9, y: 11 }]; },
  ringRoom: (s) => { s.createRoom(2, 2, 14, 12); const c = []; for (let y = 6; y <= 9; y++) for (let x = 6; x <= 11; x++) c.push({ x, y }); s.paint(c, 'wall'); return [{ x: 3, y: 3 }, { x: 13, y: 12 }]; },
  connected: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 5 }, { x: 21, y: 5 }); return [{ x: 4, y: 4 }, { x: 15, y: 5 }, { x: 25, y: 5 }, { x: 11, y: 5 }]; },
  connected2: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(20, 2, 10, 8); s.connect({ x: 10, y: 5 }, { x: 21, y: 5 }, { width: 2 }); return [{ x: 4, y: 4 }, { x: 15, y: 5 }, { x: 25, y: 5 }]; },
  gap3: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(11, 2, 10, 8); s.paint([{ x: 11, y: 4 }, { x: 11, y: 5 }, { x: 11, y: 6 }], 'floor'); return [{ x: 4, y: 4 }, { x: 16, y: 6 }]; },
  gap2: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(11, 2, 10, 8); s.paint([{ x: 11, y: 4 }, { x: 11, y: 5 }], 'floor'); return [{ x: 4, y: 4 }, { x: 11, y: 4 }, { x: 16, y: 6 }]; },
  pillars: (s) => { s.createRoom(2, 2, 14, 12); s.paint([{ x: 4, y: 4 }, { x: 8, y: 7 }, { x: 13, y: 11 }, { x: 4, y: 11 }], 'wall'); return [{ x: 3, y: 3 }, { x: 14, y: 12 }, { x: 3, y: 12 }]; },
  niche: (s) => { s.createRoom(2, 2, 12, 10); s.paint([{ x: 13, y: 5 }], 'floor'); s.paint([{ x: 14, y: 4 }, { x: 14, y: 5 }, { x: 14, y: 6 }, { x: 13, y: 4 }, { x: 13, y: 6 }], 'wall'); return [{ x: 5, y: 5 }, { x: 13, y: 5 }]; },
  smallRoom: (s) => { s.createRoom(2, 2, 4, 6); return [{ x: 3, y: 3 }]; },
  diagonalTouch: (s) => { s.createRoom(2, 2, 8, 8); s.createRoom(9, 9, 8, 8); s.paint([{ x: 9, y: 9 }], 'floor'); return [{ x: 4, y: 4 }, { x: 12, y: 12 }, { x: 9, y: 9 }]; },
  stairsInside: (s) => { s.createRoom(2, 2, 14, 12); s.createStairs({ x: 5, y: 10 }, { x: 9, y: 10 }); return [{ x: 4, y: 4 }, { x: 7, y: 10 }]; },
  door: (s) => { s.createRoom(2, 2, 10, 8); s.createRoom(11, 2, 10, 8); s.paint([{ x: 11, y: 5 }], 'floor'); s.placeDoor(11, 5); return [{ x: 4, y: 4 }, { x: 11, y: 5 }, { x: 16, y: 6 }]; },
};
`;

test('R3 one meaning of "a room": double-click, Select this room, Restyle and Reset in the editor, and the API', async ({ page }) => {
  test.setTimeout(1_200_000);
  await open(page, 'R3');
  await page.addScriptTag({ content: SHAPES });
  const names = await page.evaluate(() => Object.keys((window as unknown as { __roomShapes: object }).__roomShapes));
  const out: Record<string, unknown> = {};
  const diffs: unknown[] = [];
  for (const name of names) {
    const at = await page.evaluate(async (name) => {
      const sfm = window.sfm;
      await sfm.newProject('R3 ' + name, 'empty');
      const at = (window as unknown as { __roomShapes: Record<string, (s: typeof sfm) => { x: number; y: number }[]> }).__roomShapes[name](sfm);
      sfm.setTool('select');
      return at;
    }, name);
    for (const c of at) {
      // What changed, by each way: the cells whose floor or light changed.
      const W = await page.evaluate(() => window.sfm.getLevel()!.floors[0].width);
      const base = await page.evaluate(() => window.sfm.history().undo.length);
      const snap = () => page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.map((c) => c.floor + c.light));
      const tileAll = () =>
        page.evaluate(() => {
          const f = window.sfm.getLevel()!.floors[0];
          window.sfm.select(f.cells.flatMap((cc, i) => (cc.kind === 'floor' && !cc.door ? [{ x: i % f.width, y: Math.floor(i / f.width) }] : [])));
          window.sfm.setTexture('floor', 'floor_tile');
          window.sfm.select([]);
        });
      const changedBy = async (how: string): Promise<string> => {
        if (how === 'api reset' || how === 'menu Reset') await tileAll();
        await page.evaluate(() => window.sfm.select([]));
        const before = await snap();
        if (how === 'api selectRoom') {
          await page.evaluate((c) => window.sfm.selectRoom(c.x, c.y), c);
          await page.evaluate(() => window.sfm.setLight(3));
        } else if (how === 'api applyRoomStyle') await page.evaluate((c) => window.sfm.applyRoomStyle(c, { light: 3 }), c);
        else if (how === 'api reset') await page.evaluate((c) => window.sfm.resetRoomTextures(c, { surfaces: ['floor'] }), c);
        else if (how === 'double-click') {
          const p = await cellPoint(page, c.x, c.y);
          await page.mouse.dblclick(p.x, p.y);
          await page.evaluate(() => window.sfm.setLight(3));
        } else {
          const p = await cellPoint(page, c.x, c.y);
          await page.mouse.click(p.x, p.y, { button: 'right' });
          const item = page.getByRole('menuitem', {
            name: how === 'menu Select this room' ? /Select this room/ : how === 'menu Reset' ? /Reset this room/ : /Restyle this room/,
          });
          if (!(await item.count())) {
            await page.keyboard.press('Escape');
            await page.evaluate((b) => {
              while (window.sfm.history().undo.length > b) window.sfm.undo();
            }, base);
            return 'no such menu item';
          }
          await item.click();
          if (how === 'menu Select this room') await page.evaluate(() => window.sfm.setLight(3));
          if (how === 'menu Restyle') {
            await page.getByTestId('restyle-style').selectOption('lab');
            for (const part of ['ceiling', 'wall'])
              if (await page.getByTestId(`restyle-${part}`).isChecked()) await page.getByTestId(`restyle-${part}`).uncheck({ force: true });
            await page.getByTestId('restyle-go').click();
          }
        }
        const after = await snap();
        const cells: number[] = [];
        for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) cells.push(i);
        await page.evaluate((b) => {
          while (window.sfm.history().undo.length > b) window.sfm.undo();
        }, base);
        return cells.map((i) => `${i % W},${Math.floor(i / W)}`).join(' ');
      };
      const ways = ['api selectRoom', 'api applyRoomStyle', 'api reset', 'double-click', 'menu Select this room', 'menu Reset', 'menu Restyle'];
      const got: Record<string, string> = {};
      for (const w of ways) got[w] = await changedBy(w);
      const ref = got['api applyRoomStyle'];
      const count = (s: string) => (s ? s.split(' ').length : 0);
      out[`${name} @${c.x},${c.y}`] = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, count(v)]));
      for (const [k, v] of Object.entries(got)) if (v !== ref && v !== 'no such menu item') diffs.push({ shape: name, at: c, way: k, n: count(v), ref: count(ref), cells: v, refCells: ref });
      fs.writeFileSync('.agents/critic5-api/probe-rooms-r3.json', JSON.stringify({ out, diffs }, null, 1));
    }
  }
  fs.writeFileSync('.agents/critic5-api/probe-rooms-r3.json', JSON.stringify({ out, diffs }, null, 1));
  expect(diffs).toEqual([]);
});
