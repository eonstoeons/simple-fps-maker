/**
 * Critic 6 (saving, SAV-3 round 6, SAV-34, SAV-35): held-out tests the builders never saw. Each says what SHOULD
 * happen for the owner; a failure is a bug. The rule: no work the owner did is ever lost or changed without a plain
 * message, and nothing a failed AI request did stays or lands in another project. Screenshots: .agents/critic6-sav/shots.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';
import { cellPoint, collectErrors, dragCells, openTab } from './helpers';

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

/** The floor texture of each cell of row y (walls '#wall', empty '.'). */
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
const toasts = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? ''));

async function clickAt(page: Page, x: number, y: number): Promise<void> {
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
}

async function secondTab(context: BrowserContext, id: string): Promise<Page> {
  const other = await context.newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!window.sfm);
  await other.evaluate((id) => window.sfm.openProject(id), id);
  await expect(other.getByTestId('editor')).toBeVisible();
  return other;
}

async function copies(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (id) =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const q = r.result.transaction('autosave').objectStore('autosave').getAllKeys();
          q.onsuccess = () => {
            r.result.close();
            resolve((q.result as string[]).filter((k) => k === id || k.startsWith(`${id}~`)).length);
          };
        };
      }),
    id,
  );
}

/** What browser storage holds for project `id`: the kinds of some cells of its first map. */
const storedCells = (page: Page, id: string, cells: [number, number][]) =>
  page.evaluate(
    ({ id, cells }) =>
      new Promise<string[]>((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const g = r.result.transaction('data').objectStore('data').get(id);
          g.onsuccess = () => {
            r.result.close();
            const f = (g.result.project as { levels: { floors: { width: number; cells: { kind: string }[] }[] }[] }).levels[0].floors[0];
            resolve(cells.map(([x, y]) => f.cells[y * f.width + x].kind));
          };
        };
      }),
    { id, cells },
  );

// ------------------------------------------------------------------ SAV-3: the owner's steps re-run on the version from before

// The owner chose to pause editing during AI batches, 2026-12-07: while a request runs, the owner's changes
// are refused with a short note (not queued); a request that fails is taken back cleanly. Tests 1 to 7, 10 and
// 12 (once about the owner's steps made meanwhile) now check that: refused with the note, nothing of the owner's
// lost, nothing of the request's left, and the same step done after the request works as it would alone.
const held = (page: Page) => expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
const blank = (rows: string[]) => rows.map((r) => '.'.repeat(r.length));

test('1. SAV-3: a batch inside the AI request fails while the owner tries to draw a room (Room tool) over that batch’s room: refused with a note, nothing mixed; drawn after the request it is whole, as drawn on its own', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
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
          /* the AI goes on with the rest of its work */
        }
        const ok = await new Promise<boolean>((r) => (w.finish = r));
        if (!ok) throw new Error('outer failed');
        return 'ok';
      })
      .catch((e: Error) => `error: ${e.message}`);
  });
  await dragCells(page, [6, 4], [13, 9]); // the owner's room, over part of the inner batch's room: refused
  await held(page);
  await page.evaluate(() => (window as unknown as { go: () => void }).go());
  await page.waitForTimeout(300);
  const afterInner = await grid(page, 1, 3, 15, 10);
  expect(await finish(page, true)).toBe('ok');
  await page.waitForTimeout(300);
  const afterRequest = await grid(page, 1, 3, 15, 10);
  await dragCells(page, [6, 4], [13, 9]); // now it is drawn
  const drawn = await grid(page, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/h1-nested-failure-owner-room.png` });
  expect(afterInner, 'after the inner batch failed: nothing of it, nothing mixed').toEqual(blank(alone));
  expect(afterRequest, 'after the request ended').toEqual(blank(alone));
  expect(drawn, 'the owner’s room drawn after the request').toEqual(alone);
  expect(errors).toEqual([]);
});

test('2. SAV-3: the AI adds a map (the editor shows it) and the owner tries to draw a room on it: refused with a note; the request fails: its map is gone, and the project is as saved', async ({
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
  await dragCells(page, [4, 4], [12, 10]);
  await held(page);
  expect(await page.evaluate(() => window.sfm.getCell(4, 4)?.kind)).toBe('empty');
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    maps: window.sfm.getProject()!.levels.length,
    used: window.sfm.getProject()!.levels.some((l) => l.floors.some((f) => f.cells.some((c) => c.kind !== 'empty'))),
    dirty: window.sfm.isDirty(),
  }));
  const said = (await toasts(page)).join(' ');
  await page.screenshot({ path: `${SHOTS}/h2-owner-room-on-ai-map.png` });
  expect(after).toEqual({ maps: 1, used: false, dirty: false });
  expect(said, 'never told something of theirs was kept when it was not').not.toMatch(/Your own changes made meanwhile are kept/);
  expect(errors).toEqual([]);
});

test('3. SAV-3: the request fails while the owner tries a paint stroke: the stroke waits (a note says so), the request’s room is gone, Ctrl+Z never brings it back, and the stroke works after', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Stroke', 'empty');
    window.sfm.createRoom(2, 2, 20, 8);
    await window.sfm.save();
    window.sfm.setTool('wall');
  });
  await request(page, 'sfm.createRoom(2, 14, 6, 6)');
  const a = await cellPoint(page, 4, 5);
  const m = await cellPoint(page, 10, 5);
  const b = await cellPoint(page, 18, 5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(m.x, m.y, { steps: 8 });
  await held(page);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(200);
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const row = async () => (await grid(page, 2, 5, 21, 5))[0];
  const aiRoom = () => page.evaluate(() => window.sfm.getCell(2, 14)?.kind);
  const after = { row: await row(), ai: await aiRoom() };
  await page.screenshot({ path: `${SHOTS}/h3-stroke-across-failure.png` });
  await page.keyboard.press('Control+z');
  const undone = await aiRoom();
  await page.keyboard.press('Control+y');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 16 });
  await page.mouse.up();
  const painted = await row();
  expect(after, 'the room as saved; the request’s room gone').toEqual({ row: `w${'f'.repeat(18)}w`, ai: 'empty' });
  expect(undone, 'Ctrl+Z: never the request’s room').toBe('empty');
  expect(painted, 'the stroke after the request: walls from x 4 to x 18').toBe(`wf${'w'.repeat(15)}ffw`);
  expect(errors).toEqual([]);
});

test('4. SAV-3: the request erases the owner’s room A, then waits; the owner tries to reset room B’s textures (Properties, Reset to default): refused with a note; the request fails: room A is back, in the editor and when saved', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  const { id, swatch } = await page.evaluate(async () => {
    await window.sfm.newProject('Reset', 'empty');
    const fl = window.sfm.textures({ surface: 'floor' }).map((t) => t.id);
    window.sfm.createRoom(2, 2, 8, 8);
    window.sfm.createRoom(14, 2, 8, 8, { floor: fl[5] });
    await window.sfm.save();
    return { id: window.sfm.getProject()!.id, swatch: fl[5] };
  });
  const roomA = await grid(page, 1, 1, 10, 10);
  const cells: string[] = [];
  for (let y = 2; y <= 9; y++) for (let x = 2; x <= 9; x++) cells.push(`{x:${x},y:${y}}`);
  await request(page, `sfm.paint([${cells.join(',')}], 'erase')`);
  await page.evaluate(() => window.sfm.setTool('select'));
  const p = await cellPoint(page, 17, 5);
  await page.mouse.dblclick(p.x, p.y);
  await page.getByTestId('prop-reset-textures').click();
  await held(page);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 1, 10, 10);
  const roomB = await floors(page, 5, 15, 20);
  await page.screenshot({ path: `${SHOTS}/h4-reset-textures-then-request-fails.png` });
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const saved = await storedCells(page, id, [
    [2, 2],
    [5, 5],
  ]);
  expect(after, 'room A, which only the failed request had erased').toEqual(roomA);
  expect(roomB, 'room B as it was (the reset waited)').toEqual(Array(6).fill(swatch));
  expect(saved, 'room A saved').toEqual(['wall', 'floor']);
  expect(errors).toEqual([]);
});

test('5. SAV-3: the request repaints half of the owner’s room, then waits; the owner tries to fill the other half’s floor (Fill tool): refused with a note; the request fails: the room is as before; filled after, the whole room gets the floor', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  const tex = await page.evaluate(async () => {
    await window.sfm.newProject('Fill', 'empty');
    const fl = window.sfm.textures({ surface: 'floor' }).map((t) => t.id);
    window.sfm.createRoom(2, 2, 20, 8);
    window.sfm.createRoom(2, 12, 5, 5, { floor: fl[5] }); // a swatch to pick the owner's floor from
    await window.sfm.save();
    return { swatch: fl[5], ai: fl[9] };
  });
  const before = await floors(page, 5, 2, 21);
  const half: string[] = [];
  for (let y = 3; y <= 8; y++) for (let x = 13; x <= 20; x++) half.push(`{x:${x},y:${y}}`);
  await request(page, `sfm.paint([${half.join(',')}], 'floor', '${tex.ai}')`);
  await page.evaluate(() => window.sfm.setTool('pick'));
  await clickAt(page, 4, 14);
  await page.evaluate(() => window.sfm.setTool('fill'));
  await clickAt(page, 5, 5);
  await held(page);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await floors(page, 5, 2, 21);
  await clickAt(page, 5, 5);
  const filled = await floors(page, 5, 2, 21);
  await page.screenshot({ path: `${SHOTS}/h5-fill-after-failed-request.png` });
  expect(after, 'as before the request').toEqual(before);
  expect(filled, 'filled after the request: x 3..20').toEqual(before.map((t, i) => (i >= 1 && i <= 18 ? tex.swatch : t)));
  expect(errors).toEqual([]);
});

test('6. SAV-3: the owner tries to draw a furnished room (Room tool with a style) over the waiting AI room: refused with a note; the request fails: nothing of it; drawn after, the room is whole as drawn on its own', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  const style = async () => {
    await page.evaluate(() => window.sfm.setTool('room'));
    await page.getByTestId('opt-room-style').selectOption('storage');
  };
  await page.evaluate(() => window.sfm.newProject('Alone', 'empty'));
  await style();
  await dragCells(page, [6, 4], [13, 9]);
  const alone = await grid(page, 1, 3, 15, 10);
  await page.evaluate(() => window.sfm.newProject('Furnished', 'empty'));
  await style();
  await request(page, 'sfm.createRoom(2, 3, 8, 6)');
  await dragCells(page, [6, 4], [13, 9]);
  await held(page);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 3, 15, 10);
  await dragCells(page, [6, 4], [13, 9]);
  const drawn = await grid(page, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/h6-furnished-room-after-failed-request.png` });
  expect(after).toEqual(blank(alone));
  expect(drawn).toEqual(alone);
  expect(errors).toEqual([]);
});

test('7. SAV-3: the request draws a room over part of the owner’s room; the owner selects the request’s room and presses Delete: refused with a note; the request fails: the owner’s room is as it was before the request', async ({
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
  await page.evaluate(() => window.sfm.setTool('select'));
  await dragCells(page, [8, 5], [19, 10]);
  await page.keyboard.press('Delete');
  await held(page);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 2, 22, 12);
  await page.screenshot({ path: `${SHOTS}/h7-erase-request-room-then-fail.png` });
  expect(after, 'the owner’s room as before the request').toEqual(mine);
  expect(errors).toEqual([]);
});

test('8. SAV-3: two tabs; a request waits; the owner saves, is asked, and picks "Save mine as a copy"; the request fails: its half-done room is not in the copy (nor saved in it)', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Two tabs', 'empty');
    window.sfm.createRoom(20, 2, 6, 6);
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await request(page, 'sfm.createRoom(2, 2, 6, 6)', 'sfm.createRoom(2, 20, 6, 6)');
  const other = await secondTab(context, id);
  await other.evaluate(async () => (window.sfm.createRoom(40, 2, 6, 6), window.sfm.save()));
  await other.close();
  await page.bringToFront();
  await page.keyboard.press('Control+s');
  await page.getByRole('button', { name: 'Save mine as a copy' }).click();
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.name)).toBe('Two tabs (copy)');
  const copy = await page.evaluate(() => window.sfm.getProject()!.id);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(500);
  const open = await page.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(2, 20)?.kind, window.sfm.getCell(20, 2)?.kind]);
  const saved = await storedCells(page, copy, [
    [2, 2],
    [2, 20],
    [20, 2],
  ]);
  await page.screenshot({ path: `${SHOTS}/h8-save-mine-as-copy.png` });
  expect(open, 'the copy open: the owner’s room only').toEqual(['empty', 'empty', 'wall']);
  expect(saved, 'the copy saved: the owner’s room only').toEqual(['empty', 'empty', 'wall']);
  expect(errors).toEqual([]);
});

test('9. SAV-3: the recovery question waits under a late notice (a slow picture finished meanwhile): AI calls still answer busy, and the owner can still recover in place', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const y = await page.evaluate(async () => {
    await window.sfm.newProject('Has a copy', 'empty');
    return window.sfm.getProject()!.id;
  });
  const other = await secondTab(context, y);
  await other.evaluate(() => window.sfm.createRoom(4, 3, 8, 6));
  await expect.poll(() => copies(other, y), { timeout: 30_000 }).toBe(1);
  await other.close();
  await page.evaluate(() => window.sfm.newProject('Other', 'empty'));
  await page.evaluate(() => {
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      if (a[0] instanceof File && a[0].name.startsWith('Slow')) await new Promise((r) => setTimeout(r, 4000));
      return (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
    };
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name: 'Slow photo.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
  await page.evaluate((y) => window.sfm.openProject(y), y);
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await expect(page.getByTestId('notice-dialog')).toBeVisible({ timeout: 10_000 });
  const call = await page.evaluate(() => ({ r: window.sfm.createRoom(30, 30, 6, 6), code: window.sfm.lastError()?.code ?? null, cell: window.sfm.getCell(30, 30)?.kind }));
  await page.screenshot({ path: `${SHOTS}/h9-notice-over-recover.png` });
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  const canRecover = await page.getByTestId('recover-accept').count();
  expect(call, 'an AI call while the recovery question waits').toEqual({ r: false, code: 'busy', cell: 'empty' });
  expect(canRecover, '"Recover changes" still offered').toBe(1);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ SAV-3: what holds (regression guards)

test('10. SAV-3: while a request waits the owner tries to add a story document and rename a difficulty in Game settings: both refused with a note; the request fails: its room is gone, nothing else changed; after it, both work', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Story and settings', 'empty');
    window.sfm.createRoom(2, 2, 10, 8);
    await window.sfm.save();
  });
  const story = () =>
    page.evaluate(() => {
      const p = window.sfm.getProject()!;
      return { docs: p.story.documents.map((d) => JSON.stringify(d.pages)).join('|'), diffs: Object.values(p.settings.difficulty.levels).map((l) => l.name) };
    });
  const was = await story();
  await request(page, 'sfm.createRoom(20, 2, 6, 6)');
  await openTab(page, 'story');
  await page.getByTestId('story-docs-new').click();
  await held(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.sfm.select([]));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText(/Difficult/).first().click();
  await page.getByTestId('gs-diff-name').fill('Nightmare run');
  await page.getByTestId('gs-diff-name').press('Enter');
  await page.getByTestId('game-settings-done').click();
  const during = await story();
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = { ...(await story()), ai: await page.evaluate(() => window.sfm.getCell(20, 2)?.kind), dirty: await page.evaluate(() => window.sfm.isDirty()) };
  // Now both work.
  await page.getByTestId('story-docs-new').click();
  await page.getByTestId('doc-page-text-0').click();
  await page.keyboard.type('The lift is broken. Take the stairs.', { delay: 5 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.sfm.select([]));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText(/Difficult/).first().click();
  await page.getByTestId('gs-diff-name').fill('Nightmare run');
  await page.getByTestId('gs-diff-name').press('Enter');
  await page.getByTestId('game-settings-done').click();
  const later = await story();
  expect(during, 'nothing changed while it ran').toEqual(was);
  expect(after).toEqual({ ...was, ai: 'empty', dirty: false });
  expect(later.docs).toContain('Take the stairs');
  expect(later.diffs).toContain('Nightmare run');
  expect(errors).toEqual([]);
});

test('11. SAV-3: a request opens another project inside itself, then draws: refused with project_changed; nothing lands in the new project, and the first keeps only what was saved', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const a = await page.evaluate(async () => {
    await window.sfm.newProject('Project A', 'empty');
    window.sfm.createRoom(30, 2, 6, 6);
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  const out = await page.evaluate(async () => {
    const r = await window.sfm.batch('AI: opens B', async (s) => {
      s.createRoom(2, 2, 6, 6);
      await s.newProject('Project B', 'empty');
      const drew = s.createRoom(2, 20, 6, 6);
      return { drew, code: s.lastError()?.code ?? null };
    });
    return { r, open: window.sfm.getProject()!.name, b: [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(2, 20)?.kind] };
  });
  const saved = await storedCells(page, a, [
    [2, 2],
    [30, 2],
  ]);
  expect(out).toEqual({ r: { drew: false, code: 'project_changed' }, open: 'Project B', b: ['empty', 'empty'] });
  expect(saved).toEqual(['empty', 'wall']);
  expect(errors).toEqual([]);
});

test('12. SAV-3: a long request (300 changes) while the owner tries to place 30 walls by hand: each refused (one note), none lost; it fails: none of the request’s walls stay; placed after, all 30 stay', async ({
  page,
}) => {
  // owner chose to pause editing during AI batches, 2026-12-07
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Long', 'empty');
    await window.sfm.save();
    const w = window as unknown as { done: Promise<string>; finish: () => void };
    w.done = window.sfm
      .batch('AI: long', async () => {
        for (let i = 0; i < 300; i++) {
          window.sfm.paint([{ x: i % 60, y: 40 + Math.floor(i / 60) }], 'wall');
          await new Promise((r) => setTimeout(r, 1));
        }
        await new Promise<void>((r) => (w.finish = r));
        throw new Error('the AI got something wrong');
      })
      .catch((e: Error) => `error: ${e.message}`);
    window.sfm.setTool('wall');
  });
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  const place = async () => {
    for (let i = 0; i < 30; i++) await page.mouse.click(box.x + v.x + ((i % 10) + 0.5) * v.zoom, box.y + v.y + (2 + Math.floor(i / 10) * 2 + 0.5) * v.zoom);
  };
  const count = () =>
    page.evaluate(() => {
      let owner = 0;
      let ai = 0;
      for (let i = 0; i < 30; i++) if (window.sfm.getCell(i % 10, 2 + Math.floor(i / 10) * 2)?.kind === 'wall') owner++;
      for (let i = 0; i < 300; i++) if (window.sfm.getCell(i % 60, 40 + Math.floor(i / 60))?.kind === 'wall') ai++;
      return { owner, ai };
    });
  await place();
  const during = (await count()).owner;
  const notes = (await toasts(page)).some((t) => t.includes('is still working'));
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { finish?: unknown }).finish)).toBe('function');
  await page.evaluate(() => (window as unknown as { finish: () => void }).finish());
  expect(await page.evaluate(() => (window as unknown as { done: Promise<string> }).done)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const failed = await count();
  await place();
  const after = await count();
  expect({ during, notes, failed, after }).toEqual({ during: 0, notes: true, failed: { owner: 0, ai: 0 }, after: { owner: 30, ai: 0 } });
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ SAV-34

function pngOf(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 0x80).map((v, i) => (i % (w + 1) ? v : 0)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function slowImport(page: Page, name: string, ms: number): Promise<void> {
  await page.evaluate((ms) => {
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      if (a[0] instanceof File && a[0].name.startsWith('Slow')) await new Promise((r) => setTimeout(r, ms));
      return (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
    };
  }, ms);
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: pngOf(64, 64) });
}

test('13. SAV-34: a slow picture finishes while the owner sets up Adjust texture: that window stays with what was set, and the owner is told the picture was not opened', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Adjust', 'empty'));
  await slowImport(page, 'Slow photo.png', 3000);
  await page.getByTestId('lib-adjust').click();
  await expect(page.getByTestId('adjust-texture')).toBeVisible();
  const slider = page.getByTestId('adjust-texture').locator('input[type="range"]').first();
  await slider.fill('40');
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${SHOTS}/h13-adjust-texture-after-slow-import.png` });
  await expect(page.getByTestId('notice-dialog')).toContainText('was not opened');
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('adjust-texture')).toBeVisible();
  await expect(slider).toHaveValue('40');
  await expect(page.getByTestId('pixel-art')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('14. SAV-34: two slow pictures in a row: the first opens its window and is named; the second never replaces it', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Two', 'empty'));
  await slowImport(page, 'Slow one.png', 2000);
  await page.waitForTimeout(300);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name: 'Slow two.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
  await expect(page.getByTestId('pixel-art')).toBeVisible({ timeout: 6000 });
  await page.getByTestId('pa-name').fill('Kept name');
  await expect(page.getByTestId('notice-dialog')).toContainText('was not opened', { timeout: 6000 });
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('pa-name')).toHaveValue('Kept name');
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ SAV-35

/** A slow disk: the project list store stays busy until releaseDisk(). */
async function holdDisk(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((started) => {
        const w = window as unknown as { busy: boolean };
        w.busy = true;
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const s = r.result.transaction('meta', 'readwrite').objectStore('meta');
          const spin = () => {
            if (w.busy) s.count().onsuccess = spin;
          };
          spin();
          started();
        };
      }),
  );
}
const releaseDisk = (page: Page) => page.evaluate(() => ((window as unknown as { busy: boolean }).busy = false));

for (const order of ['the key first, then Ctrl+S while it is written', 'the key while an AI request waits, which then fails'] as const)
  test(`15. SAV-35 (${order}): once the key write and the save are done, the project is not left "unsaved", and the key is stored`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await home(page);
    const id = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Phone', 'empty');
      sfm.createRoom(4, 4, 12, 8, { roomHeight: 32 });
      sfm.placePlayerStart(6, 7, 0);
      sfm.placeThing(13, 7, 'exit');
      await sfm.save();
      return sfm.getProject()!.id;
    });
    const first = order.startsWith('the key first');
    if (first) await page.evaluate(() => window.sfm.createRoom(30, 2, 6, 6));
    else await request(page, 'sfm.createRoom(40, 20, 6, 6)');
    await page.getByTestId('export-button').click();
    await page.getByTestId('export-platform-android').click();
    await holdDisk(page);
    await page.getByTestId('export-go').click();
    await page.waitForTimeout(1500);
    if (first) await page.keyboard.press('Control+s');
    await page.waitForTimeout(500);
    await releaseDisk(page);
    await expect(page.locator('.toast', { hasText: 'Phone.apk' }).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    if (!first) {
      expect(await finish(page, false)).toBe('error: the AI got something wrong');
      await page.waitForTimeout(500);
    }
    const st = await page.evaluate(
      (id) =>
        new Promise<{ key: boolean; room: string }>((resolve) => {
          const o = indexedDB.open('simple-fps-maker');
          o.onsuccess = () => {
            const g = o.result.transaction('data').objectStore('data').get(id);
            g.onsuccess = () => {
              o.result.close();
              const p = g.result.project as { settings: { export: { signingKey?: unknown } }; levels: { floors: { width: number; cells: { kind: string }[] }[] }[] };
              const f = p.levels[0].floors[0];
              resolve({ key: !!p.settings.export.signingKey, room: f.cells[2 * f.width + 30].kind });
            };
          };
        }),
      id,
    );
    expect(await page.getByText('Saved somewhere else meanwhile').isVisible()).toBe(false);
    expect(await page.evaluate(() => window.sfm.isDirty()), 'left marked unsaved').toBe(false);
    expect(st.key).toBe(true);
    if (first) expect(st.room).toBe('wall');
    else expect(await page.evaluate(() => window.sfm.getCell(40, 20)?.kind)).toBe('empty');
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });

// ------------------------------------------------------------------ SAV-3: an undo from the request after its project was replaced

test('16. SAV-3: a request waits; the owner opens project B and draws a room there; the request then calls undo and redo: refused, and the owner’s room in B stays', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const b = await page.evaluate(async () => {
    await window.sfm.newProject('Project B', 'empty');
    await window.sfm.save();
    const b = window.sfm.getProject()!.id;
    await window.sfm.newProject('Project A', 'empty');
    return b;
  });
  await page.evaluate(() => {
    const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<unknown> };
    w.done = window.sfm.batch('AI: request', async (s) => {
      s.createRoom(2, 2, 6, 6);
      await new Promise<boolean>((r) => (w.finish = r));
      const call = (f: () => unknown) => {
        try {
          return { ran: true, answer: f() ?? null, code: s.lastError()?.code ?? null };
        } catch (e) {
          return { ran: false, answer: String((e as Error).message).slice(0, 60), code: s.lastError()?.code ?? null };
        }
      };
      return { undo: call(() => s.undo()), redo: call(() => s.redo()) };
    });
  });
  await page.locator('[data-tip="Open another project"]').click();
  await page.getByRole('button', { name: "Don't Save" }).click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate((b) => window.sfm.openProject(b), b);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setTool('room'));
  await dragCells(page, [10, 10], [15, 15]); // the owner's room in B
  const mine = await grid(page, 9, 9, 16, 16);
  await page.evaluate(() => (window as unknown as { finish: (ok: boolean) => void }).finish(true));
  const said = await page.evaluate(() => (window as unknown as { done: Promise<unknown> }).done);
  await page.waitForTimeout(300);
  const after = await grid(page, 9, 9, 16, 16);
  const history = await page.evaluate(() => window.sfm.history());
  await page.screenshot({ path: `${SHOTS}/h16-request-undo-after-replace.png` });
  console.log(JSON.stringify({ said, history }));
  expect(mine.join('').includes('w'), 'the owner drew a room in B').toBe(true);
  expect(after, 'the owner’s room in B is as drawn').toEqual(mine);
  expect(said, 'the request’s undo and redo are refused').toMatchObject({ undo: { ran: false, code: 'project_changed' }, redo: { ran: false, code: 'project_changed' } });
  expect(errors).toEqual([]);
});

test('17. SAV-3: a request starts and waits before changing anything; the owner presses Ctrl+S; the request then draws and fails: the project is as saved and not marked unsaved', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Saved first', 'empty');
    window.sfm.createRoom(30, 2, 6, 6);
  });
  await request(page, '', 'sfm.createRoom(2, 2, 6, 6);');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ ai: window.sfm.getCell(2, 2)?.kind, mine: window.sfm.getCell(30, 2)?.kind, dirty: window.sfm.isDirty() }));
  await page.screenshot({ path: `${SHOTS}/h17-save-before-first-change.png` });
  expect(after).toEqual({ ai: 'empty', mine: 'wall', dirty: false });
  expect(errors).toEqual([]);
});
