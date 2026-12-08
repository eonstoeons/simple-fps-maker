/** Saving, undo and project data through window.sfm, the mouse and the keyboard: the owner's work is never lost. */
import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors, dragCells, openTab } from './helpers';

/** How many recovery copies of a project the browser holds (one per tab that left unsaved changes). */
async function copies(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (id) =>
      new Promise<number>((resolve, reject) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const db = r.result;
          const q = db.transaction('autosave').objectStore('autosave').getAllKeys();
          q.onsuccess = () => {
            db.close();
            resolve((q.result as string[]).filter((k) => k === id || k.startsWith(`${id}~`)).length);
          };
          q.onerror = () => reject(q.error);
        };
        r.onerror = () => reject(r.error);
      }),
    id,
  );
}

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
  head[8] = 8; // 8 bits, grey
  const rows = Buffer.alloc((w + 1) * h);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
}

/** A second tab with project `id` open (it may open it by itself first: the last project opened). */
async function secondTab(context: BrowserContext, id: string): Promise<Page> {
  const other = await context.newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!window.sfm);
  await other.evaluate((id) => window.sfm.openProject(id), id);
  await expect(other.getByTestId('editor')).toBeVisible();
  return other;
}

/** Slow storage: every transaction takes `ms` (two seconds) to finish. */
async function slowStorage(page: Page, ms = 2000): Promise<void> {
  await page.evaluate((ms) => {
    const was = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
    Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
      configurable: true,
      get() {
        return was.get!.call(this);
      },
      set(fn: ((ev: Event) => void) | null) {
        was.set!.call(this, fn && ((ev: Event) => setTimeout(() => fn.call(this, ev), ms)));
      },
    });
  }, ms);
}

/** The AI's room at (2, 2) and the other one's at (20, 2). */
const twoRooms = (page: Page) => page.evaluate(() => ({ ai: window.sfm.getCell(2, 2)?.kind, other: window.sfm.getCell(20, 2)?.kind }));

/** Start an AI request that draws a room at (2, 2), then waits until `finish(ok)` is called in the page. */
async function waitingRequest(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { finish: (ok: boolean) => void };
    void window.sfm
      .batch('AI: request', async () => {
        window.sfm.createRoom(2, 2, 6, 6);
        const ok = await new Promise<boolean>((r) => (w.finish = r));
        if (!ok) throw new Error('the AI got something wrong');
      })
      .catch(() => {});
  });
}
const finishRequest = (page: Page, ok: boolean) => page.evaluate((ok) => (window as unknown as { finish: (ok: boolean) => void }).finish(ok), ok);

test.describe('saving and opening', () => {
  test.beforeEach(async ({ page }) => home(page));

  test('a room drawn while the project is being saved is kept', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Save race', 'empty');
      sfm.createRoom(2, 2, 8, 8);
      const saving = sfm.save(); // Ctrl+S
      sfm.createRoom(20, 2, 8, 8); // and carry on working at once
      const drawn = sfm.getCell(20, 2)?.kind;
      const ok = await saving;
      return { ok, drawn, after: sfm.getCell(20, 2)?.kind, first: sfm.getCell(2, 2)?.kind, dirty: sfm.isDirty() };
    });
    expect(r).toEqual({ ok: true, drawn: 'wall', after: 'wall', first: 'wall', dirty: true });
  });

  test('a script opening or making another project leaves a recovery copy of unsaved work', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('First', 'empty');
      const first = sfm.getProject()!.id;
      sfm.createRoom(2, 2, 8, 8);
      const dirty = sfm.isDirty();
      await sfm.newProject('Second', 'empty'); // no "Save changes?" question for a script
      await new Promise((res) => setTimeout(res, 300));
      await sfm.openProject(first);
      await new Promise((res) => setTimeout(res, 300));
      return { dirty, room: sfm.getCell(2, 2)?.kind };
    });
    expect(r).toEqual({ dirty: true, room: 'empty' });
    await expect(page.getByTestId('recover-dialog')).toBeVisible();
    await page.getByTestId('recover-accept').click();
    expect(await page.evaluate(() => window.sfm.getCell(2, 2)?.kind)).toBe('wall');
  });

  test('a script importing a backup leaves a recovery copy of unsaved work', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Source', 'empty');
      const file = await sfm.backupFile();
      await sfm.newProject('First', 'empty');
      const first = sfm.getProject()!.id;
      sfm.createRoom(2, 2, 8, 8);
      const id = await sfm.importBackup(file.base64); // no "Save changes?" question for a script
      await sfm.openProject(first);
      await new Promise((res) => setTimeout(res, 300));
      return { imported: !!id, room: sfm.getCell(2, 2)?.kind };
    });
    expect(r).toEqual({ imported: true, room: 'empty' });
    await expect(page.getByTestId('recover-dialog')).toBeVisible();
    await page.getByTestId('recover-accept').click();
    expect(await page.evaluate(() => window.sfm.getCell(2, 2)?.kind)).toBe('wall');
  });

  test('a project cannot grow past 500 maps: a script is told, and the full project saves and opens whole', async ({ page }) => {
    test.setTimeout(180_000);
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Many maps', 'empty');
      const plan = { width: 8, height: 8, rooms: [{ id: 'r', x: 1, y: 1, w: 5, h: 5 }], start: 'r' };
      let refused = '';
      sfm.batch('AI: many maps', () => {
        for (let i = 0; i < 505 && !refused; i++) {
          try {
            sfm.buildLevel(plan as never);
          } catch (e) {
            refused = (e as Error).message;
          }
        }
      });
      const count = sfm.getProject()!.levels.length;
      let addMap = '';
      try {
        sfm.addMap('empty');
      } catch (e) {
        addMap = (e as Error).message;
      }
      const id = sfm.getProject()!.id;
      const saved = await sfm.save();
      await sfm.newProject('Other', 'empty');
      await sfm.openProject(id);
      return { refused, addMap, count, saved, reopened: sfm.getProject()!.levels.length };
    });
    expect(r.refused).toMatch(/up to 500 maps/);
    expect(r.addMap).toMatch(/up to 500 maps/);
    expect(r).toMatchObject({ count: 500, saved: true, reopened: 500 });
    await expect(page.getByTestId('notice-dialog')).toHaveCount(0); // nothing was left out
  });

  test('a picture over 8192 pixels is refused with its size', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Big picture', 'empty');
    });
    await openTab(page, 'library');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import').click();
    await (await chooser).setFiles([{ name: 'Wide.png', mimeType: 'image/png', buffer: pngOf(8193, 1) }]);
    await expect(page.getByTestId('notice-dialog')).toContainText('"Wide.png" is 8193 × 1 pixels. Pictures can be up to 8192 pixels across');
  });

  test('a JPEG over 8192 pixels with stray bytes before its frame header is refused with its size', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Big JPEG', 'empty');
    });
    const jpeg = Buffer.from([
      ...[0xff, 0xd8],
      ...[0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00],
      ...[0x00, 0x00], // stray bytes
      ...[0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x20, 0x01, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
      ...[0xff, 0xd9],
    ]);
    await openTab(page, 'library');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import').click();
    await (await chooser).setFiles([{ name: 'Wide.jpg', mimeType: 'image/jpeg', buffer: jpeg }]);
    await expect(page.getByTestId('notice-dialog')).toContainText('"Wide.jpg" is 8193 × 16 pixels. Pictures can be up to 8192 pixels across');
  });

  test('the Animation studio gives the size of a picture too big, for a sheet and for a layer in a studio file', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Big studio picture', 'empty');
    });
    const wide = `data:image/png;base64,${pngOf(8193, 16).toString('base64')}`;
    const sheet = await page.evaluate(
      (png) =>
        window.studio.openSheet(png).then(
          () => 'opened',
          (e: Error) => e.message,
        ),
      wide,
    );
    expect(sheet).toBe('The sheet picture is 8193 × 16 pixels. Pictures can be up to 8192 pixels across: make it smaller and try again.');
    await openTab(page, 'library');
    await page.getByTestId('lib-new-animation').click();
    await expect(page.getByTestId('st-start')).toBeVisible();
    const file = JSON.stringify({
      format: 'sfm-studio',
      version: 1,
      name: 'Huge',
      sheet: { frameW: 16, frameH: 16, animations: [{ name: 'idle', frames: [0], fps: 8, loop: true }] },
      studio: { kind: 'sprite', frames: 1, palette: [], layers: [{ name: 'Layer 1', visible: true, opacity: 1, png: wide }] },
    });
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('st-open').click();
    await (await chooser).setFiles([{ name: 'Huge.sfmsprite', mimeType: 'application/json', buffer: Buffer.from(file) }]);
    await expect(page.getByText('A layer picture is 8193 × 16 pixels. Pictures can be up to 8192 pixels across').first()).toBeVisible();
    await expect(page.getByTestId('st-start')).toBeVisible(); // nothing was opened
  });

  test('importBackup of a file that needed repairs answers its id (it was imported)', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Source', 'empty');
      sfm.createRoom(2, 2, 8, 8);
      const p = sfm.getProject()!;
      p.id = 'prj_gauntlet_repairs';
      p.name = 'Needs a repair';
      (p.levels[0].floors[0].things as unknown[]).push({ id: 'bad', type: 'barrel', x: 'oops', y: 1, angle: 0, props: {} });
      (p.levels[0].floors[0].cells as unknown[]).length = 10; // a damaged grid too
      const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(p))));
      const before = sfm.listProjects().length;
      const id = await sfm.importBackup(b64);
      return { id, last: sfm.lastError(), added: sfm.listProjects().length - before, open: sfm.getProject()!.name };
    });
    expect(r).toEqual({ id: 'prj_gauntlet_repairs', last: null, added: 1, open: 'Needs a repair' });
    await expect(page.getByTestId('notice-dialog')).toContainText('Some parts needed fixing');
  });

  test('names with quotes, HTML and emoji survive backup and import', async ({ page }) => {
    const name = `He said "hi" <b>bold</b> & 'it' 🎮 \\ / : *?`;
    const r = await page.evaluate(async (name) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      const f = await sfm.backupFile();
      const id = await sfm.importBackup(f.base64);
      return { imported: sfm.getProject()!.name, id, list: sfm.listProjects().map((p) => p.name) };
    }, name);
    expect(r.imported).toBe(`${name} (imported)`);
    expect(r.list).toContain(name);
  });

  test('pixel art: add, undo, redo, save and reopen', async ({ page }) => {
    const errors = collectErrors(page);
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Art undo', 'empty');
      const pid = sfm.getProject()!.id;
      const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 2 ? '#aa3300' : '#112233')));
      const id = await sfm.addArt('Bricks "red" <i>', 'texture', rows, 'wall');
      sfm.createRoom(2, 2, 8, 8, { wall: id! });
      const n1 = sfm.art().length;
      sfm.undo();
      sfm.undo();
      const n0 = sfm.art().length;
      sfm.redo();
      sfm.redo();
      const n2 = sfm.art().length;
      await sfm.save();
      await sfm.newProject('Other', 'empty');
      await sfm.openProject(pid);
      await new Promise((res) => setTimeout(res, 500));
      const back = sfm.art().map((a) => a.name);
      const f = await sfm.backupFile();
      await sfm.importBackup(f.base64);
      return { n1, n0, n2, back, wall: sfm.getCell(2, 2)?.wall === id, imported: sfm.art().map((a) => a.name) };
    });
    expect(r).toMatchObject({ n1: 1, n0: 0, n2: 1, back: ['Bricks "red" <i>'], wall: true, imported: ['Bricks "red" <i>'] });
    expect(errors).toEqual([]);
  });

  test('a project with 10 maps of 24 floors survives save, reopen, backup and import', async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectErrors(page);
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Big one 🏢 "tower"', 'empty');
      sfm.batch('AI: tower', () => {
        for (let m = 0; m < 10; m++) {
          if (m) sfm.addMap('empty', `Tower ${m} <b>&</b>`);
          for (let f = 0; f < 24; f++) {
            if (f) sfm.addFloor('top');
            sfm.createRoom(2 + (f % 5), 2 + (m % 5), 12, 10, { floorHeight: 0 });
            sfm.placeThing(5 + (f % 5), 5 + (m % 5), 'pickup_health');
          }
        }
      });
      const fp = () => JSON.stringify(sfm.getProject()!.levels);
      const before = fp();
      const id = sfm.getProject()!.id;
      await sfm.save();
      await sfm.newProject('Other', 'empty');
      await sfm.openProject(id);
      const same = fp() === before;
      const f = await sfm.backupFile();
      await sfm.importBackup(f.base64);
      return { same, sameImport: fp() === before };
    });
    expect(r).toEqual({ same: true, sameImport: true });
    expect(errors).toEqual([]);
  });

  test('Duplicate and Rename of a project that cannot be read say why, with no uncaught error', async ({ page }) => {
    const errors = collectErrors(page);
    await page.evaluate(() => window.sfm.listProjects()); // storage is open
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          // A project made by a newer version of the app, as that version would store it.
          const r = indexedDB.open('simple-fps-maker', 1);
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction(['meta', 'data'], 'readwrite');
            const now = Date.now();
            tx.objectStore('meta').put({ id: 'prj_newer', name: 'From the next version', createdAt: now, updatedAt: now, levelCount: 1 });
            tx.objectStore('data').put({
              id: 'prj_newer',
              project: { format: 'simple-fps-maker/project', version: 99, id: 'prj_newer', name: 'From the next version', levels: [] },
              savedAt: now,
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          r.onerror = () => reject(r.error);
        }),
    );
    await page.reload();
    await expect(page.getByTestId('project-card')).toHaveCount(1);
    await page.getByTestId('project-card').locator('[data-tip="Duplicate"]').click();
    await expect(page.getByTestId('notice-dialog')).toContainText('newer version');
    await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
    await page.getByTestId('project-card').first().locator('[data-tip="Rename"]').click();
    await page.locator('.modal input').fill('Renamed');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('notice-dialog')).toContainText('cannot be renamed');
    await expect(page.getByTestId('project-card')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

test('a script making or opening a project while browser storage is still opening waits for it', async ({ page }) => {
  await page.addInitScript(() => {
    // A fresh browser profile: storage takes two seconds to open.
    const was = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
    Object.defineProperty(IDBOpenDBRequest.prototype, 'onsuccess', {
      configurable: true,
      get() {
        return was.get!.call(this);
      },
      set(fn: ((ev: Event) => void) | null) {
        was.set!.call(this, fn && ((ev: Event) => setTimeout(() => fn.call(this, ev), 2000)));
      },
    });
  });
  const early = async () => {
    await page.waitForFunction(() => !!window.sfm);
    await expect(page.getByText('Opening browser storage…')).toBeVisible();
  };
  await page.goto('/');
  await early();
  const made = await page.evaluate(() =>
    window.sfm.newProject('Early', 'empty').then(
      () => ({ name: window.sfm.getProject()?.name, id: window.sfm.getProject()?.id ?? '' }),
      (e: Error) => ({ name: e.message, id: '' }),
    ),
  );
  expect(made.name).toBe('Early');
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => localStorage.clear()); // not opened again by itself after the reload
  await page.reload();
  await early();
  const opened = await page.evaluate(
    (id) =>
      window.sfm.openProject(id).then(
        () => window.sfm.getProject()?.name,
        (e: Error) => e.message,
      ),
    made.id,
  );
  expect(opened).toBe('Early');
});

test.describe('the open project replaced by another version while an AI request waits', () => {
  for (const ending of ['fails', 'succeeds'] as const)
    test(`"Open the other copy (drop mine)", then the request ${ending}: the other tab's room stays, and Ctrl+Z and Ctrl+S never bring back the dropped copy`, async ({
      page,
      context,
    }) => {
      await home(page);
      const id = await page.evaluate(async () => {
        await window.sfm.newProject('Other copy', 'empty');
        return window.sfm.getProject()!.id;
      });
      const other = await secondTab(context, id);
      await waitingRequest(page);
      expect(
        await other.evaluate(async () => {
          window.sfm.createRoom(20, 2, 6, 6);
          return window.sfm.save();
        }),
      ).toBe(true);
      await other.close();
      await page.bringToFront();
      await page.keyboard.press('Control+s');
      await page.getByRole('button', { name: 'Open the other copy (drop mine)' }).click();
      await expect.poll(() => twoRooms(page)).toEqual({ ai: 'empty', other: 'wall' });
      await finishRequest(page, ending === 'succeeds');
      await page.waitForTimeout(300);
      const seen = [await twoRooms(page)];
      await page.keyboard.press('Control+z');
      seen.push(await twoRooms(page));
      await page.keyboard.press('Control+s');
      await page.waitForTimeout(500);
      const asked = await page.getByText('Saved somewhere else meanwhile').isVisible();
      const stored = await page.evaluate(async (id) => {
        await window.sfm.newProject('Look', 'empty');
        await window.sfm.openProject(id);
        return { ai: window.sfm.getCell(2, 2)?.kind, other: window.sfm.getCell(20, 2)?.kind };
      }, id);
      const room = { ai: 'empty', other: 'wall' };
      expect({ seen, asked, stored }).toEqual({ seen: [room, room], asked: false, stored: room });
    });

  test('a backup imported with Replace while it waits (the project closed without saving first): the import stays', async ({ page }) => {
    await home(page);
    const backup = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Import over', 'empty');
      sfm.createRoom(20, 2, 6, 6);
      const f = await sfm.backupFile();
      sfm.undo(); // back to the saved version, without that room
      return f.base64;
    });
    await waitingRequest(page);
    await page.locator('[data-tip="Open another project"]').click();
    await page.getByRole('button', { name: "Don't Save" }).click();
    await expect(page.getByTestId('home')).toBeVisible();
    await page
      .getByTestId('import-input')
      .setInputFiles({ name: 'Import over.sfm', mimeType: 'application/octet-stream', buffer: Buffer.from(backup, 'base64') });
    await page.getByTestId('import-replace').click();
    await expect(page.getByTestId('editor')).toBeVisible();
    await expect.poll(() => twoRooms(page)).toEqual({ ai: 'empty', other: 'wall' });
    await finishRequest(page, false);
    await page.waitForTimeout(300);
    const seen = [await twoRooms(page)];
    await page.keyboard.press('Control+z');
    seen.push(await twoRooms(page));
    const room = { ai: 'empty', other: 'wall' };
    expect(seen).toEqual([room, room]);
  });
});

test('Recover while an AI request waits; the request fails: undo and redo never bring its room back, and Ctrl+S keeps the recovered room', async ({
  page,
  context,
}) => {
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Recover while waiting', 'empty');
    return window.sfm.getProject()!.id;
  });
  // Another tab draws a room and crashes before saving: its recovery copy is left.
  const other = await secondTab(context, id);
  await other.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
  await other.close();
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await waitingRequest(page); // a room at (2, 2), then it waits
  await page.getByTestId('recover-accept').click();
  await expect.poll(() => twoRooms(page)).toEqual({ ai: 'empty', other: 'wall' });
  await finishRequest(page, false);
  await page.waitForTimeout(300);
  const seen = [await twoRooms(page)];
  for (const key of ['Control+z', 'Control+y', 'Control+z', 'Control+y']) {
    await page.keyboard.press(key);
    seen.push(await twoRooms(page));
  }
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const stored = await page.evaluate(async (id) => {
    await window.sfm.newProject('Look', 'empty');
    await window.sfm.openProject(id);
    return { ai: window.sfm.getCell(2, 2)?.kind, other: window.sfm.getCell(20, 2)?.kind };
  }, id);
  const recovered = { ai: 'empty', other: 'wall' };
  const before = { ai: 'empty', other: 'empty' };
  expect({ seen, stored }).toEqual({ seen: [recovered, before, recovered, before, recovered], stored: recovered });
});

test('one tab: a save asked for while the new signing key is being written (slow disk) is not taken for another tab’s save', async ({ page }) => {
  test.setTimeout(150_000);
  await home(page);
  const id = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('One tab', 'empty');
    sfm.createRoom(4, 4, 12, 8, { roomHeight: 32 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.placeThing(13, 7, 'exit');
    await sfm.save();
    sfm.createRoom(30, 2, 6, 6); // unsaved
    return sfm.getProject()!.id;
  });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-android').click();
  // A slow disk: the list of projects is busy until released.
  await page.evaluate(
    () =>
      new Promise<void>((started) => {
        const w = window as unknown as { busy: boolean };
        w.busy = true;
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const store = r.result.transaction('meta', 'readwrite').objectStore('meta');
          const spin = () => {
            if (w.busy) store.count().onsuccess = spin;
          };
          spin();
          started();
        };
      }),
  );
  await page.getByTestId('export-go').click();
  const hasKey = () => page.evaluate(() => !!(window.sfm.getProject()!.settings as { export: { signingKey?: unknown } }).export.signingKey);
  await expect.poll(hasKey, { timeout: 60_000 }).toBe(true);
  await page.evaluate(() => {
    (window as unknown as { saved: Promise<boolean> }).saved = window.sfm.save();
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => ((window as unknown as { busy: boolean }).busy = false));
  const saved = await page.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved);
  await page.waitForTimeout(500);
  const asked = await page.getByText('Saved somewhere else meanwhile').isVisible();
  const stored = await page.evaluate(async (id) => {
    await window.sfm.newProject('Look', 'empty');
    await window.sfm.openProject(id);
    return { room: window.sfm.getCell(30, 2)?.kind, key: !!(window.sfm.getProject()!.settings as { export: { signingKey?: unknown } }).export.signingKey };
  }, id);
  expect({ saved, asked, stored }).toEqual({ saved: true, asked: false, stored: { room: 'wall', key: true } });
});

test('a picture still being read when the owner starts a new drawing does not replace it, and the owner is told', async ({ page }) => {
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Slow picture', 'empty');
    // Reading a picture takes three seconds.
    const was = window.createImageBitmap.bind(window);
    window.createImageBitmap = ((...args: Parameters<typeof createImageBitmap>) =>
      new Promise((res) => setTimeout(() => res(was(...args)), 3000))) as typeof createImageBitmap;
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles([{ name: 'Slow.png', mimeType: 'image/png', buffer: pngOf(16, 16) }]);
  await page.getByTestId('lib-new-texture').click();
  const canvas = page.getByTestId('pa-canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // the owner draws
  await expect(page.getByTestId('notice-dialog')).toContainText('"Slow" was not opened', { timeout: 15_000 });
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('notice-dialog')).toBeHidden();
  await expect(canvas).toBeVisible(); // the drawing is still there
});

test('a picture still being read when the owner opens a story document and types: the words stay, and the owner is told over it', async ({ page }) => {
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Slow picture, story', 'empty');
    const was = window.createImageBitmap.bind(window);
    window.createImageBitmap = ((...args: Parameters<typeof createImageBitmap>) =>
      new Promise((res) => setTimeout(() => res(was(...args)), 3000))) as typeof createImageBitmap;
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles([{ name: 'Slow.png', mimeType: 'image/png', buffer: pngOf(16, 16) }]);
  await openTab(page, 'story');
  await page.getByTestId('story-docs-new').click();
  await page.getByTestId('doc-page-text-0').click();
  await page.keyboard.type('Day 3. The generator failed again.');
  await expect(page.getByTestId('notice-dialog')).toContainText('"Slow" was not opened', { timeout: 15_000 });
  await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await expect(page.getByTestId('doc-page-text-0')).toHaveValue('Day 3. The generator failed again.');
});

// owner chose to pause editing during AI batches, 2026-12-07: the owner's room tried over the waiting AI room is
// refused with a short note; when the request fails nothing of it stays, and the room drawn then is whole.
test('the owner tries to draw a room (Room tool) over a waiting AI room: refused with a note; the request fails: nothing of it stays; the owner’s room drawn then is whole, through Ctrl+Z, Ctrl+Y and Ctrl+S', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const grid = () =>
    page.evaluate(() => {
      const rows: string[] = [];
      for (let y = 3; y <= 10; y++) {
        let row = '';
        for (let x = 1; x <= 15; x++) row += (window.sfm.getCell(x, y)?.kind ?? '?')[0];
        rows.push(row);
      }
      return rows;
    });
  await page.evaluate(async () => {
    await window.sfm.newProject('Alone', 'empty');
    window.sfm.setTool('room');
  });
  await dragCells(page, [6, 4], [13, 9]);
  const alone = await grid();
  await page.evaluate(async () => {
    await window.sfm.newProject('Over the AI room', 'empty');
    window.sfm.setTool('room');
    const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string> };
    w.done = window.sfm
      .batch('AI: request', async () => {
        window.sfm.createRoom(2, 3, 8, 6);
        if (!(await new Promise<boolean>((r) => (w.finish = r)))) throw new Error('no');
        return 'ok';
      })
      .catch((e: Error) => e.message);
  });
  const asked = await grid();
  await dragCells(page, [6, 4], [13, 9]); // refused while the request waits
  await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
  expect(await grid(), 'refused: only the request’s room').toEqual(asked);
  await finishRequest(page, false);
  await page.waitForTimeout(300);
  expect((await grid()).join('').replace(/e/g, ''), 'the request failed: nothing of it stays').toBe('');
  await dragCells(page, [6, 4], [13, 9]); // the same room, now
  const seen = [await grid()];
  await page.keyboard.press('Control+z');
  seen.push(await grid());
  await page.keyboard.press('Control+y');
  seen.push(await grid());
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const empty = alone.map((r) => 'e'.repeat(r.length));
  expect(seen).toEqual([alone, empty, alone]);
  expect(errors).toEqual([]);
});

test('another project opened while an AI request waits: its later calls are refused with project_changed, and nothing of it lands there', async ({ page }) => {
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
    w.done = window.sfm.batch('AI: request', async () => {
      window.sfm.createRoom(2, 2, 6, 6);
      await new Promise<boolean>((r) => (w.finish = r));
      return { drew: window.sfm.createRoom(2, 20, 6, 6), code: window.sfm.lastError()?.code };
    });
  });
  await page.locator('[data-tip="Open another project"]').click();
  await page.getByRole('button', { name: "Don't Save" }).click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate((b) => window.sfm.openProject(b), b);
  await expect(page.getByTestId('editor')).toBeVisible();
  await finishRequest(page, true);
  const said = await page.evaluate(() => (window as unknown as { done: Promise<unknown> }).done);
  const inB = await page.evaluate(() => ({
    name: window.sfm.getProject()!.name,
    a: window.sfm.getCell(2, 2)?.kind,
    b: window.sfm.getCell(2, 20)?.kind,
    dirty: window.sfm.isDirty(),
  }));
  expect({ said, inB }).toEqual({ said: { drew: false, code: 'project_changed' }, inB: { name: 'Project B', a: 'empty', b: 'empty', dirty: false } });
  // It has ended: scripts change the project again.
  expect(await page.evaluate(() => window.sfm.createRoom(30, 2, 6, 6))).toBe(true);
  expect(errors).toEqual([]);
});

test('two tabs saving at the same moment: one is saved, the other is asked, and nothing is lost (20 times)', async ({ page, context }) => {
  test.setTimeout(300_000);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Same moment', 'empty');
    return window.sfm.getProject()!.id;
  });
  const other = await secondTab(context, id);
  // The other tab saves when this one tells it to; this one saves right after telling it.
  for (const p of [page, other])
    await p.evaluate(() => {
      const w = window as unknown as { go: BroadcastChannel; saving: Promise<boolean> | null };
      w.saving = null;
      w.go = new BroadcastChannel('same-moment');
      w.go.onmessage = () => (w.saving = window.sfm.save());
    });
  const rounds: string[] = [];
  for (let r = 0; r < 20; r++) {
    const at = { x: 1 + (r % 5) * 9, y: 1 + Math.floor(r / 5) * 11 };
    await page.evaluate(({ x, y }) => window.sfm.createRoom(x, y, 4, 4), at);
    await other.evaluate(({ x, y }) => window.sfm.createRoom(x, y + 5, 4, 4), at);
    const [mine, theirs] = await Promise.all([
      page.evaluate(() => {
        const w = window as unknown as { go: BroadcastChannel };
        w.go.postMessage('save');
        return window.sfm.save();
      }),
      other.evaluate(async () => {
        const w = window as unknown as { saving: Promise<boolean> | null };
        while (!w.saving) await new Promise((res) => setTimeout(res, 1));
        const ok = await w.saving;
        w.saving = null;
        return ok;
      }),
    ]);
    const [won, lost] = mine ? [page, other] : [other, page];
    const cellOf = (p: Page, x: number, y: number) => p.evaluate(([x, y]) => window.sfm.getCell(x, y)?.kind, [x, y]);
    const lostAt = lost === page ? at : { x: at.x, y: at.y + 5 };
    const wonAt = won === page ? at : { x: at.x, y: at.y + 5 };
    const asked = mine !== theirs && (await lost.getByText('Saved somewhere else meanwhile').isVisible());
    const keptOpen = (await cellOf(lost, lostAt.x, lostAt.y)) === 'wall' && (await lost.evaluate(() => window.sfm.isDirty()));
    if (mine !== theirs) {
      // The other version is taken, so both tabs go on from the same one.
      await lost.getByRole('button', { name: 'Open the other copy (drop mine)' }).click();
      await expect.poll(() => cellOf(lost, wonAt.x, wonAt.y)).toBe('wall');
    }
    const lostRoomGone = (await cellOf(lost, lostAt.x, lostAt.y)) === 'empty';
    rounds.push(
      [
        mine !== theirs ? 'one saved' : `both ${mine}`,
        asked ? 'the other asked' : 'not asked',
        keptOpen ? 'kept open' : 'lost',
        lostRoomGone ? 'not written' : 'written',
      ].join(', '),
    );
  }
  expect(new Set(rounds)).toEqual(new Set(['one saved, the other asked, kept open, not written']));
});

test.describe('windows that finish their work later', () => {
  test.beforeEach(async ({ page }) => home(page));

  test('Copy from another project, closed with Esc while it works, never closes a drawing opened meanwhile', async ({ page }) => {
    const art = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Has a picture', 'empty');
      const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#aa3300'));
      const id = await sfm.addArt('Red', 'texture', rows, 'wall');
      await sfm.save();
      await sfm.newProject('Copies it', 'empty');
      return id!;
    });
    await openTab(page, 'library');
    await page.getByTestId('lib-copy-from').click();
    await page.getByTestId(`copy-asset-${art}`).check();
    await slowStorage(page);
    await page.getByTestId('copy-assets-go').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('copy-assets')).toBeHidden();
    await page.getByTestId('lib-new-texture').click();
    const canvas = page.getByTestId('pa-canvas');
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // the owner draws
    await expect.poll(() => page.evaluate(() => window.sfm.art().length), { timeout: 30_000 }).toBe(1); // the copy is done
    await page.waitForTimeout(300);
    await expect(page.getByTestId('pixel-art')).toBeVisible();
  });

  test('Bring in maps from another project, closed with Esc while it works, never closes a drawing opened meanwhile', async ({ page }) => {
    const src = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Has a map', 'empty');
      const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#3366aa'));
      const tex = await sfm.addArt('Blue', 'texture', rows, 'wall');
      sfm.createRoom(2, 2, 8, 8, { wall: tex! });
      const f = await sfm.backupFile();
      await sfm.newProject('Brings it in', 'empty');
      return { base64: f.base64 };
    });
    await openTab(page, 'maps');
    await page
      .getByTestId('import-maps-file')
      .setInputFiles({ name: 'Has a map.sfm', mimeType: 'application/octet-stream', buffer: Buffer.from(src.base64, 'base64') });
    const dialog = page.getByTestId('import-parts-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('import-parts-levels').locator('input[type="checkbox"]').first().check();
    await slowStorage(page, 6000);
    await page.getByTestId('import-parts-go').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await openTab(page, 'library');
    await page.getByTestId('lib-new-texture').click();
    const canvas = page.getByTestId('pa-canvas');
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); // the owner draws
    await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.levels.length), { timeout: 30_000 }).toBe(2); // brought in
    await page.waitForTimeout(300);
    await expect(page.getByTestId('pixel-art')).toBeVisible();
  });
});

test('a project open in two tabs: each is told, and a second save asks before replacing anything', async ({ page, context }) => {
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Two tabs', 'empty');
  });
  const other = await context.newPage();
  await other.goto('/'); // reopens the last project: the same one
  await expect(other.getByTestId('editor')).toBeVisible();
  await expect(page.getByText(/open in another tab/).first()).toBeVisible();
  expect(
    await page.evaluate(async () => {
      window.sfm.createRoom(2, 2, 8, 8);
      return window.sfm.save();
    }),
  ).toBe(true);
  const second = await other.evaluate(async () => {
    window.sfm.createRoom(20, 2, 8, 8);
    return window.sfm.save();
  });
  expect(second).toBe(false);
  const question = other.getByTestId('confirm-dialog');
  await expect(question).toContainText('saved in another tab or window after you opened it here');
  await expect(question).not.toContainText(/theirs/i);
  // Dropping this tab's work is the red one; every answer fits on one line.
  await expect(question.getByTestId('confirm-alt')).toHaveText('Open the other copy (drop mine)');
  await expect(question.getByTestId('confirm-alt')).toHaveClass(/btn-danger/);
  const heights = await question.locator('.modal-foot .btn').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
  expect(new Set(heights).size, `button heights ${heights}`).toBe(1);
  await other.getByTestId('confirm-ok').click(); // Save mine as a copy
  await expect
    .poll(() =>
      other.evaluate(() =>
        window.sfm
          .listProjects()
          .map((p) => p.name)
          .sort(),
      ),
    )
    .toEqual(['Two tabs', 'Two tabs (copy)']);
  expect(await other.evaluate(() => [window.sfm.getProject()!.name, window.sfm.getCell(20, 2)?.kind, window.sfm.isDirty()])).toEqual([
    'Two tabs (copy)',
    'wall',
    false,
  ]);
  await other.close();
});

test('two tabs both left unsaved changes: both are offered back, one to recover and one to keep', async ({ page, context }) => {
  test.setTimeout(120_000);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Two copies', 'empty');
    return window.sfm.getProject()!.id;
  });
  const other = await context.newPage();
  await other.goto('/'); // the same project
  await expect(other.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.createRoom(2, 2, 6, 6));
  await expect.poll(() => copies(page, id), { timeout: 30_000 }).toBe(1);
  await page.close(); // the first tab crashes
  await other.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(2); // its own copy: the first one is kept
  await other.close(); // and the second
  const again = await context.newPage();
  await again.goto('/');
  await expect(again.getByTestId('recover-dialog')).toBeVisible();
  await again.getByTestId('recover-accept').click(); // the newest: the second tab's
  await expect(again.getByTestId('recover-dialog')).toBeVisible(); // then the first tab's
  await expect(again.getByTestId('recover-accept')).toHaveCount(0);
  await again.getByTestId('recover-copy').click();
  await expect
    .poll(() =>
      again.evaluate(() =>
        window.sfm
          .listProjects()
          .map((p) => p.name)
          .sort(),
      ),
    )
    .toEqual(['Two copies', 'Two copies (recovered)']);
  expect(await again.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(20, 2)?.kind])).toEqual(['empty', 'wall']);
  const kept = await again.evaluate(async () => {
    await window.sfm.openProject(window.sfm.listProjects().find((p) => p.name.endsWith('(recovered)'))!.id);
    return [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(20, 2)?.kind];
  });
  expect(kept).toEqual(['wall', 'empty']);
  await again.close();
});

test('changes recovered from a tab that crashed before a later save ask before replacing that save', async ({ page, context }) => {
  test.setTimeout(120_000);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Older copy', 'empty');
    return window.sfm.getProject()!.id;
  });
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('editor')).toBeVisible();
  await other.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
  await other.close(); // crashed with unsaved changes
  expect(
    await page.evaluate(async () => {
      window.sfm.createRoom(2, 2, 6, 6);
      return window.sfm.save(); // a later save
    }),
  ).toBe(true);
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await page.getByTestId('recover-accept').click();
  expect(await page.evaluate(() => window.sfm.save())).toBe(false);
  await expect(page.getByTestId('confirm-dialog')).toContainText('saved in another tab or window');
  await page.getByTestId('confirm-alt').click(); // open what is saved: the later save is all there
  await expect.poll(() => page.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(20, 2)?.kind])).toEqual(['wall', 'empty']);
});

test.describe('AI batches and the owner working at the same time', () => {
  test.beforeEach(async ({ page }) => home(page));

  // owner chose to pause editing during AI batches, 2026-12-07: the owner's room tried while the batch runs is
  // refused with a short note; the batch fails and only its own room goes; the room drawn then is its own undo step.
  test('the owner tries to draw while an AI batch runs: refused with a note; the batch fails: only its own room goes', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Owner and AI', 'empty');
      window.sfm.setTool('room');
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    await page.evaluate(() => {
      const w = window as unknown as { aiDone: Promise<string> };
      w.aiDone = window.sfm
        .batch('AI: slow job', async () => {
          window.sfm.createRoom(2, 2, 6, 6);
          await new Promise((r) => setTimeout(r, 2500));
          throw new Error('the AI got something wrong');
        })
        .catch((e: Error) => e.message);
    });
    await dragCells(page, [20, 14], [27, 20]); // the owner tries to draw a room with the Room tool: refused
    await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
    const drawn = await page.evaluate(() => window.sfm.getCell(20, 14)?.kind);
    const msg = await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone);
    await dragCells(page, [20, 14], [27, 20]); // the same room, now
    const after = await page.evaluate(() => ({ owner: window.sfm.getCell(20, 14)?.kind, ai: window.sfm.getCell(2, 2)?.kind, undo: window.sfm.history().undo }));
    expect(drawn).toBe('empty');
    expect(msg).toBe('the AI got something wrong');
    expect(after.ai).toBe('empty');
    expect(after.owner).toBe('wall');
    expect(after.undo.at(-1)).not.toBe('AI: slow job');
    await page.keyboard.press('Control+z'); // the owner's own room has its own undo step
    expect(await page.evaluate(() => window.sfm.getCell(20, 14)?.kind)).toBe('empty');
  });

  // owner chose to pause editing during AI batches, 2026-12-07: the owner's room tried while the batch runs is
  // refused with a short note; the batch succeeds as one undo step; the owner's room drawn after it is its own step.
  test('the owner tries to draw while an AI batch runs: refused with a note; the batch succeeds: one Ctrl+Z takes back the AI’s work only', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Owner and AI', 'empty');
      window.sfm.setTool('room');
    });
    await page.evaluate(() => {
      const w = window as unknown as { aiDone: Promise<string> };
      w.aiDone = window.sfm.batch('AI: two rooms', async () => {
        window.sfm.createRoom(2, 2, 6, 6);
        await new Promise((r) => setTimeout(r, 1500));
        window.sfm.createRoom(2, 20, 6, 6);
        return 'done';
      });
    });
    await dragCells(page, [20, 14], [27, 20]); // refused while the batch runs
    await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
    expect(await page.evaluate(() => window.sfm.getCell(20, 14)?.kind)).toBe('empty');
    expect(await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone)).toBe('done');
    await dragCells(page, [20, 14], [27, 20]); // the owner's room, now
    const undo = await page.evaluate(() => window.sfm.history().undo);
    expect(undo).toEqual(['AI: two rooms', expect.not.stringContaining('AI')]);
    await page.keyboard.press('Control+z'); // the owner's room
    await page.keyboard.press('Control+z'); // the AI's whole work, one step
    const r = await page.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(2, 20)?.kind, window.sfm.getCell(20, 14)?.kind]);
    expect(r).toEqual(['empty', 'empty', 'empty']);
    await page.keyboard.press('Control+y');
    const back = await page.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(2, 20)?.kind, window.sfm.getCell(20, 14)?.kind]);
    expect(back).toEqual(['wall', 'wall', 'empty']);
  });

  // owner chose to pause editing during AI batches, 2026-12-07: while a helper batch that never finishes waits,
  // the owner's room and Ctrl+Z wait with a short note, Ctrl+S still saves, and Stop ends it; then work gets undo steps as before.
  test('a helper batch that never finishes does not leave the editor without undo and hints', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Stuck', 'empty');
      void window.sfm.batch('AI: waiting forever', () => new Promise(() => {}));
      window.sfm.setTool('room');
    });
    await dragCells(page, [20, 14], [27, 20]); // the owner tries to draw a room: it waits, with a note
    await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
    const drawn = await page.evaluate(() => ({ cell: window.sfm.getCell(20, 14)?.kind, history: window.sfm.history() }));
    // Hints are not kept out of sight while it waits: Ctrl+S says it saved.
    await page.keyboard.press('Control+s');
    await expect(page.locator('.toasts')).toContainText('Saved "Stuck"');
    await page.keyboard.press('Control+z'); // Ctrl+Z waits too
    await expect(page.getByTestId('ai-working')).toBeVisible();
    await page.getByTestId('ai-stop').click(); // Stop ends it
    await expect(page.locator('.toasts')).toContainText('Stopped "AI: waiting forever"');
    await dragCells(page, [20, 14], [27, 20]); // the room, now
    const undone0 = await page.evaluate(() => ({ cell: window.sfm.getCell(20, 14)?.kind, history: window.sfm.history() }));
    await page.keyboard.press('Control+z');
    const undone = await page.evaluate(() => ({ cell: window.sfm.getCell(20, 14)?.kind, history: window.sfm.history() }));
    await dragCells(page, [30, 14], [36, 20]); // later work gets undo steps as before
    const later = await page.evaluate(() => ({ cell: window.sfm.getCell(30, 14)?.kind, history: window.sfm.history() }));
    expect(drawn).toEqual({ cell: 'empty', history: { undo: [], redo: [] } });
    expect(undone0).toEqual({ cell: 'wall', history: { undo: [expect.any(String)], redo: [] } });
    expect(undone).toEqual({ cell: 'empty', history: { undo: [], redo: [expect.any(String)] } });
    expect(later).toEqual({ cell: 'wall', history: { undo: [expect.any(String)], redo: [] } });
    await page.keyboard.press('Control+z');
    expect(await page.evaluate(() => window.sfm.getCell(30, 14)?.kind)).toBe('empty');
  });

  const cellsNow = (page: Page) => page.evaluate(() => ({ ai: window.sfm.getCell(2, 2)?.kind, owner: window.sfm.getCell(20, 14)?.kind }));

  // owner chose to pause editing during AI batches, 2026-12-07: the owner's room tried while the AI's save is
  // written is refused with a short note; the batch fails; the room drawn then stays, and undo and redo never bring the AI's back.
  test('the owner tries to draw while an AI batch waits for a slow save: refused with a note; the batch fails: the owner’s room drawn then stays', async ({ page }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Slow save', 'empty');
      window.sfm.setTool('room');
    });
    await slowStorage(page);
    await page.evaluate(() => {
      const w = window as unknown as { aiDone: Promise<string> };
      w.aiDone = window.sfm
        .batch('AI: room, save, fail', async () => {
          window.sfm.createRoom(2, 2, 6, 6);
          await window.sfm.save();
          throw new Error('the AI got something wrong');
        })
        .catch((e: Error) => e.message);
    });
    await dragCells(page, [20, 14], [27, 20]); // the owner tries to draw while the save is being written: refused
    await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
    expect(await cellsNow(page)).toEqual({ ai: 'wall', owner: 'empty' });
    const msg = await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone);
    expect(await cellsNow(page)).toEqual({ ai: 'empty', owner: 'empty' });
    await dragCells(page, [20, 14], [27, 20]); // the owner's room, now
    const after = await page.evaluate(() => ({ owner: window.sfm.getCell(20, 14)?.kind, ai: window.sfm.getCell(2, 2)?.kind, undo: window.sfm.history().undo }));
    expect(msg).toBe('the AI got something wrong');
    expect(after).toEqual({ owner: 'wall', ai: 'empty', undo: [expect.not.stringContaining('AI')] });
    // Undo and redo afterwards never bring the failed batch's room back.
    const seen = [];
    for (const key of ['Control+z', 'Control+y', 'Control+z']) {
      await page.keyboard.press(key);
      seen.push(await cellsNow(page));
    }
    expect(seen).toEqual([
      { ai: 'empty', owner: 'empty' },
      { ai: 'empty', owner: 'wall' },
      { ai: 'empty', owner: 'empty' },
    ]);
  });

  // owner chose to pause editing during AI batches, 2026-12-07: while a batch that saved keeps waiting, the
  // owner's room and Ctrl+Z wait with a short note; when it finishes it is one undo step, and the owner's room drawn then is its own.
  test('the owner tries to draw while an AI batch that saved keeps waiting: refused with a note; it finishes: Ctrl+Z takes back the owner’s room first, then the AI’s', async ({
    page,
  }) => {
    await page.evaluate(async () => {
      await window.sfm.newProject('Save and wait', 'empty');
      window.sfm.setTool('room');
    });
    await slowStorage(page);
    await page.evaluate(() => {
      const w = window as unknown as { saved: Promise<boolean>; release: () => void };
      let saved!: (ok: boolean) => void;
      w.saved = new Promise((r) => (saved = r));
      void window.sfm
        .batch('AI: room, save, wait', async () => {
          window.sfm.createRoom(2, 2, 6, 6);
          saved(await window.sfm.save());
          await new Promise<void>((r) => (w.release = r)); // waits for an answer that has not come
        })
        .catch(() => {});
    });
    await dragCells(page, [20, 14], [27, 20]); // the owner tries to draw while the save is being written: refused
    await expect(page.locator('.toast', { hasText: 'is still working. Wait for it to finish, or press Stop.' }).first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved)).toBe(true);
    await page.keyboard.press('Control+z'); // waits too
    const waiting = await cellsNow(page);
    await page.evaluate(() => (window as unknown as { release: () => void }).release()); // the answer comes: it finishes
    await expect(page.getByTestId('ai-working')).toHaveCount(0);
    await dragCells(page, [20, 14], [27, 20]); // the owner's room, now
    const seen = [await cellsNow(page)];
    for (const key of ['Control+z', 'Control+z', 'Control+y', 'Control+y']) {
      await page.keyboard.press(key);
      seen.push(await cellsNow(page));
    }
    expect(waiting).toEqual({ ai: 'wall', owner: 'empty' });
    expect(seen).toEqual([
      { ai: 'wall', owner: 'wall' },
      { ai: 'wall', owner: 'empty' },
      { ai: 'empty', owner: 'empty' },
      { ai: 'wall', owner: 'empty' },
      { ai: 'wall', owner: 'wall' },
    ]);
  });

  test('a second request that does not wait, made while the first waits, is its own undo step and stays when the first fails', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Two requests', 'empty');
      const one = sfm
        .batch('AI: request one', async () => {
          sfm.createRoom(2, 2, 6, 6);
          await new Promise((res) => setTimeout(res, 300));
          throw new Error('request one failed');
        })
        .catch((e: Error) => e.message);
      await new Promise((res) => setTimeout(res, 50));
      sfm.batch('AI: request two', () => sfm.createRoom(20, 2, 6, 6));
      const failed = await one;
      const kept = { one: sfm.getCell(2, 2)?.kind, two: sfm.getCell(20, 2)?.kind, undo: sfm.history().undo };
      const changes = sfm.changes().map((c) => [c.label, c.ok]);
      sfm.undo();
      return { failed, kept, changes, afterUndo: [sfm.getCell(2, 2)?.kind, sfm.getCell(20, 2)?.kind] };
    });
    expect(r).toEqual({
      failed: 'request one failed',
      kept: { one: 'empty', two: 'wall', undo: ['AI: request two'] },
      changes: [
        ['AI: request two', true],
        ['AI: request one', false],
      ],
      afterUndo: ['empty', 'empty'],
    });
  });

  test('a batch that returns a promise without async is refused while another waits, and what it did is taken back', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Promise', 'empty');
      const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
      const first = sfm.batch('AI: first', async () => {
        sfm.createRoom(2, 2, 6, 6);
        await sleep(300);
        return 'first done';
      });
      const second = sfm
        .batch('AI: second', () => {
          sfm.createRoom(20, 2, 6, 6);
          return sleep(50).then(() => 'second done');
        })
        .catch((e: Error) => e.message);
      const right = sfm.getCell(20, 2)?.kind;
      return { first: await first, second: await second, right, cells: [sfm.getCell(2, 2)?.kind, sfm.getCell(20, 2)?.kind], undo: sfm.history().undo };
    });
    expect(r.second).toMatch(/another batch, "AI: first", is still running/);
    expect(r).toMatchObject({ first: 'first done', right: 'empty', cells: ['wall', 'empty'], undo: ['AI: first'] });
  });

  test('two async batches at once: the second is refused, and the first undoes only its own changes', async ({ page }) => {
    const errors = collectErrors(page);
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Batches', 'empty');
      const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
      const a = sfm
        .batch('A', async () => {
          sfm.createRoom(2, 2, 6, 6);
          await wait(100);
          throw new Error('A failed');
        })
        .catch((e: Error) => e.message);
      const b = sfm
        .batch('B', async () => {
          sfm.createRoom(20, 2, 6, 6);
          await wait(300);
          return 'B ok';
        })
        .catch((e: Error) => e.message);
      const out = await Promise.all([a, b]);
      return { out, aRoom: sfm.getCell(3, 3)?.kind, bRoom: sfm.getCell(21, 3)?.kind, undo: sfm.history().undo };
    });
    expect(r.out[0]).toBe('A failed');
    expect(r.out[1]).toMatch(/another batch, "A", is still running/);
    expect({ aRoom: r.aRoom, bRoom: r.bRoom, undo: r.undo }).toEqual({ aRoom: 'empty', bRoom: 'empty', undo: [] });
    expect(errors).toEqual([]);
  });

  test('two overlapping async batches: one finishing fine keeps its room when the other is refused', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Overlap', 'empty');
      const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
      const one = sfm.batch('AI: one', async () => {
        sfm.createRoom(2, 2, 6, 6);
        await sleep(300);
        return 'one done';
      });
      const two = sfm
        .batch('AI: two', async () => {
          await sleep(50);
          sfm.createRoom(20, 2, 6, 6);
          await sleep(500);
          throw new Error('two failed');
        })
        .catch((e: Error) => e.message);
      return { a: await one, b: await two, one: sfm.getCell(2, 2)?.kind, two: sfm.getCell(20, 2)?.kind, undo: sfm.history().undo };
    });
    expect(r.a).toBe('one done');
    expect(r.two).toBe('empty');
    expect(r.one).toBe('wall');
    expect(r.undo).toEqual(['AI: one']);
  });

  test('batches inside an async batch: with the sfm it is given, after an await', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Nested', 'empty');
      const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
      const out = await sfm.batch('AI: outer', async (s) => {
        await sleep(30);
        await s.batch('AI: inner', async () => {
          await sleep(30);
          s.createRoom(2, 2, 6, 6);
        });
        s.batch('AI: plain', () => s.createRoom(20, 2, 6, 6));
        const failed = await s
          .batch('AI: wrong', async () => {
            s.createRoom(2, 20, 6, 6);
            await sleep(30);
            throw new Error('wrong');
          })
          .catch((e: Error) => e.message);
        return failed;
      });
      return { out, cells: [sfm.getCell(2, 2)?.kind, sfm.getCell(20, 2)?.kind, sfm.getCell(2, 20)?.kind], undo: sfm.history().undo };
    });
    expect(r).toEqual({ out: 'wrong', cells: ['wall', 'wall', 'empty'], undo: ['AI: outer'] });
  });

  test('a synchronous batch around an async one: the inner failure takes back only its own room', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Sync outer', 'empty');
      const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
      let inner: Promise<string> = Promise.resolve('');
      sfm.batch('AI: outer', () => {
        inner = sfm
          .batch('AI: inner', async () => {
            sfm.createRoom(2, 2, 6, 6);
            await sleep(100);
            throw new Error('inner failed');
          })
          .catch((e: Error) => e.message);
        sfm.createRoom(20, 2, 6, 6);
      });
      const msg = await inner;
      return { msg, inner: sfm.getCell(2, 2)?.kind, outer: sfm.getCell(20, 2)?.kind, undo: sfm.history().undo };
    });
    expect(r).toEqual({ msg: 'inner failed', inner: 'empty', outer: 'wall', undo: ['AI: outer'] });
  });
});

test.describe('playing', () => {
  async function playing(page: Page): Promise<void> {
    await home(page);
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Quick saves', 'empty');
      sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
      sfm.placePlayerStart(4, 6, 0);
      sfm.placeThing(12, 6, 'exit');
      sfm.story.addCutscene('Long look', [{ do: 'wait', seconds: 20 }]);
      sfm.setLift([{ x: 8, y: 4 }], { to: 6, wait: 1, speed: 2, touch: true });
      await sfm.save(); // nothing unsaved, so the editor does not ask before a reload
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  }

  /** Record whether the game kept F5 for itself or left it to the browser, which reloads the page. */
  async function pressF5(page: Page): Promise<string> {
    let navigated = false;
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) navigated = true;
    });
    await page.evaluate(() => {
      const w = window as unknown as { f5: boolean[] };
      w.f5 = [];
      window.addEventListener('keydown', (e) => e.code === 'F5' && w.f5.push(e.defaultPrevented));
    });
    await page.keyboard.press('F5');
    await page.waitForTimeout(400);
    if (navigated) return 'page reloaded';
    const rec = await page.evaluate(() => (window as unknown as { f5: boolean[] }).f5);
    return rec.length && rec.every(Boolean) ? 'kept by the game' : 'left to the browser (reload)';
  }

  test('F5 while playing, during a cutscene and on the end-of-map screen does not reload the page', async ({ page }) => {
    await playing(page);
    expect(await pressF5(page)).toBe('kept by the game');
    const id = await page.evaluate(() => window.sfm.getLevel()!.story.cutscenes[0].id);
    expect(await page.evaluate((id) => window.sfm.play.playCutscene(id), id)).toBe(true);
    expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(false); // as documented
    expect(await pressF5(page)).toBe('kept by the game');
    await page.evaluate(() => window.sfm.play.skipCutscene());
    const s = await page.evaluate(() => {
      window.sfm.play.teleport(12.5, 6.5);
      return window.sfm.play.simulate({}, 0.5);
    });
    expect(s.finished).toBe(true);
    expect(await pressF5(page)).toBe('kept by the game');
  });

  test('quick save on a moving lift, then load: the player is back on the lift', async ({ page }) => {
    const errors = collectErrors(page);
    await playing(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(8.5, 4.5);
      p.simulate({}, 1.2); // the lift is on its way up
      const at = p.state()!;
      const saved = p.quickSave();
      p.simulate({}, 6); // up, wait, back down
      const back = p.quickLoad()!;
      const later = p.simulate({}, 0.5);
      return { saved, zSaved: at.z, zLoaded: back.z, zLater: later.z };
    });
    expect(r.saved).toBe(true);
    expect(r.zLoaded).toBeCloseTo(r.zSaved, 3);
    expect(r.zLater).toBeGreaterThan(r.zSaved); // still riding up
    expect(errors).toEqual([]);
  });
});
