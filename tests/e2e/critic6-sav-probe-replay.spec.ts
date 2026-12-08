/**
 * Critic 6 (saving) probes for SAV-3 round 6: the owner's own steps made while an AI request waits are re-run on the
 * version from before the request when it fails. What if a step depends on what the AI did? Each prints what it saw.
 * Since 2026-12-07 the owner chose to pause editing during AI batches: each step is now refused with a note instead.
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

// The owner chose to pause editing during AI batches, 2026-12-07: each owner step tried while the request waits
// is refused with a short note; when the request fails, nothing of it stays and nothing of the owner's is lost.
const held = (page: Page) => expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();

test('R1. owner Fill floor while the AI waits: refused with a note; the AI fails: the room’s floor is as before', async ({ page }) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  const tex = await page.evaluate(async () => {
    await window.sfm.newProject('Fill', 'empty');
    const fl = window.sfm.textures({ surface: 'floor' }).map((t) => t.id);
    window.sfm.createRoom(2, 2, 20, 8);
    window.sfm.createRoom(2, 12, 5, 5, { floor: fl[5] });
    await window.sfm.save();
    return { swatch: fl[5], ai: fl[9] };
  });
  const before = await floors(page, 5, 2, 21);
  await request(page, `sfm.paint(Array.from({ length: 6 * 8 }, (_, i) => ({ x: 13 + (i % 8), y: 3 + Math.floor(i / 8) })), 'floor', '${tex.ai}')`);
  const withAi = await floors(page, 5, 2, 21);
  await page.evaluate(() => window.sfm.setTool('pick'));
  await clickAt(page, 4, 14);
  await page.evaluate(() => window.sfm.setTool('fill'));
  await clickAt(page, 5, 5);
  await held(page);
  const ownerDid = await floors(page, 5, 2, 21);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await floors(page, 5, 2, 21);
  await page.screenshot({ path: `${SHOTS}/r1-fill-after-failed-request.png` });
  console.log(JSON.stringify({ tex, said, before, withAi, ownerDid, after, toasts: await toasts(page) }, null, 1));
  expect(ownerDid, 'the fill waited').toEqual(withAi);
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

test('R2. the AI adds a map (the editor shows it); the owner tries to draw a room on it: refused with a note; the AI fails: its map is gone, the project as saved', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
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
  await held(page);
  const drawn = await grid(page, 3, 3, 13, 11);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    maps: window.sfm.getProject()!.levels.map((l) => l.name),
    walls: window.sfm.getProject()!.levels.map((l) => l.floors[0].cells.filter((c) => c.kind !== 'empty').length),
    dirty: window.sfm.isDirty(),
  }));
  const t = await toasts(page);
  await page.screenshot({ path: `${SHOTS}/r2-owner-room-on-ai-map.png` });
  console.log(JSON.stringify({ shown, drawn, said, after, toasts: t }, null, 1));
  expect(drawn.join(''), 'nothing drawn while it ran').not.toMatch(/[wf]/);
  expect(after).toEqual({ maps: [after.maps[0]], walls: [0], dirty: false });
  expect(errors).toEqual([]);
});

test('R3. the AI fails while the owner tries a paint stroke: the stroke waits (a note), Ctrl+Z and Ctrl+Y never bring the AI’s room back', async ({ page }) => {
  // owner chose to pause editing during AI batches, 2026-12-07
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
  const a = await cellPoint(page, 4, 5);
  const m = await cellPoint(page, 10, 5);
  const b = await cellPoint(page, 18, 5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(m.x, m.y, { steps: 8 });
  await held(page);
  const said = await finish(page, false);
  await page.waitForTimeout(200);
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
  console.log(JSON.stringify({ start, said, after, seen, toasts: await toasts(page) }, null, 1));
  expect(after, 'the room as saved').toEqual(start);
  expect(seen.map((s) => s.ai), 'the failed request’s room never comes back').toEqual(['empty', 'empty', 'empty']);
  expect(errors).toEqual([]);
});

test('R4. a batch inside the AI request fails while the owner tries to draw a room over its room: refused with a note; nothing of either is left', async ({ page }) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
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
  await held(page);
  const both = await grid(page, 1, 3, 15, 10);
  await page.evaluate(() => (window as unknown as { go: () => void }).go());
  await page.waitForTimeout(300);
  const afterInner = await grid(page, 1, 3, 15, 10);
  const said = await finish(page, true);
  await page.waitForTimeout(300);
  const afterOuter = await grid(page, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/r4-nested-failure-owner-room.png` });
  console.log(JSON.stringify({ both, afterInner, said, afterOuter, toasts: await toasts(page), history: await page.evaluate(() => window.sfm.history()) }, null, 1));
  expect(both.join(''), 'the inner batch’s room while it ran').toContain('w');
  expect(both.map((r) => r.slice(9)).join(''), 'nothing of the owner’s room right of it (x 10..15): it waited').not.toMatch(/[wf]/);
  expect(afterInner.join(''), 'after the inner batch failed').not.toMatch(/[wf]/);
  expect(afterOuter.join(''), 'after the request ended').not.toMatch(/[wf]/);
  expect(errors).toEqual([]);
});

test('R6. the AI erases the owner’s room A, then waits; the owner tries to reset room B’s textures: refused with a note; the AI fails: room A is back', async ({ page }) => {
  // owner chose to pause editing during AI batches, 2026-12-07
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
  await held(page);
  const ownerDid = await floors(page, 5, 14, 21);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 1, 22, 10);
  const t = await toasts(page);
  await page.screenshot({ path: `${SHOTS}/r6-reset-textures-then-fail.png` });
  console.log(JSON.stringify({ tex, mine, withAi, ownerDid, said, after, toasts: t }, null, 1));
  expect(after, 'both rooms as before the request').toEqual(mine);
  expect(ownerDid.slice(1, 7), 'room B’s floor as it was').toEqual(Array(6).fill(tex));
  expect(errors).toEqual([]);
});

test('R7. the AI draws a room, then waits; the owner tries to cut a window in their own room (Window tool); the AI fails: its room is gone, the owner’s as saved', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Window', 'empty');
    window.sfm.createRoom(2, 2, 8, 8);
    await window.sfm.save();
  });
  const mine = await grid(page, 1, 1, 22, 10);
  await request(page, 'sfm.createRoom(14, 2, 8, 8)');
  await page.evaluate(() => window.sfm.setTool('window'));
  await clickAt(page, 5, 2);
  await page.waitForTimeout(200);
  // (A window does not fit on that wall: the tool says so before any change, so no "still working" note here.)
  const ownerDid = await page.evaluate(() => JSON.stringify(window.sfm.getCell(5, 2)));
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 1, 22, 10);
  const t = await toasts(page);
  console.log(JSON.stringify({ ownerDid, said, after, window: await page.evaluate(() => JSON.stringify(window.sfm.getCell(5, 2))), toasts: t }, null, 1));
  expect(after).toEqual(mine);
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(errors).toEqual([]);
});

test('R8. the owner tries to draw a furnished room (Room tool, a style) over the waiting AI room: refused with a note; the AI fails: nothing of it; drawn after, the room is whole as drawn alone', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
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
  await held(page);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 3, 15, 10);
  await dragCells(page, [6, 4], [13, 9]);
  const drawn = await grid(page, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/r8-furnished-room-after-failed-request.png` });
  console.log(JSON.stringify({ used, alone, said, after, drawn, toasts: await toasts(page) }, null, 1));
  expect(after.join(''), 'nothing of the request').not.toMatch(/[wf]/);
  expect(drawn).toEqual(alone);
  expect(errors).toEqual([]);
});

test('R5. the AI draws a room over the owner’s room; the owner tries to erase the AI’s room (select, Delete): refused with a note; the AI fails: the owner’s room is as it was', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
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
  await page.evaluate(() => window.sfm.setTool('select'));
  await dragCells(page, [8, 5], [19, 10]);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  await held(page);
  const ownerDid = await grid(page, 1, 2, 22, 12);
  const said = await finish(page, false);
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 2, 22, 12);
  await page.screenshot({ path: `${SHOTS}/r5-erase-ai-room-then-fail.png` });
  console.log(JSON.stringify({ mine, withAi, ownerDid, said, after, toasts: await toasts(page) }, null, 1));
  expect(ownerDid, 'the delete waited').toEqual(withAi);
  expect(after).toEqual(mine);
  expect(errors).toEqual([]);
});
