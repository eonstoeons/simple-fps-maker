/**
 * Critic 5 (saving and the player shell): held-out tests the builders never saw. Each says what SHOULD happen for the
 * owner or the player; a failure is a bug. Screenshots go to .agents/critic5-ss/shots.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { collectErrors, dragCells, openTab } from './helpers';

const SHOTS = '.agents/critic5-ss/shots';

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

/** The same, from what browser storage holds for project `id` (its first map's first floor). */
const storedGrid = (page: Page, id: string, x0: number, y0: number, x1: number, y1: number) =>
  page.evaluate(
    ({ id, x0, y0, x1, y1 }) =>
      new Promise<string[]>((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const db = r.result;
          const g = db.transaction('data').objectStore('data').get(id);
          g.onsuccess = () => {
            db.close();
            const f = (g.result as { project: { levels: { floors: { width: number; cells: { kind: string }[] }[] }[] } }).project.levels[0].floors[0];
            const out: string[] = [];
            for (let y = y0; y <= y1; y++) {
              let s = '';
              for (let x = x0; x <= x1; x++) {
                const k = f.cells[y * f.width + x].kind;
                s += k === 'empty' ? '.' : k[0];
              }
              out.push(s);
            }
            resolve(out);
          };
        };
      }),
    { id, x0, y0, x1, y1 },
  );

async function copies(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (id) =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const db = r.result;
          const q = db.transaction('autosave').objectStore('autosave').getAllKeys();
          q.onsuccess = () => {
            db.close();
            resolve((q.result as string[]).filter((k) => k === id || k.startsWith(`${id}~`)).length);
          };
        };
      }),
    id,
  );
}

async function secondTab(context: BrowserContext, id: string): Promise<Page> {
  const other = await context.newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!window.sfm);
  await other.evaluate((id) => window.sfm.openProject(id), id);
  await expect(other.getByTestId('editor')).toBeVisible();
  return other;
}

/** An AI request: draws `rooms`, waits until finish(ok), then draws `after` and ends (fails when ok is false). */
async function waitingRequest(page: Page, rooms: number[][], after: number[][] = []): Promise<void> {
  await page.evaluate(
    ({ rooms, after }) => {
      const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
      w.done = window.sfm
        .batch('AI: request', async () => {
          for (const [x, y, a, b] of rooms) window.sfm.createRoom(x, y, a, b);
          const ok = await new Promise<boolean>((r) => (w.finish = r));
          for (const [x, y, a, b] of after) window.sfm.createRoom(x, y, a, b);
          if (!ok) throw new Error('the AI got something wrong');
          return 'ok';
        })
        .catch((e: Error) => `error: ${e.message}`);
    },
    { rooms, after },
  );
}
const finishRequest = async (page: Page, ok: boolean) => {
  await page.evaluate((ok) => (window as unknown as { finish: (ok: boolean) => void }).finish(ok), ok);
  return page.evaluate(() => (window as unknown as { done: Promise<string> }).done);
};

// ------------------------------------------------------------------ SAV-3

test('1. SAV-3: while an AI request waits, the owner draws a room with the Room tool that overlaps the AI’s room; the request fails: the owner’s room is whole (as drawn on its own), through undo, redo and Ctrl+S', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  // The owner's room on its own, to compare with.
  const id0 = await page.evaluate(async () => {
    await window.sfm.newProject('Alone', 'empty');
    window.sfm.setTool('room');
    return window.sfm.getProject()!.id;
  });
  expect(id0).toBeTruthy();
  await expect(page.getByTestId('editor')).toBeVisible();
  await dragCells(page, [6, 4], [13, 9]);
  const alone = await grid(page, 1, 3, 15, 10);
  const empty = alone.map((r) => '.'.repeat(r.length));
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Owner and AI', 'empty');
    window.sfm.setTool('room');
    return window.sfm.getProject()!.id;
  });
  await waitingRequest(page, [[2, 3, 8, 6]]);
  await dragCells(page, [6, 4], [13, 9]); // the owner's room, over part of the AI's
  expect(await finishRequest(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const seen = [await grid(page, 1, 3, 15, 10)];
  await page.keyboard.press('Control+z');
  seen.push(await grid(page, 1, 3, 15, 10));
  await page.keyboard.press('Control+y');
  seen.push(await grid(page, 1, 3, 15, 10));
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const stored = await storedGrid(page, id, 1, 3, 15, 10);
  await page.screenshot({ path: `${SHOTS}/h1-owner-room-after-failed-request.png` });
  expect(seen[0], 'after the request failed: the owner’s room as drawn on its own').toEqual(alone);
  expect(seen.slice(1), 'Ctrl+Z then Ctrl+Y').toEqual([empty, alone]);
  expect(stored, 'saved').toEqual(alone);
  expect(errors).toEqual([]);
});

/** A tab draws a room and crashes before saving (its recovery copy is left); this tab reopens and the question shows. */
async function crashedTabLeft(page: Page, context: BrowserContext, name: string, room: number[]): Promise<{ id: string; recovered: string[] }> {
  await home(page);
  const id = await page.evaluate(async (name) => {
    await window.sfm.newProject(name, 'empty');
    return window.sfm.getProject()!.id;
  }, name);
  const other = await secondTab(context, id);
  await other.evaluate(([x, y, w, h]) => window.sfm.createRoom(x, y, w, h), room);
  const recovered = await grid(other, 1, 2, 15, 10);
  await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
  await other.close();
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  return { id, recovered };
}

test('2. SAV-3: the crashed tab’s AI request is tried again (the same room) while the recovery question shows; the owner recovers; the request fails: the recovered room stays, and is saved and still there after a reload', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const { id, recovered } = await crashedTabLeft(page, context, 'Tried again', [4, 3, 8, 6]);
  await waitingRequest(page, [[4, 3, 8, 6]]);
  await page.getByTestId('recover-accept').click();
  await expect.poll(() => grid(page, 1, 2, 15, 10)).toEqual(recovered);
  expect(await finishRequest(page, false)).toBe('error: the AI got something wrong');
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 2, 15, 10);
  await page.screenshot({ path: `${SHOTS}/h2-recovered-room-after-failed-request.png` });
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(800);
  const stored = await storedGrid(page, id, 1, 2, 15, 10);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.waitForTimeout(500);
  const reopened = await grid(page, 1, 2, 15, 10);
  expect(after, 'the recovered room after the request failed').toEqual(recovered);
  expect(stored, 'saved').toEqual(recovered);
  expect(reopened, 'after a reload').toEqual(recovered);
  expect(errors).toEqual([]);
});

test('3. SAV-3: Recover while a request waits, the recovered room overlapping the request’s; the request succeeds: the recovered room stays whole, and its Ctrl+Z (the request’s step, whose room is not in this version) takes nothing out of it', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const { recovered } = await crashedTabLeft(page, context, 'Overlap kept', [6, 3, 8, 6]);
  await waitingRequest(page, [[2, 3, 8, 6]]);
  await page.getByTestId('recover-accept').click();
  await expect.poll(() => grid(page, 1, 2, 15, 10)).toEqual(recovered);
  expect(await finishRequest(page, true)).toBe('ok');
  await page.waitForTimeout(300);
  const after = await grid(page, 1, 2, 15, 10);
  const undo = await page.evaluate(() => window.sfm.history().undo);
  // The first Ctrl+Z: if the request has a step at all, it may only take out what the request put in this version (nothing).
  await page.keyboard.press('Control+z');
  const firstUndo = await grid(page, 1, 2, 15, 10);
  const empty = recovered.map((r) => '.'.repeat(r.length));
  console.log(JSON.stringify({ undo, after, firstUndo }));
  expect(after).toEqual(recovered);
  expect([recovered, empty], 'the first Ctrl+Z gives the recovered room whole, or the version before Recover').toContainEqual(firstUndo);
  expect(errors).toEqual([]);
});

test('4. SAV-3: the owner opens another project while an AI request for this one waits; the request then draws and succeeds: nothing of it lands in the other project', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const b = await page.evaluate(async () => {
    await window.sfm.newProject('Project B', 'empty');
    window.sfm.createRoom(20, 2, 6, 6);
    await window.sfm.save();
    const b = window.sfm.getProject()!.id;
    await window.sfm.newProject('Project A', 'empty');
    return b;
  });
  await waitingRequest(page, [[2, 2, 6, 6]], [[2, 20, 6, 6]]);
  await page.locator('[data-tip="Open another project"]').click();
  if (await page.getByRole('button', { name: "Don't Save" }).count()) await page.getByRole('button', { name: "Don't Save" }).click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate((b) => window.sfm.openProject(b), b);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await finishRequest(page, true)).toBe('ok');
  await page.waitForTimeout(300);
  const inB = await page.evaluate(() => ({ name: window.sfm.getProject()!.name, room: window.sfm.getCell(2, 20)?.kind, dirty: window.sfm.isDirty() }));
  await page.screenshot({ path: `${SHOTS}/h4-project-b-after-request-for-a.png` });
  expect(inB, 'project B untouched by the request made for A').toEqual({ name: 'Project B', room: 'empty', dirty: false });
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ SAV-34

/** A real grey PNG of this size. */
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

/** Pictures named "Slow…" take 3 s to read (a big photo on a slow PC). */
async function slowPhotos(page: Page): Promise<void> {
  await page.evaluate(() => {
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      if (a[0] instanceof File && a[0].name.startsWith('Slow')) await new Promise((r) => setTimeout(r, 3000));
      return (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
    };
  });
}

async function importSlowPhoto(page: Page): Promise<void> {
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name: 'Slow photo.png', mimeType: 'image/png', buffer: pngOf(64, 64) });
}

test('5. SAV-34: a slow picture Import finishes while the owner is typing a story document: the words typed stay, and the owner is told the picture was not opened', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Diary', 'empty'));
  await slowPhotos(page);
  await importSlowPhoto(page);
  await openTab(page, 'story');
  await page.getByTestId('story-docs-new').click();
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await page.getByTestId('doc-page-text-0').click();
  await page.keyboard.type('Day 3. The generator failed again. I can hear them in the vents', { delay: 5 });
  await page.waitForTimeout(4000); // the photo is read meanwhile
  await page.screenshot({ path: `${SHOTS}/h5-story-document-after-slow-import.png` });
  const inWindow = (await page.getByTestId('story-doc-dialog').count()) ? await page.getByTestId('doc-page-text-0').inputValue() : null;
  const kept = await page.evaluate(() => window.sfm.getProject()!.story.documents.map((d) => JSON.stringify(d.pages)).join(''));
  const told = (await page.getByTestId('notice-dialog').count()) ? await page.getByTestId('notice-dialog').innerText() : '';
  expect(`${inWindow ?? ''} ${kept}`, 'the words the owner typed').toContain('The generator failed again');
  expect(told, 'told the picture was not opened').toContain('was not opened');
  expect(errors).toEqual([]);
});

test('6. SAV-34: a slow picture Import finishes while the owner sets up a sprite sheet (named): the sprite sheet window is not replaced without a word', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('Sheet', 'empty'));
  await slowPhotos(page);
  await importSlowPhoto(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sheet').click();
  await (await chooser).setFiles({ name: 'Walk sheet.png', mimeType: 'image/png', buffer: pngOf(64, 32) });
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  await page.getByTestId('sheet-name').fill('My walking man');
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${SHOTS}/h6-sprite-sheet-after-slow-import.png` });
  const told = (await page.getByTestId('notice-dialog').count()) ? await page.getByTestId('notice-dialog').innerText() : '';
  if (told) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('sprite-sheet'), 'the sprite sheet window').toBeVisible();
  await expect(page.getByTestId('sheet-name')).toHaveValue('My walking man');
  expect(told).toContain('was not opened');
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ SAV-33

test('7. SAV-33: real BMP files too big (OS/2 1.x and 2.x, Windows bottom-up and top-down, V5) are refused with their real size, never decoded; small ones open', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(() => window.sfm.newProject('BMP sizes', 'empty'));
  const cases: [string, string | null][] = [
    ['os2-wide.bmp', '8193 × 8'],
    ['os2-tall.bmp', '8 × 8193'],
    ['os2-max.bmp', '65535 × 65535'],
    ['os2v2-wide.bmp', '8193 × 8'],
    ['win-tall-topdown.bmp', '8 × 8193'],
    ['v5-wide-topdown.bmp', '8193 × 4'],
    ['os2-small.bmp', null],
    ['win-small-topdown.bmp', null],
  ];
  const got: Record<string, string> = {};
  for (const [name] of cases) {
    await page.reload();
    await expect(page.getByTestId('editor')).toBeVisible();
    await page.evaluate(() => {
      const w = window as unknown as { decoded: number[] };
      w.decoded = [];
      const real = window.createImageBitmap.bind(window);
      (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
        const b = await (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
        w.decoded.push(b.width);
        return b;
      };
    });
    await openTab(page, 'library');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import').click();
    await (await chooser).setFiles(resolve('.agents/critic5-ss/files', name));
    await expect(page.getByTestId('notice-dialog').or(page.getByTestId('pixel-art'))).toBeVisible({ timeout: 10_000 });
    const said = (await page.getByTestId('notice-dialog').count()) ? await page.getByTestId('notice-dialog').innerText() : 'opened';
    const big = await page.evaluate(() => (window as unknown as { decoded: number[] }).decoded.filter((w) => w > 8192).length);
    got[name] = `${said.replace(/\s+/g, ' ')}${big ? ' (decoded at full size)' : ''}`;
  }
  for (const [name, size] of cases) {
    if (size) expect.soft(got[name], name).toContain(`"${name}" is ${size} pixels`);
    else expect.soft(got[name], name).toBe('opened');
    expect.soft(got[name], name).not.toContain('decoded at full size');
  }
  expect(errors).toEqual([]);
});
