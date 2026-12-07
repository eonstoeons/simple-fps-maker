/**
 * Critic 2 (saving): held-out tests the builder never saw. Each states what SHOULD happen for the
 * owner; a failure is a bug.
 */
import * as path from 'path';
import { crc32, deflateRawSync, deflateSync } from 'zlib';
import { chromium, expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells, openTab } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
}

type Rec = { id: string; tab?: string; savedAt: number; project: { name: string; levels: { floors: { width: number; cells: { kind: string }[] }[] }[] } };

/** Every recovery copy of a project (the old key, or one per tab). */
async function recs(page: Page, id: string): Promise<Rec[]> {
  return page.evaluate(
    (id) =>
      new Promise<Rec[]>((resolve) => {
        const r = indexedDB.open('simple-fps-maker', 1);
        r.onsuccess = () => {
          const db = r.result;
          const g = db.transaction('autosave').objectStore('autosave').getAll();
          g.onsuccess = () => {
            db.close();
            resolve((g.result as Rec[]).filter((x) => x.id === id || x.id.startsWith(`${id}~`)));
          };
        };
      }),
    id,
  );
}

/** For each recovery copy: which of these cells of the first floor are walls ("A", "B"… for each cell given, "-" if not). */
async function copyRooms(page: Page, id: string, cells: [number, number][]): Promise<string[]> {
  return (await recs(page, id))
    .map((rec) => {
      const f = rec.project.levels[0].floors[0];
      return cells.map(([x, y], i) => (f.cells[y * f.width + x].kind === 'wall' ? String.fromCharCode(65 + i) : '-')).join('');
    })
    .sort();
}

async function storedKinds(page: Page, id: string, cells: [number, number][]): Promise<string[] | null> {
  return page.evaluate(
    ({ id, cells }) =>
      new Promise<string[] | null>((resolve) => {
        const r = indexedDB.open('simple-fps-maker', 1);
        r.onsuccess = () => {
          const db = r.result;
          const g = db.transaction('data').objectStore('data').get(id);
          g.onsuccess = () => {
            db.close();
            const rec = g.result as { project: { levels: { floors: { width: number; cells: { kind: string }[] }[] }[] } } | undefined;
            if (!rec) return resolve(null);
            const f = rec.project.levels[0].floors[0];
            resolve(cells.map(([x, y]) => f.cells[y * f.width + x].kind));
          };
        };
      }),
    { id, cells },
  );
}

/** Keep browser storage busy until window.release is set (a slow disk, or a very big project). */
async function holdStorage(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((started) => {
        const w = window as unknown as { release: boolean };
        w.release = false;
        const r = indexedDB.open('simple-fps-maker', 1);
        r.onsuccess = () => {
          const tx = r.result.transaction('meta', 'readwrite');
          const store = tx.objectStore('meta');
          const spin = () => {
            if (!w.release) store.count().onsuccess = spin;
          };
          spin();
          started();
        };
      }),
  );
}
const release = (page: Page) => page.evaluate(() => ((window as unknown as { release: boolean }).release = true));

/** The walls at the AI's room (40,2), the owner's room (20,14) and another (2,2). */
const kinds = (page: Page) => page.evaluate(() => ({ ai: window.sfm.getCell(40, 2)?.kind, owner: window.sfm.getCell(20, 14)?.kind }));

/** A real PNG of w × h pixels (tiny on disk however wide it is). */
function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h, 0xff);
  for (let y = 0; y < h; y++) raw[y * (w * 4 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A short real WAV (silence). */
function wav(seconds = 0.5): Buffer {
  const rate = 8000;
  const n = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
}

function zipOf(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const body = deflateRawSync(e.data);
    const crc = crc32(e.data);
    const name = Buffer.from(e.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ------------------------------------------------------------------ AI batches and slow saves: undo afterwards

test.describe('an AI batch that saves while the owner draws', () => {
  test.beforeEach(async ({ page }) => home(page));

  test('the batch fails after a slow save: Ctrl+Z then takes back only the owner’s room, and the AI’s room never comes back', async ({ page }) => {
    const errors = collectErrors(page);
    await page.evaluate(async () => {
      await window.sfm.newProject('Undo after a slow save', 'empty');
      window.sfm.setTool('room');
    });
    await holdStorage(page);
    await page.evaluate(() => {
      const w = window as unknown as { aiDone: Promise<string> };
      w.aiDone = window.sfm
        .batch('AI: room, save, fail', async () => {
          window.sfm.createRoom(40, 2, 6, 6);
          await window.sfm.save();
          throw new Error('the AI got something wrong');
        })
        .catch((e: Error) => e.message);
    });
    await dragCells(page, [20, 14], [27, 20]); // the owner draws while the AI's save waits
    await release(page);
    expect(await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone)).toBe('the AI got something wrong');
    expect(await kinds(page)).toEqual({ ai: 'empty', owner: 'wall' });
    expect(await page.evaluate(() => window.sfm.history().undo)).toEqual(['Draw room']);
    await page.keyboard.press('Control+z'); // the owner takes back their room
    const undone = await kinds(page);
    await page.keyboard.press('Control+y');
    const redone = await kinds(page);
    console.log(JSON.stringify({ undone, redone }));
    expect(undone).toEqual({ ai: 'empty', owner: 'empty' }); // the failed AI's room must not come back
    expect(redone).toEqual({ ai: 'empty', owner: 'wall' });
    expect(errors).toEqual([]);
  });

  test('the batch saved slowly and still waits; the owner drew meanwhile; Ctrl+Z takes back the owner’s room first, the AI’s room is its own step', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.evaluate(async () => {
      await window.sfm.newProject('Ctrl+Z after a slow save', 'empty');
      window.sfm.setTool('room');
    });
    await holdStorage(page);
    await page.evaluate(() => {
      const w = window as unknown as { saved: unknown };
      void window.sfm.batch('AI: room, save, wait', async () => {
        window.sfm.createRoom(40, 2, 6, 6);
        w.saved = await window.sfm.save();
        await new Promise(() => {}); // the AI waits for its next answer
      });
    });
    await dragCells(page, [20, 14], [27, 20]); // the owner draws while the AI's save waits
    await release(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { saved: unknown }).saved)).toBe(true);
    expect(await kinds(page)).toEqual({ ai: 'wall', owner: 'wall' });
    await page.keyboard.press('Control+z'); // ends the waiting batch, and takes back the last step: the owner's room
    const first = await kinds(page);
    await page.keyboard.press('Control+z');
    const second = await kinds(page);
    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+y');
    const back = await kinds(page);
    console.log(JSON.stringify({ first, second, back }));
    expect(first).toEqual({ ai: 'wall', owner: 'empty' });
    expect(second).toEqual({ ai: 'empty', owner: 'empty' });
    expect(back).toEqual({ ai: 'wall', owner: 'wall' });
    expect(errors).toEqual([]);
  });
});

// ------------------------------------------------------------------ pictures and sounds

test('an Animation studio file (.sfmsprite) whose layer is 8193 pixels wide is refused before it is decoded, saying why', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Wide layer', 'empty');
    // Count every picture the browser is asked to decode, and how wide it was.
    const w = window as unknown as { decoded: number[] };
    w.decoded = [];
    const Real = window.Image;
    class Counted extends Real {
      constructor(...a: ConstructorParameters<typeof Image>) {
        super(...a);
        this.addEventListener('load', () => w.decoded.push(this.naturalWidth));
      }
    }
    (window as unknown as { Image: typeof Image }).Image = Counted;
    const realBitmap = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      const b = await (realBitmap as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
      w.decoded.push(b.width);
      return b;
    };
  });
  const file = JSON.stringify({
    format: 'sfm-studio',
    version: 1,
    name: 'Wide',
    sheet: { frameW: 32, frameH: 32, animations: [{ name: 'idle', frames: [0], fps: 8, loop: true }] },
    studio: { kind: 'sprite', frames: 1, palette: [], layers: [{ name: 'Layer 1', visible: true, opacity: 1, png: `data:image/png;base64,${png(8193, 32).toString('base64')}` }] },
  });
  await openTab(page, 'library');
  await page.getByTestId('lib-new-animation').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('st-open').click();
  await (await chooser).setFiles({ name: 'wide.sfmsprite', mimeType: 'application/json', buffer: Buffer.from(file) });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => ({
    decoded: (window as unknown as { decoded: number[] }).decoded,
    said: [...document.querySelectorAll('.toast, [role="alert"], [data-testid="notice-dialog"], .st-error, .error')].map((e) => e.textContent ?? '').join(' | '),
  }));
  console.log(JSON.stringify(r));
  expect(r.decoded.filter((w) => w > 8192)).toEqual([]); // never decoded
  expect(r.said).toMatch(/8192|too (big|wide)/i); // and the owner is told why
  expect(errors).toEqual([]);
});

test('a sound that finishes importing while the owner is drawing a room is added, or the owner is told it was not', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Sound while drawing', 'empty');
    window.sfm.setTool('room');
    // A long sound takes a moment to read (here: 1.5 s).
    const proto = BaseAudioContext.prototype as unknown as { decodeAudioData: (b: ArrayBuffer) => Promise<AudioBuffer> };
    const real = proto.decodeAudioData;
    proto.decodeAudioData = function (this: BaseAudioContext, b: ArrayBuffer) {
      return new Promise<void>((r) => setTimeout(r, 1500)).then(() => real.call(this, b));
    };
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sound').click();
  await (await chooser).setFiles({ name: 'Door creak.wav', mimeType: 'audio/wav', buffer: wav() });
  // The owner starts drawing a room at once and takes a few seconds over it.
  const a = await cellPoint(page, 20, 14);
  const b = await cellPoint(page, 27, 20);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / 30, a.y + ((b.y - a.y) * i) / 30);
    await page.waitForTimeout(100);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => ({
    sounds: window.sfm
      .getProject()!
      .assets.filter((x) => x.kind === 'sound')
      .map((x) => x.name),
    room: window.sfm.getCell(20, 14)?.kind,
    log: [...document.querySelectorAll('.toast')].map((e) => e.textContent ?? ''),
  }));
  console.log(JSON.stringify(r));
  expect(r.room).toBe('wall');
  const toldNotAdded = r.log.some((t) => /not added|try again|could not/i.test(t));
  expect(r.sounds.includes('Door creak') || toldNotAdded).toBe(true);
  // And never "Added" for a sound that is not there.
  if (!r.sounds.includes('Door creak')) expect(r.log.some((t) => /Added sound/.test(t))).toBe(false);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ Ctrl+S during a slow save

test('Ctrl+S pressed three times while a slow save writes, with drawing in between: everything ends up saved', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Three saves', 'empty');
    window.sfm.setTool('room');
    return window.sfm.getProject()!.id;
  });
  await dragCells(page, [2, 2], [8, 8]);
  await holdStorage(page);
  await page.keyboard.press('Control+s');
  await dragCells(page, [20, 2], [27, 8]);
  await page.keyboard.press('Control+s');
  await dragCells(page, [40, 2], [46, 8]);
  await page.keyboard.press('Control+s');
  await release(page);
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty()), { timeout: 10_000 }).toBe(false);
  expect(await storedKinds(page, id, [[2, 2], [20, 2], [40, 2]])).toEqual(['wall', 'wall', 'wall']);
  await expect(page.getByTestId('save-status')).not.toContainText(/unsaved/i);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ recovery copies: many tabs

test('three tabs: two crash and one stays open; the project opened again offers just the two crashed copies, newest first, and loses nothing', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Three tabs', 'empty');
    return window.sfm.getProject()!.id;
  });
  const b = await context.newPage();
  await b.goto('/');
  await expect(b.getByTestId('editor')).toBeVisible();
  const c = await context.newPage();
  await c.goto('/');
  await expect(c.getByTestId('editor')).toBeVisible();
  const cells: [number, number][] = [
    [2, 2],
    [20, 2],
    [40, 2],
  ];
  // Each tab draws its own room; each tab's recovery copy is written.
  await page.evaluate(() => window.sfm.createRoom(2, 2, 6, 6));
  await expect.poll(() => copyRooms(c, id, cells), { timeout: 20_000 }).toEqual(['A--']);
  await b.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(() => copyRooms(c, id, cells), { timeout: 20_000 }).toEqual(['-B-', 'A--']);
  await c.evaluate(() => window.sfm.createRoom(40, 2, 6, 6));
  await expect.poll(() => copyRooms(c, id, cells), { timeout: 20_000 }).toEqual(['--C', '-B-', 'A--']);
  // A and B crash; C stays open with its unsaved room.
  await page.close();
  await b.close();
  const d = await context.newPage();
  const errorsD = collectErrors(d);
  await d.goto('/');
  await expect(d.getByTestId('recover-dialog')).toBeVisible();
  const walls = () => d.evaluate(() => [2, 20, 40].map((x) => (window.sfm.getCell(x, 2)?.kind === 'wall' ? 'X' : '-')).join(''));
  // The newest first: B's. Recover it.
  await expect(d.getByTestId('recover-accept')).toBeVisible();
  await d.getByTestId('recover-accept').click();
  expect(await walls()).toBe('-X-');
  // Then A's: it cannot be recovered over B's, only kept or discarded.
  await expect(d.getByTestId('recover-dialog')).toBeVisible();
  await expect(d.getByTestId('recover-accept')).toHaveCount(0);
  await expect(d.getByTestId('recover-copy')).toBeVisible();
  await expect(d.getByTestId('recover-discard')).toBeVisible();
  await d.getByTestId('recover-copy').click();
  // C's copy is never offered: C is still open.
  await d.waitForTimeout(1000);
  await expect(d.getByTestId('recover-dialog')).toBeHidden();
  await expect.poll(() => d.evaluate(() => window.sfm.listProjects().map((p) => p.name).sort())).toEqual(['Three tabs', 'Three tabs (recovered)']);
  // Nothing was thrown away: C's copy and D's own copy (of B's room) are in storage; A's room is in the new project.
  await expect.poll(() => copyRooms(d, id, cells), { timeout: 20_000 }).toEqual(['--C', '-B-']);
  expect(await c.evaluate(() => [window.sfm.getCell(40, 2)?.kind, window.sfm.isDirty()])).toEqual(['wall', true]);
  const kept = d.evaluate(() => window.sfm.listProjects().find((p) => p.name.endsWith('(recovered)'))!.id);
  expect(await storedKinds(d, await kept, cells)).toEqual(['wall', 'empty', 'empty']);
  // D is reloaded (it crashed with B's recovered room): only its own copy is offered, and it can be recovered.
  d.on('dialog', (x) => void x.accept());
  await d.reload();
  await expect(d.getByTestId('recover-dialog')).toBeVisible();
  await expect(d.getByTestId('recover-accept')).toBeVisible();
  await d.getByTestId('recover-accept').click();
  expect(await walls()).toBe('-X-');
  await d.waitForTimeout(1000);
  await expect(d.getByTestId('recover-dialog')).toBeHidden(); // C still open: its copy is not offered
  // C now crashes too: D reloaded is offered C's room as well.
  await c.close();
  await expect.poll(() => copyRooms(d, id, cells), { timeout: 20_000 }).toEqual(['--C', '-B-']);
  await d.reload();
  await expect(d.getByTestId('recover-dialog')).toBeVisible();
  const offered: string[] = [];
  for (let i = 0; i < 3 && (await d.getByTestId('recover-dialog').isVisible()); i++) {
    offered.push(await d.getByTestId('recover-dialog').innerText());
    if (i === 0) await d.getByTestId('recover-accept').click();
    else await d.getByTestId('recover-copy').click();
    await d.waitForTimeout(600);
  }
  expect(offered.length).toBe(2);
  expect(await d.evaluate(() => window.sfm.listProjects().length)).toBe(3);
  expect([...errors, ...errorsD]).toEqual([]);
});

test('a browser restart: both tabs’ unsaved rooms are offered; the one recovered is offered again after another restart', async ({}, info) => {
  test.setTimeout(150_000);
  const dir = path.resolve('.agents/critic4-ss', `profile-${Date.now()}`);
  const launch = () =>
    chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, baseURL: info.project.use.baseURL, viewport: { width: 1600, height: 940 } });
  let ctx = await launch();
  const a = ctx.pages()[0] ?? (await ctx.newPage());
  await home(a);
  await expect(a.getByText('Opening browser storage…')).toHaveCount(0); // a new profile takes a moment to open its storage
  const id = await a.evaluate(async () => {
    await window.sfm.newProject('Restart', 'empty');
    return window.sfm.getProject()!.id;
  });
  const b = await ctx.newPage();
  await b.goto('/');
  await expect(b.getByTestId('editor')).toBeVisible();
  const cells: [number, number][] = [
    [2, 2],
    [20, 2],
  ];
  await a.evaluate(() => window.sfm.createRoom(2, 2, 6, 6));
  await expect.poll(() => copyRooms(b, id, cells), { timeout: 20_000 }).toEqual(['A-']);
  await b.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(() => copyRooms(b, id, cells), { timeout: 20_000 }).toEqual(['-B', 'A-']);
  await ctx.close(); // the browser is closed with both tabs open
  ctx = await launch();
  const c = ctx.pages()[0] ?? (await ctx.newPage());
  await c.goto('/');
  await expect(c.getByTestId('recover-dialog')).toBeVisible();
  await c.getByTestId('recover-accept').click();
  await expect(c.getByTestId('recover-dialog')).toBeVisible();
  await c.getByTestId('recover-copy').click();
  await expect.poll(() => c.evaluate(() => window.sfm.listProjects().length)).toBe(2);
  const here = await c.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(20, 2)?.kind]);
  expect(here).toEqual(['empty', 'wall']);
  await expect.poll(() => copyRooms(c, id, cells), { timeout: 20_000 }).toEqual(['-B']);
  await ctx.close(); // closed again before saving
  ctx = await launch();
  const d = ctx.pages()[0] ?? (await ctx.newPage());
  await d.goto('/');
  await expect(d.getByTestId('recover-dialog')).toBeVisible();
  await d.getByTestId('recover-accept').click();
  expect(await d.evaluate(() => [window.sfm.getCell(2, 2)?.kind, window.sfm.getCell(20, 2)?.kind])).toEqual(['empty', 'wall']);
  // Saving it asks nothing (nothing was saved since it began) and stores it.
  await d.keyboard.press('Control+s');
  await expect.poll(() => d.evaluate(() => window.sfm.isDirty())).toBe(false);
  await expect(d.getByTestId('confirm-dialog')).toBeHidden();
  expect(await storedKinds(d, id, cells)).toEqual(['empty', 'wall']);
  await ctx.close();
});

test('a recovery copy in the format from before (one per project, no tab) is still offered, recovered and saved without a needless question', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Old copy', 'empty');
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  // Write the old kind of recovery copy: stored under the project's id, with no tab and no base.
  await page.evaluate(async () => {
    const p = JSON.parse(JSON.stringify(window.sfm.getProject()));
    const f = p.levels[0].floors[0];
    window.sfm.createRoom(2, 2, 6, 6);
    p.levels[0].floors[0] = { ...f, cells: JSON.parse(JSON.stringify(window.sfm.getProject()!.levels[0].floors[0].cells)) };
    window.sfm.undo();
    await new Promise<void>((resolve) => {
      const r = indexedDB.open('simple-fps-maker', 1);
      r.onsuccess = () => {
        const tx = r.result.transaction('autosave', 'readwrite');
        tx.objectStore('autosave').put({ id: p.id, project: p, savedAt: Date.now() });
        tx.oncomplete = () => {
          r.result.close();
          resolve();
        };
      };
    });
  });
  expect((await recs(page, id)).map((r) => r.id)).toEqual([id]);
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await page.getByTestId('recover-accept').click();
  expect(await page.evaluate(() => window.sfm.getCell(2, 2)?.kind)).toBe('wall');
  // The old copy becomes this tab's own; then saving asks nothing and keeps the room.
  await expect.poll(async () => (await recs(page, id)).map((r) => (r.id === id ? 'old' : 'tab')), { timeout: 15_000 }).toEqual(['tab']);
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await expect(page.getByTestId('confirm-dialog')).toBeHidden();
  expect(await storedKinds(page, id, [[2, 2]])).toEqual(['wall']);
  expect(await recs(page, id)).toEqual([]);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ the map limit, old big projects

test('an old project with 600 maps opens whole; Duplicate there is refused with a note and nothing is lost; 1200 maps opens with a note', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await home(page);
  const make = (count: number, pid: string) =>
    page.evaluate(
      async ({ count, pid }) => {
        const sfm = window.sfm;
        if (!sfm.getProject()) await sfm.newProject('Template', 'empty');
        const p = JSON.parse(JSON.stringify(sfm.getProject()));
        const tiny = { ...p.levels[0], width: 16, height: 16 };
        const cells = Array.from({ length: 256 }, () => ({ kind: 'empty' }));
        const levels = Array.from({ length: count }, (_, i) => ({
          ...JSON.parse(JSON.stringify(tiny)),
          id: `lvl_m${i}`,
          name: `Map ${i}`,
          floors: [{ ...tiny.floors[0], id: `flr_m${i}`, width: 16, height: 16, cells, things: [] }],
        }));
        return JSON.stringify({ ...p, id: pid, name: `${count} maps`, levels, settings: { ...p.settings, startLevelId: 'lvl_m0' } });
      },
      { count, pid },
    );
  const json600 = await make(600, 'prj_six_hundred');
  const json1200 = await make(1200, 'prj_twelve_hundred');
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('import-input').setInputFiles({ name: 'six-hundred.sfm', mimeType: 'application/octet-stream', buffer: zipOf([{ name: 'project.json', data: Buffer.from(json600) }]) });
  await expect(page.getByTestId('editor').or(page.getByTestId('notice-dialog')).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const notice600 = (await page.getByTestId('notice-dialog').isVisible()) ? await page.getByTestId('notice-dialog').innerText() : '';
  expect(notice600).not.toMatch(/left out/);
  if (notice600) await page.getByTestId('notice-dialog').getByRole('button', { name: 'OK' }).click();
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(600);
  // Duplicate a map by hand: refused with a note; no map is lost.
  await openTab(page, 'maps');
  const row = page.getByTestId('map-row').first();
  await row.click({ button: 'right' });
  const dup = page.getByRole('menuitem', { name: /Duplicate/ }).or(page.getByText('Duplicate', { exact: true }));
  if (await dup.first().isVisible()) await dup.first().click();
  else await page.evaluate(() => window.sfm.duplicateMap?.(window.sfm.getProject()!.levels[0].id));
  await page.waitForTimeout(500);
  const toasts = await page.locator('.toast').allInnerTexts();
  console.log(JSON.stringify({ toasts }));
  expect(toasts.join(' ')).toMatch(/up to 500 maps/);
  expect(await page.evaluate(() => [window.sfm.getProject()!.levels.length, window.sfm.isDirty()])).toEqual([600, false]);
  // Save and reopen: still 600.
  await page.evaluate(async () => {
    window.sfm.createRoom(2, 2, 6, 6);
    await window.sfm.save();
  });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(600);
  // 1200 maps: opens, and says that maps were left out.
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('import-input').setInputFiles({ name: 'twelve-hundred.sfm', mimeType: 'application/octet-stream', buffer: zipOf([{ name: 'project.json', data: Buffer.from(json1200) }]) });
  await expect(page.getByTestId('notice-dialog')).toContainText(/left out/, { timeout: 20_000 });
  expect(errors).toEqual([]);
});
