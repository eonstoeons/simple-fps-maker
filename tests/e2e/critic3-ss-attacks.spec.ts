/**
 * Critic 3 (saving and shell): attacks. Each states what SHOULD happen for the owner; a failure is a bug.
 * Probes print what they saw (JSON) so a failure can be read without a trace.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, openTab } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}

/** The kinds of these cells of the first floor of the stored (saved) project. */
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

/** Keep one store of browser storage busy (a slow disk) until window.release is set. */
async function holdStore(page: Page, store: string): Promise<void> {
  await page.evaluate(
    (store) =>
      new Promise<void>((started) => {
        const w = window as unknown as { release: boolean };
        w.release = false;
        const r = indexedDB.open('simple-fps-maker', 1);
        r.onsuccess = () => {
          const tx = r.result.transaction(store, 'readwrite');
          const s = tx.objectStore(store);
          const spin = () => {
            if (!w.release) s.count().onsuccess = spin;
          };
          spin();
          started();
        };
      }),
    store,
  );
}
const release = (page: Page) => page.evaluate(() => ((window as unknown as { release: boolean }).release = true));
const at = (page: Page, cells: [number, number][]) => page.evaluate((cells) => cells.map(([x, y]) => window.sfm.getCell(x, y)?.kind), cells);

// ------------------------------------------------------------------ a waiting AI batch and the project opened again

test('A1: an AI batch waits; the other tab saved; "Open the other copy (drop mine)"; the batch then fails: the other tab’s room stays, and Ctrl+S never writes over it silently', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Reload in a batch', 'empty');
    return window.sfm.getProject()!.id;
  });
  const b = await context.newPage();
  await b.goto('/');
  await expect(b.getByTestId('editor')).toBeVisible();
  // Tab A: an AI request draws a room and waits for its next answer.
  await page.evaluate(() => {
    const w = window as unknown as { aiDone: Promise<string>; finishAi: () => void };
    w.aiDone = window.sfm
      .batch('AI: room, then wait', async () => {
        window.sfm.createRoom(2, 2, 6, 6);
        await new Promise<void>((r) => (w.finishAi = r));
        throw new Error('the AI got something wrong');
      })
      .catch((e: Error) => e.message);
  });
  // Tab B: the owner draws a room there and saves it.
  expect(await b.evaluate(async () => (window.sfm.createRoom(20, 2, 6, 6), window.sfm.save()))).toBe(true);
  await b.close();
  // Tab A: Ctrl+S is asked about the other save; the owner opens the other copy.
  await page.bringToFront();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.getByTestId('confirm-alt').click();
  await expect.poll(() => at(page, [[20, 2]])).toEqual(['wall']);
  // The AI request now fails.
  await page.evaluate(() => (window as unknown as { finishAi: () => void }).finishAi());
  expect(await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone)).toBe('the AI got something wrong');
  await page.waitForTimeout(300);
  const shown = await at(page, [
    [20, 2],
    [2, 2],
  ]);
  // The owner saves.
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1500);
  const asked = await page.getByTestId('confirm-dialog').isVisible();
  const stored = await storedKinds(page, id, [
    [20, 2],
    [2, 2],
  ]);
  console.log(JSON.stringify({ shown, asked, stored }));
  expect(shown, 'what the editor shows after the AI failed: the other tab’s room, no AI room').toEqual(['wall', 'empty']);
  expect(stored![0] === 'wall' || asked, 'the other tab’s saved room was written over without a question').toBe(true);
  expect(errors).toEqual([]);
});

// Adapted (FXB, intended change in 4e7730b, critic 5 verdicts; docs/SFM_API.md "batch" and help('batch'): "A batch
// is bound to the project open when it began: if that project is replaced while it runs (opened again, another
// copy of it…), the batch ends there, nothing of it is in the project open now, and every change asked for is
// refused (lastError 'project_changed') until its function ends"). "Open the other copy" replaces the project,
// so the AI's room asked for after that is refused and the AI is told so; it is no longer drawn. What this test
// guards is unchanged: one Ctrl+Z never takes back the other tab's saved room, and Ctrl+S never writes over it
// silently.
test('A1b: the same, but the AI batch succeeds after the reload: one Ctrl+Z takes back only the AI’s work, not the other tab’s room', async ({ page, context }) => {
  test.setTimeout(180_000);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Reload then succeed', 'empty');
    return window.sfm.getProject()!.id;
  });
  const b = await context.newPage();
  await b.goto('/');
  await expect(b.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { aiDone: Promise<string>; finishAi: () => void; lateCode: string | null };
    w.aiDone = window.sfm.batch('AI: two rooms', async () => {
      window.sfm.createRoom(2, 2, 6, 6);
      await new Promise<void>((r) => (w.finishAi = r));
      window.sfm.createRoom(2, 20, 6, 6);
      w.lateCode = window.sfm.lastError()?.code ?? null;
      return 'done';
    });
  });
  expect(await b.evaluate(async () => (window.sfm.createRoom(20, 2, 6, 6), window.sfm.save()))).toBe(true);
  await b.close();
  await page.bringToFront();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.getByTestId('confirm-alt').click();
  await expect.poll(() => at(page, [[20, 2]])).toEqual(['wall']);
  await page.evaluate(() => (window as unknown as { finishAi: () => void }).finishAi());
  expect(await page.evaluate(() => (window as unknown as { aiDone: Promise<string> }).aiDone)).toBe('done');
  const cells: [number, number][] = [
    [20, 2],
    [2, 20],
  ];
  const before = await at(page, cells);
  const undo = await page.evaluate(() => window.sfm.history().undo);
  await page.keyboard.press('Control+z');
  const undone = await at(page, cells);
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1500);
  const asked = await page.getByTestId('confirm-dialog').isVisible();
  const stored = await storedKinds(page, id, cells);
  const lateCode = await page.evaluate(() => (window as unknown as { lateCode: string | null }).lateCode);
  console.log(JSON.stringify({ before, undo, undone, asked, stored, lateCode }));
  expect(before).toEqual(['wall', 'empty']); // the other tab's room; the AI's late room was refused…
  expect(lateCode).toBe('project_changed'); // …and the AI was told why
  expect(undone, 'Ctrl+Z after the AI finished: its room goes, the other tab’s stays').toEqual(['wall', 'empty']);
  expect(stored![0] === 'wall' || asked).toBe(true);
});

// ------------------------------------------------------------------ two tabs save at the same moment

test('A2: two tabs press Save at the same moment, several times: never both written (one is asked)', async ({ page, context }) => {
  test.setTimeout(240_000);
  await home(page);
  const b = await context.newPage();
  await b.goto('/');
  await expect(b.getByTestId('home').or(b.getByTestId('editor'))).toBeVisible();
  const rounds: unknown[] = [];
  let bothWritten = 0;
  for (let round = 0; round < 4; round++) {
    const id = await page.evaluate(async (round) => {
      await window.sfm.newProject(`Same moment ${round}`, 'empty');
      await window.sfm.save();
      return window.sfm.getProject()!.id;
    }, round);
    await b.reload(); // opens the last project made: this one
    await expect.poll(() => b.evaluate(() => window.sfm?.getProject()?.id), { timeout: 20_000 }).toBe(id);
    for (const p of [page, b])
      await p.evaluate(() => {
        const w = window as unknown as { go?: BroadcastChannel; saved?: Promise<boolean> };
        w.go?.close();
        w.go = new BroadcastChannel('critic3-ss-go');
        w.go.onmessage = () => (w.saved = window.sfm.save());
      });
    await page.evaluate(() => window.sfm.createRoom(2, 2, 6, 6));
    await b.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
    // A third channel object says "now" to both tabs at once.
    await page.evaluate(() => {
      const c = new BroadcastChannel('critic3-ss-go');
      c.postMessage('now');
      c.close();
    });
    const results = [];
    for (const p of [page, b]) {
      await expect.poll(() => p.evaluate(() => !!(window as unknown as { saved?: Promise<boolean> }).saved)).toBe(true);
      results.push(await p.evaluate(() => (window as unknown as { saved: Promise<boolean> }).saved));
    }
    const stored = await storedKinds(page, id, [
      [2, 2],
      [20, 2],
    ]);
    rounds.push({ results, stored });
    if (results[0] && results[1]) bothWritten++;
    for (const p of [page, b]) {
      await p.evaluate(() => ((window as unknown as { saved?: unknown }).saved = undefined));
      if (await p.getByTestId('confirm-dialog').isVisible()) await p.keyboard.press('Escape');
    }
  }
  console.log(JSON.stringify(rounds));
  expect(bothWritten, 'rounds where both tabs’ saves were written, the first one lost without a question').toBe(0);
});

// ------------------------------------------------------------------ the copy window finishing after the owner moved on

test('A3: "Copy from another project" on slow storage, closed with Esc, then the owner draws in the pixel art maker: the drawing window stays open', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Has a picture', 'empty');
    const red = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#c03030'));
    await sfm.addArt('Red bricks', 'texture', red, 'wall');
    await sfm.save();
    await sfm.newProject('Copies it', 'empty');
    await sfm.save();
  });
  await openTab(page, 'library');
  await page.getByTestId('lib-copy-from').click();
  await expect(page.getByTestId('copy-assets')).toBeVisible();
  await page.locator('[data-testid^="copy-asset-"]').first().check();
  await holdStore(page, 'files'); // a slow disk: reading the files waits
  await page.getByTestId('copy-assets-go').click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); // the owner gives up waiting and closes the window
  await expect(page.getByTestId('copy-assets')).toHaveCount(0);
  // The owner draws a new texture.
  await page.getByTestId('lib-new-texture').click();
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  const box = (await page.getByTestId('pa-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 10 });
  await page.mouse.up();
  await release(page); // the copy finishes now
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => ({
    assets: window.sfm.getProject()!.assets.map((a) => a.name),
    toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
  }));
  const drawing = await page.getByTestId('pixel-art').count();
  console.log(JSON.stringify({ ...r, drawingWindows: drawing }));
  expect(drawing, 'the pixel art maker with the unsaved drawing is still open').toBe(1);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ a picture over 8192 pixels that hides its size

test('A4: a JPEG 8193 pixels wide with a stray byte before its frame header is refused before it is decoded, saying its size', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  // A real JPEG made by the browser, with two stray bytes put before its frame header (decoders skip them).
  const b64 = await page.evaluate(async () => {
    await window.sfm.newProject('Wide JPEG', 'empty');
    const c = document.createElement('canvas');
    c.width = 8193;
    c.height = 8;
    c.getContext('2d')!.fillRect(0, 0, 10, 8);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.5));
    const b = new Uint8Array(await blob.arrayBuffer());
    // Find SOF0 (FF C0) and put 00 00 before it.
    let sof = -1;
    for (let p = 2; p + 3 < b.length; ) {
      if (b[p] !== 0xff) break;
      const m = b[p + 1];
      if (m === 0xc0 || m === 0xc2) {
        sof = p;
        break;
      }
      p += 2 + ((b[p + 2] << 8) | b[p + 3]);
    }
    if (sof < 0) return '';
    const out = new Uint8Array(b.length + 2);
    out.set(b.subarray(0, sof), 0);
    out.set([0, 0], sof);
    out.set(b.subarray(sof), sof + 2);
    let bin = '';
    for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode(...out.subarray(i, i + 0x8000));
    // Count what the browser is asked to decode from now on.
    const w = window as unknown as { decoded: number[] };
    w.decoded = [];
    const real = window.createImageBitmap.bind(window);
    (window as unknown as { createImageBitmap: unknown }).createImageBitmap = async (...a: unknown[]) => {
      const bmp = await (real as (...x: unknown[]) => Promise<ImageBitmap>)(...a);
      w.decoded.push(bmp.width);
      return bmp;
    };
    return btoa(bin);
  });
  expect(b64).not.toBe('');
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import').click();
  await (await chooser).setFiles({ name: 'Wide.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
  await expect(page.getByTestId('notice-dialog')).toBeVisible({ timeout: 20_000 });
  const r = {
    decoded: await page.evaluate(() => (window as unknown as { decoded: number[] }).decoded),
    said: await page.getByTestId('notice-dialog').innerText(),
  };
  console.log(JSON.stringify(r));
  expect(r.decoded.filter((w) => w > 8192), 'decoded at full size before it was refused').toEqual([]);
  expect(r.said).toMatch(/8193/);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ storage still opening, with a last project to reopen

test('A5: a script makes a new project while storage is still opening and the last project is slow to read: the new project stays open, and its rooms go into it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await home(page);
  // A last project, reopened when the page loads.
  const old = await page.evaluate(async () => {
    await window.sfm.newProject('The old one', 'empty');
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await page.addInitScript(() => {
    // Storage takes two seconds to open (a fresh or busy profile), and reading a saved project takes a while (a big one).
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
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
      const r = get.call(this, key);
      if (this.name !== 'data') return r;
      const d = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
      Object.defineProperty(r, 'onsuccess', {
        configurable: true,
        get: () => d.get!.call(r),
        set: (fn: ((ev: Event) => void) | null) => d.set!.call(r, fn && ((ev: Event) => setTimeout(() => fn.call(r, ev), 1500))),
      });
      return r;
    };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  await expect(page.getByText('Opening browser storage…')).toBeVisible();
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Made early', 'empty');
    const right = sfm.getProject()?.name;
    sfm.createRoom(2, 2, 6, 6);
    await new Promise((res) => setTimeout(res, 3500));
    return { right, later: sfm.getProject()?.name, room: sfm.getCell(2, 2)?.kind };
  });
  const oldNow = await storedKinds(page, old, [[2, 2]]);
  console.log(JSON.stringify({ ...r, oldNow }));
  expect(r).toEqual({ right: 'Made early', later: 'Made early', room: 'wall' });
});

// ------------------------------------------------------------------ SAV-27: a microphone recording finished during a stroke

test('A6: a microphone recording stopped while the owner holds a brush stroke is added when they let go, and "Added" is said only then', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    // A microphone: a tone from the page itself.
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const dest = ctx.createMediaStreamDestination();
    osc.connect(dest);
    osc.start();
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => dest.stream });
    // A long recording takes a moment to read (here: 1.5 s), so it finishes while the owner paints.
    const proto = BaseAudioContext.prototype as unknown as { decodeAudioData: (b: ArrayBuffer) => Promise<AudioBuffer> };
    const real = proto.decodeAudioData;
    proto.decodeAudioData = function (this: BaseAudioContext, b: ArrayBuffer) {
      return new Promise<void>((r) => setTimeout(r, 1500)).then(() => real.call(this, b));
    };
    await window.sfm.newProject('Recording while painting', 'empty');
    window.sfm.setTool('wall');
    const w = window as unknown as { shown: { t: number; text: string }[] };
    w.shown = [];
    new MutationObserver(() => {
      for (const t of document.querySelectorAll('.toast'))
        if (!w.shown.some((s) => s.text === t.textContent)) w.shown.push({ t: performance.now(), text: t.textContent ?? '' });
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await openTab(page, 'library');
  await page.getByTestId('lib-record').click();
  await expect(page.getByTestId('lib-record-stop')).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByTestId('lib-record-stop').click();
  // At once the owner paints walls, holding the mouse for three seconds.
  const a = await cellPoint(page, 10, 10);
  const b = await cellPoint(page, 30, 10);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / 30, a.y);
    await page.waitForTimeout(100);
  }
  const whileHeld = await page.evaluate(() => ({
    sounds: window.sfm.getProject()!.assets.filter((x) => x.kind === 'sound').length,
    said: (window as unknown as { shown: { text: string }[] }).shown.map((s) => s.text),
  }));
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.filter((x) => x.kind === 'sound').map((x) => x.name)), { timeout: 15_000 }).toEqual([
    'Recording 1',
  ]);
  const after = await page.evaluate(() => ({
    painted: window.sfm.getCell(20, 10)?.kind,
    undo: window.sfm.history().undo,
    said: (window as unknown as { shown: { text: string }[] }).shown.map((s) => s.text),
  }));
  console.log(JSON.stringify({ whileHeld, after }));
  expect(whileHeld.said.some((t) => /Added sound/.test(t)), '"Added" said while it was not added').toBe(false);
  expect(after.painted).toBe('wall');
  expect(after.said.some((t) => /Added sound "Recording 1"/.test(t))).toBe(true);
  expect(errors).toEqual([]);
});
