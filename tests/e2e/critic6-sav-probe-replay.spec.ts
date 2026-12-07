/**
 * Critic 6 (saving) probes for SAV-3 round 6: the owner's own steps made while an AI request waits are re-run on the
 * version from before the request when it fails. What if a step depends on what the AI did? Each prints what it saw.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells } from './helpers';

const SHOTS = '.agents/critic6-sav/shots';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** Cells as letters (w wall, f floor, . empty), one string per row. */
const grid = (page: Page, x0: number, y0: number, x1: number, y1: number) =>
  page.evaluate(
    ({ x0, y0, x1, y1 }) => {
      const out: string[] = [];
      for (let y = y0; y <= y1; y++) {
        let s = '';
        for (let x = x0; x <= x1; x++) {
          const k = window.sfm.getCell(x, y)?.kind ?? '?';
          s += k === 'empty' ? '.' : k[0];
        }
        out.push(s);
      }
      return out;
    },
    { x0, y0, x1, y1 },
  );

/** Floor textures of one row of cells (a letter per texture: the order they are first met in `keys`). */
const floors = (page: Page, y: number, x0: number, x1: number) =>
  page.evaluate(
    ({ y, x0, x1 }) => {
      const out: string[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = window.sfm.getCell(x, y) as { kind: string; floor?: string } | null;
        out.push(c?.kind === 'floor' ? (c.floor ?? '?') : c?.kind === 'wall' ? '#wall' : '.');
      }
      return out;
    },
    { y, x0, x1 },
  );

/** An AI request: `first` runs at once, then it waits until finish(ok), then `then` runs; it throws when ok is false. */
async function request(page: Page, first: string, then = ''): Promise<void> {
  await page.evaluate(
    ({ first, then }) => {
      const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
      const run = (code: string) => new Function('sfm', code)(window.sfm);
      w.done = window.sfm
        .batch('AI: request', async () => {
          run(first);
          const ok = await new Promise<boolean>((r) => (w.finish = r));
          run(then);
          if (!ok) throw new Error('the AI got something wrong');
          return 'ok';
        })
        .catch((e: Error) => `error: ${e.message}`);
    },
    { first, then },
  );
}
const finish = async (page: Page, ok: boolean) => {
  await page.evaluate((ok) => (window as unknown as { finish: (ok: boolean) => void }).finish(ok), ok);
  return page.evaluate(() => (window as unknown as { done: Promise<string> }).done);
};
const toasts = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));

async function clickAt(page: Page, x: number, y: number): Promise<void> {
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
}

test('R1. owner Fill floor inside the part of their room the AI did not retexture; the AI fails: the other part keeps its own floor', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const tex = await page.evaluate(async () => {
    await window.sfm.newProject('Fill', 'empty');
    const fl = window.sfm.textures({ surface: 'floor' }).map((t) => t.id);
    const orig = window.sfm.getProject()!.settings ? fl[0] : fl[0];
    // The owner's room (default floor) and a small swatch room with another floor, made and saved before.
    window.sfm.createRoom(2, 2, 20, 8);
    window.sfm.createRoom(2, 12, 5, 5, { floor: fl[5] });
    await window.sfm.save();
    return { swatch: fl[5], ai: fl[9], orig, base: (window.sfm.getCell(5, 5) as { floor: string }).floor };
  });
  const before = await floors(page, 5, 2, 21);
  // The AI repaints the right half of the owner's room, then waits.
  await request(page, `sfm.paint(Array.from({ length: 8 }, (_, i) => ({ x: 13 + i, y: 3 })).concat(Array.from({ length: 6 * 8 }, (_, i) => ({ x: 13 + (i % 8), y: 4 + Math.floor(i / 8) }))), 'floor', '${tex.ai}')`);
  const withAi = await floors(page, 5, 2, 21);
  // The owner picks the swatch's floor and fills the left part of their room.
  await page.evaluate(() => window.sfm.setTool('pick'));
  await clickAt(page, 4, 14);
  await page.evaluate(() => window.sfm.setTool('fill'));
  await clickAt(page, 5, 5);
  const ownerDid = await floors(page, 5, 2, 21);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await floors(page, 5, 2, 21);
  await page.screenshot({ path: `${SHOTS}/r1-fill-after-failed-request.png` });
  console.log(JSON.stringify({ tex, said, before, withAi, ownerDid, after, toasts: await toasts(page) }, null, 1));
  // What the owner did: the left part (x 3..12) has the swatch floor; the right part (x 13..20) is as it was before the request.
  const want = before.map((t, i) => (i >= 1 && i <= 10 ? tex.swatch : t));
  expect(after).toEqual(want);
  expect(errors).toEqual([]);
});

test('R2. the AI adds a map (the editor shows it); the owner draws a room on it; the AI fails: where is the owner’s room?', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('AI map', 'empty');
    await window.sfm.save();
    window.sfm.setTool('room');
  });
  await request(page, `sfm.addMap('empty', 'Map from the AI')`);
  const shown = await page.evaluate(() => ({ maps: window.sfm.getProject()!.levels.map((l) => l.name), on: window.sfm.getLevel()!.name }));
  await dragCells(page, [4, 4], [12, 10]);
  const drawn = await grid(page, 3, 3, 13, 11);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    maps: window.sfm.getProject()!.levels.map((l) => l.name),
    on: window.sfm.getLevel()!.name,
    walls: window.sfm.getProject()!.levels.map((l) => l.floors[0].cells.filter((c) => c.kind !== 'empty').length),
    undo: window.sfm.history().undo,
  }));
  const t = await toasts(page);
  await page.screenshot({ path: `${SHOTS}/r2-owner-room-on-ai-map.png` });
  console.log(JSON.stringify({ shown, drawn, said, after, toasts: t }, null, 1));
  const kept = after.walls.some((n) => n > 0);
  const told = t.some((x) => /lost|not kept|taken back with it|map/i.test(x ?? '') && !/Your own changes made meanwhile are kept\.$/.test(x ?? ''));
  expect(kept || told, 'the owner’s room is still somewhere, or the owner is told plainly it went with the AI’s map').toBe(true);
  expect(errors).toEqual([]);
});

test('R3. the AI fails while the owner is in the middle of a paint stroke: every cell the stroke painted stays, and Ctrl+Z never brings the AI’s room back', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Stroke', 'empty');
    window.sfm.createRoom(2, 2, 20, 8);
    await window.sfm.save();
    window.sfm.setTool('wall');
  });
  const start = await grid(page, 2, 2, 21, 9);
  await request(page, 'sfm.createRoom(2, 14, 6, 6)');
  // The owner paints walls along row 5, from x 4 to x 18, failing the AI half way.
  const a = await cellPoint(page, 4, 5);
  const m = await cellPoint(page, 10, 5);
  const b = await cellPoint(page, 18, 5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(m.x, m.y, { steps: 8 });
  const half = await grid(page, 2, 2, 21, 9);
  const said = await finish(page, false);
  await page.waitForTimeout(200);
  const mid = await grid(page, 2, 2, 21, 9);
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await grid(page, 2, 2, 21, 9);
  const aiRoom = async () => page.evaluate(() => window.sfm.getCell(2, 14)?.kind);
  const seen: { key: string; ai: string | undefined; row: string }[] = [{ key: 'after', ai: await aiRoom(), row: after[3] }];
  for (const k of ['Control+z', 'Control+y']) {
    await page.keyboard.press(k);
    seen.push({ key: k, ai: await aiRoom(), row: (await grid(page, 2, 2, 21, 9))[3] });
  }
  await page.screenshot({ path: `${SHOTS}/r3-stroke-across-failure.png` });
  console.log(JSON.stringify({ start, half, said, mid, after, seen, toasts: await toasts(page) }, null, 1));
  expect(after[3], 'row 5: walls painted from x 4 to x 18').toBe(`wf${'w'.repeat(15)}ffw`);
  expect(seen.map((s) => s.ai), 'the failed request’s room never comes back').toEqual(['empty', 'empty', 'empty']);
  expect(errors).toEqual([]);
});

test('R4. a batch inside the AI request fails while the owner’s room overlaps the inner batch’s room: the owner’s room is whole', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Alone', 'empty');
    window.sfm.setTool('room');
  });
  await dragCells(page, [6, 4], [13, 9]);
  const alone = await grid(page, 1, 3, 15, 10);
  await page.evaluate(async () => {
    await window.sfm.newProject('Nested', 'empty');
    window.sfm.setTool('room');
    const w = window as unknown as { go: () => void; finish: (ok: boolean) => void; done: Promise<string> };
    w.done = window.sfm
      .batch('AI: outer', async (s) => {
        try {
          await s.batch('AI: inner', async (s2) => {
            s2.createRoom(2, 3, 8, 6);
            await new Promise<void>((r) => (w.go = r));
            throw new Error('inner step failed');
          });
        } catch {
          /* the AI goes on */
        }
        const ok = await new Promise<boolean>((r) => (w.finish = r));
        if (!ok) throw new Error('outer failed');
        return 'ok';
      })
      .catch((e: Error) => `error: ${e.message}`);
  });
  await dragCells(page, [6, 4], [13, 9]);
  const both = await grid(page, 1, 3, 15, 10);
  await page.evaluate(() => (window as unknown as { go: () => void }).go());
  await page.waitForTimeout(300);
  const afterInner = await grid(page, 1, 3, 15, 10);
  const said = await finish(page, true);
  await page.waitForTimeout(300);
  const afterOuter = await grid(page, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/r4-nested-failure-owner-room.png` });
  console.log(JSON.stringify({ alone, both, afterInner, said, afterOuter, toasts: await toasts(page), history: await page.evaluate(() => window.sfm.history()) }, null, 1));
  expect(afterInner, 'after the inner batch failed: the owner’s room as drawn alone').toEqual(alone);
  expect(afterOuter, 'after the request ended').toEqual(alone);
  expect(errors).toEqual([]);
});

test('R6. the AI erases the owner’s room A, then waits; the owner resets room B’s textures (Properties, Reset to default); the AI fails: room A is back', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const tex = await page.evaluate(async () => {
    await window.sfm.newProject('Reset', 'empty');
    const fl = window.sfm.textures({ surface: 'floor' }).map((t) => t.id);
    window.sfm.createRoom(2, 2, 8, 8);
    window.sfm.createRoom(14, 2, 8, 8, { floor: fl[5] });
    await window.sfm.save();
    return fl[5];
  });
  const mine = await grid(page, 1, 1, 22, 10);
  const cells: string[] = [];
  for (let y = 2; y <= 9; y++) for (let x = 2; x <= 9; x++) cells.push(`{x:${x},y:${y}}`);
  await request(page, `sfm.paint([${cells.join(',')}], 'erase')`);
  const withAi = await grid(page, 1, 1, 22, 10);
  await page.evaluate(() => window.sfm.setTool('select'));
  const p = await cellPoint(page, 17, 5);
  await page.mouse.dblclick(p.x, p.y);
  await page.getByTestId('prop-reset-textures').click();
  await page.waitForTimeout(200);
  const ownerDid = await floors(page, 5, 14, 21);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 1, 22, 10);
  const t = await toasts(page);
  await page.screenshot({ path: `${SHOTS}/r6-reset-textures-then-fail.png` });
  console.log(JSON.stringify({ tex, mine, withAi, ownerDid, said, after, toasts: t }, null, 1));
  expect(after.map((r) => r.slice(0, 11)), 'room A, which only the failed request had erased').toEqual(mine.map((r) => r.slice(0, 11)));
  expect(errors).toEqual([]);
});

test('R7. the AI draws a room, then waits; the owner cuts a window in their own room (Window tool); the AI fails: is the AI’s room gone?', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Window', 'empty');
    window.sfm.createRoom(2, 2, 8, 8);
    await window.sfm.save();
  });
  await request(page, 'sfm.createRoom(14, 2, 8, 8)');
  await page.evaluate(() => window.sfm.setTool('window'));
  await clickAt(page, 5, 2);
  await page.waitForTimeout(200);
  const ownerDid = await page.evaluate(() => JSON.stringify(window.sfm.getCell(5, 2)));
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 1, 22, 10);
  const t = await toasts(page);
  console.log(JSON.stringify({ ownerDid, said, after, window: await page.evaluate(() => JSON.stringify(window.sfm.getCell(5, 2))), toasts: t }, null, 1));
  expect(after.map((r) => r.slice(13)), 'the failed request’s room').toEqual(after.map((r) => '.'.repeat(r.length - 13)));
  expect(errors).toEqual([]);
});

test('R8. the owner draws a furnished room (Room tool, a style) over the waiting AI room; the AI fails: the owner’s room is whole as drawn alone', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const style = async () => {
    await page.evaluate(() => window.sfm.setTool('room'));
    const sel = page.getByTestId('opt-room-style');
    const value = await sel.evaluate((s: HTMLSelectElement) => [...s.options].find((o) => /storage/i.test(o.value))?.value ?? s.options[5].value);
    await sel.selectOption(value);
    return value;
  };
  await page.evaluate(async () => {
    await window.sfm.newProject('Alone', 'empty');
  });
  const used = await style();
  await dragCells(page, [6, 4], [13, 9]);
  const alone = await grid(page, 1, 3, 15, 10);
  await page.evaluate(async () => {
    await window.sfm.newProject('Furnished', 'empty');
  });
  await style();
  await request(page, 'sfm.createRoom(2, 3, 8, 6)');
  await dragCells(page, [6, 4], [13, 9]);
  const both = await grid(page, 1, 3, 15, 10);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/r8-furnished-room-after-failed-request.png` });
  console.log(JSON.stringify({ used, alone, both, said, after, toasts: await toasts(page) }, null, 1));
  expect(after).toEqual(alone);
  expect(errors).toEqual([]);
});

test('R5. the AI draws a room over the owner’s room; the owner erases the AI’s room (select, Delete); the AI fails: the owner’s room is as it was', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Erase', 'empty');
    window.sfm.createRoom(2, 3, 10, 8);
    await window.sfm.save();
  });
  const mine = await grid(page, 1, 2, 22, 12);
  await request(page, 'sfm.createRoom(8, 5, 12, 6)');
  const withAi = await grid(page, 1, 2, 22, 12);
  // The owner selects the AI's room area (Select tool drag) and presses Delete.
  await page.evaluate(() => window.sfm.setTool('select'));
  await dragCells(page, [8, 5], [19, 10]);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  const ownerDid = await grid(page, 1, 2, 22, 12);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 2, 22, 12);
  await page.screenshot({ path: `${SHOTS}/r5-erase-ai-room-then-fail.png` });
  console.log(JSON.stringify({ mine, withAi, ownerDid, said, after, toasts: await toasts(page) }, null, 1));
  expect(errors).toEqual([]);
});
